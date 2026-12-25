import { hash01 } from "@/lab/random"
import { FilmPlayer } from "../../FilmPlayer"
import { M, Scene, Svg, T, enter, lerp, type FilmDef, type StageProps } from "../../kit"
import { Axes, Big, Database, ERR, FAINT, GOOD, LAT, MUTED, Outro, PAPER, Packet, Server, Stream, behindOutro, during, land, move, pathOf } from "../../parts"
import timing from "./timing.json"
import audio from "./audio.mp3"

/*
 * 健康检查与摘除. Twenty servers as a grid on the right, the balancer on the left, time below.
 *
 *   one of twenty dies and the dots keep going to it → a line of time: a question every ten seconds, three crosses, off:
 *     25 s on average, 2500 requests (the lesson's (F − ½)·I at 100 a second)
 *   → the time line's two ends become two axes: how long until found against how many good ones taken off a day; the point
 *     slides along the lab's trade-off as the rule tightens, and good servers in the grid blink out
 *   → a database behind all of them stutters: the whole grid goes, then comes back to no less than half.
 */

const N = 20
const gx = (i: number) => 53 + (i % 5) * 8.6
const gy = (i: number) => 8 + Math.floor(i / 5) * 6.6
const BAD = 7
const Q = 0.01
const wrongly = (I: number, F: number) => ((N - 1) * 86_400 * (1 - Q) * Q ** F) / I
const detect = (I: number, F: number) => (F - 0.5) * I
const AX = { x0: 14, x1: 46, y0: 50, y1: 25 }
// both axes in decades: 0.5 to 60 s, 0.01 to 100 000 a day
const ax = (s: number) => lerp(AX.x0, AX.x1, Math.log(s / 0.4) / Math.log(60 / 0.4))
const ay = (n: number) => lerp(AX.y0, AX.y1, Math.log(Math.max(0.01, n) / 0.01) / Math.log(100_000 / 0.01))
/** From every 10 s, 3 misses to every second, 1 miss: the rule tightening. */
const RULES = Array.from({ length: 41 }, (_, k) => k / 40).map((p) => ({ I: 10 ** (1 - p), F: 3 - 2 * p }))
const WAY = pathOf(RULES.map(({ I, F }) => [ax(detect(I, F)), ay(wrongly(I, F))] as const))
const TL = { x0: 14, x1: 46, y: 34 }

function Stage({ t, b, still }: StageProps) {
  const dead = enter(t, b.dies - 0.1, 0.3)
  const off = enter(t, b.remove - 0.1, 0.4)
  const line = enter(t, b.ask, 0.5) * (1 - enter(t, b.eager - 0.2, 0.5))
  const plot = enter(t, b.eager, 0.6) * (1 - enter(t, b.deep - 0.2, 0.4))
  const tight = move(t, b.once - 0.2, 2.6, still) * (1 - 0.55 * move(t, b.fair - 0.3, 1.2, still))
  const rule = RULES[Math.round(tight * 40)]
  const probe = [0, 1, 2].map((k) => move(t, b.rule + 0.4 + k * 0.95, 0.6, still))
  const db = enter(t, b.deep, 0.5)
  const gone = enter(t, b.gone - 0.2, 0.3)
  const capped = enter(t, b.half - 0.3, 0.5)
  const calm = t > b.trade + 0.4
  const state = (i: number) => {
    if (gone > 0) return capped > 0.5 ? (i % 2 ? "off" : "on") : "off"
    if (i === BAD && t < b.eager) return off > 0.5 ? "off" : dead > 0.5 ? "dead" : "on"
    if (t > b.blink - 0.2 && t < b.deep) return hash01(i, Math.floor(t * 2.2), 3) < (calm ? 0.04 : 0.2) ? "off" : "on"
    return "on"
  }
  return (
    <>
      <Scene o={behindOutro(t, b.outro)}>
        <Svg>
          <g opacity={enter(t, 0.3, 0.6)}>
            {/* what still goes to the dead one */}
            {dead > 0 && off < 1 && [0, 1, 2].map((i) => <Packet key={i} p={((t * 1.1 + i / 3) % 1) + 0.001} from={[48, 14]} to={[gx(BAD) - 4, gy(BAD)]} color={ERR} hollow />)}
            {Array.from({ length: N }, (_, i) => {
              const s = state(i)
              return (
                <g key={i}>
                  <rect x={gx(i) - 3.6} y={gy(i) - 2.4} width={7.2} height={4.8} rx={0.8} fill={PAPER} stroke="none" />
                  <rect x={gx(i) - 3.6} y={gy(i) - 2.4} width={7.2} height={4.8} rx={0.8} fill={s === "on" ? GOOD : s === "dead" ? ERR : "var(--muted)"} fillOpacity={s === "on" ? 0.75 : s === "dead" ? 0.85 : 1} stroke={s === "off" ? FAINT : "none"} strokeWidth={0.25} strokeDasharray="0.7 0.5" />
                </g>
              )
            })}
            <Stream t={t} from={[25, 14]} to={[48, 14]} n={8} />
          </g>
          {/* the questions on a line of time */}
          <g opacity={line}>
            <path d={`M${TL.x0} ${TL.y}H${TL.x1}`} stroke={FAINT} strokeWidth={0.26} />
            <path d={`M${TL.x0} ${TL.y - 1.4}v2.8`} stroke={ERR} strokeWidth={0.5} />
            {[5, 15, 25].map((s, k) => {
              const x = lerp(TL.x0, TL.x1, s / 30)
              return probe[k] > 0 ? (
                <g key={s} opacity={Math.min(1, probe[k] * 2)}>
                  <path d={`M${x} ${TL.y - 1}v2`} strokeWidth={0.3} />
                  {probe[k] > 0.7 && <path d={`M${x - 1.2} ${TL.y - 5.4}l2.4 2.4m0 -2.4l-2.4 2.4`} stroke={ERR} strokeWidth={0.6} />}
                </g>
              ) : null
            })}
            {t > b.t25 - 0.3 && <rect x={TL.x0} y={TL.y + 2.6} width={(TL.x1 - TL.x0) * (25 / 30) * move(t, b.t25 - 0.3, 0.8, still)} height={1.6} rx={0.4} fill={ERR} stroke="none" />}
          </g>
          {/* found fast against taken off wrongly */}
          {plot > 0 && (
            <g opacity={plot}>
              <Axes {...AX} p={1} />
              <path d={WAY} stroke={FAINT} strokeWidth={0.4} strokeDasharray="1 0.8" fill="none" />
              <circle cx={ax(detect(rule.I, rule.F))} cy={ay(wrongly(rule.I, rule.F))} r={1.5} fill={LAT} stroke="none" />
            </g>
          )}
          {db > 0 && [0, 1, 2, 3, 4].map((c) => <path key={c} d={`M${gx(c)} 31.6L74 41`} stroke={gone > 0.5 && capped < 0.5 ? ERR : FAINT} strokeWidth={0.26} opacity={db} />)}
        </Svg>
        <Server x={18} y={14} w={14} label="负载均衡" size={2.5} o={enter(t, 0.3)} />
        <Database x={74} y={46.4} w={16} h={10} label="数据库" color={gone > 0.5 && capped < 0.5 ? ERR : undefined} o={db} />
        <T x={18} y={21.4} size={2.8} weight={600} color={LAT} o={during(t, b.poke - 0.1, b.rule)}>
          你还好吗？
        </T>
        <T x={gx(BAD)} y={gy(BAD)} size={2.4} weight={600} color="var(--background)" o={dead * (1 - off)}>
          挂了
        </T>
        <T x={TL.x0} y={TL.y + 7} size={2.4} anchor="start" color={MUTED} o={line} className="tabular">
          每 <M>10</M> 秒问一次
        </T>
        <T x={lerp(TL.x0, TL.x1, 25 / 30) + 2} y={TL.y - 4.2} size={2.8} anchor="start" weight={600} color={GOOD} o={during(t, b.remove, b.eager - 0.3)}>
          摘掉
        </T>
        <Big x={30} y={47} t={t} at={b.t25} until={b.eager - 0.3} still={still} color={ERR} size={5}>
          <M>25</M> 秒{t > b.lost - 0.1 ? <>，<M>2500</M> 个</> : ""}
        </Big>
        <T x={AX.x1} y={AX.y0 + 3} size={2.4} anchor="end" color={MUTED} o={plot}>
          多久发现，越右越慢
        </T>
        <T x={AX.x0 + 1} y={AX.y1 - 2} size={2.4} anchor="start" color={MUTED} o={plot}>
          一天冤枉几次
        </T>
        <T x={AX.x1 + 3} y={39} size={3.2} anchor="start" weight={600} color={LAT} o={plot} className="tabular">
          <M>{detect(rule.I, rule.F) < 10 ? detect(rule.I, rule.F).toFixed(1) : Math.round(detect(rule.I, rule.F))}</M> 秒发现
        </T>
        <T x={AX.x1 + 3} y={44} size={3.2} anchor="start" weight={600} color={wrongly(rule.I, rule.F) > 100 ? ERR : GOOD} o={plot * enter(t, b.blink - 0.2)} className="tabular" scale={land(t, b.wrong, still)}>
          一天冤枉 <M>{wrongly(rule.I, rule.F) >= 10_000 ? `${(wrongly(rule.I, rule.F) / 10_000).toFixed(1)} 万` : wrongly(rule.I, rule.F) >= 1 ? Math.round(wrongly(rule.I, rule.F)) : wrongly(rule.I, rule.F).toFixed(1)}</M> 次
        </T>
        <T x={32} y={40} size={3.4} weight={600} color={ERR} o={during(t, b.gone - 0.1, b.half - 0.4)} scale={land(t, b.gone, still)}>
          全摘光了
        </T>
        <T x={32} y={40} size={3.4} weight={600} color={GOOD} o={enter(t, b.half - 0.1)} scale={land(t, b.half, still)}>
          最多摘一半
        </T>
      </Scene>
      <Outro t={t} at={b.outro} drag={b.drag} still={still}>
        拖间隔和次数，看两边此消彼长
      </Outro>
    </>
  )
}

export const film: FilmDef = { title: "健康检查与摘除", audio, timing, poster: 23, Stage }

export default function HealthChecksFilm() {
  return <FilmPlayer film={film} />
}
