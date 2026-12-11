export type ChartType = "bar" | "line" | "pie" | "table";
export type HealthState = "waking" | "ready" | "offline";

export interface HealthResponse {
  status: "ok";
  engine: "duckdb";
  datasets_loaded: number;
}

export interface ColumnInfo {
  name: string;
  type: string;
}

export interface SamplePrompt {
  id: string;
  text: string;
}

export interface DatasetInfo {
  dataset_id: string;
  name: string;
  description: string;
  kind: "builtin" | "upload";
  row_count: number;
  columns: ColumnInfo[];
  sample_prompts: SamplePrompt[];
  preview_rows: Record<string, unknown>[];
}

export interface DatasetsResponse {
  datasets: DatasetInfo[];
}

export interface GuardrailReport {
  ast_validated: boolean;
  read_only_enforced: boolean;
  row_limit_applied: number;
}

export interface QueryResult {
  sql: string;
  chart_type: ChartType;
  x_key: string | null;
  y_key: string | null;
  explanation: string;
  columns: string[];
  rows: Record<string, unknown>[];
  row_count: number;
  execution_ms: number;
  provider: string;
  cached: boolean;
  guardrails: GuardrailReport;
}

export interface UploadResponse {
  dataset_id: string;
  filename: string;
  row_count: number;
  schema: ColumnInfo[];
  preview_rows: Record<string, unknown>[];
}

export interface ApiErrorBody {
  code?: string;
  message?: string;
  rule?: string | null;
  detail?: string | { message?: string };
}

export type ResultValue = string | number | boolean | null | undefined;
