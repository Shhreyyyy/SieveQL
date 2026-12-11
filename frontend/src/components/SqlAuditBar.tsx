import { useEffect, useRef, useState } from "react";
import { Highlight, themes } from "prism-react-renderer";
import {
  Check,
  Clock3,
  Copy,
  Database,
  Download,
  ShieldCheck,
  Table2,
} from "lucide-react";
import type { QueryResult } from "../types";

interface SqlAuditBarProps {
  result: QueryResult;
}

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  let text =
    typeof value === "object" ? JSON.stringify(value) : String(value);
  if (/^[=+\-@]/.test(text)) text = `'${text}`;
  if (/[",\r\n]/.test(text)) text = `"${text.replace(/"/g, '""')}"`;
  return text;
}

async function copyText(text: string): Promise<void> {
  if (navigator.clipboard && window.isSecureContext) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const area = document.createElement("textarea");
  area.value = text;
  area.style.position = "fixed";
  area.style.opacity = "0";
  document.body.appendChild(area);
  area.focus();
  area.select();
  document.execCommand("copy");
  document.body.removeChild(area);
}

export default function SqlAuditBar({ result }: SqlAuditBarProps) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (timer.current) window.clearTimeout(timer.current);
    },
    [],
  );

  const onCopy = async () => {
    try {
      await copyText(result.sql);
      setCopied(true);
      if (timer.current) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopied(false), 1_600);
    } catch {
      setCopied(false);
    }
  };

  const exportCsv = () => {
    const lines = [
      result.columns.map(csvCell).join(","),
      ...result.rows.map((row) =>
        result.columns.map((column) => csvCell(row[column])).join(","),
      ),
    ];
    const blob = new Blob([`\uFEFF${lines.join("\r\n")}`], {
      type: "text/csv;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
    anchor.download = `sieveql-results-${stamp}.csv`;
    anchor.href = url;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="panel overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] px-4 py-2.5">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
          <h2 className="text-[10px] font-semibold uppercase tracking-[0.15em] text-slate-500">
            SQL Audit
          </h2>
          <span className="rounded border border-emerald-400/15 bg-emerald-400/[0.05] px-1.5 py-0.5 font-mono text-[8.5px] uppercase tracking-wider text-emerald-400/80">
            sanitized
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onCopy}
            className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.08] bg-white/[0.025] px-2.5 py-1.5 text-[10px] font-medium text-slate-400 transition-colors hover:border-white/20 hover:text-white"
          >
            {copied ? (
              <Check className="h-3 w-3 text-emerald-400" />
            ) : (
              <Copy className="h-3 w-3" />
            )}
            {copied ? "Copied" : "Copy SQL"}
          </button>
          <button
            type="button"
            onClick={exportCsv}
            disabled={result.rows.length === 0}
            className="inline-flex items-center gap-1.5 rounded-md border border-indigo-400/20 bg-indigo-400/[0.06] px-2.5 py-1.5 text-[10px] font-medium text-indigo-300 transition-colors hover:border-indigo-400/35 hover:bg-indigo-400/[0.1] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Download className="h-3 w-3" />
            Export CSV
          </button>
        </div>
      </div>

      <div className="max-h-64 overflow-auto bg-[#0b1120]/70 p-3.5">
        <Highlight theme={themes.vsDark} code={result.sql.trim()} language="sql">
          {({ className, style, tokens, getLineProps, getTokenProps }) => (
            <pre
              className={`${className} overflow-x-auto whitespace-pre-wrap break-words font-mono text-[11px] leading-[1.75]`}
              style={{ ...style, backgroundColor: "transparent", margin: 0 }}
            >
              {tokens.map((line, index) => (
                <div key={index} {...getLineProps({ line })}>
                  {line.map((token, tokenIndex) => (
                    <span key={tokenIndex} {...getTokenProps({ token })} />
                  ))}
                </div>
              ))}
            </pre>
          )}
        </Highlight>
      </div>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-white/[0.06] bg-black/15 px-4 py-2.5 font-mono text-[9.5px] text-slate-500">
        <span className="inline-flex items-center gap-1.5">
          <Clock3 className="h-3 w-3 text-indigo-400" />
          <span className="text-slate-300">{result.execution_ms.toFixed(1)}</span> ms
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Table2 className="h-3 w-3 text-indigo-400" />
          <span className="text-slate-300">{result.row_count}</span> rows
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Database className="h-3 w-3 text-indigo-400" />
          <span className="text-slate-300">{result.provider}</span>
        </span>
        {result.cached && (
          <span className="rounded border border-emerald-400/20 bg-emerald-400/[0.07] px-1.5 py-0.5 text-[8.5px] uppercase tracking-wider text-emerald-300">
            cache hit
          </span>
        )}
        <span className="ml-auto hidden items-center gap-1 text-slate-600 sm:inline-flex">
          LIMIT {result.guardrails.row_limit_applied} · 5s timeout · read-only
        </span>
      </div>
    </section>
  );
}
