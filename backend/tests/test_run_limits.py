"""Parallel execution of OpenAI Runs and the per-minute limits (ADR-0065).

Covers the settings API, how pools are counted (`RateGate`), fair picking between users, waiting and
resending on a 429, and that serial providers are unchanged. Does not call the real API.
"""

from __future__ import annotations

import asyncio
import threading
import time
import uuid
from collections.abc import Callable
from datetime import UTC, datetime, timedelta

import httpx2
import pytest
from fastapi.testclient import TestClient

import app.worker.runner as runner_module
from app.domain import run_limits
from app.domain.models import AppSetting, AppUser, Run, RunOperation, RunStatus
from app.domain.run_limits import ModelLimits, RunLimits
from app.providers import openai_spec
from app.providers.base import (
    ProviderCapabilities,
    ProviderError,
    ProviderRateLimitedError,
    RunOutputImage,
    RunRequest,
    RunResult,
)
from app.providers.openai_images import OpenAIImagesProvider
from app.worker.rate_gate import RateGate
from app.worker.runner import _pick_and_start_parallel_run, _recently_started
from tests.conftest import make_png_bytes, swapped_primary_provider, wait_for_run_terminal

URL = "/api/settings/openai-run-limits"
A, B = openai_spec.MODELS[0], openai_spec.MODELS[1]


# -- Settings -----------------------------------------------------------------------------


def test_defaults(client_no_runner: TestClient) -> None:
    body = client_no_runner.get(URL).json()
    assert (body["max_concurrent"], body["requests_per_minute"], body["images_per_minute"]) == (
        4,
        None,
        20,
    )
    assert [m["model"] for m in body["models"]] == openai_spec.MODELS
    assert all(
        m["requests_per_minute"] is None and m["images_per_minute"] is None for m in body["models"]
    )


def test_patch_changes_only_given_fields(client_no_runner: TestClient) -> None:
    client = client_no_runner
    models = [{"model": A, "requests_per_minute": 9}]
    body = client.patch(URL, json={"requests_per_minute": 60, "models": models}).json()
    assert body["requests_per_minute"] == 60
    assert body["images_per_minute"] == 20
    assert body["models"][0]["requests_per_minute"] == 9

    # null means no limit (only the concurrency goes back to its default). Omitted items stay.
    client.patch(URL, json={"max_concurrent": 12})
    body = client.patch(URL, json={"images_per_minute": None, "max_concurrent": None}).json()
    assert body["images_per_minute"] is None
    assert body["max_concurrent"] == 4
    assert body["requests_per_minute"] == 60
    assert client.get(URL).json() == body

    assert client.patch(URL, json={"models": []}).json()["models"][0]["requests_per_minute"] is None


@pytest.mark.parametrize(
    "patch",
    [
        {"max_concurrent": 0},
        {"max_concurrent": 101},
        {"requests_per_minute": 0},
        {"images_per_minute": 100_001},
        {"models": [{"model": "nope", "requests_per_minute": 1}]},
        {"models": [{"model": A, "images_per_minute": 0}]},
    ],
)
def test_patch_rejects_invalid_values(client_no_runner: TestClient, patch: dict) -> None:
    before = client_no_runner.get(URL).json()
    assert client_no_runner.patch(URL, json=patch).status_code == 422
    assert client_no_runner.get(URL).json() == before


def test_broken_saved_values_fall_back_to_defaults(client_no_runner: TestClient) -> None:
    with client_no_runner.app.state.session_factory() as db:
        db.add(
            AppSetting(
                key=run_limits.RUN_LIMITS_KEY,
                value={"max_concurrent": "x", "images_per_minute": -1, "models": {"gone": {}}},
                updated_at=datetime.now(UTC),
            )
        )
        db.commit()
        assert run_limits.get_run_limits(db) == RunLimits()


# -- Counting pools -----------------------------------------------------------------------


class _Clock:
    def __init__(self) -> None:
        self.value = 1000.0

    def __call__(self) -> float:
        return self.value


def test_gate_counts_images_and_requests_in_the_last_minute() -> None:
    clock = _Clock()
    gate = RateGate(clock)
    limits = RunLimits(requests_per_minute=3, images_per_minute=5)
    gate.record("a", A, 4)
    assert gate.full_pools(limits, B, 1) == []
    assert [p.unit for p in gate.full_pools(limits, B, 2)] == ["images"]
    gate.record("b", B, 1, age=30)
    gate.record("c", B, 0)
    assert [p.unit for p in gate.full_pools(limits, A, 1)] == ["requests", "images"]
    clock.value += 31
    assert [p.unit for p in gate.full_pools(limits, A, 1)] == []
    gate.forget("a")
    assert gate.full_pools(limits, A, 5) == []


def test_gate_counts_a_model_with_its_own_limit_separately() -> None:
    gate = RateGate(_Clock())
    limits = RunLimits(images_per_minute=2, models={A: ModelLimits(images_per_minute=1)})
    gate.record("a", A, 1)
    assert gate.full_pools(limits, A, 1)
    assert gate.full_pools(limits, B, 2) == []
    gate.record("b", B, 2)
    assert gate.full_pools(limits, B, 1)


def test_gate_lets_an_oversized_run_go_when_the_pool_is_empty() -> None:
    gate = RateGate(_Clock())
    limits = RunLimits(images_per_minute=2)
    assert gate.full_pools(limits, A, 4) == []
    gate.record("a", A, 1)
    assert gate.full_pools(limits, A, 4)


# -- Picking order ------------------------------------------------------------------------


class _Queue:
    """Checks only the order in which Runs are picked, without the runner."""

    def __init__(self, client: TestClient) -> None:
        self.sessions = client.app.state.session_factory
        self.gate = RateGate(_Clock())
        self.running: dict[uuid.UUID | None, int] = {}
        self.last_started: dict[uuid.UUID | None, int] = {}
        self._base = datetime.now(UTC)
        self._count = 0

    def limits(self, **values) -> None:  # noqa: ANN003
        with self.sessions() as db:
            run_limits.save_run_limits(db, RunLimits(**values))

    def user(self, name: str) -> uuid.UUID:
        with self.sessions() as db:
            user = AppUser(issuer="test", subject=name, name=name, role="user")
            db.add(user)
            db.commit()
            return user.id

    def add(self, name: str, user: uuid.UUID | None = None, model: str = A, n: int = 1) -> None:
        self._count += 1
        with self.sessions() as db:
            db.add(
                Run(
                    provider="fake",
                    model=model,
                    operation=RunOperation.GENERATE,
                    prompt=name,
                    params={"n": n},
                    status=RunStatus.QUEUED,
                    queued_at=self._base + timedelta(microseconds=self._count),
                    created_by_user_id=user,
                )
            )
            db.commit()

    def pick(self) -> str | None:
        run = _pick_and_start_parallel_run(
            self.sessions, "fake", self.gate, self.running, self.last_started
        )
        if run is None:
            return None
        assert run.status == RunStatus.RUNNING and run.started_at is not None
        user = run.created_by_user_id
        self.running[user] = self.running.get(user, 0) + 1
        self.last_started[user] = max(self.last_started.values(), default=0) + 1
        return run.prompt


def test_one_user_can_use_all_slots(client_no_runner: TestClient) -> None:
    queue = _Queue(client_no_runner)
    for index in range(5):
        queue.add(f"run{index}")
    assert [queue.pick() for _ in range(5)] == ["run0", "run1", "run2", "run3", None]


def test_waiting_users_take_turns(client_no_runner: TestClient) -> None:
    queue = _Queue(client_no_runner)
    queue.limits(max_concurrent=1)
    first, second = queue.user("first"), queue.user("second")
    for index in range(3):
        queue.add(f"first{index}", first)
    queue.add("second0", second)

    order = []
    for _ in range(4):
        order.append(queue.pick())
        assert queue.pick() is None  # one at a time
        queue.running.clear()
    assert order == ["first0", "second0", "first1", "first2"]


def test_user_with_fewer_running_runs_goes_first(client_no_runner: TestClient) -> None:
    queue = _Queue(client_no_runner)
    first, second = queue.user("first"), queue.user("second")
    queue.running = {first: 2, second: 1}
    queue.last_started = {first: 1, second: 2}
    queue.add("first", first)
    queue.add("second", second)
    assert queue.pick() == "second"


def test_full_model_does_not_block_another_model(client_no_runner: TestClient) -> None:
    queue = _Queue(client_no_runner)
    queue.limits(models={A: ModelLimits(requests_per_minute=1)})
    for name, model in (("a0", A), ("a1", A), ("b0", B)):
        queue.add(name, model=model)
    assert [queue.pick() for _ in range(3)] == ["a0", "b0", None]


def test_large_run_is_not_overtaken_in_the_same_pool(client_no_runner: TestClient) -> None:
    queue = _Queue(client_no_runner)
    queue.limits(images_per_minute=4)
    queue.add("small0", n=1)
    queue.add("large", n=4)
    queue.add("small1", model=B, n=1)
    assert [queue.pick() for _ in range(2)] == ["small0", None]


def test_paused_model_is_skipped(client_no_runner: TestClient) -> None:
    queue = _Queue(client_no_runner)
    queue.gate.pause(A, 10)
    queue.add("a", model=A)
    queue.add("b", model=B)
    assert [queue.pick() for _ in range(2)] == ["b", None]


def test_recent_runs_are_counted_after_restart(client_no_runner: TestClient) -> None:
    queue = _Queue(client_no_runner)
    queue.add("recent", n=3)
    queue.add("old")
    queue.add("queued")
    queue.pick()
    queue.pick()
    with queue.sessions() as db:
        old = db.query(Run).filter_by(prompt="old").one()
        old.started_at = datetime.now(UTC) - timedelta(minutes=2)
        db.commit()
    [(_, model, images, age)] = _recently_started(queue.sessions, "fake")
    assert (model, images) == (A, 3)
    assert 0 <= age < 60


# -- Execution ----------------------------------------------------------------------------


class _StubProvider:
    name = "fake"
    label = "Fake"
    requires_api_key = False
    supports_pricing = False

    def __init__(self, parallel: bool, action: Callable[[int], None] = lambda _call: None) -> None:
        self.supports_parallel_runs = parallel
        self.release = threading.Event()
        self.active = 0
        self.peak = 0
        self.calls = 0
        self._action = action

    def capabilities(self) -> ProviderCapabilities:
        return openai_spec.build_capabilities(self.name, self.label)

    def availability(self) -> tuple[bool, str | None]:
        return True, None

    def finalize_params(self, db, draft) -> dict:  # noqa: ANN001
        return dict(draft.params)

    def repeat_seed(self, first_params, index) -> None:  # noqa: ANN001
        return None

    async def execute(self, run, on_progress) -> RunResult:  # noqa: ANN001
        self.calls += 1
        self._action(self.calls)
        self.active += 1
        self.peak = max(self.peak, self.active)
        try:
            while not self.release.is_set():
                await asyncio.sleep(0.005)
        finally:
            self.active -= 1
        return RunResult(outputs=[RunOutputImage(data=make_png_bytes(), mime="image/png")])


def _submit(client: TestClient, repeat: int = 1) -> list[str]:
    response = client.post(
        "/api/runs",
        json={
            "operation": "generate",
            "model": A,
            "prompt": "p",
            "params": {"n": 1},
            "repeat": repeat,
        },
    )
    assert response.status_code == 202, response.text
    return [run["id"] for run in response.json()["runs"]]


def _wait_until(condition: Callable[[], bool]) -> None:
    deadline = time.monotonic() + 30
    while not condition():
        assert time.monotonic() < deadline, "The condition was not met in time"
        time.sleep(0.01)


@pytest.mark.parametrize(("parallel", "expected"), [(True, 3), (False, 1)])
def test_runs_execute_up_to_the_limit(client: TestClient, parallel: bool, expected: int) -> None:
    assert client.patch(URL, json={"max_concurrent": 3}).status_code == 200
    provider = _StubProvider(parallel)
    with swapped_primary_provider(client, provider):
        ids = _submit(client, repeat=5)
        _wait_until(lambda: provider.active == expected)
        time.sleep(0.1)
        assert provider.active == expected
        provider.release.set()
        assert {wait_for_run_terminal(client, i)["status"] for i in ids} == {"succeeded"}
    assert provider.peak == expected


def test_rate_limited_run_waits_and_is_sent_again(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(runner_module, "_RESEND_POLL_SECONDS", 0.01)

    def action(call: int) -> None:
        if call == 1:
            raise ProviderRateLimitedError("slow down", retry_after=0.05)

    provider = _StubProvider(True, action)
    provider.release.set()
    with swapped_primary_provider(client, provider):
        [run_id] = _submit(client)
        assert wait_for_run_terminal(client, run_id)["status"] == "succeeded"
    assert provider.calls == 2


def test_rate_limited_run_fails_when_the_wait_is_too_long(client: TestClient) -> None:
    def action(_call: int) -> None:
        raise ProviderRateLimitedError("slow down", retry_after=3600)

    provider = _StubProvider(True, action)
    with swapped_primary_provider(client, provider):
        [run_id] = _submit(client)
        detail = wait_for_run_terminal(client, run_id)
    assert (detail["status"], detail["error_code"]) == ("failed", "rateLimited")
    assert provider.calls == 1


# -- OpenAI 429s --------------------------------------------------------------------------


async def _error_of(
    monkeypatch: pytest.MonkeyPatch, status: int, headers: dict[str, str], error: dict
) -> tuple[ProviderError, int]:
    """Call through the real client setup (including the hook that keeps 429s from the SDK) and
    return the exception and the number of requests."""
    calls = 0

    def handler(_request: httpx2.Request) -> httpx2.Response:
        nonlocal calls
        calls += 1
        return httpx2.Response(status, headers=headers, json={"error": error})

    monkeypatch.setenv("OPENAI_API_KEY", "test-key")
    monkeypatch.setenv("OPENAI_MAX_RETRIES", "1")
    provider = OpenAIImagesProvider()
    client = provider._resolve_client()
    monkeypatch.setattr(client._client, "_transport", httpx2.MockTransport(handler))
    request = RunRequest(
        run_id=uuid.uuid4(), operation="generate", model=A, prompt="p", params={}, inputs=[]
    )

    async def on_progress(_event: object) -> None:
        return None

    with pytest.raises(ProviderError) as caught:
        await provider.execute(request, on_progress)
    return caught.value, calls


@pytest.mark.parametrize(
    ("headers", "expected"),
    [
        ({"retry-after": "7"}, 7.0),
        ({"retry-after-ms": "1500", "retry-after": "9"}, 1.5),
        ({}, None),
    ],
)
def test_openai_429_is_left_to_the_runner(
    monkeypatch: pytest.MonkeyPatch, headers: dict[str, str], expected: float | None
) -> None:
    error, calls = asyncio.run(
        _error_of(monkeypatch, 429, headers, {"code": "rate_limit_exceeded", "message": "x"})
    )
    assert isinstance(error, ProviderRateLimitedError)
    assert error.retry_after == expected
    assert calls == 1


def test_openai_quota_error_is_not_retried(monkeypatch: pytest.MonkeyPatch) -> None:
    error, calls = asyncio.run(
        _error_of(monkeypatch, 429, {}, {"code": "insufficient_quota", "message": "x"})
    )
    assert not isinstance(error, ProviderRateLimitedError)
    assert (error.code, calls) == ("quotaExceeded", 1)


def test_openai_server_error_is_still_retried_by_the_sdk(monkeypatch: pytest.MonkeyPatch) -> None:
    error, calls = asyncio.run(
        _error_of(monkeypatch, 500, {"retry-after-ms": "1"}, {"message": "x"})
    )
    assert (error.code, calls) == ("providerError", 2)
