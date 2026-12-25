import { RATE, SHARE_A } from "@/widgets/replication/cap"
import { FilmPlayer } from "../../FilmPlayer"
import { M, Scene, Svg, T, enter, lerp, type FilmDef, type StageProps } from "../../kit"
import { Big, Client, Database, ERR, FAINT, GOOD, LAT, MUTED, Outro, PAPER, Packet, REQ, THIRD, behindOutro, during, land, move } from "../../parts"
import timing from "./timing.json"
import audio from "./audio.mp3"

/*
 * CAP 与 PACELC. Two rooms and the cable between them; everything is about what the small room does when it is cut.
 *
 *   three copies here, two there, the cable snaps → a write arrives at the small side: answer or refuse?
 *   → refuse: red answers pile up to 600 (50 writes a second, four tenths on this
 *     side, thirty seconds), the data stays one → rewind → answer: each room keeps its own colour; the cable heals and the two
 *     colours meet in the middle; the later one stays, the earlier fades (held)
 *   → the cable is whole: an ordinary write still crosses it and back → two cards fall on the two answers.
 */

const FAILS = Math.round(RATE * (1 - SHARE_A) * 30)
const A = { x: 26, w: 36 }
const B = { x: 76, w: 30 }
const RY = 16

function Stage({ t, b, still }: StageProps) {
  const p = (at: number, d = 0.8) => move(t, at, d, still)
  const snap = enter(t, b.cut - 0.1, 0.25)
  const heal = enter(t, b.two - 1.0, 0.5)
  const cut = snap * (1 - heal)
  const act = t < b.accept - 0.2 ? "ask" : t < b.cap - 0.2 ? "answer" : "plain"
  const fails = Math.round(FAILS * p(b.err - 0.2, Math.max(0.5, b.six - b.err + 0.6)))
  const left = act === "answer" && t > b.apart - 0.1 && t < b.vanish
  const right = act === "answer" && t > b.apart + 0.3
  const meet = act === "answer" ? p(b.two - 0.6, 1.0) : 0
  const gone = act === "answer" ? enter(t, b.vanish - 0.1, 0.6) : 0
  const you: [number, number] = [B.x, 42]
  const cards = enter(t, b.which - 0.1, 0.5)
  const cross = act === "plain" && t > b.normal && t < b.which ? ((t - b.normal) % 2) / 2 : -1
  const rooms = enter(t, 0.3, 0.5)
  const asked = act === "ask" ? p(b.side - 0.2, 0.8) : 0
  return (
    <>
      <Scene o={behindOutro(t, b.outro)}>
        <Svg>
          <g opacity={rooms}>
            {[A, B].map((r, i) => <rect key={i} x={r.x - r.w / 2} y={5} width={r.w} height={22} rx={1.6} fill="none" stroke={i && cut > 0.5 ? ERR : FAINT} strokeWidth={0.4} strokeDasharray={i && cut > 0.5 ? "1.2 0.8" : undefined} />)}
            <path d={cut > 0.5 ? `M${A.x + A.w / 2} ${RY}h5.4m1.2 0` : `M${A.x + A.w / 2} ${RY}H${B.x - B.w / 2}`} stroke={cut > 0.5 ? ERR : "currentColor"} strokeWidth={0.6} />
            {cut > 0.5 && <path d={`M${B.x - B.w / 2} ${RY}h-5.4M50.4 ${RY - 3.4}l4.2 6.8m0 -6.8l-4.2 6.8`} stroke={ERR} strokeWidth={0.6} />}
          </g>
          {/* the write at the small side */}
          <Packet p={asked} from={[you[0], you[1] - 3]} to={[you[0], 27.6]} color={LAT} r={1.3} />
          {act === "ask" && t > b.err - 0.2 && t < b.accept && [0, 1, 2].map((i) => {
            const q = ((t * 1.1 + i / 3) % 1)
            return <circle key={i} cx={you[0] - 6 + i * 6} cy={q < 0.5 ? lerp(39, 28, q * 2) : lerp(28, 39, q * 2 - 1)} r={0.9} fill={q < 0.5 ? LAT : PAPER} stroke={q < 0.5 ? "none" : ERR} strokeWidth={0.4} />
          })}
          {/* an ordinary write, across and back */}
          {cross >= 0 && <circle cx={cross < 0.5 ? lerp(B.x - 14, A.x + 16, cross * 2) : lerp(A.x + 16, B.x - 14, cross * 2 - 1)} cy={RY + 3} r={1.2} fill={cross < 0.5 ? LAT : GOOD} stroke="none" />}
        </Svg>
        {[14.5, 26, 37.5].map((x) => <Database key={x} x={x} y={RY} w={9} h={9} color={left ? REQ : undefined} o={rooms} />)}
        {[69.5, 82.5].map((x) => <Database key={x} x={x} y={RY} w={9} h={9} color={right ? THIRD : undefined} o={rooms} />)}
        <T x={A.x} y={24.2} size={2.4} color={MUTED} o={rooms}>
          机房 A，三份
        </T>
        <T x={B.x} y={24.2} size={2.4} color={MUTED} o={rooms}>
          机房 B，两份
        </T>
        <Client x={you[0]} y={you[1]} w={12} o={enter(t, b.here) * (1 - enter(t, b.two - 1.1, 0.4))} />
        <T x={B.x - 18} y={35} size={3.6} weight={600} color={GOOD} anchor="end" o={during(t, b.answer - 0.1, b.reject)}>
          照答？
        </T>
        <T x={B.x - 6} y={35} size={3.6} weight={600} color={ERR} anchor="end" o={during(t, b.refuse - 0.1, b.reject)}>
          拒绝？
        </T>
        <T x={40} y={42} size={5.6} weight={600} color={ERR} o={during(t, b.err - 0.1, b.accept - 0.2)} className="tabular">
          报错 <M>{fails}</M> 次
        </T>
        <T x={40} y={48} size={2.8} color={GOOD} o={during(t, b.reject + 0.6, b.accept - 0.2)}>
          数据始终只有一份
        </T>
        {/* the two versions */}
        {act === "answer" && (
          <>
            <Svg>
              <rect x={lerp(A.x, 38, meet) - 7} y={lerp(30, 38, meet)} width={14} height={7} rx={1} fill={PAPER} stroke={REQ} strokeWidth={0.5} opacity={enter(t, b.apart - 0.1) * (1 - 0.8 * gone)} />
              <rect x={lerp(B.x, 62, meet) - 7} y={lerp(30, 38, meet)} width={14} height={7} rx={1} fill={PAPER} stroke={THIRD} strokeWidth={0.5} opacity={enter(t, b.apart + 0.3)} />
            </Svg>
            <T x={lerp(A.x, 38, meet)} y={lerp(33.5, 41.5, meet)} size={3} weight={600} color={REQ} o={enter(t, b.apart - 0.1) * (1 - 0.8 * gone)}>
              早的
            </T>
            <T x={lerp(B.x, 62, meet)} y={lerp(33.5, 41.5, meet)} size={3} weight={600} color={THIRD} o={enter(t, b.apart + 0.3)}>
              晚的
            </T>
          </>
        )}
        <Big x={50} y={33} t={t} at={b.two} until={b.lose} still={still} color={ERR} size={3.8}>
          两个版本
        </Big>
        <T x={38} y={48.6} size={2.8} weight={600} color={GOOD} o={during(t, b.ok - 0.1, b.vanish - 0.1)}>
          当时说：成功
        </T>
        <T x={38} y={48.6} size={3} weight={600} color={ERR} o={during(t, b.vanish, b.cap - 0.2)} scale={land(t, b.vanish, still)}>
          悄悄没了
        </T>
        <T x={62} y={48.6} size={2.8} weight={600} color={THIRD} o={during(t, b.late - 0.1, b.cap - 0.2)}>
          留下
        </T>
        <T x={50} y={38} size={4.6} weight={600} o={during(t, b.cap + 0.3, b.notyou - 0.4)}>
          三选二？
        </T>
        <T x={50} y={36} size={3.6} color={MUTED} o={during(t, b.notyou - 0.2, b.normal)}>
          断不断网，不由你选
        </T>
        <Big x={50} y={43} t={t} at={b.when} until={b.normal} still={still} color={GOOD} size={4.2}>
          你选的是：断了怎么办
        </Big>
        <T x={50} y={38} size={4} weight={600} color={LAT} o={during(t, b.cross - 0.1, b.which - 0.1)} scale={land(t, b.cross, still)}>
          没断网，每次写也多一个来回
        </T>
        {[
          { x: 30, name: "库存", what: "宁可拒绝", at: b.stock, c: ERR },
          { x: 70, name: "购物车", what: "照答就好", at: b.cart, c: GOOD },
        ].map((k) => (
          <Scene key={k.name} o={cards}>
            <Svg>
              <rect x={k.x - 14} y={34} width={28} height={14} rx={1.4} fill={PAPER} stroke={t > k.at - 0.1 ? k.c : FAINT} strokeWidth={0.45} />
            </Svg>
            <T x={k.x} y={38.6} size={3.2} weight={600}>
              {k.name}
            </T>
            <T x={k.x} y={43.8} size={3} weight={600} color={k.c} o={enter(t, k.at - 0.1)} scale={land(t, k.at, still)}>
              {k.what}
            </T>
          </Scene>
        ))}
      </Scene>
      <Outro t={t} at={b.outro} drag={b.drag} still={still}>
        拖断网的时长，再换一种选择
      </Outro>
    </>
  )
}

export const film: FilmDef = { title: "CAP 与 PACELC", audio, timing, poster: 29, Stage }

export default function CapFilm() {
  return <FilmPlayer film={film} />
}
