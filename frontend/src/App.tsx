import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Database,
  LockKeyhole,
  Play,
  Rows3,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  X,
  Zap,
} from "lucide-react";
import Header from "./components/Header";
import DatasetSidebar from "./components/DatasetSidebar";
import PromptBar from "./components/PromptBar";
import ChartView from "./components/ChartView";
import SqlAuditBar from "./components/SqlAuditBar";
import { ApiError, api, formatApiFailure, toDatasetInfo } from "./lib/api";
import type { DatasetInfo, GuardrailReport, HealthState, QueryResult } from "./types";

const HERO_KEY = "sieveql.hero.dismissed.v1";

function GuardrailBadges({
  guardrails,
  cached,
}: {
  guardrails: GuardrailReport;
  cached: boolean;
}) {
  const badgeClass =
    "inline-flex items-center gap-1 rounded border border-emerald-400/15 bg-emerald-400/[0.055] px-2 py-1 text-[9px] font-medium uppercase tracking-wider text-emerald-300/75";
  return (
    <div className="flex flex-wrap gap-1.5">
      <span className={badgeClass}>
        <ShieldCheck className="h-2.5 w-2.5" />
        AST Validated
      </span>
      <span className={badgeClass}>
        <LockKeyhole className="h-2.5 w-2.5" />
        Read-Only
      </span>
      <span className={badgeClass}>
        <Rows3 className="h-2.5 w-2.5" />
        Row Cap {guardrails.row_limit_applied}
      </span>
      {cached && (
        <span className="inline-flex items-center gap-1 rounded border border-indigo-400/20 bg-indigo-400/[0.07] px-2 py-1 text-[9px] font-medium uppercase tracking-wider text-indigo-300">
          <Zap className="h-2.5 w-2.5" />
          Cached
        </span>
      )}
    </div>
  );
}

function LoadingState() {
  return (
    <section className="panel animate-fade-up p-5">
      <div className="flex items-center gap-2 text-[11px] text-slate-400">
        <span className="relative flex h-2 w-2">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-indigo-400 opacity-60" />
          <span className="relative inline-flex h-2 w-2 rounded-full bg-indigo-400" />
        </span>
        Planning SQL
        <span className="text-slate-700">→</span>
        validating AST
        <span className="text-slate-700">→</span>
        executing in DuckDB
      </div>
      <div className="mt-5 space-y-2.5">
        <div className="h-3 w-4/5 animate-pulse rounded bg-white/[0.055]" />
        <div className="h-3 w-3/5 animate-pulse rounded bg-white/[0.04]" />
        <div className="mt-5 grid h-52 animate-pulse place-items-center rounded-lg border border-white/[0.05] bg-white/[0.02]">
          <Database className="h-6 w-6 text-slate-700" />
        </div>
      </div>
    </section>
  );
}

function EmptyState({ dataset }: { dataset: DatasetInfo | null }) {
  return (
    <section className="panel animate-fade-up relative overflow-hidden p-7 sm:p-10">
      <div className="pointer-events-none absolute -right-20 -top-24 h-64 w-64 rounded-full bg-indigo-500/[0.08] blur-3xl" />
      <div className="relative mx-auto max-w-lg text-center">
        <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl border border-indigo-400/20 bg-indigo-500/[0.08] text-indigo-300 shadow-glow">
          <Sparkles className="h-5 w-5" />
        </div>
        <h2 className="mt-4 text-lg font-semibold tracking-tight text-white">
          Ready when you are
        </h2>
        <p className="mt-1.5 text-[12px] leading-relaxed text-slate-500">
          Ask a question above or click a sample prompt. SieveQL turns it into
          audited, read-only DuckDB SQL and returns a chart with the full query trail.
        </p>
        <div className="mt-6 grid grid-cols-1 gap-2 text-left sm:grid-cols-3">
          {[
            ["01", "Ask", "Plain English over the live schema"],
            ["02", "Validate", "sqlglot AST firewall + row cap"],
            ["03", "Inspect", "Chart, table, SQL and latency"],
          ].map(([step, title, copy]) => (
            <div
              key={step}
              className="rounded-lg border border-white/[0.06] bg-white/[0.02] p-3"
            >
              <span className="font-mono text-[9px] text-indigo-400">{step}</span>
              <p className="mt-1 text-[11px] font-medium text-slate-200">{title}</p>
              <p className="mt-0.5 text-[9.5px] leading-relaxed text-slate-600">{copy}</p>
            </div>
          ))}
        </div>
        {dataset && (
          <p className="mt-5 font-mono text-[9.5px] text-slate-600">
            selected · {dataset.name} · {dataset.columns.length} columns
          </p>
        )}
      </div>
    </section>
  );
}

export default function App() {
  const [health, setHealth] = useState<HealthState>("waking");
  const [datasets, setDatasets] = useState<DatasetInfo[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [question, setQuestion] = useState("");
  const [result, setResult] = useState<QueryResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [guardrail, setGuardrail] = useState<ApiError | null>(null);
  const [pendingDemo, setPendingDemo] = useState(false);
  const [showHero, setShowHero] = useState(() => {
    try {
      return localStorage.getItem(HERO_KEY) !== "1";
    } catch {
      return true;
    }
  });

  useEffect(() => {
    let cancelled = false;
    let timer: number | undefined;
    let loaded = false;

    const check = async () => {
      try {
        await api.health();
        if (cancelled) return;
        if (!loaded) {
          const response = await api.datasets();
          if (cancelled) return;
          loaded = true;
          setDatasets(response.datasets);
          setSelectedId((current) => {
            if (current && response.datasets.some((item) => item.dataset_id === current)) {
              return current;
            }
            return response.datasets[0]?.dataset_id ?? null;
          });
        }
        setHealth("ready");
      } catch {
        if (cancelled) return;
        setHealth((current) => (current === "ready" ? "offline" : "waking"));
        timer = window.setTimeout(check, 4_500);
      }
    };

    void check();
    return () => {
      cancelled = true;
      if (timer) window.clearTimeout(timer);
    };
  }, []);

  const selectedDataset =
    datasets.find((dataset) => dataset.dataset_id === selectedId) ?? null;

  const dismissHero = () => {
    setShowHero(false);
    try {
      localStorage.setItem(HERO_KEY, "1");
    } catch {
      // Ignore storage errors in restricted browsing modes.
    }
  };

  const clearFeedback = () => {
    setError(null);
    setErrorCode(null);
    setGuardrail(null);
  };

  const runQuery = useCallback(
    async (datasetId: string, rawQuestion: string) => {
      const clean = rawQuestion.trim();
      if (!clean || health !== "ready") return;

      setQuestion(clean);
      setSelectedId(datasetId);
      setLoading(true);
      setResult(null);
      clearFeedback();

      try {
        const response = await api.query(datasetId, clean);
        setResult(response);
      } catch (caught) {
        if (caught instanceof ApiError) {
          if (caught.code === "GUARDRAIL_VIOLATION") {
            setGuardrail(caught);
          } else {
            setError(caught.message);
            setErrorCode(caught.code);
          }
        } else {
          setError(formatApiFailure(caught));
        }
      } finally {
        setLoading(false);
      }
    },
    [health],
  );

  useEffect(() => {
    if (!pendingDemo || health !== "ready") return;
    const demo =
      datasets.find((dataset) => dataset.dataset_id === "ecommerce_orders") ??
      datasets[0];
    const prompt = demo?.sample_prompts[0]?.text;
    if (demo && prompt) {
      setPendingDemo(false);
      dismissHero();
      void runQuery(demo.dataset_id, prompt);
    }
  }, [pendingDemo, health, datasets, runQuery]);

  const launchDemo = () => {
    dismissHero();
    const demo =
      datasets.find((dataset) => dataset.dataset_id === "ecommerce_orders") ??
      datasets[0];
    const prompt = demo?.sample_prompts[0]?.text;
    if (demo && prompt && health === "ready") {
      void runQuery(demo.dataset_id, prompt);
    } else {
      setPendingDemo(true);
    }
  };

  const handleSelect = (dataset: DatasetInfo) => {
    setSelectedId(dataset.dataset_id);
    setResult(null);
    setQuestion("");
    clearFeedback();
  };

  const handleUpload = async (file: File) => {
    setUploading(true);
    setUploadError(null);
    clearFeedback();
    try {
      const response = await api.upload(file);
      const info = toDatasetInfo(response);
      setDatasets((current) => [info, ...current]);
      setSelectedId(info.dataset_id);
      setResult(null);
      setQuestion("");
    } catch (caught) {
      setUploadError(formatApiFailure(caught));
    } finally {
      setUploading(false);
    }
  };

  const recoverToDemo = () => {
    const demo =
      datasets.find((dataset) => dataset.dataset_id === "ecommerce_orders") ??
      datasets[0];
    if (demo) {
      setSelectedId(demo.dataset_id);
      setResult(null);
      setQuestion("");
      clearFeedback();
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <Header health={health} datasetsLoaded={datasets.length} />

      <div className="mx-auto max-w-[1600px] px-4 py-4 lg:px-6">
        {showHero && (
          <section className="relative mb-5 overflow-hidden rounded-xl border border-indigo-400/[0.16] bg-gradient-to-r from-indigo-500/[0.085] via-zinc-900/55 to-emerald-500/[0.045] p-4 shadow-[0_24px_80px_-50px_rgba(79,70,229,0.8)] sm:p-5">
            <button
              type="button"
              onClick={dismissHero}
              className="absolute right-3 top-3 grid h-7 w-7 place-items-center rounded-md text-slate-600 transition-colors hover:bg-white/[0.05] hover:text-slate-300"
              aria-label="Dismiss demo banner"
            >
              <X className="h-3.5 w-3.5" />
            </button>
            <div className="flex flex-col gap-4 pr-7 md:flex-row md:items-center md:justify-between">
              <div className="flex items-start gap-3">
                <div className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-emerald-400/20 bg-emerald-400/[0.07] text-emerald-400">
                  <ShieldCheck className="h-4 w-4" />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-[14px] font-semibold tracking-tight text-white">
                      Read-only analytics with a live AST firewall
                    </h2>
                    <span className="rounded border border-white/[0.08] bg-black/20 px-1.5 py-0.5 font-mono text-[8.5px] uppercase tracking-wider text-slate-500">
                      zero login
                    </span>
                    <span className="rounded border border-white/[0.08] bg-black/20 px-1.5 py-0.5 font-mono text-[8.5px] uppercase tracking-wider text-slate-500">
                      512 MB native
                    </span>
                  </div>
                  <p className="mt-1 max-w-2xl text-[11px] leading-relaxed text-slate-500">
                    Launch straight into a rendered chart and the complete SQL audit trail.
                    Every query is parsed, validated and capped before DuckDB sees it.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={launchDemo}
                className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg border border-emerald-400/25 bg-emerald-400/[0.12] px-4 py-2.5 text-[11.5px] font-semibold text-emerald-200 transition-all hover:border-emerald-400/40 hover:bg-emerald-400/[0.18]"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                Launch Live Demo
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </section>
        )}

        <main className="grid grid-cols-1 items-start gap-5 md:grid-cols-[286px_minmax(0,1fr)] lg:grid-cols-[318px_minmax(0,1fr)]">
          <div className="lg:sticky lg:top-[84px]">
            <DatasetSidebar
              datasets={datasets}
              selectedId={selectedId}
              health={health}
              uploading={uploading}
              uploadError={uploadError}
              onSelect={handleSelect}
              onUpload={(file) => void handleUpload(file)}
            />
          </div>

          <div className="min-w-0 space-y-4">
            <PromptBar
              dataset={selectedDataset}
              question={question}
              health={health}
              loading={loading}
              onQuestionChange={setQuestion}
              onRun={(value) => {
                if (selectedDataset) void runQuery(selectedDataset.dataset_id, value);
              }}
            />

            {errorCode === "SESSION_EXPIRED" && (
              <section className="flex flex-col gap-3 rounded-lg border border-amber-400/20 bg-amber-400/[0.055] p-3.5 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                  <div>
                    <p className="text-[11.5px] font-medium text-amber-200">
                      Uploaded session expired
                    </p>
                    <p className="mt-0.5 text-[10px] leading-relaxed text-amber-200/60">
                      Free-tier restarts clear uploads after 30 minutes. Re-upload your CSV
                      from the sidebar, or continue with a built-in dataset.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={recoverToDemo}
                  className="shrink-0 rounded-md border border-amber-400/25 bg-amber-400/[0.09] px-3 py-1.5 text-[10px] font-medium text-amber-200 transition-colors hover:bg-amber-400/[0.15]"
                >
                  Switch to built-in dataset
                </button>
              </section>
            )}

            {error && errorCode !== "SESSION_EXPIRED" && (
              <section className="flex items-start gap-2.5 rounded-lg border border-rose-400/20 bg-rose-400/[0.05] p-3.5">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                <div className="min-w-0">
                  <p className="text-[11.5px] font-medium text-rose-200">
                    {["RATE_LIMITED", "LLM_RATE_LIMITED"].includes(errorCode ?? "")
                      ? "Rate limit reached"
                      : "Query failed"}
                  </p>
                  <p className="mt-0.5 break-words text-[10.5px] leading-relaxed text-rose-200/65">
                    {error}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={clearFeedback}
                  className="ml-auto text-rose-300/50 transition-colors hover:text-rose-200"
                  aria-label="Dismiss error"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </section>
            )}

            {guardrail && (
              <section className="animate-fade-up overflow-hidden rounded-lg border border-rose-400/25 bg-rose-950/20">
                <div className="flex items-start gap-3 p-4">
                  <div className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-rose-400/20 bg-rose-400/[0.08] text-rose-400">
                    <ShieldAlert className="h-4 w-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-[12px] font-semibold text-rose-100">
                        AST firewall blocked this query
                      </h2>
                      <span className="rounded border border-rose-400/25 bg-rose-400/[0.08] px-1.5 py-0.5 font-mono text-[9px] text-rose-300">
                        HTTP 400
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] leading-relaxed text-rose-200/65">
                      {guardrail.message}
                    </p>
                    <div className="mt-2.5 flex flex-wrap items-center gap-2">
                      <span className="text-[9px] uppercase tracking-[0.16em] text-rose-400/60">
                        blocked rule
                      </span>
                      <code className="rounded border border-rose-400/20 bg-black/25 px-2 py-1 font-mono text-[10px] text-rose-300">
                        {guardrail.rule ?? "NON_READ_ONLY_ROOT"}
                      </code>
                    </div>
                    <p className="mt-2 text-[10px] text-rose-200/45">
                      The statement was rejected before execution. DuckDB never received it.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setGuardrail(null)}
                    className="text-rose-300/50 transition-colors hover:text-rose-200"
                    aria-label="Dismiss guardrail result"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </section>
            )}

            {loading ? (
              <LoadingState />
            ) : result ? (
              <div className="animate-fade-up space-y-4">
                <section className="panel p-4">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="flex items-start gap-2.5">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                      <div>
                        <h2 className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-500">
                          Explanation
                        </h2>
                        <p className="mt-1 max-w-3xl text-[12px] leading-relaxed text-slate-300">
                          {result.explanation}
                        </p>
                      </div>
                    </div>
                    <GuardrailBadges guardrails={result.guardrails} cached={result.cached} />
                  </div>
                </section>

                <ChartView result={result} />
                <SqlAuditBar result={result} />
              </div>
            ) : (
              <EmptyState dataset={selectedDataset} />
            )}
          </div>
        </main>

        <footer className="mt-8 flex flex-col items-center justify-between gap-2 border-t border-white/[0.055] py-4 text-[9.5px] text-slate-600 sm:flex-row">
          <p>
            SieveQL · read-only by construction · DuckDB memory capped at 256 MB
          </p>
          <p className="font-mono">
            AST validated · 500 row cap · 5s interrupt · 15 req/min
          </p>
        </footer>
      </div>
    </div>
  );
}
