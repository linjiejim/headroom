import { FilmPlayer } from "../../FilmPlayer"
import { M, Scene, Svg, T, enter, lerp, type FilmDef, type StageProps } from "../../kit"
import { Big, ERR, FAINT, GOOD, LAT, MUTED, Outro, PAPER, Packet, SEC, Server, behindOutro, during, land, move } from "../../parts"
import timing from "./timing.json"
import audio from "./audio.mp3"

/*
 * 幂等. A phone, a server, and the balance between them. The film plays the same payment three times.
 *
 *   pay, silence, again: the balance goes 100 → 70 → 40 (held) → rewind: two ways to hear nothing, a request lost on the
 *     way there, an answer lost on the way back; from the phone they look the same
 *   → the payment gets a number; the server gets a notebook: the second time it reads the answer out of it, still 70
 *   → the notebook's line becomes a stretch of time: the automatic retries land inside it, the phone that had no power
 *     lands hours later, outside: charged again → the stretch is pulled out until it covers that one too.
 */

const PH = { x: 14, y: 20 }
const SV = { x: 78, y: 20 }
const A: [number, number] = [PH.x + 6, 17]
const Z: [number, number] = [SV.x - 9, 17]
const TL = { x0: 16, x1: 90, y: 45 }

function Stage({ t, b, still }: StageProps) {
  const p = (at: number, d = 0.8) => move(t, at, d, still)
  const act = t < b.blind - 0.2 ? 1 : t < b.key - 0.2 ? 2 : t < b.howlong - 0.2 ? 3 : 4
  const first = b.pay + 0.2
  const money = act === 1 ? (t < b.charged - 0.1 ? 100 : t < b.twice + 0.1 ? 70 : 40) : act === 2 ? 100 : act === 3 ? (t < b.book + 1.2 ? 100 : 70) : t < b.again - 0.1 ? 70 : t < b.keep ? 40 : 70
  const wrong = money === 40
  const tag = act === 3 || act === 4
  const book = enter(t, b.note - 0.4, 0.5)
  const time = enter(t, b.howlong - 0.1, 0.5)
  const tries = [0, 1, 2, 3]
  const pull = move(t, b.longer - 0.2, 1.4, still)
  const winEnd = lerp(40, 84, pull)
  const lateX = 78
  const back1: [number, number] = [SV.x - 9, 24]
  const back2: [number, number] = [PH.x + 6, 24]
  return (
    <>
      <Scene o={behindOutro(t, b.outro)}>
        <Svg>
          <g opacity={enter(t, 0.3, 0.5)}>
            <rect x={PH.x - 6} y={PH.y - 10} width={12} height={20} rx={1.8} fill={PAPER} strokeWidth={0.35} />
            <rect x={PH.x - 4} y={PH.y + 3.4} width={8} height={3.6} rx={0.8} fill={LAT} stroke="none" opacity={t > first && t < first + 0.25 ? 0.5 : 1} />
            <path d={`M${A[0]} ${A[1]}H${Z[0]}M${back2[0]} ${back2[1]}H${back1[0]}`} stroke={FAINT} strokeWidth={0.22} />
            {/* waiting */}
            {act === 1 && t > first + 0.4 && <path d={`M${PH.x - 2} ${PH.y - 3}a2 2 0 1 1 2 2`} stroke={LAT} strokeWidth={0.6} fill="none" transform={`rotate(${still ? 0 : (t * 300) % 360} ${PH.x} ${PH.y - 3})`} />}
          </g>
          {/* act 1: twice */}
          {act === 1 && (
            <>
              <Packet p={p(first)} from={A} to={Z} color={LAT} r={1.2} />
              <Packet p={p(b.resend - 0.1)} from={A} to={Z} color={LAT} r={1.2} />
              <Packet p={p(b.slow - 0.2, 2.4)} from={back1} to={back2} color={GOOD} r={1.2} />
            </>
          )}
          {/* act 2: two ways of hearing nothing */}
          {act === 2 && (
            <>
              <Packet p={Math.min(0.5, p(b.notarrive - 0.5) * 0.5)} from={A} to={Z} color={LAT} r={1.2} />
              {t > b.notarrive && <path d="M42 15.4l3.2 3.2m0 -3.2l-3.2 3.2" stroke={ERR} strokeWidth={0.7} />}
              <Packet p={t > b.lostreply - 0.6 ? Math.min(0.5, p(b.lostreply - 0.6) * 0.5) : 0} from={back1} to={back2} color={GOOD} r={1.2} />
              {t > b.lostreply && <path d="M42 22.4l3.2 3.2m0 -3.2l-3.2 3.2" stroke={ERR} strokeWidth={0.7} />}
            </>
          )}
          {/* act 3: with a number */}
          {act === 3 && (
            <>
              <Packet p={p(b.book + 0.2)} from={A} to={Z} color={LAT} r={1.2} />
              <Packet p={p(b.reply - 1.2)} from={A} to={Z} color={LAT} r={1.2} />
              <Packet p={p(b.reply)} from={back1} to={back2} color={GOOD} r={1.2} />
            </>
          )}
          {act === 4 && t < b.keep && <Packet p={p(b.again - 1)} from={A} to={Z} color={LAT} r={1.2} />}
          {/* the notebook */}
          <g opacity={book}>
            <rect x={SV.x - 8} y={30} width={16} height={7} rx={0.9} fill={PAPER} stroke={SEC} strokeWidth={0.4} />
          </g>
          {/* how long it remembers */}
          <g opacity={time}>
            <path d={`M${TL.x0} ${TL.y}H${TL.x1}`} stroke={FAINT} strokeWidth={0.26} />
            <rect x={TL.x0} y={TL.y - 1.4} width={winEnd - TL.x0} height={2.8} rx={0.6} fill={SEC} fillOpacity={0.35} stroke="none" />
            {tries.map((i) => <circle key={i} cx={TL.x0 + [2, 5, 10, 19][i]} cy={TL.y} r={1.1} fill={LAT} stroke="none" opacity={enter(t, b.secs - 0.6 + i * 0.22, 0.2)} />)}
            <circle cx={lateX} cy={TL.y} r={1.4} fill={pull > 0.9 ? LAT : ERR} stroke="none" opacity={enter(t, b.hours - 0.1, 0.2)} />
          </g>
        </Svg>
        <Server x={SV.x} y={SV.y} w={18} h={13} label="支付服务" o={enter(t, 0.3)} color={wrong ? ERR : undefined} />
        <T x={PH.x} y={PH.y + 5.2} size={2.4} weight={600} color="var(--background)" o={enter(t, 0.3)}>
          支付
        </T>
        <T x={PH.x} y={PH.y - 13} size={2.6} color={MUTED} o={enter(t, 0.4)}>
          付 <M>30</M> 元
        </T>
        <T x={SV.x} y={SV.y - 10.4} size={3.6} weight={600} color={wrong ? ERR : money === 70 ? GOOD : undefined} o={enter(t, 0.5)} scale={land(t, act === 1 ? (wrong ? b.twice + 0.1 : b.charged - 0.1) : act === 4 && wrong ? b.again - 0.1 : b.book + 1.2, still)} className="tabular">
          余额 <M>{money}</M>
        </T>
        <T x={44.5} y={29.6} size={3.2} weight={600} color={MUTED} o={during(t, b.nothing - 0.1, b.done)}>
          没反应……
        </T>
        <Big x={44.5} y={38} t={t} at={b.twice + 0.1} until={b.blind - 0.2} still={still} color={ERR} size={4.8}>
          扣了两次
        </Big>
        <T x={44.5} y={11.6} size={2.8} weight={600} color={ERR} o={act === 2 ? enter(t, b.notarrive) : 0}>
          没送到
        </T>
        <T x={44.5} y={29.6} size={2.8} weight={600} color={ERR} o={act === 2 ? enter(t, b.lostreply) : 0}>
          回信丢了
        </T>
        <T x={44.5} y={38} size={3.6} weight={600} o={act === 2 ? enter(t, b.lostreply + 0.9) : 0}>
          在手机看来，一模一样
        </T>
        <T x={PH.x} y={PH.y - 6.6} size={2.4} weight={600} color={SEC} o={tag ? enter(t, b.idkey - 0.1) : 0} scale={land(t, b.idkey, still)} className="tabular">
          编号 <M>8F3</M>
        </T>
        <T x={44.5} y={12} size={3} weight={600} color={SEC} o={act === 3 ? during(t, b.same - 0.1, b.book - 0.2) + during(t, b.reply - 1.5, b.reply + 0.2) : 0}>
          重发，还是 <M>8F3</M>
        </T>
        <T x={SV.x} y={33.5} size={2.5} weight={600} color={act === 4 && t > b.gone && t < b.keep ? MUTED : SEC} o={book} className="tabular">
          {act === 4 && t > b.gone && t < b.keep ? "（过期了）" : <><M>8F3</M>：已付</>}
        </T>
        <T x={44.5} y={29.6} size={3.2} weight={600} color={GOOD} o={act === 3 ? enter(t, b.reply + 0.4) : 0} scale={land(t, b.reply + 0.4, still)}>
          认出来了，只回结果
        </T>
        <T x={TL.x0} y={TL.y - 4.4} size={2.6} anchor="start" weight={600} color={SEC} o={time}>
          记着编号的这一段
        </T>
        <T x={TL.x0 + 10} y={TL.y + 4.4} size={2.4} color={MUTED} o={enter(t, b.secs - 0.1)}>
          几十秒：自动重试
        </T>
        <T x={lateX} y={TL.y + 4.4} size={2.4} color={pull > 0.9 ? MUTED : ERR} o={enter(t, b.hours - 0.1)}>
          几小时后：手机开机
        </T>
        <T x={44.5} y={29.6} size={3.2} weight={600} color={ERR} o={during(t, b.again - 0.2, b.keep)}>
          当成新的一笔
        </T>
        <T x={44.5} y={29.6} size={3.2} weight={600} color={GOOD} o={enter(t, b.live - 0.1)} scale={land(t, b.live, still)}>
          编号跟着订单走
        </T>
      </Scene>
      <Outro t={t} at={b.outro} drag={b.drag} still={still}>
        把去重窗口拖长，看重复扣款
      </Outro>
    </>
  )
}

export const film: FilmDef = { title: "幂等", audio, timing, poster: 14.5, Stage }

export default function IdempotencyFilm() {
  return <FilmPlayer film={film} />
}
