# SieveQL

SieveQL translates natural-language questions into AST-validated, read-only DuckDB SQL queries over pre-loaded datasets or uploaded CSVs. Every query passes through a `sqlglot` firewall, an engine-level external-access lock, a 500-row cap, and a 5-second interrupt boundary before results render as Recharts visualizations or a sortable TanStack table.

- **Live Demo:** [Live Demo URL]([sieve-ql.vercel.app](https://sieve-ql.vercel.app/))
- **60-Second Walkthrough:** [Watch Walkthrough Video](https://www.loom.com/share/your-walkthrough-id)

## Architecture

```mermaid
flowchart TD
    User["User (Natural-Language Question or CSV Upload)"]
    API["FastAPI Backend (/health, /api/datasets, /api/upload, /api/query)"]
    Cache{"Response Cache Hit?"}
    LLM["Gemini (gemini-3.5-flash-lite, Structured JSON Plan)"]
    AST["sqlglot AST Firewall (DuckDB Dialect, Single SELECT, LIMIT 500)"]
    Blocked["HTTP 400 GUARDRAIL_VIOLATION"]
    DuckDB["Locked-Down DuckDB (:memory:, 256MB, 2 threads, external access off, 5s timeout)"]
    UI["React + Vite UI (Recharts, TanStack Table, Prism SQL Audit, CSV Export)"]

    User -->|"HTTPS JSON or Multipart (15 query/min, 10 upload/min)"| API
    API --> Cache
    Cache -->|"Hit"| UI
    Cache -->|"Miss"| LLM
    LLM -->|"LLMQueryPlan (sql, chart_type, x_key, y_key, explanation)"| AST
    AST -->|"Blocked node, function, or literal table"| Blocked
    AST -->|"Sanitized SELECT"| DuckDB
    DuckDB -->|"Execution error (1-shot repair)"| LLM
    DuckDB -->|"Validated columns and rows"| UI
```

### Security Guardrails

- **Single-statement AST enforcement:** `sqlglot` parses with the `duckdb` dialect and rejects empty queries, parse failures, and stacked multi-statement payloads.
- **Read-only root policy:** Only `Select` and set operations over `Select` (including CTEs) are permitted; `Drop`, `Delete`, `Update`, `Insert`, `Alter`, `Create`, `Attach`, `Detach`, `Copy`, `Command`, `Pragma`, `Load`, `Merge`, `Truncate`, `Grant`, `Revoke`, `Set`, `Use`, `Transaction`, `Commit`, and `Rollback` nodes are blocked.
- **File & environment exfiltration block:** Blocks `read_csv`, `read_csv_auto`, `read_parquet`, `read_json`, `read_json_auto`, `read_ndjson`, `glob`, `getenv`, `httpfs`, `install`, `load`, `query`, and `query_table`.
- **Replacement-scan block:** Rejects single-quoted literal table sources such as `SELECT * FROM '/etc/passwd'`.
- **Row & timeout caps:** Injects or clamps outer `LIMIT` to `500` rows (preserving smaller limits) and interrupts queries exceeding `5.0` seconds.
- **Engine lockdown order:** `CREATE TABLE dataset AS SELECT * FROM read_csv_auto(...)` runs before `SET enable_external_access = false;`.
- **Bounded memory & uploads:** Connections run with `memory_limit='256MB'` and `threads=2` (no `pandas`, `numpy`, or `scipy`). CSV uploads are capped at 5 MB and 50,000 rows, stored in a `TTLCache`, and unlinked from `/tmp` immediately after ingestion.
- **Rate limiting:** `slowapi` enforces 15 requests/minute on `/api/query` and 10 requests/minute on `/api/upload` per client IP.

## Datasets

| Dataset | Rows | Columns |
| --- | ---: | --- |
| `ecommerce_orders` | 2,500 | `order_id`, `order_date`, `city`, `category`, `payment_method`, `order_value_inr`, `discount_inr`, `order_status` |
| `fintech_transactions` | 2,500 | `txn_id`, `txn_timestamp`, `merchant_category`, `payment_rail`, `amount_inr`, `status`, `is_flagged_fraud` |

Regenerate both CSVs deterministically (`SEED = 42`):

```bash
python backend/data/seed_data.py
```

## Local Setup

```bash
cp .env.example .env
# Add GEMINI_API_KEY to .env
docker compose up --build
```

- Frontend: <http://localhost:5173>
- Backend API: <http://localhost:8000>
- OpenAPI docs: <http://localhost:8000/docs>

### Environment Variables

| Variable | Default | Description |
| --- | --- | --- |
| `GEMINI_API_KEY` | *(required)* | Google AI Studio API key for SQL plan generation. |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | Gemini model ID used for structured JSON SQL planning. |
| `ALLOWED_ORIGINS` | `http://localhost:5173,http://localhost:3000` | Comma-separated CORS allow-list for the backend. |
| `VITE_API_URL` | `http://localhost:8000` | Backend base URL baked into the Vite production bundle. |
| `VITE_GITHUB_URL` | `https://github.com/Shhreyyyy/SieveQL` | Repository URL linked from the header icon. |
| `MAX_UPLOAD_MB` | `5` | Maximum accepted CSV upload size in megabytes. |
| `MAX_UPLOAD_ROWS` | `50000` | Maximum row count permitted for uploaded CSVs. |
| `QUERY_ROW_LIMIT` | `500` | Maximum outer `LIMIT` enforced by the AST validator. |
| `QUERY_TIMEOUT_SECONDS` | `5` | Wall-clock DuckDB query timeout before `conn.interrupt()`. |
| `SESSION_TTL_SECONDS` | `1800` | TTL in seconds for uploaded dataset sessions. |
| `MAX_UPLOAD_SESSIONS` | `15` | Maximum concurrent uploaded sessions held in `TTLCache`. |

### Local Development (Without Compose)

Backend (Python 3.11):

```bash
cd backend
python -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r requirements.txt
python data/seed_data.py
uvicorn app.main:app --reload --port 8000
```

Frontend (Node 20+):

```bash
cd frontend
npm install
npm run dev
```

## Tests and Verification

```bash
# Backend AST, guardrail, and session eviction suite
docker compose build backend && docker compose run --rm backend pytest -v

# Frontend TypeScript check + production bundle
cd frontend && npm run build
```

## API Endpoints

- `GET /health` — Engine status (`{"status": "ok", "engine": "duckdb", "datasets_loaded": 2}`).
- `GET /api/datasets` — Metadata, inferred DuckDB column types, row counts, and sample prompts for pre-loaded datasets.
- `POST /api/upload` — Accepts multipart `file` (`.csv`, <= 5 MB, <= 50,000 rows); returns `dataset_id`, inferred schema, row count, and 5 preview rows.
- `POST /api/query` — Accepts `{"dataset_id", "question"}`; returns validated SQL, chart config, explanation, rows, latency, cache flag, and applied guardrails. Returns structured JSON errors for `400`, `404 SESSION_EXPIRED`, `408 QUERY_TIMEOUT`, `429 RATE_LIMITED` / `LLM_RATE_LIMITED`, `502 LLM_GENERATION_FAILED`, and `503 LLM_NOT_CONFIGURED`.

## Free-Tier Deployment

1. **Backend (Render, 512 MB Docker Web Service):** Set Root Directory to `backend`, Runtime to `Docker`, Health Check Path to `/health`, and configure `GEMINI_API_KEY`, `GEMINI_MODEL=gemini-3.5-flash-lite`, and `ALLOWED_ORIGINS=https://your-app.vercel.app`.
2. **Frontend (Vercel, Static Vite):** Set Root Directory to `frontend`, Build Command to `npm run build`, Output Directory to `dist`, and configure `VITE_API_URL` and `VITE_GITHUB_URL`.

## Repository Layout

```text
backend/
  app/        FastAPI app, config, Pydantic models, DuckDB sessions, AST guardrails, Gemini client, cache
  data/       Deterministic seed script + pre-generated CSV datasets
  tests/      Pytest AST guardrail and session cache eviction suites
frontend/
  src/        React workspace, typed API client, Recharts/TanStack/Prism components
  public/     Favicon
docker-compose.yml
.env.example
LICENSE
```

## License

MIT
