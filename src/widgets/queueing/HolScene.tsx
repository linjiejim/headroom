import { ClientNode, FlowMap, Label, Packets, Pipe, ServerNode, snapshot, summarize, trace, type Pt, type QueueRun } from "@/lab"

/*
 * Fast and slow requests in one queue, or each kind in a queue and on a server of its own. Like QueueScene,
 * but every request carries its kind: slow ones are pink and drawn larger, and the readings under the
 * queue and the server say how many of each, so colour is never the only signal.
 *
 * One server (height 104, everything on y = 52):
 *   client x 30 (4 … 56) → queue of 8 slots x 147 (96 … 198) → server x 268, 64 × 44 (236 … 300) → 334
 * Split (height 142, rows y = 51 and 101, client on y = 76):
 *   client → (88, 76) → (88, row) → queue of 6 slots x 160 (121 … 199) → server x 262, 60 × 36 (232 … 292) → 334
 */

const W = 340
const CELL = 10
const GAP = 2

/** Same requests, same work, but slow ones go to a server of their own: a replay of `run` in arrival order. */
export function replaySplit(run: QueueRun, slow: Uint8Array): QueueRun {
  const n = run.n
  const start = new Float64Array(n)
  const end = new Float64Array(n)
  const server = new Int32Array(n)
  const free = [0, 0]
  for (let i = 0; i < n; i++) {
    const k = slow[i] ? 1 : 0
    const work = run.end[i] - run.start[i]
    const s0 = Math.max(run.arrive[i], free[k])
    start[i] = s0
    end[i] = s0 + work
    free[k] = s0 + work
    server[i] = k
  }
  const out: QueueRun = { n, arrive: run.arrive, start, end, server, servers: 2, horizon: run.horizon, stats: run.stats }
  out.stats = summarize(out)
  return out
}

/** Indices in [a, b) of a sorted array, by binary search. */
function range(times: Float64Array, n: number, a: number, b: number): [number, number] {
  const first = (x: number) => {
    let lo = 0
    let hi = n
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (times[mid] < x) lo = mid + 1
      else hi = mid
    }
    return lo
  }
  return [first(a), first(b)]
}

/** A queue whose slots are coloured by kind; the oldest request sits on the right. */
function KindQueue({ x, y, slots, kinds, label, sub }: { x: number; y: number; slots: number; /** Oldest first: true for a slow request. */ kinds: boolean[]; label?: string; sub?: string }) {
  const w = slots * CELL + (slots - 1) * GAP + 8
  const h = 22
  const x0 = x - w / 2
  const shown = kinds.slice(0, slots)
  return (
    <g>
      <rect x={x0} y={y - h / 2} width={w} height={h} rx={4} fill="var(--background)" />
      {Array.from({ length: slots }, (_, i) => {
        // slot i from the right holds the i-th oldest
        const j = slots - 1 - i
        const kind = j < shown.length ? shown[j] : null
        return <rect key={i} x={x0 + 4 + i * (CELL + GAP)} y={y - 6} width={CELL} height={12} rx={2} stroke="none" fill={kind == null ? "var(--muted)" : kind ? trace.third : trace.request} />
      })}
      {label && (
        <Label x={x} y={y - h / 2 - 7} size={12} muted>
          {label}
        </Label>
      )}
      {sub && (
        <Label x={x} y={y + h / 2 + 16} size={12} muted>
          {sub}
        </Label>
      )}
    </g>
  )
}

export function holSceneHeight(split: boolean) {
  return split ? 142 : 104
}

export function HolScene({ run, t, slow, split, travel = 0.06 }: { run: QueueRun; t: number; slow: Uint8Array; split: boolean; travel?: number }) {
  const height = holSceneHeight(split)
  const rows = split ? [51, 101] : [52]
  const mid = split ? 76 : 52
  const snap = snapshot(run, t, !split, 4000)
  const qx = split ? 160 : 147
  const slots = split ? 6 : 8
  const qW = slots * CELL + (slots - 1) * GAP + 8
  const server = { x: split ? 262 : 268, w: split ? 60 : 64, h: split ? 36 : 44 }

  const inPath = (k: number): Pt[] => (split ? [[56, mid], [88, mid], [88, rows[k]], [qx - qW / 2, rows[k]]] : [[56, mid], [qx - qW / 2, mid]])
  const outPath = (k: number): Pt[] => [
    [server.x + server.w / 2, rows[k]],
    [W - 6, rows[k]],
  ]

  // on their way in: arriving within the next `travel` seconds; on their way out: finished within the last
  const [a0, a1] = range(run.arrive, run.n, t, t + travel)
  const incoming: { lane: number; at: number; slow: boolean }[] = []
  for (let i = a0; i < a1; i++) incoming.push({ lane: split ? run.server[i] : 0, at: 1 - (run.arrive[i] - t) / travel, slow: slow[i] === 1 })
  const outgoing: { lane: number; at: number; slow: boolean }[] = []
  for (let i = Math.max(0, a0 - 3000); i < a0; i++) {
    const e = run.end[i]
    if (e <= t && t < e + travel) outgoing.push({ lane: run.server[i], at: (t - e) / travel, slow: slow[i] === 1 })
  }
  const dots = (list: typeof incoming, lane: number, isSlow: boolean) => list.filter((d) => d.lane === lane && d.slow === isSlow).map((d) => ({ at: d.at, color: isSlow ? trace.third : trace.request }))

  const kindsOf = (k: number) => snap.waiting[k].map((i) => slow[i] === 1)
  const serving = (k: number) => snap.serving[k]
  const doing = (k: number) => (serving(k) < 0 ? "空闲" : slow[serving(k)] ? "在处理慢请求" : "在处理快请求")

  return (
    <FlowMap width={W} height={height} label={split ? "快请求和慢请求各排一条队、各用一台服务器" : "快请求和慢请求排在同一条队里"}>
      <ClientNode x={30} y={mid} w={52} h={36} label="用户" />
      {rows.map((_, k) => (
        <g key={`in${k}`}>
          {(split || k === 0) && <Pipe points={inPath(k)} />}
          <Packets points={inPath(k)} dots={dots(incoming, k, false)} />
          <Packets points={inPath(k)} dots={dots(incoming, k, true)} r={4.5} />
        </g>
      ))}
      {split ? (
        rows.map((y, k) => {
          const n = snap.waiting[k].length
          return <KindQueue key={k} x={qx} y={y} slots={slots} kinds={kindsOf(k)} label={`${k === 0 ? "快请求" : "慢请求"} 排队 ${n}`} />
        })
      ) : (
        <KindQueue
          x={qx}
          y={mid}
          slots={slots}
          kinds={kindsOf(0)}
          label="队列"
          sub={(() => {
            const kinds = kindsOf(0)
            const s = kinds.filter(Boolean).length
            return s > 0 ? `排队 ${kinds.length}（慢 ${s}）` : `排队 ${kinds.length}`
          })()}
        />
      )}
      {rows.map((y, k) => (
        <Pipe key={`f${k}`} points={[[qx + qW / 2, y], [server.x - server.w / 2, y]]} />
      ))}
      {rows.map((y, k) => (
        <g key={`s${k}`}>
          <ServerNode x={server.x} y={y} w={server.w} h={server.h} label={split ? (k === 0 ? "A" : "B") : "服务器"} busy={serving(k) >= 0} sub={split ? undefined : doing(0)} />
          {/* the busy cell in the kind's colour: ServerNode only knows busy or not */}
          {serving(k) >= 0 && slow[serving(k)] === 1 && <rect x={server.x - server.w / 2 + 7} y={y - 6} width={10} height={12} rx={2} stroke="none" fill={trace.third} />}
          <Pipe points={outPath(k)} />
          <Packets points={outPath(k)} dots={dots(outgoing, k, false)} />
          <Packets points={outPath(k)} dots={dots(outgoing, k, true)} r={4.5} />
        </g>
      ))}
    </FlowMap>
  )
}
