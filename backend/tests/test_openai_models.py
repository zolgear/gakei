"""ADR-0017 4章: 接続先で使えない OpenAI のモデルを、選択肢と Run の検証から外す。

実 API・実プロキシには一切接続しない(一覧の引き方を差し替える)。
"""

from __future__ import annotations

from collections.abc import Iterator
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.i18n import t
from app.main import create_app
from app.providers import openai_models, openai_spec
from app.providers.openai_images import OpenAIImagesProvider
from app.providers.openai_models import ConnectionModels, usable_models

# conftest の autouse フィクスチャが差し替える前(import の時点)の本物
_REAL_FETCH = openai_models.fetch_listed_models

ALL = list(openai_spec.MODELS)
V25 = [m for m in ALL if m.startswith("gpt-image-2.5")]
V26 = [m for m in ALL if m.startswith("gpt-image-2.6")]


# -- 絞り込みの規則 -------------------------------------------------------------


def _usable(listed: set[str] | None, hidden: list[str] | None = None, *, on: bool = True):
    return usable_models(
        ALL,
        listed=None if listed is None else frozenset(listed),
        hidden=hidden or [],
        filter_by_connection=on,
    )


def test_unlisted_models_are_dropped_in_spec_order() -> None:
    # 2.6 を持たない接続先(ほかのモデルも一覧に混じる)
    assert _usable({*V25, "gpt-image-2", "some-chat-model"}) == [*V25, "gpt-image-2"]


def test_list_failure_keeps_all_models() -> None:
    assert _usable(None) == ALL


def test_list_without_any_known_model_keeps_all_models() -> None:
    # 画像のモデルを一覧に出さない接続先
    assert _usable({"some-chat-model"}) == ALL
    assert _usable(set()) == ALL


def test_wildcard_entries_match_models() -> None:
    assert _usable({"*"}) == ALL
    assert _usable({"gpt-image-2.5*"}) == V25
    # ワイルドカードでない名前は、そのままの一致だけ
    assert _usable({"gpt-image-2"}) == ["gpt-image-2"]


def test_hidden_models_are_dropped_and_filter_can_be_turned_off() -> None:
    assert _usable(None, hidden=V26) == [m for m in ALL if m not in V26]
    assert _usable(set(V25), hidden=[V25[0]]) == [V25[1]]
    assert _usable(set(V25), on=False) == ALL


def test_restrict_models_moves_default_model() -> None:
    caps = openai_spec.build_capabilities("openai")
    assert openai_spec.restrict_models(caps, ALL) is caps
    restricted = openai_spec.restrict_models(caps, V26)
    assert [m.model for m in restricted.models] == V26
    assert restricted.default_model == V26[0]
    kept = openai_spec.restrict_models(caps, V25)
    assert kept.default_model == openai_spec.DEFAULT_MODEL


# -- 接続先の一覧を覚える --------------------------------------------------------


def test_connection_models_refetches_when_credentials_change() -> None:
    calls: list[tuple[str, str | None]] = []
    credentials: list[tuple[str, str | None] | None] = [None]

    def lister(key: str, base_url: str | None) -> frozenset[str]:
        calls.append((key, base_url))
        return frozenset({key})

    models = ConnectionModels(lambda: credentials[0], lister)
    # キーが無ければ問い合わせない
    assert models.peek() == (True, None)
    assert calls == []

    credentials[0] = ("k1", None)
    assert models.peek() == (False, None)
    models.wait_idle()
    assert models.peek() == (True, frozenset({"k1"}))

    # 接続先が変わったら、前の一覧は使わない
    credentials[0] = ("k1", "http://proxy.example/v1")
    assert models.peek() == (False, None)
    models.wait_idle()
    assert models.peek() == (True, frozenset({"k1"}))
    assert calls == [("k1", None), ("k1", "http://proxy.example/v1")]


def _fetch_with(handler) -> frozenset[str] | None:
    # conftest が差し替える前の本物を、偽の接続先に向けて呼ぶ
    http_client = httpx.Client(transport=httpx.MockTransport(handler))
    return _REAL_FETCH("sk-test", "http://proxy.example/v1", http_client=http_client)


def test_fetch_listed_models_reads_ids() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/v1/models"
        assert request.headers["authorization"] == "Bearer sk-test"
        data = [{"id": m, "object": "model", "created": 0, "owned_by": "x"} for m in V25]
        return httpx.Response(200, json={"object": "list", "data": data})

    assert _fetch_with(handler) == frozenset(V25)


@pytest.mark.parametrize("status", [401, 403, 404, 500])
def test_fetch_listed_models_returns_none_on_error(status: int) -> None:
    assert _fetch_with(lambda _request: httpx.Response(status, json={"error": {}})) is None


def test_fetch_listed_models_returns_none_on_unexpected_body() -> None:
    assert _fetch_with(lambda _request: httpx.Response(200, text="<html>")) is None

    def unreachable(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("refused", request=request)

    assert _fetch_with(unreachable) is None


def test_default_lister_is_isolated_in_tests() -> None:
    # conftest が差し替えている(実物に問い合わせない)
    assert openai_models.fetch_listed_models("k", None) is None


# -- プロバイダーと API ----------------------------------------------------------


@pytest.fixture
def openai_client(monkeypatch: pytest.MonkeyPatch, data_dir: Path) -> Iterator[TestClient]:
    """主プロバイダーが openai(キーあり)のアプリ。接続先の一覧は 2.5 と 2 だけを返す。"""
    monkeypatch.setenv("OPENAI_API_KEY", "sk-test")
    monkeypatch.setenv("DATA_DIR", str(data_dir))
    listed = frozenset({*V25, "gpt-image-2", "some-chat-model"})
    monkeypatch.setattr(openai_models, "fetch_listed_models", lambda _key, _base_url: listed)
    app = create_app(Settings(_env_file=None, data_dir=data_dir, openai_api_key="sk-test"))
    with TestClient(app) as client:
        yield client


def _openai_entry(client: TestClient) -> dict:
    body = client.get("/api/capabilities").json()
    return next(p for p in body["providers"] if p["provider"] == "openai")


def _wait_listed(client: TestClient) -> None:
    provider = client.app.state.registry.get("openai")
    assert isinstance(provider, OpenAIImagesProvider)
    provider.listed_models()
    assert provider._connection_models is not None
    provider._connection_models.wait_idle()


def test_capabilities_drop_models_the_connection_does_not_list(
    openai_client: TestClient,
) -> None:
    _wait_listed(openai_client)
    entry = _openai_entry(openai_client)
    assert [m["model"] for m in entry["models"]] == [*V25, "gpt-image-2"]
    assert entry["available"] is True
    assert entry["checking"] is False
    assert entry["default_model"] == openai_spec.DEFAULT_MODEL


def test_run_with_unlisted_model_is_rejected(openai_client: TestClient) -> None:
    _wait_listed(openai_client)
    response = openai_client.post(
        "/api/runs",
        json={
            "provider": "openai",
            "operation": "generate",
            "model": V26[0],
            "prompt": "x",
            "params": {},
        },
    )
    assert response.status_code == 422
    assert t("runValidation.unknownModel", model=V26[0]) in response.text


def test_settings_report_listed_and_hidden_models(openai_client: TestClient) -> None:
    _wait_listed(openai_client)
    body = openai_client.get("/api/settings/openai-models").json()
    assert body["filter_by_connection"] is True
    assert {m["model"]: m["listed"] for m in body["models"]} == {
        **dict.fromkeys(V26, False),
        **dict.fromkeys(V25, True),
        "gpt-image-2": True,
    }
    assert all(m["hidden"] is False for m in body["models"])

    # 絞り込みを切ると、接続先に無いモデルも出る
    body = openai_client.patch(
        "/api/settings/openai-models", json={"filter_by_connection": False}
    ).json()
    assert body["filter_by_connection"] is False
    assert [m["model"] for m in _openai_entry(openai_client)["models"]] == ALL

    # 管理者が外したモデルは出ない。既定のモデルを外すと、残った先頭が既定になる
    body = openai_client.patch(
        "/api/settings/openai-models",
        json={"hidden_models": [*V26, *V25], "filter_by_connection": True},
    ).json()
    assert [m["model"] for m in body["models"] if m["hidden"]] == [*V26, *V25]
    entry = _openai_entry(openai_client)
    assert [m["model"] for m in entry["models"]] == ["gpt-image-2"]
    assert entry["default_model"] == "gpt-image-2"

    # 空の一覧で全部を出す設定に戻る
    body = openai_client.patch("/api/settings/openai-models", json={"hidden_models": []}).json()
    assert all(m["hidden"] is False for m in body["models"])


def test_no_usable_model_makes_provider_unavailable(openai_client: TestClient) -> None:
    _wait_listed(openai_client)
    openai_client.patch(
        "/api/settings/openai-models", json={"hidden_models": [*V25, "gpt-image-2"]}
    )
    entry = _openai_entry(openai_client)
    assert entry["models"] == []
    assert entry["available"] is False
    assert entry["unavailable_reason"] == t("openai.noUsableModels")


def test_hidden_models_validation(client: TestClient) -> None:
    response = client.patch("/api/settings/openai-models", json={"hidden_models": ["nope"]})
    assert response.status_code == 422
    assert response.json()["detail"] == t("settings.openaiModels.unknownModel")
    response = client.patch("/api/settings/openai-models", json={"hidden_models": ALL})
    assert response.status_code == 422
    assert response.json()["detail"] == t("settings.openaiModels.allHidden")


def test_fake_provider_applies_hidden_models(client: TestClient) -> None:
    body = client.patch("/api/settings/openai-models", json={"hidden_models": V26}).json()
    # 接続先が無いので、一覧に載っているかは分からない
    assert all(m["listed"] is None for m in body["models"])
    caps = client.get("/api/capabilities").json()
    fake = next(p for p in caps["providers"] if p["provider"] == "fake")
    assert [m["model"] for m in fake["models"]] == [m for m in ALL if m not in V26]
