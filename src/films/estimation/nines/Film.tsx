import * as React from "react"
import { formatDuration, percent } from "@/lab"
import { trace } from "@/lab/colors"
import { MAX_RELEASES, MONTH_MINUTES, budgetDraws, budgetTheory, simulateBudget } from "@/widgets/estimation/ErrorBudgetLab"
import { FilmPlayer } from "../../FilmPlayer"
import { M, Scene, Svg, T, clamp01, easeInOut, enter, lerp, pulse, span, spring, type FilmDef, type StageProps } from "../../kit"
import timing from "./timing.json"
import audio from "./audio.mp3"

const REQ = trace.request
const ERR = trace.error
const GOOD = trace.good
const CAP = trace.capacity
const MUTED = "var(--muted-foreground)"
const FAINT = "var(--faint-foreground)"

/*
 * 几个 9：可用性与错误预算, 73 s, 8 lines. One month is on screen the whole way: first as a time bar, then the slice
 * of it you may lose becomes the budget bar, which bad releases bite into, and which splits into a year of months.
 *
 *   99.9% → a month as a bar; it fills to the end and the last 0.1% turns red: 43.2 min      (cause: the month runs out)
 *   → each nine: the red shrinks to a tenth, then the axis pushes in 10× to find it again    (镜头: four pushes in a row,
 *     99% 7.2 h → 99.9% 43.2 min → 99.99% 4.32 min → 99.999% 25.9 s                            the axis relabels days →
 *     (the "camera" is the time axis's scale, so line widths and text stay put)                 clock times)
 *   → pull back to 99.9%; the red slice lifts out and stretches into the budget bar while the
 *     month bar shrinks into a strip at the top                                                (变形 + 挪位)
 *   → unspent / spent on the bar; 20 releases land on the strip (连发), one goes bad and its
 *     outage drops from it into the bar                                                         (有因才有果)
 *   → 30 min a month on average, 69% of the budget (定住 1.7 s)
 *   → the bar splits into twelve months, each filling with its own outages (连发); three go over (拆开)
 *   → fewer, bigger releases: the strip's dots merge 4 → 1, the months re-roll, still 26%      (合并)
 *   → back to 20; recovery 30 → 10 min: 0.3 s later every outage shrinks to a third at once,
 *     leaving its old outline; nothing over, 26% → 4% (定住 1.8 s)
 *   → the one full fade: "try it below", naming the 发现加回滚要多久 slider first.
 *
 * Model: the lesson's lab (src/widgets/estimation/ErrorBudgetLab.tsx). A release goes bad with probability p; a bad one
 * keeps the service down for an exponential time with mean T. The lab's draws (budgetDraws), month totals
 * (simulateBudget) and theory (budgetTheory: 30 min, 69%, 26%, 4%). The seed is the first whose year tells the story at
 * the lesson's rates (searched below). Downtime per nine is formatDuration((1 − a) × 30 days), as on the reference page.
 */

// ── the model ────────────────────────────────────────────────────────────────

const MONTH_S = MONTH_MINUTES * 60
const NINES = [0.99, 0.999, 0.9999, 0.99999]
/** Seconds a month a service at availability `a` may be down. */
const down = (a: number) => (1 - a) * MONTH_S
const SLO = 0.999
/** The month's error budget in minutes, as the lab computes it: 43.2. */
const BUDGET = (1 - SLO) * MONTH_MINUTES
const BASE = { releases: 20, p: 0.05 }
const FEW = { releases: 5, p: 0.2 }
const MTTR = 30
const FAST = 10
const YEAR = 12
const TH = {
  base: budgetTheory(BASE.releases, BASE.p, MTTR, BUDGET),
  few: budgetTheory(FEW.releases, FEW.p, MTTR, BUDGET),
  fast: budgetTheory(BASE.releases, BASE.p, FAST, BUDGET),
}

type Draws = ReturnType<typeof budgetDraws>
type Mix = { releases: number; p: number }
/** The month's bad releases: which one, and how long it lasted in units of the mean recovery time. */
function bitesOf(d: Draws, m: number, set: Mix) {
  const out: { i: number; len: number }[] = []
  for (let i = 0; i < set.releases; i++) {
    const at = m * MAX_RELEASES + i
    if (d.bad[at] < set.p) out.push({ i, len: d.len[at] })
  }
  return out
}
const year = (d: Draws, set: Mix, mttr: number) => simulateBudget(d, set.releases, set.p, mttr).slice(0, YEAR)
const overCount = (ms: Float64Array) => ms.filter((v) => v > BUDGET).length

/**
 * The first seed whose year tells the story at the lesson's rates: the first month has exactly one bad release, away
 * from the ends, down for about 30 min; with 20 releases at 5%, 3 of the 12 months go over (theory 26%); with 5
 * releases at 20%, again 3; with 10-minute recovery, none (theory 4%). No month sits within 3 min of the budget line.
 */
const { draws: DRAWS, seed: SEED } = (() => {
  const clear = (ms: Float64Array) => ms.every((v) => Math.abs(v - BUDGET) > 3)
  for (let seed = 1; seed < 20000; seed++) {
    const first = bitesOf(budgetDraws(seed, 1), 0, BASE)
    if (first.length !== 1 || first[0].i < 3 || first[0].i > 16 || Math.abs(first[0].len * MTTR - MTTR) > 6) continue
    const d = budgetDraws(seed, YEAR)
    const base = year(d, BASE, MTTR)
    if (overCount(base) !== 3 || !clear(base)) continue
    const few = year(d, FEW, MTTR)
    if (overCount(few) !== 3 || !clear(few)) continue
    if (overCount(year(d, BASE, FAST)) !== 0) continue
    return { draws: d, seed }
  }
  throw new Error("no seed")
})()
void SEED
const ROWS = Array.from({ length: YEAR }, (_, m) => ({ base: bitesOf(DRAWS, m, BASE), few: bitesOf(DRAWS, m, FEW) }))
/** The release that goes bad in the first month. */
const J = ROWS[0].base[0].i
const COUNT = {
  base: overCount(year(DRAWS, BASE, MTTR)),
  few: overCount(year(DRAWS, FEW, MTTR)),
  fast: overCount(year(DRAWS, BASE, FAST)),
}

// ── geometry ─────────────────────────────────────────────────────────────────
// The month bar: x 8–92, centre y 32, 7 tall; axis labels at y 38.5; the red label 8.4 above its centre. It shrinks into the strip at y 6 (x 8–66).
// The budget bar: y 32, 10 tall, 1.3 units a minute (43.2 min → x 64.2). Twelve rows from y 12.5, 3 apart, 0.56 a minute.
// The ledger on the right: operators at x 69, labels from 72.4, values right-aligned at 95.

const X0 = 8
const X1 = 92
const BAR_Y = 32
const BAR_H = 7
const STRIP = { x1: 66, y: 6, h: 1.6 }
const BUD = { y: 32, h: 10 }
const U_ONE = 1.3
const U_YEAR = 0.56
const ROW_Y0 = 12.5
const ROW_STEP = 3
const ROW_H = 2.2
const LAST_ROW = ROW_Y0 + (YEAR - 1) * ROW_STEP
/** Outages grow in with only a little overshoot. */
const GROW = { freq: 2.2, damp: 0.78 }
const LX = 69
const VX = 95
const DAY = 86400

const slot = (i: number, n: number) => X0 + ((i + 0.5) / n) * (STRIP.x1 - X0)
const clock = (s: number) => {
  const r = ((s % DAY) + DAY) % DAY
  return `${Math.floor(r / 3600)}:${String(Math.floor((r % 3600) / 60)).padStart(2, "0")}`
}
/** Axis labels for each view of the month, from the whole month down to its last 4.32 minutes. */
const tick = (s: number, label: string) => ({ s, label })
const lastDay = (s: number, first: boolean) => tick(s, first ? `30 日 ${clock(s)}` : clock(s))
const END = tick(MONTH_S, "月底")
const TICKS = [
  [...[0, 10, 20].map((d) => tick(d * DAY, `${d + 1} 日`)), END],
  [...[27, 28, 29].map((d) => tick(d * DAY, `${d + 1} 日`)), END],
  [...[6, 4, 2].map((h, i) => lastDay(MONTH_S - h * 3600, i === 0)), END],
  [...[40, 30, 20, 10].map((m, i) => lastDay(MONTH_S - m * 60, i === 0)), END],
  [...[4, 3, 2, 1].map((m, i) => lastDay(MONTH_S - m * 60, i === 0)), END],
]

const logLerp = (a: number, b: number, p: number) => Math.exp(lerp(Math.log(a), Math.log(b), p))

/** A value moved through keys [at, to, dur] in time order, in log space, each eased in and out. */
function track(t: number, start: number, keys: [number, number, number][], still: boolean) {
  let v = start
  for (const [at, to, dur] of keys) {
    const p = still ? (t >= at ? 1 : 0) : easeInOut(clamp01((t - at) / dur))
    if (p <= 0) break
    v = logLerp(v, to, p)
  }
  return v
}

/** The latest of [at, value] that has started, or null. */
function latest<V>(t: number, list: [number, V][]): [number, V] | null {
  let cur: [number, V] | null = null
  for (const e of list) if (t >= e[0]) cur = e
  return cur
}

function Stage({ t, b, still }: StageProps) {
  const ez = (at: number, dur = 0.8) => (still ? (t >= at ? 1 : 0) : easeInOut(clamp01((t - at) / dur)))
  const pop = (at: number) => (still || t < at ? 1 : lerp(1.35, 1, spring(t, at)))
  const outro = enter(t, b.outro - 0.1, 0.6)

  // ── the month bar's clocks: how much of the month is in view, and how much of it may be down ──
  const pushes = [b.n2, b.n3, b.n4, b.n5].map((n) => n + 0.58) // each push follows its nine's shrink
  const back = b.budget - 0.3 // pull back to 99.9%
  const lift = b.name - 0.3 // the red slice lifts out and the month recedes to the strip
  const view = track(
    t,
    MONTH_S,
    [
      [pushes[0], down(0.99) * 10, 0.9],
      [pushes[1], down(0.999) * 10, 0.8],
      [pushes[2], down(0.9999) * 10, 0.8],
      [pushes[3], down(0.99999) * 10, 0.8],
      [back, down(0.999) * 10, 1.0],
      [lift, MONTH_S, 1.1],
    ],
    still,
  )
  const allowed = track(
    t,
    down(0.999),
    [
      [b.n2, down(0.99), 0.5],
      [b.n3, down(0.999), 0.5],
      [b.n4, down(0.9999), 0.5],
      [b.n5, down(0.99999), 0.5],
      [back, down(0.999), 1.0],
    ],
    still,
  )
  const lp = ez(lift, 1.1)
  const barY = lerp(BAR_Y, STRIP.y, lp)
  const barH = lerp(BAR_H, STRIP.h, lp)
  const right = lerp(X1, STRIP.x1, lp)
  const k = (right - X0) / view
  const xAt = (s: number) => right - (MONTH_S - s) * k
  const sweep = still ? (t >= b.month ? 1 : 0) : clamp01((t - b.month) / 1.1)
  const redFrom = Math.max(X0, xAt(MONTH_S - allowed))
  const greenTo = lp > 0 ? right : Math.min(Math.max(X0, xAt(MONTH_S * sweep)), redFrom)
  const redOn = t >= b.stop - 0.05 && lp <= 0

  // ── the budget: the red slice, then the first month's bar, then twelve rows ──
  const split = ez(b.chunk - 0.1, 0.9)
  const U = lerp(U_ONE, U_YEAR, split)
  const budgetX = X0 + BUDGET * U
  const mttrNow = lerp(MTTR, FAST, ez(b.to10 + 0.55, 0.8))
  const meanNow = lerp(TH.base.mean, TH.fast.mean, ez(b.to10 + 0.55, 0.8))
  const R0 = { x: X1 - 8.4, y: BAR_Y - BAR_H / 2, w: 8.4, h: BAR_H }
  const row0 = { y: lerp(BUD.y, ROW_Y0, split), h: lerp(BUD.h, ROW_H, split) }
  const block = {
    x: lerp(R0.x, X0, lp),
    y: lerp(R0.y, row0.y - row0.h / 2, lp),
    w: lerp(R0.w, BUDGET * U, lp),
    h: lerp(R0.h, row0.h, lp),
  }
  const tint = 1 - ez(lift + 0.6, 0.5)
  const lineTop = lerp(BUD.y - BUD.h / 2 - 0.6, ROW_Y0 - ROW_H / 2 - 0.6, split)
  const lineBottom = lerp(BUD.y + BUD.h / 2 + 0.6, LAST_ROW + ROW_H / 2 + 0.6, split)

  // the spent / unspent demo on the empty budget
  const spent = (() => {
    let f = 0.45 * ez(b.unspent + 0.05, 0.8)
    f = lerp(f, 1, ez(b.spent, 0.6))
    return lerp(f, 0, ez(b.releases - 0.3, 0.6))
  })()

  // the first month's outage, dropping from its release into the bar
  // it falls straight down from its dot, then spreads to its length from the bar's start
  const dropAt = b.t30 - 0.3
  const fall = ez(dropAt, 0.3)
  const spread = ez(dropAt + 0.3, 0.35)
  const landAt = dropAt + 0.65
  const landed = still ? t >= b.t30 : t >= landAt
  const firstLen = ROWS[0].base[0].len

  // rows: when each appears, and when it re-rolls to fewer releases and back
  const appearAt = (i: number) => (i === 0 ? landAt : b.chunk + 0.35 + (i - 1) * 0.12)
  const OUT = 0.18
  const fewAt = (i: number) => b.p20 + 0.3 + i * 0.07
  const backAt = (i: number) => b.mttr - 0.4 + i * 0.07
  const sweepDone = (s0: number) => s0 + (YEAR - 1) * 0.07 + OUT + 0.3
  const overShown = enter(t, b.over - 0.1, 0.3)
  const ghosts = enter(t, b.to10 + 0.55, 0.3)

  const rowNodes: React.ReactNode[] = []
  for (let i = 0; i < YEAR; i++) {
    const land = i === 0 ? 1 : ez(appearAt(i) - 0.3, 0.45)
    const y = i === 0 ? row0.y : lerp(row0.y, ROW_Y0 + i * ROW_STEP, land)
    const h = i === 0 ? row0.h : ROW_H
    const shown = i === 0 ? (lp > 0 ? 1 : 0) : t >= appearAt(i) - 0.3 ? enter(t, appearAt(i) - 0.3, 0.2) : 0
    if (shown <= 0) continue
    // which releases this row is showing, and how far its outages have grown in
    const sets: [number, Mix][] = [
      [appearAt(i) + (i === 0 ? 0 : 0.15), BASE],
      [fewAt(i), FEW],
      [backAt(i), BASE],
    ]
    let cur: Mix | null = null
    let prev: Mix | null = null
    let at = 0
    for (const [s, set] of sets)
      if (t >= s) {
        prev = cur
        cur = set
        at = s
      }
    let set = cur
    let g = 1
    if (cur && prev && t < at + OUT) {
      // the old outages shrink away, then the new ones grow in
      set = prev
      g = still ? 0 : 1 - (t - at) / OUT
    } else if (cur && prev && !still) g = spring(t, at + OUT, GROW)
    else if (cur && i > 0 && !still) g = spring(t, at, GROW)
    const bites = set && (i > 0 || landed) ? (set === FEW ? ROWS[i].few : ROWS[i].base) : []
    const total = bites.reduce((a, c) => a + c.len * mttrNow, 0)
    const ov = clamp01((total - BUDGET) / 3 + 0.5)
    const bo = lerp(0.8, lerp(0.35, 1, ov), overShown)
    const squash = i === 0 && !still && t >= landAt && t < b.chunk ? lerp(1.2, 1, spring(t, landAt)) : 1
    let x = X0
    let gx = X0
    rowNodes.push(
      <g key={i} opacity={shown}>
        {i > 0 && <rect x={X0} y={y - h / 2} width={BUDGET * U} height={h} rx={0.4} fill="var(--muted)" stroke="none" />}
        {bites.map((bite, n) => {
          // a landing overshoot never reaches the ledger
          const w = Math.min(bite.len * mttrNow * U * g, STRIP.x1 - x)
          const gw = bite.len * MTTR * U
          const node = (
            <React.Fragment key={n}>
              {set === BASE && ghosts > 0.01 && (
                <rect x={gx + 0.1} y={y - h / 2} width={Math.max(0.1, gw - 0.2)} height={h} rx={0.3} fill="none" stroke={ERR} strokeWidth={0.15} strokeDasharray="0.5 0.4" opacity={0.6 * ghosts} />
              )}
              {w > 0.05 && <rect x={x + 0.1} y={y - (h * squash) / 2} width={Math.max(0.1, w - 0.2)} height={h * squash} rx={0.3} fill={ERR} opacity={bo} stroke="none" />}
            </React.Fragment>
          )
          x += w
          gx += gw
          return node
        })}
      </g>,
    )
  }

  // ── the ledger's values, each popping in when it changes ──
  const fewDone = sweepDone(b.p20 + 0.3)
  const backDone = sweepDone(b.mttr - 0.4)
  const shrinkAt = b.to10 + 0.55
  const R_V: [number, string][] = [
    [b.r20, `${BASE.releases} 次`],
    [b.r5 + 0.05, `${FEW.releases} 次`],
    [b.mttr - 0.5, `${BASE.releases} 次`],
  ]
  const P_V: [number, string][] = [
    [b.p5, percent(BASE.p)],
    [b.p20, percent(FEW.p)],
    [b.mttr - 0.5, percent(BASE.p)],
  ]
  const T_V: [number, string][] = [
    [b.t30, `${MTTR} 分钟`],
    [b.to10 + 0.25, `${FAST} 分钟`],
  ]
  const MEAN_V: [number, string][] = [
    [b.m30, `${Math.round(TH.base.mean)} 分钟`],
    [fewDone, `${Math.round(TH.few.mean)} 分钟`],
    [backDone, `${Math.round(TH.base.mean)} 分钟`],
    [shrinkAt + 0.4, `${Math.round(TH.fast.mean)} 分钟`],
  ]
  const USED_V: [number, string][] = [
    [b.p69, percent(TH.base.mean / BUDGET)],
    [shrinkAt + 0.4, percent(TH.fast.mean / BUDGET)],
  ]
  const OVER_V: [number, string][] = [
    [b.over, percent(TH.base.over)],
    [fewDone, percent(TH.few.over)],
    [backDone, percent(TH.base.over)],
    [b.p4, percent(TH.fast.over)],
  ]
  const COUNT_V: [number, string][] = [
    [b.over + 0.3, `这 12 个月里 ${COUNT.base} 个`],
    [fewDone, `这 12 个月里 ${COUNT.few} 个`],
    [backDone, `这 12 个月里 ${COUNT.base} 个`],
    [shrinkAt + 0.8, `这 12 个月里 ${COUNT.fast} 个`],
  ]
  const ledgerO = 1 - outro

  return (
    <>
      <Scene o={1 - 0.9 * outro}>
        <Svg>
          {/* the month: its track, the up time in green, the slice it may lose in red */}
          <g stroke="none">
            <rect x={X0} y={barY - barH / 2} width={right - X0} height={barH} rx={Math.min(0.8, barH / 3)} fill="var(--muted)" opacity={enter(t, 1.2, 0.5)} />
            {greenTo > X0 + 0.01 && <rect x={X0} y={barY - barH / 2} width={greenTo - X0} height={barH} rx={Math.min(0.8, barH / 3)} fill={GOOD} opacity={lerp(0.8, 0.45, lp)} />}
            {redOn && <rect x={redFrom} y={barY - barH / 2} width={Math.max(0.2, right - redFrom)} height={barH} fill={ERR} />}
          </g>
          {/* intro: a ring around the slice too thin to see */}
          <circle cx={X1 - 0.1} cy={BAR_Y} r={2.4 + 1.2 * pulse(t, b.stop, 1.0)} fill="none" stroke={ERR} strokeWidth={0.25} opacity={enter(t, b.stop, 0.3) * (1 - enter(t, b.n2 - 0.15, 0.3))} />
          {/* axis ticks of the view in focus */}
          {TICKS.map((set, kk) =>
            set.map((tk) => {
              const x = xAt(tk.s)
              if (x < X0 - 0.01) return null
              return <path key={`${kk}-${tk.s}`} d={`M${x} ${BAR_Y + BAR_H / 2 + 0.4} v1`} stroke={FAINT} strokeWidth={0.2} opacity={tickO(kk) * (1 - lp)} />
            }),
          )}
          {/* the callout's leader */}
          <path d={`M${(redFrom + X1) / 2} ${BAR_Y - 6.4} V${BAR_Y - BAR_H / 2 - 0.5}`} stroke={ERR} strokeWidth={0.2} opacity={calloutO() * (1 - lp)} />

          {/* the strip's releases: twenty dots, merging four to one when there are fewer, bigger releases */}
          {Array.from({ length: BASE.releases }, (_, i) => {
            const merge = ez(b.r5 + 0.1, 0.8) * (1 - ez(b.mttr - 0.5, 0.7))
            const cx = lerp(slot(i, BASE.releases), slot(Math.floor(i / 4), FEW.releases), merge)
            const on = still ? (t >= b.r20 ? 1 : 0) : spring(t, b.r20 + i * 0.045)
            const bad = i === J && t >= b.p5 && t < b.chunk + 0.3
            return (
              <g key={i} opacity={(t >= b.r20 ? 1 : 0) * (1 - outro)}>
                <circle cx={cx} cy={STRIP.y} r={Math.max(0, lerp(0.75, 1.5, merge) * on)} fill={bad ? ERR : REQ} stroke="var(--background)" strokeWidth={0.18} />
                {i === J && (
                  <circle cx={cx} cy={STRIP.y} r={1.5 + 1.4 * pulse(t, b.p5, 0.9)} fill="none" stroke={ERR} strokeWidth={0.22} opacity={enter(t, b.p5, 0.2) * (1 - enter(t, b.t30 + 0.3, 0.4))} />
                )}
              </g>
            )
          })}

          {/* the budget: the lifted slice, then the first month's allowance */}
          {lp > 0 && <rect x={block.x} y={block.y} width={block.w} height={block.h} rx={0.4} fill="var(--muted)" opacity={1 - tint} stroke="none" />}
          {lp > 0 && tint > 0.001 && <rect x={block.x} y={block.y} width={block.w} height={block.h} rx={0.4} fill={ERR} opacity={tint} stroke="none" />}
          {/* spent / unspent */}
          {lp >= 1 && spent > 0.005 && <rect x={X0} y={BUD.y - BUD.h / 2} width={spent * BUDGET * U_ONE} height={BUD.h} rx={0.4} fill={ERR} stroke="none" />}
          {lp >= 1 && (
            <rect
              x={X0 + spent * BUDGET * U_ONE}
              y={BUD.y - BUD.h / 2}
              width={Math.max(0, (1 - spent) * BUDGET * U_ONE)}
              height={BUD.h}
              fill={GOOD}
              opacity={0.5 * enter(t, b.unspent + 0.2, 0.3) * (1 - enter(t, b.spent, 0.3))}
              stroke="none"
            />
          )}
          {lp >= 1 && <rect x={X0 - 0.3} y={BUD.y - BUD.h / 2 - 0.3} width={BUDGET * U_ONE + 0.6} height={BUD.h + 0.6} rx={0.6} fill="none" stroke={ERR} strokeWidth={0.35} opacity={pulse(t, b.fix - 0.1, 0.9)} />}
          {/* the first outage falling from its release */}
          {fall > 0 && !landed && (
            <rect
              x={lerp(slot(J, BASE.releases) - 0.55, X0, spread)}
              y={lerp(lerp(STRIP.y - 0.8, BUD.y - BUD.h / 2, fall), BUD.y - BUD.h / 2, spread)}
              width={lerp(1.1, firstLen * MTTR * U_ONE, spread)}
              height={lerp(lerp(1.6, 3, fall), BUD.h, spread)}
              rx={0.3}
              fill={ERR}
              stroke="none"
            />
          )}
          {rowNodes}
          {/* the budget line and the mean */}
          <g opacity={enter(t, lift + 0.9, 0.4)}>
            <path d={`M${budgetX} ${lineTop} V${lineBottom}`} stroke={CAP} strokeWidth={0.3} strokeDasharray="0.9 0.6" />
          </g>
          <g opacity={enter(t, b.m30 + 0.2, 0.3)}>
            <path
              d={`M${X0 + meanNow * U} ${lerp((lineTop + lineBottom) / 2, lineTop, still ? 1 : spring(t, b.m30 + 0.2))} V${lerp((lineTop + lineBottom) / 2, lineBottom, still ? 1 : spring(t, b.m30 + 0.2))}`}
              stroke={MUTED}
              strokeWidth={0.25}
              strokeDasharray="0.6 0.5"
            />
          </g>
          {/* ledger highlights */}
          <rect x={LX - 1.2} y={10.6} width={VX - LX + 2.4} height={11.4} rx={0.8} fill="var(--muted)" stroke="none" opacity={0.9 * span(t, b.fewQ - 0.1, b.same + 0.4, 0.3, 0.4) * ledgerO} />
          <rect x={LX - 1.2} y={21.8} width={VX - LX + 2.4} height={7.2} rx={0.8} fill="var(--muted)" stroke="none" opacity={0.9 * span(t, b.best + 1.0, b.third + 1.2, 0.3, 0.4) * ledgerO} />
        </Svg>

        {/* ── scene A's words ── */}
        <T x={X0} y={5.4} size={2.6} anchor="start" color={MUTED} o={enter(t, 0.7, 0.3) * (1 - enter(t, lift - 0.3, 0.3))}>
          可用性
        </T>
        <Readout t={t} b={b} still={still} lp={lp} back={back} />
        <T x={X1} y={8} size={2.8} anchor="end" color={MUTED} o={enter(t, b.tenth - 0.1) * (1 - enter(t, lift - 0.3, 0.3))}>
          每多一个 9，能停的缩到 <span className="font-semibold text-foreground">1/10</span>
        </T>
        <T x={X0} y={BAR_Y - 5.4} size={2.4} anchor="start" color={MUTED} o={enter(t, b.month - 0.1) * (1 - enter(t, pushes[0], 0.2))}>
          一个月（30 天）
        </T>
        {CALLOUTS(b, back, lift).map((c, n) => (
          <T key={n} x={X1} y={BAR_Y - 8.4} size={3.6} anchor="end" weight={600} color={ERR} o={span(t, c.from, c.to, 0.2, 0.15) * (1 - lp)} scale={pop(c.from)} className="tabular">
            {c.text}
          </T>
        ))}
        {TICKS.map((set, kk) =>
          set.map((tk) => {
            const x = xAt(tk.s)
            const o = tickO(kk) * (1 - lp)
            if (x < X0 - 0.01 || o <= 0.001) return null
            const anchor = Math.abs(x - X0) < 0.5 ? "start" : Math.abs(x - X1) < 0.5 ? "end" : "middle"
            return (
              <T key={`${kk}-${tk.s}`} x={x} y={BAR_Y + BAR_H / 2 + 3} size={2.4} anchor={anchor} color={MUTED} o={o} className="tabular">
                {tk.label}
              </T>
            )
          }),
        )}

        {/* ── the budget's words ── */}
        <T x={X0} y={18.8} size={3.2} anchor="start" o={enter(t, b.name + 0.45, 0.4) * (1 - enter(t, b.chunk - 0.15, 0.4))}>
          错误预算
          <span style={{ opacity: enter(t, b.oneMinus - 0.05, 0.3) }}>
            {" "}
            <M>= 1 − </M>SLO
          </span>
        </T>
        <T x={budgetX} y={lerp(BUD.y - BUD.h / 2 - 2.3, 9.2, split)} size={2.6} anchor="end" weight={600} color={CAP} o={enter(t, b.name + 0.6, 0.4) * (1 - outro)} className="tabular">
          预算 {formatDuration(BUDGET * 60)}
        </T>
        <T x={X0 + meanNow * U} y={lerp(BUD.y + BUD.h / 2 + 2.6, LAST_ROW + ROW_H / 2 + 2.6, split)} size={2.4} color={MUTED} o={enter(t, b.m30 + 0.3, 0.3) * (1 - outro)}>
          平均
        </T>
        <T x={LX} y={BUD.y - 1.9} size={2.6} anchor="start" weight={600} color={GOOD} o={enter(t, b.unspent + 0.1) * (1 - enter(t, b.releases - 0.3, 0.3))}>
          没花完：发布、做实验
        </T>
        <T x={LX} y={BUD.y + 2.3} size={2.6} anchor="start" weight={600} color={ERR} o={enter(t, b.spent + 0.1) * (1 - enter(t, b.releases - 0.3, 0.3))}>
          花完了：先修稳定性
        </T>
        <T x={LX} y={STRIP.y} size={2.4} anchor="start" color={MUTED} o={enter(t, lift + 0.9, 0.4) * (1 - outro)}>
          一个月
        </T>

        {/* ── the ledger: D = R × p × T ── */}
        <Line t={t} y={13} op="" label="每月发布" at={b.rel} values={R_V} o={ledgerO} still={still} />
        <T x={VX} y={16} size={2.4} anchor="end" color={MUTED} o={span(t, b.x4, b.mttr - 0.5, 0.3, 0.3) * ledgerO} className="tabular">
          每次攒 4 倍改动
        </T>
        <Line t={t} y={19.5} op="×" label="出问题" at={b.p5 - 0.1} values={P_V} o={ledgerO} still={still} />
        <Line t={t} y={24} op="×" label="恢复" at={b.t30 - 0.1} values={T_V} o={ledgerO} still={still} />
        <T x={VX} y={26.9} size={2.4} anchor="end" color={ERR} o={enter(t, b.third - 0.1) * ledgerO}>
          每一块缩成 1/3
        </T>
        <Line t={t} y={30.5} op="=" label="平均" at={b.avg} values={MEAN_V} o={ledgerO} still={still} size={3.4} weight={600} glow={pulse(t, b.same, 1.0)} />
        <Line t={t} y={34.6} op="" label="占预算" at={b.p69 - 0.1} values={USED_V} o={ledgerO} still={still} size={3} />
        <Line t={t} y={41} op="" label="超支的月份" at={b.over - 0.1} values={OVER_V} o={ledgerO} still={still} size={3.4} weight={600} color={ERR} glow={pulse(t, b.same, 1.0)} />
        {(() => {
          const c = latest(t, COUNT_V)
          if (!c) return null
          return (
            <T x={VX} y={44.6} size={2.4} anchor="end" color={MUTED} o={enter(t, c[0] - 0.1, 0.2) * ledgerO} className="tabular">
              {c[1]}
            </T>
          )
        })()}
      </Scene>

      <Scene o={outro}>
        <T x={50} y={24} size={6} weight={600} dy={still ? 0 : (1 - enter(t, b.outro, 0.5)) * 1.6}>
          动手试试
        </T>
        <T x={50} y={32.5} size={2.8} color={MUTED} o={enter(t, b.drag)}>
          先拖「发现加回滚要多久」，再和「每月发布几次」比一比
        </T>
        <Svg>
          <g opacity={enter(t, b.drag + 0.3)} transform={`translate(0 ${still ? 0 : Math.sin(t * 3.2) * 0.6})`} strokeWidth={0.45}>
            <path d="M50 38 V45 M47.6 42.6 L50 45 L52.4 42.6" />
          </g>
        </Svg>
      </Scene>
    </>
  )

  /** How visible the axis labels of view `kk` are: each set shows between the pushes, hidden while the axis moves. */
  function tickO(kk: number) {
    const w: [number, number][][] = [
      [[b.month, pushes[0]]],
      [[pushes[0] + 0.9, pushes[1]]],
      [
        [pushes[1] + 0.8, pushes[2]],
        [back + 1.0, lift],
      ],
      [[pushes[2] + 0.8, pushes[3]]],
      [[pushes[3] + 0.8, back]],
    ]
    return Math.max(...w[kk].map(([a, z]) => span(t, a, z, 0.3, 0.15)))
  }
  function calloutO() {
    return Math.max(...CALLOUTS(b, back, lift).map((c) => span(t, c.from, c.to, 0.2, 0.15)))
  }
}

/** The red label over the slice: shown from the word that names it until the next nine starts shrinking it. */
function CALLOUTS(b: StageProps["b"], back: number, lift: number) {
  return [
    { from: b.stop, to: b.n2, text: formatDuration(down(0.999)) },
    { from: b.h7, to: b.n3, text: formatDuration(down(0.99)) },
    { from: b.m43, to: b.n4, text: formatDuration(down(0.999)) },
    { from: b.m4, to: b.n5, text: formatDuration(down(0.9999)) },
    { from: b.s26, to: back + 0.1, text: formatDuration(down(0.99999)) },
    { from: back + 0.45, to: lift, text: formatDuration(down(0.999)) },
  ]
}

/** The availability, big at the top left; each nine pops in; then it settles small above the budget's formula. */
function Readout({ t, b, still, lp, back }: Pick<StageProps, "t" | "b" | "still"> & { lp: number; back: number }) {
  const levels: [number, number][] = [
    [0.75, 1],
    [b.n2, 0],
    [b.n3, 1],
    [b.n4, 2],
    [b.n5, 3],
    [back + 0.2, 1],
  ]
  const cur = latest(t, levels)
  if (!cur) return null
  const scale = still || lp > 0.3 ? 1 : lerp(1.3, 1, spring(t, cur[0]))
  return (
    <T x={X0} y={lerp(12.2, 13.8, lp)} size={lerp(7, 3.2, lp)} anchor="start" weight={600} o={enter(t, 0.75, 0.3) * (1 - 0.9 * pulse(t, b.name - 0.15, 0.8)) * (1 - enter(t, b.chunk - 0.15, 0.4))} scale={scale} className="tabular">
      {`${Number((NINES[cur[1]] * 100).toFixed(3))}%`}
      {lp >= 1 && (
        <span className="font-normal text-muted-foreground" style={{ fontSize: "0.8em", opacity: enter(t, b.oneMinus - 0.05, 0.3) }}>
          {"  "}可用性目标（SLO）
        </span>
      )}
    </T>
  )
}

/** One line of the ledger: an operator, a label, and a value at the right that pops when it changes. */
function Line({
  t,
  y,
  op,
  label,
  at,
  values,
  o,
  still,
  size = 2.8,
  weight,
  color,
  glow = 0,
}: {
  t: number
  y: number
  op: string
  label: string
  at: number
  values: [number, string][]
  o: number
  still: boolean
  size?: number
  weight?: 600
  color?: string
  glow?: number
}) {
  const cur = latest(t, values)
  const idx = cur ? values.indexOf(cur) : -1
  const changed = idx > 0 ? values[idx - 1][1] !== cur![1] : true
  const scale = !cur || still || !changed ? 1 : lerp(1.35, 1, spring(t, cur[0]))
  return (
    <>
      {op && (
        <T x={LX} y={y} size={size} anchor="start" color={MUTED} o={enter(t, at, 0.3) * o}>
          <M>{op}</M>
        </T>
      )}
      <T x={LX + 3.4} y={y} size={Math.max(2.6, size * 0.82)} anchor="start" color={MUTED} o={enter(t, at, 0.3) * o}>
        {label}
      </T>
      {cur && (
        <T x={VX} y={y} size={size} anchor="end" weight={weight ?? 600} color={color} o={enter(t, values[0][0] - 0.05, 0.2) * o} scale={scale} className="tabular">
          <span style={{ textShadow: glow > 0.01 ? `0 0 ${0.6 * glow}em currentColor` : undefined }}>{cur[1]}</span>
        </T>
      )}
    </>
  )
}

export const film: FilmDef = {
  title: "几个 9：可用性与错误预算",
  audio,
  timing,
  poster: 46.9,
  Stage,
}

export default function NinesFilm() {
  return <FilmPlayer film={film} />
}
