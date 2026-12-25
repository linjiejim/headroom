import { FilmPlayer } from "../../FilmPlayer"
import { M, Scene, Svg, T, clamp01, enter, lerp, type FilmDef, type StageProps } from "../../kit"
import { Database, ERR, FAINT, GOOD, LAT, MUTED, Outro, PAPER, Packet, REQ, SEC, Server, THIRD, behindOutro, during, land, move } from "../../parts"
import timing from "./timing.json"
import audio from "./audio.mp3"

/*
 * 聊天. Two phones and a server between them; the three demands stay along the top and are ticked off one by one.
 *
 *   right away: the right phone asks and asks and gets nothing; a message sits at the server until the next question → the
 *     line stays open and it goes straight through (tick)
 *   → the same order: both phones grow a list; sorted by the clock of the phone that sent it, the answer stands over the question on both → the
 *     server stamps 1 and 2 and the lists turn round (tick)
 *   → none lost: the right phone goes dark, three tries bounce off it → messages are put in a store under the server; the
 *     phone comes back, names the last number it has, and the rest comes down together (tick, held).
 */

const A = { x: 14, y: 30 }
const B = { x: 86, y: 30 }
const S = { x: 50, y: 24 }
const PHONE = { w: 18, h: 28 }

function Phone({ x, y, off = 0, o }: { x: number; y: number; off?: number; o: number }) {
  return (
    <g opacity={o * (1 - 0.55 * off)}>
      <rect x={x - PHONE.w / 2} y={y - PHONE.h / 2} width={PHONE.w} height={PHONE.h} rx={2} fill={off > 0.5 ? "var(--muted)" : PAPER} stroke="currentColor" strokeWidth={0.3} />
      <path d={`M${x - 2} ${y + PHONE.h / 2 - 1.5}H${x + 2}`} stroke={FAINT} strokeWidth={0.4} />
    </g>
  )
}
/** A message in a phone's list, with a number once the server has given it one. */
function Bubble({ x, y, w = 14.4, text, color, num, o }: { x: number; y: number; w?: number; text: string; color: string; num?: number; o: number }) {
  if (o <= 0.001) return null
  return (
    <>
      <Svg>
        <rect x={x - w / 2} y={y - 2.1} width={w} height={4.2} rx={1.3} fill={color} fillOpacity={0.16} stroke={color} strokeWidth={0.26} opacity={o} />
      </Svg>
      <T x={num ? x + 1.4 : x} y={y} size={2.2} o={o}>
        {text}
      </T>
      {num != null && (
        <T x={x - w / 2 + 2.2} y={y} size={2.4} weight={600} color={SEC} o={o}>
          <M>{num}</M>
        </T>
      )}
    </>
  )
}

function Stage({ t, b, still }: StageProps) {
  const p = (at: number, d = 0.7) => move(t, at, d, still)
  const L = S.x - 8
  const R = S.x + 8
  const [bx, ax] = [B.x - PHONE.w / 2, A.x + PHONE.w / 2]
  const done = [t > b.push + 1, t > b.agree, t > b.pull + 0.7]
  const now = t < b.poll - 0.1 ? -1 : t < b.clock - 0.2 ? 0 : t < b.off - 0.2 ? 1 : 2
  // asking: every second and a bit, there and back
  const polling = t > b.poll + 0.6 && t < b.open - 0.1
  const k = polling ? Math.floor((t - b.poll - 0.6) / 1.15) : -1
  const phase = polling ? ((t - b.poll - 0.6) / 1.15) % 1 : 0
  const sent1 = p(b.late - 1.2, 0.6)
  const held = t > b.late - 0.7 && t < b.open
  const direct = clamp01((t - b.push + 0.2) / 0.9)
  const open = enter(t, b.keep - 0.2)
  // the lists
  const lists = enter(t, b.clock - 0.1) * (1 - enter(t, b.off - 0.3, 0.4))
  const wrong = p(b.above - 0.3, 0.7) * (1 - p(b.agree - 0.8, 0.8))
  const stamped = t > b.num - 0.1
  const [qy, ay] = [lerp(23, 28.4, wrong), lerp(28.4, 23, wrong)]
  // away
  const off = p(b.away - 0.1, 0.5) * (1 - p(b.last - 0.7, 0.5))
  const tries = [0, 1, 2].map((i) => clamp01((t - b.away - 0.7 - i * 0.8) / 0.8))
  const stored = Math.min(3, Math.floor(clamp01((t - b.save + 0.1) / 1.2) * 3.01))
  const store = enter(t, b.save - 0.3)
  const asks = p(b.last - 0.1, 0.7)
  const pull = p(b.pull - 0.1, 0.8)
  const face = (x: number, skew: number, color: string) => {
    const a = ((t * 6 + skew) * Math.PI) / 30
    return (
      <g opacity={during(t, b.skew - 0.6, b.seq)}>
        <circle cx={x} cy={48.4} r={2.6} fill={PAPER} stroke={color} strokeWidth={0.4} />
        <path d={`M${x} 48.4L${x + Math.sin(a) * 2} ${48.4 - Math.cos(a) * 2}`} stroke={color} strokeWidth={0.4} />
      </g>
    )
  }
  return (
    <>
      <Scene o={behindOutro(t, b.outro)}>
        {/* the three demands */}
        {[["马上收到", b.fast], ["顺序一样", b.same], ["一条不丢", b.none]].map(([word, at], i) => (
          <T key={word as string} x={22 + i * 28} y={7} size={3.4} weight={600} color={done[i] ? GOOD : now === i ? undefined : now < 0 ? undefined : FAINT} o={enter(t, (at as number) - 0.1)} scale={land(t, done[i] ? [b.push + 1, b.agree, b.pull + 0.7][i] : (at as number) - 0.1, still, 1.12)}>
            {done[i] ? "✓ " : ""}{word}
          </T>
        ))}
        <Svg>
          <path d={`M${ax} ${S.y}H${L}`} stroke={FAINT} strokeWidth={0.26} opacity={enter(t, b.poll - 0.2)} />
          <path d={`M${R} ${S.y}H${bx}`} stroke={open > 0.3 && off < 0.3 ? SEC : FAINT} strokeWidth={open > 0.3 && off < 0.3 ? 0.7 : 0.22} strokeDasharray={open > 0.3 && off < 0.3 ? undefined : "1 1"} opacity={enter(t, b.poll - 0.2)} />
          <Phone x={A.x} y={A.y} o={enter(t, 0.3)} />
          <Phone x={B.x} y={B.y} off={off} o={enter(t, 0.5)} />
          {/* anything new? no */}
          {polling && phase < 0.42 && <Packet p={phase / 0.42} from={[bx, S.y - 1.2]} to={[R, S.y - 1.2]} color={LAT} hollow />}
          {polling && phase >= 0.5 && phase < 0.92 && k < 4 && <Packet p={(phase - 0.5) / 0.42} from={[R, S.y + 1.2]} to={[bx, S.y + 1.2]} color={FAINT} hollow />}
          {/* a message, waiting for the question */}
          <Packet p={sent1} from={[ax, S.y]} to={[L, S.y]} color={REQ} r={1.3} />
          {held && <circle cx={S.x + 9.8} cy={S.y - 5} r={1.3 + 0.2 * Math.sin(t * 6)} fill={REQ} stroke="none" />}
          {/* straight through */}
          <Packet p={clamp01(direct * 2)} from={[ax, S.y]} to={[L, S.y]} color={REQ} r={1.3} />
          <Packet p={clamp01(direct * 2 - 1)} from={[R, S.y]} to={[bx, S.y]} color={REQ} r={1.3} />
          {/* three tries at a phone that is off */}
          {tries.map((q, i) => (q > 0 && q < 1 ? <circle key={i} cx={q < 0.6 ? lerp(R, bx, q / 0.6) : lerp(bx, bx - 5, (q - 0.6) / 0.4)} cy={q < 0.6 ? S.y : S.y + (q - 0.6) * 12} r={1.2} fill={ERR} stroke="none" opacity={q < 0.6 ? 1 : 1 - (q - 0.6) / 0.4} /> : null))}
          {/* what is on the phone's mind when it returns */}
          <Packet p={asks} from={[bx, S.y - 1.4]} to={[R, S.y - 1.4]} color={SEC} hollow />
          <path d={`M${S.x} ${S.y + 5.4}V37`} stroke={FAINT} strokeWidth={0.26} opacity={store} />
          {[0, 1, 2].map((i) => <Packet key={i} p={clamp01(pull * 1.5 - i * 0.2)} from={[R, S.y + 1.2]} to={[bx, S.y + 1.2]} color={REQ} r={1.2} />)}
          {face(A.x, 0, REQ)}
          {face(B.x, 9, THIRD)}
        </Svg>
        <Server x={S.x} y={S.y} w={16} h={10} label="服务器" o={enter(t, b.poll - 0.3)} />
        <T x={(R + bx) / 2} y={S.y - 4} size={2.4} color={LAT} o={during(t, b.ask - 0.2, b.late - 0.8)}>
          有新的吗？
        </T>
        <T x={(R + bx) / 2} y={S.y + 4.2} size={2.4} color={MUTED} o={during(t, b.empty - 0.3, b.late - 0.8)}>
          没有
        </T>
        <T x={S.x} y={S.y + 9.4} size={3} weight={600} color={ERR} o={during(t, b.late, b.open - 0.1)} scale={land(t, b.late, still)}>
          平均晚 <M>2.5</M> 秒
        </T>
        <T x={S.x} y={S.y + 9.4} size={3} weight={600} color={SEC} o={during(t, b.keep, b.clock - 0.2)}>
          一直连着
        </T>

        {/* two lists of the same two messages */}
        <Bubble x={A.x} y={qy} text="几点吃饭？" color={REQ} num={stamped ? 1 : undefined} o={lists} />
        <Bubble x={A.x} y={ay} text="六点" color={THIRD} num={stamped ? 2 : undefined} o={lists * enter(t, b.clock + 0.5)} />
        <Bubble x={B.x} y={qy} text="几点吃饭？" color={REQ} num={stamped ? 1 : undefined} o={lists} />
        <Bubble x={B.x} y={ay} text="六点" color={THIRD} num={stamped ? 2 : undefined} o={lists * enter(t, b.clock + 0.5)} />
        <T x={A.x + 4} y={48.4} size={2.4} anchor="start" color={MUTED} o={during(t, b.skew - 0.4, b.seq)}>
          自己的钟
        </T>
        <T x={B.x - 4} y={48.4} size={2.4} anchor="end" color={MUTED} o={during(t, b.skew - 0.4, b.seq)}>
          慢了 <M>1.5</M> 秒
        </T>
        <T x={S.x} y={S.y + 9.4} size={3} weight={600} color={ERR} o={during(t, b.above, b.seq)} scale={land(t, b.above, still)}>
          先答后问？
        </T>
        <T x={S.x} y={S.y + 9.4} size={3} weight={600} color={SEC} o={during(t, b.num - 0.1, b.off - 0.2)}>
          <M>1, 2, 3 …</M>
        </T>

        {/* away, and back */}
        <T x={B.x} y={B.y} size={2.8} weight={600} color={MUTED} o={off}>
          不在线
        </T>
        <T x={S.x} y={S.y + 9.4} size={3} weight={600} color={ERR} o={during(t, b.fifty - 0.1, b.store - 0.1)} scale={land(t, b.fifty, still)}>
          一走约 <M>50</M> 分钟
        </T>
        <Database x={S.x} y={43} w={26} h={12} label="" o={store} />
        {[7, 8, 9].slice(0, stored).map((n, i) => (
          <T key={n} x={S.x - 7 + i * 7} y={44} size={3.2} weight={600} color={REQ} o={enter(t, b.save - 0.1 + i * 0.4)}>
            <M>{n}</M>
          </T>
        ))}
        <T x={S.x + 15} y={43} size={2.6} anchor="start" color={MUTED} o={store}>
          先存下来
        </T>
        <T x={(R + bx) / 2} y={S.y - 4.4} size={2.6} weight={600} color={SEC} o={during(t, b.last - 0.1, b.pull + 0.6)}>
          看到了 <M>6</M> 号
        </T>
        {[6, 7, 8, 9].map((n, i) => (
          <Bubble key={n} x={B.x} y={20.6 + i * 5} text="……" color={i ? REQ : FAINT} num={n} o={i ? enter(t, b.pull + 0.4 + i * 0.12) : enter(t, b.last - 0.4)} />
        ))}
      </Scene>
      <Outro t={t} at={b.outro} drag={b.drag} still={still}>
        把在线人数往上拖，由你拍板
      </Outro>
    </>
  )
}

export const film: FilmDef = { title: "聊天", audio, timing, poster: 26, Stage }

export default function ChatFilm() {
  return <FilmPlayer film={film} />
}
