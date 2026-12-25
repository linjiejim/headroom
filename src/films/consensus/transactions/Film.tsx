import { FilmPlayer } from "../../FilmPlayer"
import { M, Scene, Svg, T, clamp01, enter, lerp, type FilmDef, type StageProps } from "../../kit"
import { Big, CAP, ERR, FAINT, GOOD, LAT, MUTED, Outro, PAPER, Packet, REQ, SEC, Server, behindOutro, during, land, move } from "../../parts"
import timing from "./timing.json"
import audio from "./audio.mp3"

/*
 * 分布式事务. One coordinator, three services, and the time the stock row is held, as a bar along the foot of the stage.
 *
 *   three things to do, or none → the question goes out, three yeses come back, three locks close; go; they open: the bar is
 *     a sliver → the same again, but the coordinator dies right after the yeses: the locks stay, the bar runs on to ten
 *     seconds and buyers pile up at the stock (held)
 *   → one step at a time: each lock shuts and opens at once; the third step fails and the work is walked back, box by box
 *   → between taking the stock and settling, somebody looks: nine left, and no order yet.
 */

const C: [number, number] = [50, 8]
const X = [22, 50, 78]
const Y = 27
const NAMES = ["订单", "库存", "支付"]
const BAR = { x0: 14, x1: 88, y: 48 }

function Lock({ x, y, shut, color, o }: { x: number; y: number; shut: number; color: string; o: number }) {
  return (
    <g opacity={o}>
      <path d={`M${x - 1.1} ${y - 0.6}v-1.3a1.1 1.1 0 0 1 2.2 0${shut > 0.5 ? "v1.3" : ""}`} stroke={color} strokeWidth={0.5} fill="none" transform={shut > 0.5 ? undefined : `translate(0 -0.7)`} />
      <rect x={x - 1.8} y={y - 0.6} width={3.6} height={2.8} rx={0.5} fill={color} stroke="none" />
    </g>
  )
}

function Stage({ t, b, still }: StageProps) {
  const p = (at: number, d = 0.7) => move(t, at, d, still)
  const act = t < b.crash - 0.2 ? 1 : t < b.saga - 0.2 ? 2 : t < b.seen - 0.2 ? 3 : 4
  const ask = act === 1 ? b.poll - 0.1 : b.crash + 0.1
  const out = act <= 2 ? p(ask, 0.6) : 0
  const yes = act <= 2 ? p(ask + 0.8, 0.6) : 0
  const go = act === 1 ? p(b.go - 0.1, 0.6) : 0
  const locked = act <= 2 ? (yes > 0.05 ? 1 : 0) * (go >= 1 ? 0 : 1) : 0
  const dead = act === 2 ? enter(t, b.dies - 0.1, 0.3) : 0
  // the saga's steps, forwards and back
  const step = [b.each - 0.1, b.each + 0.8, b.letgo + 0.9]
  const undo = [b.addback + 1.2, b.addback - 0.1]
  const done = (i: number) => (act === 1 ? go >= 1 : act === 2 ? false : act === 3 ? t > step[i] + 0.7 && i < 2 && t < undo[i] : i < 2)
  const failed = act === 3 && t > step[2] + 0.7
  const stock = act >= 3 ? (act === 4 || (t > step[1] + 0.7 && t < undo[1]) ? 9 : 10) : go >= 1 && act === 1 ? 9 : 10
  const secs = act === 2 ? 10 * clamp01((t - b.dies) / (b.nosale - b.dies)) : 0
  const bar = act === 1 ? 0.012 * (go > 0 ? 1 : yes) : act === 2 ? (t < b.dies ? 0.01 : secs / 10) : 0
  const crowd = act === 2 ? Math.min(9, Math.floor(Math.max(0, t - b.waiting + 0.6) / 0.35)) : 0
  const barO = enter(t, b.hold - 0.1) * (act <= 2 ? 1 : 0)
  const lit = (i: number) => enter(t, [b.o1, b.o2, b.o3][i] - 0.1, 0.35)
  return (
    <>
      <Scene o={behindOutro(t, b.outro)}>
        <Svg>
          {X.map((x, i) => <path key={x} d={`M${C[0]} ${C[1] + 3.2}L${x} ${Y - 5}`} stroke={FAINT} strokeWidth={0.22} opacity={lit(i)} />)}
          {act <= 2 && X.map((x, i) => (
            <g key={x}>
              <Packet p={out} from={[C[0], C[1] + 3.2]} to={[x, Y - 5]} color={REQ} />
              <Packet p={yes} from={[x, Y - 5]} to={[C[0], C[1] + 3.2]} color={SEC} />
              <Packet p={go} from={[C[0], C[1] + 3.2]} to={[x, Y - 5]} color={GOOD} />
              <Lock x={x} y={Y + 9} shut={locked} color={locked ? (dead > 0.5 ? ERR : CAP) : FAINT} o={enter(t, b.poll + 0.8) * lit(i)} />
            </g>
          ))}
          {act === 3 && [0, 1, 2].map((i) => {
            const on = t > step[i] && t < step[i] + 0.7
            return (
              <g key={i}>
                <Packet p={p(step[i] - 0.4, 0.5)} from={[C[0], C[1] + 3.2]} to={[X[i], Y - 5]} color={REQ} />
                {i < 2 && <Packet p={p(undo[i] - 0.5, 0.5)} from={[C[0], C[1] + 3.2]} to={[X[i], Y - 5]} color={LAT} />}
                <Lock x={X[i]} y={Y + 9} shut={on ? 1 : 0} color={on ? CAP : FAINT} o={1} />
              </g>
            )
          })}
          {/* walking it back */}
          {act === 3 && failed && [1, 0].map((i) => {
            const q = p([b.addback + 0.7, b.backward - 0.1][i], 0.6)
            return q > 0 ? <path key={i} d={`M${X[i + 1] - 7} ${Y + 13}H${lerp(X[i + 1] - 7, X[i] + 7, q)}`} stroke={LAT} strokeWidth={0.6} strokeDasharray="1.2 0.8" /> : null
          })}
          {/* buyers at the stock */}
          {Array.from({ length: crowd }, (_, i) => <circle key={i} cx={X[1] + 11 + (i % 3) * 2.8} cy={Y - 3 + Math.floor(i / 3) * 3} r={1} fill={PAPER} stroke={ERR} strokeWidth={0.35} />)}
          {/* how long the row is held */}
          <g opacity={barO}>
            <rect x={BAR.x0} y={BAR.y - 1.4} width={BAR.x1 - BAR.x0} height={2.8} rx={0.6} fill="var(--muted)" stroke="none" />
            <rect x={BAR.x0} y={BAR.y - 1.4} width={Math.max(0.01, (BAR.x1 - BAR.x0) * bar)} height={2.8} rx={0.6} fill={act === 2 ? ERR : CAP} stroke="none" />
          </g>
          {act === 4 && <path d={`M${X[1]} 45l0 -5m-1.6 1.8l1.6 -1.8l1.6 1.8`} stroke={LAT} strokeWidth={0.5} fill="none" opacity={enter(t, b.see - 0.2)} />}
        </Svg>
        <Server x={C[0]} y={C[1]} w={18} h={6.4} label={dead > 0.5 ? "" : "牵头的"} size={2.5} dead={dead} color={dead > 0.5 ? ERR : undefined} o={enter(t, 0.3)} />
        {NAMES.map((n, i) => (
          <Server key={n} x={X[i]} y={Y} w={17} h={10} label={i === 1 && t > b.poll ? <>库存 <M className="tabular">{stock}</M></> : n} color={failed && i === 2 ? ERR : done(i) ? GOOD : locked ? (dead > 0.5 ? ERR : CAP) : undefined} o={lit(i)} />
        ))}
        <T x={50} y={44} size={4} weight={600} o={during(t, b.none - 0.6, b.ask - 0.1)}>
          都成，或者都不成
        </T>
        {X.map((x, i) => (
          <T key={x} x={[28, 53, 72][i]} y={17.4} size={2.6} weight={600} color={SEC} o={act <= 2 ? during(t, ask + 0.8, ask + 2.2) : 0}>
            能
          </T>
        ))}
        <T x={BAR.x0} y={BAR.y - 4} size={2.6} anchor="start" color={MUTED} o={barO}>
          库存那一行，锁了多久
        </T>
        <T x={BAR.x1} y={BAR.y - 4} size={3} anchor="end" weight={600} color={act === 2 ? ERR : CAP} o={barO} className="tabular">
          <M>{act === 2 && t > b.dies ? `${secs.toFixed(0)} 秒` : "几毫秒"}</M>
        </T>
        <T x={61} y={C[1]} size={3.2} anchor="start" weight={600} color={ERR} o={act === 2 ? enter(t, b.dies) : 0} scale={land(t, b.dies, still)}>
          崩了
        </T>
        <Big x={50} y={53.2} t={t} at={b.nosale} until={b.saga - 0.2} still={still} color={ERR} size={3.6}>
          一单也卖不出去
        </Big>
        <T x={50} y={48} size={3.6} weight={600} color={GOOD} o={during(t, b.letgo - 0.1, b.undo)}>
          做完一步，就放手
        </T>
        <T x={X[2]} y={Y + 13.4} size={2.8} weight={600} color={ERR} o={act === 3 ? enter(t, step[2] + 0.7) : 0}>
          扣钱失败
        </T>
        <T x={50} y={48} size={3.6} weight={600} color={LAT} o={act === 3 ? enter(t, b.backward - 0.1) : 0}>
          倒着补回去
        </T>
        <T x={X[1]} y={48} size={3.4} weight={600} color={LAT} o={act === 4 ? enter(t, b.see - 0.1) : 0}>
          库存少了一件，订单还没定
        </T>
        <T x={X[2]} y={Y + 8} size={2.6} weight={600} color={MUTED} o={act === 4 ? enter(t, b.unsure - 0.2) : 0}>
          还在扣钱……
        </T>
      </Scene>
      <Outro t={t} at={b.outro} drag={b.drag} still={still}>
        让牵头的在不同时候崩
      </Outro>
    </>
  )
}

export const film: FilmDef = { title: "分布式事务", audio, timing, poster: 26, Stage }

export default function TransactionsFilm() {
  return <FilmPlayer film={film} />
}
