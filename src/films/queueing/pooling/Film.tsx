import * as React from "react"
import { trace } from "@/lab/colors"
import { mmc, separateQueues } from "@/lab/queueing"
import { dist } from "@/lab/random"
import { simulateQueue, snapshot, type QueueRun } from "@/lab/sim"
import { FilmPlayer } from "../../FilmPlayer"
import { M, Scene, Svg, T, World, camera, easeInOut, enter, lerp, pulse, spring, type FilmDef, type StageProps } from "../../kit"
import timing from "./timing.json"
import audio from "./audio.mp3"

const REQ = trace.request
const LAT = trace.latency
const GOOD = trace.good
const CAP = trace.capacity
const NOISY = trace.third
const MUTED = "var(--muted-foreground)"
const FAINT = "var(--faint-foreground)"

/*
 * 合并队列, 62 s. One world, one camera:
 *   four servers at 80%, each with its own queue, a real simulation → it slows to a stop on a moment where
 *   one server idles while the next queue holds three (a hold) → the four lanes slide together into one, the
 *   idle server takes the head → a real shared-queue run carries on from the same state
 *   → the camera pulls back and down: mean wait 400 ms vs 75 ms → further down: how hot a pool may run for the
 *   same latency target, 1 → 32 servers → whip back up to the queue: one tenant's slow requests take every
 *   server → a concurrency cap gives three back → "try it below".
 *
 * Both runs are the lesson's model (M/M/4 at 80%, mean service 1 unit here, 100 ms in the lesson). The two
 * moments the narration points at are found in the runs, not drawn by hand.
 */

const C = 4
const RHO = 0.8
const SPEED = 1.6 // simulated service times per film second
const TRAVEL = 0.45 // simulated time a dot spends on a pipe

const R1 = simulateQueue({
  lambda: RHO * C,
  service: dist.exponential(1),
  servers: C,
  routing: "random",
  count: 1500,
  seed: 11,
  warmup: 0,
})
const R2 = simulateQueue({
  lambda: RHO * C,
  service: dist.exponential(1),
  servers: C,
  routing: "shared",
  count: 3000,
  seed: 5,
  warmup: 0,
})

const inTransit = (run: QueueRun, t: number) => {
  for (let i = 0; i < run.n; i++) {
    const a = run.arrive[i]
    if (a > t) break
    if (a > t - TRAVEL) return true
    const e = run.end[i]
    if (e <= t && e > t - TRAVEL) return true
  }
  return false
}

/** Separate queues: a moment with exactly one idle server, its queue empty, while another queue holds three. */
const HOLD = (() => {
  for (let t = 16; t < R1.horizon - 20; t += 0.01) {
    const s = snapshot(R1, t)
    const idle = s.serving.map((x, k) => (x < 0 ? k : -1)).filter((k) => k >= 0)
    if (idle.length !== 1 || s.waiting[idle[0]].length) continue
    const three = s.waiting.findIndex((w) => w.length === 3)
    if (three < 0 || Math.abs(three - idle[0]) !== 1) continue
    if (inTransit(R1, t)) continue
    const total = s.waiting.reduce((n, w) => n + w.length, 0)
    if (total > 4) continue
    return { t, idle: idle[0], three, total }
  }
  throw new Error("no hold")
})()

// ── timeline in film seconds, from the beats ──
const ramp = (u: number) => (u <= 0 ? 0 : u < 1 ? (SPEED * u * u) / 2 : SPEED * (u - 0.5))

/** The shared run, from a moment that looks exactly like the merged lanes once the idle server took the head. */
function sharedStart(swToIdle: number) {
  const later = ramp(swToIdle)
  for (let t = 10; t < R2.horizon - 120; t += 0.01) {
    const s = snapshot(R2, t, true)
    if (s.serving.some((x) => x < 0) || s.waiting[0].length !== HOLD.total - 1) continue
    if (inTransit(R2, t)) continue
    const ok = [0, 0.4].every((d) => {
      const z = snapshot(R2, t + later + d, true)
      return z.waiting[0].length === 0 && z.serving.some((x) => x < 0)
    })
    if (ok) return t
  }
  throw new Error("no shared start")
}

/**
 * Where the noisy tenant's stretch starts in the shared run: nobody waiting, and once six slow requests arrive
 * the fourth server is theirs between `lo` and `hi` simulated units later, as the narration says 每一台.
 */
function noisyStart(lo: number, hi: number) {
  for (let t = 200; t < R2.horizon - 100; t += 0.05) {
    const s = snapshot(R2, t, true)
    if (s.waiting[0].length || s.serving.some((x) => x < 0)) continue
    const free = s.serving.map((i) => R2.end[i]).sort((x, y) => x - y)
    // the six arrive together at the head of an empty queue; blue arrivals queue behind them
    const fourth = free[C - 1] - t
    if (fourth >= lo && fourth <= hi && free[0] - t > 0.25) return t
  }
  throw new Error("no noisy start")
}

interface Job {
  arrive: number
  service: number
  kind: "req" | "noisy"
  start: number
  end: number
  server: number
}

/** First come, first served on c servers with the given free times: the classic recursion for one shared queue. */
function fcfs(jobs: Job[], free: number[]) {
  const f = free.slice()
  for (const j of jobs) {
    let k = 0
    for (let i = 1; i < f.length; i++) if (f[i] < f[k]) k = i
    j.start = Math.max(j.arrive, f[k])
    j.end = j.start + j.service
    j.server = k
    f[k] = j.end
  }
  return jobs
}

interface View {
  /** Per lane, head first: the colour of each waiting request. */
  lanes: string[][]
  serving: (string | null)[]
  arrivals: { p: number; lane: number; color: string }[]
  departures: { p: number; server: number; color: string }[]
}

function viewOfRun(run: QueueRun, t: number, shared: boolean): View {
  const s = snapshot(run, t, shared)
  const arrivals: View["arrivals"] = []
  const departures: View["departures"] = []
  for (let i = 0; i < run.n; i++) {
    const a = run.arrive[i]
    if (a > t) break
    if (a > t - TRAVEL)
      arrivals.push({
        p: (t - a) / TRAVEL,
        lane: shared ? 0 : run.server[i],
        color: REQ,
      })
    const e = run.end[i]
    if (e <= t && e > t - TRAVEL)
      departures.push({
        p: (t - e) / TRAVEL,
        server: run.server[i],
        color: REQ,
      })
  }
  return {
    lanes: s.waiting.map((w) => w.map(() => REQ)),
    serving: s.serving.map((x) => (x >= 0 ? REQ : null)),
    arrivals,
    departures,
  }
}

function viewOfJobs(jobs: Job[], t: number, from: number): View {
  const waiting = jobs.filter((j) => j.arrive <= t && j.start > t).sort((a, b) => a.start - b.start)
  const serving: (string | null)[] = new Array(C).fill(null)
  const arrivals: View["arrivals"] = []
  const departures: View["departures"] = []
  for (const j of jobs) {
    const color = j.kind === "noisy" ? NOISY : REQ
    if (j.start <= t && t < j.end) serving[j.server] = color
    if (j.arrive > from - TRAVEL && j.arrive <= t && j.arrive > t - TRAVEL) arrivals.push({ p: (t - j.arrive) / TRAVEL, lane: 0, color })
    if (j.end <= t && j.end > t - TRAVEL && j.end > from - TRAVEL) departures.push({ p: (t - j.end) / TRAVEL, server: j.server, color })
  }
  return {
    lanes: [waiting.map((j) => (j.kind === "noisy" ? NOISY : REQ))],
    serving,
    arrivals,
    departures,
  }
}

// ── geometry ─────────────────────────────────────────────────────────────────
// request node (7, 27.75) 9 × 5 → port 11.5; lanes at y 15 / 23.5 / 32 / 40.5, head at x 55, cells 3 wide,
// 3.8 apart; servers centred at x 66, 11 × 6 (60.5 … 71.5); departures to x 90.
// Below, in the same world: mean waits at y 62 / 71, and the pool-size chart around y 115.

const LANES = [15, 23.5, 32, 40.5]
const MID = 27.75
const HEAD = 55
const CELL = 3
const PITCH = 3.8
const SX = 66
const cellX = (m: number) => HEAD - CELL - m * PITCH
const NODE_R = 11.5

/** Highest utilisation whose M/M/c mean response stays within 2 × S, by bisection. */
function maxUtil(c: number) {
  let lo = 0
  let hi = 0.999
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2
    if (mmc((mid * c) / 0.1, 0.1, c).W <= 0.2) lo = mid
    else hi = mid
  }
  return lo
}
const POOLS = [1, 2, 4, 8, 16, 32].map((c) => ({ c, u: maxUtil(c) }))
const WQ_SEPARATE = separateQueues((RHO * C) / 0.1, 0.1, C).Wq * 1000
const WQ_SHARED = mmc((RHO * C) / 0.1, 0.1, C).Wq * 1000

function Stage({ t, b, still }: StageProps) {
  const stopAt = b.look + 0.4
  const mergeAt = b.change + 0.5
  const mergeDone = b.oneLine + 0.4
  const takeAt = b.free
  const sw = b.free + 0.7
  const T2 = React.useMemo(() => sharedStart(b.stillIdle + 0.3 - sw), [b.stillIdle, sw])

  // ── the clock and the view ──
  const sim1 = HOLD.t - ramp(Math.max(0, stopAt - t))
  const sim2 = T2 + ramp(t - sw)
  const merge = still ? (t >= b.oneLine ? 1 : 0) : easeInOut((t - mergeAt) / (mergeDone - mergeAt))
  const noisyAt = b.tenant + 0.2
  const capAt = b.limit - 0.1

  // the noisy tenant and the cap, as first-come-first-served from the shared run's state. The camera is down on
  // the chart when the clock jumps to this stretch of the run, so the cut is never on screen.
  const tc = React.useMemo(() => noisyStart((b.every - 0.5 - noisyAt) * SPEED, (b.every - 0.1 - noisyAt) * SPEED), [b.every, noisyAt])
  const sim3 = (tt: number) => tc + (tt - noisyAt) * SPEED
  const tcap = sim3(capAt)
  const noisy = React.useMemo(() => {
    const running: Job[] = []
    const free = new Array(C).fill(tc)
    const jobs: Job[] = []
    for (let i = 0; i < R2.n; i++) {
      const a = R2.arrive[i]
      if (a > tc + 80) break
      if (R2.end[i] <= tc) continue
      const job: Job = {
        arrive: a,
        service: R2.end[i] - R2.start[i],
        kind: "req",
        start: R2.start[i],
        end: R2.end[i],
        server: R2.server[i],
      }
      if (R2.start[i] <= tc) {
        running.push(job)
        free[job.server] = job.end
      } else jobs.push(job)
    }
    for (let k = 0; k < 6; k++)
      jobs.push({
        arrive: tc + 0.05 * k,
        service: 1e6,
        kind: "noisy",
        start: 0,
        end: 0,
        server: 0,
      })
    jobs.sort((x, y) => x.arrive - y.arrive)
    fcfs(jobs, free)
    const all = [...running, ...jobs]
    // a cap of one: the first noisy job keeps its server, the others step out; everyone else is re-queued
    const atCap = all.filter((j) => j.start <= tcap && j.end > tcap)
    const kept = atCap.filter((j) => j.kind === "noisy").sort((x, y) => x.start - y.start)[0]
    const free2 = new Array(C).fill(tcap)
    const keep: Job[] = []
    for (const j of atCap) {
      if (j.kind === "req") {
        free2[j.server] = j.end
        keep.push(j)
      } else if (j === kept) {
        free2[j.server] = 1e9
        keep.push(j)
      }
    }
    const capped = jobs.filter((j) => j.kind === "req" && j.start > tcap).map((j) => ({ ...j }))
    fcfs(capped, free2)
    const everyAt = jobs
      .filter((j) => j.kind === "noisy")
      .map((j) => j.start)
      .sort((x, y) => x - y)[C - 1]
    return { all, after: [...keep, ...capped], everyAt }
  }, [tc, tcap])

  let view: View
  let lanesShared = false
  if (t < sw) view = viewOfRun(R1, Math.min(sim1, HOLD.t), false)
  else if (t < b.cost - 0.5) {
    view = viewOfRun(R2, sim2, true)
    lanesShared = true
  } else if (t < noisyAt) {
    view = viewOfRun(R2, sim3(t), true)
    lanesShared = true
  } else if (t < capAt) {
    view = viewOfJobs(noisy.all, sim3(t), tc)
    lanesShared = true
  } else {
    view = viewOfJobs(noisy.after, sim3(t), tcap)
    lanesShared = true
  }

  // ── merging: lanes slide into one; the waiting requests re-line by arrival ──
  const laneY = (k: number) => (t < sw ? lerp(LANES[k], MID, still ? merge : easeInOut((t - mergeAt - k * 0.08) / (mergeDone - mergeAt))) : MID)
  const slots = t < mergeAt ? 6 : 10
  const merged = (() => {
    if (t < mergeAt || t >= sw) return null
    const s = snapshot(R1, HOLD.t)
    const list = s.waiting.flatMap((w, k) => w.map((i, m) => ({ i, k, m }))).sort((x, y) => R1.arrive[x.i] - R1.arrive[y.i])
    return list
  })()
  const take = easeInOut((t - takeAt) / 0.5)

  // ── camera ──
  const cam = camera(
    t,
    [
      { t: 0, x: 50, y: 28.125, zoom: 1 },
      { t: b.numbers - 0.2, x: 50, y: 45, zoom: 0.84, dur: 1.1 },
      { t: b.pool - 0.35, x: 50, y: 114, zoom: 1, dur: 1.1 },
      { t: b.cost - 0.4, x: 50, y: 28.125, zoom: 1, dur: 1.0 },
    ],
    still,
  )
  const outro = enter(t, b.outro - 0.1, 0.6)
  const appear = enter(t, 0.3, 0.6)

  // ── the queue scene ──
  const queue: React.ReactNode[] = []
  const nLanes = t < sw ? C : 1
  for (let k = 0; k < nLanes; k++) {
    const y = laneY(k)
    const left = lerp(cellX(5) - 0.6, cellX(9) - 0.6, t < sw ? merge : 1)
    const hot = k === HOLD.three && t < mergeAt ? enter(t, b.three - 0.1) : 0
    queue.push(
      <rect
        key={`lane${k}`}
        x={left}
        y={y - 2.2}
        width={HEAD + 0.6 - left}
        height={4.4}
        rx={0.8}
        fill="var(--background)"
        stroke={hot > 0.5 ? LAT : "currentColor"}
        strokeWidth={hot > 0.5 ? 0.35 : 0.25}
        opacity={appear}
      />,
    )
    for (let m = 0; m < slots; m++)
      queue.push(
        <rect
          key={`slot${k}-${m}`}
          x={cellX(m)}
          y={y - 1.5}
          width={CELL}
          height={3}
          rx={0.4}
          fill="var(--muted)"
          stroke="none"
          opacity={appear * (t < mergeAt || merge > 0.95 || m < 6 ? 1 : merge)}
        />,
      )
  }
  // waiting requests
  if (merged) {
    merged.forEach(({ k, m }, idx) => {
      // the head walks into the idle server once the lanes are one
      const target = idx === 0 ? lerp(cellX(0), SX - 4, take) : cellX(idx - take)
      const ty = idx === 0 ? lerp(MID, LANES[HOLD.idle], take) : MID
      const x = lerp(cellX(m), target, merge)
      const y = lerp(LANES[k], ty, merge)
      queue.push(<rect key={`w${idx}`} x={x} y={y - 1.5} width={CELL} height={3} rx={0.4} fill={REQ} stroke="none" />)
    })
  } else {
    view.lanes.forEach((lane, k) => {
      const y = lanesShared ? MID : laneY(k)
      lane.slice(0, slots).forEach((color, m) => queue.push(<rect key={`w${k}-${m}`} x={cellX(m)} y={y - 1.5} width={CELL} height={3} rx={0.4} fill={color} stroke="none" />))
    })
  }
  // pipes: request node → lanes, lanes → servers, servers → out
  const pipes: React.ReactNode[] = []
  for (let k = 0; k < C; k++) {
    const ly = t < sw ? laneY(k) : MID
    const laneLeft = lerp(cellX(5) - 0.6, cellX(9) - 0.6, t < sw ? merge : 1)
    if (k === 0 || t < sw) pipes.push(<path key={`in${k}`} d={`M${NODE_R} ${MID} L${laneLeft - 0.4} ${ly}`} stroke={FAINT} strokeWidth={0.22} />)
    pipes.push(<path key={`mid${k}`} d={`M${HEAD + 0.6} ${ly} L${SX - 5.5} ${LANES[k]}`} stroke={FAINT} strokeWidth={0.22} />)
    pipes.push(<path key={`out${k}`} d={`M${SX + 5.5} ${LANES[k]} H90`} stroke={FAINT} strokeWidth={0.22} />)
  }
  // servers
  const servers: React.ReactNode[] = []
  const atHold = t >= stopAt - 0.05 && t < sw
  for (let k = 0; k < C; k++) {
    const y = LANES[k]
    let color = view.serving[k]
    if (merged && k === HOLD.idle) color = take > 0.98 ? REQ : null
    const idleRing = (atHold && k === HOLD.idle && t >= b.idle - 0.1 && take < 0.98) || (t >= b.stillIdle - 0.1 && t < b.numbers - 0.3 && !color)
    servers.push(
      <g key={`s${k}`} opacity={appear}>
        <rect
          x={SX - 5.5}
          y={y - 3}
          width={11}
          height={6}
          rx={1}
          fill="var(--background)"
          stroke={idleRing ? GOOD : color === NOISY ? NOISY : "currentColor"}
          strokeWidth={idleRing || color === NOISY ? 0.4 : 0.28}
        />
        <rect x={SX - 4} y={y - 1.5} width={CELL} height={3} rx={0.4} fill={color ?? "var(--muted)"} stroke="none" />
      </g>,
    )
  }
  // moving dots
  const dots: React.ReactNode[] = []
  if (t < mergeAt || t >= sw) {
    view.arrivals.forEach((a, i) => {
      const y = lanesShared ? MID : LANES[a.lane]
      const x1 = lanesShared ? cellX(9) - 1 : cellX(5) - 1
      const x = lerp(NODE_R, x1, a.p)
      dots.push(<circle key={`a${i}`} cx={x} cy={lerp(MID, y, a.p)} r={0.75} fill={a.color} stroke="none" />)
    })
    view.departures.forEach((d, i) => dots.push(<circle key={`d${i}`} cx={lerp(SX + 5.5, 90, d.p)} cy={LANES[d.server]} r={0.75} fill={d.color} stroke="none" />))
  }
  const waitingNow = merged ? merged.length - (take > 0.98 ? 1 : 0) : view.lanes.reduce((n, l) => n + l.length, 0)
  const pocket = t >= capAt ? enter(t, capAt, 0.6) : 0
  // the queue's labels are hidden while the camera is down on the chart
  const inA = 1 - enter(t, b.pool - 0.3, 0.3) * (1 - enter(t, b.cost + 0.35, 0.3))

  // ── mean waits ──
  const W1 = WQ_SEPARATE
  const W2 = WQ_SHARED
  const PER = 0.12 // stage units per ms
  const g1 = still ? enter(t, b.from) : easeInOut((t - b.from + 0.2) / 0.8)
  const g2 = still ? enter(t, b.to) : easeInOut((t - b.to + 0.2) / 0.6)

  return (
    <>
      <World cam={cam}>
        <Scene o={1 - 0.9 * outro}>
          <Svg>
            <g opacity={appear}>
              <rect x={7 - 4.5} y={MID - 2.5} width={9} height={5} rx={2.5} fill="var(--background)" strokeWidth={0.28} />
            </g>
            <g opacity={appear}>{pipes}</g>
            <g opacity={appear}>
              {queue}
              {servers}
              {dots}
            </g>
            {/* the noisy tenant's pocket, once capped */}
            <g opacity={pocket}>
              {[0, 1, 2, 3, 4].map((m) => (
                <rect key={m} x={22 + m * PITCH} y={17.6} width={CELL} height={3} rx={0.4} fill={NOISY} stroke="none" opacity={m < 5 ? 1 : 0} />
              ))}
            </g>
            {/* mean waits, below the queue */}
            <g stroke="none">
              <rect x={32} y={60} width={W1 * PER * g1} height={4} rx={0.6} fill={LAT} opacity={g1 > 0.01 ? 1 : 0} />
              <rect x={32} y={69} width={W2 * PER * g2} height={4} rx={0.6} fill={LAT} opacity={g2 > 0.01 ? 1 : 0} />
            </g>
            {/* pool size chart */}
            <Pools t={t} b={b} still={still} />
          </Svg>

          <Scene o={inA}>
            <T x={7} y={MID} size={2.3} o={appear}>
              请求
            </T>
            {["A", "B", "C", "D"].map((s, k) => (
              <T key={s} x={SX + 2.3} y={LANES[k]} size={2.4} color={MUTED} o={appear} className="tabular">
                {s}
              </T>
            ))}
            <T x={SX} y={7} size={2.6} color={CAP} weight={600} o={enter(t, b.busy) * (1 - enter(t, b.waste - 0.3, 0.4))} className="tabular">
              每台忙 <M>80%</M>
            </T>
            <T x={SX + 8} y={MID} size={2.6} anchor="start" color={CAP} weight={600} o={enter(t, b.same) * (1 - enter(t, b.pool - 0.6, 0.4))} className="tabular">
              每台还是 <M>80%</M>
            </T>
            <T x={43} y={7} size={2.8} weight={600} o={enter(t, b.own) * (1 - enter(t, mergeAt, 0.4))}>
              各排各的
            </T>
            <T x={36} y={7} size={2.8} weight={600} o={enter(t, b.oneLine) * (1 - enter(t, b.numbers - 0.4, 0.3) * (1 - enter(t, b.cost + 0.35, 0.3))) * (1 - outro)}>
              一条队
            </T>
            {/* the hold */}
            <T x={SX + 7.5} y={LANES[HOLD.idle]} size={2.6} anchor="start" weight={600} color={GOOD} o={atHold && t >= b.idle - 0.1 ? enter(t, b.idle) * (1 - take) : 0}>
              闲着
            </T>
            <T x={cellX(5) - 1.2} y={LANES[HOLD.three] - 3.6} size={2.6} anchor="end" weight={600} color={LAT} o={enter(t, b.three) * (1 - enter(t, mergeAt, 0.3))}>
              排了 3 个
            </T>
            <T x={cellX(0) + CELL / 2} y={MID - 4.2} size={2.4} color={MUTED} o={enter(t, b.head - 0.2) * (1 - enter(t, b.stillIdle - 0.4, 0.4))}>
              队头
            </T>
            <T x={SX + 7.5} y={7} size={2.6} anchor="start" weight={600} color={GOOD} o={enter(t, b.stillIdle) * (1 - enter(t, b.numbers - 0.4, 0.4))}>
              有闲着的
            </T>
            <T x={36} y={MID + 4.8} size={2.6} weight={600} color={waitingNow ? LAT : GOOD} o={enter(t, b.nobody - 0.2) * (1 - enter(t, b.numbers - 0.4, 0.4))} className="tabular">
              排队 {waitingNow}
            </T>
          </Scene>
          {/* mean waits */}
          <T x={32} y={55.5} size={2.8} anchor="start" color={MUTED} o={enter(t, b.from - 0.6) * (1 - enter(t, b.pool - 0.2, 0.3))}>
            平均排队时间
          </T>
          <T x={30} y={62} size={3} anchor="end" color={MUTED} o={enter(t, b.from - 0.3) * (1 - enter(t, b.pool - 0.2, 0.3))}>
            各排各的
          </T>
          <T x={33.5 + W1 * PER} y={62} size={3.2} anchor="start" weight={600} color={LAT} o={enter(t, b.from + 0.5) * (1 - enter(t, b.pool - 0.2, 0.3))} className="tabular">
            <M>{Math.round(W1)} ms</M>
          </T>
          <T x={30} y={71} size={3} anchor="end" color={MUTED} o={enter(t, b.to - 0.3) * (1 - enter(t, b.pool - 0.2, 0.3))}>
            一条队
          </T>
          <T x={33.5 + W2 * PER} y={71} size={3.2} anchor="start" weight={600} color={LAT} o={enter(t, b.to + 0.4) * (1 - enter(t, b.pool - 0.2, 0.3))} className="tabular">
            <M>{Math.round(W2)} ms</M>
          </T>
          <T x={60} y={71} size={3.2} anchor="start" weight={600} o={enter(t, b.five) * (1 - enter(t, b.pool - 0.2, 0.3))} className="tabular">
            <span
              className="inline-block"
              style={{
                transform: `scale(${t >= b.five ? lerp(1.3, 1, spring(t, b.five)) : 1})`,
                transformOrigin: "left center",
              }}
            >
              差 <M>{(W1 / W2).toFixed(1)}</M> 倍
            </span>
          </T>
          <PoolLabels t={t} b={b} />
          {/* the noisy tenant */}
          <T x={7} y={MID - 6.5} size={2.6} weight={600} color={NOISY} o={enter(t, b.tenant) * (1 - enter(t, b.outro - 0.4, 0.4))}>
            租户 X
          </T>
          <T x={SX} y={47.5} size={2.6} weight={600} color={NOISY} o={enter(t, b.every) * (1 - enter(t, capAt, 0.4))}>
            四台都被它占满
          </T>
          <T x={20.5} y={14.3} size={2.4} anchor="start" color={NOISY} o={pocket * (1 - outro)}>
            租户 X 超出上限，在这里等
          </T>
          <T x={SX} y={47.5} size={2.6} weight={600} color={CAP} o={enter(t, b.limit) * (1 - outro)}>
            每个租户最多占 1 台
          </T>
        </Scene>
      </World>

      <Scene o={outro}>
        <T x={50} y={24} size={6} weight={600} dy={still ? 0 : (1 - enter(t, b.outro, 0.5)) * 1.6}>
          动手试试
        </T>
        <T x={50} y={32.5} size={2.8} color={MUTED} o={enter(t, b.switch - 0.4)}>
          把各排各的切到一条队，再加台数
        </T>
        <Svg>
          <g opacity={enter(t, b.switch)} transform={`translate(0 ${still ? 0 : Math.sin(t * 3.2) * 0.6})`} strokeWidth={0.45}>
            <path d="M50 38 V45 M47.6 42.6 L50 45 L52.4 42.6" />
          </g>
        </Svg>
      </Scene>
    </>
  )
}

// ── how hot a pool may run: bars around y 115 ──
const CB = 132 // baseline
const CH = 28 // 100% height
const cx = (i: number) => 25 + i * 11

function Pools({ t, b, still }: Pick<StageProps, "t" | "b" | "still">) {
  return (
    <g stroke="none">
      <path d={`M18 ${CB} H86`} stroke={FAINT} strokeWidth={0.22} />
      <path d={`M18 ${CB - CH} H86`} stroke={FAINT} strokeWidth={0.2} strokeDasharray="0.8 0.8" opacity={enter(t, b.pool)} />
      {POOLS.map(({ c, u }, i) => {
        const g = still ? enter(t, b.pool + 0.2 + i * 0.15) : easeInOut((t - (b.pool + 0.3 + i * 0.18)) / 0.7)
        const hi = (c === 4 && t >= b.c4 - 0.1) || (c === 32 && t >= b.c32 - 0.1)
        return <rect key={c} x={cx(i) - 3.5} y={CB - CH * u * g} width={7} height={CH * u * g} rx={0.6} fill={CAP} opacity={g > 0.01 ? (hi ? 1 : 0.45) : 0} />
      })}
      {/* our four servers */}
      <rect
        x={cx(2) - 4.6}
        y={CB - CH * POOLS[2].u - 1.1}
        width={9.2}
        height={CH * POOLS[2].u + 2.2}
        rx={1}
        fill="none"
        stroke={CAP}
        strokeWidth={0.25}
        strokeDasharray="0.7 0.6"
        opacity={enter(t, b.c4) * (1 - pulse(t, b.c4, 0.01))}
      />
    </g>
  )
}

function PoolLabels({ t, b }: Pick<StageProps, "t" | "b">) {
  const gone = 1 - enter(t, b.cost - 0.5, 0.25)
  return (
    <>
      <T x={50} y={92.5} size={2.8} weight={600} o={enter(t, b.pool - 0.1) * gone}>
        池子越大，能跑得越满
      </T>
      <T x={50} y={97} size={2.4} color={MUTED} o={enter(t, b.target - 0.2) * gone} className="tabular">
        平均响应不超过处理时间的 2 倍时，最多能用到
      </T>
      <T x={88} y={CB - CH} size={2.2} anchor="start" color={MUTED} o={enter(t, b.pool) * gone} className="tabular">
        <M>100%</M>
      </T>
      {POOLS.map(({ c, u }, i) => {
        const hi = (c === 4 && t >= b.c4 - 0.1) || (c === 32 && t >= b.c32 - 0.1)
        const at = c === 32 ? b.p97 - 0.1 : c === 4 ? b.c4 + 0.3 : b.pool + 0.9 + i * 0.18
        return (
          <React.Fragment key={c}>
            <T x={cx(i)} y={CB + 3} size={2.4} color={hi ? "var(--foreground)" : MUTED} weight={hi ? 600 : undefined} o={enter(t, b.pool + 0.2 + i * 0.15) * gone} className="tabular">
              {c} 台
            </T>
            <T x={cx(i)} y={CB - CH * u - 2.6} size={hi ? 2.8 : 2.4} weight={hi ? 600 : undefined} color={hi ? CAP : MUTED} o={enter(t, at) * gone} className="tabular">
              <M>{Math.round(u * 100)}%</M>
            </T>
          </React.Fragment>
        )
      })}
    </>
  )
}

/** For checking the film against its narration in the browser console. */
export const debug = { HOLD, WQ_SEPARATE, WQ_SHARED, POOLS }

export const film: FilmDef = {
  title: "合并队列：一条队胜过各排各的",
  audio,
  timing,
  poster: 12.2,
  Stage,
}

export default function PoolingFilm() {
  return <FilmPlayer film={film} />
}
