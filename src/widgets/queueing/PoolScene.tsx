import { ClientNode, FlowMap, Label, Pipe, QueueNode, snapshot, trace, type QueueRun } from "@/lab"

/*
 * A connection pool drawn at one moment: requests → a queue waiting for a connection → the pool, one cell
 * per connection, filled while a query holds it. The line underneath counts what Little's law is about:
 * in flight = waiting + in use. A pure function of `t`, like QueueScene.
 *
 * Layout, 340 × 150, everything centred on y = 68:
 *   client "请求"   x 30, 52 × 36        → ports 4 … 56
 *   queue (6 slots) x 115, 78 × 22       → 76 … 154
 *   pool grid       x 229, up to 10 × 8 cells of 8 px with 2 px gaps, 4 px padding → up to 176 … 282, 25 … 111
 *   out pipe        282 → 334
 *   summary line    y 144
 */

const W = 340
const H = 150
const MID = 68
const CELL = 8
const GAP = 2
const PAD = 4
const COLS = 10

export function PoolScene({ run, t, inRate, outRate, scale }: { run: QueueRun; t: number; /** Arrivals per second, for the incoming pipe's stream. */ inRate: number; /** Completions per second. */ outRate: number; /** The largest rate the widget reaches. */ scale: number }) {
  const c = run.servers
  // a pool that is too small queues thousands: look back far enough to count them all
  const snap = snapshot(run, t, true, Math.min(run.n, 60_000))
  const waiting = snap.waiting[0].length
  const busy = snap.serving.reduce((n, i) => n + (i >= 0 ? 1 : 0), 0)
  const full = busy >= c

  const cols = Math.min(COLS, c)
  const rows = Math.ceil(c / COLS)
  const gridW = cols * CELL + (cols - 1) * GAP + PAD * 2
  const gridH = rows * CELL + (rows - 1) * GAP + PAD * 2
  const gx = 229
  const left = gx - gridW / 2
  const top = MID - gridH / 2

  // which connections are busy: fill them in order, so the picture reads as "how many", not "which one"
  return (
    <FlowMap width={W} height={H} label={`连接池：${c} 个连接，在用 ${busy} 个，排队 ${waiting} 个`}>
      <ClientNode x={30} y={MID} w={52} h={36} label="请求" />
      <Pipe points={[[56, MID], [76, MID]]} rate={inRate} scale={scale} />
      <QueueNode x={115} y={MID} slots={6} length={waiting} sub={`等连接 ${waiting}`} />
      <Pipe points={[[154, MID], [left, MID]]} />
      <rect x={left} y={top} width={gridW} height={gridH} rx={4} fill="var(--background)" stroke={full ? trace.error : "currentColor"} />
      {Array.from({ length: c }, (_, k) => {
        const col = k % COLS
        const row = Math.floor(k / COLS)
        return <rect key={k} x={left + PAD + col * (CELL + GAP)} y={top + PAD + row * (CELL + GAP)} width={CELL} height={CELL} rx={1.5} stroke="none" fill={k < busy ? trace.request : "var(--muted)"} />
      })}
      <Label x={gx} y={top - 7} size={12} muted>
        {`连接池 ${c}`}
      </Label>
      <Label x={gx} y={top + gridH + 16} size={12} muted>
        {full ? `在用 ${busy}（满了）` : `在用 ${busy}`}
      </Label>
      <Pipe points={[[left + gridW, MID], [W - 6, MID]]} rate={outRate} scale={scale} />
      <Label x={W / 2} y={H - 6} size={12}>
        {`在途 ${waiting + busy} = 排队 ${waiting} + 在用 ${busy}`}
      </Label>
    </FlowMap>
  )
}
