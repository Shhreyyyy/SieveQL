from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field


class HealthResponse(BaseModel):
    status: Literal["ok"] = "ok"
    engine: Literal["duckdb"] = "duckdb"
    datasets_loaded: int


class ColumnSchema(BaseModel):
    name: str
    type: str


class SamplePrompt(BaseModel):
    id: str
    text: str


class DatasetInfo(BaseModel):
    dataset_id: str
    name: str
    description: str
    kind: Literal["builtin", "upload"]
    row_count: int
    columns: list[ColumnSchema]
    sample_prompts: list[SamplePrompt] = Field(default_factory=list)
    preview_rows: list[dict[str, Any]] = Field(default_factory=list)


class DatasetsResponse(BaseModel):
    datasets: list[DatasetInfo]


class QueryRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    dataset_id: str = Field(min_length=1, max_length=100)
    question: str = Field(min_length=1, max_length=1_000)


class LLMQueryPlan(BaseModel):
    """Structured query plan returned by the LLM."""

    sql: str = Field(min_length=1, max_length=8_000)
    chart_type: Literal["bar", "line", "pie", "table"]
    x_key: str | None = None
    y_key: str | None = None
    explanation: str = Field(min_length=1, max_length=600)


class GuardrailReport(BaseModel):
    ast_validated: bool = True
    read_only_enforced: bool = True
    row_limit_applied: int = 500


class QueryResponse(BaseModel):
    sql: str
    chart_type: Literal["bar", "line", "pie", "table"]
    x_key: str | None
    y_key: str | None
    explanation: str
    columns: list[str]
    rows: list[dict[str, Any]]
    row_count: int
    execution_ms: float
    provider: str
    cached: bool = False
    guardrails: GuardrailReport


class UploadResponse(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    dataset_id: str
    filename: str
    row_count: int
    schema_: list[ColumnSchema] = Field(alias="schema", serialization_alias="schema")
    preview_rows: list[dict[str, Any]]


class ErrorResponse(BaseModel):
    code: str
    message: str
    rule: str | None = None
