import * as React from "react"
import { trace } from "@/lab/colors"
import { rng } from "@/lab/random"
import { INITIAL, drawRequests, mixtureOf, ms, populations } from "@/widgets/request-life/PercentileLab"
import { FilmPlayer } from "../../FilmPlayer"
import { M, Scene, Svg, T, easeInOut, enter, lerp, pulse, spring, type FilmDef, type StageProps } from "../../kit"
import timing from "./timing.json"
import audio from "./audio.mp3"

const REQ = trace.request
const LAT = trace.latency
const GC = trace.third
const AVG = trace.second
const MID = trace.good
const MUTED = "var(--muted-foreground)"
const FAINT = "var(--faint-foreground)"

/*
 * 百分位：别只看平均, 73 s. One picture all the way through: 300 requests as dots stacked over a log latency axis,
 * with the mean, p50 and p99 as marker lines. No camera; every change of scene is the same dots or the same
 * lines doing something new.
 *
 *   hook: only the axis and two lines. The mean slides 40 → 55 ms, the p99 jumps 107 → 716 ms (将近 7 倍)
 *   → the two lines rewind to normal (挪位) and the requests pour in under them, fastest first; p50 and p99 named
 *   → 2% of the dots turn pink, get hit by GC and fly 20× to the right (the cause); the columns they left settle
 *   → 0.3 s after they land the mean creeps 40 → 55; on 跳进 the p99 line jumps into the slow group; the slowest 1%
 *     bracketed: all of them GC'd. A hold (≥ 1.5 s) on 716 ms
 *   → a page of 20 requests lights up its dots; five pages flash past (a burst), one catches a slowest-1% dot;
 *     1 − 0.99²⁰ ≈ 18% lands
 *   → the dots split (拆开) into ten machine rows, keeping their latency; every slow one is in the bottom row
 *   → each row's p99 drops in, nine in a second (a burst); the ten ticks slide together (合并) to their average,
 *     252 ms, in the empty valley between the two groups
 *   → the rows fall back into one histogram (合并: the histograms added bin by bin); the real p99 rises at 716 ms
 *     next to 252. A hold before the end card
 *   → "try it below" (the only fade to an empty stage).
 *
 * The model and seed are the lab's (src/widgets/request-life/PercentileLab.tsx): every request keeps its two
 * random numbers (drawRequests), so turning on 2% slow moves the same requests the lab moves. The 300 shown are a
 * window of the lab's 40 000, the first whose sample agrees with the theory the narration quotes (mixtureOf): 6
 * slow, 3 above each p99, means within a couple of ms. Every number on the stage comes from mixtureOf.
 */

const { share: SHARE, factor: FACTOR, cv: CV } = INITIAL
const NREQ = 300
const PAGE = 20
const MACHINES = 10
const SICK_SHARE = 0.2 // the one machine with frequent GC: two requests in ten slow (10% × 20% = 2% overall)

const ALL = drawRequests()
const POP = populations(FACTOR, CV)
const BASE = mixtureOf(0, FACTOR, CV)
const HIT = mixtureOf(SHARE, FACTOR, CV)
const SICK = mixtureOf(SICK_SHARE, FACTOR, CV)
const MEAN0 = BASE.mean
const MEAN1 = HIT.mean
const P50_0 = BASE.quantile(0.5)
const P50_1 = HIT.quantile(0.5)
const P99_0 = BASE.quantile(0.99)
const P99_1 = HIT.quantile(0.99)
const P99_SICK = SICK.quantile(0.99)
const P99_AVG = ((MACHINES - 1) * P99_0 + P99_SICK) / MACHINES
const PAGE_ODDS = 1 - 0.99 ** PAGE

const latency = (i: number, share: number) => Math.exp((ALL.u[i] < share ? POP.muSlow : POP.muFast) + POP.s * ALL.z[i])
const avgOf = (xs: number[]) => xs.reduce((a, x) => a + x, 0) / xs.length

/** The first window of the lab's requests whose sample tells the story at the theory's numbers. */
const WIN = (() => {
  const wantSlow = Math.round(NREQ * SHARE)
  const top = Math.round(NREQ * 0.01)
  const slowAt = (i: number) => (ALL.u[i] < SHARE ? 1 : 0)
  let slow = 0
  for (let i = 0; i < NREQ; i++) slow += slowAt(i)
  for (let a = 0; a + NREQ <= ALL.u.length; a++) {
    if (a > 0) slow += slowAt(a + NREQ - 1) - slowAt(a - 1)
    if (slow !== wantSlow) continue
    const base: number[] = []
    const after: number[] = []
    for (let i = a; i < a + NREQ; i++) {
      base.push(latency(i, 0))
      after.push(latency(i, SHARE))
    }
    if (Math.abs(avgOf(base) - MEAN0) > 0.0015 || Math.abs(avgOf(after) - MEAN1) > 0.002) continue
    if (base.filter((x) => x > P99_0).length !== top || after.filter((x) => x > P99_1).length !== top) continue
    if (Math.abs(base.filter((x) => x < P50_0).length - NREQ / 2) > 4) continue
    if (Math.min(...base) < 0.009 || Math.max(...after) > 2.6) continue
    if (after.some((x, k) => ALL.u[a + k] < SHARE && x < 0.3)) continue
    return a
  }
  throw new Error("no window")
})()

// ── geometry ─────────────────────────────────────────────────────────────────
// Latency axis: 8 ms at x 6 to 3 s at x 93, log scale, on y 46.6. Dots stack upward in columns 1.05 wide.

const XL = 6
const DEC = 87 / Math.log10(3 / 0.008)
const X = (sec: number) => XL + DEC * Math.log10(sec / 0.008)
const AX_Y = 46.6
const BW = 1.05
const SP = 1.05
const R = 0.47
const RR = 0.4 // dot radius in the machine rows
const SPR = 0.78
const col = (sec: number) => Math.floor((X(sec) - XL) / BW)
const colX = (c: number) => XL + (c + 0.5) * BW
const stackY = (s: number) => AX_Y - R - 0.15 - s * SP
const rowBottom = (m: number) => AX_Y - R - 0.15 - (MACHINES - 1 - m) * 3.5
const LINE_TOP = 12.4
const P50_TOP = 13
const GHOST_TOP = 13.5
const P99_TOP = 9

interface Dot {
  i: number
  base: number
  after: number
  slow: boolean
  rank: number
  c0: number
  s0: number
  c1: number
  s1: number
  m: number
  sr: number
}

const DOTS: Dot[] = (() => {
  const dots: Dot[] = []
  for (let k = 0; k < NREQ; k++) {
    const i = WIN + k
    dots.push({ i, base: latency(i, 0), after: latency(i, SHARE), slow: ALL.u[i] < SHARE, rank: 0, c0: 0, s0: 0, c1: 0, s1: 0, m: 0, sr: 0 })
  }
  const byBase = [...dots].sort((a, b) => a.base - b.base)
  byBase.forEach((d, r) => (d.rank = r))
  const stack = (key: (d: Dot) => string, val: (d: Dot) => number, set: (d: Dot, s: number) => void) => {
    const n = new Map<string, number>()
    for (const d of [...dots].sort((a, b) => val(a) - val(b))) {
      const k = key(d)
      const s = n.get(k) ?? 0
      set(d, s)
      n.set(k, s + 1)
    }
  }
  for (const d of dots) {
    d.c0 = col(d.base)
    d.c1 = col(d.after)
  }
  stack((d) => String(d.c0), (d) => d.base, (d, s) => (d.s0 = s))
  stack((d) => String(d.c1), (d) => d.after, (d, s) => (d.s1 = s))
  // ten machines with the same traffic: every slow request on the last one, the fast ones dealt round
  let f = 0
  const perSick = NREQ / MACHINES - dots.filter((d) => d.slow).length
  for (const d of dots) {
    if (d.slow) d.m = MACHINES - 1
    else {
      d.m = f < perSick * MACHINES ? f % MACHINES : (f - perSick * MACHINES) % (MACHINES - 1)
      f++
    }
  }
  stack((d) => `${d.m}:${d.c1}`, (d) => d.after, (d, s) => (d.sr = s))
  return dots
})()

/** The slowest 1% once GC is on: the dots to the right of the p99. */
const TOP = new Set(DOTS.filter((d) => d.after > P99_1).map((d) => d.i))

/** Five pages of 20 requests, drawn from the 300: the first seed where only the fourth catches one of the slowest 1%. */
const PAGES = (() => {
  const pick = (r: () => number) => {
    const idx = DOTS.map((d) => d.i)
    for (let k = 0; k < PAGE; k++) {
      const j = k + Math.floor(r() * (idx.length - k))
      ;[idx[k], idx[j]] = [idx[j], idx[k]]
    }
    return new Set(idx.slice(0, PAGE))
  }
  for (let seed = 1; seed < 5000; seed++) {
    const r = rng(seed)
    const pages = Array.from({ length: 5 }, () => pick(r))
    const hits = pages.map((p) => [...p].filter((i) => TOP.has(i)).length)
    if (hits.join() === "0,0,0,1,0") return pages
  }
  throw new Error("no pages")
})()
const HIT_PAGE = 3

/** Shown on the stage: the lab's formatter, from seconds. */
const fmt = (sec: number) => ms(sec)
const logLerp = (a: number, b: number, p: number) => Math.exp(lerp(Math.log(a), Math.log(b), p))

function Stage({ t, b, still }: StageProps) {
  const pr = (at: number, dur: number) => (still ? (t >= at ? 1 : 0) : easeInOut((t - at) / dur))
  const pop = (at: number, from = 1.3) => (still || t < at ? 1 : lerp(from, 1, spring(t, at)))

  // ── the marker lines ──
  const meanSec =
    t < b.before
      ? logLerp(MEAN0, MEAN1, pr(b.to55 - 0.1, 0.7))
      : t < b.nudge - 0.1
        ? logLerp(MEAN1, MEAN0, pr(b.before, 0.7))
        : logLerp(MEAN0, MEAN1, pr(b.nudge - 0.1, 0.8))
  const jumpAt = b.jumpAt - 0.35
  const p99Sec = t < b.before ? logLerp(P99_0, P99_1, pr(b.to716 - 0.3, 0.7)) : t < jumpAt ? logLerp(P99_1, P99_0, pr(b.before, 0.7)) : logLerp(P99_0, P99_1, pr(jumpAt, 0.7))
  const p50Sec = logLerp(P50_0, P50_1, pr(b.nudge - 0.1, 0.8))
  const linesOut = 1 - enter(t, b.noAvg - 0.2, 0.4)
  const meanO = enter(t, b.avg - 0.1, 0.4) * linesOut
  const p99O = enter(t, b.p99 - 0.1, 0.4) * linesOut
  const p50O = enter(t, b.median - 0.1, 0.4) * linesOut
  // where they came from: in the hook, and again after GC
  const ghostHook = enter(t, b.to55, 0.4) * (1 - enter(t, b.before, 0.3))
  const ghostHookP99 = enter(t, b.to716 - 0.2, 0.4) * (1 - enter(t, b.before, 0.3))
  const ghostGc = enter(t, jumpAt + 0.2, 0.4) * (1 - enter(t, b.page - 0.2, 0.4))
  const arrows = 1 - enter(t, b.before, 0.3)
  const shrink = pr(b.before, 0.7)

  // ── the dots ──
  const gc = pr(b.x20 - 0.05, 1.0)
  const settle = pr(b.x20 + 0.35, 0.45)
  const pink = t >= b.two
  const lineupAt = b.lineup - 0.15
  const split = (m: number) => pr(b.ten - 0.5 + m * 0.06, 1.0)
  const merge = (m: number) => pr(b.add - 0.3 + (MACHINES - 1 - m) * 0.05, 0.9)

  // pages: the first one while the line names it, then four in a burst
  const pageStarts = [b.page - 0.05, b.atLeast - 0.1, b.atLeast + 0.38, b.atLeast + 0.86, b.atLeast + 1.34]
  const pagesEnd = b.p18 - 0.35
  let active = -1
  if (t >= pageStarts[0] && t < pagesEnd) for (let k = 0; k < pageStarts.length; k++) if (t >= pageStarts[k]) active = k
  const dimming = enter(t, pageStarts[0], 0.25) * (1 - enter(t, pagesEnd, 0.3))
  const sqX = (k: number) => 49.6 + k * 3.4
  const SQ_Y = 19.6

  const dotEls: React.ReactNode[] = []
  const fan: React.ReactNode[] = []
  for (const d of DOTS) {
    const tIn = lineupAt + (d.rank / NREQ) * 1.7
    const shown = enter(t, tIn, 0.12)
    if (shown <= 0.001) continue
    const y0 = stackY(d.s0)
    const y1 = stackY(d.s1)
    let x = colX(d.c0)
    let y = still ? y0 : y0 - 5 * (1 - spring(t, tIn, { freq: 2.4, damp: 0.7 }))
    let r = R
    if (d.slow && gc > 0) {
      x = lerp(colX(d.c0), colX(d.c1), gc)
      y = lerp(y0, y1, gc) - (still ? 0 : 12 * Math.sin(Math.PI * gc))
      if (gc >= 1) r = R * pop(b.x20 + 0.95, 1.5)
    } else if (!d.slow && settle > 0) y = lerp(y0, y1, settle)
    const sp = split(d.m)
    const mg = merge(d.m)
    if (sp > 0) {
      const yr = rowBottom(d.m) - d.sr * SPR
      y = lerp(lerp(y, yr, sp), y1, mg)
      r = lerp(R, RR, sp * (1 - mg))
    }
    if (d.slow && pink) r *= 1 + 0.5 * pulse(t, b.two, 0.6) + 0.5 * pulse(t, b.gc, 0.5)
    if (TOP.has(d.i)) r *= 1 + 0.6 * pulse(t, b.them - 0.1, 0.7)
    const inPage = active >= 0 && PAGES[active].has(d.i)
    if (inPage && active === HIT_PAGE && TOP.has(d.i)) r *= 1 + 0.7 * pulse(t, pageStarts[HIT_PAGE], 0.45)
    const o = shown * (inPage ? 1 : lerp(1, 0.25, dimming))
    dotEls.push(<circle key={d.i} cx={x} cy={y} r={r} fill={d.slow && pink ? GC : REQ} opacity={o} />)
    if (inPage && !still) fan.push(<path key={d.i} d={`M${sqX(active)} ${SQ_Y + 1.3} L${x} ${y}`} />)
  }

  // ── the machines' p99 ticks: nine in a burst, then the sick one; then they slide together to their average ──
  const conv = pr(b.takeAvg - 0.1, 0.9)
  const ticksOut = enter(t, b.add + 0.3, 0.5)
  const tickAt = (m: number) => (m < MACHINES - 1 ? b.nine + 0.1 + m * 0.11 : b.v156 - 0.15)

  const outro = enter(t, b.outro - 0.1, 0.6)
  const header = enter(t, b.noAvg - 0.1, 0.4)
  const p99Back = pr(b.real - 0.15, 0.7)

  return (
    <>
      <Scene o={1 - 0.88 * outro}>
        <Svg>
          {/* the latency axis */}
          <path d={`M${XL} ${AX_Y} H${lerp(XL, 93, pr(0, 0.9))}`} stroke={FAINT} strokeWidth={0.22} />
          <g opacity={enter(t, 0.6, 0.5)} stroke={FAINT} strokeWidth={0.22}>
            {[0.01, 0.1, 1].map((s) => (
              <path key={s} d={`M${X(s)} ${AX_Y} v0.9`} />
            ))}
          </g>

          {/* the machine rows, behind their dots */}
          <rect
            x={XL}
            y={rowBottom(MACHINES - 1) - 2.6}
            width={93 - XL}
            height={3.4}
            rx={0.6}
            fill={GC}
            stroke="none"
            opacity={0.1 * enter(t, b.oneBox - 0.1, 0.4) * (1 - merge(MACHINES - 1))}
          />

          <g stroke={FAINT} strokeWidth={0.12}>
            {Array.from({ length: MACHINES - 1 }, (_, m) => (
              <path key={m} d={`M${XL} ${rowBottom(m) + RR + 0.3} H93`} opacity={0.6 * split(m) * (1 - merge(m))} />
            ))}
          </g>
          <g stroke="none">{dotEls}</g>
          <g stroke={REQ} strokeWidth={0.07} opacity={0.4}>
            {fan}
          </g>

          {/* hook arrows: a short one for the mean, a long one for the p99 */}
          <g opacity={arrows}>
            <g opacity={enter(t, b.to55 + 0.6, 0.3)} stroke={AVG} strokeWidth={0.3}>
              <path d={`M${X(MEAN0)} 24 H${X(MEAN1) - 0.2} m-1 -0.8 l1 0.8 l-1 0.8`} />
            </g>
            <g opacity={enter(t, b.to716 + 0.4, 0.3)} stroke={LAT} strokeWidth={0.35}>
              <path d={`M${X(P99_0)} 19 H${X(P99_1) - 0.3} m-1.2 -1 l1.2 1 l-1.2 1`} />
            </g>
          </g>

          {/* ghosts of where the lines were */}
          <g stroke={MUTED} strokeWidth={0.2} strokeDasharray="0.7 0.6">
            <path d={`M${X(MEAN0)} ${GHOST_TOP} V${AX_Y}`} opacity={Math.max(ghostHook, ghostGc) * 0.8} />
            <path d={`M${X(P99_0)} ${P99_TOP} V${AX_Y}`} opacity={Math.max(ghostHookP99, ghostGc) * 0.8} />
          </g>

          {/* the marker lines */}
          <path d={`M${X(p50Sec)} ${P50_TOP} V${AX_Y}`} stroke={MID} strokeWidth={0.3} opacity={p50O} />
          <path d={`M${X(meanSec)} ${LINE_TOP} V${AX_Y}`} stroke={AVG} strokeWidth={0.3} opacity={meanO} />
          <path d={`M${X(p99Sec)} ${P99_TOP} V${AX_Y}`} stroke={LAT} strokeWidth={0.36} opacity={p99O} />

          {/* the slowest 1% */}
          <g opacity={enter(t, b.top1, 0.4) * (1 - enter(t, b.noAvg - 0.2, 0.4))} stroke={LAT} strokeWidth={0.26}>
            <path d={`M${X(P99_1) + 0.6} 42.4 v-0.8 H${colX(Math.max(...DOTS.filter((d) => TOP.has(d.i)).map((d) => d.c1))) + 0.9} v0.8`} />
          </g>

          {/* pages: one square per page, orange if it caught a slowest-1% request */}
          <g stroke="none">
            {PAGES.map((_, k) => {
              const at = pageStarts[k]
              const o = enter(t, at, 0.15) * (1 - enter(t, b.noAvg - 0.2, 0.4))
              if (o <= 0.001) return null
              const s = 2.4 * pop(at, 1.4)
              return <rect key={k} x={sqX(k) - s / 2} y={SQ_Y - s / 2} width={s} height={s} rx={0.4} fill={k === HIT_PAGE ? LAT : REQ} opacity={o} />
            })}
          </g>
          {active >= 0 && <rect x={sqX(active) - 1.75} y={SQ_Y - 1.75} width={3.5} height={3.5} rx={0.6} stroke="currentColor" strokeWidth={0.22} />}

          {/* the machines' p99 ticks */}
          <g opacity={1 - ticksOut}>
            {Array.from({ length: MACHINES }, (_, m) => {
              const at = tickAt(m)
              if (t < at) return null
              const own = m < MACHINES - 1 ? P99_0 : P99_SICK
              const x = lerp(X(own), X(P99_AVG), conv)
              const y0 = rowBottom(m) + RR + 0.3
              const h = 2.5 * (still ? 1 : spring(t, at))
              return <path key={m} d={`M${x} ${y0} V${y0 - h}`} stroke={conv > 0.99 ? MUTED : m < MACHINES - 1 ? LAT : GC} strokeWidth={0.34} />
            })}
          </g>
          {/* their average, then the real p99 beside it */}
          <path d={`M${X(P99_AVG)} ${LINE_TOP} V${AX_Y}`} stroke={MUTED} strokeWidth={0.26} strokeDasharray="0.8 0.6" opacity={ticksOut * (1 - outro)} />
          {p99Back > 0.001 && <path d={`M${X(P99_1)} ${AX_Y} V${lerp(AX_Y, P99_TOP, p99Back)}`} stroke={LAT} strokeWidth={0.36} />}
        </Svg>

        {/* axis labels */}
        {[
          [0.01, "10 ms"],
          [0.1, "100 ms"],
          [1, "1 s"],
        ].map(([s, label]) => (
          <T key={label} x={X(s as number)} y={49.6} size={2.4} color={MUTED} o={enter(t, 0.6, 0.5)} className="tabular">
            <M>{label}</M>
          </T>
        ))}
        <T x={93} y={49.6} size={2.4} anchor="end" color={MUTED} o={enter(t, 0.6, 0.5)}>
          延迟
        </T>

        {/* marker labels */}
        <T x={X(p50Sec) - 1} y={14.2} size={2.8} anchor="end" color={MID} weight={600} o={p50O} className="tabular">
          p50 <M>{fmt(p50Sec)}</M>
        </T>
        <T x={X(p50Sec) - 1} y={17.6} size={2.4} anchor="end" color={MUTED} o={enter(t, b.median) * (1 - enter(t, b.two - 0.2, 0.3))}>
          中位数
        </T>
        <T x={X(meanSec) - 1} y={10.4} size={lerp(3.8, 3, shrink)} anchor="end" color={AVG} weight={600} o={meanO} className="tabular">
          平均 <M>{fmt(meanSec)}</M>
        </T>
        <T x={X(p99Sec) + 1} y={6.6} size={lerp(4.2, 3.2, shrink)} anchor="start" color={LAT} weight={600} o={p99O} className="tabular">
          <span className="inline-block" style={{ transform: `scale(${pop(b.to716 + 0.4) * pop(jumpAt + 0.7)})`, transformOrigin: "left center" }}>
            p99 <M>{fmt(p99Sec)}</M>
          </span>
        </T>
        <T x={X(P99_0) + 1} y={13.8} size={2.4} anchor="start" color={MUTED} o={enter(t, b.rank99) * (1 - enter(t, b.two - 0.2, 0.3))} className="tabular">
          <M>99%</M> 比它快
        </T>

        {/* hook readings */}
        <T x={X(MEAN0) - 1.2} y={24} size={3} anchor="end" color={AVG} weight={600} o={enter(t, b.to55 + 0.7) * arrows} className="tabular">
          <M>+{fmt(MEAN1 - MEAN0)}</M>
        </T>
        <T x={(X(P99_0) + X(P99_1)) / 2} y={15.6} size={3.6} color={LAT} weight={600} o={enter(t, b.seven - 0.1) * arrows} scale={pop(b.seven - 0.1)}>
          将近 <M>{Math.round(P99_1 / P99_0)}</M> 倍
        </T>

        {/* GC */}
        <T x={60} y={24} size={2.8} color={GC} weight={600} o={(1 - enter(t, jumpAt - 0.4, 0.3)) * enter(t, b.two)} className="tabular">
          <M>{Math.round(SHARE * 100)}%</M>
          <span style={{ opacity: enter(t, b.gc - 0.1) }}> 碰上 GC 停顿</span>
        </T>
        <T x={60} y={28.6} size={3.2} color={GC} weight={600} o={enter(t, b.x20 + 0.2) * (1 - enter(t, jumpAt - 0.4, 0.3))} className="tabular">
          慢 <M>{FACTOR}</M> 倍
        </T>
        <T x={X(P99_1) + 1} y={39.6} size={2.6} anchor="start" color={LAT} weight={600} o={enter(t, b.top1 + 0.2) * (1 - enter(t, b.noAvg - 0.2, 0.4))} className="tabular">
          最慢的 <M>1%</M>
        </T>

        {/* pages */}
        <T x={sqX(2)} y={15.4} size={2.6} color={MUTED} o={enter(t, b.twenty) * (1 - enter(t, b.noAvg - 0.2, 0.4))} className="tabular">
          一页 <M>{PAGE}</M> 个请求
        </T>
        <T x={sqX(2)} y={26.8} size={3.4} o={enter(t, b.p18 - 0.2) * (1 - enter(t, b.noAvg - 0.2, 0.4))} className="tabular">
          <M>
            1 − 0.99<sup>{PAGE}</sup> ≈{" "}
            <span className="inline-block font-semibold" style={{ color: LAT, transform: `scale(${pop(b.p18)})`, transformOrigin: "left center" }}>
              {Math.round(PAGE_ODDS * 100)}%
            </span>
          </M>
        </T>

        {/* machines */}
        <T x={50} y={5.2} size={3.2} weight={600} o={header}>
          百分位不能取平均
        </T>
        <T x={57} y={rowBottom(MACHINES - 1) - 0.9} size={2.6} color={GC} weight={600} o={enter(t, b.oneBox) * (1 - enter(t, b.takeAvg - 0.2, 0.3))}>
          频繁 GC
        </T>
        <T x={X(P99_0)} y={9.6} size={2.6} color={LAT} weight={600} o={enter(t, b.v107 - 0.1) * (1 - enter(t, b.takeAvg - 0.1, 0.3))} className="tabular">
          <M>{MACHINES - 1}</M> 台 p99 <M>{fmt(P99_0)}</M>
        </T>
        <T x={X(P99_SICK) + 1.4} y={rowBottom(MACHINES - 1) - 0.9} size={2.6} anchor="start" color={GC} weight={600} o={enter(t, b.v156 + 0.2) * (1 - enter(t, b.takeAvg - 0.1, 0.3))} className="tabular">
          <M>{fmt(P99_SICK)}</M>
        </T>
        <T x={X(P99_AVG)} y={9.6} size={3} color={t >= b.real ? MUTED : "var(--foreground)"} weight={600} o={enter(t, b.v252 - 0.1) * (1 - outro)} scale={pop(b.v252 - 0.1)} className="tabular">
          取平均 <M>{fmt(P99_AVG)}</M>
        </T>
        <T x={XL} y={9.6} size={2.6} anchor="start" color={MUTED} o={enter(t, b.ten - 0.2) * (1 - enter(t, b.hist - 0.3, 0.3))} className="tabular">
          <M>{MACHINES}</M> 台机器，流量一样
        </T>
        <T x={XL} y={9.6} size={2.6} anchor="start" color={MUTED} o={enter(t, b.hist) * (1 - outro)} className="tabular">
          <M>{MACHINES}</M> 份直方图，按区间相加
        </T>
        <T x={X(P99_1) + 1} y={6.6} size={3.2} anchor="start" color={LAT} weight={600} o={enter(t, b.v716 - 0.2) * (1 - outro)} className="tabular">
          <span className="inline-block" style={{ transform: `scale(${pop(b.v716 - 0.2)})`, transformOrigin: "left center" }}>
            p99 <M>{fmt(P99_1)}</M>
          </span>
        </T>
      </Scene>

      <Scene o={outro}>
        <T x={50} y={24} size={6} weight={600} dy={still ? 0 : (1 - enter(t, b.outro, 0.5)) * 1.6}>
          动手试试
        </T>
        <T x={50} y={32.5} size={2.8} color={MUTED} o={enter(t, b.drag)}>
          先拖「慢请求占比」，盯着 p99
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

export const film: FilmDef = {
  title: "百分位：别只看平均",
  audio,
  timing,
  poster: 32.4,
  Stage,
}

export default function PercentilesFilm() {
  return <FilmPlayer film={film} />
}
