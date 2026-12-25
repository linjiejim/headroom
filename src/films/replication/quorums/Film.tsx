import { FilmPlayer } from "../../FilmPlayer"
import { M, Scene, Svg, T, enter, lerp, type FilmDef, type StageProps } from "../../kit"
import { Big, Client, Database, ERR, FAINT, GOOD, MUTED, Outro, Packet, REQ, SEC, THIRD, behindOutro, during, land, move } from "../../parts"
import timing from "./timing.json"
import audio from "./audio.mp3"

/*
 * 法定人数. Three copies in a row; the writer above, the reader below; two brackets that must share one.
 *
 *   a write goes to all three and waits for the last ack, the third copy dragging → wait for the first only: fast, and the
 *     reader, asking the third, gets the old value (held)
 *   → a bracket of two for the write, a bracket of two for the read: they slide over each other, and the copy in the middle
 *     lights up: it is in both, whichever two you pick → 2 + 2 > 3
 *   → one copy dies, both brackets close on the other two → two writers at the same instant: the copies disagree on who
 *     came last.
 */

const X = [24, 50, 76]
const Y = 28
const W: [number, number] = [50, 7]
const R: [number, number] = [50, 50]

function Stage({ t, b, still }: StageProps) {
  const p = (at: number, d: number) => move(t, at, d, still)
  // when the write reaches each copy, act by act; the third is the slow one
  const act = t < b.one - 0.2 ? 0 : t < b.two - 0.2 ? 1 : t < b.care - 0.2 ? 2 : 3
  const sent = [b.intro + 0.5, b.one, b.two, b.care][act]
  const trip = [[0.7, 1.0, b.stuck + 1 - b.intro - 0.5], [0.7, 6, 30], [0.7, 1.0, 40], [0.8, 0.8, 0.8]][act]
  const got = X.map((_, i) => t >= sent + trip[i] * 0.98)
  const dead = enter(t, b.down + 0.2, 0.3) * (1 - enter(t, b.care - 0.2, 0.3))
  const wr = enter(t, b.w2 - 0.2, 0.4) * (1 - enter(t, b.care - 0.2, 0.3))
  const rd = enter(t, b.r2 - 0.2, 0.4) * (1 - enter(t, b.care - 0.2, 0.3))
  const shift = p(b.down + 0.6, 0.8)
  const both = enter(t, b.must - 0.2, 0.3) * (1 - enter(t, b.care - 0.2, 0.3))
  const waits = act === 0 ? t > sent + 1.2 && t < b.stuck + 1.8 : false
  const read = act === 1 ? p(b.miss - 0.8, 0.8) : 0
  const reads = act === 2 ? [0, p(b.found - 1, 0.8), p(b.found - 1, 0.8)] : [0, 0, read]
  const lines = enter(t, 0.3, 0.5)
  const second = act === 3 ? p(b.same - 0.6, 0.8) : 0
  const value = (i: number) => (act === 3 ? (second < 1 ? "新" : i === 2 ? "乙" : i === 0 ? "甲" : "？") : i === 0 && dead > 0.5 ? "" : got[i] ? "新" : "旧")
  const tone = (i: number) => (act === 3 && second >= 1 ? [REQ, ERR, THIRD][i] : got[i] ? SEC : undefined)
  const writers = act === 3 ? [38, 62] : [50]
  return (
    <>
      <Scene o={behindOutro(t, b.outro)}>
        <Svg>
          <g opacity={lines}>
            {X.map((x) => <path key={x} d={`${writers.map((wx) => `M${wx} ${W[1] + 2.8}L${x} ${Y - 6}`).join("")}M${R[0]} ${R[1] - 2.8}L${x} ${Y + 6}`} stroke={FAINT} strokeWidth={0.2} />)}
          </g>
          {act < 3 && X.map((x, i) => <Packet key={i} p={p(sent, trip[i])} from={[W[0], W[1] + 2.8]} to={[x, Y - 6]} color={SEC} r={1.2} />)}
          {act < 3 && X.map((x, i) => (got[i] && trip[i] < 20 ? <Packet key={i} p={p(sent + trip[i] + 0.1, 0.7)} from={[x, Y - 6]} to={[W[0], W[1] + 2.8]} color={GOOD} r={0.9} /> : null))}
          {act === 3 && writers.map((wx, k) => X.map((x, i) => <Packet key={`${k}${i}`} p={second} from={[wx, W[1] + 2.8]} to={[x, Y - 6]} color={k ? THIRD : REQ} r={1} />))}
          {X.map((x, i) => (reads[i] > 0 ? <Packet key={i} p={reads[i]} from={[R[0], R[1] - 2.8]} to={[x, Y + 6]} color={REQ} r={1.2} /> : null))}
          {/* the two brackets */}
          {wr > 0 && <rect x={lerp(X[0], X[1], shift) - 10} y={Y - 9} width={46} height={16.5} rx={2.4} fill={SEC} fillOpacity={0.07} stroke={SEC} strokeWidth={0.45} strokeDasharray="1.4 0.9" opacity={wr} />}
          {rd > 0 && <rect x={X[1] - 10} y={Y - 7} width={46} height={17} rx={2.4} fill={REQ} fillOpacity={0.07} stroke={REQ} strokeWidth={0.45} strokeDasharray="1.4 0.9" opacity={rd} />}
        </Svg>
        {writers.map((wx, k) => <Client key={k} x={wx} y={W[1]} w={10} label={act === 3 ? (k ? "乙写" : "甲写") : "写"} color={act === 3 ? (k ? THIRD : REQ) : waits ? ERR : SEC} o={enter(t, 0.3)} />)}
        <Client x={R[0]} y={R[1]} w={10} label="读" color={REQ} o={enter(t, b.stale - 0.3)} />
        {X.map((x, i) => (
          <Database key={x} x={x + (act === 0 && i === 2 && t > b.last && t < b.stuck + 1 && !still ? Math.sin(t * 34) * 0.25 : 0)} y={Y} w={14} h={11} label={value(i)} color={both > 0.5 && i === 1 && shift < 0.5 ? GOOD : tone(i)} dead={i === 0 ? dead : 0} size={3.2} o={enter(t, 0.3)} />
        ))}
        <T x={62} y={W[1]} size={3} anchor="start" weight={600} color={ERR} o={during(t, b.last - 0.1, b.one - 0.1)}>
          还差最后一台……
        </T>
        <T x={62} y={W[1]} size={3} anchor="start" weight={600} color={GOOD} o={during(t, b.first - 0.1, b.stale)}>
          一台就算成功
        </T>
        <Big x={62} y={R[1]} t={t} at={b.old} until={b.two - 0.2} still={still} color={ERR} size={4.2} anchor="start">
          读到旧的
        </Big>
        <T x={14} y={Y - 11} size={2.8} anchor="start" weight={600} color={SEC} o={wr * (1 - shift)}>
          写等 <M>2</M> 台
        </T>
        <T x={86} y={Y + 13} size={2.8} anchor="end" weight={600} color={REQ} o={rd}>
          读问 <M>2</M> 台
        </T>
        <Big x={62} y={W[1]} t={t} at={b.must} until={b.rule} still={still} color={GOOD} size={3.4} anchor="start">
          中间这台，两边都有
        </Big>
        <Big x={20} y={R[1]} t={t} at={b.more} until={b.care - 0.2} still={still} color={GOOD} size={5} anchor="middle">
          <M>2 + 2 &gt; 3</M>
        </Big>
        <T x={62} y={W[1]} size={3.2} anchor="start" weight={600} color={GOOD} o={during(t, b.still - 0.1, b.care - 0.2)} scale={land(t, b.still, still)}>
          坏一台，照样够两台
        </T>
        <T x={60} y={R[1]} size={3.4} anchor="start" weight={600} color={ERR} o={enter(t, b.same + 0.4)}>
          谁是后来的？说不清
        </T>
        <T x={X[2] + 9} y={Y} size={2.4} anchor="start" color={MUTED} o={during(t, b.last - 0.1, b.one)}>
          慢
        </T>
      </Scene>
      <Outro t={t} at={b.outro} drag={b.drag} still={still}>
        先各等一台，再都拖到 2
      </Outro>
    </>
  )
}

export const film: FilmDef = { title: "法定人数", audio, timing, poster: 31, Stage }

export default function QuorumsFilm() {
  return <FilmPlayer film={film} />
}
