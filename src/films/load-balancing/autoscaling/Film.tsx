import { BASE, S, SURGE, autoscale, countAt, traffic } from "@/widgets/load-balancing/autoscale"
import { FilmPlayer } from "../../FilmPlayer"
import { M, Scene, Svg, T, clamp01, enter, lerp, type FilmDef, type StageProps } from "../../kit"
import { Axes, Big, CAP, ERR, GOOD, LAT, MUTED, Outro, REQ, behindOutro, during, land, move, pathOf } from "../../parts"
import timing from "./timing.json"
import audio from "./audio.mp3"

/*
 * 弹性伸缩. One chart, three runs of the lab on it, and a fleet of small squares over it that is the capacity line.
 *
 *   the fleet breathes with the load → the clock slows: see, act, boot: three stretches of the same three minutes
 *   → the surge: the blue line climbs past the purple steps, and what is between them falls into the queue under the chart
 *     (held at its peak)
 *   → the same surge again with half the fleet idle: the steps start higher, nothing falls; again with a 30-second boot:
 *     the steps follow closely
 *   → an evening peak every day: the steps go up before it does.
 */

const SLOW = autoscale({ target: 0.6, startup: 180, cold: false })
const HALF = autoscale({ target: 0.5, startup: 180, cold: false })
const QUICK = autoscale({ target: 0.6, startup: 30, cold: false })
const FROM = 480
const TO = 1080
const CH = { x0: 12, x1: 90, y0: 38, y1: 14 }
const cx = (s: number) => lerp(CH.x0, CH.x1, (s - FROM) / (TO - FROM))
const cy = (v: number) => lerp(CH.y0, CH.y1, v / 80)
const stepsPath = (steps: { at: number; count: number }[], upto: number) => {
  let d = `M${cx(FROM)} ${cy(countAt(steps, FROM) / S)}`
  for (const s of steps) if (s.at > FROM && s.at <= upto) d += `H${cx(s.at).toFixed(2)}V${cy(s.count / S).toFixed(2)}`
  return `${d}H${cx(upto).toFixed(2)}`
}
const TRAFFIC = Array.from({ length: 121 }, (_, i) => FROM + ((TO - FROM) * i) / 120)
const LATE = SLOW.steps.find((s) => s.at > SURGE.from && s.count > SLOW.steps[0].count)!.at - SURGE.from

function Stage({ t, b, still }: StageProps) {
  const run = t < b.fifty - 0.2 ? SLOW : t < b.faster - 0.2 ? HALF : QUICK
  const seg = (keys: [number, number][]) => {
    if (t <= keys[0][0]) return keys[0][1]
    for (let i = 1; i < keys.length; i++) if (t < keys[i][0]) return lerp(keys[i - 1][1], keys[i][1], clamp01((t - keys[i - 1][0]) / (keys[i][0] - keys[i - 1][0])))
    return keys.at(-1)![1]
  }
  const now =
    run === SLOW ? seg([[b.surge - 0.2, FROM], [b.surge + 0.6, 600], [b.double, 720], [b.pct, 760], [b.queue + 0.6, 840], [b.queue + 2.2, 1040]])
    : run === HALF ? seg([[b.fifty, FROM], [b.half, 600], [b.spare + 1, 1000]])
    : seg([[b.faster, FROM], [b.quick + 0.4, 600], [b.fine + 0.6, 1000]])
  const chart = enter(t, b.surge - 0.6, 0.6) * (1 - enter(t, b.known - 0.2, 0.5))
  const q = run.queued
  const binOf = (s: number) => Math.min(q.length - 1, Math.floor((s / 2400) * q.length))
  const waiting = Math.round(q[binOf(now)])
  const breath = t < b.late ? 0.5 + 0.5 * Math.sin((t - 0.9) * 1.5 - 1.2) : 0.35
  const fleet = t < b.surge - 0.4 ? Math.round(lerp(6, 16, breath)) : 0
  const phases = [b.see, b.act, b.boot]
  const three = enter(t, b.late - 0.1, 0.4) * (1 - enter(t, b.surge - 0.5, 0.4))
  const day = enter(t, b.known, 0.6)
  const evening = (x: number) => 14 + 22 * Math.exp(-(((x - 0.68) / 0.13) ** 2)) + 6 * Math.exp(-(((x - 0.32) / 0.16) ** 2))
  const upto = move(t, b.known + 0.2, 3.2, still)
  const dx = (p: number) => lerp(CH.x0, CH.x1, p)
  const dy = (v: number) => lerp(44, 14, v / 46)
  return (
    <>
      <Scene o={behindOutro(t, b.outro)}>
        <Svg>
          {/* the fleet, breathing */}
          {t < b.surge && (
            <g opacity={enter(t, 0.3, 0.5) * (1 - enter(t, b.surge - 0.5, 0.4))}>
              {Array.from({ length: 16 }, (_, i) => (
                <rect key={i} x={18 + (i % 8) * 8.2} y={i < 8 ? 10 : 18} width={6.4} height={6} rx={0.9} fill={i < fleet ? CAP : "var(--muted)"} fillOpacity={i < fleet ? 0.8 : 1} stroke="none" />
              ))}
              {[0, 1, 2].map((k) => {
                const w = [14, 16, 42]
                const x = 14 + w.slice(0, k).reduce((a, c) => a + c, 0)
                return <rect key={k} x={x} y={36} width={(w[k] - 0.8) * move(t, phases[k] - 0.2, 0.9, still)} height={5} rx={0.7} fill={LAT} fillOpacity={[0.45, 0.7, 1][k]} stroke="none" opacity={three} />
              })}
            </g>
          )}
          {/* the surge */}
          <g opacity={chart}>
            <Axes x0={CH.x0} x1={CH.x1} y0={CH.y0} y1={CH.y1 - 1} p={1} />
            {TRAFFIC.map((s, i) => {
              const over = traffic.at(s) - countAt(run.steps, s) / S
              return s <= now && over > 0.2 ? <path key={i} d={`M${cx(s)} ${cy(traffic.at(s))}V${cy(countAt(run.steps, s) / S)}`} stroke={ERR} strokeWidth={0.8} opacity={0.45} /> : null
            })}
            <path d={stepsPath(run.steps, Math.max(FROM + 1, now))} stroke={CAP} strokeWidth={0.6} fill="none" />
            <path d={pathOf(TRAFFIC.filter((s) => s <= Math.max(FROM + 8, now)).map((s) => [cx(s), cy(traffic.at(s))] as const))} stroke={REQ} strokeWidth={0.6} fill="none" />
            {/* the queue under it: one cell for every twenty waiting */}
            {Array.from({ length: 38 }, (_, i) => <rect key={i} x={CH.x0 + i * 2.05} y={44} width={1.6} height={4} rx={0.3} fill={i < Math.round(waiting / 20) ? ERR : "var(--muted)"} stroke="none" />)}
          </g>
          {/* a day with a peak that is no surprise */}
          {day > 0 && (
            <g opacity={day}>
              <Axes x0={CH.x0} x1={CH.x1} y0={44} y1={13} p={1} />
              <path d={pathOf(Array.from({ length: 80 }, (_, i) => i / 79).filter((p) => p <= upto).map((p) => [dx(p), dy(evening(p))] as const))} stroke={REQ} strokeWidth={0.6} fill="none" />
              <path d={`M${dx(0)} ${dy(24)}H${dx(Math.min(0.46, upto))}${upto > 0.46 ? `V${dy(42)}H${dx(Math.min(0.88, upto))}` : ""}${upto > 0.88 ? `V${dy(24)}H${dx(upto)}` : ""}`} stroke={GOOD} strokeWidth={0.7} fill="none" />
            </g>
          )}
        </Svg>
        <T x={50} y={29} size={3} weight={600} color={CAP} o={enter(t, 0.5) * (1 - enter(t, b.late, 0.3))} className="tabular">
          <M>{fleet}</M> 台
        </T>
        {["看见", "动手", "开机、热身"].map((w, k) => (
          <T key={w} x={[20.6, 35.6, 64.6][k]} y={33} size={2.8} weight={600} color={LAT} o={three * enter(t, phases[k] - 0.1)}>
            {w}
          </T>
        ))}
        <Big x={50} y={47.4} t={t} at={b.minutes} until={b.surge - 0.4} still={still} color={LAT} size={4.6}>
          <M>{(LATE / 60).toFixed(1)}</M> 分钟
        </Big>
        <T x={CH.x0 + 1} y={11} size={2.4} anchor="start" color={MUTED} o={chart} className="tabular">
          每秒请求；平时 <M>{BASE}</M>，涨到 <M>40</M>
        </T>
        <T x={cx(now) + 1.2} y={cy(traffic.at(now)) + 1.2} size={2.6} anchor="start" weight={600} color={REQ} o={chart}>
          来的
        </T>
        <T x={CH.x1} y={11} size={2.6} anchor="end" weight={600} color={CAP} o={chart}>
          {run === HALF ? "紫线：扛得住的，平时只用一半" : run === QUICK ? "紫线：扛得住的，30 秒就位" : "紫线：扛得住的"}
        </T>
        <T x={CH.x0} y={51.4} size={2.8} anchor="start" weight={600} color={waiting > 40 ? ERR : GOOD} o={chart} className="tabular">
          排队 <M>{waiting}</M>
        </T>
        <Big x={cx(790)} y={cy(56)} t={t} at={b.pct} until={b.fifty - 0.2} still={still} color={ERR} size={4.4} anchor="end">
          <M>120%</M>
        </Big>
        <T x={CH.x1} y={51.4} size={3} anchor="end" weight={600} color={GOOD} o={during(t, b.spare + 0.4, b.faster - 0.2) + during(t, b.fine, b.known - 0.1)} scale={land(t, t < b.faster ? b.spare + 0.4 : b.fine, still)}>
          几乎不排队
        </T>
        <T x={dx(0.68)} y={dy(46) - 1.4} size={2.8} weight={600} color={REQ} o={day * enter(t, b.react)}>
          每天的晚高峰
        </T>
        <T x={dx(0.45)} y={dy(34)} size={3.4} weight={600} anchor="end" color={GOOD} o={enter(t, b.ahead - 0.1)} scale={land(t, b.ahead, still)}>
          提前加好
        </T>
      </Scene>
      <Outro t={t} at={b.outro} drag={b.drag} still={still}>
        先拖目标利用率，再拖启动时间
      </Outro>
    </>
  )
}

export const film: FilmDef = { title: "弹性伸缩", audio, timing, poster: 24, Stage }

export default function AutoscalingFilm() {
  return <FilmPlayer film={film} />
}
