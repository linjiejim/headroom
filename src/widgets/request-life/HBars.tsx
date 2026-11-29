import type * as React from "react"
import { useWidth } from "@/lab"

/*
 * Horizontal bars, one row per step: a time waterfall (each bar starts where the one before ended) or a
 * list of budget items on a log axis. The toolkit's <Plot> draws lines; this draws bars, with the name of
 * each row on the left and its value written out on the right, so the number never depends on reading
 * the bar. Fills its container's width; on a phone (about 310 px) the two text columns shrink and the
 * axis keeps fewer ticks.
 */

export interface BarSegment {
  start: number
  end: number
  color: string
}

export interface BarRow {
  key: string
  label: string
  /** The bar (or bars, stacked) on this row. None: the row shows only its text. */
  segments: BarSegment[]
  /** Text in the right-hand column: "20 ms", "已复用". */
  value: string
  /** A colour dot before the label, matching the bar. */
  dot?: string
  /** Fainter text: a step that was skipped. */
  muted?: boolean
  /** Heavier text: a total row. */
  strong?: boolean
}

export interface BarAxis {
  min: number
  max: number
  log?: boolean
  /** Tick positions on a wide chart … */
  ticks: number[]
  /** … and on a narrow one (defaults to every other tick). */
  narrowTicks?: number[]
  format: (v: number) => string
  /** Axis title under the ticks: "时间 (ms)". */
  label?: string
}

export interface BarLine {
  x: number
  label: string
  color: string
}

const ROW = 26
const BAR = 12

export function HBars({ rows, axis, lines = [], ariaLabel }: { rows: BarRow[]; axis: BarAxis; lines?: BarLine[]; ariaLabel: string }) {
  const [ref, width] = useWidth<HTMLDivElement>(640)
  const narrow = width < 420
  const labelW = narrow ? 80 : 100
  const valueW = narrow ? 62 : 80
  const x0 = labelW
  const x1 = Math.max(x0 + 40, width - valueW - 10)
  const top = lines.length ? 22 : 6
  const rowsBottom = top + rows.length * ROW
  const height = rowsBottom + 22 + (axis.label ? 18 : 0)

  const norm = (v: number) => {
    if (axis.log) {
      if (!(v > 0)) return 0
      return Math.log(v / axis.min) / Math.log(axis.max / axis.min)
    }
    return (v - axis.min) / (axis.max - axis.min)
  }
  const px = (v: number) => x0 + Math.min(1, Math.max(0, norm(v))) * (x1 - x0)
  const ticks = narrow ? (axis.narrowTicks ?? axis.ticks.filter((_, i) => i % 2 === 0)) : axis.ticks

  return (
    <div ref={ref} className="w-full min-w-0">
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={ariaLabel} className="block max-w-full select-none">
        {/* grid */}
        <g stroke="var(--border)" strokeWidth={1}>
          {ticks.map((t) => (
            <line key={t} x1={px(t)} x2={px(t)} y1={top - 2} y2={rowsBottom} />
          ))}
        </g>
        <line x1={x0} x2={x1} y1={rowsBottom} y2={rowsBottom} stroke="var(--input)" strokeWidth={1} />
        {/* tick labels */}
        <g className="tabular" fontSize={12} fill="var(--faint-foreground)">
          {ticks.map((t, i) => (
            <text key={t} x={px(t)} y={rowsBottom + 15} textAnchor={i === 0 && px(t) - x0 < 16 ? "start" : px(t) > x1 - 16 ? "end" : "middle"}>
              {axis.format(t)}
            </text>
          ))}
          {axis.label && (
            <text x={(x0 + x1) / 2} y={rowsBottom + 34} textAnchor="middle">
              {axis.label}
            </text>
          )}
        </g>
        {/* rows */}
        {rows.map((r, i) => {
          const cy = top + i * ROW + ROW / 2
          const text = r.muted ? "var(--faint-foreground)" : "var(--foreground)"
          return (
            <g key={r.key}>
              {r.dot && <circle cx={4} cy={cy} r={3.5} fill={r.dot} />}
              <text x={r.dot ? 12 : 0} y={cy + 4.5} fontSize={12} fontWeight={r.strong ? 600 : 400} fill={text}>
                {r.label}
              </text>
              {r.segments.map((s, k) => {
                const a = px(s.start)
                const b = px(s.end)
                if (!(s.end >= s.start)) return null
                return <rect key={k} x={a} y={cy - BAR / 2} width={Math.max(2, b - a)} height={BAR} rx={2} fill={s.color} />
              })}
              <text x={width} y={cy + 4.5} textAnchor="end" fontSize={12} fontWeight={r.strong ? 600 : 400} fill={r.muted ? "var(--faint-foreground)" : "var(--foreground)"} className="tabular">
                {r.value}
              </text>
            </g>
          )
        })}
        {/* reference lines on top of the bars */}
        {lines.map((l) => {
          const x = px(l.x)
          const anchor = x > x1 - 40 ? "end" : x < x0 + 40 ? "start" : "middle"
          return (
            <g key={l.label}>
              <line x1={x} x2={x} y1={top - 4} y2={rowsBottom} stroke={l.color} strokeWidth={1.25} strokeDasharray="4 3" />
              <text x={x} y={13} textAnchor={anchor} fontSize={12} fill={l.color}>
                {l.label}
              </text>
            </g>
          )
        })}
      </svg>
    </div>
  )
}

/** A short legend line under a chart: coloured dots with their names. */
export function Legend({ items }: { items: { label: React.ReactNode; color: string }[] }) {
  return (
    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-caption text-muted-foreground">
      {items.map((it, i) => (
        <span key={i} className="inline-flex items-center gap-1.5">
          <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: it.color }} />
          {it.label}
        </span>
      ))}
    </div>
  )
}
