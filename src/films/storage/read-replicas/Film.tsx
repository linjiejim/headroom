import { FilmPlayer } from "../../FilmPlayer"
import { M, Scene, Svg, T, enter, lerp, type FilmDef, type StageProps } from "../../kit"
import { dist } from "@/lab/random"
import { Big, ERR, FAINT, GOOD, LAT, MUTED, Outro, PAPER, Packet, REQ, SEC, Stream, behindOutro, during, land, move, pathOf } from "../../parts"
import timing from "./timing.json"
import audio from "./audio.mp3"

/*
 * 读写分离与复制延迟. A profile picture, and the machines behind it.
 *
 *   the page in the middle: old, old, new → it slides to the corner and becomes the one who reads; the primary and its
 *     three replicas unfold on the right, each with its row of changes
 *   → one orange change goes into the primary and travels to the replicas, near, later, much later: that gap is the lag
 *   → four refreshes in a row, one of them old (held)
 *   → way one: the reads swing over to the primary, whose meter climbs; way two: the read stands waiting at the slowest
 *     replica until the orange change is in
 *   → the lag's real shape (the lab's, mean half a second), with its tail.
 */

const P: [number, number] = [36, 14]
const R: [number, number][] = [[82, 9], [82, 26], [82, 43]]
const YOU: [number, number] = [13, 44]
const CELLS = 6
const LAG = dist.lognormal(0.5, 1.5)
const dens = (s: number) => (LAG.cdf(s + 0.03) - LAG.cdf(Math.max(0, s - 0.03))) / 0.06
const TAIL = pathOf(Array.from({ length: 60 }, (_, i) => [31 + i * 0.58, 51 - 9 * dens(0.02 + (i / 59) * 3)] as const))

/** A store: its name, and its last six changes; the newest at the right end is the one the film follows. */
function Store({ x, y, name, got, o, color, hot }: { x: number; y: number; name: string; got: number; o: number; color?: string; hot?: number }) {
  return (
    <>
      <Svg>
        <g opacity={o}>
          <rect x={x - 12} y={y - 5.2} width={24} height={10.4} rx={1.2} fill={PAPER} stroke={color ?? "currentColor"} strokeWidth={color ? 0.45 : 0.28} />
          {Array.from({ length: CELLS }, (_, i) => {
            const mine = i === CELLS - 1
            return <rect key={i} x={x - 9.6 + i * 3.3} y={y + 0.4} width={2.7} height={2.9} rx={0.4} fill={mine ? (got > 0.5 ? LAT : "var(--muted)") : REQ} fillOpacity={mine ? 1 : 0.6} stroke="none" />
          })}
          {hot != null && <rect x={x - 12} y={y + 6.2} width={24 * hot} height={1} rx={0.5} fill={hot > 0.8 ? ERR : SEC} stroke="none" />}
        </g>
      </Svg>
      <T x={x} y={y - 2.4} size={2.6} weight={600} o={o}>
        {name}
      </T>
    </>
  )
}

/** The page with the picture on it. */
function Page({ x, y, k, fresh, o }: { x: number; y: number; k: number; fresh: boolean; o: number }) {
  return (
    <g opacity={o}>
      <rect x={x - 6 * k} y={y - 7 * k} width={12 * k} height={14 * k} rx={1.2 * k} fill={PAPER} strokeWidth={0.3} />
      <circle cx={x} cy={y - 2 * k} r={2.8 * k} fill={fresh ? LAT : "var(--muted-foreground)"} fillOpacity={fresh ? 1 : 0.4} stroke="none" />
      {[2.6, 4.4].map((d) => <rect key={d} x={x - 3.6 * k} y={y + d * k} width={7.2 * k} height={0.9 * k} rx={0.45 * k} fill="var(--muted)" stroke="none" />)}
    </g>
  )
}

function Stage({ t, b, still }: StageProps) {
  const aside = move(t, b.split - 0.3, 1.0, still)
  const sys = enter(t, b.primary - 0.4, 0.5)
  const rep = R.map((_, i) => enter(t, b.replicas - 0.4 + i * 0.18, 0.4))
  const sent = b.takes - 0.6
  const travel = [0.6, 1.3, 4.2]
  // the change is in the primary from `sent`; each replica gets it after its own delay. For the last way it is sent again.
  const again = t >= b.waitfor - 0.2
  const sent2 = b.waitfor
  const trip = (i: number) => (again ? move(t, sent2 + 0.3, [0.8, 1.4, b.caught - b.waitfor - 0.3][i], still) : move(t, sent, travel[i], still))
  const got = (i: number) => (trip(i) >= 0.999 ? 1 : 0)
  const inPrimary = again ? (t > sent2 ? 1 : 0) : t > sent - 0.2 ? 1 : 0
  const px = lerp(50, YOU[0], aside)
  const py = lerp(27, YOU[1], aside)
  const k = lerp(1.7, 0.8, aside)
  const fresh = t < b.newp ? false : t < b.takes - 0.8 ? true : t < b.toprim ? false : t < b.waitfor ? true : t > b.slower
  const four = enter(t, b.quarter + 0.6, 0.4) * (1 - enter(t, b.self - 0.1, 0.4))
  const toP = move(t, b.toprim - 0.3, 0.6, still) * (1 - move(t, b.waitfor - 0.3, 0.5, still))
  const read = (to: [number, number]) => <Stream t={t} from={[to[0] - 12.4, to[1]]} to={[YOU[0] + 6, YOU[1]]} n={3} speed={14} />
  const shake = t > b.ref && t < b.ref + 0.4 ? Math.sin((t - b.ref) * 40) * 0.3 : t > b.newp - 0.5 && t < b.newp - 0.1 ? Math.sin(t * 40) * 0.3 : 0
  const tail = enter(t, b.tail - 0.1, 0.5)
  return (
    <>
      <Scene o={behindOutro(t, b.outro)}>
        <Svg>
          {/* lines and what runs on them */}
          <g opacity={sys}>
            {R.map((r, i) => <path key={i} d={`M${P[0] + 12} ${P[1]}L${r[0] - 12} ${r[1]}`} stroke={FAINT} strokeWidth={0.24} opacity={rep[i]} />)}
            {R.map((r, i) => <Packet key={i} p={trip(i)} from={[P[0] + 12, P[1]]} to={[r[0] - 12, r[1]]} color={LAT} r={1.1} />)}
            {t > b.primary - 0.2 && t < b.replicas && <Stream t={t} from={[YOU[0] + 3, YOU[1] - 7]} to={[P[0] - 6, P[1] + 5.6]} n={3} color={LAT} />}
            {t > b.replicas + 0.4 && t < b.lag && R.map((r, i) => <g key={i}>{read(r)}</g>)}
            {toP > 0.3 && t < b.waitfor && <Stream t={t} from={[P[0] - 6, P[1] + 5.6]} to={[YOU[0] + 3, YOU[1] - 7]} n={7} color={GOOD} />}
            {again && t > b.mark - 0.3 && t < b.tail - 0.1 && (
              <>
                <path d={`M${YOU[0] + 6} ${YOU[1]}H${R[2][0] - 12}`} stroke={FAINT} strokeWidth={0.24} />
                <circle cx={t < b.caught ? lerp(YOU[0] + 6, R[2][0] - 14, move(t, b.mark - 0.2, 0.9, still)) : lerp(R[2][0] - 14, YOU[0] + 6, move(t, b.caught + 0.2, 0.9, still))} cy={YOU[1] - 0.3} r={1.2} fill={t < b.caught ? PAPER : GOOD} stroke={t < b.caught ? LAT : "none"} strokeWidth={0.4} />
              </>
            )}
          </g>
          {t > b.own - 0.2 && t < b.toprim && <rect x={YOU[0] - 6.4} y={YOU[1] - 7.2} width={12.8} height={14.4} rx={2} fill="none" stroke={LAT} strokeWidth={0.4} opacity={0.4 + 0.6 * Math.abs(Math.sin((t - b.own) * 2.4))} />}
          <Page x={px + shake} y={py} k={k} fresh={fresh} o={enter(t, 0.3, 0.5)} />
          {four > 0 && [0, 1, 2, 3].map((i) => <Page key={i} x={32 + i * 9} y={43} k={0.62} fresh={i !== 2} o={four * enter(t, b.quarter + 0.6 + i * 0.35, 0.25)} />)}
          {tail > 0 && (
            <g opacity={tail}>
              <path d="M31 51H66" stroke={FAINT} strokeWidth={0.26} />
              <path d={`${TAIL}V51H31Z`} fill={LAT} fillOpacity={0.25} stroke={LAT} strokeWidth={0.4} />
            </g>
          )}
        </Svg>
        <Store x={P[0]} y={P[1]} name="主库" got={inPrimary} o={sys} color={toP > 0.5 ? GOOD : undefined} hot={t > b.toprim - 0.3 && !again ? lerp(0.35, 0.86, move(t, b.busier - 0.4, 0.9, still)) : undefined} />
        {R.map((r, i) => <Store key={i} x={r[0]} y={r[1]} name={`从库 ${i + 1}`} got={got(i)} o={rep[i]} color={i === 2 && !got(2) && t > b.slow - 0.2 && t < b.self ? ERR : undefined} />)}

        <T x={px} y={py + 9.6 * k + 1} size={lerp(3.4, 2.6, aside)} weight={600} color={fresh ? GOOD : ERR} o={during(t, b.oldp - 0.1, b.split - 0.2)} scale={land(t, t < b.newp ? b.oldp : b.newp, still)}>
          {fresh ? "好了" : "还是旧的"}
        </T>
        <T x={YOU[0]} y={YOU[1] - 8.4} size={2.8} weight={600} o={aside}>
          你
        </T>
        <T x={59} y={5} size={3.2} weight={600} color={LAT} o={during(t, b.name - 0.1, b.quarter)} scale={land(t, b.name, still)}>
          复制延迟
        </T>
        <T x={60} y={16.4} size={2.8} color={GOOD} weight={600} o={during(t, b.usual - 0.1, b.quarter)}>
          几毫秒
        </T>
        <T x={58} y={36} size={3} color={ERR} weight={600} o={during(t, b.slow - 0.1, b.quarter + 0.2)} scale={land(t, b.slow, still)}>
          好几秒
        </T>
        <Big x={45.5} y={34} t={t} at={b.one} until={b.self - 0.1} still={still} color={ERR} size={4}>
          <M>4</M> 次里 <M>1</M> 次旧的
        </Big>
        <T x={41} y={31} size={3.2} weight={600} o={during(t, b.own - 0.2, b.toprim - 0.2)}>
          自己改的，马上要看到
        </T>
        <T x={33} y={30} size={3.2} weight={600} anchor="start" color={GOOD} o={during(t, b.toprim, b.waitfor - 0.3)}>
          刚改完，读主库
        </T>
        <T x={42} y={40.4} size={3} weight={600} color={t < b.caught ? LAT : GOOD} o={during(t, b.mark, b.tail - 0.2)}>
          {t < b.caught ? "等它追上" : "追上了，再回答"}
        </T>
        <T x={56} y={45} size={3} weight={600} color={LAT} o={enter(t, b.long - 0.1)}>
          总有长尾巴
        </T>
        <T x={48} y={53.4} size={2.4} color={MUTED} o={tail}>
          复制延迟的分布
        </T>
      </Scene>
      <Outro t={t} at={b.outro} drag={b.drag} still={still}>
        拖复制延迟，再换读的去处
      </Outro>
    </>
  )
}

export const film: FilmDef = { title: "读写分离与复制延迟", audio, timing, poster: 20, Stage }

export default function ReadReplicasFilm() {
  return <FilmPlayer film={film} />
}
