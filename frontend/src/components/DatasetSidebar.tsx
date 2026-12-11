import { useCallback, useMemo, useState } from "react";
import { useDropzone } from "react-dropzone";
import {
  ChevronDown,
  Database,
  Download,
  FileSpreadsheet,
  Loader2,
  ShieldAlert,
  UploadCloud,
} from "lucide-react";
import { api } from "../lib/api";
import type { DatasetInfo, HealthState } from "../types";

interface DatasetSidebarProps {
  datasets: DatasetInfo[];
  selectedId: string | null;
  health: HealthState;
  uploading: boolean;
  uploadError: string | null;
  onSelect: (dataset: DatasetInfo) => void;
  onUpload: (file: File) => void;
}

function formatRows(value: number): string {
  return new Intl.NumberFormat("en-IN").format(value);
}

export default function DatasetSidebar({
  datasets,
  selectedId,
  health,
  uploading,
  uploadError,
  onSelect,
  onUpload,
}: DatasetSidebarProps) {
  const [schemaOpen, setSchemaOpen] = useState(true);
  const [dropError, setDropError] = useState<string | null>(null);
  const selected = datasets.find((dataset) => dataset.dataset_id === selectedId);

  const onDrop = useCallback(
    (accepted: File[]) => {
      setDropError(null);
      if (accepted[0]) onUpload(accepted[0]);
    },
    [onUpload],
  );

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    onDropRejected: (rejections) => {
      const code = rejections[0]?.errors[0]?.code;
      if (code === "file-too-large") setDropError("CSV must be 5 MB or smaller.");
      else if (code === "file-invalid-type") setDropError("Only .csv files are accepted.");
      else setDropError("That file could not be accepted.");
    },
    accept: { "text/csv": [".csv"], "application/vnd.ms-excel": [".csv"] },
    maxSize: 5 * 1024 * 1024,
    multiple: false,
    disabled: uploading || health !== "ready",
  });

  const columnPreview = useMemo(() => selected?.columns ?? [], [selected]);

  return (
    <aside className="space-y-4">
      <section className="panel p-3.5">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-500">
            Datasets
          </h2>
          {health !== "ready" && (
            <span className="font-mono text-[9px] uppercase tracking-wider text-amber-400/80">
              waking
            </span>
          )}
        </div>

        <div className="space-y-1.5">
          {datasets.length === 0 &&
            Array.from({ length: 2 }).map((_, index) => (
              <div
                key={index}
                className="h-[62px] animate-pulse rounded-lg border border-white/[0.05] bg-white/[0.025]"
              />
            ))}

          {datasets.map((dataset) => {
            const active = dataset.dataset_id === selectedId;
            const builtin = dataset.kind !== "upload";
            return (
              <div key={dataset.dataset_id} className="relative">
                <button
                  type="button"
                  onClick={() => onSelect(dataset)}
                  className={`group flex w-full items-start gap-2.5 rounded-lg border px-2.5 py-2.5 text-left transition-all ${
                    active
                      ? "border-indigo-400/30 bg-indigo-500/[0.09] shadow-[inset_0_0_0_1px_rgba(99,102,241,0.08)]"
                      : "border-transparent hover:border-white/[0.08] hover:bg-white/[0.035]"
                  }`}
                >
                  <div
                    className={`mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-md border ${
                      active
                        ? "border-indigo-400/25 bg-indigo-400/10 text-indigo-300"
                        : "border-white/[0.07] bg-white/[0.03] text-slate-500 group-hover:text-slate-300"
                    }`}
                  >
                    {dataset.kind === "upload" ? (
                      <FileSpreadsheet className="h-3.5 w-3.5" />
                    ) : (
                      <Database className="h-3.5 w-3.5" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div
                      className={`flex items-center justify-between gap-2 ${
                        builtin ? "pr-6" : ""
                      }`}
                    >
                      <span
                        className={`truncate text-[12.5px] font-medium ${
                          active ? "text-white" : "text-slate-300"
                        }`}
                      >
                        {dataset.name}
                      </span>
                      {dataset.kind === "upload" && (
                        <span className="shrink-0 rounded border border-amber-400/20 bg-amber-400/[0.07] px-1 py-0.5 font-mono text-[8px] uppercase tracking-wider text-amber-300/80">
                          tmp
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 line-clamp-1 text-[10.5px] text-slate-500">
                      {dataset.description}
                    </p>
                    <p className="mt-1 font-mono text-[9.5px] text-slate-600">
                      {formatRows(dataset.row_count)} rows · {dataset.columns.length} cols
                    </p>
                  </div>
                </button>
                {builtin && (
                  <a
                    href={api.getDatasetDownloadUrl(dataset.dataset_id)}
                    download
                    title="Download CSV"
                    aria-label={`Download ${dataset.name} CSV`}
                    onClick={(event) => event.stopPropagation()}
                    className="absolute right-2 top-2 grid h-6 w-6 place-items-center rounded-md border border-white/[0.07] bg-slate-950/40 text-slate-500 transition-colors hover:border-indigo-400/30 hover:bg-indigo-400/10 hover:text-indigo-300"
                  >
                    <Download className="h-3 w-3" />
                  </a>
                )}
              </div>
            );
          })}
        </div>
      </section>

      <section className="panel p-3.5">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-500">
            Upload CSV
          </h2>
          <span className="font-mono text-[9px] text-slate-600">≤5 MB</span>
        </div>
        <div
          {...getRootProps()}
          className={`relative cursor-pointer rounded-lg border border-dashed px-3 py-5 text-center transition-all ${
            uploading
              ? "cursor-wait border-indigo-400/20 bg-indigo-400/[0.04]"
              : isDragActive
                ? "border-emerald-400/50 bg-emerald-400/[0.07]"
                : "border-white/[0.1] bg-white/[0.02] hover:border-indigo-400/30 hover:bg-indigo-400/[0.035]"
          }`}
        >
          <input {...getInputProps()} />
          {uploading ? (
            <Loader2 className="mx-auto h-5 w-5 animate-spin text-indigo-300" />
          ) : (
            <UploadCloud
              className={`mx-auto h-5 w-5 ${
                isDragActive ? "text-emerald-300" : "text-slate-500"
              }`}
            />
          )}
          <p className="mt-2 text-[11.5px] font-medium text-slate-300">
            {uploading
              ? "Loading into DuckDB..."
              : isDragActive
                ? "Drop to load"
                : "Drop a CSV or click"}
          </p>
          <p className="mt-0.5 font-mono text-[9px] text-slate-600">
            max 5 MB / 50,000 rows
          </p>
        </div>
        <div className="mt-2 flex items-start gap-1.5 rounded-md border border-amber-400/10 bg-amber-400/[0.035] px-2 py-1.5">
          <ShieldAlert className="mt-0.5 h-3 w-3 shrink-0 text-amber-400/70" />
          <p className="text-[9.5px] leading-relaxed text-amber-200/55">
            Public demo — do not upload confidential data.
          </p>
        </div>
        {(dropError || uploadError) && (
          <p className="mt-2 rounded border border-rose-400/20 bg-rose-400/[0.06] px-2 py-1.5 text-[10px] text-rose-300">
            {dropError || uploadError}
          </p>
        )}
      </section>

      <section className="panel overflow-hidden">
        <button
          type="button"
          onClick={() => setSchemaOpen((open) => !open)}
          className="flex w-full items-center justify-between px-3.5 py-3 text-left transition-colors hover:bg-white/[0.02]"
          aria-expanded={schemaOpen}
        >
          <div className="flex items-center gap-2">
            <h2 className="text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-500">
              Schema Inspector
            </h2>
            {selected && (
              <span className="rounded bg-white/[0.05] px-1.5 py-0.5 font-mono text-[9px] text-slate-500">
                {columnPreview.length}
              </span>
            )}
          </div>
          <ChevronDown
            className={`h-3.5 w-3.5 text-slate-600 transition-transform ${
              schemaOpen ? "rotate-180" : ""
            }`}
          />
        </button>

        {schemaOpen && (
          <div className="border-t border-white/[0.06] px-3.5 py-2.5">
            {!selected && (
              <p className="py-2 text-[11px] text-slate-600">Select a dataset.</p>
            )}
            {selected && (
              <div className="max-h-64 space-y-0.5 overflow-y-auto pr-1">
                {selected.columns.map((column) => (
                  <div
                    key={column.name}
                    className="flex items-center justify-between gap-2 rounded px-1.5 py-1.5 hover:bg-white/[0.03]"
                  >
                    <span className="min-w-0 truncate font-mono text-[10.5px] text-slate-300">
                      {column.name}
                    </span>
                    <span className="shrink-0 rounded bg-slate-800/80 px-1.5 py-0.5 font-mono text-[8.5px] uppercase text-slate-500">
                      {column.type}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>
    </aside>
  );
}
