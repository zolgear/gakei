"""`GET /api/capabilities` does not wait for external servers (SD WebUI, ComfyUI).

It returns the value at hand and refreshes a missing or stale one in the background (one at a
time). `capabilities()` / `availability()`, used when creating Runs, still ask on the spot when
the value is stale. Only fake endpoints are used (never a real WebUI or ComfyUI).

These tests do not measure elapsed time. CI runners sometimes stall for several seconds, so any
limit in seconds fails now and then. Instead, the fake endpoint is held until the test opens it,
and the tests check that the result came back while the endpoint was still being held.
"""

from __future__ import annotations

import threading
import time
from collections.abc import Callable

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import sessionmaker

from app.providers.background_cache import FIRST_CHECK_GRACE_SECONDS, BackgroundRefreshCache
from app.providers.comfyui.provider import ComfyUIProvider
from app.providers.sdwebui.provider import SdWebuiProvider
from tests.sdwebui_fake import FakeSdWebui

URL = "http://127.0.0.1:7860"
# Only keeps a broken test from hanging forever. If the code under test waits for the held
# endpoint, the hold ends here and the "still being held" checks fail.
HOLD_LIMIT_SECONDS = 60.0


class _Gate:
    """Sits in front of a fake endpoint and holds requests until opened. Counts them."""

    def __init__(self, handler: Callable[[httpx.Request], httpx.Response]) -> None:
        self._handler = handler
        self.opened = threading.Event()
        self.lock = threading.Lock()
        self.waiting = 0
        self.total = 0

    def transport(self) -> httpx.MockTransport:
        def handle(request: httpx.Request) -> httpx.Response:
            with self.lock:
                self.total += 1
                self.waiting += 1
            try:
                self.opened.wait(HOLD_LIMIT_SECONDS)
            finally:
                with self.lock:
                    self.waiting -= 1
            return self._handler(request)

        return httpx.MockTransport(handle)


def _refuse(request: httpx.Request) -> httpx.Response:
    raise httpx.ConnectError("connection refused", request=request)


def _provider(transport: httpx.MockTransport, session_factory: sessionmaker) -> SdWebuiProvider:
    return SdWebuiProvider(
        URL, session_factory, 30.0, credentials_loader=lambda: None, transport=transport
    )


def _wait_idle(provider: SdWebuiProvider) -> None:
    provider._availability_cache.wait_idle(HOLD_LIMIT_SECONDS)
    provider._catalog_cache.wait_idle(HOLD_LIMIT_SECONDS)


def _assert_still_checking(provider: SdWebuiProvider) -> None:
    """Neither background request has finished, so whatever just returned did not wait for them."""
    assert provider._availability_cache.refreshing
    assert provider._catalog_cache.refreshing


# -- BackgroundRefreshCache ------------------------------------------------------------


class _Clock:
    def __init__(self) -> None:
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now


def test_cache_peek_returns_stale_value_and_refreshes_in_background() -> None:
    clock = _Clock()
    values = iter(["first", "second"])
    release = threading.Event()

    def fetch() -> str:
        value = next(values)
        if value == "second":
            release.wait(5)
        return value

    cache: BackgroundRefreshCache[str] = BackgroundRefreshCache(
        fetch, lambda _v: 10.0, name="test", clock=clock
    )
    assert cache.get() == "first"
    clock.now += 11  # 古くなった
    # 取り直しを待たずに古い値を返す。取り直しは1つだけ。
    assert cache.peek() == (True, "first")
    assert cache.peek() == (True, "first")
    assert cache.refreshing
    release.set()
    cache.wait_idle()
    assert not cache.refreshing
    assert cache.peek() == (True, "second")


def test_cache_invalidate_discards_inflight_result() -> None:
    clock = _Clock()
    calls: list[int] = []
    release_old = threading.Event()
    old_started = threading.Event()

    def fetch() -> int:
        calls.append(len(calls))
        if len(calls) == 1:
            old_started.set()
            release_old.wait(5)
            return 1  # 捨てられるはずの古い結果
        return 2

    cache: BackgroundRefreshCache[int] = BackgroundRefreshCache(
        fetch, lambda _v: 10.0, name="test", clock=clock
    )
    assert cache.peek() == (False, None)
    assert old_started.wait(5)
    old_thread = cache._thread
    cache.invalidate()
    # 古い取り直しが終わっていなくても、新しい世代の取り直しを始める
    assert cache.peek() == (False, None)
    cache.wait_idle()
    assert cache.peek() == (True, 2)
    release_old.set()
    assert old_thread is not None
    old_thread.join(5)
    assert cache.peek() == (True, 2)
    assert len(calls) == 2


def test_cache_get_waits_when_stale() -> None:
    clock = _Clock()
    counter = iter(range(100))
    cache: BackgroundRefreshCache[int] = BackgroundRefreshCache(
        lambda: next(counter), lambda _v: 10.0, name="test", clock=clock
    )
    assert cache.get() == 0
    assert cache.get() == 0
    clock.now += 11
    assert cache.get() == 1
    cache.invalidate()
    assert cache.get() == 2


def test_cache_first_wait_gives_up_at_the_deadline() -> None:
    release = threading.Event()
    cache: BackgroundRefreshCache[int] = BackgroundRefreshCache(
        lambda: int(release.wait(HOLD_LIMIT_SECONDS)), lambda _v: 10.0, name="test"
    )
    try:
        assert cache.peek() == (False, None)
        cache.wait_first(time.monotonic() + 0.01)
        # Returned at the deadline, not when the request finished.
        assert cache.refreshing
        assert cache.peek() == (False, None)
    finally:
        release.set()
    cache.wait_idle(HOLD_LIMIT_SECONDS)
    assert cache.peek() == (True, 1)
    # The wait that `status_snapshot` allows for the first check stays unnoticeable.
    assert FIRST_CHECK_GRACE_SECONDS <= 0.5


# -- SD WebUI -------------------------------------------------------------------------


def test_sdwebui_snapshot_does_not_wait_for_unreachable_server(
    db_session_factory: sessionmaker,
) -> None:
    gate = _Gate(_refuse)
    provider = _provider(gate.transport(), db_session_factory)
    try:
        snapshot = provider.status_snapshot()
        _assert_still_checking(provider)
        assert snapshot.checking is True
        assert snapshot.available is False
        assert snapshot.unavailable_reason
        assert snapshot.capabilities.models == []

        # Calls during the refresh start no more refreshes (one each for list and reachability)
        threads = (provider._availability_cache._thread, provider._catalog_cache._thread)
        for _ in range(5):
            provider.status_snapshot()
            _assert_still_checking(provider)
        assert threads == (provider._availability_cache._thread, provider._catalog_cache._thread)
        assert gate.total <= 2
    finally:
        gate.opened.set()
    _wait_idle(provider)

    # Once known to be unreachable, it is "unavailable", not "checking"
    snapshot = provider.status_snapshot()
    assert snapshot.checking is False
    assert snapshot.available is False
    assert snapshot.unavailable_reason


def test_sdwebui_snapshot_shows_catalog_after_background_refresh(
    db_session_factory: sessionmaker,
) -> None:
    fake = FakeSdWebui()
    gate = _Gate(fake.handle)
    provider = _provider(gate.transport(), db_session_factory)
    try:
        snapshot = provider.status_snapshot()
        assert snapshot.checking is True
        assert snapshot.capabilities.models == []
    finally:
        gate.opened.set()
    _wait_idle(provider)

    snapshot = provider.status_snapshot()
    assert snapshot.checking is False
    assert snapshot.available is True
    assert [m.model for m in snapshot.capabilities.models] == ["model-a", "model-b"]


def test_sdwebui_snapshot_answers_at_once_for_fast_server(
    db_session_factory: sessionmaker,
) -> None:
    """手元の接続先なら、最初の問い合わせを短く待つ間に済み、確かめ中を挟まない。"""
    fake = FakeSdWebui()
    provider = _provider(fake.transport(), db_session_factory)
    snapshot = provider.status_snapshot()
    _wait_idle(provider)
    if snapshot.checking:  # 機械が混んでいて猶予に間に合わなかったとき
        snapshot = provider.status_snapshot()
    assert snapshot.checking is False
    assert [m.model for m in snapshot.capabilities.models] == ["model-a", "model-b"]


def test_sdwebui_invalidate_then_snapshot_refetches(db_session_factory: sessionmaker) -> None:
    fake = FakeSdWebui()
    provider = _provider(fake.transport(), db_session_factory)
    provider.status_snapshot()
    _wait_idle(provider)
    assert len(provider.status_snapshot().capabilities.models) == 2

    fake.checkpoints = fake.checkpoints[:1]
    # キャッシュがあるうちは、接続先が変わっても前の一覧のまま
    assert len(provider.status_snapshot().capabilities.models) == 2
    provider.invalidate_cache()
    provider.status_snapshot()
    _wait_idle(provider)
    snapshot = provider.status_snapshot()
    assert [m.model for m in snapshot.capabilities.models] == ["model-a"]


def test_sdwebui_sync_paths_still_wait(db_session_factory: sessionmaker) -> None:
    """Run の作成が使う `catalog()` / `availability()` は、無ければその場で問い合わせる。"""
    fake = FakeSdWebui()
    provider = _provider(fake.transport(), db_session_factory)
    assert provider.availability() == (True, None)
    catalog = provider.catalog()
    assert catalog is not None
    assert [c.model_name for c in catalog.checkpoints] == ["model-a", "model-b"]
    # 待つ経路で取った値は、待たない経路でも使う(問い合わせを増やさない)
    count = len(fake.requests)
    snapshot = provider.status_snapshot()
    assert snapshot.checking is False
    assert len(snapshot.capabilities.models) == 2
    assert len(fake.requests) == count


# -- ComfyUI --------------------------------------------------------------------------


def test_comfyui_snapshot_does_not_wait(
    db_session_factory: sessionmaker, monkeypatch: pytest.MonkeyPatch
) -> None:
    release = threading.Event()
    calls: list[str] = []

    def slow_check(base_url: str, timeout: float = 1.0):  # noqa: ANN202
        calls.append(base_url)
        release.wait(HOLD_LIMIT_SECONDS)
        return (False, "接続できません", None)

    monkeypatch.setattr("app.providers.comfyui.provider.check_available", slow_check)
    provider = ComfyUIProvider("http://127.0.0.1:8188", db_session_factory, 60.0)
    try:
        for _ in range(3):
            snapshot = provider.status_snapshot()
            assert provider._availability_cache.refreshing
            assert snapshot.checking is True
            assert snapshot.available is False
    finally:
        release.set()
    provider._availability_cache.wait_idle(HOLD_LIMIT_SECONDS)
    assert len(calls) == 1
    snapshot = provider.status_snapshot()
    assert snapshot.checking is False
    assert snapshot.available is False
    assert snapshot.unavailable_reason == "接続できません"


# -- GET /api/capabilities -------------------------------------------------------------


def test_capabilities_endpoint_does_not_wait_for_sdwebui(
    client: TestClient, db_session_factory: sessionmaker
) -> None:
    gate = _Gate(_refuse)
    provider = _provider(gate.transport(), db_session_factory)
    client.app.state.registry.set_provider("sdwebui", provider)  # type: ignore[attr-defined]
    try:
        response = client.get("/api/capabilities")
        _assert_still_checking(provider)
        assert response.status_code == 200
        entry = next(p for p in response.json()["providers"] if p["provider"] == "sdwebui")
        assert entry["checking"] is True
        assert entry["available"] is False
        assert entry["models"] == []
        # 主プロバイダーは確かめ中にならない
        primary = next(p for p in response.json()["providers"] if p["provider"] != "sdwebui")
        assert primary["checking"] is False
    finally:
        gate.opened.set()
    _wait_idle(provider)

    response = client.get("/api/capabilities")
    entry = next(p for p in response.json()["providers"] if p["provider"] == "sdwebui")
    assert entry["checking"] is False
    assert entry["available"] is False
