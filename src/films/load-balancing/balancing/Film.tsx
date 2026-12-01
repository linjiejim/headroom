import * as React from "react"
import { trace } from "@/lab/colors"
import { rng } from "@/lab/random"
import { balance } from "@/widgets/load-balancing/balancing"
import { FilmPlayer } from "../../FilmPlayer"
import { M, Scene, Svg, T, World, camera, easeInOut, enter, lerp, pulse, spring, type FilmDef, type StageProps } from "../../kit"
import timing from "./timing.json"
import audio from "./audio.mp3"

const REQ = trace.request
const LAT = trace.latency
const ERR = trace.error
const GOOD = trace.good
const CAP = trace.capacity
const MUTED = "var(--muted-foreground)"
const FAINT = "var(--faint-foreground)"

/*
 * 均衡策略, 62 s. One world, one run, one camera:
 *   ten servers pop in one after another, the bottom two turn「慢」→ requests start in slow motion and visibly
 *   take turns (round-robin) → the clock speeds up; the two slow queues climb past their ten slots, the rate
 *   label says why (12.6 in, 10 out) → p99 ∞ lands and holds → a hypothetical eleventh machine only moves the
 *   label to 11.5 → the rule label flips to「随机挑两台」, the camera pushes in and the clock slows right down:
 *   each new request lights its two candidates and goes to the shorter → the clock speeds up again and the
 *   slow queues drain (same run, same arrivals, only the rule changed) → p99 morphs ∞ → 0.5 s and holds →
 *   how many servers queue three or more, before and after → 「动手试试」.
 *
 * The run is the lesson's model (10 servers, 50 ms mean service, two at half speed, 126 requests a second =
 * 70% of the cluster), simulated here rather than by simulateQueue so the rule can change mid-run with every
 * queue as it is. Its two numbers are found in the run, not drawn: the share of servers with three or more
 * waiting under each rule. p99 under two choices is the lab's own simulation.
 */

const N = 10
const S = 0.05
const SLOW = 2
const LAMBDA = 126
const speedOf = (k: number) => (k >= N - SLOW ? 0.5 : 1)
const HORIZON = 70 // simulated seconds drawn up front

// arrivals, work and the two random picks, drawn once: the rule change re-routes the same requests
const ARR = (() => {
  const r = rng(17)
  const out: { t: number; work: number; a: number; b: number }[] = []
  for (let t = 0; ; ) {
    t += -Math.log(1 - r()) / LAMBDA
    if (t > HORIZON) break
    const a = Math.floor(r() * N)
    const b = (a + 1 + Math.floor(r() * (N - 1))) % N
    out.push({ t, work: -S * Math.log(1 - r()), a, b })
  }
  return out
})()

interface Run {
  server: Int32Array
  /** Per server, in order: arrival, start and end times of its requests. */
  arr: Float64Array[]
  start: Float64Array[]
  end: Float64Array[]
}

/** Per-server FIFO: round-robin until `sw`, then the less busy of two random servers. */
function dispatch(sw: number): Run {
  const free = new Float64Array(N)
  const ends: number[][] = Array.from({ length: N }, () => [])
  const head = new Int32Array(N)
  const inSystem = (k: number, t: number) => {
    while (head[k] < ends[k].length && ends[k][head[k]] <= t) head[k]++
    return ends[k].length - head[k]
  }
  const server = new Int32Array(ARR.length)
  const arr: number[][] = Array.from({ length: N }, () => [])
  const start: number[][] = Array.from({ length: N }, () => [])
  ARR.forEach((q, i) => {
    let k = i % N
    if (q.t >= sw) k = inSystem(q.b, q.t) < inSystem(q.a, q.t) ? q.b : q.a
    const s0 = Math.max(q.t, free[k])
    const e0 = s0 + q.work / speedOf(k)
    free[k] = e0
    ends[k].push(e0)
    arr[k].push(q.t)
    start[k].push(s0)
    server[i] = k
  })
  return { server, arr: arr.map((a) => Float64Array.from(a)), start: start.map((a) => Float64Array.from(a)), end: ends.map((a) => Float64Array.from(a)) }
}

/** How many values of a sorted array are ≤ x. */
function upTo(a: Float64Array, x: number) {
  let lo = 0
  let hi = a.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (a[mid] <= x) lo = mid + 1
    else hi = mid
  }
  return lo
}
const waitingAt = (run: Run, k: number, t: number) => upTo(run.arr[k], t) - upTo(run.start[k], t)
const busyAt = (run: Run, k: number, t: number) => upTo(run.start[k], t) - upTo(run.end[k], t) > 0

/** Share of servers with three or more waiting, averaged over [a, b]. */
function longQueues(run: Run, a: number, b: number) {
  let hits = 0
  let total = 0
  for (let t = a; t < b; t += 0.05) for (let k = 0; k < N; k++) {
    total++
    if (waitingAt(run, k, t) >= 3) hits++
  }
  return total ? hits / total : 0
}

// p99 under two choices at these settings, from the lab's own simulation
const P99_TWO = balance("two-choices", SLOW, 0.7, 100_000).stats.p99

// ── the clock: simulated seconds as a function of film seconds, from speed keys ──
function clockOf(keys: [number, number][], end: number) {
  const dt = 0.01
  const n = Math.ceil(end / dt) + 2
  const sim = new Float64Array(n)
  const speed = (t: number) => {
    if (t <= keys[0][0]) return keys[0][1]
    for (let i = 1; i < keys.length; i++) if (t <= keys[i][0]) return lerp(keys[i - 1][1], keys[i][1], easeInOut((t - keys[i - 1][0]) / (keys[i][0] - keys[i - 1][0])))
    return keys[keys.length - 1][1]
  }
  for (let i = 1; i < n; i++) sim[i] = sim[i - 1] + speed((i - 0.5) * dt) * dt
  const at = (t: number) => {
    const x = Math.max(0, Math.min(n - 1.001, t / dt))
    const i = Math.floor(x)
    return lerp(sim[i], sim[i + 1], x - i)
  }
  /** The film time at which the clock reaches simulated time s (the first, while it is frozen). */
  const filmOf = (s: number) => {
    let lo = 0
    let hi = n - 1
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (sim[mid] < s) lo = mid + 1
      else hi = mid
    }
    return lo * dt
  }
  return { at, filmOf }
}

// ── geometry ─────────────────────────────────────────────────────────────────
// LB hexagon (11, 29) 10 × 6 → right tip 16 → bus x 20 (rows 9 … 49.5) → row pipe to 24.5.
// Rows at y 9 + 4.5k. Overflow "+N" ends at x 33.4; ten cells 2.2 wide, pitch 2.8, from 34.6 to 62.
// Server boxes 64 … 72 (centre 68), 3.6 high. Right of them, centred on x 87: the machines and then the
// cluster's load (y 8, 13), p99 (y 15 – 22), the long-queue shares (y 28 – 39); left-aligned at x 76, the
// slow servers' rates on rows 7 – 9 (gone before the shares come).

const ROW0 = 9
const PITCHY = 4.5
const rowY = (k: number) => ROW0 + k * PITCHY
const MIDY = (rowY(0) + rowY(N - 1)) / 2
const SLOTS = 10
const CELL = 2.2
const PITCH = 2.8
const HEAD = 62
const cellX = (m: number) => HEAD - CELL - m * PITCH
const SX = 68
const TRAVEL = 0.45 // film seconds a dot spends on its way to the queue
const path = (k: number): [number, number][] => [
  [16, MIDY],
  [20, MIDY],
  [20, rowY(k)],
  [24.5, rowY(k)],
]
function along(pts: [number, number][], p: number): [number, number] {
  const seg = pts.slice(1).map((q, i) => Math.hypot(q[0] - pts[i][0], q[1] - pts[i][1]))
  let left = Math.max(0, Math.min(1, p)) * seg.reduce((a, b) => a + b, 0)
  for (let i = 0; i < seg.length; i++) {
    if (left <= seg[i] || i === seg.length - 1) {
      const f = seg[i] ? Math.min(1, left / seg[i]) : 0
      return [lerp(pts[i][0], pts[i + 1][0], f), lerp(pts[i][1], pts[i + 1][1], f)]
    }
    left -= seg[i]
  }
  return pts[0]
}

function Stage({ t, b, still }: StageProps) {
  const clock = React.useMemo(
    () =>
      clockOf(
        [
          [0, 0],
          [b.cluster, 0],
          [b.cluster + 0.6, 0.12],
          [b.slowTwo - 0.3, 0.12],
          [b.slowTwo + 1.2, 1],
          [b.other - 0.2, 1],
          [b.other + 0.8, 0.03],
          [b.idle + 0.6, 0.03],
          [b.queue + 0.4, 1.2],
          [b.result, 1],
        ],
        timing.duration + 1,
      ),
    [b.cluster, b.slowTwo, b.other, b.idle, b.queue, b.result],
  )
  const sw = clock.at(b.other + 0.5)
  const run = React.useMemo(() => dispatch(sw), [sw])
  const shares = React.useMemo(() => ({ rr: longQueues(run, 4, sw), two: longQueues(run, sw + 8, clock.at(timing.duration)) }), [run, sw, clock])
  const now = clock.at(t)
  const two = now >= sw

  // ── camera: push in on the queues while the two-choice picks are shown one by one ──
  const cam = camera(
    t,
    [
      { t: 0, x: 50, y: 28.125, zoom: 1 },
      { t: b.pick - 0.5, x: 46, y: 29.25, zoom: 1.2, dur: 1 },
      { t: b.queue + 0.2, x: 50, y: 28.125, zoom: 1, dur: 1 },
    ],
    still,
  )
  const zoomed = enter(t, b.pick - 0.7, 0.4) * (1 - enter(t, b.queue + 0.3, 0.4))
  const outro = enter(t, b.outro - 0.1, 0.6)

  // rows pop in one after another (a burst), the bottom two turn slow
  const rowIn = (k: number) => (still ? enter(t, b.ten) : Math.min(1, spring(t, b.ten + 0.08 * k)))
  const slowIn = enter(t, b.two + 0.2, 0.4)

  // requests in flight: arrived within the last TRAVEL film seconds
  const dots: React.ReactNode[] = []
  let newest = -1
  if (now > 0) {
    const tooOld = clock.at(Math.max(0, t - TRAVEL))
    for (let i = upToArr(tooOld); i < ARR.length && ARR[i].t <= now; i++) {
      const p = (t - clock.filmOf(ARR[i].t)) / TRAVEL
      if (p < 0 || p > 1) continue
      const k = run.server[i]
      const [x, y] = along(path(k), easeInOut(p))
      dots.push(<circle key={i} cx={x} cy={y} r={0.65} fill={REQ} stroke="none" />)
    }
    newest = upToArr(now) - 1
  }
  // the two candidates of the newest request, while the picks are shown in slow motion
  const picking = two && t > b.other + 0.6 && t < b.queue + 0.2 && newest >= 0 && ARR[newest].t >= sw
  const pair = picking ? [ARR[newest].a, ARR[newest].b] : []
  const chosen = picking ? run.server[newest] : -1

  const rows: React.ReactNode[] = []
  for (let k = 0; k < N; k++) {
    const y = rowY(k)
    const o = rowIn(k)
    if (o <= 0.01) continue
    const w = waitingAt(run, k, now)
    const shown = Math.min(SLOTS, w)
    const slow = speedOf(k) < 1
    const busy = busyAt(run, k, now)
    const lit = pair.includes(k)
    rows.push(
      <g key={k} opacity={Math.min(1, o)} transform={still ? undefined : `translate(0 ${(1 - Math.min(1, o)) * 1.2})`}>
        <path d={`M20 ${y} H24.5`} stroke={FAINT} strokeWidth={0.22} />
        <rect x={cellX(SLOTS - 1) - 0.6} y={y - 1.9} width={HEAD + 0.6 - cellX(SLOTS - 1) + 0.6} height={3.8} rx={0.7} fill="var(--background)" strokeWidth={0.22} stroke={w > SLOTS ? LAT : "currentColor"} />
        {Array.from({ length: SLOTS }, (_, m) => (
          <rect key={m} x={cellX(m)} y={y - 1.3} width={CELL} height={2.6} rx={0.35} fill={m < shown ? REQ : "var(--muted)"} stroke="none" />
        ))}
        <rect x={SX - 4} y={y - 1.8} width={8} height={3.6} rx={0.7} fill={busy ? REQ : "var(--background)"} fillOpacity={busy ? 0.3 : 1} stroke={slow && slowIn > 0.5 ? LAT : "currentColor"} strokeWidth={slow && slowIn > 0.5 ? 0.35 : 0.25} />
        {lit && <rect x={cellX(SLOTS - 1) - 1.4} y={y - 2.5} width={SX + 5.2 - cellX(SLOTS - 1) + 1.4} height={5} rx={1} fill="none" stroke={k === chosen ? GOOD : MUTED} strokeWidth={k === chosen ? 0.45 : 0.3} strokeDasharray={k === chosen ? undefined : "0.8 0.6"} />}
      </g>,
    )
  }

  // labels that live in the world
  const labels: React.ReactNode[] = []
  for (let k = 0; k < N; k++) {
    const o = rowIn(k)
    if (o <= 0.01) continue
    const y = rowY(k)
    const w = waitingAt(run, k, now)
    const slow = speedOf(k) < 1
    labels.push(
      <React.Fragment key={k}>
        <T x={SX} y={y} size={2.4} color={slow && slowIn > 0.5 ? LAT : MUTED} weight={slow && slowIn > 0.5 ? 600 : undefined} o={Math.min(1, o)}>
          {slow && slowIn > 0.5 ? "慢" : String.fromCharCode(65 + k)}
        </T>
        <T x={33.4} y={y} size={2.4} anchor="end" weight={600} color={LAT} o={w > SLOTS ? 1 : 0} className="tabular">
          {`+${w - SLOTS}`}
        </T>
      </React.Fragment>,
    )
  }

  // the rule
  const ruleOut = enter(t, b.other - 0.1, 0.3)
  const ruleSwap = enter(t, b.other + 0.25, 0.5)
  const ruleIn = enter(t, b.rr - 0.1)
  // rates beside the slow pair: 12.6 in, 10 out; a hypothetical eleventh machine moves it to 11.5
  const add = still ? enter(t, b.eleven) : spring(t, b.eleven - 0.1)
  const rateIn = (lerp(126 / N, 126 / (N + 1), Math.min(1, Math.max(0, add))) * 10) / 10
  const rateO = enter(t, b.come - 0.1) * (1 - enter(t, b.other + 0.1, 0.4))
  const p99O = enter(t, b.inf - 0.1) * (1 - zoomed)
  const p99Two = t >= b.halfSec - 0.05
  const land = (at: number) => (still ? 1 : lerp(1.35, 1, Math.min(1, Math.max(0, spring(t, at)))))
  const lookO = enter(t, b.one - 0.2) * (1 - outro)

  return (
    <>
      <World cam={cam}>
        <Scene o={1 - 0.9 * outro}>
          <Svg>
            {/* the balancer and its fan */}
            <g opacity={enter(t, b.intro - 0.6, 0.6)}>
              <path d={`M6 ${MIDY} L8 ${MIDY - 3} H14 L16 ${MIDY} L14 ${MIDY + 3} H8 Z`} fill="var(--background)" strokeWidth={0.28} />
              <path d={`M16 ${MIDY} H20 M20 ${rowY(0)} V${rowY(N - 1)}`} stroke={FAINT} strokeWidth={0.22} />
            </g>
            {rows}
            <g>{dots}</g>
          </Svg>
          <T x={11} y={MIDY} size={2.4} weight={600} o={enter(t, b.intro - 0.6, 0.6)}>
            LB
          </T>
          {labels}
          <T x={87} y={8} size={3} weight={600} o={enter(t, b.ten + 0.2) * (1 - enter(t, b.cluster, 0.4))} className="tabular">
            <M>10</M> 台机器
          </T>
          <T x={87} y={13} size={2.6} weight={600} color={LAT} o={enter(t, b.two + 0.3) * (1 - enter(t, b.cluster, 0.4))} className="tabular">
            <M>2</M> 台慢一倍
          </T>
          <T x={87} y={8} size={2.6} color={CAP} weight={600} o={enter(t, b.seventy - 0.1) * (1 - zoomed) * (1 - outro)} className="tabular">
            集群用了 <M>70%</M>
          </T>
          {/* the rule, as a header over the column */}
          <T x={48} y={4.2} size={2.8} weight={600} o={ruleIn * (1 - ruleOut)} dy={still ? 0 : -ruleOut * 1.2}>
            轮询：挨个轮
          </T>
          <T x={48} y={4.2} size={2.8} weight={600} color={GOOD} o={ruleSwap * (1 - zoomed)} dy={still ? 0 : (1 - ruleSwap) * 1.2}>
            随机挑两台，发给闲的
          </T>
          {/* the slow pair's rates */}
          <T x={76} y={rowY(N - 2)} size={2.4} anchor="start" color={LAT} weight={600} o={rateO} className="tabular">
            来 <M>{rateIn.toFixed(1)}</M> 个/秒
          </T>
          <T x={76} y={rowY(N - 1)} size={2.4} anchor="start" color={ERR} weight={600} o={enter(t, b.done - 0.1) * (1 - enter(t, b.other + 0.1, 0.4))} className="tabular">
            只做完 <M>10</M> 个/秒
          </T>
          <T x={76} y={rowY(N - 3)} size={2.4} anchor="start" color={MUTED} o={enter(t, b.add) * (1 - enter(t, b.other + 0.1, 0.4))}>
            再加 1 台快的
          </T>
          {/* p99 */}
          <T x={87} y={15} size={2.4} color={MUTED} o={p99O * (1 - outro)}>
            p99
          </T>
          <T x={87} y={20.5} size={4.2} weight={600} color={p99Two ? GOOD : ERR} o={p99O * (1 - outro)} className="tabular" scale={land(p99Two ? b.halfSec : b.inf)}>
            {p99Two ? (
              <>
                <M>{P99_TWO.toFixed(1)}</M> s
              </>
            ) : (
              <M>∞</M>
            )}
          </T>
          {/* how many servers queue three or more, before and after */}
          <T x={87} y={28} size={2.4} color={MUTED} o={lookO}>
            排队 ≥ 3 的机器
          </T>
          <T x={87} y={33} size={2.6} color={LAT} weight={600} o={lookO} className="tabular">
            轮询 <M>{Math.round(shares.rr * 100)}%</M>
          </T>
          <T x={87} y={38.5} size={3.2} color={GOOD} weight={600} o={enter(t, b.fewer - 0.2) * (1 - outro)} className="tabular" scale={land(b.fewer)}>
            挑两台 <M>{Math.round(shares.two * 100)}%</M>
          </T>
          {/* a flash on the slow rows when they are named */}
          <Svg>
            <rect x={cellX(SLOTS - 1) - 1.4} y={rowY(N - 2) - 2.5} width={SX + 5.2 - cellX(SLOTS - 1) + 1.4} height={PITCHY + 5} rx={1} fill={LAT} fillOpacity={0.12 * pulse(t, b.slowTwo - 0.1, 1.2)} stroke="none" />
          </Svg>
        </Scene>
      </World>

      <Scene o={outro}>
        <T x={50} y={24} size={6} weight={600} dy={still ? 0 : (1 - enter(t, b.outro, 0.5)) * 1.6}>
          动手试试
        </T>
        <T x={50} y={32.5} size={2.8} color={MUTED} o={enter(t, b.drag - 0.4)}>
          拖慢机器的台数，再换几种分法
        </T>
        <Svg>
          <g opacity={enter(t, b.drag)} transform={`translate(0 ${still ? 0 : Math.sin(t * 3.2) * 0.6})`} strokeWidth={0.45}>
            <path d="M50 38 V45 M47.6 42.6 L50 45 L52.4 42.6" />
          </g>
        </Svg>
      </Scene>
    </>
  )
}

/** Index of the first arrival after simulated time s. */
function upToArr(s: number) {
  let lo = 0
  let hi = ARR.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (ARR[mid].t <= s) lo = mid + 1
    else hi = mid
  }
  return lo
}

/** For checking the film against its narration in the browser console. */
export const debug = { P99_TWO, ARR }

export const film: FilmDef = {
  title: "均衡策略",
  audio,
  timing,
  poster: 25.9,
  Stage,
}

export default function BalancingFilm() {
  return <FilmPlayer film={film} />
}
