import { trace } from "@/lab/colors"
import { dist, rng } from "@/lab/random"
import { meanInSystem, simulateQueue } from "@/lab/sim"
import { FilmPlayer } from "../../FilmPlayer"
import { M, Scene, Svg, T, V, World, camera, clamp01, easeInOut, enter, lerp, pulse, span, spring, type Cam, type FilmDef, type StageProps } from "../../kit"
import timing from "./timing.json"
import audio from "./audio.mp3"

const REQ = trace.request
const LAT = trace.latency
const ERR = trace.error
const CAP = trace.capacity
const GOOD = trace.good
const MUTED = "var(--muted-foreground)"
const FAINT = "var(--faint-foreground)"

/*
 * 利特尔定律, 75 s, 10 lines. One picture all the way through: a box with requests flowing through it, a dot per
 * request, and a counter of how many are inside ("在途"). The box becomes the connection pool; the camera pulls back
 * to the services upstream of it. Nothing fades to an empty stage until the closing card.
 *
 *   2000/s, each 15 ms: the clock slows to a stop on a moment with exactly 30 inside; while it is stopped the
 *   box's width is read as time (0 … 15 ms since arrival) and the 30 are counted, oldest first
 *       burst: 30 rings in 1.7 s; hold: the counter lands on 30 at 15.0 s and nothing new comes until 17.0 s
 *   → the same clock runs again, now with random times: dots crawl or zip, the counter jumps, the mean is 30.1;
 *     L = λ × W assembles in the corner, each symbol as its label in the picture flashes        (labels → formula)
 *   → "three quantities, any two": the symbols pop one by one, the formula flips through its three forms (burst)
 *   → the box turns out to be a pool: its 40 connections are lanes drawn under the same dots, filled from the
 *     bottom, so the fill level is how many are in use; the floor λS = 30 and the 40 are marked   (change of meaning)
 *   → the database slows to 30 ms: new dots crawl, the lanes fill, the box turns red, a queue grows on the pipe in
 *     front of it                                                                                (cause → effect)
 *   → the camera pulls back and the pill the requests came from opens into the upstream service, whose threads the
 *     queue is holding; it fills, then the gateway in front of it, 0.3 s behind each other         (camera, morph)
 *   → the cure on the same picture: a 100 ms timeout purges the old requests (L ≤ 200), a concurrency cap at the
 *     pool's door turns the queue away; the gateway, then the service drain → "try it below" (the only fade).
 *
 * The model is the lab's (src/widgets/queueing/LittleLab.tsx): λ 2000/s, exponential S of mean 15 ms, 40
 * connections, one shared queue. The arrivals and the service draws are one simulateQueue run (seed 3: its
 * meanInSystem, the lab's "数出来的在途请求", is 30.1). The film replays those requests through the same 40
 * connections with a recursion of its own (first come, first served; which free lane a request takes changes no
 * start or end time: any one while all take 15 ms, the lowest once the lanes are drawn), so it can change the rules
 * mid-run: fixed 15 ms until the stop, the run's own draws after it, twice the draws once the database slows, then
 * the timeout, then the cap. The stopping moment is searched for in it: 30 inside, no one ever waiting during the
 * opening, the counter near 30 where the narration says 三十, nobody waiting where it says 几乎没人等, a mean near
 * 30 while the pool is on screen, no real queue before the slowdown and about 30 inside when it comes.
 *
 * Local helpers the kit doesn't have: `toStage` (text is placed on the stage at the camera's image of a world point,
 * so it keeps its size when the camera pulls back) and `ring` (hundreds of dots drawn as one path).
 */

const B = timing.beats as Record<string, number>

// ── the model ────────────────────────────────────────────────────────────────
const LAMBDA = 2000
const S = 0.015
const C = 40
const TIMEOUT = 0.1
const RUN = simulateQueue({ lambda: LAMBDA, service: dist.exponential(S), servers: C, routing: "shared", count: 50_000, seed: 3 })
/** The lab's own count: how many are inside at 400 evenly spaced instants, averaged. */
const COUNTED = meanInSystem(RUN, RUN.arrive[Math.floor(RUN.n * 0.1)], RUN.horizon)
/** Once the database takes 30 ms: the most the pool can finish per second, and what piles up. */
const MAX_OUT = C / (2 * S)
const EXTRA = LAMBDA - MAX_OUT

// ── the clock: simulated seconds per film second; 15 ms takes a second on screen ──
const SPEED = 0.015
const STOP = B.now + 0.5
const RESUME = B.vary + 0.3
const ramp = (u: number) => (u <= 0 ? 0 : u < 1 ? (SPEED * u * u) / 2 : SPEED * (u - 0.5))
const clockAround = (hold: number) => (t: number) => (t < STOP ? hold - ramp(STOP - t) : t < RESUME ? hold : hold + ramp(t - RESUME))
const SLOW_AT = B.to30 - 0.2
const TIMEOUT_AT = B.timeout + 0.1
const CAP_AT = B.limit + 0.2
const TRAVEL = 0.5 * SPEED // on the pipe before arriving
const OUT = 0.4 * SPEED // on the way out
const FLASH = 0.45 * SPEED // a timed-out or turned-away request, in red
const HOP = 0.22 * SPEED // from the head of the queue to its connection
const LOOK = 0.4 // no request stays longer than this, simulated seconds

const SERVED = 0
const TIMED_OUT = 1
const REJECTED = 2

interface Reqs {
  arrive: Float64Array
  /** NaN for a request that never got a connection. */
  start: Float64Array
  /** When it left: done, cut off by the timeout, or turned away. */
  leave: Float64Array
  /** How long its query takes once it has a connection. */
  work: Float64Array
  lane: Int32Array
  fate: Int8Array
}

/**
 * First come, first served on C connections for the run's requests from index `from` (an empty pool) to `to`, the
 * rules changing at the given simulated times. Started a few hundred milliseconds early, an empty pool has long
 * forgotten that it started empty by the time anything is on screen.
 */
function replay(from: number, to: number, fixedUntil: number, slowFrom: number, timeoutFrom: number, capFrom: number): Reqs {
  const N = to - from
  const arrive = RUN.arrive.subarray(from, to)
  const start = new Float64Array(N)
  const leave = new Float64Array(N)
  const work = new Float64Array(N)
  const lane = new Int32Array(N)
  const fate = new Int8Array(N)
  const free = new Float64Array(C)
  const pick = rng(97)
  for (let i = 0; i < N; i++) {
    const a = arrive[i]
    const draw = RUN.end[from + i] - RUN.start[from + i]
    work[i] = a <= fixedUntil ? S : a >= slowFrom ? 2 * draw : draw
    let first = Infinity
    for (let k = 0; k < C; k++) if (free[k] < first) first = free[k]
    const st = Math.max(a, first)
    const giveUp = Math.max(a + TIMEOUT, timeoutFrom)
    // with the cap on, nobody waits: those queued when it comes on and anyone who finds every connection taken
    const turnAway = a < capFrom ? capFrom : a
    if (st > Math.min(giveUp, turnAway)) {
      start[i] = Number.NaN
      lane[i] = -1
      leave[i] = Math.min(giveUp, turnAway)
      fate[i] = giveUp < turnAway ? TIMED_OUT : REJECTED
      continue
    }
    // which free connection: any one while every request takes 15 ms (the box is just a box), then the lowest,
    // so that once the lanes are drawn their fill level is how many are in use
    let k = 0
    if (a <= fixedUntil) {
      let nFree = 0
      for (let j = 0; j < C; j++) if (free[j] <= st) nFree++
      let m = Math.floor(pick() * nFree)
      for (k = 0; k < C; k++) if (free[k] <= st && m-- === 0) break
    } else while (free[k] > st) k++
    const end = Math.min(st + work[i], giveUp)
    fate[i] = st + work[i] > giveUp ? TIMED_OUT : SERVED
    start[i] = st
    leave[i] = end
    lane[i] = k
    free[k] = end
  }
  return { arrive, start, leave, work, lane, fate }
}

function lastAt(r: Reqs, t: number) {
  if (r.arrive[0] > t) return -1
  let lo = 0
  let hi = r.arrive.length - 1
  while (lo < hi) {
    const m = (lo + hi + 1) >> 1
    if (r.arrive[m] <= t) lo = m
    else hi = m - 1
  }
  return lo
}

/** When a request stops waiting: it gets a connection, or gives up. */
const exitQueue = (r: Reqs, i: number) => (r.lane[i] >= 0 ? r.start[i] : r.leave[i])

/** How many are in the pool at t; `look` bounds how long anyone can have been there. */
function count(r: Reqs, t: number, look = LOOK) {
  let busy = 0
  let wait = 0
  for (let i = lastAt(r, t); i >= 0 && r.arrive[i] > t - look; i--) {
    if (r.leave[i] <= t) continue
    if (r.lane[i] >= 0 && r.start[i] <= t) busy++
    else wait++
  }
  return { busy, wait, n: busy + wait }
}

/** Requests ahead of i still waiting at time t (its place in the queue). */
function ahead(r: Reqs, i: number, t: number) {
  let m = 0
  for (let j = i - 1; j >= 0 && r.arrive[j] > t - LOOK; j--) if (exitQueue(r, j) >= t) m++
  return m
}

/**
 * The stopping moment. Candidates come from the fixed-time replay alone (30 inside, nobody waiting, nobody waited
 * since the film began); each is then replayed with the later rules and kept if the counter reads 30 ± 1 at
 * 平均要用三十个, 30 ± 3 just after 平均还是三十个, 30 ± 1.5 on average while the pool is on screen, nobody
 * waiting around 几乎没人等, never more than 41 inside before the database slows and 30 ± 3 when it does.
 */
const { HOLD, R } = (() => {
  const INF = 1e9
  const fixed = replay(0, RUN.n, INF, INF, INF, INF)
  const waited = new Int32Array(RUN.n + 1)
  for (let i = 0; i < RUN.n; i++) waited[i + 1] = waited[i] + (fixed.start[i] > fixed.arrive[i] ? 1 : 0)
  for (let h = 0.5; h < RUN.horizon - 2; h += 0.0005) {
    const c = count(fixed, h, 0.05)
    if (c.n !== 30 || c.wait) continue
    const sim = clockAround(h)
    const i0 = lastAt(fixed, sim(0) - S - 0.005)
    if (waited[lastAt(fixed, h) + 1] - waited[Math.max(0, i0)]) continue
    // judged on the stretch before the database slows; only the winner is replayed to the end
    const from = lastAt(fixed, h - 0.3)
    const r = replay(from, lastAt(fixed, sim(SLOW_AT) + 0.01), h, INF, INF, INF)
    const near = (at: number, d: number) => Math.abs(count(r, sim(at), 0.12).n - 30) <= d
    const at = count(r, h, 0.12)
    let calm = at.n === 30 && !at.wait && near(B.need, 1) && near(B.avg + 0.3, 3)
    // while the pool is on screen, the counter hovers around 30, not above it
    let sum = 0
    let k = 0
    for (let t = B.poolName; t < B.db && calm; t += 0.25, k++) sum += count(r, sim(t), 0.12).n
    if (Math.abs(sum / Math.max(1, k) - 30) > 1.5) calm = false
    for (let t = B.nowait - 1.5; t < B.nowait + 1 && calm; t += 0.05) if (count(r, sim(t), 0.12).wait) calm = false
    // no real queue before the database slows, and the pool near 30 when it does, so it is seen filling up
    for (let t = RESUME; t < SLOW_AT && calm; t += 0.1) if (count(r, sim(t), 0.12).n > 42) calm = false
    if (calm && Math.abs(count(r, sim(SLOW_AT), 0.12).n - 30) > 5) calm = false
    if (calm) return { HOLD: h, R: replay(from, lastAt(fixed, sim(timing.duration + 1) + LOOK), h, sim(SLOW_AT), sim(TIMEOUT_AT), sim(CAP_AT)) }
    h += 0.01
  }
  throw new Error("no moment to stop on")
})()
const sim = clockAround(HOLD)

/** Each request's place in the queue when it arrived, and when it gave up or was turned away while waiting. */
const PLACE = (() => {
  const atArrival = new Int32Array(R.arrive.length).fill(-1)
  const atLeave = new Int32Array(R.arrive.length).fill(-1)
  const i0 = lastAt(R, sim(0) - LOOK)
  const i1 = lastAt(R, sim(timing.duration) + TRAVEL)
  for (let i = Math.max(0, i0); i <= i1; i++) {
    if (exitQueue(R, i) > R.arrive[i]) atArrival[i] = ahead(R, i, R.arrive[i])
    if (R.lane[i] < 0 && R.leave[i] > R.arrive[i]) atLeave[i] = ahead(R, i, R.leave[i])
  }
  return { atArrival, atLeave }
})()

/** The 30 inside at the stop, oldest first: the order they are counted in. */
const COUNTED_ORDER = (() => {
  const inside: number[] = []
  for (let i = lastAt(R, HOLD); i >= 0 && R.arrive[i] > HOLD - LOOK; i--) if (R.leave[i] > HOLD && R.lane[i] >= 0 && R.start[i] <= HOLD) inside.push(i)
  return inside.sort((x, y) => R.start[x] - R.start[y])
})()

// How full the upstream boxes are. The upstream service's threads are held by every request in flight at the
// pool; it fills (in the picture) exactly when the narration says 上游也满了, and the gateway in front of it takes
// what the service can no longer hold, full just before 级联故障. Until the timeout the level only rises.
const STEP = 0.1
const NT: number[] = []
const WT: number[] = []
for (let t = 0; t <= timing.duration + 1; t += STEP) {
  const c = count(R, sim(t))
  NT.push(c.n)
  WT.push(c.wait)
}
const tableAt = (xs: number[], t: number) => xs[Math.max(0, Math.min(xs.length - 1, Math.round(t / STEP)))]
const RISE = (() => {
  const out = NT.slice()
  const a = Math.round(SLOW_AT / STEP)
  const z = Math.round(TIMEOUT_AT / STEP)
  for (let k = a + 1; k < z && k < out.length; k++) out[k] = Math.max(out[k], out[k - 1])
  return out
})()
const inFlight = (t: number) => tableAt(RISE, t)
const LAG_A = 0.3
const LAG_G = 0.6
const CAP_A = inFlight(B.upFull - LAG_A)
const CAP_G = Math.max(8, inFlight(B.cascadeName - 0.3 - LAG_G) - CAP_A)

// ── geometry (world units; the camera starts on the stage) ───────────────────
// source pill (7, 28.5) 9 × 5 → port 11.5; the pool box 33 … 69 × 12 … 45 with 40 lanes, 0.825 apart, lane 0 at the
// bottom; lanes run 33.8 … 68.2; out to x 75. The queue: columns of 20 leftwards from x 31.2, 1.2 apart, centred on
// the pipe. Pulled back: the pill opens into the upstream service (−13 … 9 × 16 … 41), the gateway at −42 … −20.
// Text never lives in the world: it is placed on the stage at the camera's mapping of a world point, so it keeps
// its size when the camera pulls back.

const MID = 28.5
const PILL = { x: 7, y: MID, w: 9, h: 5 }
const BOX = { x0: 33, x1: 69, y0: 12, y1: 45 }
const LX0 = 33.8
const LX1 = 68.2
const PITCH = (BOX.y1 - BOX.y0) / C
const laneY = (k: number) => BOX.y1 - (k + 0.5) * PITCH
const OUT_X = 75
const QX = 31.2
const QP = 1.2
const ROWS = 20
/** Rows fill from the pipe outwards, so a short queue sits on the pipe. */
const ROW_ORDER = Array.from({ length: ROWS }, (_, k) => (k % 2 ? ROWS / 2 + (k - 1) / 2 : ROWS / 2 - 1 - k / 2))
const slot = (m: number) => ({ x: QX - Math.floor(m / ROWS) * QP, y: MID + (ROW_ORDER[m % ROWS] - (ROWS - 1) / 2) * QP })
const WALL = 32.15
const UP = { x0: -13, x1: 9, y0: 16, y1: 41 }
const GW = { x0: -42, x1: -20, y0: 16, y1: 41 }
const UP_LANES = 12
const FLOOR_Y = BOX.y1 - 30 * PITCH
const xAt = (p: number) => LX0 + clamp01(p) * (LX1 - LX0)
const LANE_PATH = Array.from({ length: C }, (_, k) => `M${LX0} ${laneY(k).toFixed(2)}H${LX1}`).join("")
/** A filled circle as a subpath, so a few hundred dots are one element. */
const ring = (d: { x: number; y: number; r: number }) => `M${(d.x - d.r).toFixed(2)} ${d.y.toFixed(2)}a${d.r.toFixed(2)} ${d.r.toFixed(2)} 0 1 0 ${(2 * d.r).toFixed(2)} 0a${d.r.toFixed(2)} ${d.r.toFixed(2)} 0 1 0 ${(-2 * d.r).toFixed(2)} 0`

const toStage = (cam: Cam, x: number, y: number) => ({ x: 50 + (x - cam.x) * cam.zoom, y: 28.125 + (y - cam.y) * cam.zoom })

// the formula in the corner: two rows, each slot of the numbers under its symbol
const HX = { L: 58, eq: 64.3, lam: 71, x: 78, W: 85 }
const HY1 = 4.4
const HY2 = 9.1

interface Dot {
  x: number
  y: number
  r: number
  color: string
  o: number
}

function Stage({ t, b, still }: StageProps) {
  const s = sim(t)
  const pop = (at: number, from = 1.3) => (still || t < at ? 1 : lerp(from, 1, spring(t, at)))
  const appear = enter(t, 0.1, 0.6)
  const outro = enter(t, b.outro - 0.1, 0.6)

  // ── camera: pulled back to the upstream services for the cascade and the cure ──
  const back = still ? (t >= b.hold ? 1 : 0) : easeInOut((t - (b.hold - 0.35)) / 1.1)
  const cam = camera(
    t,
    [
      { t: 0, x: 50, y: 28.125, zoom: 1 },
      { t: b.hold - 0.35, x: 28, y: 28.125, zoom: 0.62, dur: 1.1 },
    ],
    still,
  )
  const P = (x: number, y: number) => toStage(cam, x, y)

  // ── the pool's state at this instant ──
  const lanesIn = enter(t, b.poolName, 0.7)
  const dotR = lerp(0.5, 0.38, lanesIn)
  const srcX = lerp(PILL.x + PILL.w / 2, UP.x1, back)
  const dots: Dot[] = []
  let bars = ""
  const waiting: number[] = []
  let busy = 0
  const hi = lastAt(R, s + TRAVEL)
  for (let i = hi; i >= 0 && R.arrive[i] > s - LOOK; i--) {
    const a = R.arrive[i]
    const lane = R.lane[i]
    const leave = R.leave[i]
    if (a > s) {
      // on the pipe, heading for a connection, the tail of the queue, or the cap
      const p = easeInOut(1 - (a - s) / TRAVEL)
      let to: { x: number; y: number }
      if (R.fate[i] === REJECTED && leave === a) to = { x: WALL - 0.7, y: MID }
      else if (lane >= 0 && R.start[i] === a) to = { x: LX0, y: laneY(lane) }
      else to = slot(Math.max(0, PLACE.atArrival[i]))
      // along the pipe, turning off it for its lane or its place in the queue only at the end
      dots.push({ x: lerp(srcX, to.x, p), y: lerp(MID, to.y, easeInOut((p - 0.55) / 0.45)), r: dotR, color: REQ, o: 1 })
      continue
    }
    if (leave > s) {
      if (lane >= 0 && R.start[i] <= s) {
        busy++
        const y = laneY(lane)
        const x = xAt((s - R.start[i]) / R.work[i])
        const hop = R.start[i] > a ? clamp01((s - R.start[i]) / HOP) : 1
        const from = slot(0)
        const h = easeInOut(hop)
        if (lanesIn > 0.01) bars += `M${LX0} ${y.toFixed(2)}H${(LX0 + Math.max(0.01, x - LX0) * h).toFixed(2)}`
        dots.push({ x: lerp(from.x, x, h), y: lerp(from.y, y, h), r: dotR, color: REQ, o: 1 })
      } else waiting.push(i)
      continue
    }
    // just left
    const u = (s - leave) / (R.fate[i] === SERVED ? OUT : FLASH)
    if (u >= 1) continue
    if (R.fate[i] === SERVED) {
      const y = laneY(lane)
      const p = easeInOut(u)
      dots.push({ x: lerp(LX1, OUT_X, p), y: lerp(y, MID, p), r: dotR, color: REQ, o: 1 - u * u })
    } else {
      let at: { x: number; y: number }
      if (lane >= 0) at = { x: xAt((leave - R.start[i]) / R.work[i]), y: laneY(lane) }
      else if (leave === a) at = { x: WALL - 0.7 - 2.5 * easeInOut(u), y: MID }
      else at = slot(Math.max(0, PLACE.atLeave[i]))
      dots.push({ x: at.x, y: at.y, r: 0.4 + 0.3 * u, color: ERR, o: 1 - u })
    }
  }
  // the queue, oldest at the head
  const nWait = waiting.length
  for (let m = 0; m < nWait; m++) {
    const q = slot(m)
    dots.push({ x: q.x, y: q.y, r: 0.45, color: REQ, o: 1 })
  }
  const nIn = busy + nWait
  const full = busy >= C

  // ── the count at the stop: the 30 inside, oldest first ──
  const c0 = b.recent + 0.15
  const c1 = b.thirty - 0.05
  const countAt = (k: number) => c0 + (k * (c1 - c0)) / (COUNTED_ORDER.length - 1)
  const counted = t < c0 ? 0 : Math.min(COUNTED_ORDER.length, 1 + Math.floor((t - c0) / ((c1 - c0) / (COUNTED_ORDER.length - 1))))
  const ringsO = 1 - enter(t, RESUME - 0.2, 0.5)

  // ── the upstream services ──
  const lvA = clamp01(inFlight(t - LAG_A) / CAP_A)
  const lvG = clamp01((inFlight(t - LAG_G) - CAP_A) / CAP_G)
  const fullA = t >= b.hold && lvA >= 1
  const fullG = t >= b.hold && lvG >= 1
  const upRect = {
    x: lerp(PILL.x - PILL.w / 2, UP.x0, back),
    y: lerp(PILL.y - PILL.h / 2, UP.y0, back),
    w: lerp(PILL.w, UP.x1 - UP.x0, back),
    h: lerp(PILL.h, UP.y1 - UP.y0, back),
    rx: lerp(PILL.h / 2, 1, back),
  }
  /** A thread pool: twelve threads, the first `level` of them held, orange while they wait on a queue. */
  const upLanes = (box: typeof UP, level: number, lag: number, o: number) => {
    const pitch = (box.y1 - box.y0) / UP_LANES
    const row = (k: number) => `M${box.x0 + 1.5} ${(box.y1 - (k + 0.5) * pitch).toFixed(2)}H${box.x1 - 1.5}`
    const on = Math.round(level * UP_LANES)
    return (
      <g opacity={o} strokeWidth={1} strokeLinecap="round">
        <path d={Array.from({ length: UP_LANES }, (_, k) => row(k)).join("")} stroke="var(--muted)" />
        {on > 0 && <path d={Array.from({ length: on }, (_, k) => row(k)).join("")} stroke={tableAt(WT, t - lag) > 0 ? LAT : REQ} />}
      </g>
    )
  }

  // ── the counter and the formula ──
  const live = t >= RESUME
  const counterO = enter(t, b.how - 0.2)
  const counterText = t < c0 ? "?" : !live ? String(counted) : String(nIn)
  const counterColor = live && nWait > 0 ? LAT : REQ
  const counterScale = (t >= b.thirty - 0.05 && t < RESUME ? pop(b.thirty - 0.05, 1.35) : 1) * (1 + 0.15 * pulse(t, b.L - 0.1, 0.6))
  const sym = (at: number) => enter(t, at - 0.05, 0.35)
  const flip = span(t, b.knowTwo - 0.1, b.knowTwo + 1.0, 0.15, 0.25)
  const formulaO = (1 - flip) * (1 - outro)
  const row2O = enter(t, b.W + 0.45) * formulaO
  const lSlot = t < b.sixty ? "30" : t < b.max200 ? "60" : "最多 200"
  const lSlotAt = t < b.sixty ? b.W + 0.45 : t < b.max200 ? b.sixty : b.max200
  const wSlot = t < b.to30 ? "15 ms" : t < b.timeout ? "30 ms" : "100 ms"
  const wSlotAt = t < b.to30 ? b.W + 0.45 : t < b.timeout ? b.to30 : b.timeout + 0.1
  const threePop = (k: number) => pop(b.three + 0.05 + k * 0.28, 1.4)

  // labels anchored to world points
  const rateAt = P(PILL.x, 33.8)
  const boxLabel = P(BOX.x0, 9.4)
  const queueLabel = P(24, lerp(15, 44.6, back))
  const tickY = P(0, 48.7).y
  const phraseAt = P((BOX.x0 + BOX.x1) / 2, 51.6)
  const topRight = P(BOX.x1 + 1, BOX.y0 + 0.4)
  const floorAt = P(BOX.x1 + 1, FLOOR_Y)
  const upLabel = P((UP.x0 + UP.x1) / 2, 12.6)
  const gwLabel = P((GW.x0 + GW.x1) / 2, 12.6)
  const upFullAt = P((UP.x0 + UP.x1) / 2, 44.6)
  const gwFullAt = P((GW.x0 + GW.x1) / 2, 44.6)
  const preBack = 1 - enter(t, b.hold - 0.5, 0.35)

  // the phrase under the box: what its width means, scene by scene
  const phrase = (a: number, z: number) => span(t, a, z, 0.3, 0.25) * preBack
  const msGlide = still ? (t >= b.to30 ? 30 : 15) : lerp(15, 30, easeInOut((t - b.to30) / 0.6))

  return (
    <>
      <World cam={cam}>
        <Scene o={appear * (1 - 0.9 * outro)}>
          <Svg>
            {/* gateway and the pipe to the upstream service */}
            <g opacity={enter(t, b.hold - 0.1, 0.6)}>
              <path d={`M${GW.x1} ${MID} H${UP.x0}`} stroke={FAINT} strokeWidth={0.3} />
              <rect x={GW.x0} y={GW.y0} width={GW.x1 - GW.x0} height={GW.y1 - GW.y0} rx={1} fill="var(--background)" stroke={fullG ? ERR : "currentColor"} strokeWidth={fullG ? 0.5 : 0.3} />
              {upLanes(GW, lvG, LAG_G, 1)}
            </g>
            {/* the source: a pill, then the upstream service it really is */}
            <rect x={upRect.x} y={upRect.y} width={upRect.w} height={upRect.h} rx={upRect.rx} fill="var(--background)" stroke={fullA ? ERR : "currentColor"} strokeWidth={fullA ? 0.5 : 0.28} />
            {back > 0.5 && upLanes(UP, lvA, LAG_A, enter(t, b.hold + 0.4, 0.5))}
            {/* pipes */}
            <path d={`M${srcX} ${MID} H${BOX.x0}`} stroke={FAINT} strokeWidth={0.26} />
            <path d={`M${BOX.x1} ${MID} H${OUT_X}`} stroke={FAINT} strokeWidth={0.26} />
            {/* the box */}
            <rect
              x={BOX.x0}
              y={BOX.y0}
              width={BOX.x1 - BOX.x0}
              height={BOX.y1 - BOX.y0}
              rx={1}
              fill={REQ}
              fillOpacity={0.09 * pulse(t, b.inside - 0.1, 1.4)}
              stroke={full && t >= b.only - 0.1 ? ERR : "currentColor"}
              strokeWidth={full && t >= b.only - 0.1 ? 0.5 : 0.3}
            />
            {/* the connections */}
            <g opacity={lanesIn}>
              <path d={LANE_PATH} stroke="var(--muted)" strokeWidth={0.42} opacity={0.7} />
            </g>
            {bars && <path d={bars} stroke={REQ} strokeWidth={0.42} opacity={0.42 * lanesIn} />}
            {/* 40 at the top, the floor λS = 30 */}
            <path d={`M${BOX.x0 + 0.6} ${BOX.y0} H${BOX.x1 - 0.6}`} stroke={CAP} strokeWidth={0.5} opacity={enter(t, b.forty - 0.1) * (1 - enter(t, b.only - 0.1, 0.3))} />
            <path d={`M${BOX.x0} ${FLOOR_Y} H${BOX.x1}`} stroke={CAP} strokeWidth={0.22} strokeDasharray="0.8 0.6" opacity={enter(t, b.floor - 0.1) * (1 - enter(t, b.db, 0.5))} />
            {/* age axis under the box, while every request takes exactly 15 ms */}
            <g opacity={enter(t, b.ms - 0.1) * preBack}>
              <path d={`M${LX0} 46.6 H${LX1}`} stroke={FAINT} strokeWidth={0.24} />
              <path d={`M${LX0} 46 v1.2 M${LX1} 46 v1.2`} stroke={FAINT} strokeWidth={0.24} />
              {[5, 10].map((ms) => (
                <path key={ms} d={`M${xAt(ms / 15)} 46.6 v0.7`} stroke={FAINT} strokeWidth={0.2} opacity={enter(t, b.exact) * (1 - enter(t, RESUME, 0.4))} />
              ))}
            </g>
            {/* the cap at the pool's door */}
            <rect x={WALL - 0.3} y={BOX.y0 + 1} width={0.6} height={BOX.y1 - BOX.y0 - 2} rx={0.3} fill={CAP} stroke="none" opacity={enter(t, b.limit - 0.1, 0.3)} />
            {/* requests */}
            <g stroke="none">
              {/* the opaque blue ones as one path, the few fading or red ones on their own */}
              <path d={dots.filter((d) => d.o >= 1 && d.color === REQ).map(ring).join("")} fill={REQ} />
              {dots.map((d, k) => (d.o >= 1 && d.color === REQ ? null : <circle key={k} cx={d.x} cy={d.y} r={d.r} fill={d.color} opacity={d.o} />))}
            </g>
            {/* the count */}
            <g opacity={ringsO} fill="none">
              {COUNTED_ORDER.map((i, k) => {
                const at = countAt(k)
                if (t < at) return null
                const x = xAt((HOLD - R.start[i]) / R.work[i])
                return <circle key={i} cx={x} cy={laneY(R.lane[i])} r={0.62 + 0.35 * pulse(t, at, 0.3)} stroke={REQ} strokeWidth={0.16} />
              })}
            </g>
          </Svg>
        </Scene>
      </World>

      {/* ── text on the stage, anchored to the world ── */}
      <Scene o={appear * (1 - outro)}>
        <T x={P(PILL.x, MID).x} y={P(PILL.x, MID).y} size={2.4} o={1 - enter(t, b.hold - 0.5, 0.3)}>
          请求
        </T>
        <T x={rateAt.x} y={rateAt.y} size={2.4} color={REQ} weight={600} o={enter(t, b.rate) * preBack} className="tabular">
          <span className="inline-block" style={{ transform: `scale(${1 + 0.15 * (pulse(t, b.lam - 0.1, 0.6) + pulse(t, b.flow, 0.6))})` }}>
            每秒 <M>2000</M> 个
          </span>
        </T>
        <T x={boxLabel.x} y={boxLabel.y} size={2.6} anchor="start" weight={600} o={1 - enter(t, b.poolName - 0.2, 0.3)}>
          服务
        </T>
        <T x={boxLabel.x} y={boxLabel.y} size={2.6} anchor="start" weight={600} o={enter(t, b.poolName)}>
          连接池
        </T>
        {/* the age axis */}
        {[
          [0, "0"],
          [5, "5"],
          [10, "10"],
          [15, "15 ms"],
        ].map(([ms, label]) => (
          <T key={label} x={xAt(Number(ms) / 15)} y={tickY} size={2.4} color={MUTED} o={(ms === 0 || ms === 15 ? enter(t, b.ms) : enter(t, b.exact)) * (1 - enter(t, RESUME, 0.4))} className="tabular">
            <M>{label}</M>
          </T>
        ))}
        <T x={phraseAt.x} y={phraseAt.y} size={2.6} color={MUTED} o={phrase(b.ms, b.exact - 0.2)} className="tabular">
          每个待 <M c={LAT}>15 ms</M>
        </T>
        <T x={phraseAt.x} y={phraseAt.y} size={2.6} color={MUTED} o={phrase(b.exact - 0.1, b.recent - 0.2)} className="tabular">
          横轴是进来多久：每个都正好 <M c={LAT}>15 ms</M>
        </T>
        <T x={phraseAt.x} y={phraseAt.y} size={2.6} weight={600} o={phrase(b.recent - 0.1, RESUME - 0.1)} className="tabular">
          最近 <M c={LAT}>15 ms</M> 进来的，都还在里面
        </T>
        <T x={phraseAt.x} y={phraseAt.y} size={2.6} color={MUTED} o={phrase(RESUME, b.poolName - 0.2)} className="tabular">
          <span className="inline-block" style={{ transform: `scale(${1 + 0.15 * pulse(t, b.W - 0.1, 0.6)})` }}>
            有长有短，平均待 <M c={LAT}>15 ms</M>
          </span>
        </T>
        <T x={phraseAt.x} y={phraseAt.y} size={2.6} color={MUTED} o={phrase(b.poolName, b.outro)} className="tabular">
          每个查询占着连接{" "}
          <span className="inline-block font-semibold" style={{ color: LAT, transform: `scale(${t >= b.to30 ? pop(b.to30, 1.35) : 1})` }}>
            <M>{Math.round(msGlide)} ms</M>
          </span>
        </T>
        {/* pool marks */}
        <T x={floorAt.x} y={floorAt.y} size={2.4} anchor="start" color={CAP} weight={600} o={enter(t, b.floor) * (1 - enter(t, b.db, 0.5))} className="tabular">
          下限 <M>30</M>
        </T>
        <T x={topRight.x} y={topRight.y} size={2.4} anchor="start" color={CAP} weight={600} o={enter(t, b.forty) * (1 - enter(t, b.only - 0.1, 0.3))} className="tabular">
          <M>40</M> 个连接
        </T>
        {/* the queue */}
        <T x={queueLabel.x} y={queueLabel.y} size={2.6} weight={600} color={nWait ? LAT : GOOD} o={enter(t, b.nowait - 0.1)} className="tabular">
          排队 <M>{nWait}</M>
        </T>
        <T x={P(22.5, 42.6).x} y={P(22.5, 42.6).y} size={2.4} color={LAT} o={enter(t, b.extra) * preBack} className="tabular">
          每秒多出 <M>{Math.round(EXTRA)}</M> 个
        </T>
        {/* upstream */}
        <T x={upLabel.x} y={upLabel.y} size={2.6} weight={600} o={enter(t, b.hold + 0.3)}>
          上游服务
        </T>
        <T x={gwLabel.x} y={gwLabel.y} size={2.6} weight={600} o={enter(t, b.hold + 0.5)}>
          网关
        </T>
        <T x={upFullAt.x} y={upFullAt.y} size={2.4} weight={600} color={ERR} o={fullA ? enter(t, b.upFull - 0.05, 0.3) : 0}>
          线程占满
        </T>
        <T x={gwFullAt.x} y={gwFullAt.y} size={2.4} weight={600} color={ERR} o={fullG ? 1 : 0}>
          线程占满
        </T>
      </Scene>

      {/* ── the counter, the formula and the titles: on the stage itself ── */}
      <Scene o={1 - outro}>
        <T x={87.5} y={16.2} size={2.6} color={MUTED} o={counterO}>
          在途
        </T>
        <T x={87.5} y={21.8} size={5} weight={600} color={counterColor} o={counterO} className="tabular">
          <span className="inline-block" style={{ transform: `scale(${counterScale})` }}>
            <M>{counterText}</M>
          </span>
        </T>
        <T x={87.5} y={27.4} size={2.6} color={MUTED} o={span(t, b.avg - 0.1, b.poolName - 0.3)} className="tabular">
          平均 <M c={REQ}>{COUNTED.toFixed(1)}</M>
        </T>
        <T x={87.5} y={27.4} size={2.6} color={CAP} weight={600} o={span(t, b.util - 0.1, b.db)} className="tabular">
          用到 <M>{Math.round((100 * LAMBDA * S) / C)}%</M>
        </T>
        <T x={87.5} y={27.4} size={2.6} color={ERR} weight={600} o={enter(t, b.only - 0.05) * (1 - enter(t, CAP_AT, 0.3))} className="tabular">
          <span className="inline-block" style={{ transform: `scale(${pop(b.only, 1.3)})` }}>
            <M>40</M> 个连接满了
          </span>
        </T>

        {/* L = λ × W, and the numbers under it */}
        <Scene o={formulaO}>
          <T x={HX.L} y={HY1} size={4.2} o={sym(b.L)}>
            <span className="inline-block" style={{ transform: `scale(${threePop(0)})` }}>
              <V c={REQ}>L</V>
            </span>
          </T>
          <T x={HX.L - 3.2} y={HY1} size={2.6} anchor="end" weight={600} o={enter(t, b.littles - 0.1) * (1 - enter(t, b.hold - 0.5, 0.35))}>
            利特尔定律
          </T>
          <T x={HX.eq} y={HY1} size={4.2} o={sym(b.L)}>
            <M>=</M>
          </T>
          <T x={HX.lam} y={HY1} size={4.2} o={sym(b.lam)}>
            <span className="inline-block" style={{ transform: `scale(${threePop(1)})` }}>
              <V c={REQ}>λ</V>
            </span>
          </T>
          <T x={HX.x} y={HY1} size={4.2} o={sym(b.lam)}>
            <M>×</M>
          </T>
          <T x={HX.W} y={HY1} size={4.2} o={sym(b.W)}>
            <span className="inline-block" style={{ transform: `scale(${threePop(2)})` }}>
              <V c={LAT}>W</V>
            </span>
          </T>
          <T x={HX.L} y={HY2} size={3} weight={600} color={REQ} o={row2O} className="tabular">
            <span className="inline-block" style={{ transform: `scale(${pop(lSlotAt, 1.35)})` }}>
              <M>{lSlot}</M>
            </span>
          </T>
          <T x={HX.lam} y={HY2} size={3} color={REQ} o={row2O} className="tabular">
            <M>2000/秒</M>
          </T>
          <T x={HX.W} y={HY2} size={3} weight={600} color={LAT} o={row2O} className="tabular">
            <span className="inline-block" style={{ transform: `scale(${pop(wSlotAt, 1.35)})` }}>
              <M>{wSlot}</M>
            </span>
          </T>
        </Scene>
        {/* know two, get the third */}
        <T x={HX.lam} y={HY1} size={4.2} o={span(t, b.knowTwo - 0.1, b.knowTwo + 0.45, 0.12, 0.1)}>
          <V c={REQ}>λ</V> <M>=</M> <V c={REQ}>L</V> <M>÷</M> <V c={LAT}>W</V>
        </T>
        <T x={HX.lam} y={HY1} size={4.2} o={span(t, b.knowTwo + 0.45, b.knowTwo + 1.0, 0.1, 0.2)}>
          <V c={LAT}>W</V> <M>=</M> <V c={REQ}>L</V> <M>÷</M> <V c={REQ}>λ</V>
        </T>

        {/* the cascade, and the cure */}
        <T x={30} y={6.4} size={3.6} weight={600} color={ERR} o={span(t, b.cascadeName - 0.1, b.cap - 0.2, 0.3, 0.3)}>
          <span className="inline-block" style={{ transform: `scale(${pop(b.cascadeName - 0.1, 1.3)})` }}>
            级联故障
          </span>
        </T>
        <T x={30} y={6.4} size={3.6} weight={600} color={CAP} o={enter(t, b.cap - 0.1)}>
          给在途封顶
        </T>
        <T x={44} y={46} size={2.6} weight={600} color={LAT} o={enter(t, b.timeout)} className="tabular">
          超时 <M>100 ms</M>
        </T>
        <T x={60} y={46} size={2.6} anchor="start" weight={600} color={CAP} o={enter(t, b.limit)}>
          并发上限<span style={{ color: ERR, opacity: enter(t, b.fail - 0.1) }}>：满了立刻报错</span>
        </T>
      </Scene>

      <Scene o={outro}>
        <T x={50} y={24} size={6} weight={600} dy={still ? 0 : (1 - enter(t, b.outro, 0.5)) * 1.6}>
          动手试试
        </T>
        <T x={50} y={32.5} size={2.8} color={MUTED} o={enter(t, b.drag - 0.3)} className="tabular">
          先把「连接池大小 <V>c</V>」从 <M>40</M> 拖到 <M>32</M>
        </T>
        <Svg>
          <g opacity={enter(t, b.to32)} transform={`translate(0 ${still ? 0 : Math.sin(t * 3.2) * 0.6})`} strokeWidth={0.45}>
            <path d="M50 38 V45 M47.6 42.6 L50 45 L52.4 42.6" />
          </g>
        </Svg>
      </Scene>
    </>
  )
}

/** For checking the film against its narration in the browser console. */
export const debug = { HOLD, COUNTED, CAP_A, CAP_G, MAX_OUT, EXTRA, at: (t: number) => count(R, sim(t)) }

export const film: FilmDef = {
  title: "利特尔定律：在途请求有多少",
  audio,
  timing,
  poster: 15.4,
  Stage,
}

export default function LittlesLawFilm() {
  return <FilmPlayer film={film} />
}
