"""OpenAI の Run を並べて実行するときの上限の設定(ADR-0065)。

同時に実行する数と、1分あたりのリクエスト数(RPM)・画像数(IPM)を `app_setting` に持つ。
OpenAI は上限を応答で知らせず、OpenAI 互換のプロキシや Azure OpenAI ではデプロイメントや API
キーごとに値が違うので、管理者が画面で入れる。runner が Run を取り出すたびに読むので、保存すると
再起動なしで効く。

RPM と IPM は、モデルに値があればそのモデルだけで数え、無ければ共通の値で、値の無いモデルを
まとめて数える(`RunLimits.pools`)。
"""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any, Literal, NamedTuple

from sqlalchemy.orm import Session

from app.domain.models import AppSetting
from app.i18n import t

RUN_LIMITS_KEY = "openai.run_limits"

DEFAULT_MAX_CONCURRENT = 4
# GPT Image 2.5 の、画像を作れる最小のティアの値(2026-12-31 に公式のモデルのページで確認)。
DEFAULT_IMAGES_PER_MINUTE = 20

MAX_CONCURRENT_MAX = 100
PER_MINUTE_MAX = 100_000

Unit = Literal["requests", "images"]


class RunLimitsValidationError(Exception):
    """保存しようとした値が不正なときに送出する(API 層で 422 にする)。"""


class Pool(NamedTuple):
    """1分あたりの上限を数える単位。`model` が None なら共通(値の無いモデルの合計)。"""

    unit: Unit
    model: str | None
    limit: int


@dataclass(frozen=True)
class ModelLimits:
    """モデルごとの値。None は共通の値を使う。"""

    requests_per_minute: int | None = None
    images_per_minute: int | None = None


@dataclass(frozen=True)
class RunLimits:
    max_concurrent: int = DEFAULT_MAX_CONCURRENT
    # None は制限なし。
    requests_per_minute: int | None = None
    images_per_minute: int | None = DEFAULT_IMAGES_PER_MINUTE
    models: Mapping[str, ModelLimits] = field(default_factory=dict)

    def own_limit(self, unit: Unit, model: str) -> int | None:
        own = self.models.get(model)
        if own is None:
            return None
        return own.requests_per_minute if unit == "requests" else own.images_per_minute

    def pools(self, model: str) -> list[Pool]:
        """`model` の Run が使う枠(制限なしの単位は含めない)。"""
        result: list[Pool] = []
        shared: tuple[tuple[Unit, int | None], ...] = (
            ("requests", self.requests_per_minute),
            ("images", self.images_per_minute),
        )
        for unit, common in shared:
            own = self.own_limit(unit, model)
            if own is not None:
                result.append(Pool(unit, model, own))
            elif common is not None:
                result.append(Pool(unit, None, common))
        return result


def image_count(params: Mapping[str, Any] | None) -> int:
    """Run の1回の枚数(`n`)。1分あたりの画像数に数える。"""
    n = (params or {}).get("n")
    return n if isinstance(n, int) and not isinstance(n, bool) and n >= 1 else 1


def _in_range(value: object, maximum: int) -> bool:
    return isinstance(value, int) and not isinstance(value, bool) and 1 <= value <= maximum


def _read_per_minute(raw: Mapping[str, Any], key: str, default: int | None) -> int | None:
    if key not in raw:
        return default
    value = raw[key]
    if value is None:
        return None
    return value if _in_range(value, PER_MINUTE_MAX) else default


def get_run_limits(db: Session) -> RunLimits:
    """保存した上限。無い項目と壊れた項目は既定の値にする。"""
    from app.providers import openai_spec

    row = db.get(AppSetting, RUN_LIMITS_KEY)
    raw = row.value if row is not None and isinstance(row.value, dict) else {}
    concurrent = raw.get("max_concurrent")
    raw_models = raw.get("models")
    models: dict[str, ModelLimits] = {}
    if isinstance(raw_models, dict):
        # 今の定義に無いモデルは捨てる。
        for model in openai_spec.MODELS:
            entry = raw_models.get(model)
            if isinstance(entry, dict):
                models[model] = ModelLimits(
                    requests_per_minute=_read_per_minute(entry, "requests_per_minute", None),
                    images_per_minute=_read_per_minute(entry, "images_per_minute", None),
                )
    return RunLimits(
        max_concurrent=concurrent
        if _in_range(concurrent, MAX_CONCURRENT_MAX)
        else DEFAULT_MAX_CONCURRENT,
        requests_per_minute=_read_per_minute(raw, "requests_per_minute", None),
        images_per_minute=_read_per_minute(raw, "images_per_minute", DEFAULT_IMAGES_PER_MINUTE),
        models=models,
    )


def save_run_limits(db: Session, limits: RunLimits) -> None:
    """検証して保存する(全項目を1つの行に入れる)。"""
    from app.providers import openai_spec

    if not _in_range(limits.max_concurrent, MAX_CONCURRENT_MAX):
        raise RunLimitsValidationError(
            t("settings.runLimits.invalidMaxConcurrent", max=MAX_CONCURRENT_MAX)
        )
    if any(model not in openai_spec.MODELS for model in limits.models):
        raise RunLimitsValidationError(t("settings.openaiModels.unknownModel"))
    per_minute = [limits.requests_per_minute, limits.images_per_minute]
    for own in limits.models.values():
        per_minute += [own.requests_per_minute, own.images_per_minute]
    if any(value is not None and not _in_range(value, PER_MINUTE_MAX) for value in per_minute):
        raise RunLimitsValidationError(t("settings.runLimits.invalidPerMinute", max=PER_MINUTE_MAX))

    value = {
        "max_concurrent": limits.max_concurrent,
        "requests_per_minute": limits.requests_per_minute,
        "images_per_minute": limits.images_per_minute,
        "models": {
            model: {
                "requests_per_minute": own.requests_per_minute,
                "images_per_minute": own.images_per_minute,
            }
            for model, own in limits.models.items()
            if own != ModelLimits()
        },
    }
    now = datetime.now(UTC)
    row = db.get(AppSetting, RUN_LIMITS_KEY)
    if row is None:
        db.add(AppSetting(key=RUN_LIMITS_KEY, value=value, updated_at=now))
    else:
        row.value = value
        row.updated_at = now
    db.commit()
