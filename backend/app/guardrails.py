from __future__ import annotations

import threading
import time
from concurrent.futures import ThreadPoolExecutor
from concurrent.futures import TimeoutError as FutureTimeoutError
from dataclasses import dataclass
from typing import Any

import duckdb
from sqlglot import exp, parse
from sqlglot.errors import ParseError


class GuardrailViolationError(ValueError):
    """Raised when generated SQL is unsafe or structurally invalid."""

    def __init__(self, rule: str, message: str) -> None:
        super().__init__(message)
        self.rule = rule
        self.message = message


class QueryTimeoutError(TimeoutError):
    pass


class QueryExecutionError(RuntimeError):
    pass


_FORBIDDEN_NODE_NAMES = {
    "Drop",
    "Delete",
    "Update",
    "Insert",
    "Alter",
    "AlterTable",
    "Create",
    "Attach",
    "Detach",
    "Copy",
    "Command",
    "Pragma",
    "Load",
    "Merge",
    "Truncate",
    "TruncateTable",
    "Grant",
    "Revoke",
    "Set",
    "Use",
    "Transaction",
    "Commit",
    "Rollback",
    "Export",
    "Import",
    "Install",
    "Analyze",
    "Vacuum",
    "Kill",
    "Call",
}

_FORBIDDEN_FUNCTIONS = {
    "read_csv",
    "read_csv_auto",
    "read_parquet",
    "read_json",
    "read_json_auto",
    "read_ndjson",
    "glob",
    "getenv",
    "httpfs",
    "install",
    "load",
    "query",
    "query_table",
}

_FORBIDDEN_NODE_TYPES = tuple(
    node_type
    for node_type in (getattr(exp, name, None) for name in _FORBIDDEN_NODE_NAMES)
    if isinstance(node_type, type)
)

_QUERY_EXECUTOR = ThreadPoolExecutor(max_workers=4, thread_name_prefix="sieveql-query")


@dataclass(slots=True)
class QueryResult:
    columns: list[str]
    rows: list[dict[str, Any]]
    execution_ms: float


def _is_read_only_expression(node: exp.Expression) -> bool:
    if isinstance(node, exp.Select):
        return True
    if isinstance(node, exp.SetOperation):
        return _is_read_only_expression(node.this) and _is_read_only_expression(node.expression)
    return False


def _forbidden_node(node: exp.Expression) -> str | None:
    if _FORBIDDEN_NODE_TYPES and isinstance(node, _FORBIDDEN_NODE_TYPES):
        return type(node).__name__

    class_name = type(node).__name__
    if class_name in _FORBIDDEN_NODE_NAMES:
        return class_name
    return None


def _function_name(node: exp.Expression) -> str | None:
    if isinstance(node, exp.Anonymous):
        return str(node.name).lower()
    if isinstance(node, exp.Func):
        try:
            return str(node.sql_name()).lower()
        except (AttributeError, TypeError):
            return None
    return None


def _apply_row_limit(expression: exp.Expression, max_rows: int) -> exp.Expression:
    limit = expression.args.get("limit")
    if limit is None:
        return expression.limit(max_rows)

    value = limit.args.get("expression")
    current: int | None = None
    if isinstance(value, exp.Literal) and value.is_int:
        try:
            current = int(value.this)
        except (TypeError, ValueError):
            current = None

    if current is None or current < 0 or current > max_rows:
        limit.set("expression", exp.Literal.number(max_rows))
    return expression


def _is_file_path_table_source(node: exp.Table, sql: str) -> bool:
    """Detect string-literal table sources such as FROM '/etc/passwd'.

    sqlglot 30 parses these as quoted identifiers rather than ``exp.Literal``,
    so the original source position is used to distinguish a single-quoted
    replacement scan from a legitimate double-quoted table identifier.
    """

    if isinstance(node.this, exp.Literal):
        return True
    if isinstance(node.this, exp.Identifier) and node.this.quoted:
        start = node.this.meta.get("start")
        return isinstance(start, int) and 0 <= start < len(sql) and sql[start] == "'"
    return False


def validate_and_sanitize(sql: str, *, max_rows: int = 500) -> str:
    """Validate a single read-only DuckDB SELECT via AST inspection and cap rows at max_rows."""

    if not isinstance(sql, str) or not sql.strip():
        raise GuardrailViolationError("EMPTY_QUERY", "The query is empty.")

    cleaned = sql.strip()
    while cleaned.endswith(";"):
        cleaned = cleaned[:-1].rstrip()

    if not cleaned:
        raise GuardrailViolationError("EMPTY_QUERY", "The query is empty.")

    try:
        statements = parse(cleaned, read="duckdb")
    except ParseError as exc:
        raise GuardrailViolationError(
            "PARSE_ERROR", f"DuckDB could not parse the query: {exc}"
        ) from exc
    except Exception as exc:  # sqlglot can raise dialect-specific errors
        raise GuardrailViolationError(
            "PARSE_ERROR", f"DuckDB could not parse the query: {exc}"
        ) from exc

    if len(statements) != 1:
        raise GuardrailViolationError(
            "MULTI_STATEMENT",
            "Exactly one SQL statement is allowed. Stacked statements are blocked.",
        )

    expression = statements[0]
    if expression is None:
        raise GuardrailViolationError("EMPTY_QUERY", "The query is empty.")

    for node in expression.walk():
        if isinstance(node, exp.Table) and _is_file_path_table_source(node, cleaned):
            raise GuardrailViolationError(
                "FORBIDDEN_TABLE_SOURCE",
                "File path replacement scans are not allowed",
            )

        forbidden = _forbidden_node(node)
        if forbidden:
            raise GuardrailViolationError(
                f"FORBIDDEN_STATEMENT:{forbidden.upper()}",
                f"{forbidden} statements are blocked by the read-only AST policy.",
            )

        function_name = _function_name(node)
        if function_name in _FORBIDDEN_FUNCTIONS:
            raise GuardrailViolationError(
                f"FORBIDDEN_FUNCTION:{function_name.upper()}",
                f"The function {function_name}() is blocked because it can access files or environment data.",
            )

    if not _is_read_only_expression(expression):
        raise GuardrailViolationError(
            "NON_READ_ONLY_ROOT",
            "Only SELECT statements and set operations over SELECTs are allowed.",
        )

    expression = _apply_row_limit(expression, max_rows)
    return expression.sql(dialect="duckdb")


def run_query(
    conn: duckdb.DuckDBPyConnection,
    sql: str,
    *,
    lock: threading.Lock,
    timeout_seconds: float = 5.0,
) -> QueryResult:
    """Execute SQL with a hard wall-clock timeout and interrupt support."""

    with lock:
        started = time.perf_counter()
        future = _QUERY_EXECUTOR.submit(conn.execute, sql)
        try:
            cursor = future.result(timeout=timeout_seconds)
        except FutureTimeoutError as exc:
            conn.interrupt()
            try:
                future.result(timeout=1.0)
            except Exception:
                pass
            raise QueryTimeoutError(
                f"Query exceeded the {timeout_seconds:.0f}s execution budget and was interrupted."
            ) from exc
        except Exception as exc:
            raise QueryExecutionError(str(exc)) from exc

        elapsed_ms = (time.perf_counter() - started) * 1000.0
        description = cursor.description or []
        raw_rows = cursor.fetchall()
        columns = [str(item[0]) for item in description]
        rows = [dict(zip(columns, row, strict=False)) for row in raw_rows]
        return QueryResult(columns=columns, rows=rows, execution_ms=round(elapsed_ms, 2))
