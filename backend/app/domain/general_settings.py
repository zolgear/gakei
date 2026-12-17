"""Generate の moderation と ComfyUI・SD WebUI のタイムアウトを設定画面から変える(ADR-0009、
ADR-0013 7章、ADR-0038 6章)。

優先順位は ComfyUI の接続先(`app/domain/comfyui_connection.py`)と同じ3段階。

1. DB の `app_setting` に画面で保存した値があれば、常にそれが勝つ。
2. 保存された値が無ければ、環境変数(`MODERATION` / `COMFYUI_TIMEOUT_SECONDS` /
   `SDWEBUI_TIMEOUT_SECONDS`。既定値としてだけ起動時に読む)。
3. どちらも無ければ組み込みの既定値(`low` / 1800秒 / 600秒)。

環境変数の値は DB に書き込まない。変更は再起動なしで反映する。moderation は Run 作成時
(`finalize_params`)に、タイムアウトは ComfyUI の実行開始時(`execute`)に、その都度 DB を
引いて解決する(いずれも Run 1回につき高々1回の問い合わせで、SSE のイベントなど高頻度な
経路では引かない)。
"""

from __future__ import annotations

import re
from datetime import UTC, datetime
from typing import Literal, get_args

from sqlalchemy.orm import Session

from app.config import Settings
from app.domain.models import AppSetting
from app.i18n import t

MODERATION_KEY = "generation.moderation"
TIMEOUT_KEY = "comfyui.timeout_seconds"
SDWEBUI_TIMEOUT_KEY = "sdwebui.timeout_seconds"
SVG_AUTHOR_MODEL_KEY = "generation.svg_author_model"
OPENAI_HIDDEN_MODELS_KEY = "openai.hidden_models"
OPENAI_FILTER_BY_CONNECTION_KEY = "openai.filter_models_by_connection"

Moderation = Literal["auto", "low"]
_MODERATION_VALUES: tuple[Moderation, ...] = get_args(Moderation)

TIMEOUT_MIN_SECONDS = 60
TIMEOUT_MAX_SECONDS = 10800

Source = Literal["setting", "env", "default"]


class GeneralSettingsValidationError(Exception):
    """保存しようとした値が不正なときに送出する(呼び出し側の API 層で 422 にする)。"""


def _utcnow() -> datetime:
    return datetime.now(UTC)


def _get_raw_value(db: Session, key: str) -> object | None:
    row = db.get(AppSetting, key)
    if row is None:
        return None
    value = row.value
    if not isinstance(value, dict) or "value" not in value:
        return None
    return value["value"]


def _save(db: Session, key: str, value: object) -> None:
    row = db.get(AppSetting, key)
    if row is None:
        db.add(AppSetting(key=key, value={"value": value}, updated_at=_utcnow()))
    else:
        row.value = {"value": value}
        row.updated_at = _utcnow()
    db.commit()


def _delete(db: Session, key: str) -> None:
    row = db.get(AppSetting, key)
    if row is not None:
        db.delete(row)
        db.commit()


# -- moderation(Generate 専用) -----------------------------------------------


def default_moderation(settings: Settings) -> Moderation:
    """画面で一度も保存していないときの既定値(環境変数 MODERATION、無ければ組み込みの low)。"""
    return settings.moderation


def get_saved_moderation(db: Session) -> Moderation | None:
    """DB に保存された値を返す。無い、または壊れている(不正な値)なら None
    (未設定のときと同じに扱う)。"""
    value = _get_raw_value(db, MODERATION_KEY)
    if value not in _MODERATION_VALUES:
        return None
    return value  # type: ignore[return-value]


def resolve_moderation(db: Session, settings: Settings) -> tuple[Moderation, Source]:
    """有効な moderation と、その出所(setting/env/default)を返す。"""
    saved = get_saved_moderation(db)
    if saved is not None:
        return saved, "setting"
    source: Source = "env" if "moderation" in settings.model_fields_set else "default"
    return default_moderation(settings), source


def validate_moderation(value: str | None) -> None:
    """`value=None`(リセット)は常に有効。それ以外は auto/low のみ。"""
    if value is not None and value not in _MODERATION_VALUES:
        raise GeneralSettingsValidationError(t("settings.general.invalidModeration"))


def save_moderation(db: Session, value: str | None) -> None:
    """保存する。`value=None` は保存済みの行を削除する(環境変数・既定値に戻す)。

    呼び出し側(API 層)は、複数項目を含む1リクエストの一部だけが保存される事態を避けるため、
    全項目を `validate_*` で検証してからまとめて `save_*` を呼ぶ。
    """
    validate_moderation(value)
    if value is None:
        _delete(db, MODERATION_KEY)
        return
    _save(db, MODERATION_KEY, value)


# -- SVG を書くモデル(ADR-0062 2章) ---------------------------------------------
# 未設定なら既定の送り先(外部)のモデル名を使う(ADR-0063 3章)。

_SVG_AUTHOR_MODEL = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:-]{0,99}$")


def get_saved_svg_author_model(db: Session) -> str | None:
    """保存した SVG を書くモデル。無い、または壊れていれば None。"""
    value = _get_raw_value(db, SVG_AUTHOR_MODEL_KEY)
    if not isinstance(value, str) or not _SVG_AUTHOR_MODEL.match(value):
        return None
    return value


def default_svg_author_model(db: Session) -> str:
    """未設定のときに使う SVG を書くモデル(`llm_defaults.svg_author_default`)。"""
    # llm_defaults はこのモジュールを読み込むので、ここで読み込む。
    from app.domain import llm_defaults

    return llm_defaults.svg_author_default(db)


def resolve_svg_author_model(db: Session) -> tuple[str, Literal["setting", "default"]]:
    """使う SVG を書くモデルと、その出所(画面で保存した値か、既定の送り先か)。"""
    saved = get_saved_svg_author_model(db)
    if saved is not None:
        return saved, "setting"
    return default_svg_author_model(db), "default"


def validate_svg_author_model(value: str | None) -> None:
    """`value=None`(リセット)は常に有効。それ以外はモデル名の形(英数字と `._:-`、100文字まで)。"""
    if value is not None and not _SVG_AUTHOR_MODEL.match(value):
        raise GeneralSettingsValidationError(t("settings.general.invalidSvgAuthorModel"))


def save_svg_author_model(db: Session, value: str | None) -> None:
    """保存する。`value=None` は保存済みの行を削除する(組み込みの既定に戻す)。"""
    validate_svg_author_model(value)
    if value is None:
        _delete(db, SVG_AUTHOR_MODEL_KEY)
        return
    _save(db, SVG_AUTHOR_MODEL_KEY, value)


# -- OpenAI の使うモデル(ADR-0017 4章) -------------------------------------------
# 管理者が選択肢から外したモデルと、接続先のモデル一覧に無いモデルを外すかどうか。絞り込み
# そのものは `app/providers/openai_models.py`。


def get_hidden_openai_models(db: Session) -> list[str]:
    """管理者が外したモデル(定義の順)。今の定義に無い名前は捨てる。"""
    from app.providers import openai_spec

    value = _get_raw_value(db, OPENAI_HIDDEN_MODELS_KEY)
    if not isinstance(value, list):
        return []
    return [model for model in openai_spec.MODELS if model in value]


def validate_hidden_openai_models(value: list[str] | None) -> None:
    """`value=None`(リセット)は常に有効。知らないモデルと、全部を外す指定は拒否する。"""
    from app.providers import openai_spec

    if value is None:
        return
    if any(model not in openai_spec.MODELS for model in value):
        raise GeneralSettingsValidationError(t("settings.openaiModels.unknownModel"))
    if set(value) >= set(openai_spec.MODELS):
        raise GeneralSettingsValidationError(t("settings.openaiModels.allHidden"))


def save_hidden_openai_models(db: Session, value: list[str] | None) -> None:
    """保存する。`None` と空の一覧は保存済みの行を削除する(全部を出す)。"""
    from app.providers import openai_spec

    validate_hidden_openai_models(value)
    if not value:
        _delete(db, OPENAI_HIDDEN_MODELS_KEY)
        return
    _save(db, OPENAI_HIDDEN_MODELS_KEY, [m for m in openai_spec.MODELS if m in value])


def get_openai_filter_by_connection(db: Session) -> bool:
    """接続先のモデル一覧に無いモデルを外すか(既定は外す)。"""
    value = _get_raw_value(db, OPENAI_FILTER_BY_CONNECTION_KEY)
    return value if isinstance(value, bool) else True


def save_openai_filter_by_connection(db: Session, value: bool | None) -> None:
    """保存する。`None` と既定の値(True)は保存済みの行を削除する。"""
    if value is None or value is True:
        _delete(db, OPENAI_FILTER_BY_CONNECTION_KEY)
        return
    _save(db, OPENAI_FILTER_BY_CONNECTION_KEY, False)


# -- ComfyUI のタイムアウト(秒) ------------------------------------------------


def default_timeout_seconds(settings: Settings) -> int:
    """画面で一度も保存していないときの既定値(環境変数 COMFYUI_TIMEOUT_SECONDS、無ければ
    組み込みの1800秒)。"""
    return int(settings.comfyui_timeout_seconds)


def _get_saved_timeout(db: Session, key: str) -> int | None:
    value = _get_raw_value(db, key)
    if isinstance(value, bool) or not isinstance(value, int):
        return None
    if not (TIMEOUT_MIN_SECONDS <= value <= TIMEOUT_MAX_SECONDS):
        return None
    return value


def _timeout_in_range(value: int | None) -> bool:
    """`value=None`(リセット)は常に有効。それ以外は60〜10800の整数のみ。"""
    if value is None:
        return True
    return not isinstance(value, bool) and TIMEOUT_MIN_SECONDS <= value <= TIMEOUT_MAX_SECONDS


def get_saved_timeout_seconds(db: Session) -> int | None:
    """DB に保存された値を返す。無い、または壊れている(整数でない・範囲外)なら None
    (未設定のときと同じに扱う)。"""
    return _get_saved_timeout(db, TIMEOUT_KEY)


def resolve_timeout_seconds(db: Session, settings: Settings) -> tuple[int, Source]:
    """有効なタイムアウト(秒)と、その出所(setting/env/default)を返す。"""
    saved = get_saved_timeout_seconds(db)
    if saved is not None:
        return saved, "setting"
    source: Source = "env" if "comfyui_timeout_seconds" in settings.model_fields_set else "default"
    return default_timeout_seconds(settings), source


def validate_timeout_seconds(value: int | None) -> None:
    """`value=None`(リセット)は常に有効。それ以外は60〜10800の整数のみ。"""
    if not _timeout_in_range(value):
        raise GeneralSettingsValidationError(
            t(
                "settings.general.invalidTimeoutSeconds",
                min=TIMEOUT_MIN_SECONDS,
                max=TIMEOUT_MAX_SECONDS,
            )
        )


def save_timeout_seconds(db: Session, value: int | None) -> None:
    """保存する。`value=None` は保存済みの行を削除する(環境変数・既定値に戻す)。

    呼び出し側(API 層)は、複数項目を含む1リクエストの一部だけが保存される事態を避けるため、
    全項目を `validate_*` で検証してからまとめて `save_*` を呼ぶ。
    """
    validate_timeout_seconds(value)
    if value is None:
        _delete(db, TIMEOUT_KEY)
        return
    _save(db, TIMEOUT_KEY, value)


# -- SD WebUI のタイムアウト(秒。ADR-0038 6章) ----------------------------------
# 範囲と優先順位は ComfyUI と同じ。既定は 600 秒。


def default_sdwebui_timeout_seconds(settings: Settings) -> int:
    """画面で一度も保存していないときの既定値(環境変数 SDWEBUI_TIMEOUT_SECONDS、無ければ
    組み込みの600秒)。"""
    return int(settings.sdwebui_timeout_seconds)


def get_saved_sdwebui_timeout_seconds(db: Session) -> int | None:
    return _get_saved_timeout(db, SDWEBUI_TIMEOUT_KEY)


def resolve_sdwebui_timeout_seconds(db: Session, settings: Settings) -> tuple[int, Source]:
    saved = get_saved_sdwebui_timeout_seconds(db)
    if saved is not None:
        return saved, "setting"
    source: Source = "env" if "sdwebui_timeout_seconds" in settings.model_fields_set else "default"
    return default_sdwebui_timeout_seconds(settings), source


def validate_sdwebui_timeout_seconds(value: int | None) -> None:
    if not _timeout_in_range(value):
        raise GeneralSettingsValidationError(
            t(
                "settings.general.invalidSdwebuiTimeoutSeconds",
                min=TIMEOUT_MIN_SECONDS,
                max=TIMEOUT_MAX_SECONDS,
            )
        )


def save_sdwebui_timeout_seconds(db: Session, value: int | None) -> None:
    """保存する。`value=None` は保存済みの行を削除する(環境変数・既定値に戻す)。"""
    validate_sdwebui_timeout_seconds(value)
    if value is None:
        _delete(db, SDWEBUI_TIMEOUT_KEY)
        return
    _save(db, SDWEBUI_TIMEOUT_KEY, value)
