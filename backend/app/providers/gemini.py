"""The Gemini (Nano Banana 3) provider (ADR-0064, experimental).

Calls `client.aio.models.generate_content` of `google-genai` (ADR-0064 section 2: generateContent
instead of the Interactions API, because its exceptions and types are stable public API).

Design points:

- Values in `run.params` go to the fields of `GenerateContentConfig` unchanged (ADR-0003). Key
  names and value spellings match the API (`1K` for `image_size`, `MEDIUM` for `thinking_level`,
  and so on). Fields that are not set are not sent (the model's default applies).
- One run returns one image (no `n`; more images come from the repeat count, ADR-0042).
- Images that are part of thinking (`part.thought`) are not outputs.
- Images stay as bytes. No base64 or API key is left in `RunResult`, exception messages, or logs.
- The key is resolved at run time (without a key, `availability` returns False and no Run is
  created).
"""

from __future__ import annotations

from typing import Any

import httpx
from google import genai
from google.genai import errors as genai_errors
from google.genai import types
from sqlalchemy.orm import Session

from app.config import Settings, get_settings
from app.domain import gemini_settings
from app.domain.secret_values import redact_secret_text
from app.i18n import t
from app.providers.base import (
    ModelCapabilities,
    OperationCapabilities,
    ParamDef,
    ProgressCallback,
    ProviderCapabilities,
    ProviderError,
    RunDraft,
    RunOutputImage,
    RunRequest,
    RunResult,
)

PROVIDER_NAME = "gemini"
MODEL_NANO_BANANA_3 = "gemini-nano-banana-3"

# ADR-0064 section 3: the values offered in stage 1. 8K is upscaled (and costs much more), so
# decide on it after estimated prices (stage 3) are in.
IMAGE_SIZES = ["512", "1K", "2K", "4K"]
ASPECT_RATIOS = [
    "1:1",
    "2:3",
    "3:2",
    "3:4",
    "4:3",
    "4:5",
    "5:4",
    "9:16",
    "16:9",
    "21:9",
    "1:4",
    "4:1",
    "1:8",
    "8:1",
]
# Offer only the three levels in the developer guide (the SDK's type also has LOW and XHIGH).
THINKING_LEVELS = ["MINIMAL", "MEDIUM", "HIGH"]
PERSON_GENERATIONS = ["ALLOW_ALL", "ALLOW_ADULT", "ALLOW_NONE"]

# ADR-0064 section 3: the limit on reference images. The official limit is unconfirmed (the guide's
# example uses six). Check it with the real API and adjust.
MAX_INPUT_IMAGES = 14
# The limit per input image (sent inline; kept small because the whole request is limited to
# about 20MB).
MAX_INPUT_IMAGE_BYTES = 7 * 1024 * 1024
PROMPT_MAX_LENGTH = 32_000
# Attempts for 429 and 5xx, including the first one.
RETRY_ATTEMPTS = 3

# Finish reasons (`FinishReason`) that mean generation was stopped for safety.
_CONTENT_FILTER_FINISH_REASONS = {
    "SAFETY",
    "IMAGE_SAFETY",
    "PROHIBITED_CONTENT",
    "IMAGE_PROHIBITED_CONTENT",
    "BLOCKLIST",
    "SPII",
    "RECITATION",
    "IMAGE_RECITATION",
}
# The maximum length of response text put into an error message.
_TEXT_DETAIL_MAX = 300


def _params() -> list[ParamDef]:
    return [
        ParamDef(
            name="image_size",
            type="enum",
            label=t("gemini.params.imageSize"),
            choices=IMAGE_SIZES,
            default="1K",
            widget="segmented",
            description=t("gemini.params.imageSizeDescription"),
        ),
        ParamDef(
            name="aspect_ratio",
            type="enum",
            label=t("gemini.params.aspectRatio"),
            choices=ASPECT_RATIOS,
            description=t("gemini.params.aspectRatioDescription"),
        ),
        ParamDef(
            name="thinking_level",
            type="enum",
            label=t("gemini.params.thinkingLevel"),
            choices=THINKING_LEVELS,
            choice_labels={
                "MINIMAL": t("gemini.params.thinkingMinimal"),
                "MEDIUM": t("gemini.params.thinkingMedium"),
                "HIGH": t("gemini.params.thinkingHigh"),
            },
            default="MEDIUM",
            widget="segmented",
            description=t("gemini.params.thinkingLevelDescription"),
        ),
        ParamDef(
            name="person_generation",
            type="enum",
            label=t("gemini.params.personGeneration"),
            choices=PERSON_GENERATIONS,
            choice_labels={
                "ALLOW_ALL": t("gemini.params.personAllowAll"),
                "ALLOW_ADULT": t("gemini.params.personAllowAdult"),
                "ALLOW_NONE": t("gemini.params.personAllowNone"),
            },
            description=t("gemini.params.personGenerationDescription"),
        ),
    ]


def build_capabilities() -> ProviderCapabilities:
    params = _params()
    model = ModelCapabilities(
        model=MODEL_NANO_BANANA_3,
        label="Nano Banana 3",
        description=t("gemini.models.nanoBanana3"),
        quality_choices=[],
        operations=[
            OperationCapabilities(
                operation="generate", params=params, max_input_images=0, min_input_images=0
            ),
            # Stage 1 has reference images only. Masked edits are stage 2 (ADR-0064 section 3).
            OperationCapabilities(
                operation="edit",
                params=params,
                max_input_images=MAX_INPUT_IMAGES,
                min_input_images=1,
                supports_mask=False,
            ),
        ],
    )
    return ProviderCapabilities(
        provider=PROVIDER_NAME,
        label="Gemini",
        models=[model],
        default_model=MODEL_NANO_BANANA_3,
        default_size=None,
        size=None,
        prompt_max_length=PROMPT_MAX_LENGTH,
        n_min=1,
        n_max=1,
        partial_images_min=0,
        partial_images_max=0,
        max_input_image_bytes=MAX_INPUT_IMAGE_BYTES,
        max_input_images=MAX_INPUT_IMAGES,
    )


class GeminiProvider:
    """The Gemini implementation of the `ImageProvider` protocol.

    The client is cached per key and rebuilt on the next run after the key changes on the screen.
    `client` lets tests inject a fake (so the real API is never called).
    """

    name = PROVIDER_NAME
    label = "Gemini"
    # `requires_api_key` marks the OpenAI key pre-check (ADR-0012), so it is False here.
    # Whether a Gemini key exists is checked in `availability`.
    requires_api_key = False
    # Estimated prices are stage 3 (ADR-0064 section 3).
    supports_pricing = False

    def __init__(self, settings: Settings | None = None, client: Any | None = None) -> None:
        self._settings = settings
        self._injected_client = client
        self._cached_client: genai.Client | None = None
        self._cached_key: str | None = None

    def _current_settings(self) -> Settings:
        return self._settings or get_settings()

    def capabilities(self) -> ProviderCapabilities:
        return build_capabilities()

    def availability(self) -> tuple[bool, str | None]:
        if self._injected_client is not None:
            return True, None
        api_key, _source = gemini_settings.resolve_key(self._current_settings())
        if not api_key:
            return False, t("gemini.missingApiKey")
        return True, None

    def finalize_params(self, db: Session, draft: RunDraft) -> dict[str, Any]:
        # Store the values as sent (ADR-0003). Do not fill in defaults.
        return dict(draft.params)

    def repeat_seed(self, first_params: dict[str, Any], index: int) -> int | None:
        # No seed (ADR-0064 section 3).
        return None

    def _resolve_client(self) -> Any:
        if self._injected_client is not None:
            return self._injected_client
        settings = self._current_settings()
        api_key, _source = gemini_settings.resolve_key(settings)
        if not api_key:
            raise ProviderError(code="missingApiKey", message=t("gemini.missingApiKey"))
        if self._cached_client is None or self._cached_key != api_key:
            self._cached_client = genai.Client(
                api_key=api_key,
                http_options=types.HttpOptions(
                    timeout=int(settings.gemini_timeout_seconds * 1000),
                    retry_options=types.HttpRetryOptions(attempts=RETRY_ATTEMPTS),
                ),
            )
            self._cached_key = api_key
        return self._cached_client

    async def execute(self, run: RunRequest, on_progress: ProgressCallback) -> RunResult:
        client = self._resolve_client()
        contents = _build_contents(run)
        config = build_config(run.params)
        try:
            response = await client.aio.models.generate_content(
                model=run.model, contents=contents, config=config
            )
        except ProviderError:
            raise
        except genai_errors.APIError as e:
            raise _convert_api_error(e) from e
        except (TimeoutError, httpx.TimeoutException, httpx.TransportError) as e:
            raise ProviderError(code="connectionError", message=t("gemini.connectionFailed")) from e
        return result_from_response(response)


def build_config(params: dict[str, Any]) -> types.GenerateContentConfig:
    """Build the config to send from `run.params`. Fields that are not set are not sent."""
    image_config: dict[str, Any] = {}
    for key in ("image_size", "aspect_ratio", "person_generation"):
        if params.get(key) is not None:
            image_config[key] = params[key]
    config: dict[str, Any] = {"response_modalities": ["TEXT", "IMAGE"]}
    if image_config:
        config["image_config"] = types.ImageConfig(**image_config)
    if params.get("thinking_level") is not None:
        config["thinking_config"] = types.ThinkingConfig(thinking_level=params["thinking_level"])
    return types.GenerateContentConfig(**config)


def _build_contents(run: RunRequest) -> list[Any]:
    contents: list[Any] = [run.prompt]
    if run.operation == "generate":
        return contents
    images = sorted((i for i in run.inputs if i.role == "image"), key=lambda i: i.position)
    if not images:
        raise ProviderError(code="providerError", message=t("gemini.editRequiresImageInput"))
    contents.extend(types.Part.from_bytes(data=i.data, mime_type=i.mime) for i in images)
    return contents


def result_from_response(response: Any) -> RunResult:
    """Take the output images from the response. If there are none, raise an error that says why."""
    request_id = getattr(response, "response_id", None)
    usage = _usage_to_dict(getattr(response, "usage_metadata", None))

    feedback = getattr(response, "prompt_feedback", None)
    block_reason = _enum_value(getattr(feedback, "block_reason", None))
    if block_reason:
        raise ProviderError(
            code="contentFilter",
            message=t("gemini.contentFilterRejected", reason=block_reason),
            request_id=request_id,
        )

    outputs: list[RunOutputImage] = []
    texts: list[str] = []
    finish_reasons: list[str] = []
    for candidate in getattr(response, "candidates", None) or []:
        reason = _enum_value(getattr(candidate, "finish_reason", None))
        if reason:
            finish_reasons.append(reason)
        content = getattr(candidate, "content", None)
        for part in getattr(content, "parts", None) or []:
            if getattr(part, "thought", None):
                continue
            blob = getattr(part, "inline_data", None)
            if blob is not None and getattr(blob, "data", None):
                outputs.append(RunOutputImage(data=blob.data, mime=blob.mime_type or "image/png"))
            elif getattr(part, "text", None):
                texts.append(part.text)

    if outputs:
        return RunResult(outputs=outputs, usage=usage, provider_request_id=request_id)

    filtered = next((r for r in finish_reasons if r in _CONTENT_FILTER_FINISH_REASONS), None)
    if filtered:
        raise ProviderError(
            code="contentFilter",
            message=t("gemini.contentFilterRejected", reason=filtered),
            request_id=request_id,
        )
    detail = " ".join(texts).strip()
    if len(detail) > _TEXT_DETAIL_MAX:
        detail = detail[:_TEXT_DETAIL_MAX] + "…"
    message = (
        t("gemini.noImagesReturnedWithText", detail=detail)
        if detail
        else t("gemini.noImagesReturned")
    )
    raise ProviderError(
        code="providerError", message=redact_secret_text(message), request_id=request_id
    )


def _enum_value(value: Any) -> str | None:
    if value is None:
        return None
    raw = getattr(value, "value", value)
    text = str(raw)
    if not text or text.endswith("_UNSPECIFIED"):
        return None
    return text


def _usage_to_dict(usage: Any) -> dict[str, Any] | None:
    if usage is None:
        return None
    if hasattr(usage, "model_dump"):
        return usage.model_dump(mode="json", exclude_none=True)
    return dict(usage)


def _convert_api_error(e: genai_errors.APIError) -> ProviderError:
    """Convert an SDK exception to a `ProviderError`. The message never contains the API key."""
    code = getattr(e, "code", None)
    status = getattr(e, "status", None) or ""
    detail = getattr(e, "message", None) or ""
    if code == 429:
        return ProviderError(code="rateLimited", message=t("gemini.rateLimited"))
    if code in (401, 403) or (code == 400 and "api key" in detail.lower()):
        return ProviderError(code="authError", message=t("gemini.authFailed"))
    label = f"{code} {status}".strip()
    return ProviderError(
        code="providerError",
        message=redact_secret_text(t("gemini.apiError", label=label, detail=detail)),
    )
