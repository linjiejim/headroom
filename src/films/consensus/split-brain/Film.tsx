import { FilmPlayer } from "../../FilmPlayer"
import { M, Scene, Svg, T, clamp01, enter, lerp, type FilmDef, type StageProps } from "../../kit"
import { Big, ERR, FAINT, GOOD, LAT, MUTED, Outro, PAPER, Packet, REQ, SEC, Server, THIRD, behindOutro, during, land, move } from "../../parts"
import timing from "./timing.json"
import audio from "./audio.mp3"

/*
 * 脑裂与租约. The old leader on the left, the new one on the right, the storage they both write to below. The same waking
 * up is played three times, with one more line of defence each time.
 *
 *   A freezes, B is chosen, A wakes: two colours go into the storage in turn (held)
 *   → five votes and a cut between them: three on one side, two on the other
 *   → A's ticket runs down while it sleeps; it wakes, looks, steps down → it looks, *then* freezes: its write goes in
 *   → the tickets get numbers, 33 and 34; the storage remembers the bigger one and the old number bounces off.
 */

const A = { x: 22, y: 13 }
const B = { x: 78, y: 13 }
const S = { x: 50, y: 43 }
const CELLS = 9
const cx = (i: number) => S.x - 17.4 + i * 4.35

function Stage({ t, b, still }: StageProps) {
  const p = (at: number, d = 0.8) => move(t, at, d, still)
  const act = t < b.majority - 0.2 ? 1 : t < b.lease - 0.2 ? 2 : t < b.gapline - 0.2 ? 3 : t < b.fence - 0.2 ? 4 : 5
  const frozen = act === 1 ? t > b.stall - 0.1 && t < b.wake : act === 3 ? t < b.ticket + 1.9 && t > b.ticket + 0.4 : act === 4 ? t > b.freeze - 0.1 && t < b.straight - 0.2 : false
  const bO = act === 2 ? 0 : act === 1 ? enter(t, b.elect - 0.2, 0.4) : act === 3 ? enter(t, b.ticket + 1.2, 0.4) : 1
  const quit = act === 3 && t > b.quit - 0.1
  const store = enter(t, 0.4, 0.5) * (act === 2 ? 0 : 1)
  // the log: what is in the storage by now
  const log: ("a" | "b" | "bad")[] = ["a", "a"]
  if (act === 1) {
    if (t > b.elect + 0.8) log.push("b")
    const n = t > b.both - 0.4 ? Math.min(6, 1 + Math.floor((t - b.both + 0.4) / 0.45)) : 0
    for (let i = 0; i < n; i++) log.push(i % 2 ? "b" : "bad")
  } else if (act === 3) {
    if (t > b.ticket + 1.9) log.push("b")
    if (t > b.quit + 0.8) log.push("b")
  } else if (act >= 4) {
    log.push("b", "b")
    if (act === 4 && t > b.straight + 0.5) log.push("bad")
    if (act === 5 && t > b.block + 1.2) log.push("b")
  }
  const vote = act === 2 ? enter(t, b.majority - 0.1, 0.4) : 0
  const net = act === 2 ? p(b.onehalf - 1.4, 0.7) : 0
  const ticket = act >= 3 ? enter(t, b.ticket - 0.2, 0.4) : 0
  const left = act === 3 ? 1 - clamp01((t - b.ticket) / 1.8) : act === 4 ? (t < b.freeze ? 0.35 : Math.max(0, 0.35 - (t - b.freeze) * 0.35)) : 0
  const numbered = act === 5 ? enter(t, b.num - 0.2, 0.4) : 0
  const bounce = act === 5 ? p(b.oldnum - 0.2, 0.7) : 0
  const off = act === 5 ? p(b.block - 0.1, 0.8) : 0
  const from: [number, number] = [A.x + 2, A.y + 5]
  const to: [number, number] = [S.x - 12, S.y - 5]
  return (
    <>
      <Scene o={behindOutro(t, b.outro)}>
        <Svg>
          <g opacity={store}>
            <path d={`M${from[0]} ${from[1]}L${to[0]} ${to[1]}`} stroke={FAINT} strokeWidth={0.22} />
            <path d={`M${B.x - 2} ${B.y + 5}L${S.x + 12} ${S.y - 5}`} stroke={FAINT} strokeWidth={0.22} opacity={bO} />
            <rect x={S.x - 19} y={S.y - 4.6} width={41.8} height={9.2} rx={1.3} fill={PAPER} strokeWidth={0.32} stroke={(act === 1 && t > b.both) || (act === 4 && t > b.straight + 0.5) ? ERR : "currentColor"} />
            {Array.from({ length: CELLS }, (_, i) => <rect key={i} x={cx(i)} y={S.y - 2.4} width={3.6} height={4.8} rx={0.5} fill={log[i] === "a" ? REQ : log[i] === "b" ? SEC : log[i] === "bad" ? ERR : "var(--muted)"} fillOpacity={0.85} stroke="none" />)}
          </g>
          {act === 1 && t > b.both - 0.6 && t < b.majority && [0, 1].map((i) => <Packet key={i} p={(((t + i * 0.45) * 1.1) % 1) + 0.001} from={i ? [B.x - 2, B.y + 5] : from} to={i ? [S.x + 12, S.y - 5] : to} color={i ? SEC : ERR} r={1.1} />)}
          {act === 4 && <Packet p={p(b.straight - 0.2, 0.7)} from={from} to={to} color={ERR} r={1.2} />}
          {act === 5 && bounce > 0 && <circle cx={off > 0 ? lerp(to[0], to[0] - 9, off) : lerp(from[0], to[0], bounce)} cy={off > 0 ? lerp(to[1], to[1] + 3, off) - Math.sin(Math.PI * off) * 5 : lerp(from[1], to[1], bounce)} r={1.2} fill={ERR} stroke="none" opacity={1 - 0.8 * off} />}
          {/* tickets: how long they last */}
          {ticket > 0 && (
            <g opacity={ticket * (quit ? 0.4 : 1)}>
              <rect x={A.x + 10} y={A.y - 3} width={13} height={6} rx={0.9} fill={PAPER} stroke={left > 0 ? GOOD : ERR} strokeWidth={0.45} />
              <rect x={A.x + 11} y={A.y + 1} width={11 * left} height={1} rx={0.5} fill={GOOD} stroke="none" />
            </g>
          )}
          {ticket > 0 && bO > 0 && <rect x={B.x - 23} y={B.y - 3} width={13} height={6} rx={0.9} fill={PAPER} stroke={GOOD} strokeWidth={0.45} opacity={bO * ticket} />}
          {/* five votes */}
          {vote > 0 && (
            <g opacity={vote}>
              {[0, 1, 2, 3, 4].map((i) => <circle key={i} cx={26 + i * 12 + (i > 2 ? net * 5 : -net * 3)} cy={33} r={3.4} fill={PAPER} stroke={net > 0.5 ? (i > 2 ? ERR : GOOD) : "currentColor"} strokeWidth={0.5} />)}
              {net > 0.3 && <path d="M57 24.6l-2 4.2l4 3l-4 3.4l2.6 6" stroke={ERR} strokeWidth={0.5} fill="none" />}
            </g>
          )}
        </Svg>
        <Server x={A.x} y={A.y} w={17} h={10} label={quit ? "退下了" : frozen ? "卡住了" : "旧主库"} color={quit ? undefined : frozen ? LAT : REQ} o={(act === 2 ? 0 : enter(t, 0.3)) * (quit ? 0.6 : 1)} />
        <Server x={B.x} y={B.y} w={17} h={10} label="新主库" color={SEC} o={bO} />
        <T x={S.x} y={S.y + 7.4} size={2.4} color={MUTED} o={store}>
          存储
        </T>
        <T x={A.x} y={A.y - 7.6} size={2.8} weight={600} color={ERR} o={during(t, b.wake - 0.1, b.name)} scale={land(t, b.wake, still)}>
          我还是主库
        </T>
        <Big x={50} y={30} t={t} at={b.brain} until={b.majority - 0.2} still={still} color={ERR} size={5}>
          脑裂
        </Big>
        <T x={50} y={12} size={3.8} weight={600} o={vote}>
          五票里，要三票
        </T>
        <T x={35} y={42} size={3.4} weight={600} color={GOOD} o={vote * enter(t, b.onehalf - 0.4)}>
          三票：能当主
        </T>
        <T x={74} y={42} size={3.4} weight={600} color={ERR} o={vote * enter(t, b.onehalf - 0.1)}>
          两票：不够
        </T>
        <T x={A.x + 16.5} y={A.y - (numbered ? 0 : 1)} size={2.4} weight={600} color={left > 0 ? GOOD : ERR} o={ticket} className="tabular">
          {numbered > 0.5 ? <M>33 号</M> : left > 0 ? "主库" : "过期了"}
        </T>
        <T x={B.x - 16.5} y={B.y} size={2.4} weight={600} color={GOOD} o={ticket * bO} className="tabular">
          {numbered > 0.5 ? <M>34 号</M> : "主库"}
        </T>
        <T x={50} y={28} size={3.4} weight={600} color={GOOD} o={act === 3 ? enter(t, b.quit - 0.1) : 0} scale={land(t, b.quit, still)}>
          先看牌子，再动手
        </T>
        <T x={50} y={24} size={3.2} weight={600} color={LAT} o={act === 4 ? during(t, b.freeze - 0.1, b.straight) : 0}>
          刚看完，就卡住了
        </T>
        <T x={50} y={24} size={3.6} weight={600} color={ERR} o={act === 4 ? enter(t, b.straight + 0.4) : 0} scale={land(t, b.straight + 0.5, still)}>
          还是写进来了
        </T>
        <T x={S.x} y={S.y - 8} size={3} weight={600} color={THIRD} o={numbered} className="tabular">
          见过的最大号：<M>34</M>
        </T>
        <T x={17} y={S.y} size={3.4} weight={600} color={ERR} o={act === 5 ? enter(t, b.block) : 0} scale={land(t, b.block, still)}>
          33，太旧
        </T>
      </Scene>
      <Outro t={t} at={b.outro} drag={b.drag} still={still}>
        一道一道加上去，看旧主还能不能写
      </Outro>
    </>
  )
}

export const film: FilmDef = { title: "脑裂与租约", audio, timing, poster: 13, Stage }

export default function SplitBrainFilm() {
  return <FilmPlayer film={film} />
}
