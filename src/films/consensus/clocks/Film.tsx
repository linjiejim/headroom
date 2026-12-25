import { FilmPlayer } from "../../FilmPlayer"
import { M, Scene, Svg, T, enter, lerp, type FilmDef, type StageProps } from "../../kit"
import { Big, ERR, FAINT, GOOD, LAT, MUTED, Outro, PAPER, REQ, SEC, behindOutro, during, land, move } from "../../parts"
import timing from "./timing.json"
import audio from "./audio.mp3"

/*
 * 时钟不可信. Two clocks above, two orders below: what happened, and what the stamps say. A thread joins each write to
 * its stamp; where two threads cross, the wrong one is kept.
 *
 *   two writes, a moment apart; the threads hang straight → the second clock is wound back 20 ms, its stamp slides left
 *     past the first: the threads cross, the later write goes red (held)
 *   → the whole second, twenty writes, one crossing in it → both clocks wander and jump
 *   → the hands fall off and the faces become counters; the second one asks first (a round trip), gets 17, writes 18:
 *     the threads uncross for good.
 */

const CA = { x: 26, y: 11 }
const CB = { x: 74, y: 11 }
const TOP = 28
const LOW = 45
const XA = 47
const XB = 57
/** One second at ten writes a second on the axis: the pair in the middle is the one that crosses. */
const MANY: [number, 0 | 1][] = [[16, 0], [22, 1], [27, 1], [33, 0], [39, 1], [47, 0], [57, 1], [64, 0], [70, 1], [78, 0], [85, 1], [91, 0]]

function Face({ x, y, a, color, digits, o }: { x: number; y: number; a: number; color: string; digits: number; o: number }) {
  const r = 6.4
  const hand = (deg: number, len: number) => `M${x} ${y}L${x + len * Math.sin((deg * Math.PI) / 180)} ${y - len * Math.cos((deg * Math.PI) / 180)}`
  return (
    <g opacity={o}>
      <circle cx={x} cy={y} r={r} fill={PAPER} stroke={color} strokeWidth={0.45} />
      <g opacity={1 - digits}>
        {[0, 90, 180, 270].map((d) => <path key={d} d={`M${x + 5.2 * Math.sin((d * Math.PI) / 180)} ${y - 5.2 * Math.cos((d * Math.PI) / 180)}L${x + 5.9 * Math.sin((d * Math.PI) / 180)} ${y - 5.9 * Math.cos((d * Math.PI) / 180)}`} strokeWidth={0.3} />)}
        <path d={hand(a / 12 + 300, 3)} strokeWidth={0.6} strokeLinecap="round" />
        <path d={hand(a, 4.6)} stroke={color} strokeWidth={0.5} strokeLinecap="round" />
      </g>
    </g>
  )
}

function Stage({ t, b, still }: StageProps) {
  const lines = enter(t, b.intro + 0.4, 0.5)
  const back = move(t, b.behind - 0.2, 0.9, still)
  const counter = move(t, b.number - 0.2, 0.9, still)
  const fix = move(t, b.bigger - 0.3, 1.0, still)
  const crossed = back > 0.6 && fix < 0.5
  const many = enter(t, b.silent - 0.1, 0.5) * (1 - enter(t, b.count - 0.3, 0.4))
  const wob = t > b.drift && t < b.count ? Math.sin((t - b.drift) * 2) * 9 : 0
  const jump = t > b.jump && t < b.count ? -42 * move(t, b.jump, 0.25, still) : 0
  const base = still ? 40 : t * 12
  // the later write's stamp: straight below it, then 20 ms early, then its number puts it back
  const stampB = lerp(lerp(XB, XA - 7, back), XB, fix)
  const wA = move(t, b.intro + 0.9, 0.7, still)
  const wB = move(t, b.again - 0.5, 0.7, still)
  const ask = b.ask - 0.3
  const trip = t > ask && t < ask + 1.6 ? (t - ask) / 1.6 : -1
  const again = t > b.trip - 0.2 && t < b.trip + 1.5 ? (t - b.trip + 0.2) / 1.7 : -1
  const go = trip >= 0 ? trip : again
  const lost = crossed && t > b.drop - 0.1
  return (
    <>
      <Scene o={behindOutro(t, b.outro)}>
        <Svg>
          <Face {...CA} a={base + wob * 0.6} color={REQ} digits={counter} o={enter(t, 0.3)} />
          <Face {...CB} a={base - 70 * back + wob * -1 + jump} color={SEC} digits={counter} o={enter(t, 0.3)} />
          <g opacity={lines}>
            <path d={`M12 ${TOP}H94M12 ${LOW}H94`} stroke={FAINT} strokeWidth={0.26} />
            {many > 0 && MANY.map(([x, who], i) => (who === 0 || x !== XB) && x !== XA ? (
              <g key={i} opacity={many * enter(t, b.silent + i * 0.12, 0.2)}>
                <path d={`M${x} ${TOP}L${who ? x - 3.4 : x} ${LOW}`} stroke={who ? SEC : REQ} strokeWidth={0.25} opacity={0.6} />
                <circle cx={x} cy={TOP} r={0.9} fill={who ? SEC : REQ} stroke="none" />
                <circle cx={who ? x - 3.4 : x} cy={LOW} r={0.9} fill={who ? SEC : REQ} stroke="none" />
              </g>
            ) : null)}
            {/* the two that matter */}
            {wA > 0 && <path d={`M${XA} ${TOP}L${XA} ${lerp(TOP, LOW, wA)}`} stroke={REQ} strokeWidth={0.4} />}
            {wB > 0 && <path d={`M${XB} ${TOP}L${lerp(XB, stampB, wB)} ${lerp(TOP, LOW, wB)}`} stroke={lost ? ERR : SEC} strokeWidth={0.4} />}
            {wA > 0 && [TOP, LOW].map((y) => <circle key={y} cx={XA} cy={y} r={1.5} fill={REQ} stroke="none" opacity={y === TOP ? 1 : wA} />)}
            {wB > 0 && <circle cx={XB} cy={TOP} r={1.5} fill={SEC} stroke="none" />}
            {wB > 0.9 && <circle cx={stampB} cy={LOW} r={1.5} fill={lost ? PAPER : SEC} stroke={lost ? ERR : "none"} strokeWidth={0.6} />}
          </g>
          {/* asking what the count is */}
          {counter > 0.5 && <path d={`M${CA.x + 7} 11H${CB.x - 7}`} stroke={FAINT} strokeWidth={0.24} strokeDasharray="0.9 0.7" opacity={enter(t, b.ask - 0.4)} />}
          {go >= 0 && <circle cx={go < 0.5 ? lerp(CB.x - 7, CA.x + 7, go * 2) : lerp(CA.x + 7, CB.x - 7, go * 2 - 1)} cy={11} r={1.1} fill={go < 0.5 ? LAT : GOOD} stroke="none" />}
        </Svg>
        {[CA, CB].map((c, i) => (
          <T key={i} x={c.x} y={c.y} size={4.4} weight={600} color={i ? SEC : REQ} o={counter} scale={land(t, i ? b.ask + 1.4 : b.number + 0.4, still)} className="tabular">
            <M>{i ? (t < ask + 1.6 ? "?" : 18) : 17}</M>
          </T>
        ))}
        {[CA, CB].map((c, i) => (
          <T key={i} x={c.x + (i ? 9 : -9)} y={c.y} size={2.6} anchor={i ? "start" : "end"} weight={600} color={i ? SEC : REQ} o={enter(t, 0.4)}>
            服务器 {i ? "B" : "A"}
          </T>
        ))}
        <T x={10} y={TOP - 3.4} size={2.4} anchor="start" color={MUTED} o={lines}>
          真实的先后
        </T>
        <T x={10} y={LOW + 3.6} size={2.4} anchor="start" color={MUTED} o={enter(t, b.stamp - 0.4)}>
          {counter > 0.5 ? "按号码排" : "按戳排"}
        </T>
        <T x={XA} y={TOP - 3.6} size={2.8} weight={600} color={REQ} o={enter(t, b.intro + 0.9) * (1 - many)}>
          先改
        </T>
        <T x={XB + 1} y={TOP - 3.6} size={2.8} weight={600} color={SEC} o={enter(t, b.again - 0.4) * (1 - many)}>
          后改
        </T>
        <T x={CB.x} y={20.4} size={2.8} weight={600} color={ERR} o={during(t, b.behind, b.silent)}>
          慢了 <M>20 ms</M>
        </T>
        <T x={XA + 4} y={LOW + 4.6} size={3.4} anchor="start" weight={600} color={ERR} o={during(t, b.firstone - 0.1, b.rule)}>
          留下的是先改的
        </T>
        <Big x={XA + 4} y={LOW + 4.8} t={t} at={b.drop} until={b.silent + 0.2} still={still} color={ERR} size={3.8} anchor="start">
          后改的，被扔了
        </Big>
        <Big x={64} y={LOW + 5} t={t} at={b.lost} until={b.drift + 0.4} still={still} color={ERR} size={4}>
          <M>20</M> 次丢 <M>1</M> 次
        </Big>
        <T x={50} y={11} size={3.2} weight={600} color={LAT} o={during(t, b.off - 0.1, b.count - 0.2)}>
          {t < b.jump - 0.1 ? "会走偏" : "会往回跳"}
        </T>
        <Big x={64} y={LOW + 5} t={t} at={b.bigger} until={b.price} still={still} color={GOOD} size={3.8}>
          后改的，号码更大
        </Big>
        <T x={50} y={6.4} size={2.8} weight={600} color={LAT} o={enter(t, b.trip - 0.1)}>
          多一个来回
        </T>
        <T x={64} y={LOW + 5} size={3.2} weight={600} color={MUTED} o={enter(t, b.notime - 0.1)}>
          只管先后，不管几点
        </T>
      </Scene>
      <Outro t={t} at={b.outro} drag={b.drag} still={still}>
        把钟差拖大，看线什么时候交叉
      </Outro>
    </>
  )
}

export const film: FilmDef = { title: "时钟不可信", audio, timing, poster: 19, Stage }

export default function ClocksFilm() {
  return <FilmPlayer film={film} />
}
