import type * as React from "react"
import { trace } from "@/lab/colors"
import { M, Scene, Svg, T, easeInOut, enter, lerp, spring } from "./kit"

/*
 * What this course's films draw again and again: machines, databases, queues, streams of requests, axes and the last
 * card. In stage units (100 × 56.25), like everything from ./kit. The shapes follow the lessons' FlowMap: a server is
 * a box, a database a cylinder, a queue a row of cells whose right end goes first.
 */

export const REQ = trace.request
export const LAT = trace.latency
export const ERR = trace.error
export const GOOD = trace.good
export const CAP = trace.capacity
export const SEC = trace.second
export const THIRD = trace.third
export const MUTED = "var(--muted-foreground)"
export const FAINT = "var(--faint-foreground)"
export const PAPER = "var(--background)"

/** 0 → 1 over `dur` seconds from `at`, eased in and out; a cut when motion is reduced. */
export const move = (t: number, at: number, dur: number, still: boolean) => (still ? (t >= at ? 1 : 0) : easeInOut((t - at) / dur))
/** The scale of something that lands at `at`: a little large, then settles. */
export const land = (t: number, at: number, still: boolean, from = 1.3) => (still || t < at ? 1 : lerp(from, 1, spring(t, at)))
/** Shown from `a` to `b`, with the usual fades. */
export const during = (t: number, a: number, b: number) => enter(t, a, 0.4) * (1 - enter(t, b, 0.35))

type Color = string | undefined

/** A machine: a box around (x, y), its name inside, a reading under it. `load` fills a meter along its foot. */
export function Server({ x, y, w = 13, h = 8, label, sub, color, subColor, load, dead, o = 1, size = 2.6 }: { x: number; y: number; w?: number; h?: number; label?: React.ReactNode; sub?: React.ReactNode; color?: Color; subColor?: Color; load?: number; dead?: number; o?: number; size?: number }) {
  if (o <= 0.001) return null
  const fade = o * (1 - 0.55 * (dead ?? 0))
  return (
    <>
      <Svg>
        <g opacity={fade}>
          <rect x={x - w / 2} y={y - h / 2} width={w} height={h} rx={1.1} fill={PAPER} stroke={color ?? "currentColor"} strokeWidth={color ? 0.4 : 0.28} />
          {load != null && (
            <>
              <rect x={x - w / 2 + 1.2} y={y + h / 2 - 1.8} width={w - 2.4} height={0.8} rx={0.4} fill="var(--muted)" stroke="none" />
              <rect x={x - w / 2 + 1.2} y={y + h / 2 - 1.8} width={(w - 2.4) * Math.max(0, Math.min(1, load))} height={0.8} rx={0.4} fill={load >= 0.999 ? ERR : CAP} stroke="none" />
            </>
          )}
        </g>
        {!!dead && <path d={`M${x - w / 2 + 1} ${y - h / 2 + 1}L${x + w / 2 - 1} ${y + h / 2 - 1}M${x + w / 2 - 1} ${y - h / 2 + 1}L${x - w / 2 + 1} ${y + h / 2 - 1}`} stroke={ERR} strokeWidth={0.5} opacity={dead * o} />}
      </Svg>
      {label != null && (
        <T x={x} y={load != null ? y - 0.7 : y} size={size} weight={600} o={fade}>
          {label}
        </T>
      )}
      {sub != null && (
        <T x={x} y={y + h / 2 + 2.4} size={2.4} color={subColor ?? MUTED} o={o} className="tabular">
          {sub}
        </T>
      )}
    </>
  )
}

/** A database: a cylinder around (x, y). */
export function Database({ x, y, w = 13, h = 10, label, sub, color, subColor, dead, o = 1, size = 2.6 }: { x: number; y: number; w?: number; h?: number; label?: React.ReactNode; sub?: React.ReactNode; color?: Color; subColor?: Color; dead?: number; o?: number; size?: number }) {
  if (o <= 0.001) return null
  const [l, r, top, foot, ry] = [x - w / 2, x + w / 2, y - h / 2, y + h / 2, w * 0.1]
  const fade = o * (1 - 0.55 * (dead ?? 0))
  const pen = { fill: PAPER, stroke: color ?? "currentColor", strokeWidth: color ? 0.4 : 0.28 }
  return (
    <>
      <Svg>
        <g opacity={fade}>
          <path d={`M${l} ${top + ry}V${foot - ry}A${w / 2} ${ry} 0 0 0 ${r} ${foot - ry}V${top + ry}`} {...pen} />
          <ellipse cx={x} cy={top + ry} rx={w / 2} ry={ry} {...pen} />
        </g>
        {!!dead && <path d={`M${l + 1} ${top + 1}L${r - 1} ${foot - 1}M${r - 1} ${top + 1}L${l + 1} ${foot - 1}`} stroke={ERR} strokeWidth={0.5} opacity={dead * o} />}
      </Svg>
      {label != null && (
        <T x={x} y={y + ry / 2 + 0.3} size={size} weight={600} o={fade}>
          {label}
        </T>
      )}
      {sub != null && (
        <T x={x} y={foot + 2.4} size={2.4} color={subColor ?? MUTED} o={o} className="tabular">
          {sub}
        </T>
      )}
    </>
  )
}

/** People, a phone, a caller: a capsule. */
export function Client({ x, y, w = 11, h = 5.6, label = "用户", color, o = 1, size = 2.4 }: { x: number; y: number; w?: number; h?: number; label?: React.ReactNode; color?: Color; o?: number; size?: number }) {
  if (o <= 0.001) return null
  return (
    <>
      <Svg>
        <rect x={x - w / 2} y={y - h / 2} width={w} height={h} rx={h / 2} fill={PAPER} stroke={color ?? "currentColor"} strokeWidth={color ? 0.4 : 0.28} opacity={o} />
      </Svg>
      <T x={x} y={y} size={size} o={o}>
        {label}
      </T>
    </>
  )
}

/** A queue: `slots` cells from x to the right, the right end first. Goes inside an <Svg>. */
export function Cells({ x, y, slots, n, color = REQ, hot, cell = 2.4, gap = 0.6 }: { x: number; y: number; slots: number; n: number; color?: string; hot?: boolean; cell?: number; gap?: number }) {
  return (
    <>
      <rect x={x - 0.7} y={y - cell / 2 - 0.7} width={slots * (cell + gap) - gap + 1.4} height={cell + 1.4} rx={0.7} fill={PAPER} stroke={hot ? ERR : "currentColor"} strokeWidth={0.26} />
      {Array.from({ length: slots }, (_, k) => (
        <rect key={k} x={x + k * (cell + gap)} y={y - cell / 2} width={cell} height={cell} rx={0.35} fill={k >= slots - n ? color : "var(--muted)"} stroke="none" />
      ))}
    </>
  )
}
/** How wide a queue of `slots` cells is, for placing what comes after it. */
export const cellsWidth = (slots: number, cell = 2.4, gap = 0.6) => slots * (cell + gap) - gap

/** Requests along a line: `n` dots at fixed phases, so the stream thickens without jumping. Goes inside an <Svg>. */
export function Stream({ t, from, to, n, speed = 9, color = REQ, hollow, r = 0.62, line = true }: { t: number; from: [number, number]; to: [number, number]; n: number; speed?: number; color?: string; hollow?: boolean; r?: number; line?: boolean }) {
  const len = Math.hypot(to[0] - from[0], to[1] - from[1])
  return (
    <>
      {line && <path d={`M${from[0]} ${from[1]}L${to[0]} ${to[1]}`} stroke={FAINT} strokeWidth={0.22} />}
      {Array.from({ length: Math.max(0, Math.round(n)) }, (_, i) => {
        const p = ((((t * speed) / len + i * 0.618034) % 1) + 1) % 1
        return <circle key={i} cx={lerp(from[0], to[0], p)} cy={lerp(from[1], to[1], p)} r={r} fill={hollow ? PAPER : color} stroke={hollow ? color : "none"} strokeWidth={0.26} />
      })}
    </>
  )
}

/** One request on its way: at p = 0 at `from`, at 1 at `to`, not drawn outside. Goes inside an <Svg>. */
export function Packet({ p, from, to, color = REQ, hollow, r = 0.95 }: { p: number; from: [number, number]; to: [number, number]; color?: string; hollow?: boolean; r?: number }) {
  if (p <= 0 || p >= 1) return null
  return <circle cx={lerp(from[0], to[0], p)} cy={lerp(from[1], to[1], p)} r={r} fill={hollow ? PAPER : color} stroke={hollow ? color : "none"} strokeWidth={0.3} />
}

/** The two axes of a chart, drawing themselves as p goes 0 → 1. Goes inside an <Svg>. */
export function Axes({ x0, x1, y0, y1, p }: { x0: number; x1: number; y0: number; y1: number; p: number }) {
  if (p <= 0) return null
  return <path d={`M${x0} ${lerp(y0, y1, p)}V${y0}H${lerp(x0, x1, p)}`} stroke={FAINT} strokeWidth={0.26} fill="none" />
}

/** A line through points as an SVG path. */
export const pathOf = (pts: readonly (readonly [number, number])[]) => pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(2)} ${y.toFixed(2)}`).join("")

/** A number with weight: the reading that a scene is about. */
export function Big({ x, y, t, at, until = Infinity, still, color, size = 4.4, anchor, children }: { x: number; y: number; t: number; at: number; until?: number; still: boolean; color?: string; size?: number; anchor?: "start" | "middle" | "end"; children: React.ReactNode }) {
  return (
    <T x={x} y={y} size={size} weight={600} color={color} anchor={anchor} scale={land(t, at, still)} o={enter(t, at, 0.2) * (1 - enter(t, until, 0.35))} className="tabular">
      {children}
    </T>
  )
}

/** The last card: what to try in the lesson's lab. Everything else dims to 10% behind it. */
export function Outro({ t, at, drag, still, children }: { t: number; at: number; drag: number; still: boolean; children: React.ReactNode }) {
  return (
    <Scene o={enter(t, at - 0.1, 0.6)}>
      <T x={50} y={24} size={6} weight={600} dy={still ? 0 : (1 - enter(t, at, 0.5)) * 1.6}>
        动手试试
      </T>
      <T x={50} y={32.5} size={2.8} color={MUTED} o={enter(t, drag - 0.4)}>
        {children}
      </T>
      <Svg>
        <g opacity={enter(t, drag)} transform={`translate(0 ${still ? 0 : Math.sin(t * 3.2) * 0.6})`} strokeWidth={0.45}>
          <path d="M50 38V45M47.6 42.6L50 45L52.4 42.6" />
        </g>
      </Svg>
    </Scene>
  )
}
/** The opacity of everything behind the last card. */
export const behindOutro = (t: number, at: number) => 1 - 0.92 * enter(t, at - 0.1, 0.6)

export { M }
