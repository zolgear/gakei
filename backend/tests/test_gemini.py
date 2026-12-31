"""The Gemini (Nano Banana 3) provider and its settings API (ADR-0064).

The Gemini API is never called. The SDK client is replaced with a fake to check what is sent, how
outputs are taken from responses, and how errors are converted.
"""

from __future__ import annotations

import asyncio
import io
import uuid
from types import SimpleNamespace
from typing import Any

import pytest
from fastapi.testclient import TestClient
from google.genai import errors as genai_errors
from google.genai import types
from PIL import Image
from sqlalchemy import select

from app.api import gemini as gemini_api
from app.config import Settings
from app.domain import gemini_settings
from app.domain.models import Asset
from app.providers.base import InputImage, ProviderError, RunRequest
from app.providers.gemini import (
    MODEL_NANO_BANANA_3,
    GeminiProvider,
    build_capabilities,
    build_config,
    result_from_response,
)
from tests.conftest import wait_for_run_terminal

FAKE_KEY = "test-gemini-key-placeholder"


def _png(color: str = "red") -> bytes:
    buffer = io.BytesIO()
    Image.new("RGB", (8, 8), color).save(buffer, format="PNG")
    return buffer.getvalue()


def _response(
    parts: list[types.Part] | None = None,
    *,
    finish_reason: str | None = "STOP",
    block_reason: str | None = None,
) -> types.GenerateContentResponse:
    candidates = []
    if parts is not None:
        candidates.append(
            types.Candidate(
                content=types.Content(role="model", parts=parts), finish_reason=finish_reason
            )
        )
    feedback = (
        types.GenerateContentResponsePromptFeedback(block_reason=block_reason)
        if block_reason
        else None
    )
    return types.GenerateContentResponse(
        candidates=candidates,
        prompt_feedback=feedback,
        response_id="resp-1",
        usage_metadata=types.GenerateContentResponseUsageMetadata(
            prompt_token_count=10, candidates_token_count=1290, total_token_count=1300
        ),
    )


class FakeModels:
    def __init__(self, result: Any) -> None:
        self.result = result
        self.calls: list[dict[str, Any]] = []

    async def generate_content(self, **kwargs: Any) -> Any:
        self.calls.append(kwargs)
        if isinstance(self.result, BaseException):
            raise self.result
        return self.result


class FakeClient:
    def __init__(self, result: Any) -> None:
        self.models = FakeModels(result)
        self.aio = SimpleNamespace(models=self.models)


async def _noop_progress(_event: object) -> None:
    return None


def _execute(provider: GeminiProvider, request: RunRequest) -> Any:
    return asyncio.run(provider.execute(request, _noop_progress))


def _request(operation: str = "generate", **kwargs: Any) -> RunRequest:
    return RunRequest(
        run_id=uuid.uuid4(),
        operation=operation,  # type: ignore[arg-type]
        model=MODEL_NANO_BANANA_3,
        prompt="a cat",
        **kwargs,
    )


# -- capabilities / config to send -------------------------------------------------------


def test_capabilities_one_image_per_run_and_no_mask() -> None:
    caps = build_capabilities()
    assert caps.provider == "gemini"
    assert (caps.n_min, caps.n_max) == (1, 1)
    assert caps.partial_images_max == 0
    assert caps.size is None
    model = caps.models[0]
    assert model.model == MODEL_NANO_BANANA_3
    edit = next(op for op in model.operations if op.operation == "edit")
    assert edit.supports_mask is False
    assert edit.min_input_images == 1
    names = [p.name for p in model.operations[0].params]
    assert names == ["image_size", "aspect_ratio", "thinking_level", "person_generation"]
    assert "8K" not in model.operations[0].params[0].choices


def test_build_config_sends_nothing_unspecified() -> None:
    config = build_config({})
    assert config.image_config is None
    assert config.thinking_config is None
    assert config.response_modalities == ["TEXT", "IMAGE"]


def test_build_config_passes_values_through() -> None:
    config = build_config(
        {
            "image_size": "2K",
            "aspect_ratio": "16:9",
            "thinking_level": "HIGH",
            "person_generation": "ALLOW_ADULT",
        }
    )
    assert config.image_config is not None
    assert config.image_config.image_size == "2K"
    assert config.image_config.aspect_ratio == "16:9"
    assert config.image_config.person_generation == "ALLOW_ADULT"
    assert config.thinking_config is not None
    assert config.thinking_config.thinking_level == types.ThinkingLevel.HIGH


# -- execute ------------------------------------------------------------------------


def test_generate_returns_image_and_skips_thought_images() -> None:
    final = _png("blue")
    client = FakeClient(
        _response(
            [
                types.Part(
                    inline_data=types.Blob(data=_png("gray"), mime_type="image/png"), thought=True
                ),
                types.Part(text="here you go"),
                types.Part(inline_data=types.Blob(data=final, mime_type="image/png")),
            ]
        )
    )
    provider = GeminiProvider(client=client)
    result = _execute(provider, _request(params={"image_size": "1K"}))

    assert [o.data for o in result.outputs] == [final]
    assert result.outputs[0].mime == "image/png"
    assert result.provider_request_id == "resp-1"
    assert result.usage == {
        "prompt_token_count": 10,
        "candidates_token_count": 1290,
        "total_token_count": 1300,
    }
    (call,) = client.models.calls
    assert call["model"] == MODEL_NANO_BANANA_3
    assert call["contents"] == ["a cat"]
    assert call["config"].image_config.image_size == "1K"


def test_edit_sends_input_images_in_order() -> None:
    client = FakeClient(
        _response([types.Part(inline_data=types.Blob(data=_png(), mime_type="image/png"))])
    )
    first, second = _png("red"), _png("green")
    request = _request(
        "edit",
        inputs=[
            InputImage(role="image", position=1, data=second, mime="image/jpeg"),
            InputImage(role="image", position=0, data=first, mime="image/png"),
        ],
    )
    _execute(GeminiProvider(client=client), request)

    contents = client.models.calls[0]["contents"]
    assert contents[0] == "a cat"
    assert [(p.inline_data.data, p.inline_data.mime_type) for p in contents[1:]] == [
        (first, "image/png"),
        (second, "image/jpeg"),
    ]


def test_blocked_prompt_is_content_filter() -> None:
    with pytest.raises(ProviderError) as excinfo:
        result_from_response(_response(None, block_reason="SAFETY"))
    assert excinfo.value.code == "contentFilter"
    assert excinfo.value.request_id == "resp-1"


def test_safety_finish_reason_is_content_filter() -> None:
    with pytest.raises(ProviderError) as excinfo:
        result_from_response(_response([], finish_reason="IMAGE_SAFETY"))
    assert excinfo.value.code == "contentFilter"
    assert "IMAGE_SAFETY" in excinfo.value.message


def test_no_image_keeps_model_text_without_secrets() -> None:
    leaked = "AIza" + "A" * 35
    with pytest.raises(ProviderError) as excinfo:
        result_from_response(_response([types.Part(text=f"I can't draw that {leaked}")]))
    assert excinfo.value.code == "providerError"
    assert "I can't draw that" in excinfo.value.message
    assert leaked not in excinfo.value.message


@pytest.mark.parametrize(
    ("code", "status", "message", "expected"),
    [
        (429, "RESOURCE_EXHAUSTED", "quota", "rateLimited"),
        (400, "INVALID_ARGUMENT", "API key not valid. Please pass a valid API key.", "authError"),
        (403, "PERMISSION_DENIED", "denied", "authError"),
        (500, "INTERNAL", "boom", "providerError"),
    ],
)
def test_api_errors_are_converted(code: int, status: str, message: str, expected: str) -> None:
    error_cls = genai_errors.ClientError if code < 500 else genai_errors.ServerError
    error = error_cls(code, {"error": {"code": code, "status": status, "message": message}})
    provider = GeminiProvider(client=FakeClient(error))
    with pytest.raises(ProviderError) as excinfo:
        _execute(provider, _request())
    assert excinfo.value.code == expected


def test_api_error_message_redacts_keys() -> None:
    leaked = "AIza" + "B" * 35
    error = genai_errors.ClientError(
        404, {"error": {"code": 404, "status": "NOT_FOUND", "message": f"bad {leaked}"}}
    )
    provider = GeminiProvider(client=FakeClient(error))
    with pytest.raises(ProviderError) as excinfo:
        _execute(provider, _request())
    assert leaked not in excinfo.value.message


# -- key and availability ---------------------------------------------------------------


def test_availability_needs_a_key(data_dir) -> None:  # noqa: ANN001
    settings = Settings(_env_file=None, data_dir=data_dir)
    provider = GeminiProvider(settings)
    available, reason = provider.availability()
    assert available is False
    assert reason

    gemini_settings.write_file_key(settings, FAKE_KEY)
    assert provider.availability() == (True, None)
    assert gemini_settings.resolve_key(settings) == (FAKE_KEY, "file")

    env_settings = Settings(_env_file=None, data_dir=data_dir, gemini_api_key="from-env")
    assert gemini_settings.resolve_key(env_settings) == ("from-env", "env")


def test_execute_without_key_fails_before_calling(data_dir) -> None:  # noqa: ANN001
    provider = GeminiProvider(Settings(_env_file=None, data_dir=data_dir))
    with pytest.raises(ProviderError) as excinfo:
        _execute(provider, _request())
    assert excinfo.value.code == "missingApiKey"


# -- settings API -----------------------------------------------------------------------


def _install_fake(client: TestClient, monkeypatch: pytest.MonkeyPatch, fake: FakeClient) -> None:
    monkeypatch.setattr(
        gemini_api, "_make_provider", lambda settings: GeminiProvider(settings, client=fake)
    )

    async def _accept(api_key: str) -> None:
        return None

    client.app.dependency_overrides[gemini_api.get_gemini_key_validator] = lambda: _accept


def _provider_names(client: TestClient) -> list[str]:
    response = client.get("/api/capabilities")
    assert response.status_code == 200, response.text
    return [p["provider"] for p in response.json()["providers"]]


def test_disabled_by_default(client: TestClient) -> None:
    response = client.get("/api/gemini/status")
    assert response.status_code == 200
    assert response.json() == {
        "enabled": False,
        "key_configured": False,
        "key_source": None,
        "available": False,
        "locked": False,
    }
    assert "gemini" not in _provider_names(client)


def test_key_is_saved_but_never_returned(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    _install_fake(client, monkeypatch, FakeClient(None))
    response = client.put("/api/gemini/key", json={"api_key": f"  {FAKE_KEY}  "})
    assert response.status_code == 200, response.text
    assert FAKE_KEY not in response.text
    assert response.json()["key_configured"] is True
    assert response.json()["key_source"] == "file"
    settings = client.app.state.settings
    assert gemini_settings.resolve_key(settings) == (FAKE_KEY, "file")

    response = client.delete("/api/gemini/key")
    assert response.status_code == 200
    assert response.json()["key_configured"] is False


def test_empty_key_is_rejected(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    _install_fake(client, monkeypatch, FakeClient(None))
    assert client.put("/api/gemini/key", json={"api_key": "  "}).status_code == 400


def test_invalid_key_is_not_saved(client: TestClient) -> None:
    from fastapi import HTTPException

    async def _reject(api_key: str) -> None:
        raise HTTPException(status_code=400, detail="invalid")

    client.app.dependency_overrides[gemini_api.get_gemini_key_validator] = lambda: _reject
    assert client.put("/api/gemini/key", json={"api_key": FAKE_KEY}).status_code == 400
    assert gemini_settings.resolve_key(client.app.state.settings) == (None, None)


def test_env_key_cannot_be_changed_from_screen(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    _install_fake(client, monkeypatch, FakeClient(None))
    monkeypatch.setattr(client.app.state.settings, "gemini_api_key", "from-env")
    assert client.put("/api/gemini/key", json={"api_key": FAKE_KEY}).status_code == 409
    assert client.delete("/api/gemini/key").status_code == 409
    assert client.get("/api/gemini/status").json()["key_source"] == "env"


def test_settings_are_locked_while_gemini_runs_are_active(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    _install_fake(client, monkeypatch, FakeClient(None))
    monkeypatch.setattr(gemini_api, "_is_locked", lambda db: True)
    assert client.put("/api/gemini/enabled", json={"enabled": True}).status_code == 409
    assert client.put("/api/gemini/key", json={"api_key": FAKE_KEY}).status_code == 409
    assert client.delete("/api/gemini/key").status_code == 409


def test_enable_then_disable_without_restart(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    _install_fake(client, monkeypatch, FakeClient(None))
    response = client.put("/api/gemini/enabled", json={"enabled": True})
    assert response.status_code == 200, response.text
    assert response.json()["enabled"] is True
    assert response.json()["available"] is True
    assert "gemini" in _provider_names(client)
    with client.app.state.session_factory() as db:
        assert gemini_settings.is_enabled(db) is True

    response = client.put("/api/gemini/enabled", json={"enabled": False})
    assert response.status_code == 200
    assert response.json()["enabled"] is False
    assert "gemini" not in _provider_names(client)


def test_generate_run_end_to_end(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    image = _png("purple")
    fake = FakeClient(
        _response([types.Part(inline_data=types.Blob(data=image, mime_type="image/png"))])
    )
    _install_fake(client, monkeypatch, fake)
    assert client.put("/api/gemini/enabled", json={"enabled": True}).status_code == 200

    response = client.post(
        "/api/runs",
        json={
            "operation": "generate",
            "provider": "gemini",
            "model": MODEL_NANO_BANANA_3,
            "prompt": "a cat",
            "params": {"image_size": "1K", "thinking_level": "MINIMAL"},
        },
    )
    assert response.status_code == 202, response.text
    detail = wait_for_run_terminal(client, response.json()["id"])
    assert detail["status"] == "succeeded", detail
    assert len(detail["outputs"]) == 1
    # The values are stored as sent (ADR-0003). Defaults are not filled in.
    assert detail["params"] == {"image_size": "1K", "thinking_level": "MINIMAL"}
    assert detail["provider_request_id"] == "resp-1"
    (call,) = fake.models.calls
    assert call["config"].thinking_config.thinking_level == types.ThinkingLevel.MINIMAL

    with client.app.state.session_factory() as db:
        keys = db.execute(select(Asset.blob_key).where(Asset.produced_by_run_id.isnot(None)))
        assert all(k.startswith(f"assets/gemini/{MODEL_NANO_BANANA_3}/") for (k,) in keys)


def test_unknown_param_and_count_are_rejected(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    _install_fake(client, monkeypatch, FakeClient(None))
    assert client.put("/api/gemini/enabled", json={"enabled": True}).status_code == 200
    for params in ({"n": 2}, {"image_size": "8K"}, {"mime_type": "image/png"}):
        response = client.post(
            "/api/runs",
            json={
                "operation": "generate",
                "provider": "gemini",
                "model": MODEL_NANO_BANANA_3,
                "prompt": "a cat",
                "params": params,
            },
        )
        assert response.status_code == 422, (params, response.text)


def test_run_is_refused_without_key(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(gemini_api, "_make_provider", lambda settings: GeminiProvider(settings))
    assert client.put("/api/gemini/enabled", json={"enabled": True}).status_code == 200
    response = client.post(
        "/api/runs",
        json={
            "operation": "generate",
            "provider": "gemini",
            "model": MODEL_NANO_BANANA_3,
            "prompt": "a cat",
            "params": {},
        },
    )
    assert response.status_code == 409, response.text
