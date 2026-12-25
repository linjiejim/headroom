import { HORIZON, OUTAGE_FROM, OUTAGE_TO, RATE, simulateBreaker, stateAt } from "@/widgets/resilience/breaker"
import { FilmPlayer } from "../../FilmPlayer"
import { M, Scene, Svg, T, clamp01, enter, glide, lerp, type FilmDef, type StageProps } from "../../kit"
import { Big, ERR, FAINT, GOOD, LAT, MUTED, Outro, PAPER, REQ, Server, Stream, behindOutro, during, land, move } from "../../parts"
import timing from "./timing.json"
import audio from "./audio.mp3"

/*
 * 熔断与降级. A wire with a switch in it, and under it the minute the lab simulates.
 *
 *   the stream runs into a dead service, every call hanging a second → a switch grows into the wire and flips open: the
 *     stream turns down at it into a card with a stand-in answer
 *   → the strip below draws the breaker's states from the lab's run (outage 15–35 s, 50%, 5 s): open, a probe, open
 *     again; the count of knocks falls from 2000 to what the run let through (held) → a probe works, the switch closes
 *   → the second strip: a healthy service at 10% errors, the line at 20%: it flips over and over for nothing.
 */

const RUN = simulateBreaker({ enabled: true, threshold: 0.5, cooldown: 5, noise: 0.02 })
const JUMPY = simulateBreaker({ enabled: true, threshold: 0.2, cooldown: 5, noise: 0.1 })
const X0 = 14
const X1 = 92
const sx = (s: number) => lerp(X0, X1, s / HORIZON)
const COLOR = { closed: GOOD, open: ERR, half: LAT }

function Strip({ run, y, upto }: { run: typeof RUN; y: number; upto: number }) {
  return (
    <>
      <rect x={X0} y={y} width={X1 - X0} height={3.4} rx={0.6} fill="var(--muted)" stroke="none" />
      {[{ t: 0, s: "closed" as const }, ...run.states].map((s, i, all) => {
        const end = Math.min(upto, i + 1 < all.length ? all[i + 1].t : HORIZON)
        // a probe lasts a second at most: give it enough width to be seen
        return end > s.t ? <rect key={i} x={sx(s.t)} y={y} width={Math.max(s.s === "half" ? 0.9 : 0.1, sx(end) - sx(s.t))} height={3.4} fill={COLOR[s.s]} stroke="none" /> : null
      })}
    </>
  )
}

function Stage({ t, b, still }: StageProps) {
  // the run's clock, driven by what is being said
  const keys: [number, number][] = [[b.open - 0.3, 10], [b.half, 15.6], [b.cut, 16.6], [b.probe, 19], [b.single, 21.6], [b.again, 22.8], [b.saved, 30], [b.heal, 36], [b.shut + 0.6, 40], [b.wrong - 0.2, 60]]
  let clock = 0
  if (t >= keys[0][0]) {
    clock = 60
    for (let i = 1; i < keys.length; i++)
      if (t < keys[i][0]) {
        clock = lerp(keys[i - 1][1], keys[i][1], clamp01((t - keys[i - 1][0]) / (keys[i][0] - keys[i - 1][0])))
        break
      }
  }
  const strip = enter(t, b.open - 0.4, 0.5)
  const wrongClock = 60 * move(t, b.noise - 0.8, 3.4, still)
  const inWrong = t >= b.wrong - 0.1
  const sw = enter(t, b.trip - 0.3, 0.5)
  const open = inWrong ? wrongClock > 0 && stateAt(JUMPY, wrongClock) !== "closed" : t < b.fuse ? false : t < b.open ? t > b.trip && t < b.breaker + 0.6 : t < b.cut ? false : t < b.shut
  const lever = open ? glide(t, inWrong ? t - 1 : t < b.open ? b.trip : b.cut, 0, 1, 0.3) : t > b.shut && !inWrong ? 1 - move(t, b.shut, 0.3, still) : 0
  const dead = t < b.works - 0.6 && !inWrong ? enter(t, b.dead - 0.1, 0.3) : 1 - enter(t, b.works - 0.6, 0.3)
  const card = open && t > b.instant - 0.6
  const y = 15
  const probing = [b.single, b.works - 0.5].map((at) => move(t, at, 0.7, still))
  const knocks = Math.round(RUN.reachedInOutage)
  return (
    <>
      <Scene o={behindOutro(t, b.outro)}>
        <Svg>
          <g opacity={enter(t, 0.3, 0.5)}>
            <Stream t={t} from={[21, y]} to={[43, y]} n={8} />
            <path d={`M44 ${y}L${lerp(56, 53.8, lever)} ${lerp(y, y - 7, lever)}`} stroke={sw > 0.5 ? (open ? ERR : GOOD) : FAINT} strokeWidth={lerp(0.22, 0.9, sw)} strokeLinecap="round" />
            {!open && <Stream t={t} from={[44, y]} to={[73, y]} n={dead > 0.5 && t > b.wait ? 14 : 9} color={dead > 0.5 ? ERR : REQ} hollow={dead > 0.5} speed={dead > 0.5 && t > b.wait ? 3 : 9} line={sw < 0.5} />}
            {card && <Stream t={t} from={[44, y + 0.6]} to={[44, 24.6]} n={5} color={GOOD} />}
            {sw > 0 && (
              <g opacity={sw}>
                <path d={`M57 ${y}H73`} stroke={FAINT} strokeWidth={0.22} />
                <circle cx={44} cy={y} r={0.9} fill={PAPER} strokeWidth={0.35} />
                <circle cx={56} cy={y} r={0.9} fill={PAPER} strokeWidth={0.35} />
              </g>
            )}
            {open && probing.map((p, i) => (p > 0 && p < 1 ? <circle key={i} cx={lerp(44, 73, p)} cy={y} r={1.1} fill={LAT} stroke="none" /> : null))}
            {card && <rect x={33} y={25} width={22} height={6.4} rx={1} fill={PAPER} stroke={GOOD} strokeWidth={0.4} />}
          </g>
          <g opacity={strip}>
            <rect x={sx(OUTAGE_FROM)} y={35.6} width={sx(OUTAGE_TO) - sx(OUTAGE_FROM)} height={1.2} fill={ERR} fillOpacity={0.5} stroke="none" />
            <Strip run={RUN} y={38} upto={clock} />
          </g>
          <g opacity={enter(t, b.wrong - 0.1, 0.4)}>
            <Strip run={JUMPY} y={47} upto={wrongClock} />
          </g>
        </Svg>
        <Server x={14} y={y} w={14} label="你的服务" size={2.5} o={enter(t, 0.3)} />
        <Server x={81} y={y} w={16} label="下游" dead={dead} color={dead > 0.5 ? ERR : undefined} o={enter(t, 0.3)} />
        <T x={58.5} y={7} size={3.4} weight={600} color={ERR} o={during(t, b.knock - 0.1, b.wait + 0.3)} className="tabular">
          每秒 <M>{RATE}</M> 次
        </T>
        <T x={58.5} y={7} size={3.4} weight={600} color={LAT} o={during(t, b.one - 0.1, b.fuse)} className="tabular">
          每次白等 <M>1</M> 秒
        </T>
        <T x={14} y={23.6} size={2.6} weight={600} color={ERR} o={during(t, b.stuck - 0.1, b.open)}>
          线程都在等
        </T>
        <T x={50} y={3.8} size={2.8} weight={600} color={open ? ERR : GOOD} o={enter(t, b.breaker - 0.1)}>
          {open ? "熔断器：断开" : "熔断器：合着"}
        </T>
        <T x={44} y={28.2} size={2.8} weight={600} color={GOOD} o={card ? 1 : 0} scale={land(t, b.instant - 0.3, still)}>
          {t > b.plan - 0.2 ? "事先写好的回答" : "替代的回答"}
        </T>
        <T x={X0 - 1} y={39.7} size={2.4} anchor="end" color={MUTED} o={strip}>
          状态
        </T>
        <T x={sx((OUTAGE_FROM + OUTAGE_TO) / 2)} y={33.6} size={2.4} color={ERR} o={strip * (1 - during(t, b.instant - 0.6, b.heal))} className="tabular">
          下游挂了 <M>20</M> 秒
        </T>
        <T x={sx(21.8)} y={44} size={2.6} weight={600} color={LAT} o={during(t, b.single - 0.1, b.saved)}>
          试一个
        </T>
        <Big x={76} y={29} t={t} at={b.fewer} until={b.heal} still={still} color={GOOD} size={4.6}>
          <M>2000 → {knocks}</M>
        </Big>
        <T x={sx(38)} y={44} size={2.8} weight={600} color={GOOD} o={during(t, b.shut - 0.1, b.wrong - 0.2)}>
          合上了
        </T>
        <T x={X0} y={52.6} size={2.6} anchor="start" color={MUTED} o={enter(t, b.wrong + 0.3)} className="tabular">
          下游没坏，平时错 <M>10%</M>，线划在 <M>20%</M>
        </T>
        <T x={X1} y={52.6} size={3} anchor="end" weight={600} color={ERR} o={enter(t, b.scare - 0.1)} scale={land(t, b.scare, still)}>
          乱跳 <M>{JUMPY.falseTrips}</M> 次
        </T>
      </Scene>
      <Outro t={t} at={b.outro} drag={b.drag} still={still}>
        把阈值往下拖，看它什么时候乱跳
      </Outro>
    </>
  )
}

export const film: FilmDef = { title: "熔断与降级", audio, timing, poster: 22, Stage }

export default function CircuitBreakersFilm() {
  return <FilmPlayer film={film} />
}
