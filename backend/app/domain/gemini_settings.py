"""Connection settings for Gemini (Nano Banana 3) (ADR-0064 section 4).

- **API key:** the environment variable `GEMINI_API_KEY` (including `.env`) > the value saved on
  the screen (`gemini_api_key` in `DATA_DIR/secrets.json`). While the environment variable is set,
  the key cannot be changed or deleted from the screen (as with OpenAI, ADR-0012 Decision 4). No
  part of the value appears in API responses, logs, or exception messages; only whether it is set
  and its source are returned.
- **On/off:** `gemini.enabled` in `app_setting`. Off by default (off if never saved). Even with a
  key, the provider is not registered until an admin turns it on (so that sending data outside and
  billing start only after an admin decides).
"""

from __future__ import annotations

from datetime import UTC, datetime
from typing import TYPE_CHECKING, Literal

from sqlalchemy.orm import Session

from app.domain import api_key as secrets_store
from app.domain.models import AppSetting

if TYPE_CHECKING:
    from app.config import Settings

# The host of the Gemini API (the Mod `target.host`, ADR-0051). Not changeable on the screen.
API_HOST = "generativelanguage.googleapis.com"
ENABLED_KEY = "gemini.enabled"
KEY_FIELD = "gemini_api_key"

Source = Literal["env", "file"]


def _utcnow() -> datetime:
    return datetime.now(UTC)


def resolve_key(settings: Settings) -> tuple[str | None, Source | None]:
    """The effective key and its source. The environment variable / `.env` always wins."""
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
    """Whether an admin has turned it on. Off if never saved."""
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
