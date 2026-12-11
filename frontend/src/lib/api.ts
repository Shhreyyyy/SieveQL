import type {
  ApiErrorBody,
  DatasetInfo,
  DatasetsResponse,
  HealthResponse,
  QueryResult,
  UploadResponse,
} from "../types";

const API_BASE = (import.meta.env.VITE_API_URL ?? "http://localhost:8000").replace(
  /\/+$/,
  "",
);

export class ApiError extends Error {
  status: number;
  code: string;
  rule?: string;

  constructor(message: string, status: number, code: string, rule?: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.rule = rule;
  }
}

async function request<T>(
  path: string,
  init: RequestInit = {},
  timeoutMs = 60_000,
): Promise<T> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), timeoutMs);

  try {
    const headers = new Headers(init.headers);
    if (typeof init.body === "string" && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }
    headers.set("Accept", "application/json");

    const response = await fetch(`${API_BASE}${path}`, {
      ...init,
      headers,
      signal: controller.signal,
    });

    const raw = await response.text();
    let body: unknown = null;
    if (raw) {
      try {
        body = JSON.parse(raw);
      } catch {
        body = raw;
      }
    }

    if (!response.ok) {
      const errorBody =
        body && typeof body === "object" ? (body as ApiErrorBody) : ({} as ApiErrorBody);
      const fallback =
        response.status === 429
          ? "Rate limit reached. Wait a minute and try again."
          : typeof body === "string" && body
            ? body
            : `Request failed with status ${response.status}.`;
      const detailMessage =
        typeof errorBody.detail === "string"
          ? errorBody.detail
          : errorBody.detail?.message;
      throw new ApiError(
        errorBody.message || detailMessage || fallback,
        response.status,
        errorBody.code || (response.status === 404 ? "NOT_FOUND" : "REQUEST_FAILED"),
        errorBody.rule ?? undefined,
      );
    }

    return body as T;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new ApiError(
        "The request timed out. The free-tier backend may still be waking up.",
        0,
        "TIMEOUT",
      );
    }
    throw new ApiError(
      "Could not reach the analytics API. Check your connection and try again.",
      0,
      "NETWORK_ERROR",
    );
  } finally {
    window.clearTimeout(timeout);
  }
}

export const api = {
  health: (): Promise<HealthResponse> =>
    request<HealthResponse>("/health", { method: "GET" }, 20_000),

  datasets: (): Promise<DatasetsResponse> =>
    request<DatasetsResponse>("/api/datasets", { method: "GET" }),

  query: (datasetId: string, question: string): Promise<QueryResult> =>
    request<QueryResult>(
      "/api/query",
      {
        method: "POST",
        body: JSON.stringify({ dataset_id: datasetId, question }),
      },
      75_000,
    ),

  getDatasetDownloadUrl: (datasetId: string): string =>
    `${API_BASE}/api/datasets/${datasetId}/download`,

  upload: (file: File): Promise<UploadResponse> => {
    const form = new FormData();
    form.append("file", file, file.name);
    return request<UploadResponse>(
      "/api/upload",
      {
        method: "POST",
        body: form,
      },
      60_000,
    );
  },
};

export function toDatasetInfo(upload: UploadResponse): DatasetInfo {
  return {
    dataset_id: upload.dataset_id,
    name: upload.filename.replace(/\.csv$/i, ""),
    description: "Uploaded CSV · isolated in-memory DuckDB session",
    kind: "upload",
    row_count: upload.row_count,
    columns: upload.schema,
    sample_prompts: [],
    preview_rows: upload.preview_rows,
  };
}

export function formatApiFailure(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return "Something went wrong. Please try again.";
}
