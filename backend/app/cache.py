from __future__ import annotations

import copy
import threading
import time
from typing import Any

from cachetools import TTLCache


class ResponseCache:
    """Thread-safe TTL cache for query results.

    Values are deep-copied so callers can flag cache hits without mutating stored payloads.
    """

    def __init__(self, maxsize: int = 100, ttl: int = 3_600) -> None:
        self._cache: TTLCache[tuple[str, str], dict[str, Any]] = TTLCache(
            maxsize=maxsize, ttl=ttl
        )
        self._lock = threading.Lock()

    @staticmethod
    def normalize_question(question: str) -> str:
        return " ".join(question.lower().strip().split())

    def get(self, dataset_id: str, question: str) -> dict[str, Any] | None:
        key = (dataset_id, self.normalize_question(question))
        with self._lock:
            value = self._cache.get(key)
            return copy.deepcopy(value) if value is not None else None

    def put(self, dataset_id: str, question: str, payload: dict[str, Any]) -> None:
        key = (dataset_id, self.normalize_question(question))
        with self._lock:
            self._cache[key] = copy.deepcopy(payload)

    def clear(self) -> None:
        with self._lock:
            self._cache.clear()

    def __len__(self) -> int:
        return len(self._cache)
