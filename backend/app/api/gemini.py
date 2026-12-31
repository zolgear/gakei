"""Settings API for Gemini (Nano Banana 3, experimental) (ADR-0064 section 4).

- `GET /api/gemini/status`: whether it is on, whether a key is set (no part of the value is
  returned), and the key's source.
- `PUT` / `DELETE /api/gemini/key`: the key saved on the screen. While the environment variable
  `GEMINI_API_KEY` is set, it cannot be changed or deleted (409). Before saving, the key is checked
  with a free API (the model list).
- `PUT /api/gemini/enabled`: on/off. Applied to the registry and the execution lane without a
  restart.

While a Gemini Run is `queued` or `running`, the key and on/off cannot be changed (409, as with
SD WebUI, ADR-0038 section 6). The key check goes through the `get_gemini_key_validator` dependency,
which tests override so that the real API is never called.
"""

from __future__ import annotations

import logging
from collections.abc import Awaitable, Callable

import httpx
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth.deps import require_admin, require_user
from app.auth.identity import CurrentUser
from app.config import Settings
from app.deps import get_registry, get_runner, get_session, get_settings
from app.domain import gemini_settings
from app.domain.models import Run, RunStatus
from app.domain.schemas import GeminiEnabledRequest, GeminiKeyUpdateRequest, GeminiStatusResponse
from app.i18n import t
from app.providers.base import ImageProvider
from app.providers.registry import ProviderRegistry
from app.worker.runner import Runner

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/gemini", tags=["gemini"])

PROVIDER_NAME = "gemini"

# Timeout in seconds for one key check. Kept short so the screen is not blocked for long.
_VALIDATE_TIMEOUT_SECONDS = 15.0

GeminiKeyValidator = Callable[[str], Awaitable[None]]


async def _validate_key_live(api_key: str) -> None:
    """Check whether the key is valid with one call to the model list (free of charge).

    An invalid key gives 400; an unreachable API or an unexpected response gives 502. The key is not
    saved in either case, and it never appears in responses or logs.
    """
    from google import genai
    from google.genai import errors as genai_errors
    from google.genai import types

    client = genai.Client(
        api_key=api_key,
        http_options=types.HttpOptions(timeout=int(_VALIDATE_TIMEOUT_SECONDS * 1000)),
    )
    try:
        pager = await client.aio.models.list(config={"page_size": 1})
        async for _model in pager:
            break
    except genai_errors.ClientError as e:
        if e.code in (400, 401, 403):
            raise HTTPException(status_code=400, detail=t("gemini.keyInvalid")) from e
        logger.warning("Gemini のキーを確かめられませんでした(status=%s)", e.code)
        raise HTTPException(status_code=502, detail=t("gemini.keyVerifyUnexpected")) from e
    except genai_errors.APIError as e:
        logger.warning("Gemini のキーを確かめられませんでした(status=%s)", e.code)
        raise HTTPException(status_code=502, detail=t("gemini.keyVerifyUnexpected")) from e
    except (httpx.TimeoutException, httpx.TransportError) as e:
        logger.warning("Gemini のキーを確かめられませんでした: %s", e.__class__.__name__)
        raise HTTPException(status_code=502, detail=t("gemini.keyVerifyUnreachable")) from e


def get_gemini_key_validator() -> GeminiKeyValidator:
    """Tests override this dependency so that the real API is never called."""
    return _validate_key_live


def _make_provider(settings: Settings) -> ImageProvider:
    """A hook for tests to inject a fake client."""
    from app.providers.gemini import GeminiProvider

    return GeminiProvider(settings)


def _is_locked(db: Session) -> bool:
    return (
        db.execute(
            select(Run.id)
            .where(
                Run.provider == PROVIDER_NAME,
                Run.status.in_((RunStatus.QUEUED, RunStatus.RUNNING)),
            )
            .limit(1)
        ).first()
        is not None
    )


def _reject_if_locked(db: Session) -> None:
    if _is_locked(db):
        raise HTTPException(status_code=409, detail=t("gemini.locked"))


def _reject_if_env_locked(settings: Settings) -> None:
    _, source = gemini_settings.resolve_key(settings)
    if source == "env":
        raise HTTPException(status_code=409, detail=t("gemini.envKeyLocked"))


def _status(db: Session, settings: Settings, registry: ProviderRegistry) -> GeminiStatusResponse:
    api_key, source = gemini_settings.resolve_key(settings)
    enabled = gemini_settings.is_enabled(db)
    provider = registry.get(PROVIDER_NAME)
    available = provider is not None and provider.availability()[0]
    return GeminiStatusResponse(
        enabled=enabled,
        key_configured=api_key is not None,
        key_source=source,
        available=available,
        locked=_is_locked(db),
    )


@router.get("/status", response_model=GeminiStatusResponse, operation_id="get_gemini_status")
def get_gemini_status(
    db: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
    registry: ProviderRegistry = Depends(get_registry),
    _user: CurrentUser = Depends(require_user),
) -> GeminiStatusResponse:
    return _status(db, settings, registry)


@router.put("/key", response_model=GeminiStatusResponse, operation_id="set_gemini_key")
async def set_gemini_key(
    body: GeminiKeyUpdateRequest,
    db: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
    registry: ProviderRegistry = Depends(get_registry),
    validate_key: GeminiKeyValidator = Depends(get_gemini_key_validator),
    _user: CurrentUser = Depends(require_admin),
) -> GeminiStatusResponse:
    api_key = body.api_key.strip()
    if not api_key:
        raise HTTPException(status_code=400, detail=t("gemini.keyEmpty"))
    _reject_if_env_locked(settings)
    _reject_if_locked(db)
    await validate_key(api_key)
    gemini_settings.write_file_key(settings, api_key)
    return _status(db, settings, registry)


@router.delete("/key", response_model=GeminiStatusResponse, operation_id="delete_gemini_key")
def delete_gemini_key(
    db: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
    registry: ProviderRegistry = Depends(get_registry),
    _user: CurrentUser = Depends(require_admin),
) -> GeminiStatusResponse:
    _reject_if_env_locked(settings)
    _reject_if_locked(db)
    gemini_settings.delete_file_key(settings)
    return _status(db, settings, registry)


@router.put("/enabled", response_model=GeminiStatusResponse, operation_id="set_gemini_enabled")
async def set_gemini_enabled(
    body: GeminiEnabledRequest,
    db: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
    registry: ProviderRegistry = Depends(get_registry),
    runner: Runner = Depends(get_runner),
    _user: CurrentUser = Depends(require_admin),
) -> GeminiStatusResponse:
    # Async because `runner.ensure_lane` calls `asyncio.create_task` (as with SD WebUI).
    _reject_if_locked(db)
    gemini_settings.set_enabled(db, body.enabled)
    if body.enabled:
        registry.set_provider(PROVIDER_NAME, _make_provider(settings))
        runner.ensure_lane(PROVIDER_NAME)
    else:
        # Past Runs are kept (the provider only disappears from capabilities).
        registry.set_provider(PROVIDER_NAME, None)
    return _status(db, settings, registry)
