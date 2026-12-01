import * as React from "react"
import { trace } from "@/lab/colors"
import { INITIAL, ITEMS, time } from "@/widgets/request-life/BudgetLab"
import { FilmPlayer } from "../../FilmPlayer"
import { M, Scene, Svg, T, clamp01, easeInOut, enter, lerp, pulse, spring, type FilmDef, type StageProps } from "../../kit"
import timing from "./timing.json"
import audio from "./audio.mp3"

const LAT = trace.latency
const GOOD = trace.good
const MUTED = "var(--muted-foreground)"
const FAINT = "var(--faint-foreground)"

/*
 * 延迟的数量级, 72 s. Two pictures, the second grown out of the first; nothing fades to an empty stage until the end.
 *
 *   one ocean round trip (150 ms) on a linear axis; under it data-centre queries fill in one after another
 *   until they are as long: 300 of them
 *   → the axis morphs from linear to log (变形): the ocean bar stays put, the one remaining query stretches
 *     out, the old ticks squeeze to the right and ten decade ticks land left to right (连发, ~0.8 s)
 *   → three steps on the same chart, rows landing as they are named: 本机 (memory, SSD), 机房内 (0.5 ms),
 *     跨地域 (30 / 150 ms, light sets the floor)
 *   → 1 ns as 1 s: memory, the round trip and the ocean flip to human time; 4.8 年 lands (定住 ~1.8 s)
 *   → the rows retract into dots and fold up into a thin price ruler at the top (合并); the round-trip bar
 *     flies down and shrinks into the first query of a linear waterfall (挪位 + 变形)
 *   → N+1: twenty detail queries drop in one after another (连发, 20 in 1.3 s); 21 × 0.5 ms = 10.5 ms
 *   → the database moves: the price ring slides from the 0.5 ms dot to the 30 ms dot (cause); the time axis
 *     pulls back to 0–600 ms to make room (the staircase shrinks to a sliver); every query stretches in turn and
 *     pushes the rest right (effect); 630 ms lands 0.3 s after the last one (定住 ~3.7 s)
 *   → the cure: the details slide left to go out together (挪位), then merge into one batch (合并); 2 trips, ≈ 60 ms
 *   → "try it below" (the only full fade).
 *
 * The model is the lab's (src/widgets/request-life/BudgetLab.tsx): the five unit costs, their labels and colours,
 * its starting list endpoint (21 queries) and its time format. Every number on screen is computed from them.
 */

type Key = (typeof ITEMS)[number]["key"]
const item = (k: Key) => ITEMS.find((i) => i.key === k)!
const DC = item("dc")
const CITY = item("city")
const OCEAN = item("ocean")

/** Data-centre round trips that fit in one ocean round trip: 300. */
const PER_OCEAN = Math.round(OCEAN.unit / DC.unit)
/** The lab's starting list endpoint: 1 query for the list, then 20 for the details, one after another. */
const QUERIES = INITIAL.dc
const SUM_DC = QUERIES * DC.unit
const SUM_CITY = QUERIES * CITY.unit
/** The list, then all twenty details at once (or as one batch): two round trips. */
const CURED = 2 * CITY.unit

/** A duration as if 1 ns were 1 s: 100 ns → "1.7 分钟", 0.5 ms → "5.8 天", 150 ms → "4.8 年". */
function human(s: number): string {
  const sec = s / 1e-9
  const f = (v: number, unit: string) => `${Number(v.toPrecision(2))} ${unit}`
  if (sec < 60) return f(sec, "秒")
  if (sec < 3600) return f(sec / 60, "分钟")
  if (sec < 2 * 86400) return f(sec / 3600, "小时")
  if (sec < 60 * 86400) return f(sec / 86400, "天")
  return f(sec / (365.25 * 86400), "年")
}

// ── the ruler: 1 ns at x 22, 7.5 units a decade, 1 s at x 89.5. Rows at y 9…37, the axis at 41.5,
// decade labels at 44.3, the three steps' brackets at 47.6 and their names at 50.6. In the intro the same
// rows sit on a linear axis whose 150 ms is where the log axis puts it, so the ocean bar never moves.

const LX0 = 22
const PER = 7.5
const NS = 1e-9
const xlog = (s: number) => LX0 + PER * Math.log10(Math.max(s, NS) / NS)
const XO = xlog(OCEAN.unit)
const X1S = xlog(1)
const xlin = (s: number) => LX0 + (s / OCEAN.unit) * (XO - LX0)
const ROW_Y: Record<Key, number> = { mem: 9, ssd: 16, dc: 23, city: 30, ocean: 37 }
const BAR_H = 3.2
const AXIS_Y = 41.5
const TIER_Y = 47.6
const STRIP_Y = 5.2
const DOT = 1.7
const BAR_SPRING = { freq: 1.8, damp: 0.72 }

const TIERS = [
  { name: "本机", from: NS, to: 100e-6, beat: "localTier" },
  { name: "机房内", from: 0.2e-3, to: 1e-3, beat: "dcTier" },
  { name: "跨地域", from: 10e-3, to: OCEAN.unit, beat: "farTier" },
] as const

// ── the waterfall: time 0 at x 6, 21 rows from y 13.6, 1.42 apart; its axis at 45.4. 10.5 ms spans 62 units,
// then the axis pulls back so 630 ms spans 84. The ledger's "=" sits at x 80, lines at y 13.8 / 19.3 / 24.8.

const WX0 = 6
const WY0 = 13.6
const PITCH = 1.42
const WBAR = 1.0
const WAX = 45.4
const K0 = 62 / SUM_DC
const K1 = 84 / SUM_CITY
const wy = (i: number) => WY0 + i * PITCH
const BATCH_Y = wy(1) + 0.5
const EQ = 80
const LEDGER_Y = [13.8, 19.3, 24.8]

const pop = (t: number, at: number, still: boolean, big = 1.35) => (still || t < at ? 1 : lerp(big, 1, spring(t, at)))

function Stage({ t, b, still }: StageProps) {
  const outro = enter(t, b.outro - 0.1, 0.6)
  return (
    <>
      <Scene o={1 - 0.9 * outro}>
        <Ruler t={t} b={b} still={still} />
        <Waterfall t={t} b={b} still={still} />
      </Scene>

      <Scene o={outro}>
        <T x={50} y={24} size={6} weight={600} dy={still ? 0 : (1 - enter(t, b.outro, 0.5)) * 1.6}>
          动手试试
        </T>
        <T x={50} y={32.5} size={2.8} color={MUTED} o={enter(t, b.dragName)} className="tabular">
          先把「跨洲往返」拖到 1 次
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

/** The intro's two bars, the log ruler with its five rows, and the price strip they fold into. */
function Ruler({ t, b, still }: StageProps) {
  const morph = still ? (t >= b.rulerOn ? 1 : 0) : easeInOut((t - (b.rulerOn - 0.15)) / 1.2)
  const xOf = (s: number) => (s <= 0 ? LX0 : lerp(xlin(s), xlog(s), morph))
  const strip = still ? (t >= b.waste ? 1 : 0) : easeInOut((t - b.waste) / 1.0)
  const gone = 1 - enter(t, b.waste, 0.3)
  const landed = still ? t >= b.waste : t >= b.waste + 1.1
  const axisY = lerp(AXIS_Y, STRIP_Y, strip)
  // the intro's two bars are a little thicker, and settle to the ruler's rows as it turns logarithmic
  const introH = lerp(4.2, BAR_H, morph)

  // the data-centre row: queries fill in one after another until they reach the ocean bar, then rewind to one
  const f0 = b.dcIntro
  const f1 = b.n300 - 0.2
  const fill = (() => {
    if (t < f0) return 0
    if (t < b.orders) return Math.max(1, Math.round(PER_OCEAN * clamp01((t - f0) / (f1 - f0)) ** 3))
    return Math.max(1, Math.round(lerp(PER_OCEAN, 1, still ? 1 : easeInOut((t - b.orders) / 0.45))))
  })()
  const counterO = enter(t, f0 + 0.05, 0.2) * (1 - enter(t, b.orders, 0.3))
  const front = xOf(fill * DC.unit)

  const rows: Record<Exclude<Key, "dc">, { bar: number; value: number; human?: number; glow?: number }> = {
    mem: { bar: b.mem, value: b.memV, human: b.hMem },
    ssd: { bar: b.ssd, value: b.ssdV },
    city: { bar: b.city, value: b.cityV },
    ocean: { bar: b.ocean, value: b.oceanV, human: b.hOcean, glow: pulse(t, b.oceanRow, 0.8) },
  }
  const dcGlow = pulse(t, b.dcTier + 0.2, 0.8)
  const dim = lerp(1, 0.35, enter(t, b.oneNs + 0.2, 0.5))

  // the price ring on the strip: the round trip's 0.5 ms, until the database moves to another city
  const move = still ? (t >= b.move ? 1 : 0) : easeInOut((t - b.move) / 0.8)
  const ringX = lerp(xlog(DC.unit), xlog(CITY.unit), move)
  const stripO = enter(t, b.waste + 0.8, 0.3)

  // decade ticks land left to right, one every 0.09 s
  const tickAt = (k: number) => b.cell - 0.05 + k * 0.09
  const decades = Array.from({ length: 10 }, (_, k) => k)
  const decadeName = ["1 ns", "", "", "1 μs", "", "", "1 ms", "", "", "1 s"]
  const linTicks = [0, 0.05, 0.1, 0.15]
  const axisIn = enter(t, 0.3, 0.6)
  const linLabelO = axisIn * (1 - enter(t, b.rulerOn - 0.25, 0.25))
  const cellO = enter(t, b.ten + 0.15) * (1 - enter(t, b.localTier, 0.4))
  const cellA = xlog(1e-5) + 0.5
  const cellB = xlog(1e-4) - 0.5

  return (
    <>
      <Svg>
        {/* the axis: linear in the intro, then log, then the thin strip at the top */}
        <path d={`M${LX0} ${axisY} H${lerp(XO + 3, X1S, morph)}`} stroke={FAINT} strokeWidth={lerp(0.22, 0.18, strip)} opacity={axisIn} />
        {linTicks.map((v) => (
          <path key={`l${v}`} d={`M${xOf(v)} ${AXIS_Y} v0.9`} stroke={FAINT} strokeWidth={0.2} opacity={axisIn * (1 - morph)} />
        ))}
        {decades.map((k) => {
          const g = still ? (t >= tickAt(k) ? 1 : 0) : spring(t, tickAt(k))
          if (g <= 0) return null
          return <path key={`d${k}`} d={`M${xlog(NS * 10 ** k)} ${axisY} v${lerp(1.1, 0.6, strip) * g}`} stroke={FAINT} strokeWidth={0.22} opacity={lerp(1, 0.7, strip)} />
        })}
        {/* one cell is ten times */}
        <path d={`M${cellA} ${AXIS_Y + 0.7} V${AXIS_Y + 1.4} H${cellB} V${AXIS_Y + 0.7}`} stroke={MUTED} strokeWidth={0.2} opacity={cellO} />
        {/* the three steps */}
        {TIERS.map((tr) => {
          const p = still ? (t >= b[tr.beat] ? 1 : 0) : enter(t, b[tr.beat], 0.5)
          if (p <= 0) return null
          const a = xlog(tr.from)
          const z = xlog(tr.to)
          return <path key={tr.name} d={`M${a} ${TIER_Y - 0.8} V${TIER_Y} H${lerp(a, z, p)} V${TIER_Y - 0.8 * (p > 0.98 ? 1 : 0)}`} stroke={MUTED} strokeWidth={0.22} opacity={gone} />
        })}

        {/* rows other than the round trip: grow as they are named, later fold into dots on the strip */}
        {(Object.keys(rows) as Exclude<Key, "dc">[]).map((k) => {
          const r = rows[k]
          const it = item(k)
          const g = still ? (t >= r.bar ? 1 : 0) : spring(t, r.bar, BAR_SPRING)
          if (g <= 0) return null
          const xe = xOf(it.unit)
          const w = lerp((xe - LX0) * g, DOT, strip)
          const x = lerp(LX0, xe - DOT / 2, strip)
          const y = lerp(ROW_Y[k], STRIP_Y, strip)
          const h = lerp((k === "ocean" ? introH : BAR_H) + 0.9 * (r.glow ?? 0), DOT, strip)
          return <rect key={k} x={x} y={y - h / 2} width={Math.max(0.05, w)} height={h} rx={lerp(0.6, DOT / 2, strip)} fill={it.color} stroke="none" />
        })}

        {/* the round trip: 300 queries in the intro, one on the ruler, then it flies down into the waterfall */}
        {t < b.waste &&
          Array.from({ length: fill }, (_, k) => {
            const x1 = xOf(k * DC.unit)
            const x2 = xOf((k + 1) * DC.unit)
            const h = introH + 0.9 * dcGlow
            return <rect key={k} x={x1} y={ROW_Y.dc - h / 2} width={Math.max(0.05, x2 - x1)} height={h} rx={fill === 1 ? 0.6 : 0} fill={DC.color} stroke="none" opacity={k % 2 ? 0.55 : 1} />
          })}
        {t >= b.waste && !landed && (() => {
          const f = still ? 1 : easeInOut((t - (b.waste + 0.1)) / 1.0)
          const x1 = lerp(LX0, WX0, f)
          const x2 = lerp(xlog(DC.unit), WX0 + DC.unit * K0, f)
          const y = lerp(ROW_Y.dc, wy(0), f)
          const h = lerp(BAR_H, WBAR, f)
          return <rect x={x1} y={y - h / 2} width={x2 - x1} height={h} rx={lerp(0.6, 0.3, f)} fill={DC.color} stroke="none" />
        })()}
        {/* the 300 queries end where the ocean bar ends */}
        <path d={`M${XO} ${ROW_Y.dc - 2.4} V${ROW_Y.ocean + 2.4}`} stroke={MUTED} strokeWidth={0.22} strokeDasharray="0.8 0.6" opacity={enter(t, b.n300 + 0.1, 0.3) * (1 - enter(t, b.orders, 0.3))} />

        {/* the strip: the round trip's own dot and the ring that marks the price */}
        <circle cx={xlog(DC.unit)} cy={STRIP_Y} r={DOT / 2} fill={DC.color} stroke="none" opacity={enter(t, b.waste + 0.5, 0.3)} />
        <circle cx={ringX} cy={STRIP_Y} r={1.5} stroke={move < 0.5 ? DC.color : CITY.color} strokeWidth={0.3} opacity={stripO} />
      </Svg>

      {/* intro */}
      <T x={front} y={ROW_Y.dc - 4.8} size={3.6} anchor="end" weight={600} color={DC.color} o={counterO} scale={pop(t, b.n300, still, 1.45) * (1 + 0.12 * pulse(t, b.notX, 0.6))} className="tabular">
        <span style={{ display: "inline-block", minWidth: "4.2em", textAlign: "right" }}>{fill} 次</span>
      </T>
      {linTicks.map((v) => (
        <T key={v} x={xOf(v)} y={AXIS_Y + 2.8} size={2.4} color={MUTED} o={linLabelO} className="tabular">
          <M>{v === 0 ? "0" : v === OCEAN.unit ? "150 ms" : Math.round(v * 1000)}</M>
        </T>
      ))}

      {/* the ruler */}
      {decades.map((k) =>
        decadeName[k] ? (
          <T key={k} x={xlog(NS * 10 ** k)} y={AXIS_Y + 2.8} size={2.4} color={MUTED} o={enter(t, tickAt(k), 0.25) * gone} className="tabular">
            <M>{decadeName[k]}</M>
          </T>
        ) : null,
      )}
      <T x={(cellA + cellB) / 2} y={AXIS_Y + 3.3} size={2.4} weight={600} o={cellO} className="tabular">
        <M>×10</M>
      </T>
      {TIERS.map((tr) => (
        <T key={tr.name} x={(xlog(tr.from) + xlog(tr.to)) / 2} y={TIER_Y + 3} size={2.8} weight={600} o={enter(t, b[tr.beat] + 0.1) * gone}>
          {tr.name}
        </T>
      ))}
      <T x={XO + 1.6} y={TIER_Y + 3} size={2.4} anchor="start" color={MUTED} o={enter(t, b.light) * gone}>
        下限是光速
      </T>
      <T x={95} y={4.4} size={2.8} anchor="end" weight={600} o={enter(t, b.oneNs) * gone} className="tabular">
        把 1 ns 当成 1 秒
      </T>

      {/* row names */}
      {ITEMS.map((it) => {
        const at = it.key === "dc" ? b.dcIntro : rows[it.key].bar
        return (
          <T key={it.key} x={20} y={ROW_Y[it.key]} size={2.6} anchor="end" o={enter(t, at, 0.3) * gone}>
            {it.label}
          </T>
        )
      })}

      {/* values, then human time for the three the narration names */}
      {ITEMS.map((it) => {
        const k = it.key
        const r = k === "dc" ? { value: b.dcV, human: b.hDc } : rows[k]
        const x = xOf(it.unit) + 1.3
        const flipped = r.human === undefined ? 0 : enter(t, r.human - 0.1, 0.2)
        const oMs = enter(t, r.value, 0.25) * gone * (r.human === undefined ? dim : 1 - flipped)
        const oH = r.human === undefined ? 0 : enter(t, r.human + 0.1, 0.25) * gone
        return (
          <React.Fragment key={k}>
            <T x={x} y={ROW_Y[k]} size={3} anchor="start" weight={600} color={it.color} o={oMs} scale={pop(t, r.value, still)} className="tabular">
              <M>{time(it.unit)}</M>
            </T>
            {r.human !== undefined && (
              <T x={x} y={ROW_Y[k]} size={3} anchor="start" weight={600} color={it.color} o={oH} scale={pop(t, r.human + 0.1, still, k === "ocean" ? 1.5 : 1.3)} className="tabular">
                {human(it.unit)}
              </T>
            )}
          </React.Fragment>
        )
      })}

      {/* the strip's labels */}
      <T x={LX0 - 2} y={STRIP_Y} size={2.4} anchor="end" color={MUTED} o={stripO * (1 - enter(t, b.outro - 0.4, 0.3))}>
        单价
      </T>
      <T x={xlog(DC.unit)} y={STRIP_Y + 3.3} size={2.6} weight={600} color={DC.color} o={stripO * (1 - enter(t, b.move, 0.2))} className="tabular">
        <M>{time(DC.unit)}</M>
      </T>
      <T x={xlog(CITY.unit)} y={STRIP_Y + 3.3} size={2.6} weight={600} color={CITY.color} o={enter(t, b.v30, 0.25)} scale={pop(t, b.v30, still)} className="tabular">
        <M>{time(CITY.unit)}</M>
      </T>
    </>
  )
}

/** N+1 on a linear axis: 21 queries one after another, stretched when the database moves, then sent together. */
function Waterfall({ t, b, still }: StageProps) {
  const landed = still ? t >= b.waste : t >= b.waste + 1.1
  if (!landed) return null

  const sp = (b.twenty + 0.25 - b.each) / (QUERIES - 2)
  const appear = (i: number) => (i === 0 ? -1 : b.each + (i - 1) * sp)
  // once the price has moved, the axis pulls back to make room for what is coming
  const zoom = still ? (t >= b.move ? 1 : 0) : easeInOut((t - (b.move + 0.9)) / 1.1)
  const k = Math.exp(lerp(Math.log(K0), Math.log(K1), zoom))
  const X = (s: number) => WX0 + s * k

  // the database moves: every query stretches in turn, 0.4 s each, pushing the ones after it
  const SD = 0.4
  const sp2 = (b.v630 - 0.3 - b.stretch - SD) / (QUERIES - 1)
  const q = (i: number) => (still ? (t >= b.stretch ? 1 : 0) : easeInOut((t - (b.stretch + i * sp2)) / SD))
  const d = Array.from({ length: QUERIES }, (_, i) => lerp(DC.unit, CITY.unit, q(i)))
  /** When each query starts while they run one after another. */
  const seq = d.map((_, i) => d.slice(0, i).reduce((a, x) => a + x, 0))

  // the cure: the details go out together once the list is back, then merge into one batch
  const slide = (i: number) => (still ? (t >= b.together ? 1 : 0) : easeInOut((t - (b.together - 0.05 + i * 0.012)) / 0.8))
  const merge = still ? (t >= b.batch ? 1 : 0) : easeInOut((t - (b.batch - 0.1)) / 0.8)
  const ghost = enter(t, b.together, 0.4)

  const ticksA = [0.005, 0.01]
  const ticksB = [0.2, 0.4, 0.6]
  const axisO = enter(t, b.waste + 0.9, 0.4)
  const early = 1 - enter(t, b.move + 0.6, 0.4)

  return (
    <>
      <Svg>
        {/* the long staircase it was, once the details go out together */}
        {ghost > 0.01 &&
          Array.from({ length: QUERIES - 1 }, (_, j) => {
            const i = j + 1
            return <rect key={i} x={X(seq[i])} y={wy(i) - WBAR / 2} width={d[i] * k} height={WBAR} rx={0.3} fill={CITY.color} stroke="none" opacity={0.14 * ghost} />
          })}
        {Array.from({ length: QUERIES }, (_, i) => {
          const a = appear(i)
          if (i > 0 && t < a) return null
          const land = i === 0 || still ? 1 : Math.min(1.08, spring(t, a))
          const start = i === 0 ? 0 : lerp(seq[i], d[0], slide(i))
          const y = i === 0 ? wy(0) : lerp(wy(i), BATCH_Y, merge)
          const h = i === 0 ? WBAR : lerp(WBAR, 2.2, merge)
          const w = Math.max(0.3, d[i] * k) * land
          return (
            <g key={i} opacity={i === 0 ? 1 : enter(t, a, 0.08)}>
              <rect x={X(start)} y={y - h / 2} width={w} height={h} rx={0.3} fill={DC.color} stroke="none" />
              {q(i) > 0.01 && <rect x={X(start)} y={y - h / 2} width={w} height={h} rx={0.3} fill={CITY.color} stroke="none" opacity={q(i)} />}
            </g>
          )
        })}
        {/* the time axis */}
        <g opacity={axisO}>
          <path d={`M${WX0} ${WAX} H${WX0 + 86}`} stroke={FAINT} strokeWidth={0.2} />
          {[0, ...ticksA].map((v) => (
            <path key={`a${v}`} d={`M${X(v)} ${WAX} v0.8`} stroke={FAINT} strokeWidth={0.2} opacity={v === 0 ? 1 : (1 - zoom) * (X(v) < 95 ? 1 : 0)} />
          ))}
          {ticksB.map((v) => (
            <path key={`b${v}`} d={`M${X(v)} ${WAX} v0.8`} stroke={FAINT} strokeWidth={0.2} opacity={zoom * (X(v) < 95 ? 1 : 0)} />
          ))}
        </g>
      </Svg>

      <T x={WX0} y={WAX + 2.8} size={2.4} color={MUTED} o={axisO} className="tabular">
        <M>0</M>
      </T>
      {ticksA.map((v) => (
        <T key={`a${v}`} x={X(v)} y={WAX + 2.8} size={2.4} color={MUTED} o={axisO * (1 - clamp01(zoom * 2.5)) * (X(v) < 92 ? 1 : 0)} className="tabular">
          <M>{v === 0.01 ? "10 ms" : Math.round(v * 1000)}</M>
        </T>
      ))}
      {ticksB.map((v) => (
        <T key={`b${v}`} x={X(v)} y={WAX + 2.8} size={2.4} color={MUTED} o={axisO * clamp01(zoom * 2.5 - 1.5) * (X(v) < 92 ? 1 : 0)} className="tabular">
          <M>{v === 0.6 ? "600 ms" : Math.round(v * 1000)}</M>
        </T>
      ))}

      {/* the waterfall's words */}
      <T x={WX0} y={WY0 - 2.3} size={2.4} anchor="start" color={MUTED} o={enter(t, b.list)}>
        列表
      </T>
      <T x={X(seq[10]) - 3.2} y={wy(10)} size={2.4} anchor="end" color={MUTED} o={enter(t, b.twenty) * early} className="tabular">
        {QUERIES - 1} 次详情
      </T>
      <T x={WX0} y={39.5} size={3.4} anchor="start" weight={600} o={enter(t, b.n1Name) * early}>
        N+1 查询
      </T>
      <T x={X(CURED) + 1.5} y={wy(10.5)} size={2.6} anchor="start" weight={600} color={CITY.color} o={enter(t, b.together + 0.5) * (1 - enter(t, b.batch - 0.1, 0.3))} className="tabular">
        {QUERIES - 1} 条同时发
      </T>
      <T x={X(CURED) + 1.5} y={BATCH_Y} size={2.6} anchor="start" weight={600} color={CITY.color} o={enter(t, b.batch + 0.4)}>
        合成一次批量查询
      </T>

      {/* the ledger: count × price */}
      <Ledger
        y={LEDGER_Y[0]}
        o={enter(t, b.n21, 0.3) * (1 - 0.6 * enter(t, b.v30, 0.4))}
        count={<span style={{ display: "inline-block", transform: `scale(${pop(t, b.n21, still)})` }}>{QUERIES} 次</span>}
        price={<span style={{ opacity: enter(t, b.n21 + 0.3) }}>{time(DC.unit)}</span>}
        eq={enter(t, b.v105 - 0.1)}
        result={time(SUM_DC)}
        resultO={enter(t, b.v105, 0.25)}
        resultScale={pop(t, b.v105, still)}
        color={DC.color}
      />
      <Ledger
        y={LEDGER_Y[1]}
        o={enter(t, b.v30, 0.3) * (1 - 0.6 * enter(t, b.two, 0.4))}
        count={`${QUERIES} 次`}
        price={<span style={{ display: "inline-block", color: CITY.color, transform: `scale(${pop(t, b.v30, still)})` }}>{time(CITY.unit)}</span>}
        eq={enter(t, b.v630 - 0.1)}
        result={time(SUM_CITY)}
        resultO={enter(t, b.v630, 0.25)}
        resultScale={pop(t, b.v630, still, 1.5)}
        color={LAT}
      />
      <Ledger
        y={LEDGER_Y[2]}
        o={enter(t, b.two, 0.3)}
        count={<span style={{ display: "inline-block", transform: `scale(${pop(t, b.two, still)})` }}>2 次</span>}
        price={time(CITY.unit)}
        eq={enter(t, b.two + 0.25)}
        eqSign="≈"
        result={time(CURED)}
        resultO={enter(t, b.two + 0.35, 0.25)}
        resultScale={pop(t, b.two + 0.35, still)}
        color={GOOD}
      />
    </>
  )
}

/** One line of "count × price = total", its "=" in a fixed column. */
function Ledger({
  y,
  o,
  count,
  price,
  eq,
  eqSign = "=",
  result,
  resultO,
  resultScale,
  color,
}: {
  y: number
  o: number
  count: React.ReactNode
  price: React.ReactNode
  eq: number
  eqSign?: string
  result: string
  resultO: number
  resultScale: number
  color: string
}) {
  if (o <= 0.001) return null
  return (
    <>
      <T x={EQ - 1.9} y={y} size={3.2} anchor="end" o={o} className="tabular">
        <span className="inline-flex items-baseline gap-[0.35em]">
          {count}
          <M>×</M>
          <M>{price}</M>
        </span>
      </T>
      <T x={EQ + 0.4} y={y} size={3.2} o={o * eq}>
        <M>{eqSign}</M>
      </T>
      <T x={EQ + 2.7} y={y} size={3.2} anchor="start" weight={600} color={color} o={o * resultO} scale={resultScale} className="tabular">
        <M>{result}</M>
      </T>
    </>
  )
}

export const film: FilmDef = {
  title: "延迟的数量级",
  audio,
  timing,
  poster: 29,
  Stage,
}

export default function LatencyNumbersFilm() {
  return <FilmPlayer film={film} />
}
