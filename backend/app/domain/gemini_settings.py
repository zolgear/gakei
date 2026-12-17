"""Gemini(Nano Banana 3)の接続の設定(ADR-0064 4章)。

- **API キー:** 環境変数 `GEMINI_API_KEY`(`.env` を含む) > 画面で保存した値
  (`DATA_DIR/secrets.json` の `gemini_api_key`)。環境変数が有効な間は、画面から変更・削除
  できない(OpenAI と同じ。ADR-0012 Decision 4)。値は API の応答・ログ・例外のメッセージに
  一部も出さず、「設定済みか」と出どころだけを返す。
- **有効・無効:** `app_setting` の `gemini.enabled`。既定は無効(一度も保存していなければ無効)。
  キーがあっても、管理者が有効にするまで登録しない(外部への送信と課金を、管理者が決めてから
  始めるため)。
"""

from __future__ import annotations

from datetime import UTC, datetime
from typing import TYPE_CHECKING, Literal

from sqlalchemy.orm import Session

from app.domain import api_key as secrets_store
from app.domain.models import AppSetting

if TYPE_CHECKING:
    from app.config import Settings

# Gemini API の接続先のホスト(Mod の `target.host`。ADR-0051)。画面では変えられない。
API_HOST = "generativelanguage.googleapis.com"
ENABLED_KEY = "gemini.enabled"
KEY_FIELD = "gemini_api_key"

Source = Literal["env", "file"]


def _utcnow() -> datetime:
    return datetime.now(UTC)


def resolve_key(settings: Settings) -> tuple[str | None, Source | None]:
    """有効なキーとその出所。環境変数 / `.env` が常に優先。"""
    if settings.gemini_api_key:
        return settings.gemini_api_key, "env"
    file_key = secrets_store.read_secret_field(settings.data_dir, KEY_FIELD)
    if file_key:
        return file_key, "file"
    return None, None


def write_file_key(settings: Settings, api_key: str) -> None:
    secrets_store.write_secret_field(settings.data_dir, KEY_FIELD, api_key)


def delete_file_key(settings: Settings) -> None:
    secrets_store.delete_secret_field(settings.data_dir, KEY_FIELD)


def is_enabled(db: Session) -> bool:
    """管理者が有効にしているか。一度も保存していなければ無効。"""
    row = db.get(AppSetting, ENABLED_KEY)
    return row is not None and row.value is True


def set_enabled(db: Session, enabled: bool) -> None:
    row = db.get(AppSetting, ENABLED_KEY)
    if row is None:
        db.add(AppSetting(key=ENABLED_KEY, value=enabled, updated_at=_utcnow()))
    else:
        row.value = enabled
        row.updated_at = _utcnow()
    db.commit()
