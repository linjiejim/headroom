import * as React from "react"
import { trace } from "@/lab/colors"
import { mg1 } from "@/lab/queueing"
import { dist } from "@/lab/random"
import { simulateQueue } from "@/lab/sim"
import { replaySplit } from "@/widgets/queueing/HolScene"
import { COUNT, SEED, S } from "@/widgets/queueing/VariabilityLab"
import { FilmPlayer } from "../../FilmPlayer"
import { Frac, M, Scene, Svg, T, V, World, camera, clamp01, easeInOut, easeOut, enter, lerp, pulse, spring, type FilmDef, type StageProps } from "../../kit"
import timing from "./timing.json"
import audio from "./audio.mp3"

const REQ = trace.request
const LAT = trace.latency
const ERR = trace.error
const BAR = trace.second
const CAP = trace.capacity
const MUTED = "var(--muted-foreground)"
const FAINT = "var(--faint-foreground)"

/*
 * 服务时间的方差, 71 s. The subject is two queues side by side, fed the very same arrivals, and the strip of
 * bars each server leaves behind: one bar per request, as tall as its processing time. Nothing fades to an
 * empty stage before the last card.
 *
 *   two servers, mean 100 ms, 80% busy, a real run; their mean waits land: 200 ms and 1 s
 *   → A's bars are all one height, B's mostly short; then one of B's starts and keeps growing, and B's queue
 *     piles up behind it while A's doesn't. The run slows to a stop on that moment (a hold)
 *   → the queues slide out to the left and the two strips unroll across the stage (挪位 + 拆开): the history
 *     of each server; a third strip, C = 1, grows in between; C = 0 / 1 / 2 land as the narration names them
 *   → the strips shrink into the left column and become the rows of the lesson's table (挪位); the formula
 *     assembles over the columns; factors and waits drop row by row (a burst: six landings in 1.3 s), then
 *     ×5 lands on the two queues' numbers from the opening (a hold of 1.6 s)
 *   → the camera pushes in on B (镜头): its queue slides back and the strip returns to the server, rescaled
 *     so the slow bar shows its real height; head-of-line blocking, fast and slow wait the same (from the run)
 *   → a 400 ms limit comes down over the strip and bites the slow bar (因 → 果: the queue drains)
 *   → the clock rewinds to just before the slow request and replays with slow work on a second server: the
 *     slow one goes down, the fast ones flow; the extra server idles → "try it below" (the only fade).
 *
 * The model is the lab's (src/widgets/queueing/VariabilityLab.tsx): mean service S = 100 ms at 80%, the
 * service times dist.withCv(S, C), the lab's seed and count, so all three runs share one string of arrivals
 * and differ only in C. The split is HolScene's replaySplit of the same run. Requests over 400 ms are the
 * "slow" ones, as in the lab's strip of service times. The moment the narration points at (a slow request
 * starting as it says 特别慢的, B's queue piling to seven–ten behind it while A's stays short, the replay
 * finishing it on the spare server before 闲着) is searched for in the run, not drawn by hand. The mean waits
 * and the factor table are the lesson's P-K numbers; fast vs slow waits and the spare's 26% come from the runs.
 *
 * Holds: ×5 (43.3 s → 44.9 s, nothing new). Burst: the table's six landings, 40.0 → 41.3 s. The kit had what
 * it needed; the queue drawing (stateAt / lastStarted / along) is local because the lane carries a strip.
 */

const B = timing.beats as Record<string, number>
const RHO = 0.8
const LAMBDA = RHO / S
/** Processing times over this are "slow": orange, like the lab's strip. Also the limit that cuts the tail. */
const SLOW = 0.4

const runOf = (cv: number) => simulateQueue({ lambda: LAMBDA, service: dist.withCv(S, cv), count: COUNT, seed: SEED })
const RA = runOf(0)
const RM = runOf(1)
const RB = runOf(2)
const work = (r: Tl, i: number) => r.end[i] - r.start[i]
const SLOW_MASK = (() => {
  const m = new Uint8Array(RB.n)
  for (let i = 0; i < RB.n; i++) m[i] = work(RB, i) > SLOW ? 1 : 0
  return m
})()
/** The same requests with the slow ones on a server of their own, as the HOL lab replays them. */
const RS = replaySplit(RB, SLOW_MASK)

// the lesson's numbers (Pollaczek–Khinchine at 80%, 100 ms)
const WQ = (cv: number) => mg1(LAMBDA, S, cv).Wq
const BASE = WQ(1) // ρS / (1 − ρ) = 400 ms

/** B's mean wait in the queue by kind: fast and slow wait the same (after the warm-up, like the lab). */
const BY_KIND = (() => {
  let fq = 0
  let fn = 0
  let sq = 0
  let sn = 0
  for (let i = Math.floor(RB.n * 0.1); i < RB.n; i++) {
    const q = RB.start[i] - RB.arrive[i]
    if (SLOW_MASK[i]) {
      sq += q
      sn++
    } else {
      fq += q
      fn++
    }
  }
  return { fast: fq / fn, slow: sq / sn }
})()
const SPARE_BUSY = RS.stats.utilization[1]

// ── timelines ────────────────────────────────────────────────────────────────

interface Tl {
  n: number
  arrive: Float64Array
  start: Float64Array
  end: Float64Array
  server: Int32Array
}

/** Request indices per server in the order they start, and each request's place in its server's list. */
function listsOf(tl: Tl, servers: number) {
  const lists: number[][] = Array.from({ length: servers }, () => [])
  const pos = new Int32Array(tl.n)
  for (let i = 0; i < tl.n; i++) {
    const k = tl.server[i]
    pos[i] = lists[k].length
    lists[k].push(i)
  }
  return { lists: lists.map((l) => Int32Array.from(l)), pos }
}

function lastArrival(tl: Tl, c: number) {
  let lo = 0
  let hi = tl.n - 1
  if (tl.arrive[0] > c) return -1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (tl.arrive[mid] <= c) lo = mid
    else hi = mid - 1
  }
  return lo
}

/** Who waits for which server and who is being served at clock c. */
function stateAt(tl: Tl, c: number, servers: number) {
  const waiting: number[][] = Array.from({ length: servers }, () => [])
  const serving = new Array<number>(servers).fill(-1)
  const hi = lastArrival(tl, c)
  for (let i = Math.max(0, hi - 400); i <= hi; i++) {
    if (tl.end[i] <= c) continue
    const k = tl.server[i]
    if (tl.start[i] <= c) serving[k] = i
    else waiting[k].push(i)
  }
  return { waiting, serving }
}

/** Last place in a server's list whose request has started by c, or −1. */
function lastStarted(tl: Tl, list: Int32Array, c: number) {
  if (!list.length || tl.start[list[0]] > c) return -1
  let lo = 0
  let hi = list.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (tl.start[list[mid]] <= c) lo = mid
    else hi = mid - 1
  }
  return lo
}

const LA = listsOf(RA, 1)
const LM = listsOf(RM, 1)
const LB = listsOf(RB, 1)
const LS = listsOf(RS, 2)

// ── the film's clock on the run ──────────────────────────────────────────────

/** Simulated seconds per film second while the two queues run, and during the split replay. */
const SPEED = 0.2
const REPLAY_SPEED = 0.5
/** The run slows to a stop over this many film seconds. */
const DECEL = 0.8
const ramp = (u: number) => (u <= 0 ? 0 : u < DECEL ? (SPEED * u * u) / (2 * DECEL) : SPEED * (u - DECEL / 2))
const START = 0.3
/** Bars in each strip when it is unrolled across the stage. */
const SLOTS_WIDE = 70
const STOP = B.long + 0.6
const SLOW_AT = B.slowOne + 0.05

// film times of the second half
const CUT_DOWN = B.tail + 0.2
const BITE = B.timeout
const RESUME = B.timeout + 0.35
const REWIND = B.split + 0.05
const REPLAY = B.split + 0.85

/**
 * The moment the first half is built around, searched in B's run: a request of 1–1.65 s starts as the
 * narration says 特别慢的; before it B looks fast (nothing over 400 ms, never more than three waiting) and
 * when the run stops it is still being served with seven to ten fast requests behind it, while A (the same
 * arrivals, fixed 100 ms) has at most two waiting. The split replay starts just before it arrives, where
 * the split run is in exactly the same state, and it must finish on the spare server before 闲着.
 */
const HOLD = (() => {
  const qB = (c: number) => stateAt(RB, c, 1).waiting[0]
  const qA = (c: number) => stateAt(RA, c, 1).waiting[0].length
  for (let j = Math.floor(RB.n * 0.02); j < RB.n - 400; j++) {
    const wj = work(RB, j)
    if (wj < 1 || wj > 1.65) continue
    const sj = RB.start[j]
    const tf = sj + ramp(STOP - SLOW_AT)
    const t0 = tf - ramp(STOP - START)
    if (wj < tf - sj + 0.3) continue
    // nothing slow in B's strip from the first frame until this one, a few slow ones further back
    const first = lastStarted(RB, LB.lists[0], t0)
    let ok = first - 24 > 70
    for (let i = first - 24; i < j && ok; i++) if (SLOW_MASK[i]) ok = false
    let older = 0
    for (let i = j - SLOTS_WIDE + 1; i < first - 24; i++) older += SLOW_MASK[i]
    if (!ok || older < 1 || qB(t0).length > 1) continue
    for (let c = t0; c < sj && ok; c += 0.01) if (qB(c).length > 3) ok = false
    const behind = qB(tf)
    if (!ok || behind.length < 7 || behind.length > 10 || behind.some((i) => SLOW_MASK[i])) continue
    for (let c = t0; c < tf && ok; c += 0.01) if (qA(c) > 5) ok = false
    if (!ok || qA(tf) > 2) continue
    const tr = RB.arrive[j] - 0.35
    const a = stateAt(RB, tr, 1)
    const s = stateAt(RS, tr, 2)
    if (a.serving[0] !== s.serving[0] || a.waiting[0].join() !== s.waiting[0].join() || s.serving[1] >= 0 || s.waiting[1].length) continue
    // in the replay it is done on the spare server before 闲着, and no other slow one comes before the end
    const at = (ft: number) => tr + (ft - REPLAY) * REPLAY_SPEED
    if (RB.arrive[j] + wj > at(B.idle - 0.3)) continue
    let next = j + 1
    while (next < RB.n && !SLOW_MASK[next]) next++
    if (RB.arrive[next] < at(B.outro + 0.3)) continue
    return { j, tf, t0, tr, behind: behind.length }
  }
  throw new Error("no hold")
})()
const J = HOLD.j
const TF = HOLD.tf

/** B with a 400 ms limit switched on at the hold: the slow one is cut there, and nothing after it runs longer. */
const TO: Tl = (() => {
  const start = Float64Array.from(RB.start)
  const end = Float64Array.from(RB.end)
  end[J] = TF + 0.004
  for (let i = J + 1; i < RB.n; i++) {
    start[i] = Math.max(RB.arrive[i], end[i - 1])
    end[i] = start[i] + Math.min(work(RB, i), SLOW)
  }
  return { n: RB.n, arrive: RB.arrive, start, end, server: RB.server }
})()
const LT = listsOf(TO, 1)


interface Clock {
  tl: Tl
  ls: { lists: Int32Array[]; pos: Int32Array }
  servers: number
  c: number
}

/** Which version of B is on screen at film time t, and where its clock is. */
function clockB(t: number): Clock {
  if (t < STOP) return { tl: RB, ls: LB, servers: 1, c: TF - ramp(STOP - t) }
  if (t < RESUME) return { tl: RB, ls: LB, servers: 1, c: TF }
  const cOut = TF + (REWIND - RESUME) * SPEED
  if (t < REWIND) return { tl: TO, ls: LT, servers: 1, c: TF + (t - RESUME) * SPEED }
  if (t < REPLAY) {
    const c = lerp(cOut, HOLD.tr, easeInOut((t - REWIND) / (REPLAY - REWIND)))
    return c > TF ? { tl: TO, ls: LT, servers: 1, c } : { tl: RB, ls: LB, servers: 1, c }
  }
  return { tl: RS, ls: LS, servers: 2, c: HOLD.tr + (t - REPLAY) * REPLAY_SPEED }
}
const clockA = (t: number) => (t < STOP ? TF - ramp(STOP - t) : TF)

// ── geometry ─────────────────────────────────────────────────────────────────
// The source of requests at (7, 27.5) feeds both lanes: A on y 15, B on y 40. A queue of 12 slots, head at
// x 51 (cells 2.4 wide, 2.9 apart, box 16 … 51.6); the server 54 … 64; the strip of processing times from
// x 67.5 rightwards, its baseline 5 below the lane. B's spare server, in the split replay, sits on y 49.

const SRC = { x: 7, y: 27.5 }
const PORT: [number, number] = [11.5, 27.5]
const LANE_A = 15
const LANE_B = 40
const LANE_S = 49
const HEAD = 51
const CELL = 2.4
const PITCH = 2.9
const SLOTS = 12
const SV = { x0: 54, x1: 64, h: 6.4 }
const SV_CELL = 57.8
const slotX = (m: number) => HEAD - CELL - m * PITCH
/** Simulated seconds over which a request travels in from the source. */
const TRAVEL = 0.08
/** Simulated seconds a step forward in the queue takes. */
const STEP = 0.035

interface StripLayout {
  x0: number
  pitch: number
  base: number
  /** Stage units per second of processing. */
  unit: number
  /** Bars stop at this many seconds, with a chevron. */
  cap: number
  barW: number
}
const lerpLayout = (a: StripLayout, z: StripLayout, p: number): StripLayout => ({
  x0: lerp(a.x0, z.x0, p),
  pitch: lerp(a.pitch, z.pitch, p),
  base: lerp(a.base, z.base, p),
  unit: lerp(a.unit, z.unit, p),
  cap: lerp(a.cap, z.cap, p),
  barW: lerp(a.barW, z.barW, p),
})
const ROWS = { A: 25, M: 38, B: 51 }
const L1 = (base: number): StripLayout => ({ x0: 67.5, pitch: 1.2, base, unit: 35, cap: SLOW, barW: 0.85 })
const L2 = (base: number): StripLayout => ({ x0: 25, pitch: 1.03, base, unit: 22.5, cap: SLOW, barW: 0.72 })
const L3 = (base: number): StripLayout => ({ x0: 16, pitch: 0.37, base, unit: 22.5, cap: SLOW, barW: 0.27 })
const L4: StripLayout = { x0: 67.5, pitch: 1.2, base: LANE_B + 5, unit: 15, cap: 1.5, barW: 0.85 }
// the table's columns, under the formula's pieces
const COL = [50, 66, 82]

/** Along a polyline, 0 → 1. */
function along(pts: [number, number][], p: number): [number, number] {
  let total = 0
  const seg: number[] = []
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])
    seg.push(d)
    total += d
  }
  let left = clamp01(p) * total
  for (let i = 0; i < seg.length; i++) {
    if (left <= seg[i] || i === seg.length - 1) {
      const q = seg[i] ? Math.min(1, left / seg[i]) : 1
      return [lerp(pts[i][0], pts[i + 1][0], q), lerp(pts[i][1], pts[i + 1][1], q)]
    }
    left -= seg[i]
  }
  return pts[pts.length - 1]
}

// ── one lane: pipe, queue, server(s), requests ──────────────────────────────

function Lane({ ck, y, o, dx = 0, spare = 0, cutAt = Infinity, travel = TRAVEL, t }: { ck: Clock; y: number; o: number; dx?: number; spare?: number; cutAt?: number; travel?: number; t: number }) {
  if (o <= 0.001) return null
  const { tl, ls, servers, c } = ck
  const st = stateAt(tl, c, servers)
  const rows = [y, LANE_S]
  const entry: [number, number] = [15.4, y]
  const spareEntry: [number, number] = [14.2, LANE_S]
  const nodes: React.ReactNode[] = []
  const sSlots = [SLOTS, 4]
  const nRows = Math.max(servers, spare > 0.001 ? 2 : 1)
  for (let k = 0; k < nRows; k++) {
    const ky = rows[k]
    const ko = k === 0 ? 1 : spare
    if (ko <= 0.001) continue
    const n = sSlots[k]
    const left = slotX(n - 1) - 0.7
    // the box and its empty slots
    nodes.push(
      <g key={`q${k}`} opacity={ko}>
        <rect x={left} y={ky - 2.2} width={HEAD + 0.6 - left} height={4.4} rx={0.8} fill="var(--background)" strokeWidth={0.25} stroke={k === 0 && st.waiting[0].length >= 5 && t > B.behind ? LAT : "currentColor"} />
        {Array.from({ length: n }, (_, m) => (
          <rect key={m} x={slotX(m)} y={ky - 1.5} width={CELL} height={3} rx={0.4} fill="var(--muted)" stroke="none" />
        ))}
        <path d={`M${HEAD + 0.6} ${ky} H${SV.x0}`} stroke={FAINT} strokeWidth={0.22} />
        <rect x={SV.x0} y={ky - SV.h / 2} width={SV.x1 - SV.x0} height={SV.h} rx={1} fill="var(--background)" strokeWidth={0.3} />
      </g>,
    )
    // waiting requests, stepping forward when the head starts
    const sv = st.serving[k] ?? -1
    const since = sv >= 0 ? c - tl.start[sv] : Infinity
    const step = 1 - easeOut(since / STEP)
    ;(st.waiting[k] ?? []).slice(0, n + 1).forEach((i, m) => {
      const x = slotX(Math.min(n - 1, m + step))
      nodes.push(<rect key={`w${i}`} x={x} y={ky - 1.5} width={CELL} height={3} rx={0.4} fill={SLOW_MASK[i] && k === 1 ? LAT : REQ} stroke="none" opacity={ko * (m + step > n - 0.5 ? 0 : 1)} />)
    })
    // the one being served walks in from the head
    if (sv >= 0) {
      const x = lerp(slotX(0), SV_CELL, easeOut(since / STEP))
      const elapsed = c - tl.start[sv]
      const cut = sv === J && t >= cutAt
      nodes.push(<rect key={`s${sv}`} x={x} y={ky - 1.5} width={CELL} height={3} rx={0.4} fill={cut ? ERR : elapsed > SLOW ? LAT : REQ} stroke="none" opacity={ko} />)
    }
  }
  // pipes in, and the requests on them
  const pipes = (
    <g stroke={FAINT} strokeWidth={0.22}>
      <path d={`M${PORT[0]} ${PORT[1]} L${entry[0] - 0.4} ${y}`} />
      {spare > 0.001 && <path d={`M${PORT[0]} ${PORT[1]} L${spareEntry[0]} ${LANE_S} H${slotX(3) - 1.1}`} opacity={spare} />}
    </g>
  )
  const dots: React.ReactNode[] = []
  const hi = lastArrival(tl, c + travel)
  for (let i = hi; i >= 0 && tl.arrive[i] > c; i--) {
    const k = tl.server[i]
    const p = 1 - (tl.arrive[i] - c) / travel
    // where it will stand: behind the ones still waiting when it arrives, or straight into an idle server
    const list = ls.lists[k]
    const me = ls.pos[i]
    let q = lastStarted(tl, list, tl.arrive[i]) + 1
    if (q > me) q = me
    const ahead = me - q
    const ky = rows[k]
    const target: [number, number] = tl.start[i] <= tl.arrive[i] ? [SV_CELL + CELL / 2, ky] : [slotX(Math.min(sSlots[k] - 1, ahead)) + CELL / 2, ky]
    const path: [number, number][] = k === 0 ? [PORT, entry, target] : [PORT, spareEntry, target]
    const [px, py] = along(path, p)
    dots.push(<circle key={`d${i}`} cx={px} cy={py} r={0.7} fill={SLOW_MASK[i] && servers > 1 ? LAT : REQ} stroke="none" opacity={k === 0 ? 1 : spare} />)
  }
  return (
    <g opacity={o} transform={dx ? `translate(${dx} 0)` : undefined}>
      {pipes}
      {nodes}
      {dots}
    </g>
  )
}

// ── the strip: one bar per request a server has taken, newest by the server ──

function Strip({
  tl,
  list,
  c,
  lay,
  o,
  slots,
  grow = 1,
  growAt,
  t,
  cutLevel = Infinity,
  cutAt = Infinity,
  ghost = 0,
}: {
  tl: Tl
  list: Int32Array
  c: number
  lay: StripLayout
  o: number
  slots: number
  grow?: number
  /** Film time the bars grow in from (newest first), for the strip that appears later. */
  growAt?: number
  t: number
  /** A limit in seconds: bars stop there. */
  cutLevel?: number
  cutAt?: number
  /** Opacity of the shaved-off part above the limit. */
  ghost?: number
}) {
  if (o <= 0.001) return null
  const p = lastStarted(tl, list, c)
  if (p < 0) return null
  const newest = list[p]
  const shift = 1 - easeOut((c - tl.start[newest]) / STEP)
  const bars: React.ReactNode[] = []
  for (let s = 0; s < slots && p - s >= 0; s++) {
    const i = list[p - s]
    const x = lay.x0 + (s - shift) * lay.pitch
    const fade = clamp01((99 - x) / 2)
    if (fade <= 0) continue
    const full = Math.min(c - tl.start[i], work(tl, i))
    const g = growAt == null ? grow : easeOut((t - growAt - s * 0.012) / 0.4)
    const sec = Math.min(full, cutLevel) * g
    const capped = sec > lay.cap
    const h = Math.min(sec, lay.cap) * lay.unit
    const isCut = i === J && t >= cutAt
    const color = isCut ? ERR : full > SLOW && cutLevel > SLOW + 1e-3 ? LAT : full > SLOW && cutLevel <= SLOW + 1e-3 ? ERR : BAR
    const top = lay.base - h
    bars.push(
      <g key={i} opacity={fade}>
        {h > 0.02 && <rect x={x - lay.barW / 2} y={top} width={lay.barW} height={h} rx={Math.min(0.25, lay.barW / 3)} fill={color} stroke="none" />}
        {ghost > 0.001 && full > cutLevel && (
          <rect x={x - lay.barW / 2} y={lay.base - Math.min(full, lay.cap) * lay.unit} width={lay.barW} height={(Math.min(full, lay.cap) - cutLevel) * lay.unit} rx={Math.min(0.25, lay.barW / 3)} fill={ERR} stroke="none" opacity={ghost} />
        )}
        {capped && h > 1 && <path d={`M${x - lay.barW * 0.55} ${top - 0.5} L${x} ${top - 1.2} L${x + lay.barW * 0.55} ${top - 0.5}`} stroke={color} strokeWidth={0.22} />}
      </g>,
    )
  }
  return (
    <g opacity={o}>
      <path d={`M${lay.x0 - lay.pitch} ${lay.base + 0.15} H${lay.x0 + (slots - 0.4) * lay.pitch}`} stroke={FAINT} strokeWidth={0.18} />
      {bars}
    </g>
  )
}

/** The dashed mean (100 ms) across a strip. */
function MeanLine({ lay, slots, o }: { lay: StripLayout; slots: number; o: number }) {
  if (o <= 0.001) return null
  const y = lay.base - S * lay.unit
  return <path d={`M${lay.x0 - lay.pitch} ${y} H${Math.min(97, lay.x0 + (slots - 0.4) * lay.pitch)}`} stroke={MUTED} strokeWidth={0.18} strokeDasharray="0.7 0.5" opacity={o} />
}

// ── the stage ────────────────────────────────────────────────────────────────

function Stage({ t, b, still }: StageProps) {
  const ease = (at: number, dur: number) => (still ? (t >= at ? 1 : 0) : easeInOut((t - at) / dur))
  const pop = (at: number, from = 1.3) => (still || t < at ? 1 : lerp(from, 1, spring(t, at)))
  const appear = enter(t, START, 0.6)

  // phases
  const u12 = ease(b.cv - 0.1, 1.3) // lanes slide out, strips unroll
  const u23 = ease(b.fml - 0.1, 1.1) // strips into the table's rows
  const u34 = ease(b.block1 - 0.3, 1.3) // back to B, camera in
  const outro = enter(t, b.outro - 0.1, 0.6)
  const cam = camera(
    t,
    [
      { t: 0, x: 50, y: 28.125, zoom: 1 },
      { t: b.block1 - 0.3, x: 52, y: 39, zoom: 1.3, dur: 1.3 },
    ],
    still,
  )

  // clocks
  const cA = clockA(t)
  const ckB = clockB(t)
  const ckA: Clock = { tl: RA, ls: LA, servers: 1, c: cA }

  // layouts
  const layA = lerpLayout(lerpLayout(L1(LANE_A + 5), L2(ROWS.A), u12), L3(ROWS.A), u23)
  const layM = lerpLayout(L2(ROWS.M), L3(ROWS.M), u23)
  const layB = lerpLayout(lerpLayout(lerpLayout(L1(LANE_B + 5), L2(ROWS.B), u12), L3(ROWS.B), u23), L4, u34)
  const slotsNow = u34 > 0 ? Math.round(lerp(SLOTS_WIDE, 25, u34)) : u12 > 0 ? SLOTS_WIDE : 25
  const rowsO = 1 - enter(t, b.block1 - 0.3, 0.3)

  // the limit over B's strip: comes down from above the cap to 400 ms, lifts away in the rewind
  const cutO = enter(t, CUT_DOWN, 0.3) * (1 - enter(t, REWIND, 0.4))
  const cutLevel = t < CUT_DOWN ? Infinity : t < REWIND ? lerp(1.6, SLOW, ease(CUT_DOWN, 1.0)) : ckB.tl === TO ? SLOW : Infinity
  const spare = ease(REPLAY - 0.55, 0.6)
  // the slow one shows as cut from the bite until the rewind takes the clock back past it
  const cutAt = t < REWIND || ckB.tl === TO ? BITE : Infinity

  const laneOut = u12 * (1 - u34)
  const ckBNow = ckB
  const slowEl = t < STOP ? ckB.c - RB.start[J] : TF - RB.start[J]
  const queueB = stateAt(ckBNow.tl, ckBNow.c, ckBNow.servers).waiting[0].length
  const queueA = stateAt(RA, cA, 1).waiting[0].length

  // the slow bar's place, for its label in the first half
  const slowX = layB.x0
  const slowTop = layB.base - Math.min(slowEl, layB.cap) * layB.unit

  return (
    <>
      <Scene o={1 - 0.9 * outro}>
        <World cam={cam}>
          <Svg>
            {/* the source of requests */}
            <g opacity={appear * (1 - u12)}>
              <rect x={SRC.x - 4.5} y={SRC.y - 2.5} width={9} height={5} rx={2.5} fill="var(--background)" strokeWidth={0.28} />
            </g>
            <Lane ck={ckA} y={LANE_A} o={appear * (1 - u12)} dx={-45 * u12} t={t} />
            <Lane ck={ckBNow} y={LANE_B} o={appear * (1 - laneOut)} dx={-45 * laneOut} spare={spare} cutAt={cutAt} travel={t >= REWIND ? TRAVEL * (REPLAY_SPEED / SPEED) : TRAVEL} t={t} />
            {/* strips */}
            <MeanLine lay={layA} slots={slotsNow} o={enter(t, b.top) * rowsO} />
            <MeanLine lay={layM} slots={SLOTS_WIDE} o={enter(t, b.c1) * rowsO} />
            <MeanLine lay={layB} slots={slotsNow} o={enter(t, b.bottom) * (1 - u34)} />
            <Strip tl={RA} list={LA.lists[0]} c={cA} lay={layA} o={appear * rowsO} slots={slotsNow} t={t} />
            <Strip tl={RM} list={LM.lists[0]} c={TF} lay={layM} o={enter(t, b.c1 - 0.3, 0.3) * rowsO} slots={SLOTS_WIDE} growAt={b.c1 - 0.3} t={t} />
            <Strip tl={ckBNow.tl} list={ckBNow.ls.lists[0]} c={ckBNow.c} lay={layB} o={appear} slots={slotsNow} t={t} cutLevel={cutLevel} cutAt={cutAt} ghost={0.3 * cutO * (1 - enter(t, RESUME + 0.3, 0.6))} />
            {/* the limit */}
            {cutO > 0.001 && cutLevel < 10 && (
              <path d={`M${L4.x0 - 1.6} ${L4.base - cutLevel * L4.unit} H97`} stroke={ERR} strokeWidth={0.3} strokeDasharray="1 0.6" opacity={cutO} />
            )}
            {/* ×5 between the first and last rows' waits */}
            <g opacity={enter(t, b.x5 - 0.1, 0.3) * u23 * rowsO}>
              <path d={`M88.4 ${ROWS.A - 3.5} H89.6 V${ROWS.B - 3.5} H88.4`} stroke={LAT} strokeWidth={0.3} />
            </g>
          </Svg>

          {/* ── first half: the two queues ── */}
          <Scene o={appear * (1 - enter(t, b.cv - 0.1, 0.35))}>
            <T x={SRC.x} y={SRC.y} size={2.4}>
              请求
            </T>
            <T x={16} y={LANE_A - 5.4} size={3} weight={600} anchor="start">
              A
            </T>
            <T x={16} y={LANE_B - 5.4} size={3} weight={600} anchor="start">
              B
            </T>
            <T x={34} y={27.5} size={2.6} color={MUTED} o={enter(t, b.mean - 0.1)} className="tabular">
              平均处理 <M>100 ms</M>
              <span style={{ opacity: enter(t, b.busy - 0.1) }}>
                ，忙 <M>80%</M>
              </span>
            </T>
            <T x={20.5} y={LANE_A - 5.4} size={2.6} anchor="start" color={MUTED} o={enter(t, b.waitA - 0.3)}>
              平均排队
            </T>
            <T x={31.4} y={LANE_A - 5.4} size={3.2} anchor="start" weight={600} color={LAT} o={enter(t, b.waitA)} scale={pop(b.waitA)} className="tabular">
              <M>{Math.round(WQ(0) * 1000)} ms</M>
            </T>
            <T x={20.5} y={LANE_B - 5.4} size={2.6} anchor="start" color={MUTED} o={enter(t, b.other)}>
              平均排队
            </T>
            <T x={31.4} y={LANE_B - 5.4} size={3.2} anchor="start" weight={600} color={LAT} o={enter(t, b.waitB)} scale={pop(b.waitB)} className="tabular">
              <M>{(WQ(2)).toFixed(0)} s</M>
            </T>
            <T x={82} y={LANE_A + 8.4} size={2.6} color={MUTED} o={enter(t, b.top)}>
              每次都 <M>100 ms</M>
            </T>
            <T x={82} y={LANE_B + 8.6} size={2.6} color={MUTED} o={enter(t, b.quick - 0.2)}>
              大多很快
            </T>
            <T x={34} y={LANE_A + 5.4} size={2.4} color={MUTED} o={enter(t, b.behind - 0.2)} className="tabular">
              排队 {queueA}
            </T>
            <T x={34} y={LANE_B + 5.4} size={2.6} weight={queueB >= 5 ? 600 : undefined} color={queueB >= 5 ? LAT : MUTED} o={enter(t, b.behind - 0.2)} className="tabular">
              排队 {queueB}
            </T>
            <T x={slowX} y={slowTop - 2.6} size={2.6} weight={600} color={LAT} o={clamp01((slowEl - SLOW) / 0.04)} className="tabular">
              <M>{slowEl.toFixed(1)} s</M>
            </T>
          </Scene>

          {/* ── the strips as C ── */}
          <Scene o={u12 * rowsO}>
            {(
              [
                ["A", "0", "固定", b.c0],
                ["M", "1", "指数分布", b.c1],
                ["B", "2", "长尾", b.c2],
              ] as const
            ).map(([row, cv, word, at]) => {
              const base = ROWS[row]
              const hot = (row === "A" || row === "B") && t >= b.cFrom - 0.1 && t < b.f05 ? 1 + 0.15 * pulse(t, b.cFrom - 0.1, 0.8) : 1
              return (
                <React.Fragment key={row}>
                  <T x={4} y={base - 5.2} size={3.4} anchor="start" weight={600} o={enter(t, at - 0.1)} scale={pop(at - 0.1, 1.25) * hot}>
                    <V>C</V> <M>= {cv}</M>
                  </T>
                  <T x={4} y={base - 1.4} size={2.4} anchor="start" color={MUTED} o={enter(t, at + 0.2)}>
                    {word}
                  </T>
                </React.Fragment>
              )
            })}
          </Scene>
          <Scene o={u12 * (1 - enter(t, b.fml - 0.25, 0.3))}>
            <T x={50} y={5} size={3.4} weight={600} o={enter(t, b.cvName - 0.1)}>
              变异系数 <V>C</V>
              <span style={{ opacity: enter(t, b.sd - 0.1) }}>
                {" "}
                <M>=</M> 标准差
              </span>
              <span style={{ opacity: enter(t, b.avg - 0.1) }}>
                {" "}
                <M>÷</M> 平均值
              </span>
            </T>
            <T x={96} y={11} size={2.4} anchor="end" color={MUTED} o={enter(t, b.avg + 0.4)} className="tabular">
              虚线：平均 <M>100 ms</M>
            </T>
          </Scene>

          {/* ── the table: formula over the columns ── */}
          <Scene o={u23 * rowsO}>
            <Table t={t} b={b} pop={pop} />
          </Scene>

          {/* ── back on B ── */}
          <Scene o={enter(t, b.block1 + 1.0, 0.4) * (1 - enter(t, b.tail - 0.3, 0.4))}>
            <T x={59} y={LANE_B - 5.6} size={2.6} weight={600} color={LAT}>
              1 个慢的
            </T>
            <T x={33.8} y={LANE_B + 4.8} size={2.4} color={MUTED} o={enter(t, b.block1 + 1.3)} className="tabular">
              后面 {HOLD.behind} 个快的，都在等它
            </T>
          </Scene>
          <T x={88} y={L4.base - SLOW * L4.unit - 1.6} size={2.4} anchor="end" weight={600} color={ERR} o={enter(t, CUT_DOWN + 0.8) * (1 - enter(t, REWIND, 0.4))} className="tabular">
            上限 <M>400 ms</M>
          </T>
          <T x={66} y={LANE_S} size={2.6} anchor="start" weight={600} color={CAP} o={enter(t, b.extra - 0.1) * (1 - outro)}>
            多一台机器
          </T>
          <T x={59} y={LANE_S + 6} size={2.4} color={MUTED} o={enter(t, b.idle - 0.1) * (1 - outro)} className="tabular">
            多数时候闲着：只忙 <M>{Math.round(SPARE_BUSY * 100)}%</M>
          </T>
        </World>

        {/* ── titles over the close-up, in screen space ── */}
        <T x={50} y={5.4} size={3.6} weight={600} o={enter(t, b.holName - 0.1) * (1 - enter(t, b.tail - 0.3, 0.3))}>
          队头阻塞
        </T>
        <Kinds t={t} b={b} pop={pop} />
        <T x={50} y={5.4} size={3.6} weight={600} o={enter(t, b.tail) * (1 - enter(t, b.split, 0.3))}>
          削掉长尾
        </T>
        {(
          [
            ["超时", 32, b.timeout],
            ["限制请求大小", 50, b.limit],
            ["大活改异步", 69, b.async],
          ] as const
        ).map(([word, x, at]) => (
          <T key={word} x={x} y={11} size={2.6} o={enter(t, at - 0.1, 0.25) * (1 - enter(t, b.split, 0.3))} scale={pop(at - 0.1, 1.35)}>
            <span className="inline-block rounded-[0.4em] border border-current px-[0.5em] py-[0.25em]" style={{ color: ERR }}>
              <span className="text-foreground">{word}</span>
            </span>
          </T>
        ))}
        <T x={50} y={5.4} size={3.6} weight={600} o={enter(t, b.apart - 0.1) * (1 - outro)}>
          把慢活隔开
        </T>
      </Scene>

      <Scene o={outro}>
        <T x={50} y={24} size={6} weight={600} dy={still ? 0 : (1 - enter(t, b.outro, 0.5)) * 1.6}>
          动手试试
        </T>
        <T x={50} y={32.5} size={2.8} color={MUTED} o={enter(t, b.drag - 0.3)}>
          先拖「变异系数 <V>C</V>」，看排队怎么涨
        </T>
        <Svg>
          <g opacity={enter(t, b.drag + 0.3)} transform={`translate(0 ${still ? 0 : Math.sin(t * 3.2) * 0.6})`} strokeWidth={0.45}>
            <path d="M50 38 V45 M47.6 42.6 L50 45 L52.4 42.6" />
          </g>
        </Svg>
      </Scene>
    </>
  )
}

/** ρS/(1 − ρ) · (1 + C²)/2 = W_q over three columns; the rows are the three strips: 400 ms × factor = wait. */
function Table({ t, b, pop }: Pick<StageProps, "t" | "b"> & { pop: (at: number, from?: number) => number }) {
  const lit = (part: 0 | 1 | 2) => {
    if (t < b.first - 0.1 || t >= b.cFrom - 0.2) return 1
    const on = t < b.second - 0.1 ? 0 : 1
    return part === on ? 1 : 0.35
  }
  const rows = [
    { base: ROWS.A, cv: 0, f: b.f05, w: b.f05 + 0.3 },
    { base: ROWS.M, cv: 1, f: b.f05 + 0.4, w: b.f05 + 0.7 },
    { base: ROWS.B, cv: 2, f: b.f25 + 0.05, w: b.f25 + 0.4 },
  ]
  const fmt = (s: number) => (s >= 1 ? `${s.toFixed(0)} s` : `${Math.round(s * 1000)} ms`)
  return (
    <>
      <T x={COL[0]} y={8} size={4.4} o={enter(t, b.fml + 0.2) * lit(0)}>
        <Frac
          top={
            <M>
              <V>ρ</V>
              <V>S</V>
            </M>
          }
          bottom={
            <M>
              1 − <V>ρ</V>
            </M>
          }
        />
      </T>
      <T x={57.2} y={8} size={4.4} o={enter(t, b.fml + 0.3)}>
        <M>·</M>
      </T>
      <T x={COL[1] - 0.5} y={8} size={4.4} o={enter(t, b.fml + 0.35) * lit(1)}>
        <Frac
          top={
            <M>
              1 + <V>C</V>
              <sup>2</sup>
            </M>
          }
          bottom={<M>2</M>}
        />
      </T>
      <T x={75} y={8} size={4.4} o={enter(t, b.fml + 0.4)}>
        <M>=</M>
      </T>
      <T x={COL[2]} y={8} size={4.4} o={enter(t, b.fml + 0.45) * lit(2)}>
        <V c={LAT}>
          W<sub>q</sub>
        </V>
      </T>
      <T x={COL[0]} y={15.2} size={2.4} color={MUTED} o={enter(t, b.lesson1)}>
        第一课的结果
      </T>
      <T x={COL[1]} y={15.2} size={2.4} color={MUTED} o={enter(t, b.factor - 0.1)}>
        放大倍数
      </T>
      <T x={COL[2]} y={15.2} size={2.4} color={MUTED} o={enter(t, b.fml + 0.6)}>
        平均排队
      </T>
      {rows.map(({ base, cv, f, w }) => (
        <React.Fragment key={cv}>
          <T x={COL[0]} y={base - 3.5} size={3} color={MUTED} o={enter(t, b.lesson1 + 0.3 + cv * 0.12)} className="tabular">
            <M>{Math.round(BASE * 1000)} ms</M>
          </T>
          <T x={57.2} y={base - 3.5} size={3} color={MUTED} o={enter(t, f - 0.1)}>
            <M>×</M>
          </T>
          <T x={COL[1]} y={base - 3.5} size={3.4} weight={600} o={enter(t, f - 0.05, 0.25)} scale={pop(f - 0.05)} className="tabular">
            <M>{(1 + cv * cv) / 2}</M>
          </T>
          <T x={75} y={base - 3.5} size={3} color={MUTED} o={enter(t, w - 0.1)}>
            <M>=</M>
          </T>
          <T x={77} y={base - 3.5} size={3.4} anchor="start" weight={600} color={LAT} o={enter(t, w - 0.05, 0.25)} scale={pop(w - 0.05)} className="tabular">
            <M>{fmt(WQ(cv))}</M>
          </T>
        </React.Fragment>
      ))}
      <T x={91} y={(ROWS.A + ROWS.B) / 2 - 3.5} size={4.2} anchor="start" weight={600} color={LAT} o={enter(t, b.x5 - 0.05, 0.25)} scale={pop(b.x5 - 0.05, 1.4)} className="tabular">
        <M>{Math.round(WQ(2) / WQ(0))}</M> 倍
      </T>
    </>
  )
}

/** Fast and slow requests in B's one queue wait the same on average (from the run). Screen space, under the close-up. */
function Kinds({ t, b, pop }: Pick<StageProps, "t" | "b"> & { pop: (at: number, from?: number) => number }) {
  const o = enter(t, b.fastSlow - 0.3) * (1 - enter(t, b.tail - 0.1, 0.4))
  if (o <= 0.001) return null
  const L = 31.5
  const PER = 28 // units per second
  const BR = L + Math.max(BY_KIND.fast, BY_KIND.slow) * PER + 10
  const rows: [string, number, string, number][] = [
    ["快的", BY_KIND.fast, REQ, 43],
    ["慢的", BY_KIND.slow, LAT, 48.6],
  ]
  return (
    <>
      <Svg>
        {rows.map(([word, wq, color, y], k) => {
          const g = easeInOut((t - (b.fastSlow + 0.1 + k * 0.5)) / 0.8)
          return <rect key={word} x={L} y={y - 1.4} width={Math.max(0.01, wq * PER * g)} height={2.8} rx={0.5} fill={color} stroke="none" opacity={o} />
        })}
        <path d={`M${BR} 41.6 h0.9 V50 h-0.9`} stroke="currentColor" strokeWidth={0.28} opacity={o * enter(t, b.equal - 0.1)} />
      </Svg>
      {rows.map(([word, wq, color, y], k) => (
        <React.Fragment key={word}>
          <T x={L - 1.4} y={y} size={2.6} anchor="end" color={color} weight={600} o={o}>
            {word}
            <span className="font-normal text-muted-foreground">平均排队</span>
          </T>
          <T x={L + wq * PER + 1.4} y={y} size={3} anchor="start" weight={600} o={o * enter(t, b.fastSlow + 0.7 + k * 0.5)} className="tabular">
            <M>{wq.toFixed(2)} s</M>
          </T>
        </React.Fragment>
      ))}
      <T x={BR + 2.4} y={45.8} size={3.6} anchor="start" weight={600} o={o * enter(t, b.equal - 0.05, 0.25)} scale={pop(b.equal - 0.05)}>
        一样久
      </T>
    </>
  )
}

/** For checking the film against its narration in the browser console. */
export const debug = { HOLD, BY_KIND, SPARE_BUSY, WQ: [WQ(0), WQ(1), WQ(2)], meanWq: [RA.stats.meanWq, RM.stats.meanWq, RB.stats.meanWq] }

export const film: FilmDef = {
  title: "服务时间的方差",
  audio,
  timing,
  poster: 18.6,
  Stage,
}

export default function VariabilityFilm() {
  return <FilmPlayer film={film} />
}
