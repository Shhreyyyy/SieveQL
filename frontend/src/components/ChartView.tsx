import { useEffect, useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { BarChart3, Table2 } from "lucide-react";
import type { QueryResult } from "../types";
import DataTable from "./DataTable";

interface ChartViewProps {
  result: QueryResult;
}

const PIE_COLORS = [
  "#6366f1",
  "#34d399",
  "#f59e0b",
  "#f472b6",
  "#38bdf8",
  "#a78bfa",
  "#fb7185",
  "#4ade80",
  "#fbbf24",
  "#2dd4bf",
];

const moneyPattern = /(inr|revenue|amount|value|discount|gmv)/i;

function isMoneyKey(key: string | null): boolean {
  return Boolean(key && moneyPattern.test(key));
}

function asNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function compact(value: number, money: boolean): string {
  const abs = Math.abs(value);
  let formatted: string;
  if (abs >= 10_000_000) formatted = `${(value / 10_000_000).toFixed(1)}Cr`;
  else if (abs >= 100_000) formatted = `${(value / 100_000).toFixed(1)}L`;
  else if (abs >= 1_000) formatted = `${(value / 1_000).toFixed(1)}K`;
  else formatted = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 1 }).format(value);
  return money ? `₹${formatted}` : formatted;
}

function metric(value: unknown, key: string | null): string {
  const numeric = asNumber(value);
  if (numeric === null) return "—";
  if (isMoneyKey(key)) {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: "INR",
      maximumFractionDigits: numeric % 1 === 0 ? 0 : 2,
    }).format(numeric);
  }
  return new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format(numeric);
}

export default function ChartView({ result }: ChartViewProps) {
  const xKey = result.x_key;
  const yKey = result.y_key;
  const money = isMoneyKey(yKey);

  const chartData = useMemo(() => {
    if (!xKey || !yKey) return [];
    return result.rows
      .map((row) => {
        const y = asNumber(row[yKey]);
        if (y === null) return null;
        return {
          x: String(row[xKey] ?? "—"),
          y,
        };
      })
      .filter((row): row is { x: string; y: number } => row !== null);
  }, [result.rows, xKey, yKey]);

  const chartReady =
    result.chart_type !== "table" &&
    Boolean(xKey && yKey) &&
    chartData.length > 0 &&
    result.columns.includes(xKey as string) &&
    result.columns.includes(yKey as string);

  const [mode, setMode] = useState<"chart" | "table">(chartReady ? "chart" : "table");

  useEffect(() => {
    setMode(chartReady ? "chart" : "table");
  }, [result.sql, chartReady]);

  const tooltipStyle = {
    background: "#0f172a",
    border: "1px solid rgba(148,163,184,0.18)",
    borderRadius: "8px",
    fontSize: "11px",
    color: "#e2e8f0",
    boxShadow: "0 18px 40px rgba(0,0,0,0.45)",
  };

  const renderChart = () => {
    if (!chartReady || !xKey || !yKey) return null;

    const commonAxis = {
      tick: { fill: "#64748b", fontSize: 10 },
      axisLine: { stroke: "rgba(148,163,184,0.12)" },
      tickLine: false,
    };

    if (result.chart_type === "pie") {
      return (
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={chartData}
              dataKey="y"
              nameKey="x"
              name={yKey}
              cx="50%"
              cy="48%"
              innerRadius="42%"
              outerRadius="72%"
              paddingAngle={2}
              stroke="rgba(2,6,23,0.65)"
              strokeWidth={2}
            >
              {chartData.map((entry, index) => (
                <Cell key={`${entry.x}-${index}`} fill={PIE_COLORS[index % PIE_COLORS.length]} />
              ))}
            </Pie>
            <Tooltip
              contentStyle={tooltipStyle}
              formatter={(value) => [metric(value, yKey), yKey]}
              labelFormatter={(label) => `${xKey}: ${label}`}
            />
            <Legend
              verticalAlign="bottom"
              iconType="circle"
              iconSize={7}
              formatter={(value) => (
                <span style={{ color: "#94a3b8", fontSize: 10 }}>{value}</span>
              )}
            />
          </PieChart>
        </ResponsiveContainer>
      );
    }

    if (result.chart_type === "line") {
      return (
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={chartData} margin={{ top: 12, right: 14, left: 4, bottom: 4 }}>
            <CartesianGrid stroke="rgba(148,163,184,0.08)" vertical={false} />
            <XAxis
              dataKey="x"
              {...commonAxis}
              minTickGap={24}
              tickFormatter={(value: string) =>
                value.length > 16 ? `${value.slice(0, 15)}…` : value
              }
            />
            <YAxis
              {...commonAxis}
              width={68}
              tickFormatter={(value: number) => compact(value, money)}
            />
            <Tooltip
              contentStyle={tooltipStyle}
              formatter={(value) => [metric(value, yKey), yKey]}
              labelFormatter={(label) => `${xKey}: ${label}`}
            />
            <Line
              type="monotone"
              dataKey="y"
              name={yKey}
              stroke="#34d399"
              strokeWidth={2.2}
              dot={{ r: 2.4, fill: "#34d399", strokeWidth: 0 }}
              activeDot={{ r: 4.5, stroke: "#022c22", strokeWidth: 2 }}
            />
          </LineChart>
        </ResponsiveContainer>
      );
    }

    return (
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={chartData} margin={{ top: 12, right: 14, left: 4, bottom: 4 }}>
          <CartesianGrid stroke="rgba(148,163,184,0.08)" vertical={false} />
          <XAxis
            dataKey="x"
            {...commonAxis}
            minTickGap={16}
            tickFormatter={(value: string) =>
              value.length > 15 ? `${value.slice(0, 14)}…` : value
            }
          />
          <YAxis
            {...commonAxis}
            width={68}
            tickFormatter={(value: number) => compact(value, money)}
          />
          <Tooltip
            contentStyle={tooltipStyle}
            cursor={{ fill: "rgba(99,102,241,0.06)" }}
            formatter={(value) => [metric(value, yKey), yKey]}
            labelFormatter={(label) => `${xKey}: ${label}`}
          />
          <Bar dataKey="y" name={yKey} fill="#6366f1" radius={[4, 4, 0, 0]} maxBarSize={52} />
        </BarChart>
      </ResponsiveContainer>
    );
  };

  return (
    <section className="panel overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] px-4 py-3">
        <div className="flex items-center gap-2">
          <BarChart3 className="h-3.5 w-3.5 text-indigo-400" />
          <h2 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500">
            Results
          </h2>
          <span className="rounded border border-white/[0.07] bg-white/[0.03] px-1.5 py-0.5 font-mono text-[9px] text-slate-500">
            {result.row_count} rows
          </span>
        </div>
        <div className="flex items-center gap-1 rounded-md border border-white/[0.08] bg-black/20 p-0.5">
          <button
            type="button"
            onClick={() => setMode("chart")}
            disabled={!chartReady}
            className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-[10px] font-medium transition-colors ${
              mode === "chart"
                ? "bg-indigo-500/20 text-indigo-200"
                : "text-slate-500 hover:text-slate-300"
            } disabled:cursor-not-allowed disabled:opacity-40`}
          >
            <BarChart3 className="h-3 w-3" />
            Chart
          </button>
          <button
            type="button"
            onClick={() => setMode("table")}
            className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-[10px] font-medium transition-colors ${
              mode === "table"
                ? "bg-white/[0.09] text-slate-200"
                : "text-slate-500 hover:text-slate-300"
            }`}
          >
            <Table2 className="h-3 w-3" />
            Table
          </button>
        </div>
      </div>

      {mode === "chart" && chartReady ? (
        <div className="p-3 sm:p-4">
          <div className="mb-1 flex items-center gap-2 px-1 font-mono text-[9.5px] text-slate-600">
            <span className="text-slate-400">{yKey}</span>
            <span>by</span>
            <span className="text-slate-400">{xKey}</span>
            <span className="ml-auto uppercase tracking-wider">{result.chart_type}</span>
          </div>
          <div className="h-[340px] w-full">{renderChart()}</div>
        </div>
      ) : (
        <div className="p-3 sm:p-4">
          {!chartReady && result.chart_type !== "table" && (
            <p className="mb-2 rounded border border-amber-400/15 bg-amber-400/[0.04] px-2.5 py-2 text-[10px] text-amber-200/70">
              Chart keys could not be validated against this result. Showing the table instead.
            </p>
          )}
          <DataTable columns={result.columns} rows={result.rows} />
        </div>
      )}
    </section>
  );
}
