import * as React from "react"
import { formatDuration } from "@/lab"
import { trace } from "@/lab/colors"
import { chainTheory, simulateChain } from "@/widgets/estimation/SeriesParallelLab"
import { YEAR_MINUTES, availabilityOf, slotTime } from "@/widgets/estimation/slots"
import { FilmPlayer } from "../../FilmPlayer"
import { M, Scene, Svg, T, World, camera, clamp01, easeInOut, enter, lerp, pulse, spring, type FilmDef, type StageProps } from "../../kit"
import timing from "./timing.json"
import audio from "./audio.mp3"

const REQ = trace.request
const ERR = trace.error
const GOOD = trace.good
const CAP = trace.capacity
const MUTED = "var(--muted-foreground)"
const FG = "var(--foreground)"

/*
 * 串联与并联, 71 s. One picture all the way through: the chain a request goes through (user → five services → out),
 * every layer with its availability under it, and under the chain a bar of how long the whole chain is down in a
 * year, one segment per layer. Nothing is replaced; every beat is the same chain doing something new.
 *
 *   one service, close up: 99.9%, the bar's first segment, 8.76 h                       ← camera close on one box
 *   → the camera pulls back while four more land one after another, each adding a segment: 17.5, 26.3, 35, 43.7 h
 *     (the first burst)
 *   → the five get their names as a request runs through them; the gateway goes down (the simulated year's first
 *     failure, day 1 02:00) and the next request dies at it
 *   → the five 99.9% lift off into 99.9% × … ≈ 99.5% (multiply); under the bar five 0.1% labels merge into 0.5%
 *     (add); a hold of about 3 s
 *   → the gateway splits into two (the split carries it); the same minute again, its twin takes the request;
 *     0.1% × 0.1%; its 99.9% turns into 99.9999% and its segment collapses
 *   → the other four split one after another (the second burst), each segment collapses: 35 → 26.3 → 17.5 → 8.8 h
 *     → 2.6 min; a hold
 *   → outlines round each layer, a request runs through the layers: (1 − 0.001²)⁵ ≈ 99.9995%
 *   → what it costs, on the same chain: twice the machines, each half full, a failover that doesn't happen
 *   → an optional dependency grows off the app layer, goes down, and the request goes by it
 *   → the rest dims to the database pair: they fail one at a time, then together → "try it below" (the only fade).
 *
 * The numbers are the lab's model (src/widgets/estimation/SeriesParallelLab.tsx): chainTheory for every
 * availability and downtime, simulateChain (the lab's seed) for which box goes down first and for the minute its
 * twin covers it.
 */

// ── the model ────────────────────────────────────────────────────────────────
const A = 0.999
const K = 5
const ONE = chainTheory(1, 1, A) // one machine: 99.9%, 8.76 h a year
const TWO = chainTheory(1, 2, A) // a layer of two: 99.9999%
const CHAIN1 = chainTheory(K, 1, A) // five in series: 99.5%, 43.7 h
const CHAIN2 = chainTheory(K, 2, A) // five layers of two: 99.9995%, 2.6 min

/** Unavailability of the layers present so far, each one machine or two. */
function chainU(layers: boolean[]) {
  return -Math.expm1(layers.reduce((s, two) => s + Math.log1p(-(two ? TWO.layerU : ONE.layerU)), 0))
}
const hoursOf = (u: number) => (u * YEAR_MINUTES) / 60
/** A year's downtime the way the lesson writes it: 8.76 小时, 43.7 小时, 2.6 分钟. */
const downText = (hours: number) => formatDuration(hours * 3600, hours >= 1 ? 3 : 2)
/** A small share with one significant digit: 0.001 → 0.1%, 0.00499 → 0.5%, 1e-6 → 0.0001%. */
const pct1 = (u: number) => `${Number((u * 100).toPrecision(1))}%`

const A1 = availabilityOf(ONE.layerU) // 99.9%
const A2 = availabilityOf(TWO.layerU) // 99.9999%

// the simulated year, with the lab's seed: its first failure with one machine per layer, and the same minute with two
const RUN1 = simulateChain(K, 1, A)
const RUN2 = simulateChain(K, 2, A)
const FIRST = RUN1.moments[0]
/** The layer that goes down first. */
const F = FIRST.down.findIndex((layer) => layer[0])
const SAME = RUN2.moments.find((m) => m.slot === FIRST.slot)
if (!SAME || !SAME.down[F][0] || SAME.down[F][1]) throw new Error("with two per layer, the same minute should take down only the same replica")
const WHEN = slotTime(FIRST.slot)
/** Where the failover goes wrong: the first minute with two per layer when one replica of another layer is down. */
const SWITCH = RUN2.moments.find((m) => m.down.some((layer, j) => j !== F && layer.filter(Boolean).length === 1))!
const SJ = SWITCH.down.findIndex((layer, j) => j !== F && layer.some(Boolean))
const SI = SWITCH.down[SJ].findIndex(Boolean)
/** The pair the last sentence looks at. */
const DB = 4

// ── the chain's frame ────────────────────────────────────────────────────────
// layers at x 22…82, 15 apart, boxes 11 × 6.4 on y 25; a pair sits 4.4 above and below. Buses 7.5 either side of
// a layer's centre, shared with the next one. The user pill at x 7, the way out at x 93. Each layer's availability
// 2.4 under its lowest box. The downtime bar at y 44 from x 16, 12 units per 0.1% of the year; its reading rides
// its right end. Formulas in the band at y 7.
const NAMES = ["网关", "鉴权", "应用", "缓存", "数据库"]
const LX = [22, 37, 52, 67, 82]
const CY = 25
const BW = 11
const BH = 6.4
const R = 4.4
const USER = { x: 7, w: 8, h: 4.6 }
const EXIT = 93
const BAR = { x: 16, y: 44, h: 2.6, unit: 12 }
const FX = [17, 30, 43, 56, 69]
const REC = { x: LX[2], y: 9.6, h: 5.4 }
const labelY = (sp: number) => CY + R * clamp01(sp) + BH / 2 + 2.4

/** Piecewise-linear clock through (t, value) knots, held at both ends. */
function knots(t: number, ks: [number, number][]) {
  if (t <= ks[0][0]) return ks[0][1]
  for (let i = 1; i < ks.length; i++) {
    const [t1, v1] = ks[i]
    const [t0, v0] = ks[i - 1]
    if (t <= t1) return lerp(v0, v1, (t - t0) / Math.max(1e-6, t1 - t0))
  }
  return ks[ks.length - 1][1]
}

/** The point a fraction f of the way along a polyline. */
function along(pts: [number, number][], f: number): [number, number] {
  const seg = pts.slice(1).map((p, i) => Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]))
  let d = clamp01(f) * seg.reduce((a, c) => a + c, 0)
  for (let i = 0; i < seg.length; i++) {
    if (d <= seg[i] || i === seg.length - 1) {
      const k = seg[i] > 0 ? Math.min(1, d / seg[i]) : 0
      return [lerp(pts[i][0], pts[i + 1][0], k), lerp(pts[i][1], pts[i + 1][1], k)]
    }
    d -= seg[i]
  }
  return pts[pts.length - 1]
}

interface Dot {
  /** (t, s): s = i + u is on the wire into layer i while u < 0.7, inside its box after; s = 5 is the wire out. */
  ks: [number, number][]
  /** Which replica the dot takes in each layer (0 the top one). */
  route: number[]
  /** When it turns red and stops. */
  dies?: number
  until: number
}

function Stage({ t, b, still }: StageProps) {
  const mv = (at: number, dur: number) => (still ? (t >= at ? 1 : 0) : easeInOut((t - at) / dur))
  const pop = (at: number, k = 1.3) => (still || t < at ? 1 : lerp(k, 1, spring(t, at)))
  const win = (from: number, to: number, fade = 0.15) => enter(t, from, 0.12) * (1 - enter(t, to, fade))

  // ── when things happen ──
  const landAt = [b.one, ...[0, 1, 2, 3].map((i) => b.five + 0.15 + i * 0.45)]
  const nameAt = [b.gw, b.auth, b.app, b.cache, b.db]
  const OTHERS = [0, 1, 2, 3, 4].filter((j) => j !== F)
  const splitAt = (j: number) => (j === F ? b.two - 0.15 : b.others + 1.0 + OTHERS.indexOf(j) * 0.45)
  const morphAt = (j: number) => (j === F ? b.six : splitAt(j) + 0.2)
  const shrinkAt = (j: number) => morphAt(j) + 0.2
  const growAt = (j: number) => (j === 0 ? b.h876 - 0.2 : landAt[j] + 0.2)
  const labAt = (j: number) => (j === 0 ? b.nines : landAt[j] + 0.1)

  const sp = (j: number) => (still ? (t >= splitAt(j) ? 1 : 0) : spring(t, splitAt(j), { freq: 1.8, damp: 0.6 }))
  const rows = (j: number) => (sp(j) <= 0.001 ? [CY] : [CY - R * sp(j), CY + R * sp(j)])
  const shrink = (j: number) => mv(shrinkAt(j), 0.4)
  const grow = (j: number) => mv(growAt(j), j === 0 ? 0.5 : 0.3)

  const cam = camera(
    t,
    [
      { t: 0, x: 26, y: 33, zoom: 1.7 },
      { t: b.five - 0.35, x: 50, y: 28.125, zoom: 1, dur: 1.1 },
    ],
    still,
  )

  // ── who is down ──
  const downs: [number, number, number, number][] = [
    [F, 0, b.broke, b.serial],
    [F, 0, b.down1, b.six - 0.4],
    [F, 1, b.both + 0.15, b.six - 0.4],
    [SJ, SI, b.failover - 0.4, b.canSkip - 0.2],
    [DB, 0, b.indep + 0.1, b.indep + 0.75],
    [DB, 1, b.indep + 0.95, b.indep + 1.6],
    [DB, 0, b.together, 1e9],
    [DB, 1, b.together, 1e9],
  ]
  const down = (j: number, i: number) => Math.max(0, ...downs.filter((d) => d[0] === j && d[1] === i).map((d) => win(d[2], d[3])))
  const chainDown = Math.max(win(b.fail - 0.3, b.serial), win(b.both + 0.3, b.six - 0.4), win(b.failover + 0.3, b.canSkip - 0.2), win(b.together + 0.1, 1e9))
  const recDown = win(b.path - 0.3, b.all)

  // ── the request dots ──
  const dots: Dot[] = [
    {
      ks: [[b.gw - 0.35, 0], [b.gw + 0.1, 0.7], [b.auth + 0.1, 1.7], [b.app + 0.1, 2.7], [b.cache + 0.1, 3.7], [b.db + 0.1, 4.7], [b.db + 0.8, 6]],
      route: [0, 0, 0, 0, 0],
      until: b.db + 0.8,
    },
    { ks: [[b.fail - 0.95, 0], [b.fail - 0.35, 0.66]], route: [0, 0, 0, 0, 0], dies: b.fail - 0.3, until: b.serial },
    {
      ks: [[b.down1 + 0.35, 0], [b.other - 0.05, 0.7], [b.other + 0.3, 1], [b.other + 1.1, 6]],
      route: [0, 1, 2, 3, 4].map((j) => (j === F ? 1 : 0)),
      until: b.other + 1.1,
    },
    { ks: [[b.between - 0.15, 0], [b.between + 1.5, 6]], route: [0, 1, 0, 1, 0], until: b.between + 1.5 },
    {
      ks: [[b.failover - 0.9, 0], [b.failover + 0.2, SJ + 0.66]],
      route: [0, 1, 2, 3, 4].map((j) => (j === SJ ? SI : 0)),
      dies: b.failover + 0.25,
      until: b.canSkip - 0.2,
    },
    { ks: [[b.path - 0.2, 0], [b.path + 1.3, 6]], route: [0, 0, 0, 0, 0], until: b.path + 1.3 },
  ]
  const yOf = (j: number, route: number[]) => {
    const ys = rows(j)
    return ys[Math.min(route[j], ys.length - 1)]
  }
  const wire = (i: number, route: number[]): [number, number][] => {
    if (i === 0) {
      const y = yOf(0, route)
      return [[USER.x + USER.w / 2, CY], [LX[0] - 7.5, CY], [LX[0] - 7.5, y], [LX[0] - BW / 2, y]]
    }
    if (i === K) {
      const y = yOf(K - 1, route)
      return [[LX[K - 1] + BW / 2, y], [LX[K - 1] + 7.5, y], [LX[K - 1] + 7.5, CY], [EXIT, CY]]
    }
    const y0 = yOf(i - 1, route)
    const y1 = yOf(i, route)
    const bx = LX[i] - 7.5
    return [[LX[i - 1] + BW / 2, y0], [bx, y0], [bx, y1], [LX[i] - BW / 2, y1]]
  }
  const hot: Record<string, number> = {}
  const dotMarks: React.ReactNode[] = []
  dots.forEach((d, n) => {
    if (t < d.ks[0][0] || t > d.until + 0.3) return
    const s = knots(t, d.ks)
    const i = Math.min(K, Math.floor(s))
    const u = s - i
    if (i < K && u >= 0.7) {
      hot[`${i}-${Math.min(d.route[i], rows(i).length - 1)}`] = 1
      return
    }
    const [x, y] = along(wire(i, d.route), i < K ? u / 0.7 : u)
    const dead = d.dies != null && t >= d.dies
    const o = enter(t, d.ks[0][0], 0.15) * (1 - enter(t, d.until, 0.25))
    dotMarks.push(<circle key={n} cx={x} cy={y} r={dead ? 0.95 : 0.85} fill={dead ? ERR : REQ} stroke="none" opacity={o} />)
  })

  // ── the downtime bar ──
  const segW = (j: number) => grow(j) * BAR.unit * (lerp(ONE.layerU, TWO.layerU, shrink(j)) / ONE.layerU)
  const present = [0, 1, 2, 3, 4].filter((j) => grow(j) > 0.5)
  const hours = hoursOf(chainU(present.map((j) => shrink(j) > 0.5)))
  const barO = enter(t, growAt(0), 0.3) * (1 - enter(t, b.all, 0.5))
  let barEnd = BAR.x
  const segs = [0, 1, 2, 3, 4].map((j) => {
    const x0 = barEnd
    const w = segW(j)
    barEnd += w
    return { x0, w }
  })
  const barTip = Math.max(barEnd, BAR.x + 0.35 * barO)
  const final = present.length === K && hours < 1
  const barPop = t >= b.min26 ? pop(b.min26, 1.35) : t >= b.h44 && t < b.serial ? pop(b.h44, 1.3) : 1

  // the under-bar sum: five 0.1% labels, merged into 0.5%
  const addO = (j: number) => enter(t, b.add + 0.1 + j * 0.12, 0.2)
  const merge = mv(b.sum - 0.3, 0.35)
  const sumO = enter(t, b.sum - 0.05, 0.2) * (1 - enter(t, b.two, 0.4))

  // ── the formulas in the top band ──
  const lift = (j: number) => mv(b.mult - 0.1 + j * 0.08, 0.7)
  const seriesO = (1 - enter(t, b.two - 0.2, 0.4)) * (t >= b.mult - 0.1 ? 1 : 0)
  const squareO = enter(t, b.sq - 0.1, 0.3) * (1 - enter(t, b.others, 0.4))
  const ruleO = enter(t, b.within - 0.1, 0.3) * (1 - enter(t, b.price, 0.4))

  // ── the cost and the caveat ──
  const costO = 1 - enter(t, b.canSkip - 0.2, 0.3)
  const fill = (j: number) => mv(b.spare + j * 0.06, 0.5) * costO
  const recO = enter(t, b.canSkip + 0.2, 0.2) * (1 - enter(t, b.all, 0.4))
  const focus = mv(b.all, 0.6)
  const dim = (j: number) => (j === DB ? 1 : lerp(1, 0.28, focus))
  const outro = enter(t, b.outro - 0.1, 0.6)
  const pathHi = pulse(t, b.path - 0.2, 1.8)

  // ── the wires ──
  const linkAt = (i: number) => (i === 0 || i === K ? b.gw - 0.5 : landAt[i] - 0.3)
  const links: React.ReactNode[] = []
  for (let i = 0; i <= K; i++) {
    const p = still ? (t >= linkAt(i) ? 1 : 0) : clamp01((t - linkAt(i)) / 0.3)
    if (p <= 0) continue
    const bx = i === 0 ? LX[0] - 7.5 : i === K ? LX[K - 1] + 7.5 : LX[i] - 7.5
    const lx = i === 0 ? USER.x + USER.w / 2 : LX[i - 1] + BW / 2
    const rx = i === K ? EXIT : LX[i] - BW / 2
    const left = i === 0 ? [CY] : rows(i - 1)
    const right = i === K ? [CY] : rows(i)
    const ys = [...left, ...right]
    const lo = Math.min(...ys)
    const hi = Math.max(...ys)
    const edge = i === 0 || i === K
    const red = edge && chainDown > 0.5
    const color = red ? ERR : pathHi > 0.05 ? REQ : MUTED
    const width = 0.3 + 0.18 * pathHi
    const o = i === 0 || i === K ? 1 : Math.min(dim(i - 1), dim(i))
    if (p < 1) {
      links.push(<path key={i} d={`M${lx} ${CY}H${lx + (rx - lx) * p}`} stroke={color} strokeWidth={width} opacity={o} />)
      continue
    }
    const d = [...left.map((y) => `M${lx} ${y}H${bx}`), ...right.map((y) => `M${bx} ${y}H${rx}`), hi - lo > 0.01 ? `M${bx} ${lo}V${hi}` : ""].join("")
    links.push(<path key={i} d={d} stroke={color} strokeWidth={width} strokeDasharray={red ? "0.8 0.6" : undefined} opacity={o} />)
  }

  // ── the boxes ──
  const boxes: React.ReactNode[] = []
  const names: React.ReactNode[] = []
  for (let j = 0; j < K; j++) {
    const o = enter(t, landAt[j] - 0.05, 0.15) * dim(j)
    if (o <= 0.001) continue
    const s = still || t < landAt[j] ? 1 : lerp(0.6, 1, spring(t, landAt[j]))
    const nameO = enter(t, nameAt[j] - 0.05, 0.25)
    // the copy comes out from under the original: drawn first, its name only once the two have moved apart
    const apart = still ? 1 : clamp01((sp(j) - 0.65) / 0.3)
    const ys = rows(j)
    ;[...ys.keys()].reverse().forEach((i) => {
      const y = ys[i]
      const dn = down(j, i)
      const isHot = hot[`${j}-${i}`] ?? 0
      const twin = j === F && i === 1 ? pulse(t, b.other - 0.1, 0.9) : 0
      const doubled = i === 1 ? pulse(t, b.double + 0.1 + j * 0.09, 0.6) * costO : 0
      const stroke = dn > 0.5 ? ERR : twin > 0.2 ? GOOD : isHot ? REQ : doubled > 0.2 ? CAP : FG
      const w = fill(j) * 0.45 * BW
      boxes.push(
        <g key={`${j}-${i}`} opacity={o} transform={`translate(${LX[j]} ${y}) scale(${s})`}>
          <rect x={-BW / 2} y={-BH / 2} width={BW} height={BH} rx={1} fill="var(--background)" stroke={stroke} strokeWidth={0.3 + 0.2 * Math.max(isHot, twin, doubled)} />
          {dn > 0.01 && <rect x={-BW / 2} y={-BH / 2} width={BW} height={BH} rx={1} fill={ERR} stroke="none" opacity={0.12 * dn} />}
          {w > 0.05 && <rect x={-BW / 2 + 0.35} y={-BH / 2 + 0.35} width={w} height={BH - 0.7} rx={0.6} fill={CAP} stroke="none" opacity={0.22} />}
          {nameO < 1 && <path d="M-3 -1H3M-3 1H3" stroke={MUTED} strokeWidth={0.28} opacity={1 - nameO} />}
          {dn > 0.01 && (
            <g opacity={dn} transform={`translate(${BW / 2 - 0.3} ${-BH / 2 + 0.3})`}>
              <circle r={1.3} fill={ERR} stroke="none" />
              <path d="M-0.55 -0.55L0.55 0.55M0.55 -0.55L-0.55 0.55" stroke="var(--background)" strokeWidth={0.32} />
            </g>
          )}
        </g>,
      )
      if (nameO > 0.001)
        names.push(
          <T key={`${j}-${i}`} x={LX[j]} y={y} size={2.4} weight={500} color={dn > 0.5 ? ERR : FG} o={o * nameO * (i === 1 ? apart : 1)} scale={s * (i === 0 ? pop(nameAt[j], 1.2) : 1)}>
            {NAMES[j]}
          </T>,
        )
    })
  }

  // each layer's availability, under it
  const avail = [0, 1, 2, 3, 4].map((j) => {
    const morphed = t >= morphAt(j)
    const big = j === F ? lerp(1, 1.25, mv(b.six, 0.3)) * lerp(1, 1 / 1.25, mv(b.others + 0.6, 0.5)) : 1
    const struck = j === DB && t >= b.together + 0.3
    return (
      <T
        key={j}
        x={LX[j]}
        y={labelY(sp(j))}
        size={2.4}
        weight={morphed ? 600 : 500}
        color={struck ? ERR : morphed ? GOOD : MUTED}
        o={enter(t, labAt(j), 0.25) * dim(j)}
        scale={big * pop(labAt(j)) * (morphed ? pop(morphAt(j), j === F ? 1.35 : 1.12) : 1)}
        className="tabular"
      >
        <span style={{ textShadow: j === F && t < b.six ? glow(pulse(t, b.three - 0.1, 0.9)) : undefined, textDecoration: struck ? "line-through" : undefined }}>{morphed ? A2 : A1}</span>
      </T>
    )
  })

  return (
    <>
      <Scene o={1 - 0.88 * outro}>
        <World cam={cam}>
          <Svg>
            {/* the downtime bar, one segment per layer */}
            <g opacity={barO} stroke="none">
              {segs.map(({ x0, w }, j) => w > 0.01 && <rect key={j} x={x0} y={BAR.y - BAR.h / 2} width={Math.max(0.02, w - 0.25)} height={BAR.h} rx={0.4} fill={ERR} />)}
              {barTip > barEnd + 0.01 && <rect x={BAR.x} y={BAR.y - BAR.h / 2} width={barTip - BAR.x} height={BAR.h} rx={0.15} fill={final ? GOOD : ERR} />}
            </g>
            {links}
            {/* the user and the way out */}
            <g opacity={enter(t, b.gw - 0.5, 0.2)}>
              <rect x={USER.x - USER.w / 2} y={CY - USER.h / 2} width={USER.w} height={USER.h} rx={USER.h / 2} fill="var(--background)" stroke={FG} strokeWidth={0.3} />
              <path d={`M${EXIT - 1.2} ${CY - 0.9}L${EXIT} ${CY}L${EXIT - 1.2} ${CY + 0.9}`} stroke={chainDown > 0.5 ? ERR : MUTED} strokeWidth={0.3} />
            </g>
            {/* an optional dependency, off the app layer */}
            {recO > 0.001 && (
              <g opacity={recO}>
                <path d={`M${REC.x} ${REC.y + REC.h / 2}V${rows(2)[0] - BH / 2}`} stroke={MUTED} strokeWidth={0.3} strokeDasharray="0.7 0.6" opacity={1 - 0.5 * recDown} />
                <g transform={`translate(${REC.x} ${REC.y}) scale(${still ? 1 : lerp(0.6, 1, spring(t, b.canSkip + 0.2))})`}>
                  <rect x={-BW / 2} y={-REC.h / 2} width={BW} height={REC.h} rx={1} fill="var(--background)" stroke={recDown > 0.5 ? ERR : FG} strokeWidth={0.3} strokeDasharray="0.9 0.6" />
                  {recDown > 0.01 && (
                    <g opacity={recDown} transform={`translate(${BW / 2 - 0.3} ${-REC.h / 2 + 0.3})`}>
                      <circle r={1.3} fill={ERR} stroke="none" />
                      <path d="M-0.55 -0.55L0.55 0.55M0.55 -0.55L-0.55 0.55" stroke="var(--background)" strokeWidth={0.32} />
                    </g>
                  )}
                </g>
              </g>
            )}
            {boxes}
            {/* outlines round each layer: inside it, parallel */}
            {[0, 1, 2, 3, 4].map((j) => {
              const p = still ? (t >= b.within ? 1 : 0) : clamp01((t - (b.within + j * 0.12)) / 0.4)
              const o = ruleO
              if (p <= 0 || o <= 0.001) return null
              const x0 = LX[j] - BW / 2 - 0.9
              const y0 = CY - R - BH / 2 - 0.9
              const w = BW + 1.8
              const h = 2 * R + BH + 1.8
              return <rect key={j} x={x0} y={y0} width={w} height={h} rx={1.6} stroke={GOOD} strokeWidth={0.22} strokeDasharray="0.8 0.6" opacity={o * p} />
            })}
            {/* the database pair, taken down together */}
            {t >= b.together && (
              <rect
                x={LX[DB] - BW / 2 - 0.9}
                y={CY - R - BH / 2 - 0.9}
                width={BW + 1.8}
                height={2 * R + BH + 1.8}
                rx={1.6}
                stroke={ERR}
                strokeWidth={0.3}
                strokeDasharray="0.8 0.6"
                opacity={enter(t, b.together, 0.2)}
              />
            )}
            {dotMarks}
          </Svg>

          {names}
          {avail}
          <T x={USER.x} y={CY} size={2.4} weight={500} o={enter(t, b.gw - 0.5, 0.25)}>
            用户
          </T>
          <T x={USER.x} y={CY + 5.2} size={2.6} weight={600} color={ERR} o={win(b.fail, b.serial, 0.3)}>
            失败
          </T>
          {/* the simulated minute */}
          <T
            x={LX[F]}
            y={rows(F)[0] - BH / 2 - 3}
            size={2.4}
            color={MUTED}
            o={Math.max(win(b.broke, b.serial, 0.3), win(b.down1, b.both - 0.1, 0.3))}
            className="tabular"
          >
            {WHEN}
          </T>
          <T x={LX[SJ]} y={labelY(1) + 4.2} size={2.6} weight={600} color={ERR} o={enter(t, b.ffail - 0.1) * costO}>
            切换失败
          </T>
          <T x={REC.x} y={REC.y} size={2.4} weight={500} color={recDown > 0.5 ? ERR : FG} o={recO * enter(t, b.rec - 0.05, 0.25)}>
            推荐
          </T>
          <T x={REC.x + BW / 2 + 1.6} y={REC.y} size={2.4} anchor="start" color={MUTED} o={recO * enter(t, b.canSkip + 0.4)}>
            可选<span style={{ opacity: enter(t, b.path + 0.3) }}>：超时就跳过</span>
          </T>
          <T x={LX[DB]} y={CY - R - BH / 2 - 3.2} size={2.6} weight={600} o={enter(t, b.indep - 0.15) * (1 - outro)}>
            前提：各坏各的
          </T>
          <T x={LX[DB]} y={labelY(1) + 4.2} size={2.6} weight={600} color={ERR} o={enter(t, b.together + 0.2)}>
            一起坏：这一层全停
          </T>
          <T x={LX[DB]} y={labelY(1) + 8.4} size={2.4} color={MUTED} o={enter(t, b.next)}>
            下一课：相关故障
          </T>

          {/* the bar's labels */}
          <T x={BAR.x - 1.4} y={BAR.y} size={2.4} anchor="end" color={MUTED} o={barO}>
            一年停机
          </T>
          <T x={barTip + 1.4} y={BAR.y} size={3.4} anchor="start" weight={600} color={final ? GOOD : ERR} o={barO * enter(t, b.h876 + 0.1, 0.25)} scale={barPop} className="tabular">
            {downText(hours)}
          </T>
          {[0, 1, 2, 3, 4].map((j) => {
            const cx = BAR.x + BAR.unit * (j + 0.5)
            const mid = BAR.x + BAR.unit * 2.5
            return (
              <React.Fragment key={j}>
                <T
                  x={lerp(cx, mid, merge)}
                  y={BAR.y + 4.4}
                  size={2.4}
                  weight={500}
                  color={ERR}
                  o={addO(j) * (1 - merge) * barO}
                  className="tabular"
                >
                  <span style={{ textShadow: glow(pulse(t, b.each + j * 0.1, 0.6)) }}>{pct1(ONE.layerU)}</span>
                </T>
                {j > 0 && (
                  <T x={lerp(BAR.x + BAR.unit * j, mid, merge)} y={BAR.y + 4.4} size={2.4} color={MUTED} o={addO(j) * (1 - merge) * barO}>
                    <M>+</M>
                  </T>
                )}
              </React.Fragment>
            )
          })}
          <T x={BAR.x + BAR.unit * 2.5} y={BAR.y + 4.6} size={3.4} weight={600} color={ERR} o={sumO} scale={pop(b.sum, 1.4)} className="tabular">
            ≈ {pct1(CHAIN1.totalU)}
          </T>
        </World>

        {/* series: the five availabilities lift off and multiply */}
        {seriesO > 0.001 &&
          [0, 1, 2, 3, 4].map((j) => {
            const f = lift(j)
            return (
              <T key={j} x={lerp(LX[j], FX[j], f)} y={lerp(labelY(0), 7, f)} size={lerp(2.6, 3, f)} weight={500} color={f > 0.5 ? FG : MUTED} o={seriesO} className="tabular">
                {A1}
              </T>
            )
          })}
        {[1, 2, 3, 4].map((j) => (
          <T key={j} x={(FX[j - 1] + FX[j]) / 2} y={7} size={3} color={MUTED} o={seriesO * enter(t, b.mult + 0.55, 0.25)}>
            <M>×</M>
          </T>
        ))}
        <T x={75.5} y={7} size={3} color={MUTED} o={seriesO * enter(t, b.mult + 0.8, 0.25)}>
          <M>≈</M>
        </T>
        <T x={78} y={7} size={3.6} anchor="start" weight={600} color={ERR} o={seriesO * enter(t, b.mult + 0.9, 0.2)} scale={pop(b.mult + 0.9)} className="tabular">
          {availabilityOf(CHAIN1.totalU)}
        </T>

        {/* parallel: both at once */}
        <T x={6} y={7} size={3.4} anchor="start" weight={500} o={squareO} className="tabular">
          {pct1(ONE.layerU)}
          <span style={{ opacity: enter(t, b.sq + 0.6, 0.25) }}>
            {" "}
            <M>×</M> {pct1(ONE.layerU)}
          </span>
          <span style={{ opacity: enter(t, b.sq + 1.4, 0.25) }}>
            {" "}
            <M>=</M>{" "}
            <span className="inline-block font-semibold" style={{ color: GOOD, transform: `scale(${pop(b.sq + 1.4)})`, transformOrigin: "left center" }}>
              {pct1(TWO.layerU)}
            </span>
          </span>
        </T>
        <T x={6} y={11.6} size={2.4} anchor="start" color={MUTED} o={squareO * enter(t, b.both)}>
          两台同时坏
        </T>

        {/* the rule: each layer in parallel, the layers in series */}
        <T x={50} y={7} size={3.6} o={ruleO} className="tabular">
          <M>
            <span style={{ opacity: enter(t, b.between - 0.1, 0.3) }}>(</span>1 − 0.001<sup>2</sup>
            <span style={{ opacity: enter(t, b.between - 0.1, 0.3) }}>
              )<sup>5</sup>
            </span>
            <span style={{ opacity: enter(t, b.between + 0.7, 0.25) }}>
              {" "}
              ≈{" "}
              <span className="inline-block font-semibold" style={{ color: GOOD, transform: `scale(${pop(b.between + 0.7)})`, transformOrigin: "left center" }}>
                {availabilityOf(CHAIN2.totalU)}
              </span>
            </span>
          </M>
        </T>

        {/* what it costs */}
        <T x={50} y={7} size={3} o={enter(t, b.double - 0.1) * costO} className="tabular">
          机器 5 台 <M>→</M>{" "}
          <span className="inline-block font-semibold" style={{ color: CAP, opacity: enter(t, b.double + 0.45, 0.2), transform: `scale(${pop(b.double + 0.45)})` }}>
            10 台
          </span>
        </T>
        <T x={50} y={11.4} size={2.6} color={CAP} o={enter(t, b.spare + 0.3) * costO} className="tabular">
          每台跑 50% 以下
        </T>
      </Scene>

      <Scene o={outro}>
        <T x={50} y={24} size={6} weight={600} dy={still ? 0 : (1 - enter(t, b.outro, 0.5)) * 1.6}>
          动手试试
        </T>
        <T x={50} y={32.5} size={2.8} color={MUTED} o={enter(t, b.drag)} className="tabular">
          把「每层几台」从 1 台拖到 2 台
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

const glow = (g: number) => (g > 0.01 ? `0 0 ${0.6 * g}em currentColor` : undefined)

export const film: FilmDef = {
  title: "串联与并联",
  audio,
  timing,
  poster: 23.2,
  Stage,
}

export default function SeriesParallelFilm() {
  return <FilmPlayer film={film} />
}
