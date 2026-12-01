import { FlowMap, Label, linkUp, messagesAt, trace, upAt } from "@/lab"
import { type RaftRun, type timelines } from "./raft"

/*
 * A Raft cluster drawn at one moment: five nodes on a pentagon, the messages on the wire between them, each node's
 * role, term and how much of its log is committed. A pure function of `t`, like QueueScene.
 *
 * Layout, 340 × 250: centre (170, 130), radius 74; nodes are circles of r 21 at −90°, −18°, 54°, 126°, 198°.
 * Two lines of readings sit outside the pentagon (above the top node, under the others; the bottom pair are 87
 * apart, so a line stays under 50 wide). Messages run centre to centre, clipped at the circles.
 */

const C = { x: 170, y: 130 }
const R = 74
const NR = 21
export const SPOTS = Array.from({ length: 5 }, (_, i) => {
  const a = ((-90 + 72 * i) * Math.PI) / 180
  return { x: C.x + R * Math.cos(a), y: C.y + R * Math.sin(a) }
})

type Payload = { t: string }

function edge(a: number, b: number) {
  const p = SPOTS[a]
  const q = SPOTS[b]
  const d = Math.hypot(q.x - p.x, q.y - p.y)
  const ux = (q.x - p.x) / d
  const uy = (q.y - p.y) / d
  return { x0: p.x + ux * NR, y0: p.y + uy * NR, x1: q.x - ux * NR, y1: q.y - uy * NR }
}

export function RaftScene({ run, lines, t }: { run: RaftRun; lines: ReturnType<typeof timelines>; t: number }) {
  const roles = SPOTS.map((_, i) => lines.role(i, t))
  const flying = messagesAt(run, t)
  return (
    <FlowMap width={340} height={250} label={`五个节点：${roles.filter((r) => r.role === "leader").length} 个主`}>
      {/* the links, dashed where the network is cut */}
      {SPOTS.map((_, a) =>
        SPOTS.map((__, b) => {
          if (b <= a) return null
          const e = edge(a, b)
          const up = linkUp(run.faults, a, b, t)
          return <path key={`${a}-${b}`} d={`M${e.x0} ${e.y0}L${e.x1} ${e.y1}`} stroke={up ? "var(--border)" : trace.error} strokeDasharray={up ? undefined : "3 4"} strokeWidth={1} opacity={up ? 1 : 0.6} />
        }),
      )}
      {flying.map(({ m, p }) => {
        const e = edge(m.from, m.to)
        const kind = (m.payload as Payload).t
        const vote = kind === "vote" || kind === "voted"
        const reply = kind === "voted" || kind === "appended"
        if (m.lost && p > 0.5) return null
        const cx = e.x0 + (e.x1 - e.x0) * p
        const cy = e.y0 + (e.y1 - e.y0) * p
        const c = m.lost ? trace.error : vote ? trace.latency : trace.request
        return <circle key={m.id} cx={cx} cy={cy} r={reply ? 2.2 : 3.2} fill={m.lost ? "var(--background)" : c} stroke={m.lost ? c : "none"} strokeWidth={1.2} />
      })}
      {SPOTS.map((s, i) => {
        const r = roles[i]
        const down = !upAt(run.faults, i, t)
        const lead = r.role === "leader" && !down
        const cand = r.role === "candidate" && !down
        const top = i === 0
        return (
          <g key={i} opacity={down ? 0.4 : undefined}>
            <circle cx={s.x} cy={s.y} r={NR} fill={lead ? trace.second : "var(--background)"} fillOpacity={lead ? 0.25 : 1} strokeWidth={lead ? 2.5 : 1.5} strokeDasharray={cand ? "4 3" : undefined} />
            <text x={s.x} y={s.y + 4.5} textAnchor="middle" fontSize={13} fontWeight={lead ? 600 : 500} stroke="none" fill="var(--foreground)">
              {down ? "挂了" : lead ? "主" : cand ? "候选" : "从"}
            </text>
            {down && <path d={`M${s.x - 13} ${s.y - 13}L${s.x + 13} ${s.y + 13}M${s.x + 13} ${s.y - 13}L${s.x - 13} ${s.y + 13}`} stroke={trace.error} />}
            <Label x={s.x} y={top ? s.y - NR - 23 : s.y + NR + 15} size={12} muted>
              {`任期 ${r.term}`}
            </Label>
            <Label x={s.x} y={top ? s.y - NR - 8 : s.y + NR + 30} size={12} muted>
              {`提交 ${lines.commit(i, t)}`}
            </Label>
          </g>
        )
      })}
    </FlowMap>
  )
}
