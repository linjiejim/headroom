import * as React from "react"
import { trace } from "@/lab/colors"
import { correlatedTheory } from "@/widgets/estimation/CorrelatedLab"
import { YEAR_SECONDS, availabilityOf, downtime, eventSlots, replicaSeed, share } from "@/widgets/estimation/slots"
import { FilmPlayer } from "../../FilmPlayer"
import { M, Scene, Svg, T, V, clamp01, easeInOut, enter, lerp, pulse, span, spring, type FilmDef, type StageProps } from "../../kit"
import timing from "./timing.json"
import audio from "./audio.mp3"

const ERR = trace.error
const CAP = trace.capacity
const GOOD = trace.good
const THEORY = trace.theory
const MUTED = "var(--muted-foreground)"

/*
 * 相关故障吃掉冗余, 73 s. The three replicas are on screen from the first second to the last: boxes, then the
 * heads of three timelines, then a column that counts replicas beside the curve.
 *
 *   three 99% boxes, big in the middle; on 各坏各的 they move to the left edge (挪位) → 99.9999%, 31.5 s a year
 *   → the three go red together; 0.3 s later the last three nines fall off: 99.9%, 8.77 h       ← cause, then effect
 *   → a timeline grows out of each box (the boxes carry it); a sweep runs: red blocks rarely line up, two at once,
 *     the third holds, the service row stays green
 *   → a cause drops onto the sweep (同一路电, 同一版配置) and 0.3 s later all three rows go red at that column
 *   → the formula assembles over the timeline, its two terms pointing at the two kinds of red (the timeline stays)
 *   → the rows fold back into the boxes and the boxes shrink into a column (挪位); axes draw beside it
 *   → adding replicas: six grey dots drop one after another, a box popping into the column with each (连发)
 *   → with β = 10% the red dots stop at the third and slide sideways along the floor; the floor βu lands: a hold of
 *     about 4 s with nothing new (定住)
 *   → the y axis zooms in on the floor (a push-in: the grey has gone below); the replicas split into zones and
 *     0.3 s later the floor drops to β = 3%, the red dots following it; costs appear next to the two levers
 *   → full fade to "try it below" (the only one).
 *
 * The numbers are the lab's model (src/widgets/estimation/CorrelatedLab.tsx, correlatedTheory):
 *   U = βu + (1 − βu)·((1 − β)u)ⁿ, a = 99%, β = 10% (the lesson's example), then 3% (the lab's 跨可用区).
 * The timeline's red blocks come from the lab's own slot generator (eventSlots / replicaSeed in slots.ts), but
 * with each slot's failure chance raised to 9% so a minute-scale picture has something to show; it carries no
 * numbers. The seed is searched so the picture says what the narration says (see below).
 */

const B = timing.beats as Record<string, number>

// ── the model ────────────────────────────────────────────────────────────────
const A = 0.99
const U1 = 1 - A
const BETA = 0.1
const BETA_ZONES = 0.03
const indep = (n: number) => U1 ** n * YEAR_SECONDS
const corr = (n: number, beta: number) => correlatedTheory(n, A, beta).U * YEAR_SECONDS
const floorOf = (beta: number) => correlatedTheory(1, A, beta).floor * YEAR_SECONDS

// the hook: 99.9999% loses its last three nines
const SIX = availabilityOf(U1 ** 3)
const THREE = availabilityOf(correlatedTheory(3, A, BETA).U)
const KEEP = THREE.slice(0, -1)
const LOST = SIX.slice(KEEP.length, -1)
if (!SIX.startsWith(KEEP) || !SIX.endsWith("%") || !/^9+$/.test(LOST)) throw new Error(`hook: ${SIX} → ${THREE}`)
const SIX_DOWN = downtime(indep(3))
const THREE_DOWN = downtime(corr(3, BETA))
const SAVED_MIN = Math.round((corr(2, BETA) - corr(3, BETA)) / 60)

// ── the timeline ─────────────────────────────────────────────────────────────
// Boxes: centre x 11.5, 15 × 7.2, at the rows' heights. Rows from x 21 to 95, one unit per slot; the service row
// under them. The sweep runs across while the narration says 各坏各的 … 一起倒.
const BOX = { cx: 11.5, w: 15, h: 7.2 }
const ROW_Y = [14, 24, 34]
/** Where the three boxes are introduced, before they move to the left edge. */
const INTRO_Y = [15, 27.5, 40]
const SYS_Y = 45
const ROW_H = 5
const LX0 = 21
const LX1 = 95
const SLOTS = LX1 - LX0
const P_DRAW = 0.09
const SW0 = B.lanes + 0.45
const SW1 = B.fall - 0.3
const sweepAt = (t: number) => LX0 + clamp01((t - SW0) / (SW1 - SW0)) * SLOTS
const slotAt = (t: number) => Math.floor(sweepAt(t) - LX0)
const timeOfSlot = (s: number) => SW0 + (s / SLOTS) * (SW1 - SW0)
/** When each common cause takes all three down: 0.3 s after its tag drops. */
const HITS = [B.power + 0.3, B.config + 0.3]
const COMMON = HITS.map(slotAt)
const COMMON_W = 2

/**
 * The first seed whose three independent rows say what the narration says: never all three down at once; exactly
 * one slot with two down while the narration says 很少同时 … 总有一台, with the third row clearly up around it; no
 * independent failure near the two common columns, so they read as one event each; something on every row before
 * the first cause and after the second.
 */
const { own: OWN, near: NEAR } = (() => {
  const nearFrom = slotAt(B.rarely - 0.2)
  const nearTo = slotAt(B.holds - 0.2)
  for (let seed = 1; seed < 20000; seed++) {
    const own = [1, 2, 3].map((i) => Array.from(eventSlots(P_DRAW, SLOTS, replicaSeed(seed, 0, i))))
    const count = new Array(SLOTS).fill(0)
    for (const row of own) for (const s of row) count[s]++
    if (count.some((c) => c >= 3)) continue
    const doubles = count.flatMap((c, s) => (c === 2 ? [s] : []))
    if (doubles.filter((s) => s < COMMON[0]).length !== 1) continue
    const near = doubles[0]
    if (near < nearFrom || near > nearTo) continue
    const up = own.findIndex((row) => !row.includes(near))
    if (own[up].some((s) => Math.abs(s - near) <= 2)) continue
    if (own.some((row) => row.some((s) => COMMON.some((c) => s >= c - 1 && s <= c + COMMON_W)))) continue
    if (own.some((row) => row.filter((s) => s < COMMON[0] - 1).length < 2 || !row.some((s) => s > COMMON[1] + COMMON_W))) continue
    return { own, near }
  }
  throw new Error("no seed")
})()

/** Runs of consecutive down slots: [first, end). */
function runs(slots: number[]): [number, number][] {
  const out: [number, number][] = []
  for (const s of [...slots].sort((a, b) => a - b)) {
    const last = out[out.length - 1]
    if (last && last[1] === s) last[1] = s + 1
    else out.push([s, s + 1])
  }
  return out
}
const OWN_RUNS = OWN.map(runs)

// ── the chart ────────────────────────────────────────────────────────────────
// Replicas 1–6 at x 36 … 93; downtime a year on a log scale from 1e6 s at y 14 down to 10^lo s at y 46, lo going
// from −4 to 3 when the axis zooms in on the floor.
const CX = 30
const CY = 46
const CTOP = 14
const HI = 6
const nx = (n: number) => 36 + (n - 1) * 11.4
const yOf = (sec: number, lo: number) => CY - ((Math.log10(sec) - lo) / (HI - lo)) * (CY - CTOP)
const NS = [1, 2, 3, 4, 5, 6]
const TICKS: [number, string][] = [
  [86_400, "1 天"],
  [3600, "1 小时"],
  [60, "1 分钟"],
  [1, "1 秒"],
  [1e-3, "1 毫秒"],
]

// the small boxes in the column beside the chart
const COL = { cx: 8, w: 9, h: 4.2, y0: 14, step: 6.2 }

function Stage({ t, b, still }: StageProps) {
  const mv = (at: number, dur = 0.8) => (still ? (t >= at ? 1 : 0) : easeInOut((t - at) / dur))
  const outro = enter(t, b.outro - 0.1, 0.6)

  return (
    <>
      <Scene o={1 - 0.9 * outro}>
        <Hook t={t} b={b} still={still} />
        <Timeline t={t} b={b} still={still} mv={mv} />
        <Replicas t={t} b={b} still={still} mv={mv} />
        <Formula t={t} b={b} still={still} />
        <Chart t={t} b={b} still={still} mv={mv} />
        <Levers t={t} b={b} />
      </Scene>

      <Scene o={outro}>
        <T x={50} y={24} size={6} weight={600} dy={still ? 0 : (1 - enter(t, b.outro, 0.5)) * 1.6}>
          动手试试
        </T>
        <T x={50} y={32.5} size={2.8} color={MUTED} o={enter(t, b.drag)}>
          先拖「一起坏的占多少 <V>β</V>」，再加副本数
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

type Part = Pick<StageProps, "t" | "b" | "still">
type Moving = Part & { mv: (at: number, dur?: number) => number }

/** The bursts the column counts with: one grey dot (and one replica) every 0.33 s. */
const burstAt = (b: Record<string, number>, n: number) => b.add + 0.1 + (n - 1) * 0.33
/** The red dots: the first two as the line starts, the third on 第三台, the rest sliding along the floor. */
const redAt = (b: Record<string, number>, n: number) => (n === 1 ? b.flat + 0.2 : n === 2 ? b.flat + 0.75 : n === 3 ? b.third : b.levels + (n - 4) * 0.18)
/** When the floor starts to drop: 0.3 s after 跨可用区. */
const dropAt = (b: Record<string, number>) => b.zones + 0.3

/** Three boxes: the hook's replicas, then the heads of the timeline's rows, then a column that counts replicas. */
function Replicas({ t, b, still, mv }: Moving) {
  // big and centred while they are introduced, then to the left edge as the number arrives
  const side = mv(b.indep - 0.3, 0.8)
  const head = (k: number) => ({
    cx: lerp(50, BOX.cx, side),
    cy: lerp(INTRO_Y[k], ROW_Y[k], side),
    w: lerp(22, BOX.w, side),
    h: lerp(9.6, BOX.h, side),
    s: lerp(1.3, 1, side),
  })
  const toCol = mv(b.indepCurve + 0.15, 0.8)
  const flash = span(t, b.together, b.together + 1.3, 0.12, 0.5)
  // the replicas move into zones of their own on 跨可用区; the floor answers 0.3 s later
  const zones = still ? enter(t, b.zones) : spring(t, b.zones)
  const zoneO = enter(t, b.zones, 0.25) * (1 + 0.6 * pulse(t, b.apart, 0.9))
  return (
    <>
      <Svg>
        {[0, 1, 2, 3, 4, 5].map((k) => {
          const big = k < 3 ? head(k) : { cx: COL.cx, cy: COL.y0 + k * COL.step, w: COL.w, h: COL.h }
          const small = { cx: COL.cx, cy: COL.y0 + k * COL.step, w: COL.w, h: COL.h }
          const g = k < 3 ? toCol : 1
          const cx = lerp(big.cx, small.cx, g)
          const cy = lerp(big.cy, small.cy, g)
          const w = lerp(big.w, small.w, g)
          const h = lerp(big.h, small.h, g)
          const s = boxScale(t, b, k, still)
          if (s <= 0.001) return null
          const o = boxOpacity(t, b, k, toCol)
          const red = k < 3 ? flash : 0
          const canary = k === 0 ? pulse(t, b.canary + 0.15, 1.1) : 0
          return (
            <g key={k} transform={`translate(${cx} ${cy}) scale(${s}) translate(${-cx} ${-cy})`} opacity={o}>
              <rect x={cx - w / 2} y={cy - h / 2} width={w} height={h} rx={lerp(1, 0.7, g)} fill="var(--background)" strokeWidth={0.3} />
              {red + canary > 0.01 && <rect x={cx - w / 2} y={cy - h / 2} width={w} height={h} rx={lerp(1, 0.7, g)} fill={ERR} stroke={ERR} strokeWidth={0.3} opacity={Math.min(1, red + canary) * 0.85} />}
              {k < 3 && zoneO > 0.01 && (
                <rect
                  x={cx - w / 2 - 0.9 * zones}
                  y={cy - h / 2 - 0.7 * zones}
                  width={w + 1.8 * zones}
                  height={h + 1.4 * zones}
                  rx={1}
                  stroke={GOOD}
                  strokeWidth={0.25}
                  strokeDasharray="0.7 0.5"
                  opacity={Math.min(1, zoneO)}
                />
              )}
            </g>
          )
        })}
      </Svg>
      {[0, 1, 2].map((k) => {
        const hd = head(k)
        const cy = lerp(hd.cy, COL.y0 + k * COL.step, toCol)
        const cx = lerp(hd.cx, COL.cx, toCol)
        const s = boxScale(t, b, k, still) * hd.s
        const o = boxOpacity(t, b, k, toCol)
        const big = 1 - enter(t, b.indepCurve + 0.15, 0.35)
        return (
          <React.Fragment key={k}>
            <T x={cx} y={cy - 1.6 * hd.s} size={2.4} scale={s} o={o * big}>
              副本 {String.fromCharCode(65 + k)}
            </T>
            <T x={cx} y={cy + 1.6 * hd.s} size={2.4} weight={600} scale={s} o={o * big * enter(t, b.each + k * 0.12, 0.3)} className="tabular">
              <M>99%</M>
            </T>
          </React.Fragment>
        )
      })}
      {[0, 1, 2, 3, 4, 5].map((k) => (
        <T key={k} x={k < 3 ? lerp(BOX.cx, COL.cx, toCol) : COL.cx} y={k < 3 ? lerp(ROW_Y[k], COL.y0 + k * COL.step, toCol) : COL.y0 + k * COL.step} size={2.4} weight={600} scale={boxScale(t, b, k, still)} o={boxOpacity(t, b, k, toCol) * enter(t, b.indepCurve + 0.35, 0.35)}>
          {String.fromCharCode(65 + k)}
        </T>
      ))}
    </>
  )
}

function boxScale(t: number, b: Record<string, number>, k: number, still: boolean) {
  const at = k < 3 ? 0.45 + k * 0.2 : burstAt(b, k + 1)
  if (t < at) return 0
  return still ? 1 : spring(t, at)
}

function boxOpacity(t: number, b: Record<string, number>, k: number, toCol: number) {
  // B and C wait dimmed in the column until their dot lands; D, E, F dim when adding more stops helping
  if (k === 1 || k === 2) return t >= burstAt(b, k + 1) ? 1 : lerp(1, 0.3, toCol)
  if (k >= 3) return 1 - 0.7 * enter(t, b.noUse, 0.4)
  return 1
}

/** 99.9999% and 31.5 s a year; the three go red together and the last three nines fall off. */
function Hook({ t, b, still }: Part) {
  const out = 1 - enter(t, b.lanes - 0.5, 0.4)
  if (out <= 0.001) return null
  const fall0 = b.together + 0.3
  const collapse = still ? (t >= fall0 + 0.6 ? 1 : 0) : easeInOut((t - (fall0 + 0.6)) / 0.45)
  const lost = t >= b.three9 - 0.3
  const popAt = b.three9
  const pop = still || t < popAt ? 1 : lerp(1.2, 1, spring(t, popAt))
  const bracket = enter(t, b.together - 0.05, 0.2)
  return (
    <>
      <Svg>
        <g opacity={bracket * out} stroke={CAP} strokeWidth={0.4}>
          <path d={`M20.4 ${ROW_Y[0] - 3.6} h0.9 V${ROW_Y[2] + 3.6} h-0.9`} />
        </g>
      </Svg>
      <T x={42} y={14.5} size={2.8} anchor="start" color={MUTED} o={enter(t, b.indep) * (1 - enter(t, b.tenth - 0.1, 0.3)) * out}>
        各坏各的
      </T>
      <T x={42} y={14.5} size={2.8} anchor="start" weight={600} color={CAP} o={enter(t, b.tenth) * out}>
        一成故障一起坏
      </T>
      <T x={42} y={24.5} size={7.5} anchor="start" weight={600} color={lost ? ERR : undefined} o={enter(t, b.six - 0.1, 0.35) * out} className="tabular">
        <span style={{ display: "inline-block", transform: `scale(${pop})`, transformOrigin: "left center" }}>
          <M>
            {KEEP}
            {LOST.split("").map((d, i) => {
              const f = still ? (t >= fall0 ? 1 : 0) : clamp01((t - fall0 - i * 0.08) / 0.7)
              return (
                <span key={i} style={{ display: "inline-block", width: `${0.5 * (1 - collapse)}em` }}>
                  <span style={{ display: "inline-block", color: f > 0 ? ERR : undefined, opacity: 1 - f, transform: `translateY(${2.4 * f * f}em) rotate(${(i - 1) * 18 * f}deg)` }}>{d}</span>
                </span>
              )
            })}
            %
          </M>
        </span>
      </T>
      <T x={42} y={33.5} size={3} anchor="start" color={MUTED} o={enter(t, b.sec) * (1 - enter(t, b.hours - 0.25, 0.25)) * out} className="tabular">
        一年停 <M>{SIX_DOWN}</M>
      </T>
      <T x={42} y={33.5} size={3.2} anchor="start" weight={600} color={ERR} o={enter(t, b.hours, 0.3) * out} className="tabular">
        <span style={{ display: "inline-block", transform: `scale(${still || t < b.hours ? 1 : lerp(1.2, 1, spring(t, b.hours))})`, transformOrigin: "left center" }}>
          一年停 <M>{THREE_DOWN}</M>
        </span>
      </T>
    </>
  )
}

/** Three rows of red blocks under a sweep, the service row under them; two causes drop and take all three down. */
function Timeline({ t, b, still, mv }: Moving) {
  const grow = mv(b.lanes - 0.4, 0.8)
  const retract = mv(b.indepCurve - 0.35, 0.7)
  if (grow <= 0.001 || retract >= 0.999) return null
  const right = lerp(lerp(LX0, LX1, grow), LX0, retract)
  const sweep = Math.min(sweepAt(t), right)
  const clip = (x0: number, x1v: number) => Math.max(0, Math.min(x1v, right) - x0)
  const hit = HITS.map((h) => (t < h ? 0 : still ? 1 : spring(t, h, { freq: 3 })))
  const sysHit = HITS.map((h) => (t < h + 0.1 ? 0 : still ? 1 : spring(t, h + 0.1, { freq: 3 })))
  const nearT = timeOfSlot(NEAR + 1)
  const nearO = enter(t, nearT, 0.3) * (1 - enter(t, b.power - 0.4, 0.4))
  const up = OWN.findIndex((row) => !row.includes(NEAR))
  // the model line: first the common columns, then the independent blocks
  const commonLit = enter(t, b.commonTerm, 0.3) * (1 - enter(t, b.ownTerm, 0.3))
  const ownLit = enter(t, b.ownTerm, 0.3)
  const ownO = 1 - 0.65 * commonLit
  const commonO = 1 - 0.65 * ownLit
  const textO = 1 - enter(t, b.indepCurve - 0.4, 0.3)
  const cx = (k: number) => LX0 + COMMON[k] + COMMON_W / 2
  const tagO = (k: number) => enter(t, k === 0 ? b.power : b.config, 0.3) * (1 - enter(t, b.model - 0.4, 0.4))
  const lineO = (k: number) => Math.max(tagO(k), enter(t, k === 0 ? b.power : b.config, 0.3) * 0.45) * textO
  return (
    <>
      <Svg>
        {ROW_Y.map((y, i) => (
          <g key={i} stroke="none">
            <rect x={LX0} y={y - ROW_H / 2} width={clip(LX0, LX1)} height={ROW_H} rx={0.6} fill="var(--muted)" />
            <rect x={LX0} y={y - ROW_H / 2} width={Math.max(0, sweep - LX0)} height={ROW_H} rx={0.6} fill={MUTED} opacity={0.22} />
            {OWN_RUNS[i].map(([s0, s1]) => {
              const x = LX0 + s0
              const w = Math.min(s1 - s0, Math.max(0, sweep - x))
              if (w <= 0) return null
              return <rect key={s0} x={x} y={y - ROW_H / 2} width={w} height={ROW_H} rx={0.25} fill={ERR} opacity={ownO} />
            })}
            {COMMON.map((c, k) => {
              const x = LX0 + c
              const s = hit[k]
              if (s <= 0 || x >= right) return null
              return <rect key={k} x={x} y={y - (ROW_H / 2) * s} width={clip(x, x + COMMON_W)} height={ROW_H * s} rx={0.25} fill={ERR} opacity={commonO} />
            })}
          </g>
        ))}
        {/* the service: up while any replica is */}
        <g stroke="none">
          <rect x={LX0} y={SYS_Y - 1.8} width={clip(LX0, LX1)} height={3.6} rx={0.6} fill="var(--muted)" />
          <rect x={LX0} y={SYS_Y - 1.8} width={Math.max(0, sweep - LX0)} height={3.6} rx={0.6} fill={GOOD} opacity={0.75 * (1 + 0.3 * pulse(t, b.holds, 0.9))} />
          {COMMON.map((c, k) => {
            const x = LX0 + c
            const s = sysHit[k]
            if (s <= 0 || x >= right) return null
            return <rect key={k} x={x} y={SYS_Y - 1.8 * s} width={clip(x, x + COMMON_W)} height={3.6 * s} rx={0.25} fill={ERR} />
          })}
        </g>
        {/* the sweep: now */}
        {t > SW0 && t < SW1 + 0.4 && sweep < right && <path d={`M${sweep} ${ROW_Y[0] - 4} V${SYS_Y + 2.6}`} stroke={MUTED} strokeWidth={0.2} opacity={1 - enter(t, SW1, 0.4)} />}
        {/* the near miss: two down at once, the third holding */}
        {nearO > 0.01 && LX0 + NEAR + 1 < right && (
          <g opacity={nearO}>
            <rect x={LX0 + NEAR - 0.5} y={ROW_Y[0] - 3.4} width={2} height={ROW_Y[2] - ROW_Y[0] + 6.8} rx={0.6} stroke={MUTED} strokeWidth={0.22} strokeDasharray="0.6 0.45" />
            <rect x={LX0 + NEAR - 0.3} y={ROW_Y[up] - ROW_H / 2 - 0.4} width={1.6} height={ROW_H + 0.8} rx={0.4} stroke={GOOD} strokeWidth={0.35} opacity={enter(t, b.holds - 0.2, 0.3)} />
          </g>
        )}
        {/* the causes */}
        {COMMON.map((_, k) => {
          const o = lineO(k)
          if (o <= 0.01 || cx(k) >= right) return null
          const drop = still ? 0 : (1 - (t < (k ? b.config : b.power) ? 0 : spring(t, k ? b.config : b.power))) * -2
          const top = lerp(ROW_Y[0] - 2.8, ROW_Y[0] - 4.2, tagO(k))
          return (
            <g key={k} opacity={o}>
              <path d={`M${cx(k)} ${top + drop} V${SYS_Y + 2.4}`} stroke={CAP} strokeWidth={0.28} strokeDasharray="0.8 0.6" />
              <path
                d={`M${cx(k) - 0.9} ${ROW_Y[0] - 5 + drop} L${cx(k)} ${ROW_Y[0] - 3.6 + drop} L${cx(k) + 0.9} ${ROW_Y[0] - 5 + drop} Z`}
                fill={CAP}
                stroke="none"
                opacity={tagO(k) / Math.max(o, 1e-6)}
              />
            </g>
          )
        })}
        {/* the model line points at the common columns */}
        {COMMON.map((c, k) =>
          commonLit > 0.01 && LX0 + c < right ? (
            <rect key={k} x={LX0 + c - 0.6} y={ROW_Y[0] - 3.4} width={COMMON_W + 1.2} height={SYS_Y - ROW_Y[0] + 5.6} rx={0.6} stroke={CAP} strokeWidth={0.3} opacity={commonLit} />
          ) : null,
        )}
        {/* … and 一起倒 */}
        {COMMON.map((c, k) => {
          const p = pulse(t, b.fall, 0.9)
          if (p <= 0.01) return null
          return <rect key={k} x={LX0 + c - 0.6} y={ROW_Y[0] - 3.4} width={COMMON_W + 1.2} height={SYS_Y - ROW_Y[0] + 5.6} rx={0.6} stroke={ERR} strokeWidth={0.35} opacity={p} />
        })}
      </Svg>
      <T x={BOX.cx} y={SYS_Y} size={2.4} color={MUTED} o={enter(t, b.lanes - 0.2) * textO}>
        整个服务
      </T>
      <T x={LX0 + NEAR + 0.5} y={ROW_Y[0] - 6.4} size={2.4} color={MUTED} o={nearO * textO}>
        两台同时坏
      </T>
      <T x={LX1} y={SYS_Y + 4.4} size={2.6} anchor="end" weight={600} color={GOOD} o={enter(t, b.holds) * (1 - enter(t, HITS[0], 0.2)) * textO}>
        总有一台撑着，没停
      </T>
      <T x={LX1} y={SYS_Y + 4.4} size={2.6} anchor="end" weight={600} color={ERR} o={enter(t, HITS[0] + 0.15, 0.3) * textO}>
        一个原因，整个服务停了
      </T>
      <T x={cx(0) - 1.6} y={ROW_Y[0] - 6.4} size={2.6} anchor="end" weight={600} color={CAP} o={tagO(0) * textO}>
        同一路电
      </T>
      <T x={cx(1) + 1.6} y={ROW_Y[0] - 6.4} size={2.6} anchor="start" weight={600} color={CAP} o={tagO(1) * textO}>
        同一版配置
      </T>
    </>
  )
}

/** U = βu + (1 − βu)·((1 − β)u)ⁿ at the top, its terms named under it; it stays there for the rest of the film. */
function Formula({ t, b, still }: Part) {
  const o = enter(t, b.kinds, 0.4)
  if (o <= 0.001) return null
  const pop = still || t < b.times ? 1 : lerp(1.3, 1, spring(t, b.times))
  const Y = 4.8
  const named = 1 - enter(t, b.indepCurve + 0.2, 0.4)
  return (
    <>
      <T x={40} y={Y} size={3.4} anchor="end" o={o}>
        <M>
          <V>U</V> =
        </M>
      </T>
      <T x={41.2} y={Y} size={3.4} anchor="start" o={enter(t, b.commonTerm, 0.3)}>
        <span style={{ display: "inline-block", transform: `scale(${pop})`, transformOrigin: "center" }}>
          <V c={CAP}>βu</V>
        </span>
      </T>
      <T x={46.4} y={Y} size={3.4} anchor="start" o={enter(t, b.ownTerm, 0.3)}>
        <M>
          + (1 − <V>βu</V>) · ((1 − <V>β</V>)<V>u</V>)<sup>
            <V>n</V>
          </sup>
        </M>
      </T>
      <T x={35.6} y={Y + 4.2} size={2.4} color={MUTED} o={o * named}>
        停机
      </T>
      <T x={44} y={Y + 4.2} size={2.4} weight={600} color={CAP} o={enter(t, b.commonTerm + 0.1) * named}>
        一起倒
      </T>
      <T x={60.5} y={Y + 4.2} size={2.4} color={MUTED} o={enter(t, b.ownTerm + 0.1) * named}>
        各自都坏
      </T>
    </>
  )
}

/** Downtime a year against the number of replicas: the independent promise, the correlated curve and its floor. */
function Chart({ t, b, still, mv }: Moving) {
  const o = enter(t, b.indepCurve, 0.4)
  if (o <= 0.001) return null
  const axes = mv(b.indepCurve + 0.1, 0.7)
  const lo = lerp(-4, 3, mv(b.fewer, 1.0))
  const greyO = 1 - enter(t, b.fewer, 0.5)
  const y = (sec: number) => yOf(sec, lo)
  const land = (at: number) => (t < at ? 0 : still ? 1 : spring(t, at))

  // grey: each dot drops from the one before it
  const grey = NS.map((n) => {
    const at = burstAt(b, n)
    const target = y(indep(n))
    const from = n === 1 ? CTOP - 4 : y(indep(n - 1))
    return { n, at, x: nx(n), y: lerp(from, target, land(at)), on: t >= at }
  })
  // where the sixth would be is below the chart: the line goes off it with an arrow
  const g5 = grey[4]
  const g6 = { x: nx(6), y: y(indep(6)) }
  const exitX = lerp(g5.x, g6.x, (CY - g5.y) / Math.max(1e-6, g6.y - g5.y))

  // red: β 10%, then 3% after the drop
  // the floor moves first; the dots land on it 0.3 s behind
  const drop = t < dropAt(b) ? 0 : still ? 1 : easeInOut((t - dropAt(b)) / 0.55)
  const follow = t < dropAt(b) + 0.3 ? 0 : still ? 1 : spring(t, dropAt(b) + 0.3, { freq: 1.6 })
  const redY = (n: number) => lerp(y(corr(n, BETA)), y(corr(n, BETA_ZONES)), follow)
  const red = NS.map((n) => {
    const at = redAt(b, n)
    let x = nx(n)
    let yy = redY(n)
    if (n <= 3) {
      const from = n === 1 ? CTOP - 4 : y(corr(n - 1, BETA))
      yy = t < dropAt(b) ? lerp(from, yy, land(at)) : yy
    } else {
      x = lerp(nx(3), nx(n), mv(at, 0.5))
    }
    return { n, at, x, y: yy, on: t >= at }
  })
  const floorY = lerp(y(floorOf(BETA)), y(floorOf(BETA_ZONES)), drop)
  const floorDraw = mv(b.floor + 0.1, 0.9)
  const beta = Math.round(lerp(BETA, BETA_ZONES, drop) * 100) / 100
  const shownBeta = lerp(BETA, BETA_ZONES, clamp01(follow))
  const n3Text = downtime(corr(3, t < dropAt(b) + 0.3 ? BETA : shownBeta))

  const redPath = red
    .filter((p) => p.on)
    .map((p, i) => `${i ? "L" : "M"}${p.x.toFixed(2)} ${p.y.toFixed(2)}`)
    .join(" ")
  const greyOn = grey.filter((p) => p.on)
  const greyPath = greyOn.map((p, i) => `${i ? "L" : "M"}${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join(" ")
  const exitP = mv(b.down - 0.3, 0.5)

  return (
    <>
      <Svg>
        <g opacity={o}>
          <path d={`M${CX} ${CY} H${lerp(CX, 96, axes)}`} strokeWidth={0.25} />
          <path d={`M${CX} ${CY} V${lerp(CY, CTOP - 2, axes)}`} strokeWidth={0.25} />
          {NS.map((n) => (
            <path key={n} d={`M${nx(n)} ${CY} v0.9`} strokeWidth={0.2} opacity={enter(t, b.indepCurve + 0.6)} />
          ))}
          {TICKS.map(([v]) => {
            const yy = y(v)
            const to = clamp01((Math.log10(v) - lo) / 0.3) * enter(t, b.indepCurve + 0.6)
            return to > 0.01 ? <path key={v} d={`M${CX} ${yy} h-0.9`} strokeWidth={0.2} opacity={to} /> : null
          })}
        </g>
        {/* grey: if the replicas failed on their own */}
        <g opacity={greyO * (1 - 0.45 * enter(t, b.flat, 0.4))}>
          {greyOn.length > 1 && <path d={greyPath} stroke={THEORY} strokeWidth={0.3} strokeDasharray="0.9 0.6" />}
          {exitP > 0.01 && <path d={`M${g5.x} ${g5.y} L${lerp(g5.x, exitX, exitP)} ${lerp(g5.y, CY, exitP)}`} stroke={THEORY} strokeWidth={0.3} strokeDasharray="0.9 0.6" />}
          {exitP > 0.6 && <path d={`M${exitX - 1.2} ${CY - 0.4} L${exitX + 0.25} ${CY + 0.9} L${exitX - 0.2} ${CY - 1.1}`} stroke={THEORY} strokeWidth={0.35} />}
          {grey.slice(0, 5).map((p) => (p.on ? <circle key={p.n} cx={p.x} cy={p.y} r={0.95} fill={THEORY} stroke="none" /> : null))}
        </g>
        {/* the floor βu */}
        {floorDraw > 0.01 && (
          <g>
            {drop > 0.01 && <path d={`M${CX} ${y(floorOf(BETA))} H96`} stroke={CAP} strokeWidth={0.22} strokeDasharray="0.8 0.7" opacity={0.45 * drop} />}
            <path d={`M${CX} ${floorY} H${lerp(CX, 96, floorDraw)}`} stroke={CAP} strokeWidth={0.32} strokeDasharray="1 0.7" />
          </g>
        )}
        {/* red: with a tenth of failures together */}
        <g>
          {redPath && <path d={redPath} stroke={ERR} strokeWidth={0.4} />}
          {red.map((p) =>
            p.on ? <circle key={p.n} cx={p.x} cy={p.y} r={1.05 + (p.n >= 4 ? 0.35 * pulse(t, b.noUse + (p.n - 4) * 0.12, 0.6) : 0)} fill={ERR} stroke="var(--background)" strokeWidth={0.25} /> : null,
          )}
        </g>
      </Svg>

      {/* axes' labels */}
      <T x={CX - 1.4} y={10.6} size={2.4} anchor="end" color={MUTED} o={o * enter(t, b.indepCurve + 0.6)}>
        每年停机
      </T>
      {TICKS.map(([v, s]) => {
        const to = clamp01((Math.log10(v) - lo) / 0.3) * o * enter(t, b.indepCurve + 0.6)
        return (
          <T key={v} x={CX - 1.6} y={y(v)} size={2.4} anchor="end" color={MUTED} o={to} className="tabular">
            {s}
          </T>
        )
      })}
      {NS.map((n) => (
        <T key={n} x={nx(n)} y={CY + 2.9} size={2.4} color={MUTED} o={o * enter(t, b.indepCurve + 0.6)} className="tabular">
          {n} 台
        </T>
      ))}

      {/* grey labels */}
      <T x={nx(1)} y={y(indep(1)) - 3} size={2.4} weight={600} color={MUTED} o={enter(t, burstAt(b, 1) + 0.15)} className="tabular">
        <M>{downtime(indep(1))}</M>
      </T>
      <T x={nx(3) - 1.8} y={y(indep(3)) + 2.4} size={2.4} anchor="end" color={MUTED} o={enter(t, burstAt(b, 3) + 0.1) * greyO * (1 - 0.45 * enter(t, b.flat, 0.4))} className="tabular">
        <M>{SIX_DOWN}</M>
      </T>
      <T x={nx(3.7)} y={y(indep(2.6))} size={2.4} anchor="start" color={MUTED} o={greyO * enter(t, b.hundred) * (1 - 0.45 * enter(t, b.flat, 0.4))}>
        各坏各的：每台 <M>÷100</M>
      </T>

      {/* red labels */}
      <T x={nx(5)} y={redY(5) - 3} size={2.4} weight={600} color={ERR} o={enter(t, redAt(b, 1)) * (1 - enter(t, b.floor - 0.2, 0.4))}>
        一成一起坏
      </T>
      <T x={nx(3)} y={Math.max(redY(3), floorDraw > 0.01 ? floorY : 0) + lerp(3, 3.4, clamp01(follow))} size={lerp(2.4, 3.2, clamp01(follow))} weight={600} color={ERR} o={enter(t, b.third + 0.2)} className="tabular">
        <span style={{ display: "inline-block", transform: `scale(${still || t < dropAt(b) + 0.6 ? 1 : lerp(1.15, 1, spring(t, dropAt(b) + 0.6))})` }}>
          <M>{n3Text}</M>
        </span>
      </T>
      <T x={52.5} y={redY(2) - 3} size={2.4} color={ERR} o={enter(t, b.min42) * (1 - enter(t, b.floor, 0.4))} className="tabular">
        <M>−{SAVED_MIN} 分钟</M>
      </T>

      {/* the floor */}
      <T x={95} y={Math.min(floorY, redY(5)) - 3} size={2.6} anchor="end" color={CAP} weight={600} o={enter(t, b.floor + 0.6)} className="tabular">
        地板 <V>βu</V>
        <span style={{ opacity: enter(t, b.times) }}>
          {" "}
          <M>
            = {Math.round(beta * 100)}% × 1%
          </M>
        </span>
        <span className="inline-block" style={{ opacity: enter(t, b.thousandth, 0.3), transform: `scale(${still || t < b.thousandth ? 1 : lerp(1.3, 1, spring(t, b.thousandth))})`, transformOrigin: "left center" }}>
          &nbsp;<M>
            = <span style={{ fontSize: "1.2em" }}>{share(beta * U1)}</span>
          </M>
        </span>
      </T>
    </>
  )
}

/** The two levers that lower β, and what each costs. Top right, above the floor once the axis has zoomed in. */
function Levers({ t, b }: Pick<StageProps, "t" | "b">) {
  const o = enter(t, b.racks - 0.1, 0.3)
  if (o <= 0.001) return null
  const X1 = 44
  const X2 = 67
  return (
    <>
      <T x={X2} y={10.4} size={2.4} anchor="start" color={MUTED} weight={600} o={enter(t, b.cost)}>
        代价
      </T>
      <T x={X1} y={14.6} size={2.6} anchor="start" weight={600} color={GOOD} o={o}>
        跨机架、跨可用区
      </T>
      <T x={X2} y={14.6} size={2.4} anchor="start" color={MUTED} o={enter(t, b.slower)} className="tabular">
        往返 <M>+1–2 ms</M>
        <span style={{ opacity: enter(t, b.money) }}>，还要钱</span>
      </T>
      <T x={X1} y={20.6} size={2.6} anchor="start" weight={600} color={GOOD} o={enter(t, b.canary - 0.1, 0.3)}>
        发布走灰度
      </T>
      <T x={X2} y={20.6} size={2.4} anchor="start" color={MUTED} o={enter(t, b.batch)}>
        一批批推
        <span style={{ opacity: enter(t, b.slowShip - 0.1) }}>，要等几个小时</span>
      </T>
    </>
  )
}

export const film: FilmDef = {
  title: "相关故障吃掉冗余",
  audio,
  timing,
  poster: 14.8,
  Stage,
}

export default function CorrelatedFailuresFilm() {
  return <FilmPlayer film={film} />
}
