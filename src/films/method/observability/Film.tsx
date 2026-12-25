import { BUDGET, INCIDENTS, MINUTES, errorRateAt, pages, requestsAt, simulateMonth } from "@/widgets/method/alerts"
import { FilmPlayer } from "../../FilmPlayer"
import { M, Scene, Svg, T, clamp01, enter, lerp, type FilmDef, type StageProps } from "../../kit"
import { Axes, Big, ERR, FAINT, GOOD, LAT, MUTED, Outro, SEC, behindOutro, during, land, move, pathOf } from "../../parts"
import timing from "./timing.json"
import audio from "./audio.mp3"

/*
 * 可观测性. The month of the lab, on one time axis from start to end.
 *
 *   error rate over thirty days: a tall thin spike, a low wide step, a scatter of tiny ones → a line at 1%, and the month
 *     plays: every tiny one that crosses rings → the axes close in on the wide step, which runs just under the line (held)
 *   → the chart folds down to a strip, and what is left of the month's budget is drawn over it, falling with every error: a
 *     notch at the spike (a bell four minutes in), a long slope at the step (a bell after four hours), nothing to see at the
 *     tiny ones; it ends the month just above zero (held).
 */

const [A, B] = INCIDENTS
const D = 1440
interface Data {
  spikes: { at: number; minutes: number; rate: number }[]
  left: [number, number][]
  rings: number[]
}
let data: Data | undefined
/** The lab's month: its error rate, the pages of the 1% line, and what is left of the budget. */
function month(): Data {
  if (data) return data
  const spikes: Data["spikes"] = []
  const left: [number, number][] = [[0, 1]]
  let [all, spent] = [0, 0]
  for (let m = 0; m < MINUTES; m++) all += requestsAt(m)
  for (let m = 0; m < MINUTES; m++) {
    const rate = errorRateAt(m)
    spent += requestsAt(m) * rate
    if (rate > 0.001 && !(m >= B.start && m < B.start + B.minutes)) {
      const last = spikes.at(-1)
      if (last && last.at + last.minutes === m) last.minutes++
      else spikes.push({ at: m, minutes: 1, rate })
    }
    if (m % 180 === 179 || m === A.start || m === A.start + A.minutes || m === B.start) left.push([m + 1, 1 - spent / (all * BUDGET)])
  }
  data = { spikes, left, rings: pages(simulateMonth(), { mode: "threshold", threshold: 0.01 }).filter((p) => !p.incident).map((p) => p.at) }
  return data
}
const FOUND_A = 4
const FOUND_B = 282

function Bell({ x, y, s = 1, color, o = 1 }: { x: number; y: number; s?: number; color: string; o?: number }) {
  return (
    <g opacity={o} transform={`translate(${x} ${y}) scale(${s})`} fill={color} stroke="none">
      <path d="M-1.5 0.8C-1 0.3 -1 -0.2 -1 -0.6A1 1 0 0 1 1 -0.6C1 -0.2 1 0.3 1.5 0.8Z" />
      <circle cx={0} cy={1.25} r={0.42} />
    </g>
  )
}

function Stage({ t, b, still }: StageProps) {
  const p = (at: number, d = 0.7) => move(t, at, d, still)
  const { spikes, left, rings } = month()
  const fold = p(b.jar - 0.4, 1)
  const zoom = p(b.miss - 0.9, 1.2) * (1 - p(b.budget - 0.1, 0.8))
  const [d0, d1] = [lerp(0, 18.5, zoom), lerp(30, 24, zoom)]
  const [r0, r1] = [lerp(-4, -2.7, zoom), lerp(-0.4, -1.55, zoom)]
  const CH = { x0: 11, x1: 91, y0: lerp(43, 51, fold), y1: lerp(12, 44, fold) }
  const X = (m: number) => lerp(CH.x0, CH.x1, (m / D - d0) / (d1 - d0))
  const Y = (rate: number) => Math.max(CH.y1, Math.min(CH.y0, lerp(CH.y0, CH.y1, (Math.log10(rate) - r0) / (r1 - r0))))
  const on = (m: number) => X(m) >= CH.x0 - 0.01 && X(m) <= CH.x1 + 0.01
  // what the month has shown so far, in the first pass; then the bells of the 1% line
  const seen = p(b.intro + 0.2, 1.4)
  const sweep = t < b.bad ? -1 : MINUTES * clamp01((t - b.bad) / (b.wake + 0.9 - b.bad))
  const rung = rings.filter((m) => m <= sweep)
  const line = p(b.line - 0.1, 0.7)
  const lineO = enter(t, b.line - 0.1) * (1 - fold)
  // the budget: plays the month at the narrator's pace
  const keys: [number, number][] = [[b.rate - 0.3, 0], [b.fast + 0.2, 7 * D], [b.drain - 0.1, A.start], [b.p1 + 0.4, A.start + 60], [b.slow + 0.1, 19 * D], [b.leak - 0.2, B.start], [b.p2 + 0.3, B.start + B.minutes], [b.quiet, MINUTES]]
  let now = t < keys[0][0] ? 0 : MINUTES
  for (let i = 1; i < keys.length; i++) if (t >= keys[i - 1][0] && t < keys[i][0]) now = lerp(keys[i - 1][1], keys[i][1], clamp01((t - keys[i - 1][0]) / (keys[i][0] - keys[i - 1][0])))
  const BD = { x0: CH.x0, x1: CH.x1, y0: 38, y1: 11 }
  const L = (v: number) => lerp(BD.y0, BD.y1, v)
  const upto = left.filter(([m]) => m <= now)
  const next = left[upto.length]
  const lastPt = upto.at(-1)!
  const here = next ? lerp(lastPt[1], next[1], (now - lastPt[0]) / (next[0] - lastPt[0])) : lastPt[1]
  const pts = [...upto, [now, here] as [number, number]].map(([m, v]) => [X(m), L(v)] as [number, number])
  const budget = enter(t, b.jar - 0.1)
  const at = (m: number) => left.find(([x]) => x >= m)![1]
  return (
    <>
      <Scene o={behindOutro(t, b.outro)}>
        <Svg>
          <Axes {...CH} p={p(0.2)} />
          {/* the quiet background, the tiny ones, the spike */}
          <path d={`M${CH.x0} ${Y(0.0002)}H${lerp(CH.x0, CH.x1, seen)}`} stroke={MUTED} strokeWidth={0.35} opacity={1 - zoom} />
          {spikes.filter((s) => on(s.at)).map((s) => {
            const big = s.at === A.start
            const o = big ? enter(t, b.fierce - 0.1) : enter(t, b.intro + 0.2 + (1.4 * s.at) / MINUTES)
            const h = big ? p(b.fierce - 0.1, 0.4) : 1
            return <path key={s.at} d={`M${X(s.at)} ${CH.y0}V${lerp(CH.y0, Y(s.rate), h)}`} stroke={big ? ERR : FAINT} strokeWidth={big ? 0.9 : 0.36} opacity={o} />
          })}
          {/* the wide one */}
          <path d={`M${X(B.start)} ${CH.y0}V${Y(B.rate)}H${X(B.start + B.minutes * p(b.mild - 0.1, b.twodays + 0.4 - b.mild))}V${CH.y0}Z`} fill={LAT} fillOpacity={0.75} stroke="none" opacity={enter(t, b.mild - 0.1, 0.2)} />
          <path d={`M${X(B.start + B.minutes / 2)} 11.2V${Y(B.rate) - 0.8}`} stroke={LAT} strokeWidth={0.3} strokeDasharray="0.8 0.6" opacity={during(t, b.twodays - 0.2, b.bad - 0.2)} />
          {/* the line */}
          <path d={`M${CH.x0} ${Y(0.01)}H${lerp(CH.x0, CH.x1, line)}`} stroke={ERR} strokeWidth={0.45} strokeDasharray="1.5 1" opacity={lineO} />
          {rung.filter(on).map((m) => <Bell key={m} x={X(m)} y={CH.y1 - 3} s={lerp(1.7, 1.05, enter(t, b.bad + ((b.wake + 0.9 - b.bad) * m) / MINUTES, 0.4))} color={ERR} o={(1 - zoom) * (1 - fold)} />)}
          {sweep >= 0 && sweep < MINUTES && <path d={`M${X(sweep)} ${CH.y1 - 1}V${CH.y0}`} stroke={ERR} strokeWidth={0.25} opacity={0.6} />}
          {/* the budget */}
          {budget > 0 && (
            <g opacity={budget}>
              <Axes {...BD} p={p(b.jar - 0.1)} />
              <path d={`M${BD.x0} ${L(1)}L${lerp(BD.x0, BD.x1, p(b.rate - 0.1))} ${lerp(L(1), L(0), p(b.rate - 0.1))}`} stroke={MUTED} strokeWidth={0.35} strokeDasharray="1.2 1" />
              <path d={`${pathOf(pts)}V${BD.y0}H${BD.x0}Z`} fill={SEC} fillOpacity={0.14} stroke="none" />
              <path d={pathOf(pts)} stroke={SEC} strokeWidth={0.65} fill="none" strokeLinejoin="round" />
              {now < MINUTES && <circle cx={pts.at(-1)![0]} cy={pts.at(-1)![1]} r={0.9} fill={SEC} stroke="none" />}
              <Bell x={X(A.start + FOUND_A) + 3.4} y={L(at(A.start)) - 2.6} s={lerp(2.6, 1.7, enter(t, b.p1 - 0.1, 0.4))} color={ERR} o={enter(t, b.p1 - 0.1, 0.2)} />
              <Bell x={X(B.start + FOUND_B) + 3} y={L(at(B.start + FOUND_B)) - 2.8} s={lerp(2.6, 1.7, enter(t, b.p2 - 0.1, 0.4))} color={ERR} o={enter(t, b.p2 - 0.1, 0.2)} />
            </g>
          )}
        </Svg>
        <T x={CH.x0} y={CH.y1 - 8} size={2.4} anchor="start" color={MUTED} o={enter(t, 0.6) * (1 - enter(t, b.wake - 1.4, 0.3)) }>
          一个月的错误率
        </T>
        <T x={CH.x0 + 0.5} y={41.6} size={2.2} anchor="start" color={MUTED} o={enter(t, b.rate)}>
          错误率
        </T>
        {[1, 10, 20, 30].map((d) => (
          <T key={d} x={X(d === 1 ? 0 : d * D)} y={CH.y0 + 2.5} size={2.2} color={MUTED} o={(on(d === 1 ? 0 : d * D) ? 1 : 0) * enter(t, 0.5) * (1 - zoom) * (1 - fold)} className="tabular">
            {d} 号
          </T>
        ))}
        <T x={X(A.start)} y={9} size={3} weight={600} color={ERR} o={during(t, b.fierce + 0.2, b.bad - 0.2)}>
          20%，15 分钟
        </T>
        <T x={X(B.start + B.minutes / 2)} y={9} size={3} weight={600} color={LAT} o={during(t, b.twodays - 0.2, b.bad - 0.2)}>
          0.8%，两天
        </T>
        <T x={CH.x0 - 1} y={Y(0.01)} size={2.8} anchor="end" weight={600} color={ERR} o={lineO}>
          <M>1%</M>
        </T>
        <Big x={50} y={49.5} t={t} at={b.wake} until={b.miss - 0.9} still={still} color={ERR} size={4}>
          误报 {rung.length} 次
        </Big>
        <Big x={X(B.start + B.minutes / 2)} y={Y(B.rate) + 9} t={t} at={b.miss + 0.2} until={b.budget} still={still} size={3.8}>
          0.8%，差一点
        </Big>
        <T x={BD.x0} y={7} size={3} anchor="start" weight={600} color={SEC} o={budget}>
          这个月还能错多少
        </T>
        <T x={BD.x1} y={7} size={3.4} anchor="end" weight={600} color={here < 0.3 ? ERR : SEC} o={enter(t, b.rate - 0.2)} className="tabular">
          <M>{Math.max(0, here * 100).toFixed(0)}%</M>
        </T>
        <T x={74} y={L(0) - 2} size={2.3} anchor="end" color={MUTED} o={during(t, b.rate + 0.4, b.fast - 0.1)}>
          匀着花，刚好到月底
        </T>
        <T x={X(A.start) + 6.8} y={L(at(A.start)) - 2.4} size={2.8} anchor="start" weight={600} color={ERR} o={enter(t, b.p1)} scale={land(t, b.p1, still, 1.15)}>
          4 分钟
        </T>
        <T x={X(B.start + FOUND_B) + 6.4} y={L(at(B.start + FOUND_B)) - 2.6} size={2.8} anchor="start" weight={600} color={ERR} o={enter(t, b.p2)} scale={land(t, b.p2, still, 1.15)}>
          4 个多小时
        </T>
        <T x={30} y={33} size={3.2} weight={600} color={GOOD} o={enter(t, b.quiet)} scale={land(t, b.quiet, still, 1.15)}>
          误报 0 次
        </T>
      </Scene>
      <Outro t={t} at={b.outro} drag={b.drag} still={still}>
        先拖那条线，再换成看花得多快
      </Outro>
    </>
  )
}

export const film: FilmDef = { title: "可观测性", audio, timing, poster: 48, Stage }

export default function ObservabilityFilm() {
  return <FilmPlayer film={film} />
}
