import { CRASH_AT, STRIP, stripFates, type Fate } from "@/widgets/async/delivery"
import { FilmPlayer } from "../../FilmPlayer"
import { M, Scene, Svg, T, World, camera, enter, lerp, type FilmDef, type StageProps } from "../../kit"
import { Big, ERR, FAINT, GOOD, LAT, MUTED, Outro, PAPER, SEC, Server, behindOutro, during, land, move } from "../../parts"
import timing from "./timing.json"
import audio from "./audio.mp3"

/*
 * 投递语义. One message, then the same two steps in two orders, then twenty-four messages.
 *
 *   a message goes from the queue to the consumer, which dies half way → the two steps, 做 and 说做完, as two cards on a
 *     line of time, with the crash between them: in one order the message is lost, swap the cards and it is done twice
 *   → the pair stays on stage, side by side (held) → the second one gets a list of what it has done: the repeat is skipped
 *   → the camera goes down to a strip of 24 messages (stripFates, the lab's own): the crash, back to the last mark,
 *     half a batch done again.
 */

const FATE: Record<Fate, string> = { once: GOOD, twice: LAT, lost: ERR, skipped: "var(--muted-foreground)" }
const AFTER = stripFates("after", 12)
const cellX = (i: number) => 11.5 + i * 3.35

function Card({ x, y, w, text, color, o }: { x: number; y: number; w: number; text: string; color: string; o: number }) {
  return (
    <>
      <Svg>
        <rect x={x - w / 2} y={y - 3} width={w} height={6} rx={1} fill={PAPER} stroke={color} strokeWidth={0.45} opacity={o} />
      </Svg>
      <T x={x} y={y} size={2.8} weight={600} color={color} o={o}>
        {text}
      </T>
    </>
  )
}

function Stage({ t, b, still }: StageProps) {
  const take = move(t, b.sms + 0.2, 1.0, still)
  const crash = enter(t, b.crash + 0.6, 0.3)
  const back = enter(t, b.ask, 0.4)
  const lanes = enter(t, b.first - 0.3, 0.5)
  const top = 1 - enter(t, b.first - 0.4, 0.4)
  const cam = camera(t, [{ t: 0, x: 50, y: 28.125 }, { t: b.batch - 0.3, x: 50, y: 84, dur: 1.2 }], still)
  const upper = 1 - enter(t, b.batch - 0.1, 0.5)
  const lower = enter(t, b.batch + 0.4, 0.5)
  const both = b.after - 0.2
  const second = enter(t, both, 0.5)
  const known = enter(t, b.know - 0.2, 0.4)
  // the strip: read forward to the crash, back to the last mark, forward again
  const fwd = move(t, b.pile, 1.8, still)
  const redo = move(t, b.half - 0.2, 1.6, still)
  const crashed = fwd >= 0.999
  const head = redo > 0 ? lerp(AFTER.batchStart, CRASH_AT, redo) : lerp(0, CRASH_AT, fwd)
  const X = { a: 34, crash: 50, z: 66 }
  return (
    <>
      <Scene o={behindOutro(t, b.outro)}>
        <World cam={cam}>
          <Scene o={upper}>
            {/* the message and the consumer */}
            <Server x={74} y={21} w={20} h={11} dead={crash * (1 - back)} color={crash > 0.5 && back < 0.5 ? ERR : undefined} o={top * enter(t, 0.3)} />
            <Svg>
              <g opacity={top * enter(t, 0.3)}>
                <rect x={12} y={17} width={28} height={8} rx={1.2} fill={PAPER} strokeWidth={0.3} />
                {[0, 1, 2].map((i) => <rect key={i} x={14 + i * 6} y={18.8} width={5} height={4.4} rx={0.6} fill="var(--muted)" stroke="none" />)}
                <path d="M40 21H64" stroke={FAINT} strokeWidth={0.24} />
                <rect x={lerp(33, 71.4, take)} y={18.8} width={5} height={4.4} rx={0.6} fill={crash > 0.5 && !back ? ERR : LAT} stroke="none" />
              </g>
            </Svg>
            <T x={26} y={13.6} size={2.6} color={MUTED} o={top * enter(t, 0.3)}>
              队列
            </T>
            <T x={74} y={12.6} size={2.6} color={MUTED} o={top * enter(t, 0.3)}>
              消费者
            </T>
            <T x={26} y={29} size={2.8} color={LAT} weight={600} o={top * enter(t, b.sms)}>
              发一条短信
            </T>
            <T x={74} y={31} size={3.4} weight={600} color={ERR} o={top * during(t, b.crash + 0.7, b.ask)} scale={land(t, b.crash + 0.7, still)}>
              崩了
            </T>
            <T x={50} y={40} size={4.2} weight={600} o={top * during(t, b.again - 0.2, b.when)}>
              发过了吗？
            </T>
            <T x={50} y={40} size={3.8} weight={600} color={SEC} o={top * enter(t, b.tell - 0.2)}>
              什么时候说「做完了」
            </T>

            {/* two orders of the same two steps */}
            {[0, 1].map((k) => {
              const y = 14 + k * 21
              const o = k ? second : lanes
              const at = k ? [b.dofirst, b.after + 1.2, b.twice] : [b.sayfirst, b.first + 1.2, b.lost]
              return (
                <Scene key={k} o={o}>
                  <Svg>
                    <path d={`M18 ${y}H82`} stroke={FAINT} strokeWidth={0.24} />
                    <path d={`M${X.crash - 1.8} ${y - 1.8}l3.6 3.6m0 -3.6l-3.6 3.6`} stroke={ERR} strokeWidth={0.7} opacity={enter(t, at[1])} />
                  </Svg>
                  <Card x={X.a} y={y} w={15} text={k ? "发短信" : "说做完"} color={k ? LAT : SEC} o={enter(t, at[0] - 0.1)} />
                  <Card x={X.z} y={y} w={15} text={k ? "说做完" : "发短信"} color={k ? SEC : LAT} o={0.3} />
                  <T x={X.crash} y={y - 4.4} size={2.6} color={ERR} weight={600} o={enter(t, at[1])}>
                    崩
                  </T>
                  <T x={50} y={y + 7.4} size={3.6} weight={600} color={k && known > 0.5 ? GOOD : ERR} o={enter(t, at[2] - 0.1)} scale={land(t, at[2], still)}>
                    {k ? (t > b.skip - 0.1 ? "再来一遍，认出来，跳过" : "队列以为没做：再发一遍") : "队列以为做完了：丢了"}
                  </T>
                </Scene>
              )
            })}
            <T x={92} y={14} size={3.4} weight={600} color={ERR} o={enter(t, b.maylose - 0.1)} scale={land(t, b.maylose, still)}>
              可能丢
            </T>
            <T x={92} y={35} size={3.4} weight={600} color={LAT} o={enter(t, b.mayrepeat - 0.1)} scale={land(t, b.mayrepeat, still)}>
              可能重复
            </T>
            <Svg>
              <g opacity={known}>
                <rect x={5} y={29} width={11} height={13} rx={1} fill={PAPER} stroke={GOOD} strokeWidth={0.4} />
                {[0, 1, 2].map((i) => <path key={i} d={`M7 ${32.4 + i * 3.2}h7`} stroke={GOOD} strokeWidth={0.5} opacity={0.7} />)}
              </g>
            </Svg>
            <T x={10.5} y={44.6} size={2.4} color={GOOD} o={known}>
              做过的
            </T>
            <T x={50} y={51} size={3.6} weight={600} color={GOOD} o={enter(t, b.sum - 0.2)} scale={land(t, b.sum, still)}>
              恰好一次 = 允许重复 + 去重
            </T>
          </Scene>

          <Scene o={lower}>
            <Svg>
              {Array.from({ length: STRIP }, (_, i) => {
                const done = i < head || (redo > 0 && i < CRASH_AT)
                const again = redo > 0 && i >= AFTER.batchStart && i < head
                return <rect key={i} x={cellX(i)} y={80} width={2.8} height={6} rx={0.4} fill={again ? FATE[AFTER.fates[i]] : done ? FATE.once : "var(--muted)"} fillOpacity={0.9} stroke="none" />
              })}
              {[0, 12, 24].map((i) => <path key={i} d={`M${cellX(i) - 0.3} 77.6v10.8`} stroke={SEC} strokeWidth={i === AFTER.batchStart && crashed ? 0.7 : 0.3} opacity={i <= Math.max(head, AFTER.batchStart * (crashed ? 1 : 0)) ? 1 : 0.25} />)}
              <path d={`M${cellX(head)} 91l-1.3 2.4h2.6z`} fill="currentColor" stroke="none" />
              {crashed && <path d={`M${cellX(CRASH_AT) - 1.4} 74.4l2.8 2.8m0 -2.8l-2.8 2.8`} stroke={ERR} strokeWidth={0.7} />}
            </Svg>
            <T x={cellX(4)} y={74.8} size={2.6} color={SEC} weight={600}>
              每 <M>12</M> 条说一次
            </T>
            <T x={cellX(CRASH_AT) + 2.6} y={75.8} size={2.8} anchor="start" color={ERR} weight={600} o={crashed ? 1 : 0}>
              崩了
            </T>
            <Big x={50} y={101} t={t} at={b.half + 1.2} still={still} color={LAT} size={4}>
              回到上一个记号，这几条再做一遍
            </Big>
          </Scene>
        </World>
      </Scene>
      <Outro t={t} at={b.outro} drag={b.drag} still={still}>
        把每批的条数拖大，看崩一次要重来多少
      </Outro>
    </>
  )
}

export const film: FilmDef = { title: "投递语义", audio, timing, poster: 30, Stage }

export default function DeliveryFilm() {
  return <FilmPlayer film={film} />
}
