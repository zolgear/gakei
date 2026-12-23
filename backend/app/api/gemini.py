"""Gemini(Nano Banana 3。実験)の設定の API(ADR-0064 4章)。

- `GET /api/gemini/status`: 有効か、キーが設定済みか(値は一部も返さない)と、その出どころ。
- `PUT` / `DELETE /api/gemini/key`: 画面で保存するキー。環境変数 `GEMINI_API_KEY` が有効な間は
  変更・削除できない(409)。保存の前に、料金のかからない API(モデルの一覧)でキーを確かめる。
- `PUT /api/gemini/enabled`: 有効・無効。再起動なしで、登録簿と実行のレーンに反映する。

Gemini の Run が `queued` か `running` の間は、キーと有効・無効を変えさせない(409。SD WebUI と
同じ。ADR-0038 6章)。キーを確かめる処理は `get_gemini_key_validator` の Depends 経由にしてあり、
テストでは差し替えて実 API を呼ばない。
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

# キーを確かめる1回のタイムアウト(秒)。画面の操作を長く止めないよう短くする。
_VALIDATE_TIMEOUT_SECONDS = 15.0

GeminiKeyValidator = Callable[[str], Awaitable[None]]


async def _validate_key_live(api_key: str) -> None:
    """モデルの一覧(料金はかからない)を1回呼んで、キーが有効かを確かめる。

    無効なキーは 400、届かない・想定外の応答は 502。いずれもキーは保存しない。応答とログに
    キーを含めない。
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
    """テストではこの Depends を差し替えて、実 API を呼ばないようにする。"""
    return _validate_key_live


def _make_provider(settings: Settings) -> ImageProvider:
    """テストで偽のクライアントを注入するための差し替え口。"""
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
    # `runner.ensure_lane` が `asyncio.create_task` を呼ぶため、async にしている(SD WebUI と同じ)。
    _reject_if_locked(db)
    gemini_settings.set_enabled(db, body.enabled)
    if body.enabled:
        registry.set_provider(PROVIDER_NAME, _make_provider(settings))
        runner.ensure_lane(PROVIDER_NAME)
    else:
        # 過去の Run は消さない(capabilities から消えるだけ)。
        registry.set_provider(PROVIDER_NAME, None)
    return _status(db, settings, registry)
