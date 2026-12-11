import { ReactNode, useEffect, useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import {
  ColumnDef,
  PaginationState,
  SortingState,
  flexRender,
  getCoreRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
} from "@tanstack/react-table";

type Row = Record<string, unknown>;

interface DataTableProps {
  columns: string[];
  rows: Row[];
}

const moneyPattern = /(inr|revenue|amount|value|discount|gmv)/i;
const percentPattern = /(pct|percent|rate|share)$/i;

function isNumeric(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isMoneyColumn(name: string): boolean {
  return moneyPattern.test(name);
}

function isPercentColumn(name: string): boolean {
  return percentPattern.test(name);
}

function formatNumber(value: number, name: string): string {
  if (isMoneyColumn(name)) {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: "INR",
      maximumFractionDigits: value % 1 === 0 ? 0 : 2,
    }).format(value);
  }
  if (isPercentColumn(name)) {
    return `${new Intl.NumberFormat("en-IN", {
      maximumFractionDigits: 2,
    }).format(value)}%`;
  }
  return new Intl.NumberFormat("en-IN", {
    maximumFractionDigits: 2,
  }).format(value);
}

function CellValue({ value, column }: { value: unknown; column: string }): ReactNode {
  if (value === null || value === undefined) {
    return <span className="text-slate-600">—</span>;
  }
  if (typeof value === "boolean") {
    return (
      <span
        className={`inline-flex rounded px-1.5 py-0.5 font-mono text-[9.5px] uppercase ${
          value
            ? "border border-rose-400/20 bg-rose-400/[0.08] text-rose-300"
            : "border border-white/[0.07] bg-white/[0.035] text-slate-500"
        }`}
      >
        {value ? "true" : "false"}
      </span>
    );
  }
  if (isNumeric(value)) {
    return (
      <span className="font-mono tabular-nums text-slate-300">
        {formatNumber(value, column)}
      </span>
    );
  }
  const text = String(value);
  return <span className="text-slate-300">{text}</span>;
}

export default function DataTable({ columns, rows }: DataTableProps) {
  const [sorting, setSorting] = useState<SortingState>([]);
  const [pagination, setPagination] = useState<PaginationState>({
    pageIndex: 0,
    pageSize: 25,
  });

  useEffect(() => {
    setPagination((current) => ({ ...current, pageIndex: 0 }));
    setSorting([]);
  }, [rows]);

  const numericColumns = useMemo(() => {
    const result = new Set<string>();
    for (const column of columns) {
      const values = rows.map((row) => row[column]).filter((value) => value !== null && value !== undefined);
      if (values.length > 0 && values.every(isNumeric)) result.add(column);
    }
    return result;
  }, [columns, rows]);

  const tableColumns = useMemo<ColumnDef<Row>[]>(
    () =>
      columns.map((name) => ({
        id: name,
        accessorFn: (row: Row) => row[name],
        header: name,
        cell: (info) => <CellValue value={info.getValue()} column={name} />,
      })),
    [columns],
  );

  const table = useReactTable({
    data: rows,
    columns: tableColumns,
    state: { sorting, pagination },
    onSortingChange: setSorting,
    onPaginationChange: setPagination,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
  });

  const pageCount = Math.max(1, table.getPageCount());
  const pageIndex = table.getState().pagination.pageIndex;
  const firstRow = rows.length === 0 ? 0 : pageIndex * 25 + 1;
  const lastRow = Math.min(rows.length, (pageIndex + 1) * 25);

  return (
    <div className="overflow-hidden rounded-lg border border-white/[0.07] bg-slate-950/35">
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-white/[0.07] bg-white/[0.025]">
              {table.getHeaderGroups().map((headerGroup) =>
                headerGroup.headers.map((header) => {
                  const sorted = header.column.getIsSorted();
                  const numeric = numericColumns.has(header.column.id);
                  return (
                    <th
                      key={header.id}
                      className={`whitespace-nowrap px-3 py-2.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500 ${
                        numeric ? "text-right" : "text-left"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={header.column.getToggleSortingHandler()}
                        className={`inline-flex items-center gap-1.5 transition-colors hover:text-slate-200 ${
                          numeric ? "ml-auto" : ""
                        }`}
                      >
                        {header.isPlaceholder
                          ? null
                          : flexRender(
                              header.column.columnDef.header,
                              header.getContext(),
                            )}
                        {sorted === "asc" ? (
                          <ArrowUp className="h-3 w-3 text-indigo-400" />
                        ) : sorted === "desc" ? (
                          <ArrowDown className="h-3 w-3 text-indigo-400" />
                        ) : (
                          <ArrowUpDown className="h-3 w-3 text-slate-700" />
                        )}
                      </button>
                    </th>
                  );
                }),
              )}
            </tr>
          </thead>
          <tbody>
            {table.getRowModel().rows.map((row) => (
              <tr
                key={row.id}
                className="border-b border-white/[0.045] transition-colors last:border-0 hover:bg-white/[0.025]"
              >
                {row.getVisibleCells().map((cell) => {
                  const numeric = numericColumns.has(cell.column.id);
                  return (
                    <td
                      key={cell.id}
                      className={`max-w-[340px] truncate whitespace-nowrap px-3 py-2.5 text-[11.5px] ${
                        numeric ? "text-right" : "text-left"
                      }`}
                    >
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </td>
                  );
                })}
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td
                  colSpan={Math.max(1, columns.length)}
                  className="px-4 py-12 text-center text-[12px] text-slate-600"
                >
                  The query returned no rows.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] bg-black/15 px-3 py-2.5">
        <p className="font-mono text-[9.5px] text-slate-600">
          {firstRow}–{lastRow} of {new Intl.NumberFormat("en-IN").format(rows.length)} rows
        </p>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => table.previousPage()}
            disabled={!table.getCanPreviousPage()}
            className="grid h-7 w-7 place-items-center rounded border border-white/[0.08] text-slate-400 transition-colors hover:bg-white/[0.05] hover:text-white disabled:cursor-not-allowed disabled:opacity-30"
            aria-label="Previous page"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
          <span className="min-w-[72px] text-center font-mono text-[9.5px] text-slate-500">
            Page {pageIndex + 1} / {pageCount}
          </span>
          <button
            type="button"
            onClick={() => table.nextPage()}
            disabled={!table.getCanNextPage()}
            className="grid h-7 w-7 place-items-center rounded border border-white/[0.08] text-slate-400 transition-colors hover:bg-white/[0.05] hover:text-white disabled:cursor-not-allowed disabled:opacity-30"
            aria-label="Next page"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
