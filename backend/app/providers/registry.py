"""複数プロバイダーの登録簿(ADR-0013)。主プロバイダー(OpenAI。`FAKE_PROVIDER=1` のときは
fake。ADR-0017)を必ず登録する。"""

from __future__ import annotations

import ipaddress
import logging
from dataclasses import dataclass
from urllib.parse import urlparse

from sqlalchemy.orm import sessionmaker

from app.config import Settings
from app.providers import get_provider
from app.providers.base import ImageProvider

logger = logging.getLogger(__name__)


@dataclass
class ProviderRegistry:
    providers: dict[str, ImageProvider]
    primary: str

    def get(self, name: str) -> ImageProvider | None:
        return self.providers.get(name)

    @property
    def primary_provider(self) -> ImageProvider:
        return self.providers[self.primary]

    def set_provider(self, name: str, provider: ImageProvider | None) -> None:
        """ADR-0013 section 7, ADR-0038 section 6: apply a connect or disconnect from the settings
        screen without a restart.

        `provider=None` disconnects (the provider disappears from capabilities; ComfyUI's registered
        workflows and past Runs are kept). The primary provider is never disconnected, so callers
        pass only `comfyui` / `sdwebui` / `gemini` (ADR-0064 section 4).
        """
        if provider is None:
            self.providers.pop(name, None)
        else:
            self.providers[name] = provider


def is_loopback_url(url: str) -> bool:
    """ホスト部が 127.0.0.0/8、::1、localhost のいずれかどうか。"""
    host = urlparse(url).hostname
    if host is None:
        return False
    if host.lower() == "localhost":
        return True
    try:
        return ipaddress.ip_address(host).is_loopback
    except ValueError:
        return False


def build_registry(settings: Settings, session_factory: sessionmaker) -> ProviderRegistry:
    """設定からプロバイダーの登録簿を組み立てる。

    `session_factory` は、DB に登録したワークフローを読む ComfyUI プロバイダーに渡す。

    ComfyUI の接続先は起動時に一度だけ解決する(ADR-0013 7章)。DB の設定
    (`app_setting`。画面での接続・切り離し)があればそれを、無ければ環境変数
    `COMFYUI_URL` を既定値として使う。無効にしていれば登録しない。以降の接続・切り離しは
    `ProviderRegistry.set_provider` で再起動なしに反映する(`app/api/comfyui.py`)。
    """
    from app.domain.comfyui_connection import resolve_active_url

    # ADR-0017: 主プロバイダーは常に openai。FAKE_PROVIDER=1 のときだけ fake に切り替える
    # (開発・CI・確認用)。
    primary_name = "fake" if settings.fake_provider else "openai"
    providers: dict[str, ImageProvider] = {
        primary_name: get_provider(
            primary_name, moderation=settings.moderation, session_factory=session_factory
        )
    }

    with session_factory() as session:
        # 無効にしている間は登録しない(ADR-0013 7章。URL は残っている)
        comfyui_url = resolve_active_url(session, settings)

    if comfyui_url:
        if not is_loopback_url(comfyui_url):
            logger.warning(
                "ComfyUI の接続先がループバック以外を指しています(%s)。"
                "認証のない ComfyUI に入力画像とプロンプトを送信することになります。",
                comfyui_url,
            )

        from app.providers.comfyui.provider import ComfyUIProvider

        providers["comfyui"] = ComfyUIProvider(
            comfyui_url, session_factory, settings.comfyui_timeout_seconds
        )

    sdwebui = build_sdwebui_provider(settings, session_factory)
    if sdwebui is not None:
        providers["sdwebui"] = sdwebui

    gemini = build_gemini_provider(settings, session_factory)
    if gemini is not None:
        providers[gemini.name] = gemini

    return ProviderRegistry(providers=providers, primary=primary_name)


def build_sdwebui_provider(
    settings: Settings, session_factory: sessionmaker
) -> ImageProvider | None:
    """SD WebUI の接続先(ADR-0038 6章。保存値 > `SDWEBUI_URL` > 無効)を起動時に解決し、
    有効ならプロバイダーを作る(無効にしていれば作らない)。以降の接続・切り離しは
    `app/api/sdwebui.py` が `ProviderRegistry.set_provider` で反映する。"""
    from app.domain.sdwebui_connection import resolve_active_url as resolve_sdwebui_url

    with session_factory() as session:
        # 無効にしている間は登録しない(ADR-0038 6章。URL・資格情報は残っている)
        url = resolve_sdwebui_url(session, settings)
    if not url:
        return None
    if not is_loopback_url(url):
        logger.warning(
            "SD WebUI の接続先がループバック以外を指しています(%s)。"
            "入力画像とプロンプトをネットワーク越しに送信することになります。",
            url,
        )

    from app.providers.sdwebui.provider import SdWebuiProvider

    return SdWebuiProvider.from_settings(url, settings, session_factory)


def build_gemini_provider(
    settings: Settings, session_factory: sessionmaker
) -> ImageProvider | None:
    """Gemini (ADR-0064 section 4). Built only when an admin has turned it on (off by default).
    It is registered even without a key, and `availability` returns why it cannot be used. Later
    on/off changes are applied by `app/api/gemini.py` through `ProviderRegistry.set_provider`."""
    from app.domain import gemini_settings

    with session_factory() as session:
        if not gemini_settings.is_enabled(session):
            return None

    from app.providers.gemini import GeminiProvider

    return GeminiProvider(settings)
