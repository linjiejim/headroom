import { NORMAL, POOL, SLOW, SLOW_SHARE, timeoutTheory } from "@/widgets/resilience/timeout"
import { FilmPlayer } from "../../FilmPlayer"
import { M, Scene, Svg, T, World, camera, clamp01, enter, lerp, type FilmDef, type StageProps } from "../../kit"
import { Axes, Big, ERR, FAINT, GOOD, LAT, MUTED, Outro, REQ, Server, Stream, behindOutro, during, land, move, pathOf } from "../../parts"
import timing from "./timing.json"
import audio from "./audio.mp3"

/*
 * 超时. The pool of forty threads is the hero; the timeout is the one knob.
 *
 *   one call out of a hundred never comes back, its thread turns red and stays → a clock runs to 30 s, two more red
 *     threads each second, until the pool is full and the normal ones have nowhere to go (held)
 *   → the pool shrinks to the top, the seconds it waited become a time axis: the timeout is a line on it, sliding left,
 *     and the pool above empties as it goes (timeoutTheory, the lab's own numbers)
 *   → the downstream's real latencies rise on that axis: the line first cuts into the slow ones, then settles after them
 *   → the camera goes down to three nested calls: the inner one gives up first; if it doesn't, the end is wasted.
 */

const COLS = 10
const CELL = 4.2
const T0 = 0.01
const T1 = 40
const AX = { x0: 12, x1: 90, y0: 47, y1: 25 }
const tx = (s: number) => lerp(AX.x0, AX.x1, Math.log(s / T0) / Math.log(T1 / T0))
/** Density per octave of the calls that do come back: the normal ones and the slow 2%, the slow drawn five times as high so they can be seen. */
const hump = (d: typeof NORMAL, s: number) => (d.cdf(s * 1.05) - d.cdf(s / 1.05)) / Math.log(1.05 * 1.05)
const AXIS = Array.from({ length: 90 }, (_, i) => T0 * (T1 / T0) ** (i / 89))
const NORMAL_PATH = pathOf(AXIS.map((s) => [tx(s), AX.y0 - 21 * hump(NORMAL, s)] as const))
const SLOW_PATH = pathOf(AXIS.map((s) => [tx(s), AX.y0 - 21 * 5 * SLOW_SHARE * hump(SLOW, s)] as const))

function Stage({ t, b, still }: StageProps) {
  const secs = t < b.two ? 0.5 : t < b.sixty ? lerp(0.5, 11, clamp01((t - b.two) / (b.sixty - b.two))) : lerp(11, 30, clamp01((t - b.sixty) / (b.full - b.sixty)))
  const up = move(t, b.shorter - 0.2, 1.0, still)
  // the timeout's way: 30 s → 0.1 s (too short) → 1.2 s
  const tau = t < b.shrink ? 30 : t < b.toofar ? 30 * (3 / 30) ** move(t, b.shrink, 1.8, still) : t < b.right ? 3 * (0.12 / 3) ** move(t, b.slow - 0.6, 2.0, still) : 0.12 * (1.2 / 0.12) ** move(t, b.right + 0.6, 1.8, still)
  const held = up > 0 ? timeoutTheory(tau, 0.01, 200).held : 9
  const stuck = up > 0 ? Math.max(0, held - 9) : t < b.never ? 0 : t < b.pile ? 1 : Math.min(60, 1 + 2 * secs)
  const red = Math.min(POOL, Math.round(stuck))
  const blue = Math.min(POOL - red, up > 0 ? Math.round(Math.min(9, held)) : 9)
  const px = lerp(29, 29, up)
  const py = lerp(13, 5, up)
  const k = lerp(1, 0.72, up)
  const curve = enter(t, b.toofar - 0.3, 0.8)
  const cam = camera(t, [{ t: 0, x: 50, y: 28.125 }, { t: b.nested - 0.3, x: 50, y: 88, dur: 1.2 }], still)
  const upper = 1 - enter(t, b.nested - 0.1, 0.5)
  const lower = enter(t, b.nested + 0.3, 0.5)
  const good = move(t, b.first - 0.2, 0.9, still)
  const bad = enter(t, b.waste - 0.2, 0.4)
  return (
    <>
      <Scene o={behindOutro(t, b.outro)}>
        <World cam={cam}>
          <Scene o={upper}>
            <Svg>
              <g opacity={enter(t, 0.3, 0.5)}>
                {Array.from({ length: POOL }, (_, i) => {
                  const c = i % COLS
                  const r = Math.floor(i / COLS)
                  const on = i < red ? ERR : i < red + blue ? REQ : "var(--muted)"
                  return <rect key={i} x={px + c * CELL * k} y={py + r * CELL * k} width={(CELL - 0.7) * k} height={(CELL - 0.7) * k} rx={0.6 * k} fill={on} stroke="none" />
                })}
                {up < 1 && <g opacity={1 - up}><Stream t={t} from={[9, 21]} to={[27, 21]} n={red >= POOL ? 0 : 6} /><Stream t={t} from={[73, 21]} to={[79, 21]} n={red >= POOL ? 0 : 3} /></g>}
                {red >= POOL && up < 0.5 && [0, 1, 2, 3, 4].map((i) => <circle key={i} cx={25 - i * 2.4} cy={21} r={0.9} fill="var(--background)" stroke={ERR} strokeWidth={0.3} />)}
              </g>
              <Axes x0={AX.x0} x1={AX.x1} y0={AX.y0} y1={AX.y0} p={up} />
              {curve > 0 && (
                <g opacity={curve}>
                  <path d={`${NORMAL_PATH}V${AX.y0}H${AX.x0}Z`} fill={LAT} fillOpacity={0.22} stroke={LAT} strokeWidth={0.4} />
                  <path d={`${SLOW_PATH}V${AX.y0}H${AX.x0}Z`} fill={LAT} fillOpacity={0.35} stroke={LAT} strokeWidth={0.4} />
                </g>
              )}
              {up > 0 && (
                <g opacity={up}>
                  <path d={`M${tx(tau)} ${AX.y0 + 0.6}V${AX.y1}`} stroke={t > b.tail ? GOOD : t > b.cut - 0.2 && t < b.right ? ERR : "currentColor"} strokeWidth={0.5} />
                  {[0.1, 1, 10].map((s) => <path key={s} d={`M${tx(s)} ${AX.y0}v0.9`} stroke={FAINT} strokeWidth={0.24} />)}
                </g>
              )}
            </Svg>
            <Server x={86} y={21} w={14} label="下游" o={enter(t, 0.3) * (1 - up)} color={t > b.never ? ERR : undefined} />
            <T x={px + 21 * k - 0.4} y={lerp(9.6, 2.6, up)} size={2.6} color={MUTED} o={enter(t, 0.4) * (1 - up)}>
              线程，一共 <M>{POOL}</M> 个
            </T>
            <T x={50} y={35.5} size={3} color={ERR} weight={600} o={during(t, b.wait - 0.2, b.pile)}>
              一直等，最多等 <M>30</M> 秒
            </T>
            <T x={41} y={36} size={3.4} anchor="end" color={LAT} weight={600} o={during(t, b.two - 0.2, b.spread - 0.2)} className="tabular">
              第 <M>{Math.round(Math.min(30, secs))}</M> 秒
            </T>
            <T x={46} y={36} size={3.4} anchor="start" color={ERR} weight={600} o={during(t, b.two - 0.2, b.spread - 0.2)} className="tabular">
              卡住 <M>{Math.round(Math.min(60, 2 * secs))}</M> 个
            </T>
            <Big x={50} y={44} t={t} at={b.full} until={b.shorter - 0.2} still={still} color={ERR} size={4.6}>
              {t < b.down - 0.1 ? "全占满了" : "上游停了"}
            </Big>
            <T x={74} y={11} size={3} anchor="start" weight={600} color={held > POOL ? ERR : GOOD} o={up} className="tabular">
              要用 <M>{Math.round(held)}</M> 个线程
            </T>
            {[0.1, 1, 10].map((s) => (
              <T key={s} x={tx(s)} y={AX.y0 + 3} size={2.4} color={MUTED} o={up} className="tabular">
                <M>{s < 1 ? "100 ms" : `${s} s`}</M>
              </T>
            ))}
            <T x={tx(tau)} y={AX.y1 - 1.8} size={2.6} weight={600} o={up} color={t > b.tail ? GOOD : undefined} className="tabular">
              超时 <M>{tau >= 10 ? Math.round(tau) : tau.toFixed(1)}</M> 秒
            </T>
            <T x={tx(0.034)} y={AX.y0 - 6} size={2.6} color={LAT} weight={600} o={curve}>
              正常
            </T>
            <T x={tx(0.55)} y={AX.y0 - 5.2} size={2.6} color={LAT} weight={600} o={curve}>
              慢一点的
            </T>
            <T x={tx(4)} y={34} size={3.4} color={ERR} weight={600} o={during(t, b.cut - 0.1, b.right + 0.4)} scale={land(t, b.cut, still)}>
              都被砍掉
            </T>
            <T x={tx(8)} y={34} size={3.4} color={GOOD} weight={600} o={enter(t, b.tail)} scale={land(t, b.tail, still)}>
              只砍真卡住的
            </T>
          </Scene>
          <Scene o={lower}>
            <Svg>
              {["网关", "服务 A", "服务 B"].map((_, i) => {
                const start = 24 + i * 5
                const end = lerp(80 + i * 5, 80 - i * 9, good)
                return (
                  <g key={i} stroke="none">
                    <rect x={start} y={74 + i * 9} width={end - start} height={5} rx={0.8} fill={i ? REQ : "var(--muted-foreground)"} fillOpacity={0.75} />
                    {i > 0 && <rect x={80} y={74 + i * 9} width={5 * i} height={5} rx={0.8} fill={ERR} opacity={Math.max(1 - good, bad)} />}
                  </g>
                )
              })}
              <path d="M80 71V101" stroke={ERR} strokeWidth={0.4} strokeDasharray="1 0.8" />
            </Svg>
            {["网关", "服务 A", "服务 B"].map((name, i) => (
              <T key={name} x={22} y={76.5 + i * 9} size={2.8} anchor="end" weight={600}>
                {name}
              </T>
            ))}
            <T x={80} y={68.6} size={2.6} color={ERR}>
              用户已经收到报错
            </T>
            <T x={50} y={106} size={3.4} weight={600} color={bad > 0.5 ? ERR : GOOD} o={enter(t, b.first)}>
              {bad > 0.5 ? "红的那段，做完也没人要" : "里层先放弃"}
            </T>
          </Scene>
        </World>
      </Scene>
      <Outro t={t} at={b.outro} drag={b.drag} still={still}>
        把超时往左拖，看线程放出来
      </Outro>
    </>
  )
}

export const film: FilmDef = { title: "超时", audio, timing, poster: 23, Stage }

export default function TimeoutsFilm() {
  return <FilmPlayer film={film} />
}
