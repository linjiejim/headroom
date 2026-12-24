import * as React from "react"
import { Bar, Box, INK, STROKE, Word, range } from "jim-learn/kit/art"
import { trace } from "@/lab/colors"

/*
 * What this course's drawings are made of, beside the kit's parts (jim-learn/kit/art): the machines, queues, databases
 * and caches of lab/flow.tsx, in the drawings' greys. As there, things are centred on (x, y), so a line between two
 * of them starts from half a width away. A user is a pill: the kit's <Box> with r = h / 2. What only one chapter draws
 * stays in that chapter's file.
 */

/** A server, a service, a worker. `load` (0–1) is the bar along its foot, red once it is full; `down` puts a cross where its name was. */
export function Server({ x, y, w = 60, h = 36, load, down, color, children }: { x: number; y: number; w?: number; h?: number; load?: number; down?: boolean; color?: string; children?: React.ReactNode }) {
  const [x0, y0] = [x - w / 2, y - h / 2]
  return (
    <>
      <Box x={x0} y={y0} w={w} h={h} color={color} />
      {down && <path d={`M${x - 7} ${y - 7}l14 14m0 -14l-14 14`} fill="none" stroke={trace.error} strokeWidth={STROKE.subject} strokeLinecap="round" />}
      {children && !down && (
        <Word x={x} y={load == null ? y : y - 4} middle color={color}>
          {children}
        </Word>
      )}
      {load != null && (
        <>
          <Bar x={x0 + 6} y={y0 + h - 9} w={w - 12} h={4} tone="faint" />
          <Bar x={x0 + 6} y={y0 + h - 9} w={(w - 12) * Math.min(1, load)} h={4} color={load >= 1 ? trace.error : trace.capacity} tone="ink" />
        </>
      )}
    </>
  )
}

/** A queue of `slots`, `n` of them taken: the next to be served is on the right, new requests join on the left. */
export function Queue({ x, y, n, slots, cell = 12, h = 26, color = trace.request }: { x: number; y: number; n: number; slots: number; cell?: number; h?: number; color?: string }) {
  const w = slots * (cell + 2) + 8
  return (
    <>
      <Box x={x - w / 2} y={y - h / 2} w={w} h={h} />
      {range(slots).map((i) => (
        <Bar key={i} x={x - w / 2 + 5 + i * (cell + 2)} y={y - h / 2 + 5} w={cell} h={h - 10} r={2} {...(i >= slots - n ? { color, tone: "ink" } : { tone: "faint" })} />
      ))}
    </>
  )
}

/** A database: a cylinder. */
export function Database({ x, y, w = 56, h = 48, color, children }: { x: number; y: number; w?: number; h?: number; color?: string; children?: React.ReactNode }) {
  const [l, r, top, foot] = [x - w / 2, x + w / 2, y - h / 2 + 6, y + h / 2 - 6]
  const body = `M${l} ${top}A${w / 2} 6 0 0 1 ${r} ${top}V${foot}A${w / 2} 6 0 0 1 ${l} ${foot}Z`
  return (
    <>
      <path d={body} className="fill-popover" />
      {color && <path d={body} fill={color} fillOpacity={0.14} />}
      <path d={`${body}M${l} ${top}A${w / 2} 6 0 0 0 ${r} ${top}`} fill="none" stroke={color ?? INK} strokeOpacity={color ? 0.5 : 0.24} strokeWidth={STROKE.thin} />
      {children && (
        <Word x={x} y={y + 5} middle color={color}>
          {children}
        </Word>
      )}
    </>
  )
}

/** A cache: two sheets, one behind the other. */
export function Cache({ x, y, w = 60, h = 36, size, color, children }: { x: number; y: number; w?: number; h?: number; size?: number; color?: string; children?: React.ReactNode }) {
  return (
    <>
      <Box x={x - w / 2 + 4} y={y - h / 2 - 4} w={w} h={h} color={color} />
      <Box x={x - w / 2} y={y - h / 2} w={w} h={h} size={size} color={color}>
        {children}
      </Box>
    </>
  )
}
