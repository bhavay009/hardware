"use client";

import { useId, useMemo, useState } from "react";
import { cn, formatPaise } from "@/lib/utils";

/**
 * Dashboard charts.
 *
 * Two rules shape everything here:
 *
 * 1. **Most of these encode magnitude, not identity**, so they use a single hue.
 *    Painting each category a different colour would imply the categories are a
 *    palette-worthy dimension; painting them darker-where-bigger would imply an
 *    ordering that is already carried by length. Both are noise.
 *
 * 2. **Every value is readable without hovering.** Tooltips are an enhancement,
 *    never the only way to read a number — and because one validated slot sits
 *    below 3:1 on the light surface, direct labels and a table view are required
 *    relief, not a nicety.
 *
 * Mark specs: bars ≤24px with a 4px rounded data-end square at the baseline,
 * 2px lines, ≥8px markers with a 2px surface ring, area fills at ~10% opacity,
 * hairline solid gridlines. No dual axes anywhere.
 */

/* ── Stat tile ──────────────────────────────────────────────────────────── */

export function StatTile({
  label,
  value,
  delta,
  hint,
  tone = "neutral",
}: {
  label: string;
  value: string;
  delta?: { value: number; label: string } | null;
  hint?: string;
  tone?: "neutral" | "warning";
}) {
  return (
    <div className="rounded-[--radius-lg] border border-border bg-surface p-5">
      <p className="text-xs text-muted-foreground">{label}</p>
      {/* Proportional numerals, not tabular: equal-width digits make a large
          standalone figure look gappy. Tabular is for columns. */}
      <p
        className={cn(
          "mt-2 font-sans text-3xl font-semibold tracking-tight",
          tone === "warning" && "text-[--color-warning]",
        )}
      >
        {value}
      </p>
      <div className="mt-1.5 flex items-baseline gap-2">
        {delta && (
          <span
            className={cn(
              "text-xs font-medium tabular-nums",
              delta.value > 0
                ? "text-[--color-success]"
                : delta.value < 0
                  ? "text-[--color-danger]"
                  : "text-muted-foreground",
            )}
          >
            {delta.value > 0 ? "▲" : delta.value < 0 ? "▼" : "—"}{" "}
            {Math.abs(delta.value).toFixed(1)}%
          </span>
        )}
        {(delta?.label || hint) && (
          <span className="text-2xs text-muted-foreground">{delta?.label ?? hint}</span>
        )}
      </div>
    </div>
  );
}

/* ── Chart shell ────────────────────────────────────────────────────────── */

function ChartCard({
  title,
  subtitle,
  children,
  table,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  table?: React.ReactNode;
}) {
  const [showTable, setShowTable] = useState(false);

  return (
    <section className="rounded-[--radius-lg] border border-border bg-surface p-5">
      <header className="mb-4 flex items-start justify-between gap-4">
        <div>
          <h3 className="font-display text-sm font-semibold">{title}</h3>
          {subtitle && <p className="mt-0.5 text-2xs text-muted-foreground">{subtitle}</p>}
        </div>
        {table && (
          <button
            type="button"
            onClick={() => setShowTable((v) => !v)}
            aria-pressed={showTable}
            className="shrink-0 rounded-[--radius-xs] border border-border px-2 py-1 text-2xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            {showTable ? "Chart" : "Table"}
          </button>
        )}
      </header>
      {showTable && table ? table : children}
    </section>
  );
}

/* ── Revenue over time ───────────────────────────────────────────────────── */

export interface SeriesPoint {
  date: string;
  revenue: number;
  orders: number;
}

/**
 * Single-series area + line with a crosshair tooltip.
 *
 * One series means no legend — the title names it. Revenue and order count are
 * deliberately *not* plotted together: two measures of different scale on one
 * plot would need a second y-axis, which is the single worst thing you can do to
 * a chart. Order count lives in its own tile.
 */
export function RevenueChart({ data }: { data: SeriesPoint[] }) {
  const gradientId = useId();
  const [hover, setHover] = useState<number | null>(null);

  const W = 720;
  const H = 220;
  const PAD = { top: 16, right: 16, bottom: 28, left: 56 };
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;

  const { max, points, ticks } = useMemo(() => {
    const values = data.map((d) => d.revenue);
    const rawMax = Math.max(...values, 1);
    // Round the axis up to a clean step so gridline labels are legible numbers.
    const step = niceStep(rawMax / 4);
    const max = Math.ceil(rawMax / step) * step || step;

    const points = data.map((d, i) => ({
      ...d,
      x: PAD.left + (data.length === 1 ? plotW / 2 : (i / (data.length - 1)) * plotW),
      y: PAD.top + plotH - (d.revenue / max) * plotH,
    }));

    const ticks = Array.from({ length: 5 }, (_, i) => {
      const value = (max / 4) * i;
      return { value, y: PAD.top + plotH - (value / max) * plotH };
    });

    return { max, points, ticks };
  }, [data, plotH, plotW, PAD.left, PAD.top]);

  if (data.length === 0) return <EmptyChart />;

  const line = points.map((p, i) => `${i === 0 ? "M" : "L"}${p.x},${p.y}`).join(" ");
  const area = `${line} L${points[points.length - 1]!.x},${PAD.top + plotH} L${points[0]!.x},${PAD.top + plotH} Z`;
  const active = hover !== null ? points[hover] : null;
  const last = points[points.length - 1]!;

  return (
    <ChartCard
      title="Revenue"
      subtitle={`Daily, last ${data.length} days · GST-inclusive order value`}
      table={<SeriesTable data={data} />}
    >
      <div className="relative">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="w-full"
          role="img"
          aria-label={`Daily revenue for the last ${data.length} days. Peak ${formatPaise(Math.max(...data.map((d) => d.revenue)))}.`}
          onMouseLeave={() => setHover(null)}
        >
          {/* Gridlines: hairline, solid, recessive. Never dashed. */}
          {ticks.map((t) => (
            <g key={t.value}>
              <line
                x1={PAD.left}
                x2={W - PAD.right}
                y1={t.y}
                y2={t.y}
                stroke="var(--viz-grid)"
                strokeWidth="1"
              />
              <text
                x={PAD.left - 8}
                y={t.y + 3}
                textAnchor="end"
                className="fill-[--viz-axis-text] text-[9px] tabular-nums"
              >
                {compactRupees(t.value)}
              </text>
            </g>
          ))}

          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--viz-series-1)" stopOpacity="0.16" />
              <stop offset="100%" stopColor="var(--viz-series-1)" stopOpacity="0" />
            </linearGradient>
          </defs>

          <path d={area} fill={`url(#${gradientId})`} />
          <path
            d={line}
            fill="none"
            stroke="var(--viz-series-1)"
            strokeWidth="2"
            strokeLinejoin="round"
            strokeLinecap="round"
          />

          {/* Selective direct label: the latest value only. A number on every
              point is chaos and goes unread. */}
          <circle cx={last.x} cy={last.y} r="4.5" fill="var(--viz-series-1)" stroke="var(--surface)" strokeWidth="2" />

          {/* Crosshair */}
          {active && (
            <>
              <line
                x1={active.x}
                x2={active.x}
                y1={PAD.top}
                y2={PAD.top + plotH}
                stroke="var(--viz-grid)"
                strokeWidth="1"
              />
              <circle cx={active.x} cy={active.y} r="5" fill="var(--viz-series-1)" stroke="var(--surface)" strokeWidth="2" />
            </>
          )}

          {/* Invisible hit bands — a 2px line is an impossible hover target, so
              each point gets a full-height column. */}
          {points.map((p, i) => (
            <rect
              key={p.date}
              x={p.x - plotW / Math.max(data.length - 1, 1) / 2}
              y={PAD.top}
              width={plotW / Math.max(data.length - 1, 1)}
              height={plotH}
              fill="transparent"
              onMouseEnter={() => setHover(i)}
            />
          ))}

          {/* x labels: first, middle, last only — 30 dates would collide */}
          {[0, Math.floor(data.length / 2), data.length - 1].map((i) => {
            const p = points[i];
            if (!p) return null;
            return (
              <text
                key={i}
                x={p.x}
                y={H - 8}
                textAnchor={i === 0 ? "start" : i === data.length - 1 ? "end" : "middle"}
                className="fill-[--viz-axis-text] text-[9px]"
              >
                {shortDate(p.date)}
              </text>
            );
          })}
        </svg>

        {active && (
          <div
            className="pointer-events-none absolute -translate-x-1/2 rounded-[--radius-sm] border border-border bg-surface px-3 py-2 text-xs shadow-[var(--shadow-lifted)]"
            style={{ left: `${(active.x / W) * 100}%`, top: 0 }}
            role="status"
          >
            <p className="font-medium">{longDate(active.date)}</p>
            <p className="mt-0.5 tabular-nums">{formatPaise(active.revenue)}</p>
            <p className="text-2xs text-muted-foreground tabular-nums">
              {active.orders} {active.orders === 1 ? "order" : "orders"}
            </p>
          </div>
        )}
      </div>
    </ChartCard>
  );
}

/* ── Horizontal magnitude bars ───────────────────────────────────────────── */

export interface BarDatum {
  label: string;
  sublabel?: string;
  value: number;
  /** Rendered next to the bar. Pre-formatted so the caller controls units. */
  display: string;
}

/**
 * Horizontal bars for ranked magnitude (sales by category, top products).
 *
 * All bars share one hue: length already encodes the value, so colour would be
 * redundant at best and a fake ordering at worst. Labels sit outside the bar so
 * they can never be clipped by a short one.
 */
export function RankedBars({
  title,
  subtitle,
  data,
  emptyMessage = "No data in this period",
}: {
  title: string;
  subtitle?: string;
  data: BarDatum[];
  emptyMessage?: string;
}) {
  const max = Math.max(...data.map((d) => d.value), 1);

  return (
    <ChartCard title={title} subtitle={subtitle} table={<BarTable data={data} />}>
      {data.length === 0 ? (
        <EmptyChart message={emptyMessage} />
      ) : (
        <ul className="space-y-3">
          {data.map((d) => (
            <li key={d.label}>
              <div className="mb-1.5 flex items-baseline justify-between gap-3">
                <span className="min-w-0 truncate text-xs font-medium">
                  {d.label}
                  {d.sublabel && (
                    <span className="ml-2 font-mono text-2xs text-muted-foreground">
                      {d.sublabel}
                    </span>
                  )}
                </span>
                {/* Direct label — the value is always readable without hover. */}
                <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                  {d.display}
                </span>
              </div>
              {/* Track + fill. The fill is capped at 10px thick (well under the
                  24px ceiling) with a 4px rounded data-end. */}
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-r-[4px] transition-[width] duration-700 ease-[cubic-bezier(0.16,1,0.3,1)]"
                  style={{
                    width: `${Math.max((d.value / max) * 100, 1.5)}%`,
                    backgroundColor: "var(--viz-series-1)",
                  }}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
    </ChartCard>
  );
}

/* ── Status distribution ────────────────────────────────────────────────── */

export interface StatusDatum {
  status: string;
  count: number;
  value: number;
}

/**
 * Order pipeline. Rendered as labelled counts rather than a pie: a pie with
 * seven close slices is unreadable, and the question here ("how many are stuck
 * in PENDING?") is answered by a number, not an angle.
 */
export function StatusBreakdown({ data }: { data: StatusDatum[] }) {
  const total = data.reduce((a, d) => a + d.count, 0);

  return (
    <ChartCard
      title="Order pipeline"
      subtitle="Orders by status in the selected period"
      table={
        <BarTable
          data={data.map((d) => ({
            label: d.status.replace(/_/g, " "),
            value: d.count,
            display: String(d.count),
          }))}
        />
      }
    >
      {data.length === 0 ? (
        <EmptyChart />
      ) : (
        <ul className="space-y-2.5">
          {data.map((d) => (
            <li key={d.status} className="flex items-center gap-3">
              <span className="w-28 shrink-0 truncate text-xs capitalize">
                {d.status.replace(/_/g, " ").toLowerCase()}
              </span>
              <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-r-[4px]"
                  style={{
                    width: `${Math.max((d.count / total) * 100, 2)}%`,
                    backgroundColor: "var(--viz-series-1)",
                  }}
                />
              </div>
              <span className="w-10 shrink-0 text-right text-xs font-medium tabular-nums">
                {d.count}
              </span>
              <span className="w-24 shrink-0 text-right text-2xs tabular-nums text-muted-foreground">
                {formatPaise(d.value)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </ChartCard>
  );
}

/* ── Table views (relief for the contrast WARN) ─────────────────────────── */

function SeriesTable({ data }: { data: SeriesPoint[] }) {
  return (
    <div className="max-h-64 overflow-auto">
      <table className="w-full text-xs">
        <thead className="sticky top-0 bg-surface">
          <tr className="border-b border-border text-left text-muted-foreground">
            <th scope="col" className="py-2 font-medium">Date</th>
            <th scope="col" className="py-2 text-right font-medium">Revenue</th>
            <th scope="col" className="py-2 text-right font-medium">Orders</th>
          </tr>
        </thead>
        <tbody>
          {data.map((d) => (
            <tr key={d.date} className="border-b border-border/60">
              <td className="py-1.5">{longDate(d.date)}</td>
              <td className="py-1.5 text-right tabular-nums">{formatPaise(d.revenue)}</td>
              <td className="py-1.5 text-right tabular-nums">{d.orders}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function BarTable({ data }: { data: BarDatum[] }) {
  return (
    <div className="max-h-64 overflow-auto">
      <table className="w-full text-xs">
        <thead className="sticky top-0 bg-surface">
          <tr className="border-b border-border text-left text-muted-foreground">
            <th scope="col" className="py-2 font-medium">Name</th>
            <th scope="col" className="py-2 text-right font-medium">Value</th>
          </tr>
        </thead>
        <tbody>
          {data.map((d) => (
            <tr key={d.label} className="border-b border-border/60">
              <td className="py-1.5">
                {d.label}
                {d.sublabel && (
                  <span className="ml-2 font-mono text-2xs text-muted-foreground">{d.sublabel}</span>
                )}
              </td>
              <td className="py-1.5 text-right tabular-nums">{d.display}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function EmptyChart({ message = "No data yet" }: { message?: string }) {
  return (
    <div className="grid h-40 place-items-center rounded-[--radius-md] border border-dashed border-border">
      <p className="text-xs text-muted-foreground">{message}</p>
    </div>
  );
}

/* ── Helpers ────────────────────────────────────────────────────────────── */

/** Round an axis step up to 1, 2 or 5 × a power of ten so labels read cleanly. */
function niceStep(rough: number): number {
  if (rough <= 0) return 1;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const normalised = rough / magnitude;
  const step = normalised <= 1 ? 1 : normalised <= 2 ? 2 : normalised <= 5 ? 5 : 10;
  return step * magnitude;
}

/** Axis labels in rupees, abbreviated Indian-style (K / L / Cr). */
function compactRupees(paise: number): string {
  const rupees = paise / 100;
  if (rupees >= 1e7) return `₹${(rupees / 1e7).toFixed(1)}Cr`;
  if (rupees >= 1e5) return `₹${(rupees / 1e5).toFixed(1)}L`;
  if (rupees >= 1000) return `₹${Math.round(rupees / 1000)}K`;
  return `₹${Math.round(rupees)}`;
}

function shortDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

function longDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
}
