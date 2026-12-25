import { CLAIMS } from "@/widgets/cases/review"
import { FilmPlayer } from "../../FilmPlayer"
import { M, Scene, Svg, T, clamp01, enter, lerp, type FilmDef, type StageProps } from "../../kit"
import { Axes, Big, Client, Database, ERR, FAINT, GOOD, LAT, MUTED, Outro, PAPER, REQ, Stream, behindOutro, during, land, move } from "../../parts"
import timing from "./timing.json"
import audio from "./audio.mp3"

/*
 * 审一份 AI 给的架构. Nine cards that all look right.
 *
 *   nine cards land, each with a number and a tick → the ticks are checked one by one: seven turn, two stay (held) → each of
 *     the seven has a hole in it
 *   → three of them opened up: a flat line at 500 and the two minutes that go through the roof; a primary that still takes
 *     every write while the replicas share the reads; a light pulse there and back, twenty milliseconds
 *   → the three questions to put to every card.
 */

const CARDS = ["每秒 500 次", "Redis 50 万次", "加从库扛写入", "命中率 99%", "可用性 5 个 9", "恰好一次", "两地 10 毫秒", "分成 16 片", "回调做幂等"]
const W = 25
const H = 10.5
const pos = (i: number): [number, number] => [22 + (i % 3) * 28, 12 + Math.floor(i / 3) * 14]

function Stage({ t, b, still }: StageProps) {
  const p = (at: number, d = 0.7) => move(t, at, d, still)
  // the cards stand through the first part, and come back for the questions
  const cards = 1 - enter(t, b.mean - 0.2, 0.4) + enter(t, b.ask, 0.4) * (1 - enter(t, b.q1 - 0.4, 0.3))
  const land0 = (i: number) => b.nine - 0.2 + i * ((b.solid - 0.4 - b.nine) / 9)
  const judged = (i: number) => b.two + 0.1 + i * ((b.only - b.two) / 9)
  const hole = p(b.missing - 0.2, 0.7)
  // flat, and not
  const mean = enter(t, b.mean - 0.1) * (1 - enter(t, b.slaves - 0.2, 0.4))
  const CH = { x0: 14, x1: 88, y0: 44, y1: 9 }
  const rise = p(b.peak + 0.1, b.sixty - b.peak + 0.3)
  // who takes the writes
  const slaves = enter(t, b.slaves - 0.1) * (1 - enter(t, b.far - 0.2, 0.4))
  const readsOut = p(b.readonly - 0.2, 0.7)
  // there and back
  const far = enter(t, b.far - 0.1) * (1 - enter(t, b.ask - 0.2, 0.4))
  const trip = clamp01((t - b.light + 0.1) / (b.twenty - b.light + 0.1)) * 2
  const ms = 10 * trip
  const [BJ, GZ]: [number, number][] = [[24, 24], [76, 24]]
  return (
    <>
      <Scene o={behindOutro(t, b.outro)}>
        <Client x={50} y={26} w={48} h={9} label="帮我设计一个抢票系统" size={3.4} color={REQ} o={during(t, b.intro - 0.2, b.nine - 0.5)} />
        <Svg>
          {CARDS.map((c, i) => {
            const [x, y] = pos(i)
            const bad = t > judged(i) && !CLAIMS[i].holds
            const good = t > judged(i) && CLAIMS[i].holds
            const k = land(t, land0(i), still, 1.12)
            return (
              <g key={c} opacity={enter(t, land0(i), 0.25) * cards} transform={`translate(${x} ${y}) scale(${k})`}>
                <rect x={-W / 2} y={-H / 2} width={W} height={H} rx={1.2} fill={PAPER} stroke={bad ? ERR : good ? GOOD : "currentColor"} strokeWidth={bad || good ? 0.45 : 0.28} />
                {/* a tick, then what it really is */}
                {bad ? <path d="M7.6 -1.4l2.8 2.8m0 -2.8l-2.8 2.8" stroke={ERR} strokeWidth={0.6} /> : <path d="M7.4 0.1l1.2 1.4l2.2 -3" stroke={GOOD} strokeWidth={0.6} fill="none" />}
                {/* the premise that is not there */}
                {!CLAIMS[i].holds && <rect x={-W / 2 + 1.6} y={2} width={12.5} height={1.9} rx={0.5} fill="none" stroke={ERR} strokeWidth={0.3} strokeDasharray="0.8 0.6" opacity={hole} />}
              </g>
            )
          })}
        </Svg>
        {CARDS.map((c, i) => {
          const [x, y] = pos(i)
          return (
            <T key={c} x={x - W / 2 + 1.6} y={y - 1.4 * hole * (CLAIMS[i].holds ? 0 : 1)} size={2.3} anchor="start" weight={600} o={enter(t, land0(i), 0.25) * cards}>
              {c}
            </T>
          )
        })}
        <Big x={50} y={50.4} t={t} at={b.only - 0.1} until={b.missing - 0.2} still={still} color={ERR} size={4}>
          9 条里，站得住的只有 2 条
        </Big>
        <Big x={50} y={50.4} t={t} at={b.missing - 0.1} until={b.mean - 0.2} still={still} color={ERR} size={4}>
          漏了一个前提
        </Big>

        {/* the average, and the two minutes */}
        <Svg>
          <g opacity={mean}>
            <Axes {...CH} p={p(b.mean)} />
            <path d={`M${CH.x0} ${CH.y0 - 1.6}H${lerp(CH.x0, CH.x1, p(b.flat - 0.1))}`} stroke={GOOD} strokeWidth={0.55} />
            <path d={`M${CH.x0} ${CH.y0 - 0.7}H54V${lerp(CH.y0 - 0.7, CH.y1 + 1, rise)}H56V${CH.y0 - 0.7}H${CH.x1}`} stroke={REQ} strokeWidth={0.5} fill={REQ} fillOpacity={0.5} opacity={enter(t, b.flat + 0.4)} />
          </g>
        </Svg>
        <T x={CH.x0 + 1} y={CH.y0 - 4.6} size={2.8} anchor="start" weight={600} color={GOOD} o={mean * enter(t, b.flat + 0.2)}>
          按每秒 <M>500</M> 次准备
        </T>
        <T x={52} y={CH.y0 + 3} size={2.6} color={MUTED} o={mean * enter(t, b.peak - 0.1)}>
          开票那两分钟
        </T>
        <T x={59} y={14} size={4.4} anchor="start" weight={600} color={ERR} o={mean * enter(t, b.sixty)} scale={land(t, b.sixty, still)}>
          平均的 60 多倍
        </T>

        {/* reads are shared, writes are not */}
        <Svg>
          <g opacity={slaves}>
            <Stream t={t} from={[12, 25]} to={[40, 25]} n={9} color={ERR} speed={14} />
            {[0, 1, 2].map((i) => <Stream key={i} t={t + i} from={[96, 11 + i * 14]} to={[85, 11 + i * 14]} n={readsOut > 0.3 ? 2 : 0} color={REQ} speed={8} line={readsOut > 0.3} />)}
            {[0, 1, 2].map((i) => <path key={i} d={`M55 25L71 ${11 + i * 14}`} stroke={FAINT} strokeWidth={0.24} strokeDasharray="1 0.8" />)}
          </g>
        </Svg>
        <T x={24} y={20.6} size={3} weight={600} color={ERR} o={slaves}>
          写入
        </T>
        <T x={92} y={48} size={2.8} weight={600} color={REQ} o={slaves * readsOut}>
          读
        </T>
        <Database x={47} y={25} w={15} h={13} label="主库" color={t > b.readonly - 0.1 ? ERR : undefined} o={slaves} />
        {[0, 1, 2].map((i) => <Database key={i} x={78} y={11 + i * 14} w={13} h={10} label="从库" color={readsOut > 0.5 ? REQ : undefined} o={slaves * enter(t, b.slaves + 0.5 + i * 0.25)} />)}
        <Big x={40} y={47} t={t} at={b.readonly + 0.9} until={b.far - 0.2} still={still} color={ERR} size={3.8}>
          加几台，写都还在主库
        </Big>

        {/* light needs time */}
        <Svg>
          <g opacity={far}>
            <path d={`M${BJ[0]} ${BJ[1]}Q50 12 ${GZ[0]} ${GZ[1]}`} stroke={FAINT} strokeWidth={0.4} fill="none" />
            {[BJ, GZ].map(([x, y]) => <circle key={x} cx={x} cy={y} r={1.5} fill={PAPER} stroke="currentColor" strokeWidth={0.45} />)}
            {trip > 0 && trip < 2 && (() => {
              const u = trip < 1 ? trip : 2 - trip
              return <circle cx={lerp(lerp(BJ[0], 50, u), lerp(50, GZ[0], u), u)} cy={lerp(lerp(BJ[1], 12, u), lerp(12, GZ[1], u), u)} r={1.2} fill={LAT} stroke="none" />
            })()}
            <rect x={24} y={38} width={52} height={3} rx={0.6} fill="var(--muted)" stroke="none" />
            <rect x={24} y={38} width={Math.max(0.01, (52 * ms) / 25)} height={3} rx={0.6} fill={ms > 10 ? ERR : LAT} stroke="none" />
            <path d={`M${24 + (52 * 10) / 25} 36.4V42.6`} stroke={GOOD} strokeWidth={0.5} />
          </g>
        </Svg>
        <T x={BJ[0]} y={29} size={3} weight={600} o={far}>北京</T>
        <T x={GZ[0]} y={29} size={3} weight={600} o={far}>广州</T>
        <T x={50} y={13} size={2.6} color={MUTED} o={far}>约 2000 公里光纤</T>
        <T x={24 + (52 * 10) / 25} y={34.4} size={2.6} weight={600} color={GOOD} o={far * enter(t, b.far + 1.4)}>
          它说的 <M>10</M> 毫秒
        </T>
        <Big x={50} y={48.6} t={t} at={b.twenty - 0.1} until={b.ask - 0.2} still={still} color={ERR} size={4.4}>
          一个来回，至少 20 毫秒
        </Big>

        {/* what to ask */}
        {[["数字怎么算的？", b.q1], ["哪里先撑不住？", b.q2], ["代价是什么？", b.q3]].map(([q, at], i) => (
          <T key={q as string} x={50} y={14 + i * 11} size={4.8} weight={600} o={enter(t, (at as number) - 0.1)} scale={land(t, (at as number) - 0.1, still, 1.15)}>
            {q}
          </T>
        ))}
      </Scene>
      <Outro t={t} at={b.outro} drag={b.drag} still={still}>
        把 9 条逐条判一遍
      </Outro>
    </>
  )
}

export const film: FilmDef = { title: "审一份 AI 给的架构", audio, timing, poster: 43, Stage }

export default function ReviewAiDesignFilm() {
  return <FilmPlayer film={film} />
}
