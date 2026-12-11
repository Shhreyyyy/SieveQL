from __future__ import annotations

import io
import sys
import time
from pathlib import Path

import pytest

BACKEND_ROOT = Path(__file__).resolve().parents[1]
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from app.db import SessionManager, _ManagedTTLCache  # noqa: E402


def test_size_eviction_invokes_callback() -> None:
    evicted: list[object] = []
    cache: _ManagedTTLCache = _ManagedTTLCache(2, 60, evicted.append)

    first, second, third = object(), object(), object()
    cache["a"] = first
    cache["b"] = second
    cache["c"] = third

    assert evicted == [first]
    assert list(cache.keys()) == ["b", "c"]


def test_ttl_expiry_invokes_callback() -> None:
    evicted: list[object] = []
    cache: _ManagedTTLCache = _ManagedTTLCache(2, 0.05, evicted.append)

    cached = object()
    cache["a"] = cached
    time.sleep(0.08)

    expired = cache.expire()

    assert [key for key, _ in expired] == ["a"]
    assert evicted == [cached]
    assert len(cache) == 0


def test_clear_invokes_callback_for_every_value() -> None:
    evicted: list[object] = []
    cache: _ManagedTTLCache = _ManagedTTLCache(3, 60, evicted.append)

    values = [object(), object()]
    cache["a"] = values[0]
    cache["b"] = values[1]

    cache.clear()

    assert evicted == values
    assert len(cache) == 0


def test_deleting_missing_key_still_raises() -> None:
    cache: _ManagedTTLCache = _ManagedTTLCache(1, 60, lambda _value: None)

    with pytest.raises(KeyError):
        del cache["missing"]


def test_upload_eviction_closes_connection_and_removes_temp_files() -> None:
    manager = SessionManager()
    sessions = []
    try:
        for index in range(16):
            stream = io.BytesIO(b"city,amount\nPune,100\nMumbai,200\n")
            sessions.append(
                manager.create_upload(
                    stream, f"upload_{index}.csv", max_bytes=1024 * 1024
                )
            )

        evicted = sessions[0]
        assert len(sessions) == 16
        assert len(manager.upload_cache) == 15
        assert evicted.temp_path is None
        with pytest.raises(Exception):
            evicted.conn.execute("SELECT 1")
        assert sessions[-1].temp_path is None
        assert sessions[-1].conn.execute("SELECT COUNT(*) FROM dataset").fetchone()[0] == 2
    finally:
        manager.close()


def test_builtin_dataset_download_endpoint() -> None:
    from fastapi.testclient import TestClient

    from app.main import app

    with TestClient(app) as client:
        response = client.get("/api/datasets/ecommerce_orders/download")
        assert response.status_code == 200
        assert response.headers["content-type"].startswith("text/csv")
        assert response.headers["content-disposition"].endswith(
            'filename="ecommerce_orders.csv"'
        )
        assert b"," in response.content

        fintech = client.get("/api/datasets/fintech_transactions/download")
        assert fintech.status_code == 200
        assert fintech.headers["content-type"].startswith("text/csv")

        unknown = client.get("/api/datasets/not_a_dataset/download")
        assert unknown.status_code == 404

        traversal = client.get("/api/datasets/..%2F..%2Fetc%2Fpasswd/download")
        assert traversal.status_code == 404
