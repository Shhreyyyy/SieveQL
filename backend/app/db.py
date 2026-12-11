from __future__ import annotations

import os
import tempfile
import threading
import time
import uuid
from dataclasses import dataclass, field
from datetime import date, datetime, time as dt_time
from decimal import Decimal
from pathlib import Path
from typing import IO, Any

import duckdb
from cachetools import Cache, TTLCache

from .config import get_settings


settings = get_settings()


BUILTIN_DATASETS: dict[str, dict[str, Any]] = {
    "ecommerce_orders": {
        "filename": "ecommerce_orders.csv",
        "name": "E-Commerce Orders",
        "description": "2,500 Indian D2C orders across eight metros, Jan 2025 – Nov 2026.",
        "sample_prompts": [
            "Which city generated the highest delivered revenue?",
            "Show the monthly revenue trend for 2025",
            "What is the revenue share by category for delivered orders?",
            "Which payment method has the highest average order value?",
        ],
    },
    "fintech_transactions": {
        "filename": "fintech_transactions.csv",
        "name": "Fintech Transactions",
        "description": "2,500 UPI, card, IMPS and net-banking payments with fraud flags.",
        "sample_prompts": [
            "What is the total transaction amount by merchant category?",
            "Show the monthly transaction volume trend",
            "Which payment rails have the highest failure rates?",
            "What is the split of transactions by status?",
        ],
    },
}


class DatasetValidationError(ValueError):
    pass


def json_safe(value: Any) -> Any:
    if value is None or isinstance(value, (str, int, float, bool)):
        return value
    if isinstance(value, Decimal):
        return float(value)
    if isinstance(value, (datetime, date, dt_time)):
        return value.isoformat()
    if isinstance(value, uuid.UUID):
        return str(value)
    if isinstance(value, bytes):
        return value.hex()
    if isinstance(value, dict):
        return {str(key): json_safe(item) for key, item in value.items()}
    if isinstance(value, (list, tuple)):
        return [json_safe(item) for item in value]
    return str(value)


@dataclass
class DatasetSession:
    dataset_id: str
    filename: str
    conn: duckdb.DuckDBPyConnection
    columns: list[dict[str, str]]
    preview_rows: list[dict[str, Any]]
    row_count: int
    kind: str = "upload"
    temp_path: Path | None = None
    created_at: float = field(default_factory=time.monotonic)
    lock: threading.Lock = field(default_factory=threading.Lock, repr=False)

    def close(self) -> None:
        try:
            self.conn.close()
        except Exception:
            pass
        if self.temp_path is not None:
            try:
                self.temp_path.unlink(missing_ok=True)
            except OSError:
                pass
            self.temp_path = None


class _ManagedTTLCache(TTLCache[str, DatasetSession]):
    """TTLCache that invokes a cleanup callback on every removal path.

    cachetools 8 removes expired entries inside ``TTLCache.expire`` without
    going through ``__delitem__``, so each removal path is handled explicitly.
    """

    def __init__(self, maxsize: int, ttl: int, on_evict: Any) -> None:
        super().__init__(maxsize=maxsize, ttl=ttl)
        self._on_evict = on_evict

    def _cleanup(self, value: DatasetSession | None) -> None:
        if value is not None:
            self._on_evict(value)

    def __delitem__(self, key: str) -> None:
        try:
            value = Cache.__getitem__(self, key)
        except KeyError:
            value = None
        try:
            super().__delitem__(key)
        except KeyError:
            # TTLCache raises for already-expired keys *after* removing them.
            if value is None:
                raise
        self._cleanup(value)

    def expire(self, time: float | None = None) -> list[tuple[str, DatasetSession]]:
        expired = super().expire(time)
        for _, value in expired:
            self._cleanup(value)
        return expired

    def clear(self) -> None:
        for key in list(Cache.__iter__(self)):
            try:
                value = Cache.__getitem__(self, key)
            except KeyError:
                continue
            self._cleanup(value)
        super().clear()


class SessionManager:
    def __init__(self) -> None:
        self._builtins: dict[str, DatasetSession] = {}
        self._lock = threading.RLock()
        self._uploads: _ManagedTTLCache = _ManagedTTLCache(
            maxsize=settings.max_upload_sessions,
            ttl=settings.session_ttl_seconds,
            on_evict=self._evict,
        )
        self._stop = threading.Event()
        self._janitor = threading.Thread(
            target=self._cleanup_loop, name="sieveql-session-janitor", daemon=True
        )
        self._janitor.start()

    @property
    def upload_cache(self) -> _ManagedTTLCache:
        return self._uploads

    @property
    def builtin_count(self) -> int:
        return len(self._builtins)

    @staticmethod
    def _evict(session: DatasetSession) -> None:
        session.close()

    def _cleanup_loop(self) -> None:
        while not self._stop.wait(30.0):
            with self._lock:
                self._uploads.expire()

    def load_builtins(self, data_dir: Path) -> None:
        for dataset_id, definition in BUILTIN_DATASETS.items():
            csv_path = data_dir / definition["filename"]
            if not csv_path.exists():
                raise FileNotFoundError(
                    f"Missing built-in dataset {csv_path}. Run backend/data/seed_data.py first."
                )
            session = _load_csv_session(
                csv_path,
                dataset_id=dataset_id,
                filename=definition["filename"],
                kind="builtin",
                enforce_row_cap=False,
            )
            self._builtins[dataset_id] = session

    def get(self, dataset_id: str) -> DatasetSession | None:
        if dataset_id in self._builtins:
            return self._builtins[dataset_id]
        with self._lock:
            self._uploads.expire()
            return self._uploads.get(dataset_id)

    def info(self, session: DatasetSession) -> dict[str, Any]:
        definition = BUILTIN_DATASETS.get(session.dataset_id)
        if definition:
            name = definition["name"]
            description = definition["description"]
            prompts = [
                {"id": f"{session.dataset_id}-{index}", "text": text}
                for index, text in enumerate(definition["sample_prompts"], start=1)
            ]
        else:
            name = session.filename
            description = "Your uploaded CSV, held in an isolated in-memory DuckDB session."
            prompts = []

        return {
            "dataset_id": session.dataset_id,
            "name": name,
            "description": description,
            "kind": session.kind,
            "row_count": session.row_count,
            "columns": session.columns,
            "sample_prompts": prompts,
            "preview_rows": session.preview_rows,
        }

    def create_upload(self, stream: IO[bytes], filename: str, *, max_bytes: int) -> DatasetSession:
        safe_name = Path(filename).name
        suffix = Path(safe_name).suffix.lower()
        if suffix != ".csv":
            raise DatasetValidationError("Only .csv files are accepted.")

        fd, raw_path = tempfile.mkstemp(prefix="sieveql_upload_", suffix=".csv")
        temp_path = Path(raw_path)
        total = 0
        try:
            with os.fdopen(fd, "wb") as handle:
                while True:
                    chunk = stream.read(64 * 1024)
                    if not chunk:
                        break
                    total += len(chunk)
                    if total > max_bytes:
                        raise DatasetValidationError(
                            f"CSV exceeds the {max_bytes // (1024 * 1024)} MB upload limit."
                        )
                    handle.write(chunk)

            if total == 0:
                raise DatasetValidationError("The uploaded CSV is empty.")

            dataset_id = str(uuid.uuid4())
            session = _load_csv_session(
                temp_path,
                dataset_id=dataset_id,
                filename=safe_name,
                kind="upload",
                enforce_row_cap=True,
                temp_path=temp_path,
            )
        except DatasetValidationError:
            temp_path.unlink(missing_ok=True)
            raise
        except Exception as exc:
            temp_path.unlink(missing_ok=True)
            if isinstance(exc, duckdb.Error):
                raise DatasetValidationError(
                    f"The CSV could not be ingested by DuckDB: {str(exc)[:300]}"
                ) from exc
            raise

        with self._lock:
            self._uploads[dataset_id] = session
        return session

    def close(self) -> None:
        self._stop.set()
        with self._lock:
            for session in list(self._builtins.values()):
                session.close()
            self._builtins.clear()
            for session in list(self._uploads.values()):
                session.close()
            self._uploads.clear()


def _load_csv_session(
    path: Path,
    *,
    dataset_id: str,
    filename: str,
    kind: str,
    enforce_row_cap: bool,
    temp_path: Path | None = None,
) -> DatasetSession:
    conn = duckdb.connect(":memory:")
    try:
        conn.execute("SET memory_limit = '256MB';")
        conn.execute("SET threads = 2;")

        csv_reader = "read_csv_auto(?, normalize_names=true, ignore_errors=true)"
        row_cap = settings.max_upload_rows
        if enforce_row_cap:
            count_row = conn.execute(
                f"SELECT COUNT(*) FROM {csv_reader}", [str(path)]
            ).fetchone()
            total_rows = int(count_row[0]) if count_row else 0
            if total_rows == 0:
                raise DatasetValidationError("The CSV contains no data rows.")
            if total_rows > row_cap:
                raise DatasetValidationError(
                    f"CSV exceeds the {row_cap:,} row limit."
                )

        try:
            conn.execute(
                f"CREATE TABLE dataset AS SELECT * FROM {csv_reader} LIMIT {row_cap};",
                [str(path)],
            )
        finally:
            # Unlink the scratch CSV once loaded into memory.
            if temp_path is not None:
                try:
                    temp_path.unlink(missing_ok=True)
                except OSError:
                    pass
                temp_path = None

        # Lock the engine only after the local CSV has been ingested.
        conn.execute("SET enable_external_access = false;")

        column_rows = conn.execute("DESCRIBE dataset").fetchall()
        columns = [
            {"name": str(row[0]), "type": str(row[1])}
            for row in column_rows
        ]
        if not columns:
            raise DatasetValidationError("No columns could be inferred from the CSV.")

        row_count_row = conn.execute("SELECT COUNT(*) FROM dataset").fetchone()
        row_count = int(row_count_row[0]) if row_count_row else 0
        if row_count == 0:
            raise DatasetValidationError("The CSV contains no data rows.")

        preview_limit = 5 if kind == "upload" else 3
        preview_cursor = conn.execute(f"SELECT * FROM dataset LIMIT {preview_limit}")
        preview_columns = [str(item[0]) for item in (preview_cursor.description or [])]
        preview_rows = [
            {key: json_safe(value) for key, value in zip(preview_columns, row, strict=False)}
            for row in preview_cursor.fetchall()
        ]

        return DatasetSession(
            dataset_id=dataset_id,
            filename=filename,
            conn=conn,
            columns=columns,
            preview_rows=preview_rows,
            row_count=row_count,
            kind=kind,
            temp_path=temp_path,
        )
    except Exception:
        conn.close()
        raise


session_manager = SessionManager()
