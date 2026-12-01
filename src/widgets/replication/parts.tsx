import type * as React from "react"
import { Label, trace } from "@/lab"

/*
 * Small pieces the replication and consensus widgets share: a colour legend, a row of cells that stands for
 * a replica's log (one cell per write), and the replica box itself.
 */

export function Legend({ items }: { items: { label: React.ReactNode; color: string; hollow?: boolean }[] }) {
  return (
    <div className="mt-2 flex flex-wrap justify-center gap-x-4 gap-y-1 text-caption text-muted-foreground">
      {items.map((it, i) => (
        <span key={i} className="inline-flex items-center gap-1.5">
          <span aria-hidden className="size-2 shrink-0 rounded-sm" style={it.hollow ? { boxShadow: `inset 0 0 0 1.5px ${it.color}` } : { background: it.color }} />
          {it.label}
        </span>
      ))}
    </div>
  )
}

export type CellState = "empty" | "pending" | "filled" | "bad"

/** One write in a log: filled (it is there), pending (outlined: there, but not confirmed), bad (red), empty (not there). */
export function Cell({ x, y, w, h, state, color = trace.request }: { x: number; y: number; w: number; h: number; state: CellState; color?: string }) {
  const fill = state === "filled" ? color : state === "bad" ? trace.error : "var(--muted)"
  return (
    <rect
      x={x}
      y={y}
      width={w}
      height={h}
      rx={2}
      fill={state === "pending" ? "var(--background)" : fill}
      stroke={state === "pending" ? color : "none"}
      strokeWidth={state === "pending" ? 1.5 : undefined}
    />
  )
}

/** A replica: a rounded box with its name inside and an optional reading under it; crossed out when down. */
export function Replica({
  x,
  y,
  w = 64,
  h = 30,
  label,
  sub,
  subColor,
  down,
  lead,
  dim,
}: {
  x: number
  y: number
  w?: number
  h?: number
  label: React.ReactNode
  sub?: React.ReactNode
  subColor?: string
  down?: boolean
  /** Drawn with a heavier outline: the leader. */
  lead?: boolean
  dim?: boolean
}) {
  return (
    <g opacity={down || dim ? 0.4 : undefined}>
      <rect x={x - w / 2} y={y - h / 2} width={w} height={h} rx={6} fill="var(--background)" strokeWidth={lead ? 2.5 : 1.5} />
      <text x={x} y={y + 4.5} textAnchor="middle" fontSize={13} fontWeight={lead ? 600 : 500} stroke="none" fill="var(--foreground)">
        {label}
      </text>
      {down && <path d={`M${x - w / 2 + 6} ${y - h / 2 + 6}L${x + w / 2 - 6} ${y + h / 2 - 6}M${x + w / 2 - 6} ${y - h / 2 + 6}L${x - w / 2 + 6} ${y + h / 2 - 6}`} stroke={trace.error} />}
      {sub != null && (
        <Label x={x} y={y + h / 2 + 15} size={12} color={subColor} muted={!subColor}>
          {sub}
        </Label>
      )}
    </g>
  )
}
