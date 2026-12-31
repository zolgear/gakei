"""Per-minute limits (RPM / IPM) and pausing models that returned a 429 (ADR-0065).

Remembers the requests sent in the last 60 seconds in memory and tells whether the pools of
`RunLimits` have room. Like the queue, it assumes a single process (ADR-0008). The runner picks Runs
in another thread, so a lock protects the state.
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
# Spacing between resends after a 429, in seconds, so that the waiting Runs do not all go out at
# once and hit the limit again.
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
        # Runs waiting to resend after a 429, per model.
        self._waiting: Counter[str] = Counter()

    def now(self) -> float:
        return self._clock()

    def record(self, key: Hashable, model: str, images: int, *, age: float = 0.0) -> None:
        """Record a request that was sent (or is about to be). The same `key` updates its time."""
        with self._lock:
            self._sent[key] = _Sent(model, images, self._clock() - age)

    def forget(self, key: Hashable) -> None:
        """Give back a request that ended up not being sent."""
        with self._lock:
            self._sent.pop(key, None)

    def full_pools(self, limits: RunLimits, model: str, images: int) -> list[Pool]:
        """Pools that a Run of `images` images would take over their limit. Empty means it can go.

        A Run with more images than the limit goes when the pool is empty; otherwise it never could.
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
        """Pause `model` for `seconds` (an existing pause that ends later is kept)."""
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
        """Whether a new Run may start: not while paused, nor while a Run is waiting to resend."""
        with self._lock:
            return self._waiting[model] == 0 and not self.is_paused(model)

    def reserved_pools(self, limits: RunLimits) -> set[Pool]:
        """Pools kept free for Runs waiting to resend (models whose pause has ended)."""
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
        """Record and return True if resending is allowed. Leaves a short gap before the next."""
        with self._lock:
            if self.is_paused(model) or self.full_pools(limits, model, images):
                return False
            self.record(key, model, images)
            self.pause(model, _RESEND_SPACING_SECONDS)
            return True
