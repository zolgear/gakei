"""1分あたりの上限(RPM / IPM)と、429 を受けたモデルの一時停止(ADR-0065)。

直近 60 秒に送ったリクエストをプロセスの中に覚え、`RunLimits` の枠に空きがあるかを答える。
待ち行列と同じく1プロセスで動く前提(ADR-0008)。runner は Run の取り出しを別のスレッドで行うので、
ロックで守る。
"""

from __future__ import annotations

import threading
import time
from collections import Counter
from collections.abc import Callable, Hashable, Iterator
from contextlib import contextmanager
from dataclasses import dataclass

from app.domain.run_limits import Pool, RunLimits

WINDOW_SECONDS = 60.0
# 429 の後に送り直すときの間隔(秒)。待っていた Run を一度に送って、また 429 にしない。
_RESEND_SPACING_SECONDS = 1.0


@dataclass(frozen=True)
class _Sent:
    model: str
    images: int
    at: float


class RateGate:
    def __init__(self, clock: Callable[[], float] = time.monotonic) -> None:
        self._clock = clock
        self._lock = threading.RLock()
        self._sent: dict[Hashable, _Sent] = {}
        self._paused_until: dict[str, float] = {}
        # 429 の後、送り直しを待っている Run の数(モデルごと)。
        self._waiting: Counter[str] = Counter()

    def now(self) -> float:
        return self._clock()

    def record(self, key: Hashable, model: str, images: int, *, age: float = 0.0) -> None:
        """送ったこと(または送ると決めたこと)を記録する。同じ `key` なら時刻を改める。"""
        with self._lock:
            self._sent[key] = _Sent(model, images, self._clock() - age)

    def forget(self, key: Hashable) -> None:
        """送らずに終わった分を戻す。"""
        with self._lock:
            self._sent.pop(key, None)

    def full_pools(self, limits: RunLimits, model: str, images: int) -> list[Pool]:
        """`images` 枚の Run を足すと上限を超える枠。空なら今送ってよい。

        1回の枚数が上限より多い Run は、枠が空のときに送る(いつまでも送れないのを避ける)。
        """
        with self._lock:
            cutoff = self._clock() - WINDOW_SECONDS
            for key in [k for k, sent in self._sent.items() if sent.at <= cutoff]:
                del self._sent[key]
            result: list[Pool] = []
            for pool in limits.pools(model):
                counted = [
                    sent
                    for sent in self._sent.values()
                    if (
                        sent.model == pool.model
                        if pool.model is not None
                        else limits.own_limit(pool.unit, sent.model) is None
                    )
                ]
                if pool.unit == "requests":
                    used, needed = len(counted), 1
                else:
                    used, needed = sum(sent.images for sent in counted), images
                if used > 0 and used + needed > pool.limit:
                    result.append(pool)
            return result

    def pause(self, model: str, seconds: float) -> None:
        """`model` を `seconds` の間止める(すでにもっと先まで止めていれば、そのまま)。"""
        with self._lock:
            until = self._clock() + seconds
            self._paused_until[model] = max(self._paused_until.get(model, until), until)

    def is_paused(self, model: str) -> bool:
        with self._lock:
            until = self._paused_until.get(model)
            if until is None:
                return False
            if until <= self._clock():
                del self._paused_until[model]
                return False
            return True

    def can_start(self, model: str) -> bool:
        """新しい Run を始めてよいか。止めている間と、送り直しを待つ Run がある間は始めない。"""
        with self._lock:
            return self._waiting[model] == 0 and not self.is_paused(model)

    def reserved_pools(self, limits: RunLimits) -> set[Pool]:
        """送り直しを待つ Run のために空けておく枠(待ち時間が明けたモデルの分)。"""
        with self._lock:
            return {
                pool
                for model, count in self._waiting.items()
                if count > 0 and not self.is_paused(model)
                for pool in limits.pools(model)
            }

    @contextmanager
    def waiting(self, model: str) -> Iterator[None]:
        with self._lock:
            self._waiting[model] += 1
        try:
            yield
        finally:
            with self._lock:
                self._waiting[model] -= 1

    def try_resend(self, limits: RunLimits, key: Hashable, model: str, images: int) -> bool:
        """送り直してよければ記録して True。続く送り直しとの間を少し空ける。"""
        with self._lock:
            if self.is_paused(model) or self.full_pools(limits, model, images):
                return False
            self.record(key, model, images)
            self.pause(model, _RESEND_SPACING_SECONDS)
            return True
