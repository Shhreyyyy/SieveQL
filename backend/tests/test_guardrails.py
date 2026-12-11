from __future__ import annotations

import sys
from pathlib import Path

import duckdb
import pytest

BACKEND_ROOT = Path(__file__).resolve().parents[1]
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from app.db import _load_csv_session  # noqa: E402
from app.guardrails import GuardrailViolationError, validate_and_sanitize  # noqa: E402

DATA_DIR = BACKEND_ROOT / "data"
ECOMMERCE_CSV = DATA_DIR / "ecommerce_orders.csv"


def sanitize(sql: str) -> str:
    return validate_and_sanitize(sql)


@pytest.mark.parametrize(
    "sql",
    [
        "SELECT * FROM dataset",
        "SELECT city, SUM(order_value_inr) AS revenue FROM dataset GROUP BY city ORDER BY revenue DESC",
        "SELECT category, COUNT(*) AS orders FROM dataset GROUP BY category ORDER BY orders DESC",
        "WITH city_totals AS (SELECT city, SUM(order_value_inr) AS total FROM dataset GROUP BY city) "
        "SELECT * FROM city_totals ORDER BY total DESC",
        "SELECT city, SUM(order_value_inr) AS total FROM dataset GROUP BY city "
        "UNION ALL SELECT city, 0 AS total FROM dataset WHERE 1 = 0",
    ],
)
def test_read_only_queries_pass_and_receive_limit(sql: str) -> None:
    sanitized = sanitize(sql)
    assert sanitized.upper().count(" LIMIT ") >= 1
    assert sanitized.rstrip().endswith("LIMIT 500") or "LIMIT 500" in sanitized
    assert sanitized == sanitize(sanitized)


def test_existing_limit_is_clamped_to_500() -> None:
    sanitized = sanitize("SELECT * FROM dataset ORDER BY order_value_inr DESC LIMIT 10000")
    assert "LIMIT 500" in sanitized
    assert "LIMIT 10000" not in sanitized


def test_small_existing_limit_is_preserved() -> None:
    sanitized = sanitize("SELECT * FROM dataset LIMIT 25")
    assert "LIMIT 25" in sanitized
    assert "LIMIT 500" not in sanitized


def test_non_numeric_limit_is_clamped() -> None:
    sanitized = sanitize("SELECT * FROM dataset LIMIT ALL")
    assert "LIMIT 500" in sanitized


@pytest.mark.parametrize(
    "sql",
    [
        "DROP TABLE dataset",
        "DELETE FROM dataset",
        "UPDATE dataset SET city = 'X'",
        "INSERT INTO dataset VALUES (1)",
        "ALTER TABLE dataset ADD COLUMN hacked BOOLEAN",
        "CREATE TABLE stolen AS SELECT * FROM dataset",
        "TRUNCATE TABLE dataset",
        "PRAGMA database_list",
        "ATTACH 'remote.duckdb' AS remote",
        "DETACH remote",
        "COPY dataset TO '/tmp/leak.csv' (HEADER, DELIMITER ',')",
        "SET enable_external_access = true",
        "USE memory",
        "BEGIN TRANSACTION",
        "COMMIT",
        "ROLLBACK",
        "GRANT SELECT ON dataset TO public",
        "REVOKE SELECT ON dataset FROM public",
        "MERGE INTO dataset USING dataset AS source ON true WHEN MATCHED THEN DELETE",
        "LOAD httpfs",
    ],
)
def test_destructive_ddl_and_dml_are_blocked(sql: str) -> None:
    with pytest.raises(GuardrailViolationError) as exc_info:
        sanitize(sql)
    assert exc_info.value.rule


def test_stacked_statements_are_blocked() -> None:
    with pytest.raises(GuardrailViolationError) as exc_info:
        sanitize("SELECT * FROM dataset; DROP TABLE dataset;")
    assert exc_info.value.rule == "MULTI_STATEMENT"


def test_trailing_semicolons_are_stripped() -> None:
    sanitized = sanitize("SELECT * FROM dataset;;;")
    assert "DROP" not in sanitized.upper()
    assert "LIMIT 500" in sanitized


@pytest.mark.parametrize(
    "sql",
    [
        "SELECT * FROM read_csv('/etc/passwd')",
        "SELECT * FROM read_csv_auto('/etc/passwd')",
        "SELECT * FROM read_parquet('/secret.parquet')",
        "SELECT * FROM read_json('/secret.json')",
        "SELECT glob('/etc/*')",
        "SELECT getenv('SECRET')",
        "SELECT * FROM read_csv('/etc/passwd') WHERE 1 = 1",
    ],
)
def test_file_and_environment_exfiltration_functions_are_blocked(sql: str) -> None:
    with pytest.raises(GuardrailViolationError) as exc_info:
        sanitize(sql)
    assert "FORBIDDEN_FUNCTION" in exc_info.value.rule


def test_file_path_replacement_scans_are_blocked() -> None:
    with pytest.raises(GuardrailViolationError) as exc_info:
        sanitize("SELECT * FROM '/etc/passwd'")
    assert exc_info.value.rule == "FORBIDDEN_TABLE_SOURCE"
    assert "replacement scans" in exc_info.value.message


def test_quoted_identifier_table_sources_are_allowed() -> None:
    sanitized = sanitize('SELECT * FROM "dataset"')
    assert "LIMIT 500" in sanitized


def test_empty_query_is_blocked() -> None:
    with pytest.raises(GuardrailViolationError):
        sanitize("   ")


def test_parse_errors_are_guardrail_violations() -> None:
    with pytest.raises(GuardrailViolationError) as exc_info:
        sanitize("SELECT FROM WHERE ORDER")
    assert exc_info.value.rule == "PARSE_ERROR"


def test_duckdb_external_access_is_locked_and_file_reads_fail() -> None:
    session = _load_csv_session(
        ECOMMERCE_CSV,
        dataset_id="test-session",
        filename="ecommerce_orders.csv",
        kind="builtin",
        enforce_row_cap=False,
    )
    try:
        setting = session.conn.execute(
            "SELECT current_setting('enable_external_access')"
        ).fetchone()
        assert setting is not None
        assert str(setting[0]).lower() in {"false", "0"}

        with pytest.raises(duckdb.Error):
            session.conn.execute("SELECT * FROM read_csv('/etc/passwd')").fetchall()
    finally:
        session.close()
