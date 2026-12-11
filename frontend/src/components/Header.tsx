import { Database, Github, ShieldCheck, WifiOff } from "lucide-react";
import type { HealthState } from "../types";

interface HeaderProps {
  health: HealthState;
  datasetsLoaded: number;
}

const githubUrl =
  import.meta.env.VITE_GITHUB_URL || "https://github.com/Shhreyyyy/SieveQL";

function StatusPill({ health }: { health: HealthState }) {
  if (health === "ready") {
    return (
      <div className="flex max-w-[260px] items-center gap-2 rounded-full border border-emerald-400/25 bg-emerald-400/10 px-3 py-1.5 text-[11px] font-medium text-emerald-300 sm:max-w-none">
        <span className="relative flex h-2 w-2 shrink-0">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
          <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
        </span>
        <span className="truncate">DuckDB Engine Ready</span>
      </div>
    );
  }

  if (health === "offline") {
    return (
      <div className="flex max-w-[260px] items-center gap-2 rounded-full border border-rose-400/25 bg-rose-400/10 px-3 py-1.5 text-[11px] font-medium text-rose-300 sm:max-w-none">
        <WifiOff className="h-3.5 w-3.5 shrink-0" />
        <span className="truncate">Backend unreachable · retrying</span>
      </div>
    );
  }

  return (
    <div className="flex max-w-[280px] items-center gap-2 rounded-full border border-amber-400/25 bg-amber-400/10 px-3 py-1.5 text-[11px] font-medium text-amber-300 sm:max-w-none">
      <span className="relative flex h-2 w-2 shrink-0">
        <span className="absolute inline-flex h-full w-full animate-pulse-soft rounded-full bg-amber-400" />
        <span className="relative inline-flex h-2 w-2 rounded-full bg-amber-400" />
      </span>
      <span className="truncate">
        Waking up free-tier backend (~30–50s on first visit)...
      </span>
    </div>
  );
}

export default function Header({ health, datasetsLoaded }: HeaderProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-white/[0.07] bg-slate-950/80 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-[1600px] items-center justify-between gap-4 px-4 lg:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <div className="relative grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-xl border border-indigo-400/30 bg-indigo-500/15 shadow-glow">
            <svg viewBox="0 0 32 32" className="h-5 w-5" aria-hidden="true">
              <path
                d="M5.5 7.5h21L18 17.25v7.5l-4-2.25v-5.25L5.5 7.5Z"
                fill="none"
                stroke="#a5b4fc"
                strokeWidth="1.8"
                strokeLinejoin="round"
              />
              <path d="M10 11.5h12M13 15h6" stroke="#34d399" strokeWidth="1.6" />
            </svg>
          </div>
          <div className="min-w-0">
            <div className="flex items-baseline gap-2">
              <h1 className="text-[15px] font-semibold tracking-tight text-white">SieveQL</h1>
              <span className="hidden rounded border border-white/10 px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.18em] text-slate-500 sm:inline">
                read-only
              </span>
            </div>
            <p className="truncate text-[11px] text-slate-500">
              SQL &amp; CSV analytics workbench
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <div className="hidden items-center gap-1.5 rounded-full border border-white/[0.07] bg-white/[0.03] px-2.5 py-1 font-mono text-[10px] text-slate-400 xl:flex">
            <Database className="h-3 w-3 text-indigo-400" />
            {datasetsLoaded} datasets
          </div>
          <StatusPill health={health} />
          <a
            href={githubUrl}
            target="_blank"
            rel="noreferrer"
            className="hidden h-8 w-8 place-items-center rounded-lg border border-white/[0.08] text-slate-400 transition-colors hover:border-white/20 hover:bg-white/[0.05] hover:text-white sm:grid"
            aria-label="View source on GitHub"
            title="View source on GitHub"
          >
            <Github className="h-4 w-4" />
          </a>
          <div
            className="hidden h-8 w-8 place-items-center rounded-lg border border-emerald-400/15 bg-emerald-400/[0.06] text-emerald-400 sm:grid"
            title="Read-only guardrails active"
          >
            <ShieldCheck className="h-4 w-4" />
          </div>
        </div>
      </div>
    </header>
  );
}
