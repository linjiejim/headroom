import * as React from "react"
import { trace } from "@/lab/colors"
import { envelope, rows as envelopeRows } from "@/widgets/estimation/EnvelopeLab"
import { FilmPlayer } from "../../FilmPlayer"
import { M, Scene, Svg, T, clamp01, easeInOut, enter, lerp, pulse, spring, type FilmDef, type StageProps } from "../../kit"
import timing from "./timing.json"
import audio from "./audio.mp3"

const REQ = trace.request
const ERR = trace.error
const GOOD = trace.good
const CAP = trace.capacity
const MUTED = "var(--muted-foreground)"
const FAINT = "var(--faint-foreground)"

/*
 * 估算：哪个数字先越过单机, 68 s. Two things carry the whole film:
 *   - one server: it is the question at the start (one machine or a hundred?), then waits in the corner as the
 *     yardstick, and at the end stands up as the line every number is measured against;
 *   - a ledger: each step is a line whose "=" sits in the same column; a new line pushes the old ones up, and the
 *     results ride along until the two that matter fly into the comparison.
 *
 *   one server ↔ a hundred → it parks in the corner
 *   → 1000 万 × 20 = 2 亿/天 → ÷ 86 400 (≈ 10 万) ≈ 2315/s → a day's traffic, the 2–3× band, × 3 = 6944/s
 *   → storage lands factor by factor (a burst): × 10% × 1 KB × 365 × 5 = 36.5 TB
 *   → the server becomes the line; four rows on a log scale; storage crosses first, requests just over
 *   → the two under the line dim: what you don't have to do (a hold) → "try it below".
 *
 * Numbers come from the lab's own model (src/widgets/estimation/EnvelopeLab.tsx), at its first preset.
 */

const INPUT = { dau: 1e7, perUser: 20, writeShare: 0.1, bytes: 1000, years: 5, peak: 3 }
const E = envelope(INPUT)
const ROWS = envelopeRows(INPUT).filter((r) => r.key !== "read")
const byKey = (k: string) => ROWS.find((r) => r.key === k)!

// ── the ledger: "=" at x 60, the current line at y 26, older lines 8 units up each ──
const EQ = 60
const LINE_Y = 26
const STEP = 8

function Stage({ t, b, still }: StageProps) {
  const starts = [b.dau, b.avg, b.peak, b.store]
  const levelOf = (i: number) => starts.slice(i + 1).reduce((n, s) => n + (still ? (t >= s ? 1 : 0) : easeInOut((t - s + 0.15) / 0.6)), 0)
  const toChart = still ? (t >= b.compare ? 1 : 0) : easeInOut((t - (b.compare - 0.3)) / 0.45)
  const chartIn = still ? (t >= b.compare ? 1 : 0) : enter(t, b.compare + 0.15, 0.5)
  const outro = enter(t, b.outro - 0.1, 0.6)
  const pop = (at: number) => (still || t < at ? 1 : lerp(1.35, 1, spring(t, at)))

  const line = (i: number) => {
    const lv = levelOf(i)
    return {
      y: LINE_Y - STEP * lv,
      scale: lerp(1, 0.72, clamp01(lv)),
      o: enter(t, starts[i] + 0.1, 0.3) * (1 - 0.55 * clamp01(lv)) * (1 - clamp01(lv - 2.2)) * (1 - toChart),
    }
  }
  const l = [0, 1, 2, 3].map(line)
  const tok = (at: number) => ({ opacity: enter(t, at, 0.3) })

  return (
    <>
      <Scene o={1 - 0.9 * outro}>
        <Machine t={t} b={b} still={still} />

        {/* L1 · 1000 万 × 20 = 2 亿次/天 */}
        <Ledger
          {...l[0]}
          left={
            <>
              <span style={tok(b.dauN)}>1000 万日活</span>
              <span style={tok(b.twenty)}>
                <M>×</M> 20 次/人
              </span>
            </>
          }
          eq={enter(t, b.perDay - 0.1)}
          result={
            <span className="inline-block" style={{ opacity: enter(t, b.perDay, 0.3), transform: `scale(${pop(b.perDay)})`, transformOrigin: "left center" }}>
              2 亿次/天
            </span>
          }
          resultColor={REQ}
          pulse={pulse(t, b.avg + 0.2, 0.8) + pulse(t, b.store, 0.8)}
        />

        {/* L2 · 2 亿 ÷ 86 400 ≈ 2315 次/秒 */}
        <Ledger
          {...l[1]}
          left={
            <>
              <span style={tok(b.avg + 0.2)}>2 亿</span>
              <span style={{ ...tok(b.secs), position: "relative", display: "inline-block" }}>
                <M>÷</M> 86 400 秒
                <span
                  data-film-text=""
                  style={{
                    position: "absolute",
                    left: "50%",
                    top: "100%",
                    marginTop: "0.45em",
                    transform: "translateX(-50%)",
                    fontSize: "0.68em",
                    color: MUTED,
                    opacity: enter(t, b.round) * (1 - clamp01(levelOf(1))),
                  }}
                >
                  口算当成 10 万
                </span>
              </span>
            </>
          }
          eq={enter(t, b.avgN - 0.1)}
          eqSign="≈"
          result={
            <span className="inline-block" style={{ opacity: enter(t, b.avgN, 0.3), transform: `scale(${pop(b.avgN)})`, transformOrigin: "left center" }}>
              {Math.round(E.avg)} 次/秒
            </span>
          }
          resultColor={REQ}
          note={<span style={{ opacity: enter(t, b.avgN + 0.4) }}>平均</span>}
        />

        {/* L3 · 2315 × 3 ≈ 6944 次/秒, over a day of traffic */}
        <Day t={t} b={b} o={(1 - toChart) * (1 - enter(t, b.store - 0.2, 0.5))} />
        <Ledger
          {...l[2]}
          left={
            <>
              <span style={tok(b.peak + 0.1)}>{Math.round(E.avg)}</span>
              <span style={tok(b.x3)}>
                <M>×</M> 3
              </span>
            </>
          }
          eq={enter(t, b.k7 - 0.1)}
          eqSign="≈"
          result={null}
          note={<span style={{ opacity: enter(t, b.k7 + 0.3) }}>高峰</span>}
        />

        {/* L4 · storage, factor by factor */}
        <Ledger
          {...l[3]}
          size={2.8}
          left={
            <>
              <span style={tok(b.store + 0.1)}>2 亿次/天</span>
              <span style={{ ...tok(b.write), display: "inline-block", transform: `scale(${pop(b.write)})` }}>
                <M>×</M> 10%
              </span>
              <span style={{ ...tok(b.kb), display: "inline-block", transform: `scale(${pop(b.kb)})` }}>
                <M>×</M> 1 KB
              </span>
              <span style={{ ...tok(b.years), display: "inline-block", transform: `scale(${pop(b.years)})` }}>
                <M>×</M> 365 天 <M>×</M> 5 年
              </span>
            </>
          }
          eq={enter(t, b.tb - 0.1)}
          result={null}
        />

        {/* the two results that matter: they stay put in the ledger, then fly into the chart */}
        <Carried t={t} b={b} still={still} at={b.k7} from={{ y: l[2].y, scale: l[2].scale }} row={0} o={1 - clamp01(levelOf(2) - 2.2)} />
        <Carried t={t} b={b} still={still} at={b.tb} from={{ y: l[3].y, scale: l[3].scale }} row={2} o={1} />

        <Chart t={t} b={b} still={still} o={chartIn} />
      </Scene>

      <Scene o={outro}>
        <T x={50} y={24} size={6} weight={600} dy={still ? 0 : (1 - enter(t, b.outro, 0.5)) * 1.6}>
          动手试试
        </T>
        <T x={50} y={32.5} size={2.8} color={MUTED} o={enter(t, b.swap)}>
          换几个业务，看看谁先越线
        </T>
        <Svg>
          <g opacity={enter(t, b.swap + 0.3)} transform={`translate(0 ${still ? 0 : Math.sin(t * 3.2) * 0.6})`} strokeWidth={0.45}>
            <path d="M50 38 V45 M47.6 42.6 L50 45 L52.4 42.6" />
          </g>
        </Svg>
      </Scene>
    </>
  )
}

function Ledger({
  y,
  scale,
  o,
  left,
  eq,
  eqSign = "=",
  result,
  resultColor,
  note,
  pulse: glow = 0,
  size = 3.4,
}: {
  y: number
  scale: number
  o: number
  left: React.ReactNode
  eq: number
  eqSign?: string
  result: React.ReactNode
  resultColor?: string
  note?: React.ReactNode
  pulse?: number
  size?: number
}) {
  if (o <= 0.001) return null
  return (
    <>
      <T x={EQ - 1.4} y={y} size={size} anchor="end" scale={scale} o={o} className="tabular">
        <span className="inline-flex items-baseline gap-[0.4em]">{left}</span>
      </T>
      <T x={EQ + 0.6} y={y} size={size} scale={scale} o={o * eq} anchor="middle">
        <M>{eqSign}</M>
      </T>
      {result && (
        <T x={EQ + 2.6} y={y} size={size} anchor="start" scale={scale} o={o} weight={600} color={resultColor} className="tabular">
          <span style={{ textShadow: glow > 0.01 ? `0 0 ${0.6 * glow}em currentColor` : undefined }}>{result}</span>
        </T>
      )}
      {note && (
        <T x={EQ + 2.6} y={y + size * 1.05} size={size * 0.62} anchor="start" scale={scale} o={o} color={MUTED}>
          {note}
        </T>
      )}
    </>
  )
}

// ── the chart: four rows on a log scale, the machine as the line ──
// rows at y 14 / 23 / 32 / 41; names at x 4; bars from x 32, ratio 10⁻³ → 10 across to x 90; the line at x 75.5.

const ROW_Y = [14, 23, 32, 41]
const ORDER = ["qps", "write", "storage", "bandwidth"]
const BX = 32
const PER_DECADE = 14.5
const bx = (ratio: number) => BX + (Math.log10(Math.max(ratio, 1e-3)) + 3) * PER_DECADE
const LINE_X = bx(1)

/** A result from the ledger flying to its row in the chart. */
function Carried({ t, b, still, at, from, row, o }: { t: number; b: StageProps["b"]; still: boolean; at: number; from: { y: number; scale: number }; row: number; o: number }) {
  const r = byKey(ORDER[row])
  const fly = still ? (t >= b.compare ? 1 : 0) : easeInOut((t - (b.compare - 0.1 + row * 0.08)) / 0.9)
  const x = lerp(EQ + 2.6, 4, fly)
  const y = lerp(from.y, ROW_Y[row] + 2, fly)
  const scale = lerp(from.scale, 0.8, fly)
  const size = 3.4
  const land = still || t < at ? 1 : lerp(1.35, 1, spring(t, at))
  return (
    <T x={x} y={y} size={size} anchor="start" scale={scale * (fly > 0 ? 1 : land)} o={enter(t, at, 0.3) * o * (fly > 0.5 ? 1 : 1)} weight={600} color={fly > 0.5 ? MUTED : REQ} className="tabular">
      {r.text}
    </T>
  )
}

function Chart({ t, b, still, o }: { t: number; b: StageProps["b"]; still: boolean; o: number }) {
  if (o <= 0.001 && t < b.compare) return null
  const grow = (i: number) => (still ? enter(t, b.each + i * 0.12) : easeInOut((t - (b.each + 0.1 + i * 0.16)) / 0.8))
  const first = byKey("storage")
  const under = (k: string) => byKey(k).ratio < 1
  const dimUnder = enter(t, b.notYet - 1.3, 0.5)
  const callout = (k: string) => (k === "write" ? b.far : k === "bandwidth" ? b.bw : -1)
  return (
    <>
      <Svg>
        {/* decades */}
        <g opacity={o * 0.8}>
          {[1e-3, 1e-2, 1e-1, 1, 10].map((r) => (
            <path key={r} d={`M${bx(r)} 9.5 V45.5`} stroke={FAINT} strokeWidth={0.15} strokeDasharray="0.5 0.9" opacity={r === 1 ? 0 : 1} />
          ))}
        </g>
        {ORDER.map((k, i) => {
          const r = byKey(k)
          const g = grow(i)
          const w = (bx(r.ratio) - BX) * g
          const over = r.ratio >= 1
          const hot = k === "storage" ? pulse(t, b.cross, 0.9) : 0
          const fade = under(k) ? 1 - 0.65 * dimUnder : 1
          return (
            <g key={k} opacity={o * fade}>
              <rect x={BX} y={ROW_Y[i] - 1.6} width={58} height={3.2} rx={0.6} fill="var(--muted)" stroke="none" opacity={0.6} />
              {w > 0.05 && <rect x={BX} y={ROW_Y[i] - 1.6 - hot * 0.5} width={w} height={3.2 + hot} rx={0.6} fill={over ? ERR : GOOD} stroke="none" />}
            </g>
          )
        })}
      </Svg>
      {ORDER.map((k, i) => {
        const r = byKey(k)
        const fade = under(k) ? 1 - 0.65 * dimUnder : 1
        const ratio = r.ratio >= 1 ? `${r.ratio.toFixed(2)} 倍` : r.ratio >= 0.01 ? `${Math.round(r.ratio * 100)}%` : `${(r.ratio * 100).toFixed(1)}%`
        return (
          <React.Fragment key={k}>
            <T x={4} y={ROW_Y[i] - 1.6} size={2.7} anchor="start" weight={600} o={o * fade} className="tabular">
              {r.name}
            </T>
            {/* the values the ledger didn't carry */}
            {(k === "write" || k === "bandwidth") && (
              <T x={4} y={ROW_Y[i] + 2} size={2.7} anchor="start" color={MUTED} o={o * fade} weight={600} className="tabular">
                {r.text}
              </T>
            )}
            <T
              x={bx(r.ratio) + 1.2}
              y={ROW_Y[i]}
              size={2.6}
              anchor="start"
              weight={600}
              color={r.ratio >= 1 ? ERR : MUTED}
              scale={callout(k) > 0 && !still && t >= callout(k) ? lerp(1.35, 1, spring(t, callout(k))) : 1}
              o={o * enter(t, b.each + 0.7 + i * 0.16) * fade * (r.ratio < 1 && bx(r.ratio) + 8 > LINE_X ? 0 : 1)}
              className="tabular"
            >
              {ratio}
            </T>
            {r.ratio < 1 && bx(r.ratio) + 8 > LINE_X && (
              <T
                x={bx(r.ratio)}
                y={ROW_Y[i] + 3.6}
                size={2.4}
                anchor="middle"
                weight={t >= callout(k) && callout(k) > 0 ? 600 : undefined}
                color={t >= callout(k) && callout(k) > 0 ? "var(--foreground)" : MUTED}
                scale={callout(k) > 0 && !still && t >= callout(k) ? lerp(1.35, 1, spring(t, callout(k))) : 1}
                o={o * enter(t, b.each + 0.7 + i * 0.16) * fade}
                className="tabular"
              >
                {ratio}
              </T>
            )}
          </React.Fragment>
        )
      })}
      {/* what the narration says about each */}
      <T x={bx(first.ratio) - 0.5} y={ROW_Y[2] + 4} size={2.4} anchor="end" weight={600} color={ERR} o={o * enter(t, b.disks)} className="tabular">
        要 3 块多 10 TB 的盘
      </T>
      <T x={LINE_X + 1} y={ROW_Y[0] + 4} size={2.4} anchor="start" color={ERR} o={o * enter(t, b.plusOne)} className="tabular">
        多加 1 台应用服务器
      </T>
      <T x={4} y={50.5} size={2.6} anchor="start" weight={600} o={o * enter(t, b.notYet)}>
        没越线的，现在都不用做
      </T>
    </>
  )
}

/** The one machine: the question, then the yardstick in the corner, then the line. */
function Machine({ t, b, still }: StageProps) {
  // centre (50, 22), 14 × 10; a hundred small ones around it; parks at (89, 47); stands up as the line at x 75.5
  const land = still ? 1 : lerp(0.6, 1, spring(t, b.oneBox - 0.2))
  const grid = still ? (t >= b.hundredBox && t < b.mult ? 1 : 0) : easeInOut((t - (b.hundredBox - 0.15)) / 0.7) * (1 - easeInOut((t - (b.mult - 0.3)) / 0.6))
  const park = still ? (t >= b.mult ? 1 : 0) : easeInOut((t - (b.mult + 0.2)) / 0.9)
  const stand = still ? (t >= b.compare ? 1 : 0) : easeInOut((t - (b.machine - 0.7)) / 0.9)
  const cx = lerp(lerp(50, 89, park), LINE_X, stand)
  const cy = lerp(lerp(22, 46, park), 6.4, stand)
  const s = lerp(lerp(1, 0.42, park), 0.32, stand) * lerp(1, 0.25, grid)
  const o = enter(t, b.oneBox - 0.3, 0.3)
  const box = (x: number, y: number, k: number, key: React.Key, op = 1) => (
    <g key={key} transform={`translate(${x} ${y}) scale(${k})`} opacity={op}>
      <rect x={-7} y={-5} width={14} height={10} rx={1.2} fill="var(--background)" stroke={CAP} strokeWidth={0.4 / Math.max(k, 0.2)} />
      <path d="M-4.5 -1.6 H4.5 M-4.5 1.6 H4.5" stroke={CAP} strokeWidth={0.3 / Math.max(k, 0.2)} opacity={0.7} />
      <circle cx={4.6} cy={-3.2} r={0.55} fill={CAP} stroke="none" />
    </g>
  )
  const line = stand
  return (
    <>
      <Svg>
        {grid > 0.01 &&
          Array.from({ length: 100 }, (_, i) => {
            const gx = 50 + ((i % 10) - 4.5) * 4.6 * grid
            const gy = 24 + (Math.floor(i / 10) - 4.5) * 3.6 * grid
            return box(gx, gy, 0.25, i, grid)
          })}
        {line > 0.01 && <path d={`M${LINE_X} 9.4 V${lerp(9.4, 45.5, line)}`} stroke={CAP} strokeWidth={0.4} />}
        <g opacity={o * (1 - grid)}>{box(cx, cy, s * land, "one")}</g>
      </Svg>
      <T x={50} y={31} size={3} weight={600} color={CAP} o={o * (1 - grid) * (1 - park)}>
        1 台？
      </T>
      <T x={50} y={47.5} size={3} weight={600} color={CAP} o={grid}>
        100 台？
      </T>
      <T x={89} y={51} size={2.3} color={CAP} o={enter(t, b.mult + 0.8) * (1 - stand)}>
        一台机器
      </T>
      <T x={LINE_X + 3} y={6.4} size={2.5} anchor="start" weight={600} color={CAP} o={stand}>
        一台机器的能力
      </T>
    </>
  )
}

/** A day of traffic under the peak line: average, the usual 2–3× band, and the peak at 3×. */
function Day({ t, b, o }: { t: number; b: StageProps["b"]; o: number }) {
  if (o <= 0.001) return null
  const X0 = 8
  const X1 = 56
  const BASE = 50
  const UNIT = 4.6 // stage units per "1× the average"
  const px = (h: number) => X0 + ((X1 - X0) * h) / 24
  const py = (m: number) => BASE - m * UNIT
  const draw = easeInOut((t - (b.peakWord - 0.2)) / 1.4)
  const d = DAY.map(([h, m], i) => `${i ? "L" : "M"}${px(h).toFixed(2)} ${py(m).toFixed(2)}`).join("")
  const band = enter(t, b.x23 - 0.1, 0.5)
  const three = enter(t, b.x3 - 0.1, 0.4)
  const peakH = DAY.reduce((a, c) => (c[1] > a[1] ? c : a))[0]
  return (
    <>
      <Svg>
        <g opacity={o}>
          <rect x={X0} y={py(3)} width={X1 - X0} height={UNIT} fill={CAP} stroke="none" opacity={0.12 * band} />
          <path d={`M${X0} ${BASE} H${X1}`} stroke={FAINT} strokeWidth={0.2} opacity={draw > 0 ? 1 : 0} />
          <path d={`M${X0} ${py(1)} H${X1}`} stroke={MUTED} strokeWidth={0.2} strokeDasharray="0.8 0.7" opacity={enter(t, b.peakWord + 0.6)} />
          <path d={d} pathLength={1} strokeDasharray="1 1" strokeDashoffset={1 - draw} stroke={REQ} strokeWidth={0.4} opacity={draw > 0.001 ? 1 : 0} />
          <circle cx={px(peakH)} cy={py(3)} r={0.9} fill={REQ} stroke="none" opacity={three} />
        </g>
      </Svg>
      <T x={X1 + 1} y={py(1)} size={2.4} anchor="start" color={MUTED} o={o * enter(t, b.peakWord + 0.6)}>
        平均
      </T>
      <T x={X1 + 1} y={py(2.5)} size={2.4} anchor="start" color={CAP} weight={600} o={o * band} className="tabular">
        2–3 倍
      </T>
      <T x={X0} y={BASE + 2.4} size={2.2} anchor="start" color={MUTED} o={o * draw} className="tabular">
        0 点
      </T>
      <T x={X1} y={BASE + 2.4} size={2.2} anchor="end" color={MUTED} o={o * draw} className="tabular">
        24 点
      </T>
    </>
  )
}

/** One day of traffic, hourly, as multiples of the day's average: quiet at night, a lunch bump, an evening peak of exactly 3×. */
const DAY: [number, number][] = (() => {
  const shape = (h: number) => 0.18 + 0.55 * Math.exp(-(((h - 12.5) / 2.4) ** 2)) + 1.0 * Math.exp(-(((h - 21) / 2.1) ** 2)) + 0.25 * Math.exp(-(((h - 9) / 2) ** 2))
  const hs = Array.from({ length: 97 }, (_, i) => i / 4)
  // a power sharpens the peak until peak / mean = 3
  let lo = 0.5
  let hi = 4
  let pts: number[] = []
  for (let k = 0; k < 50; k++) {
    const p = (lo + hi) / 2
    pts = hs.map((h) => shape(h) ** p)
    const mean = pts.reduce((a, c) => a + c, 0) / pts.length
    if (Math.max(...pts) / mean > 3) hi = p
    else lo = p
  }
  const mean = pts.reduce((a, c) => a + c, 0) / pts.length
  return hs.map((h, i) => [h, pts[i] / mean] as [number, number])
})()

export const film: FilmDef = {
  title: "估算：哪个数字先越过单机",
  audio,
  timing,
  poster: 48.5,
  Stage,
}

export default function EnvelopeFilm() {
  return <FilmPlayer film={film} />
}
