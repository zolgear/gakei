"""画面から OpenAI の API キーと接続先(Base URL)を設定する(ADR-0012 Decision 4、ADR-0017)。

優先順位はキー・Base URL とも `app.domain.api_key` の `resolve_key` / `resolve_base_url` に
従う: 環境変数 / `.env` が、画面で保存したファイルの値より優先する。環境変数が有効な間は
画面から変更・削除できない。

保存前に OpenAI の無料 API(モデル一覧)でキーが有効かどうかを確かめる。キーを保存するときは
その時点で有効な Base URL に対して、Base URL を保存するときは有効なキーがあればそのキーで
確認する(キーが無ければ形式の確認だけで保存する。ADR-0017 2章)。実 API を呼ぶ処理は
`get_key_validator` の Depends 経由にしてあるので、テストでは差し替えて実 API を呼ばずに済む。
"""

from __future__ import annotations

import logging
from collections.abc import Awaitable, Callable
from dataclasses import replace

import openai
from fastapi import APIRouter, Depends, HTTPException, Request
from openai import AsyncOpenAI
from sqlalchemy.orm import Session

from app.annotation.wd_models import WD_MODELS, WdModelDownloader, is_downloaded
from app.auth.deps import require_admin, require_user
from app.auth.identity import CurrentUser
from app.auth.runtime import public_base_for
from app.config import Settings
from app.deps import (
    get_annotator,
    get_clip_downloader,
    get_embedder,
    get_embedding_index_backend,
    get_provider,
    get_registry,
    get_session,
    get_settings,
    get_wd_downloader,
)
from app.domain import (
    annotation_settings,
    assistant_settings,
    embedding_settings,
    general_settings,
    llm_connections,
    mcp_settings,
    share_settings,
)
from app.domain import annotations as annotations_domain
from app.domain import api_key as api_key_domain
from app.domain import content_rating as content_rating_domain
from app.domain import embeddings as embeddings_domain
from app.domain import locality as locality_domain
from app.domain import prompt_embeddings as prompt_embeddings_domain
from app.domain import run_limits as run_limits_domain
from app.domain.schemas import (
    AnnotationBackfillResponse,
    AnnotationConnectionCalls,
    AnnotationProfile,
    AnnotationProfiles,
    AnnotationSettingsResponse,
    AnnotationSettingsUpdateRequest,
    AnnotationTarget,
    AssistantSettingsResponse,
    AssistantSettingsUpdateRequest,
    ComfyUITimeoutSetting,
    EmbeddingBackfillResponse,
    EmbeddingOnnxModelStatus,
    EmbeddingSettingsResponse,
    EmbeddingSettingsUpdateRequest,
    EmbeddingStoredCount,
    GeneralSettingsResponse,
    GeneralSettingsUpdateRequest,
    McpSettingsResponse,
    McpSettingsUpdateRequest,
    ModerationSetting,
    OnnxDownloadRequest,
    OnnxModelStatus,
    OpenAIBaseUrlStatusResponse,
    OpenAIBaseUrlUpdateRequest,
    OpenAIKeyStatusResponse,
    OpenAIKeyUpdateRequest,
    OpenAIModelRunLimits,
    OpenAIModelSetting,
    OpenAIModelsSettingsResponse,
    OpenAIModelsSettingsUpdateRequest,
    OpenAIRunLimitsResponse,
    OpenAIRunLimitsUpdateRequest,
    ProviderLocalitiesResponse,
    ProviderLocalitiesUpdateRequest,
    ProviderLocalitySetting,
    SdWebuiTimeoutSetting,
    ShareSettingsResponse,
    ShareSettingsUpdateRequest,
    SvgAuthorModelSetting,
)
from app.domain.url_origin import same_origin
from app.embedding.catalog import CLIP_MODELS, ClipModelDownloader, onnx_model_key
from app.embedding.catalog import is_downloaded as clip_is_downloaded
from app.i18n import t
from app.providers import openai_models, openai_spec
from app.providers.base import ImageProvider
from app.providers.openai_images import OpenAIImagesProvider
from app.providers.registry import ProviderRegistry
from app.worker.annotator import Annotator
from app.worker.embedder import Embedder

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/settings", tags=["settings"])

# 有効性確認の1回のタイムアウト(秒)。画面の操作を長く止めないよう、実行本体の
# タイムアウト(Settings.openai_timeout_seconds、既定600秒)より短くする。
_VALIDATE_TIMEOUT_SECONDS = 15.0

KeyValidator = Callable[[str, str | None], Awaitable[None]]


async def _validate_key_live(api_key: str, base_url: str | None) -> None:
    """OpenAI 互換の無料 API(モデル一覧)を1回呼び、キーが有効かどうかを確かめる。

    `base_url` はキーの確認先(ADR-0017: キー保存時はその時点の有効な Base URL、Base URL
    保存時はその時点の有効なキー)。無効なキー(401) は 400、それ以外の API エラー
    (ネットワーク・レート制限等)は 502 として呼び出し側に伝える。いずれの場合もキー・
    Base URL は保存しない(呼び出し元で保存前にこの関数を呼ぶ)。
    """
    client = AsyncOpenAI(
        api_key=api_key, base_url=base_url, max_retries=0, timeout=_VALIDATE_TIMEOUT_SECONDS
    )
    try:
        await client.models.list()
    except openai.AuthenticationError as e:
        raise HTTPException(status_code=400, detail=t("openai.keyInvalid")) from e
    except openai.PermissionDeniedError:
        # 403 は「認証は通ったが、この操作の権限がない」。画像の権限だけを付けた制限付きキー
        # (Missing scopes: api.model.read)がこれに当たる。キー自体は有効なので保存する。
        # 画像の権限があるかは、課金なしでは確かめられないので実行時に分かる。
        return
    except openai.APIError as e:
        # 応答には固定の区分(届かない / 応答が想定外)だけを返す。確かめる先は管理者が入れた
        # 任意の URL なので、例外の文言や相手の応答の中身を返すと、サーバーの側のネットワークの
        # ようすが分かってしまうため。詳細はサーバーのログに出す(キーは含めない)。
        logger.warning(
            "OpenAI の接続先(%s)でキーを確かめられませんでした: %s",
            base_url or "OpenAI",
            _log_detail(e),
        )
        if isinstance(e, openai.APIConnectionError):
            raise HTTPException(status_code=502, detail=t("openai.keyVerifyUnreachable")) from e
        raise HTTPException(status_code=502, detail=t("openai.keyVerifyUnexpected")) from e


def _log_detail(e: openai.APIError) -> str:
    label = e.code or e.type or e.__class__.__name__
    status = getattr(e, "status_code", None)
    return f"{label} (status={status})" if status is not None else str(label)


def get_key_validator() -> KeyValidator:
    """テストではこの Depends を差し替えて、実 API を呼ばないようにする。"""
    return _validate_key_live


def _status_response(settings: Settings, provider: ImageProvider) -> OpenAIKeyStatusResponse:
    # キーは一部も返さない。設定済みかどうかと出どころだけ。
    api_key, source = api_key_domain.resolve_key(settings)
    return OpenAIKeyStatusResponse(
        required=getattr(provider, "requires_api_key", False),
        configured=api_key is not None,
        source=source,
    )


def _reject_if_env_locked(settings: Settings) -> None:
    _, source = api_key_domain.resolve_key(settings)
    if source == "env":
        raise HTTPException(
            status_code=409,
            detail=t("openai.envKeyLocked"),
        )


@router.get(
    "/openai-key", response_model=OpenAIKeyStatusResponse, operation_id="get_openai_key_status"
)
def get_openai_key(
    settings: Settings = Depends(get_settings),
    provider: ImageProvider = Depends(get_provider),
    _user: CurrentUser = Depends(require_user),
) -> OpenAIKeyStatusResponse:
    return _status_response(settings, provider)


@router.put("/openai-key", response_model=OpenAIKeyStatusResponse, operation_id="set_openai_key")
async def set_openai_key(
    body: OpenAIKeyUpdateRequest,
    settings: Settings = Depends(get_settings),
    provider: ImageProvider = Depends(get_provider),
    validate_key: KeyValidator = Depends(get_key_validator),
    _user: CurrentUser = Depends(require_admin),
) -> OpenAIKeyStatusResponse:
    api_key = body.api_key.strip()
    if not api_key:
        raise HTTPException(status_code=400, detail=t("openai.keyEmpty"))

    _reject_if_env_locked(settings)

    # キーの確認は、その時点で有効な Base URL に対して行う(ADR-0017 2章)。
    base_url, _base_url_source = api_key_domain.resolve_base_url(settings)
    await validate_key(api_key, base_url)

    api_key_domain.write_file_key(settings.data_dir, api_key)
    return _status_response(settings, provider)


@router.delete(
    "/openai-key", response_model=OpenAIKeyStatusResponse, operation_id="delete_openai_key"
)
def delete_openai_key(
    settings: Settings = Depends(get_settings),
    provider: ImageProvider = Depends(get_provider),
    _user: CurrentUser = Depends(require_admin),
) -> OpenAIKeyStatusResponse:
    _reject_if_env_locked(settings)
    api_key_domain.delete_file_key(settings.data_dir)
    return _status_response(settings, provider)


# -- OpenAI の接続先(Base URL。ADR-0017) --------------------------------------
# キーと同じ扱い: 環境変数 / `.env` が画面で保存した値より優先し、環境変数が有効な間は
# 画面から変更・削除できない。値は秘密ではないので全文を返す(キーは一部も返さない)。


def _base_url_status_response(settings: Settings) -> OpenAIBaseUrlStatusResponse:
    base_url, source = api_key_domain.resolve_base_url(settings)
    return OpenAIBaseUrlStatusResponse(value=base_url, source=source)


def _reject_if_base_url_env_locked(settings: Settings) -> None:
    _, source = api_key_domain.resolve_base_url(settings)
    if source == "env":
        raise HTTPException(status_code=409, detail=t("openai.baseUrl.envLocked"))


@router.get(
    "/openai-base-url",
    response_model=OpenAIBaseUrlStatusResponse,
    operation_id="get_openai_base_url",
)
def get_openai_base_url(
    settings: Settings = Depends(get_settings),
) -> OpenAIBaseUrlStatusResponse:
    return _base_url_status_response(settings)


@router.put(
    "/openai-base-url",
    response_model=OpenAIBaseUrlStatusResponse,
    operation_id="set_openai_base_url",
)
async def set_openai_base_url(
    body: OpenAIBaseUrlUpdateRequest,
    settings: Settings = Depends(get_settings),
    validate_key: KeyValidator = Depends(get_key_validator),
    _user: CurrentUser = Depends(require_admin),
) -> OpenAIBaseUrlStatusResponse:
    raw = body.base_url.strip()
    if not raw:
        raise HTTPException(status_code=400, detail=t("openai.baseUrl.empty"))

    _reject_if_base_url_env_locked(settings)

    try:
        normalized = api_key_domain.normalize_base_url(raw)
    except api_key_domain.BaseUrlValidationError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    api_key_domain.warn_if_insecure_base_url(normalized)

    api_key, key_source = api_key_domain.resolve_key(settings)
    new_key = (body.api_key or "").strip() or None
    if new_key is not None and key_source == "env":
        raise HTTPException(status_code=409, detail=t("openai.envKeyLocked"))
    if api_key and new_key is None and not same_origin(normalized, _current_base_url(settings)):
        # 保存済みのキーを、保存したときと別のオリジンへ送らない(確かめの1回も含めて)。
        if key_source == "env":
            raise HTTPException(status_code=422, detail=t("openai.baseUrl.originChangeEnvKey"))
        raise HTTPException(status_code=422, detail=t("openai.baseUrl.reenterKey"))

    # 有効なキー(入れ直したならそのキー)があれば、その URL に対してキーの確認を行う。キーが
    # 無ければ形式の確認だけで保存する(ADR-0017 2章)。
    key_to_check = new_key or api_key
    if key_to_check:
        await validate_key(key_to_check, normalized)

    if new_key is not None:
        api_key_domain.write_file_key(settings.data_dir, new_key)
    api_key_domain.write_file_base_url(settings.data_dir, normalized)
    return _base_url_status_response(settings)


def _current_base_url(settings: Settings) -> str:
    """今キーを送っている先(Base URL が未設定なら OpenAI 本体)。"""
    base_url, _source = api_key_domain.resolve_base_url(settings)
    return base_url or llm_connections.OPENAI_DEFAULT_BASE_URL


@router.delete(
    "/openai-base-url",
    response_model=OpenAIBaseUrlStatusResponse,
    operation_id="delete_openai_base_url",
)
def delete_openai_base_url(
    settings: Settings = Depends(get_settings),
    _user: CurrentUser = Depends(require_admin),
) -> OpenAIBaseUrlStatusResponse:
    _reject_if_base_url_env_locked(settings)
    _api_key, key_source = api_key_domain.resolve_key(settings)
    fallback = settings.openai_base_url or llm_connections.OPENAI_DEFAULT_BASE_URL
    if key_source == "file" and not same_origin(fallback, _current_base_url(settings)):
        # 画面で保存したキーを、別のオリジン(既定の接続先)へ送らない。環境変数のキーは、既定の
        # 接続先へ送るものなので戻してよい。
        raise HTTPException(status_code=422, detail=t("openai.baseUrl.clearNeedsKeyRemoval"))
    api_key_domain.delete_file_base_url(settings.data_dir)
    return _base_url_status_response(settings)


# -- OpenAI の使うモデル(ADR-0017 4章) -------------------------------------------
# 接続先で使えないモデルを選択肢から外す。GET は全ログイン者、更新は管理者だけ。


def _openai_models_response(
    db: Session, registry: ProviderRegistry
) -> OpenAIModelsSettingsResponse:
    hidden = set(general_settings.get_hidden_openai_models(db))
    provider = registry.get("openai")
    listed = provider.listed_models()[1] if isinstance(provider, OpenAIImagesProvider) else None
    known = openai_models.listed_known_models(openai_spec.MODELS, listed)
    return OpenAIModelsSettingsResponse(
        models=[
            OpenAIModelSetting(
                model=model.model,
                label=model.label,
                hidden=model.model in hidden,
                listed=None if known is None else model.model in known,
            )
            for model in openai_spec.build_capabilities("openai").models
        ],
        filter_by_connection=general_settings.get_openai_filter_by_connection(db),
    )


@router.get(
    "/openai-models",
    response_model=OpenAIModelsSettingsResponse,
    operation_id="get_openai_models_settings",
)
def get_openai_models_settings(
    db: Session = Depends(get_session),
    registry: ProviderRegistry = Depends(get_registry),
) -> OpenAIModelsSettingsResponse:
    return _openai_models_response(db, registry)


@router.patch(
    "/openai-models",
    response_model=OpenAIModelsSettingsResponse,
    operation_id="update_openai_models_settings",
)
def update_openai_models_settings(
    body: OpenAIModelsSettingsUpdateRequest,
    db: Session = Depends(get_session),
    registry: ProviderRegistry = Depends(get_registry),
    _user: CurrentUser = Depends(require_admin),
) -> OpenAIModelsSettingsResponse:
    if body.hidden_models is not None:
        try:
            general_settings.validate_hidden_openai_models(body.hidden_models)
        except general_settings.GeneralSettingsValidationError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
        general_settings.save_hidden_openai_models(db, body.hidden_models)
    if body.filter_by_connection is not None:
        general_settings.save_openai_filter_by_connection(db, body.filter_by_connection)
    return _openai_models_response(db, registry)


# -- OpenAI concurrency and per-minute limits (ADR-0065) -------------------------


def _run_limits_response(db: Session) -> OpenAIRunLimitsResponse:
    limits = run_limits_domain.get_run_limits(db)
    return OpenAIRunLimitsResponse(
        max_concurrent=limits.max_concurrent,
        requests_per_minute=limits.requests_per_minute,
        images_per_minute=limits.images_per_minute,
        models=[
            OpenAIModelRunLimits(
                model=model.model,
                label=model.label,
                requests_per_minute=limits.own_limit("requests", model.model),
                images_per_minute=limits.own_limit("images", model.model),
            )
            for model in openai_spec.build_capabilities("openai").models
        ],
    )


@router.get(
    "/openai-run-limits",
    response_model=OpenAIRunLimitsResponse,
    operation_id="get_openai_run_limits",
)
def get_openai_run_limits(
    db: Session = Depends(get_session),
    _user: CurrentUser = Depends(require_admin),
) -> OpenAIRunLimitsResponse:
    return _run_limits_response(db)


@router.patch(
    "/openai-run-limits",
    response_model=OpenAIRunLimitsResponse,
    operation_id="update_openai_run_limits",
)
def update_openai_run_limits(
    body: OpenAIRunLimitsUpdateRequest,
    db: Session = Depends(get_session),
    _user: CurrentUser = Depends(require_admin),
) -> OpenAIRunLimitsResponse:
    limits = run_limits_domain.get_run_limits(db)
    fields_set = body.model_fields_set
    if "max_concurrent" in fields_set:
        limits = replace(
            limits,
            max_concurrent=run_limits_domain.DEFAULT_MAX_CONCURRENT
            if body.max_concurrent is None
            else body.max_concurrent,
        )
    if "requests_per_minute" in fields_set:
        limits = replace(limits, requests_per_minute=body.requests_per_minute)
    if "images_per_minute" in fields_set:
        limits = replace(limits, images_per_minute=body.images_per_minute)
    if body.models is not None:
        limits = replace(
            limits,
            models={
                item.model: run_limits_domain.ModelLimits(
                    requests_per_minute=item.requests_per_minute,
                    images_per_minute=item.images_per_minute,
                )
                for item in body.models
            },
        )
    try:
        run_limits_domain.save_run_limits(db, limits)
    except run_limits_domain.RunLimitsValidationError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return _run_limits_response(db)


# -- 接続先(`locality`。ADR-0051 3章) -------------------------------------------
# 画像のプロバイダーの接続(OpenAI、ComfyUI、SD WebUI)ごとに、外部かローカルかを決める。
# Mod を1つも有効にしていなくても設定できる。


def _provider_localities_response(db: Session, settings: Settings) -> ProviderLocalitiesResponse:
    def setting(provider: str) -> ProviderLocalitySetting:
        value, source = locality_domain.provider_locality(db, settings, provider)
        return ProviderLocalitySetting(
            value=value,
            source="connection" if source == "connection" else "default",
            default=locality_domain.default_provider_locality(provider, settings),
        )

    return ProviderLocalitiesResponse(
        openai=setting("openai"), comfyui=setting("comfyui"), sdwebui=setting("sdwebui")
    )


@router.get(
    "/provider-localities",
    response_model=ProviderLocalitiesResponse,
    operation_id="get_provider_localities",
)
def get_provider_localities(
    db: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
    _user: CurrentUser = Depends(require_admin),
) -> ProviderLocalitiesResponse:
    return _provider_localities_response(db, settings)


@router.patch(
    "/provider-localities",
    response_model=ProviderLocalitiesResponse,
    operation_id="update_provider_localities",
)
def update_provider_localities(
    body: ProviderLocalitiesUpdateRequest,
    db: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
    _user: CurrentUser = Depends(require_admin),
) -> ProviderLocalitiesResponse:
    updates = {name: getattr(body, name) for name in body.model_fields_set}
    try:
        locality_domain.save_provider_localities(db, updates)
    except locality_domain.LocalityValidationError as e:
        raise HTTPException(status_code=422, detail=str(e)) from e
    return _provider_localities_response(db, settings)


# -- 全般設定(ADR-0009、ADR-0013 7章) ------------------------------------------
# moderation(Generate 専用)と ComfyUI・SD WebUI のタイムアウトを画面から変える。


def _general_settings_response(db: Session, settings: Settings) -> GeneralSettingsResponse:
    moderation_value, moderation_source = general_settings.resolve_moderation(db, settings)
    svg_author_model, svg_author_source = general_settings.resolve_svg_author_model(db)
    timeout_value, timeout_source = general_settings.resolve_timeout_seconds(db, settings)
    sdwebui_timeout_value, sdwebui_timeout_source = (
        general_settings.resolve_sdwebui_timeout_seconds(db, settings)
    )
    return GeneralSettingsResponse(
        moderation=ModerationSetting(
            value=moderation_value,
            source=moderation_source,
            default=general_settings.default_moderation(settings),
        ),
        comfyui_timeout_seconds=ComfyUITimeoutSetting(
            value=timeout_value,
            source=timeout_source,
            default=general_settings.default_timeout_seconds(settings),
        ),
        sdwebui_timeout_seconds=SdWebuiTimeoutSetting(
            value=sdwebui_timeout_value,
            source=sdwebui_timeout_source,
            default=general_settings.default_sdwebui_timeout_seconds(settings),
        ),
        svg_author_model=SvgAuthorModelSetting(
            value=svg_author_model,
            source=svg_author_source,
            default=general_settings.default_svg_author_model(db),
        ),
    )


@router.get("/general", response_model=GeneralSettingsResponse, operation_id="get_general_settings")
def get_general_settings(
    db: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
) -> GeneralSettingsResponse:
    return _general_settings_response(db, settings)


@router.patch(
    "/general", response_model=GeneralSettingsResponse, operation_id="update_general_settings"
)
def update_general_settings(
    body: GeneralSettingsUpdateRequest,
    db: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
    _user: CurrentUser = Depends(require_admin),
) -> GeneralSettingsResponse:
    fields_set = body.model_fields_set
    try:
        # 先に全項目を検証してから保存する。片方だけ通って保存される事態を避けるため。
        if "moderation" in fields_set:
            general_settings.validate_moderation(body.moderation)
        if "comfyui_timeout_seconds" in fields_set:
            general_settings.validate_timeout_seconds(body.comfyui_timeout_seconds)
        if "sdwebui_timeout_seconds" in fields_set:
            general_settings.validate_sdwebui_timeout_seconds(body.sdwebui_timeout_seconds)
        if "svg_author_model" in fields_set:
            general_settings.validate_svg_author_model(body.svg_author_model)
    except general_settings.GeneralSettingsValidationError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    if "moderation" in fields_set:
        general_settings.save_moderation(db, body.moderation)
    if "comfyui_timeout_seconds" in fields_set:
        general_settings.save_timeout_seconds(db, body.comfyui_timeout_seconds)
    if "sdwebui_timeout_seconds" in fields_set:
        general_settings.save_sdwebui_timeout_seconds(db, body.sdwebui_timeout_seconds)
    if "svg_author_model" in fields_set:
        general_settings.save_svg_author_model(db, body.svg_author_model)
    return _general_settings_response(db, settings)


# -- MCP サーバー(ADR-0023) ----------------------------------------------------
# 有効/無効(既定は無効)と、MCP 経由で作る Run の上限(1時間あたり)。GET は全ログイン者
# (画面の表示用)、更新は管理者だけ。


def _mcp_settings_response(db: Session, request: Request) -> McpSettingsResponse:
    base = public_base_for(request)
    return McpSettingsResponse(
        enabled=mcp_settings.is_enabled(db),
        hourly_run_limit=mcp_settings.hourly_run_limit(db),
        hourly_run_limit_default=mcp_settings.DEFAULT_HOURLY_RUN_LIMIT,
        hourly_run_limit_max=mcp_settings.HOURLY_RUN_LIMIT_MAX,
        runs_last_hour=mcp_settings.count_recent_mcp_runs(db),
        endpoint_url=base + mcp_settings.MCP_PATH,
    )


@router.get("/mcp", response_model=McpSettingsResponse, operation_id="get_mcp_settings")
def get_mcp_settings(
    request: Request,
    db: Session = Depends(get_session),
) -> McpSettingsResponse:
    return _mcp_settings_response(db, request)


@router.patch("/mcp", response_model=McpSettingsResponse, operation_id="update_mcp_settings")
def update_mcp_settings(
    body: McpSettingsUpdateRequest,
    request: Request,
    db: Session = Depends(get_session),
    _user: CurrentUser = Depends(require_admin),
) -> McpSettingsResponse:
    fields_set = body.model_fields_set
    try:
        # 先に全項目を検証してから保存する(片方だけ保存される事態を避けるため)。
        if "enabled" in fields_set:
            mcp_settings.validate_enabled(body.enabled)
        if "hourly_run_limit" in fields_set:
            mcp_settings.validate_hourly_run_limit(body.hourly_run_limit)
    except mcp_settings.McpSettingsValidationError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    if "enabled" in fields_set:
        assert body.enabled is not None
        mcp_settings.save_enabled(db, body.enabled)
    if "hourly_run_limit" in fields_set:
        assert body.hourly_run_limit is not None
        mcp_settings.save_hourly_run_limit(db, body.hourly_run_limit)
    return _mcp_settings_response(db, request)


# -- 共有リンク(ADR-0029) ----------------------------------------------------------
# 有効/無効(既定は無効)。GET は全ログイン者(共有の操作を画面に出すかの判断)、更新は管理者だけ。


@router.get("/share", response_model=ShareSettingsResponse, operation_id="get_share_settings")
def get_share_settings(db: Session = Depends(get_session)) -> ShareSettingsResponse:
    return ShareSettingsResponse(enabled=share_settings.is_enabled(db))


@router.patch("/share", response_model=ShareSettingsResponse, operation_id="update_share_settings")
def update_share_settings(
    body: ShareSettingsUpdateRequest,
    db: Session = Depends(get_session),
    _user: CurrentUser = Depends(require_admin),
) -> ShareSettingsResponse:
    if "enabled" in body.model_fields_set:
        try:
            share_settings.validate_enabled(body.enabled)
        except share_settings.ShareSettingsValidationError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
        assert body.enabled is not None
        share_settings.save_enabled(db, body.enabled)
    return ShareSettingsResponse(enabled=share_settings.is_enabled(db))


# -- 自動タイトル・タグ(ADR-0024) ------------------------------------------------
# GET は全ログイン者(画面の表示用)、更新・モデルのダウンロード・一括実行は管理者だけ。
# 接続先は LLM の接続先(`app/api/llm_connections.py`。ADR-0032)にある。


def _onnx_model_statuses(
    settings: Settings, downloader: WdModelDownloader
) -> list[OnnxModelStatus]:
    statuses: list[OnnxModelStatus] = []
    for name, model in WD_MODELS.items():
        state = downloader.state(name)
        statuses.append(
            OnnxModelStatus(
                name=name,  # type: ignore[arg-type]
                size_bytes=model.size_bytes,
                memory_bytes=model.memory_bytes,
                downloaded=is_downloaded(settings.data_dir, name),
                download_status=state.status,  # type: ignore[arg-type]
                download_progress=state.progress,
                download_error=state.error if state.status == "failed" else None,
            )
        )
    return statuses


def _connection_calls(
    config: annotation_settings.AnnotationConfig, annotator: Annotator
) -> list[AnnotationConnectionCalls]:
    return [
        AnnotationConnectionCalls(
            connection_id=connection.id,
            calls_last_hour=annotator.calls_last_hour(connection.id),
        )
        for connection in config.all_connections()
    ]


def _target_view(value: annotation_settings.TargetChoice | None) -> AnnotationTarget | None:
    if value is None:
        return None
    return AnnotationTarget(connection_id=value.connection_id, model=value.model)


def _profiles_view(profiles: annotation_settings.Profiles) -> AnnotationProfiles:
    return AnnotationProfiles(
        external=AnnotationProfile(
            llm=_target_view(profiles.external_llm),
            vlm=_target_view(profiles.external_vlm),
        ),
        local=AnnotationProfile(
            llm=_target_view(profiles.local_llm),
            vlm=_target_view(profiles.local_vlm),
        ),
    )


def _annotation_settings_response(
    db: Session,
    settings: Settings,
    annotator: Annotator,
    downloader: WdModelDownloader,
) -> AnnotationSettingsResponse:
    config = annotation_settings.load(db)
    return AnnotationSettingsResponse(
        **{name: getattr(config, name) for name in annotation_settings.SCALAR_FIELDS},
        profiles=_profiles_view(config.profiles),
        onnx_models=_onnx_model_statuses(settings, downloader),
        pending_count=annotations_domain.pending_count(db),
        queued_count=annotations_domain.queued_count(db),
        calls_last_hour=annotator.calls_last_hour(),
        connection_calls=_connection_calls(config, annotator),
        usable_engines=annotations_domain.usable_engines(config, settings),  # type: ignore[arg-type]
        content_rating_model_ready=content_rating_domain.model_ready(config, settings),
        content_rating_usable=content_rating_domain.usable(config, settings),
        content_rating_pending_count=content_rating_domain.pending_count(db),
        content_rating_queued_count=content_rating_domain.queued_count(db),
    )


@router.get(
    "/annotation",
    response_model=AnnotationSettingsResponse,
    operation_id="get_annotation_settings",
)
def get_annotation_settings(
    db: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
    annotator: Annotator = Depends(get_annotator),
    downloader: WdModelDownloader = Depends(get_wd_downloader),
    _user: CurrentUser = Depends(require_user),
) -> AnnotationSettingsResponse:
    return _annotation_settings_response(db, settings, annotator, downloader)


@router.patch(
    "/annotation",
    response_model=AnnotationSettingsResponse,
    operation_id="update_annotation_settings",
)
def update_annotation_settings(
    body: AnnotationSettingsUpdateRequest,
    db: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
    annotator: Annotator = Depends(get_annotator),
    downloader: WdModelDownloader = Depends(get_wd_downloader),
    _user: CurrentUser = Depends(require_admin),
) -> AnnotationSettingsResponse:
    updates = {name: getattr(body, name) for name in body.model_fields_set if name != "profiles"}
    # null を「変更しない」ではなく不正な値として扱う(検証で 422)。組(`profiles`)は書いた
    # マスだけ変える。先に全部を検証してから保存する(一部だけ保存される事態を避ける)。
    try:
        for name, value in updates.items():
            annotation_settings.normalize_value(name, value)
        profiles = None
        if "profiles" in body.model_fields_set:
            if body.profiles is None:
                raise annotation_settings.AnnotationSettingsValidationError(
                    t("settings.annotation.invalidTarget")
                )
            profiles = annotation_settings.validate_profile_updates(
                annotation_settings.load(db),
                body.profiles.model_dump(exclude_unset=True),
            )
        annotation_settings.save(db, updates)
        if profiles is not None:
            annotation_settings.save_profiles(db, profiles)
    except annotation_settings.AnnotationSettingsValidationError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    annotator.notify()
    return _annotation_settings_response(db, settings, annotator, downloader)


def _known_onnx_model(name: str) -> str:
    if name not in WD_MODELS:
        raise HTTPException(status_code=404, detail=t("settings.annotation.unknownOnnxModel"))
    return name


@router.post(
    "/annotation/onnx/download",
    response_model=AnnotationSettingsResponse,
    status_code=202,
    operation_id="download_onnx_model",
)
async def download_onnx_model(
    body: OnnxDownloadRequest,
    db: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
    annotator: Annotator = Depends(get_annotator),
    downloader: WdModelDownloader = Depends(get_wd_downloader),
    _user: CurrentUser = Depends(require_admin),
) -> AnnotationSettingsResponse:
    """モデルを Hugging Face からバックグラウンドで取得する。進み具合は GET の `onnx_models`
    で見る。既にダウンロード中なら何もしない。"""
    name = _known_onnx_model(body.model)
    downloader.start(name)
    return _annotation_settings_response(db, settings, annotator, downloader)


@router.delete(
    "/annotation/onnx/{model}",
    response_model=AnnotationSettingsResponse,
    operation_id="delete_onnx_model",
)
def delete_onnx_model(
    model: str,
    db: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
    annotator: Annotator = Depends(get_annotator),
    downloader: WdModelDownloader = Depends(get_wd_downloader),
    _user: CurrentUser = Depends(require_admin),
) -> AnnotationSettingsResponse:
    name = _known_onnx_model(model)
    if downloader.is_downloading(name):
        raise HTTPException(status_code=409, detail=t("settings.annotation.onnxDownloading"))
    downloader.delete(name)
    return _annotation_settings_response(db, settings, annotator, downloader)


@router.post(
    "/annotation/backfill",
    response_model=AnnotationBackfillResponse,
    operation_id="backfill_annotations",
)
def backfill_annotations(
    db: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
    annotator: Annotator = Depends(get_annotator),
    _user: CurrentUser = Depends(require_admin),
) -> AnnotationBackfillResponse:
    """一度も推定していない Asset(削除済み・マスクを除く)をまとめて待ち行列に入れる。
    使えるエンジンが無ければ 409。"""
    config = annotation_settings.load(db)
    if not annotations_domain.usable_engines(config, settings):
        raise HTTPException(status_code=409, detail=t("annotations.noEngine"))
    count = annotations_domain.backfill(db)
    db.commit()
    annotator.notify()
    return AnnotationBackfillResponse(queued=count)


@router.post(
    "/annotation/content-rating/backfill",
    response_model=AnnotationBackfillResponse,
    operation_id="backfill_content_ratings",
)
def backfill_content_ratings(
    db: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
    annotator: Annotator = Depends(get_annotator),
    _user: CurrentUser = Depends(require_admin),
) -> AnnotationBackfillResponse:
    """未判定と、古い版の規則で自動判定した Asset(削除済み・マスクを除く)をまとめて
    レーティングの判定の待ち行列に入れる(ADR-0049 3章)。判定が無効、またはモデルが無ければ 409。"""
    config = annotation_settings.load(db)
    if not content_rating_domain.usable(config, settings):
        raise HTTPException(status_code=409, detail=t("contentRating.notUsable"))
    count = content_rating_domain.backfill(db)
    db.commit()
    annotator.notify()
    return AnnotationBackfillResponse(queued=count)


# -- 画像の埋め込み(ADR-0033) ---------------------------------------------------
# GET は全ログイン者(画面の表示用)、更新・モデルのダウンロードと削除・一括実行・ベクトルの
# 削除は管理者だけ。リモートの接続先は LLM の接続先(ADR-0032)から選ぶ。


def _embedding_model_statuses(
    settings: Settings,
    downloader: ClipModelDownloader,
    config: embedding_settings.EmbeddingConfig,
) -> list[EmbeddingOnnxModelStatus]:
    statuses: list[EmbeddingOnnxModelStatus] = []
    for name, model in CLIP_MODELS.items():
        state = downloader.state(name)
        statuses.append(
            EmbeddingOnnxModelStatus(
                name=name,  # type: ignore[arg-type]
                model_key=onnx_model_key(model),
                languages=list(model.languages),  # type: ignore[arg-type]
                dim=model.dim,
                size_bytes=model.size_bytes,
                memory_bytes=model.memory_bytes,
                memory_text_bytes=model.memory_text_bytes,
                license=model.license,
                heavy=model.heavy,
                many_languages=model.many_languages,
                duplicate_threshold=embedding_settings.onnx_threshold(config, name),
                duplicate_threshold_default=model.duplicate_threshold,
                downloaded=clip_is_downloaded(settings.data_dir, name),
                download_status=state.status,  # type: ignore[arg-type]
                download_progress=state.progress,
                download_error=state.error if state.status == "failed" else None,
            )
        )
    return statuses


def _embedding_settings_response(
    db: Session,
    settings: Settings,
    downloader: ClipModelDownloader,
    index_backend: str,
) -> EmbeddingSettingsResponse:
    config = embedding_settings.load(db)
    active_key = embedding_settings.active_model_key(config, settings)
    languages = None
    if config.engine == "onnx" and config.onnx_model in CLIP_MODELS:
        languages = list(CLIP_MODELS[config.onnx_model].languages)
    pending = queued = failed = 0
    if active_key is not None:
        pending = embeddings_domain.pending_count(db, active_key)
        queued = embeddings_domain.status_count(
            db,
            active_key,
            (embeddings_domain.STATUS_QUEUED, embeddings_domain.STATUS_RUNNING),
        )
        failed = embeddings_domain.status_count(db, active_key, (embeddings_domain.STATUS_FAILED,))
    # ADR-0045 6章: プロンプトの埋め込みの件数(使うモデルが対応するときだけ)。
    prompt_supported = active_key is not None and embedding_settings.prompt_supported(config)
    prompt_counts = {
        "prompt_stored_count": 0,
        "prompt_pending_count": 0,
        "prompt_queued_count": 0,
        "prompt_failed_count": 0,
    }
    if prompt_supported:
        assert active_key is not None
        prompt_counts = {
            "prompt_stored_count": prompt_embeddings_domain.stored_count(db, active_key),
            "prompt_pending_count": prompt_embeddings_domain.pending_count(db, active_key),
            "prompt_queued_count": prompt_embeddings_domain.status_count(
                db,
                active_key,
                (prompt_embeddings_domain.STATUS_QUEUED, prompt_embeddings_domain.STATUS_RUNNING),
            ),
            "prompt_failed_count": prompt_embeddings_domain.status_count(
                db, active_key, (prompt_embeddings_domain.STATUS_FAILED,)
            ),
        }
    return EmbeddingSettingsResponse(
        **{name: getattr(config, name) for name in embedding_settings.FIELDS},
        duplicate_threshold_default=embedding_settings.default_threshold(config),
        active_model_key=active_key,
        active_languages=languages,  # type: ignore[arg-type]
        usable=embedding_settings.usable(config, settings),
        index_backend=index_backend,  # type: ignore[arg-type]
        onnx_models=_embedding_model_statuses(settings, downloader, config),
        stored=[
            EmbeddingStoredCount(model_key=key, count=count, dim=dim, active=key == active_key)
            for key, count, dim in embeddings_domain.stored_counts(db)
        ],
        pending_count=pending,
        queued_count=queued,
        failed_count=failed,
        prompt_supported=prompt_supported,
        **prompt_counts,
    )


@router.get(
    "/embeddings",
    response_model=EmbeddingSettingsResponse,
    operation_id="get_embedding_settings",
)
def get_embedding_settings(
    db: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
    downloader: ClipModelDownloader = Depends(get_clip_downloader),
    index_backend: str = Depends(get_embedding_index_backend),
    _user: CurrentUser = Depends(require_user),
) -> EmbeddingSettingsResponse:
    return _embedding_settings_response(db, settings, downloader, index_backend)


_NULLABLE_EMBEDDING_FIELDS = ("remote_connection_id", "remote_model")


@router.patch(
    "/embeddings",
    response_model=EmbeddingSettingsResponse,
    operation_id="update_embedding_settings",
)
def update_embedding_settings(
    body: EmbeddingSettingsUpdateRequest,
    db: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
    downloader: ClipModelDownloader = Depends(get_clip_downloader),
    index_backend: str = Depends(get_embedding_index_backend),
    embedder: Embedder = Depends(get_embedder),
    _user: CurrentUser = Depends(require_admin),
) -> EmbeddingSettingsResponse:
    updates = {name: getattr(body, name) for name in body.model_fields_set}
    # `remote_connection_id` と `remote_model` のほかは、null を「変更しない」ではなく不正な値と
    # して扱う(検証で 422)。先に全部を検証してから保存する(一部だけ保存される事態を避ける)。
    try:
        for name, value in updates.items():
            if value is None and name not in _NULLABLE_EMBEDDING_FIELDS:
                raise embedding_settings.EmbeddingSettingsValidationError(
                    t("settings.embedding.invalidNull", name=name)
                )
        embedding_settings.save(db, updates)
    except embedding_settings.EmbeddingSettingsValidationError as exc:
        db.rollback()
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    if embedder.pgvector:
        # 使うモデルの索引(ADR-0033 4章)。
        embedder.ensure_active_index()
    embedder.notify()
    return _embedding_settings_response(db, settings, downloader, index_backend)


def _known_embedding_model(name: str) -> str:
    if name not in CLIP_MODELS:
        raise HTTPException(status_code=404, detail=t("settings.embedding.unknownOnnxModel"))
    return name


@router.post(
    "/embeddings/onnx/download",
    response_model=EmbeddingSettingsResponse,
    status_code=202,
    operation_id="download_embedding_model",
)
async def download_embedding_model(
    body: OnnxDownloadRequest,
    db: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
    downloader: ClipModelDownloader = Depends(get_clip_downloader),
    index_backend: str = Depends(get_embedding_index_backend),
    _user: CurrentUser = Depends(require_admin),
) -> EmbeddingSettingsResponse:
    """モデルを Hugging Face からバックグラウンドで取得する。進み具合は GET の `onnx_models`
    で見る。既にダウンロード中なら何もしない。"""
    name = _known_embedding_model(body.model)
    downloader.start(name)
    return _embedding_settings_response(db, settings, downloader, index_backend)


@router.delete(
    "/embeddings/onnx/{model}",
    response_model=EmbeddingSettingsResponse,
    operation_id="delete_embedding_model",
)
def delete_embedding_model(
    model: str,
    db: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
    downloader: ClipModelDownloader = Depends(get_clip_downloader),
    index_backend: str = Depends(get_embedding_index_backend),
    _user: CurrentUser = Depends(require_admin),
) -> EmbeddingSettingsResponse:
    """モデルのファイルを消す(保存済みのベクトルは消さない)。"""
    name = _known_embedding_model(model)
    if downloader.is_downloading(name):
        raise HTTPException(status_code=409, detail=t("settings.embedding.onnxDownloading"))
    downloader.delete(name)
    return _embedding_settings_response(db, settings, downloader, index_backend)


@router.post(
    "/embeddings/backfill",
    response_model=EmbeddingBackfillResponse,
    operation_id="backfill_embeddings",
)
def backfill_embeddings(
    db: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
    embedder: Embedder = Depends(get_embedder),
    _user: CurrentUser = Depends(require_admin),
) -> EmbeddingBackfillResponse:
    """使うモデルのベクトルが無い画像(削除済み・マスクを除く。失敗したものを含む)をまとめて
    待ち行列に入れる。使うモデルが対応すれば、Run のプロンプトも同じ規則で入れる(ADR-0045
    4章)。埋め込みが無効、またはモデルが使えなければ 409。"""
    config = embedding_settings.load(db)
    if not embedding_settings.usable(config, settings):
        raise HTTPException(status_code=409, detail=t("embeddings.notUsable"))
    model_key = embedding_settings.active_model_key(config, settings)
    assert model_key is not None
    count = embeddings_domain.backfill(db, model_key)
    prompt_count = 0
    if embedding_settings.prompt_supported(config):
        prompt_count = prompt_embeddings_domain.backfill(db, model_key)
    db.commit()
    response = EmbeddingBackfillResponse(queued=count, prompt_queued=prompt_count)
    embedder.notify()
    return response


@router.delete(
    "/embeddings/vectors/{model_key:path}",
    response_model=EmbeddingSettingsResponse,
    operation_id="delete_embedding_vectors",
)
def delete_embedding_vectors(
    model_key: str,
    db: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
    downloader: ClipModelDownloader = Depends(get_clip_downloader),
    index_backend: str = Depends(get_embedding_index_backend),
    embedder: Embedder = Depends(get_embedder),
    _user: CurrentUser = Depends(require_admin),
) -> EmbeddingSettingsResponse:
    """そのモデルのベクトルと計算の状態をすべて消す(画像と Run のプロンプトの両方。使っている
    モデルも消せる。画像の取り込み時や一括実行で計算し直す)。無ければ 404。"""
    count = embeddings_domain.delete_vectors(db, model_key)
    prompt_count = prompt_embeddings_domain.delete_vectors(db, model_key)
    if count == 0 and prompt_count == 0:
        db.rollback()
        raise HTTPException(status_code=404, detail=t("settings.embedding.vectorsNotFound"))
    db.commit()
    embedder.bump(model_key)
    embedder.bump(prompt_embeddings_domain.version_key(model_key))
    return _embedding_settings_response(db, settings, downloader, index_backend)


# -- 生成のアシスタント(ADR-0048 7章・9章) --------------------------------------------
# GET は全ログイン者(パネルを出すかの判断)、更新は管理者だけ。接続先は LLM の接続先
# (ADR-0032)から選ぶ。


def _assistant_settings_response(
    db: Session, request: Request, user: CurrentUser
) -> AssistantSettingsResponse:
    from app.assistant.runtime import user_key

    config = assistant_settings.load(db)
    runtime = request.app.state.assistant
    reason: str | None = None
    if not config.enabled:
        reason = "disabled"
    elif runtime.engine.requires_target:
        reason = llm_connections.connection_problem(
            db, config.connection_id, request.app.state.settings, structured_outputs=False
        )
    return AssistantSettingsResponse(
        **{
            name: getattr(config, name)
            for name in assistant_settings.FIELDS
            if name not in ("connection_id", "model")
        },
        connection_id=config.override.connection_id if config.override else None,
        model=config.override.model if config.override else None,
        hourly_request_limit_default=assistant_settings.DEFAULT_HOURLY_REQUEST_LIMIT,
        hourly_request_limit_max=assistant_settings.HOURLY_REQUEST_LIMIT_MAX,
        runs_per_message_limit_default=assistant_settings.DEFAULT_RUNS_PER_MESSAGE_LIMIT,
        runs_per_message_limit_max=assistant_settings.RUNS_PER_MESSAGE_LIMIT_MAX,
        hourly_run_limit_default=assistant_settings.DEFAULT_HOURLY_RUN_LIMIT,
        hourly_run_limit_max=assistant_settings.HOURLY_RUN_LIMIT_MAX,
        usable=reason is None,
        unusable_reason=reason,  # type: ignore[arg-type]
        structured_outputs=(
            not runtime.structured.requires_target
            or assistant_settings.structured_outputs_supported(
                db, config, request.app.state.settings
            )
        ),
        requests_last_hour=runtime.requests.count(user_key(user.id)),
        runs_last_hour=assistant_settings.count_recent_runs(db, user.id),
    )


@router.get(
    "/assistant",
    response_model=AssistantSettingsResponse,
    operation_id="get_assistant_settings",
)
def get_assistant_settings(
    request: Request,
    db: Session = Depends(get_session),
    user: CurrentUser = Depends(require_user),
) -> AssistantSettingsResponse:
    return _assistant_settings_response(db, request, user)


@router.patch(
    "/assistant",
    response_model=AssistantSettingsResponse,
    operation_id="update_assistant_settings",
)
def update_assistant_settings(
    body: AssistantSettingsUpdateRequest,
    request: Request,
    db: Session = Depends(get_session),
    user: CurrentUser = Depends(require_admin),
) -> AssistantSettingsResponse:
    # null を「変更しない」ではなく不正な値として扱う(検証で 422)。先に全部を検証してから
    # 保存する(一部だけ保存される事態を避ける)。
    updates = {name: getattr(body, name) for name in body.model_fields_set}
    try:
        assistant_settings.save(db, updates)
    except assistant_settings.AssistantSettingsValidationError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return _assistant_settings_response(db, request, user)
