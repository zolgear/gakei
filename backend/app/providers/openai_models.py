"""OpenAI の接続先で使えるモデルの絞り込み(ADR-0017 4章)。

モデルの定義(`openai_spec.py`)は固定だが、接続先(Base URL)が OpenAI 本体でないとき
(OpenAI 互換のプロキシ、Azure OpenAI など)は、その一部しか使えないことがある。使えない
モデルを選択肢と Run の検証から外すために、次の2つを重ねる。

1. 接続先のモデル一覧(`GET /models`。無料)に無いモデルを外す。一覧を引けない(権限の無い
   キーの 403、未対応のプロキシなど)とき、または GAKEI の知るモデルが1つも載っていないとき
   (画像のモデルを一覧に出さない接続先)は、絞らない。
2. 管理者が設定で外したモデルを外す。

一覧は裏で引いて覚える(`BackgroundRefreshCache`)。`GET /api/capabilities` も Run の作成も
待たせず、まだ分からない間は絞らない。
"""

from __future__ import annotations

import logging
from collections.abc import Callable, Iterable
from fnmatch import fnmatchcase

import httpx
import openai
from openai import OpenAI

from app.providers.background_cache import FIRST_CHECK_GRACE_SECONDS, BackgroundRefreshCache

logger = logging.getLogger(__name__)

# 接続先のモデル一覧(id の集合)。引けなかったら None。
ListedModels = frozenset[str] | None
# (API キー, Base URL) から一覧を引く関数(テストで差し替える)。
ModelLister = Callable[[str, str | None], ListedModels]

# 一覧を覚えておく時間(秒)。接続先でモデルを足したら、ほどなく選択肢に出るように短くする。
_LISTED_CACHE_SECONDS = 60.0
_LISTED_FAILURE_CACHE_SECONDS = 30.0
# 一覧の1回のタイムアウト(秒)。キーの確認(`api/settings.py`)と同じ。
_LIST_TIMEOUT_SECONDS = 15.0

__all__ = [
    "FIRST_CHECK_GRACE_SECONDS",
    "ConnectionModels",
    "ListedModels",
    "ModelLister",
    "fetch_listed_models",
    "is_listed",
    "listed_known_models",
    "usable_models",
]


def fetch_listed_models(
    api_key: str, base_url: str | None, *, http_client: httpx.Client | None = None
) -> ListedModels:
    """接続先のモデル一覧を引く。引けなければ None(例外は投げない)。

    `http_client` はテストで偽の接続先を注入するため。
    """
    client = OpenAI(
        api_key=api_key,
        base_url=base_url,
        max_retries=0,
        timeout=_LIST_TIMEOUT_SECONDS,
        http_client=http_client,
    )
    try:
        return frozenset(model.id for model in client.models.list() if isinstance(model.id, str))
    except openai.APIError as e:
        # キーや相手の応答の中身はログに出さない(例外の型と HTTP の状態だけ)。
        status = getattr(e, "status_code", None)
        logger.info(
            "OpenAI の接続先(%s)のモデル一覧を引けませんでした: %s%s",
            base_url or "OpenAI",
            type(e).__name__,
            f" (HTTP {status})" if status is not None else "",
        )
        return None
    except Exception as e:  # noqa: BLE001 - 想定外の応答の形でも、絞らないだけにする
        logger.info(
            "OpenAI の接続先(%s)のモデル一覧を読めませんでした: %s",
            base_url or "OpenAI",
            type(e).__name__,
        )
        return None
    finally:
        client.close()


def is_listed(model: str, listed: frozenset[str]) -> bool:
    """`model` が一覧に載っているか。一覧の `*` を含む名前はワイルドカードとして照合する
    (プロキシには、モデル名をワイルドカードで登録して一覧にもそのまま出すものがある)。"""
    if model in listed:
        return True
    return any("*" in pattern and fnmatchcase(model, pattern) for pattern in listed)


def listed_known_models(model_ids: Iterable[str], listed: ListedModels) -> frozenset[str] | None:
    """`model_ids` のうち一覧に載っているもの。一覧で判断できないときは None。

    一覧を引けなかったときと、1つも載っていないとき(画像のモデルを一覧に出さない接続先と
    みなす)は判断しない。
    """
    if listed is None:
        return None
    known = frozenset(model for model in model_ids if is_listed(model, listed))
    return known or None


def usable_models(
    model_ids: Iterable[str],
    *,
    listed: ListedModels,
    hidden: Iterable[str],
    filter_by_connection: bool,
) -> list[str]:
    """選択肢に出すモデル(`model_ids` の順のまま)。"""
    ids = list(model_ids)
    hidden_set = set(hidden)
    known = listed_known_models(ids, listed) if filter_by_connection else None
    return [model for model in ids if model not in hidden_set and (known is None or model in known)]


class ConnectionModels:
    """今のキーと接続先のモデル一覧を、待たずに答える。

    `credentials` は今のキーと Base URL を返す関数(キーが無ければ None)。組が変わったら
    覚えていた一覧を捨てる。
    """

    def __init__(
        self,
        credentials: Callable[[], tuple[str, str | None] | None],
        lister: ModelLister | None = None,
    ) -> None:
        self._credentials = credentials
        self._lister = lister
        self._current: tuple[str, str | None] | None = None
        self._cache: BackgroundRefreshCache[ListedModels] = BackgroundRefreshCache(
            self._fetch,
            lambda value: (
                _LISTED_CACHE_SECONDS if value is not None else _LISTED_FAILURE_CACHE_SECONDS
            ),
            name="openai-models",
        )

    def _fetch(self) -> ListedModels:
        current = self._current
        if current is None:
            return None
        # 既定の引き方は呼ぶときに名前で引く(テストが差し替えられるように)。
        return (self._lister or fetch_listed_models)(*current)

    def peek(self, *, wait_first: bool = False) -> tuple[bool, ListedModels]:
        """`(確かめ終えたか, 一覧)`。古いか無ければ裏で引き直す。

        `wait_first` は、一度も引いていないときに最初の問い合わせを短い間だけ待つ
        (`GET /api/capabilities` 用)。キーが無ければ問い合わせず、`(True, None)`。
        """
        credentials = self._credentials()
        if credentials is None:
            return True, None
        if credentials != self._current:
            self._current = credentials
            self._cache.invalidate()
        has_value, value = self._cache.peek()
        if not has_value and wait_first:
            import time

            self._cache.wait_first(time.monotonic() + FIRST_CHECK_GRACE_SECONDS)
            has_value, value = self._cache.peek()
        return has_value, value

    def wait_idle(self, timeout: float = 5.0) -> None:
        """裏の問い合わせが終わるまで待つ(テスト用)。"""
        self._cache.wait_idle(timeout)
