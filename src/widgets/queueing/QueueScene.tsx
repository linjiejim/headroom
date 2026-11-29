import { ClientNode, FlowMap, Label, Packets, Pipe, QueueNode, ServerNode, snapshot, trace, type Pt, type QueueRun } from "@/lab"

/*
 * A simulated queue drawn at one moment: users → queue(s) → server(s) → done. Every dot is a request from
 * the run: it travels the incoming pipe for `travel` simulated seconds before it joins its queue, sits in a
 * slot while it waits, fills the server's cell while served, and leaves along the outgoing pipe.
 * A pure function of `t`, so the lab's clock (useTime) drives it and pausing shows a true frame.
 *
 * Layout, 340 wide: one server is a single row (height 104). With c servers each gets a row 50 apart,
 * fed either from one shared queue or from a queue of its own.
 */

const W = 340
const ROW = 50

/** Indices of runs whose `times` fall in [a, b), by binary search over a sorted array. */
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

export function queueSceneHeight(servers: number) {
  return servers === 1 ? 104 : 26 + servers * ROW + 16
}

export function QueueScene({
  run,
  t,
  shared = true,
  travel = 0.12,
  slots,
  label = "请求排队等待服务器处理",
  queueLabel = "队列",
  // with several servers the box is narrow and holds a busy cell too: a letter is all that fits
  serverLabel = (k: number, c: number) => (c === 1 ? "服务器" : String.fromCharCode(65 + k)),
  serverSub,
}: {
  run: QueueRun
  /** Simulated time to draw. */
  t: number
  /** One queue for all servers (true), or a queue per server. */
  shared?: boolean
  /** Simulated seconds a request takes along a pipe. */
  travel?: number
  slots?: number
  label?: string
  queueLabel?: string
  serverLabel?: (k: number, c: number) => string
  /** A reading under each server ("ρ 80%"). */
  serverSub?: (k: number) => string | undefined
}) {
  const c = run.servers
  const one = c === 1
  const height = queueSceneHeight(c)
  const snap = snapshot(run, t, shared || one, 1500)
  const rows = Array.from({ length: c }, (_, k) => (one ? 52 : 26 + ROW / 2 + k * ROW))
  const mid = one ? 52 : (rows[0] + rows[c - 1]) / 2

  // geometry
  const client = { x: 30, y: mid, w: 52, h: 36 }
  const clientOut: Pt = [client.x + client.w / 2, mid]
  const qSlots = slots ?? (one ? 8 : 6)
  const qW = qSlots * 10 + (qSlots - 1) * 2 + 8
  const sharedQ = { x: one ? 147 : 122, y: mid }
  const ownQx = 160
  const server = { x: one ? 268 : 262, w: one ? 64 : 60 }

  const inPath = (k: number): Pt[] => {
    if (one) return [clientOut, [sharedQ.x - qW / 2, mid]]
    if (shared) return [clientOut, [sharedQ.x - qW / 2, mid]]
    return [clientOut, [88, mid], [88, rows[k]], [ownQx - qW / 2, rows[k]]]
  }
  const outPath = (k: number): Pt[] => [
    [server.x + server.w / 2, rows[k]],
    [W - 6, rows[k]],
  ]
  const feed = (k: number): Pt[] => [
    [sharedQ.x + qW / 2, mid],
    [196, mid],
    [196, rows[k]],
    [server.x - server.w / 2, rows[k]],
  ]

  // requests on their way in: arriving within the next `travel` seconds
  const [a0, a1] = range(run.arrive, run.n, t, t + travel)
  const incoming: Record<number, { at: number; color?: string; hollow?: boolean }[]> = {}
  for (let i = a0; i < a1; i++) {
    const k = run.server[i]
    const lane = shared || one || k < 0 ? 0 : k
    ;(incoming[lane] ??= []).push({ at: 1 - (run.arrive[i] - t) / travel, color: k < 0 ? trace.error : undefined, hollow: k < 0 })
  }
  // requests on their way out: finished within the last `travel` seconds (look back over recent arrivals)
  const outgoing: Record<number, { at: number }[]> = {}
  const [b0] = range(run.arrive, run.n, t - 600, t)
  for (let i = Math.max(b0, a0 - 2000); i < a0; i++) {
    const k = run.server[i]
    if (k < 0) continue
    const e = run.end[i]
    if (e <= t && t < e + travel) (outgoing[k] ??= []).push({ at: (t - e) / travel })
  }

  return (
    <FlowMap width={W} height={height} label={label}>
      <ClientNode x={client.x} y={mid} w={client.w} h={client.h} label="用户" />
      {/* incoming pipes */}
      {shared || one ? (
        <Pipe points={inPath(0)} />
      ) : (
        Array.from({ length: c }, (_, k) => <Pipe key={k} points={inPath(k)} />)
      )}
      {Object.entries(incoming).map(([lane, dots]) => (
        <Packets key={`in${lane}`} points={inPath(Number(lane))} dots={dots} />
      ))}
      {/* queues */}
      {shared || one ? (
        <QueueNode x={sharedQ.x} y={mid} slots={qSlots} length={snap.waiting[0].length} label={queueLabel} sub={`排队 ${snap.waiting[0].length}`} />
      ) : (
        rows.map((y, k) => <QueueNode key={k} x={ownQx} y={y} slots={qSlots} length={snap.waiting[k].length} />)
      )}
      {!one && shared && rows.map((_, k) => <Pipe key={`f${k}`} points={feed(k)} />)}
      {!one && !shared && rows.map((y, k) => <Pipe key={`f${k}`} points={[[ownQx + qW / 2, y], [server.x - server.w / 2, y]]} />)}
      {/* servers */}
      {rows.map((y, k) => (
        <ServerNode key={k} x={server.x} y={y} w={server.w} h={one ? 44 : 36} label={serverLabel(k, c)} busy={snap.serving[k] >= 0} sub={one ? serverSub?.(k) : undefined} />
      ))}
      {rows.map((_, k) => (
        <g key={`o${k}`}>
          <Pipe points={outPath(k)} />
          {outgoing[k] && <Packets points={outPath(k)} dots={outgoing[k]} />}
        </g>
      ))}
      {!one && !shared && (
        <Label x={ownQx} y={14} size={12} muted>
          各排各的队
        </Label>
      )}
    </FlowMap>
  )
}
