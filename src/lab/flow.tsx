import * as React from "react"
import { cn } from "jim-learn/kit/lib"
import { trace } from "./colors"
import { useFrame } from "jim-learn/kit/lab"

/*
 * Traffic diagrams: the course's stage, as the schematic is Ohmwork's. Clients, load balancers, servers,
 * caches, queues and databases are nodes; requests are dots moving along the pipes between them. Nodes
 * carry live readings (queue length, utilisation, hit rate) as text, never colour alone.
 *
 * One SVG coordinate space where 1 unit = 1 CSS px at full size; lay things out on a 20-unit grid.
 * Keep a diagram 340 wide or less so a phone shows it whole (520 at most); it shrinks to 90% before
 * it scrolls. Nodes are centred on (x, y). The standard box is 72 × 44 (NODE), so its ports are at
 * (x ± 36, y) and (x, y ± 22): `ports(x, y)` returns them. Connect ports with <Pipe points={…} />.
 */

export type Pt = readonly [number, number]

const STROKE = 1.5
export const NODE = { w: 72, h: 44 } as const

/** Where pipes meet a node: the middle of each side. */
export function ports(x: number, y: number, w: number = NODE.w, h: number = NODE.h) {
  return { left: [x - w / 2, y] as Pt, right: [x + w / 2, y] as Pt, top: [x, y - h / 2] as Pt, bottom: [x, y + h / 2] as Pt }
}

/** The canvas. Scales down to fit narrow screens (never below `minScale`, then it scrolls). */
export function FlowMap({
  width,
  height,
  label,
  minScale = 0.9,
  className,
  children,
}: {
  width: number
  height: number
  /** What the picture shows, for screen readers. */
  label?: string
  minScale?: number
  className?: string
  children: React.ReactNode
}) {
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      width={width}
      height={height}
      role="img"
      aria-label={label}
      className={cn("mx-auto block select-none text-foreground", className)}
      // natural size, shrinking with the container: a percentage width would collapse inside shrink-to-fit parents
      style={{ width, maxWidth: "100%", minWidth: Math.round(width * minScale), height: "auto" }}
      fill="none"
      stroke="currentColor"
      strokeWidth={STROKE}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </svg>
  )
}

/** Text on the canvas: names, readings, annotations. Never smaller than 12. */
export function Label({
  x,
  y,
  children,
  anchor = "middle",
  size = 13,
  color,
  weight,
  muted,
}: {
  x: number
  y: number
  children: React.ReactNode
  anchor?: "start" | "middle" | "end"
  size?: number
  color?: string
  weight?: 400 | 500 | 600
  muted?: boolean
}) {
  return (
    <text x={x} y={y} textAnchor={anchor} fontSize={Math.max(12, size)} fontWeight={weight} fill={color ?? (muted ? "var(--muted-foreground)" : "var(--foreground)")} stroke="none" className="tabular">
      {children}
    </text>
  )
}

export interface NodeProps {
  x: number
  y: number
  /** Name inside the node: "服务器", "DB". Keep it to about four characters. */
  label?: React.ReactNode
  /** A live reading under the node: "队长 3", "ρ 82%". */
  sub?: React.ReactNode
  /** Second reading line under `sub`. */
  sub2?: React.ReactNode
  /** Readings above the node instead of below. */
  subSide?: "top" | "bottom"
  /** Utilisation 0–1, drawn as a bar along the bottom edge; at 1 or more the bar turns to the error colour. */
  load?: number
  /** A request is being worked on: a filled cell inside the node, like a queue slot. */
  busy?: boolean
  /** "down" crosses the node out and fades it; "hot" outlines it in the error colour (overloaded). */
  status?: "ok" | "hot" | "down"
  dim?: boolean
  color?: string
  w?: number
  h?: number
}

function Readings({ x, y, h, sub, sub2, subSide = "bottom" }: { x: number; y: number; h: number; sub?: React.ReactNode; sub2?: React.ReactNode; subSide?: "top" | "bottom" }) {
  const lines = [sub, sub2].filter((v) => v != null && v !== "")
  return (
    <>
      {lines.map((line, i) => (
        <text
          key={i}
          x={x}
          y={subSide === "bottom" ? y + h / 2 + 16 + i * 15 : y - h / 2 - 8 - (lines.length - 1 - i) * 15}
          textAnchor="middle"
          fontSize={12}
          stroke="none"
          fill="var(--muted-foreground)"
          className="tabular"
        >
          {line}
        </text>
      ))}
    </>
  )
}

function LoadBar({ x, y, w, h, load }: { x: number; y: number; w: number; h: number; load: number }) {
  const inner = w - 12
  const fill = Math.max(0, Math.min(1, load))
  return (
    <g stroke="none">
      <rect x={x - inner / 2} y={y + h / 2 - 8} width={inner} height={3} rx={1.5} fill="var(--muted)" />
      <rect x={x - inner / 2} y={y + h / 2 - 8} width={inner * fill} height={3} rx={1.5} fill={load >= 1 ? trace.error : trace.capacity} />
    </g>
  )
}

function Box({ x, y, w = NODE.w, h = NODE.h, label, sub, sub2, subSide, load, busy, status = "ok", dim, color, shape }: NodeProps & { shape: (x0: number, y0: number, w: number, h: number) => React.ReactNode }) {
  const stroke = status === "hot" ? trace.error : color
  return (
    <g opacity={dim || status === "down" ? 0.4 : undefined} style={stroke ? { color: stroke } : undefined}>
      {shape(x - w / 2, y - h / 2, w, h)}
      {busy != null && <rect x={x - w / 2 + 7} y={(load != null ? y - 3 : y) - 6} width={10} height={12} rx={2} stroke="none" fill={busy ? trace.request : "var(--muted)"} />}
      {label != null && (
        <text x={busy != null ? x + 7 : x} y={load != null ? y + 1 : y + 4.5} textAnchor="middle" fontSize={13} fontWeight={500} stroke="none" fill="var(--foreground)">
          {label}
        </text>
      )}
      {load != null && <LoadBar x={x} y={y} w={w} h={h} load={load} />}
      {status === "down" && <path d={`M${x - w / 2 + 6} ${y - h / 2 + 6}L${x + w / 2 - 6} ${y + h / 2 - 6}M${x + w / 2 - 6} ${y - h / 2 + 6}L${x - w / 2 + 6} ${y + h / 2 - 6}`} stroke={trace.error} />}
      <Readings x={x} y={y} h={h} sub={sub} sub2={sub2} subSide={subSide} />
    </g>
  )
}

/** A server, a service, a worker. */
export function ServerNode(p: NodeProps) {
  return <Box {...p} shape={(x0, y0, w, h) => <rect x={x0} y={y0} width={w} height={h} rx={6} fill="var(--background)" />} />
}

/** Where requests come from: users, browsers, an upstream service. A pill, to tell it from a server. */
export function ClientNode(p: NodeProps) {
  return <Box {...p} shape={(x0, y0, w, h) => <rect x={x0} y={y0} width={w} height={h} rx={h / 2} fill="var(--background)" />} />
}

/** A load balancer: pointed ends, traffic in on one side and spread out of the other. */
export function BalancerNode(p: NodeProps) {
  return (
    <Box
      {...p}
      shape={(x0, y0, w, h) => <path d={`M${x0 + 10} ${y0}H${x0 + w - 10}L${x0 + w} ${y0 + h / 2}L${x0 + w - 10} ${y0 + h}H${x0 + 10}L${x0} ${y0 + h / 2}Z`} fill="var(--background)" />}
    />
  )
}

/** A cache: two stacked layers. */
export function CacheNode(p: NodeProps) {
  return (
    <Box
      {...p}
      shape={(x0, y0, w, h) => (
        <>
          <rect x={x0 + 4} y={y0 - 4} width={w} height={h} rx={6} fill="var(--background)" opacity={0.9} />
          <rect x={x0} y={y0} width={w} height={h} rx={6} fill="var(--background)" />
        </>
      )}
    />
  )
}

/** A database: a cylinder. Default 64 × 52; its ports are still at ±w/2, ±h/2. */
export function DatabaseNode({ w = 64, h = 52, ...p }: NodeProps) {
  return (
    <Box
      {...p}
      w={w}
      h={h}
      shape={(x0, y0, ww, hh) => {
        const ry = 6
        return (
          <>
            <path d={`M${x0} ${y0 + ry}V${y0 + hh - ry}A${ww / 2} ${ry} 0 0 0 ${x0 + ww} ${y0 + hh - ry}V${y0 + ry}`} fill="var(--background)" />
            <ellipse cx={x0 + ww / 2} cy={y0 + ry} rx={ww / 2} ry={ry} fill="var(--background)" />
          </>
        )
      }}
    />
  )
}

/**
 * A queue: a row of slots, the oldest request on the right (next to be served). `length` slots are filled;
 * past `slots` the overflow is written as "+N" above the left end (keep the label short so they don't meet). With a `capacity` the row is drawn that long and a full
 * queue is outlined in the error colour.
 */
export function QueueNode({
  x,
  y,
  length,
  slots = 8,
  capacity,
  label,
  sub,
  sub2,
  subSide = "bottom",
  color = trace.request,
  dim,
}: {
  x: number
  y: number
  length: number
  /** Slots drawn (when there is no capacity). */
  slots?: number
  /** Most requests the queue holds; drawn as the number of slots. */
  capacity?: number
  label?: React.ReactNode
  sub?: React.ReactNode
  sub2?: React.ReactNode
  subSide?: "top" | "bottom"
  color?: string
  dim?: boolean
}) {
  const n = Math.max(1, Math.min(12, capacity ?? slots))
  const cell = 10
  const gap = 2
  const w = n * cell + (n - 1) * gap + 8
  const h = 22
  const x0 = x - w / 2
  const full = capacity != null && length >= capacity
  const shown = Math.min(n, Math.max(0, Math.floor(length)))
  const overflow = Math.max(0, Math.floor(length) - n)
  return (
    <g opacity={dim ? 0.4 : undefined}>
      <rect x={x0} y={y - h / 2} width={w} height={h} rx={4} fill="var(--background)" stroke={full ? trace.error : "currentColor"} />
      {Array.from({ length: n }, (_, i) => {
        // the right-most slot holds the oldest request
        const filled = i >= n - shown
        return <rect key={i} x={x0 + 4 + i * (cell + gap)} y={y - 6} width={cell} height={12} rx={2} stroke="none" fill={filled ? color : "var(--muted)"} />
      })}
      {label != null && (
        <text x={x} y={y - h / 2 - 7} textAnchor="middle" fontSize={12} stroke="none" fill="var(--muted-foreground)">
          {label}
        </text>
      )}
      {/* the newest requests are on the left, so the ones that don't fit are counted there */}
      {overflow > 0 && (
        <text x={x0} y={y - h / 2 - 7} textAnchor="start" fontSize={12} fontWeight={600} stroke="none" fill={color} className="tabular">
          +{overflow}
        </text>
      )}
      <Readings x={x} y={y} h={h} sub={sub} sub2={sub2} subSide={subSide} />
    </g>
  )
}

/** Total length of a polyline. */
export function pathLength(points: readonly Pt[]) {
  let len = 0
  for (let i = 1; i < points.length; i++) len += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1])
  return len
}

/** The point a share `p` (0–1) of the way along a polyline. */
export function along(points: readonly Pt[], p: number): [number, number] {
  const total = pathLength(points)
  let left = Math.max(0, Math.min(1, p)) * total
  for (let i = 1; i < points.length; i++) {
    const [ax, ay] = points[i - 1]
    const [bx, by] = points[i]
    const seg = Math.hypot(bx - ax, by - ay)
    if (left <= seg || i === points.length - 1) {
      const f = seg > 0 ? Math.min(1, left / seg) : 0
      return [ax + (bx - ax) * f, ay + (by - ay) * f]
    }
    left -= seg
  }
  return [points[0][0], points[0][1]]
}

/**
 * A connection requests travel along, with an arrowhead at the end. Give it a `rate` (requests per second,
 * any unit as long as `scale` uses the same) and dots stream along it: the busier the pipe, the denser
 * the dots. `scale` is the rate that draws the densest stream; pick the largest rate the widget reaches.
 * For dots that are real simulated requests, draw <Packets> on the same points instead.
 */
export function Pipe({
  points,
  rate,
  scale = 1,
  color,
  dotColor = trace.request,
  dashed,
  arrow = true,
  label,
  labelAt = 0.5,
  labelOffset = -8,
}: {
  points: readonly Pt[]
  rate?: number
  scale?: number
  color?: string
  dotColor?: string
  dashed?: boolean
  arrow?: boolean
  /** A short reading on the pipe ("800 QPS"), at share `labelAt` of its length, `labelOffset` px above. */
  label?: React.ReactNode
  labelAt?: number
  labelOffset?: number
}) {
  const d = points.map(([px, py], i) => `${i ? "L" : "M"}${px} ${py}`).join("")
  const dots = React.useRef<SVGPathElement>(null)
  const phase = React.useRef(0)
  const share = rate == null || !(scale > 0) ? 0 : Math.max(0, Math.min(1.5, rate / scale))
  const flowing = share > 0.004
  // densest stream: a dot every 10 px; a trickle: one every 120 px
  const spacing = flowing ? Math.min(120, 10 / share) : 0
  useFrame((dt) => {
    phase.current = (phase.current + 42 * dt) % spacing
    dots.current?.setAttribute("stroke-dashoffset", (-phase.current).toFixed(2))
  }, flowing)
  const n = points.length
  const head = arrow && n >= 2 ? arrowHead(points[n - 2], points[n - 1]) : null
  const at = label != null ? along(points, labelAt) : null
  return (
    <g style={color ? { color } : undefined}>
      <path d={d} strokeDasharray={dashed ? "5 5" : undefined} />
      {head && <path d={head} />}
      {flowing && <path ref={dots} d={d} stroke={dotColor} strokeWidth={5} strokeDasharray={`0.01 ${spacing.toFixed(2)}`} />}
      {at && (
        <text x={at[0]} y={at[1] + labelOffset} textAnchor="middle" fontSize={12} stroke="none" fill="var(--muted-foreground)" className="tabular">
          {label}
        </text>
      )}
    </g>
  )
}

function arrowHead(from: Pt, to: Pt) {
  const dx = to[0] - from[0]
  const dy = to[1] - from[1]
  const len = Math.hypot(dx, dy) || 1
  const ux = dx / len
  const uy = dy / len
  const hx = to[0] - ux * 6
  const hy = to[1] - uy * 6
  return `M${hx - uy * 3.5} ${hy + ux * 3.5}L${to[0]} ${to[1]}L${hx + uy * 3.5} ${hy - ux * 3.5}`
}

/** Dots at given positions along a path: real requests from a simulation, each at share `at` (0–1). */
export function Packets({ points, dots, r = 3.2 }: { points: readonly Pt[]; dots: { at: number; color?: string; /** Hollow: a request that will fail or was given up on. */ hollow?: boolean }[]; r?: number }) {
  return (
    <g>
      {dots.map((d, i) => {
        if (!(d.at >= 0 && d.at <= 1)) return null
        const [cx, cy] = along(points, d.at)
        const c = d.color ?? trace.request
        return <circle key={i} cx={cx} cy={cy} r={r} fill={d.hollow ? "var(--background)" : c} stroke={d.hollow ? c : "none"} strokeWidth={1.5} />
      })}
    </g>
  )
}

/** An annotation arrow from one point to another. */
export function Arrow({ from, to, label, color = "var(--muted-foreground)", labelSide = 1 }: { from: Pt; to: Pt; label?: React.ReactNode; color?: string; labelSide?: 1 | -1 }) {
  const dx = to[0] - from[0]
  const dy = to[1] - from[1]
  const len = Math.hypot(dx, dy) || 1
  const ux = dx / len
  const uy = dy / len
  const mx = (from[0] + to[0]) / 2 - uy * 12 * labelSide
  const my = (from[1] + to[1]) / 2 + ux * 12 * labelSide
  return (
    <g stroke={color} strokeWidth={1.4}>
      <path d={`M${from[0]} ${from[1]}L${to[0]} ${to[1]}`} />
      <path d={arrowHead(from, to)} />
      {label != null && (
        <text x={mx} y={my + 4.5} textAnchor="middle" fontSize={12} stroke="none" fill={color} className="tabular">
          {label}
        </text>
      )}
    </g>
  )
}
