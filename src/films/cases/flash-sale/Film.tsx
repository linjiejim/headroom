import { FilmPlayer } from "../../FilmPlayer"
import { M, Scene, Svg, T, clamp01, enter, lerp, type FilmDef, type StageProps } from "../../kit"
import { Big, CAP, Cells, Client, Database, ERR, FAINT, GOOD, LAT, MUTED, Outro, PAPER, REQ, SEC, Server, behindOutro, during, land, move } from "../../parts"
import timing from "./timing.json"
import audio from "./audio.mp3"

/*
 * 秒杀. A stock count on the right, people on the left, and what stands between them.
 *
 *   a crowd fills the stage around a box of a thousand → the crowd goes, one person stays: look, then take one → two people
 *     look at the same five and both write four (held) → look and take close into one step, and the two go one after the
 *     other
 *   → everybody at one row: the pile; a counter in memory takes them, and only those who got one queue for the database
 *   → everybody else as one long line: eight minutes to hear no; the line turns into a gate: a few in, the rest told on the
 *     spot (held).
 */

const DB = { x: 80, y: 24 }
const PEOPLE = [
  { name: "甲", y: 15, color: REQ },
  { name: "乙", y: 33, color: LAT },
]
/** Where the i-th of the crowd stands: rows of dots filling the left of the stage. */
const spot = (i: number): [number, number] => [6 + (i % 24) * 2.5 + ((i * 37) % 7) * 0.14, 6 + Math.floor(i / 24) * 2.9 + ((i * 53) % 5) * 0.16]

function Stage({ t, b, still }: StageProps) {
  const p = (at: number, d = 0.7) => move(t, at, d, still)
  const crowd = Math.floor(384 * clamp01((t - b.crowd + 0.2) / 1.5))
  const crowdO = 1 - enter(t, b.naive - 0.3, 0.4)
  // one person, two steps; then two people; then the two steps in one
  const act = t < b.oversell - 0.2 ? 1 : t < b.atomic - 0.2 ? 2 : 3
  const hands = enter(t, b.naive - 0.1) * (1 - enter(t, b.row - 0.3, 0.4))
  const look = act === 1 ? p(b.look - 0.1, 0.6) : p(b.both - 0.2, 0.7)
  const saw = act === 1 ? p(b.look + 0.5, 0.5) : p(b.both + 0.5, 0.5)
  const write = act === 1 ? p(b.minus - 0.2, 0.6) : p(b.four - 0.7, 0.7)
  const one = p(b.one - 0.1, 0.7)
  const go = [p(b.one + 0.7, 0.8), p(b.one + 1.6, 0.8)]
  const stock = act === 1 ? (write >= 1 ? 5 : 6) : act === 2 ? (write >= 1 ? 4 : 5) : 5 - (go[0] >= 1 ? 1 : 0) - (go[1] >= 1 ? 1 : 0)
  const seen = act === 1 ? 6 : 5
  // the row and the counter
  const row = enter(t, b.row - 0.1) * (1 - enter(t, b.queue - 0.3, 0.4))
  const mem = p(b.mem - 0.1, 0.7)
  const pile = Math.floor(40 * clamp01((t - b.row - 0.2) / (b.five - b.row))) * (mem > 0.4 ? 0 : 1)
  const orders = t < b.order - 0.3 ? 0 : Math.min(7, 2 + Math.floor((t - b.order + 0.3) * 3))
  // the line, and the gate
  const line = enter(t, b.queue - 0.1) * (1 - enter(t, b.gate - 0.2, 0.4))
  const gate = enter(t, b.gate - 0.1)
  const minutes = 8.25 * clamp01((t - b.wait + 0.9) / 1.6)
  const left = Math.max(0, Math.round(1000 * (1 - clamp01((t - b.sold + 0.5) / 0.6))))
  const inside = t > b.let - 0.2 && t < b.sold + 0.2
  const snake = Array.from({ length: 78 }, (_, i): [number, number] => {
    const r = Math.floor(i / 26)
    const c = i % 26
    return [r % 2 ? 9 + c * 2.35 : 67.75 - c * 2.35, 20 + r * 7]
  })
  return (
    <>
      <Scene o={behindOutro(t, b.outro)}>
        {/* the crowd */}
        <Svg>
          <g opacity={crowdO}>
            {Array.from({ length: crowd }, (_, i) => {
              const [x, y] = spot(i)
              return <circle key={i} cx={x} cy={y} r={0.72} fill={REQ} fillOpacity={0.8} stroke="none" />
            })}
          </g>
        </Svg>
        <T x={DB.x} y={DB.y + 12} size={3} weight={600} color={REQ} o={enter(t, b.crowd + 0.3) * crowdO} scale={land(t, b.crowd + 0.3, still)}>
          <M>10 万</M> 人
        </T>

        {/* look, then take one */}
        <Svg>
          {PEOPLE.map(({ y, color }, i) => {
            const o = hands * (i ? enter(t, b.oversell) : 1)
            const from: [number, number] = [22, y]
            const to: [number, number] = [DB.x - 8, DB.y + (i ? 2 : -2)]
            const at = (q: number): [number, number] => [lerp(from[0], to[0], q), lerp(from[1], to[1], q)]
            const [w, g] = [act === 3 ? 0 : write, act === 3 ? go[i] : 0]
            const [wx, wy] = at(act === 3 ? g : w)
            const [lx, ly] = at(look)
            return (
              <g key={y} opacity={o}>
                <path d={`M${from[0]} ${from[1]}L${to[0]} ${to[1]}`} stroke={FAINT} strokeWidth={0.26} />
                {act < 3 && look > 0 && look < 1 && <circle cx={lx} cy={ly} r={1.1} fill={PAPER} stroke={color} strokeWidth={0.4} />}
                {(act < 3 ? w > 0 && w < 1 : g > 0 && g < 1) && <circle cx={wx} cy={wy} r={1.3} fill={color} stroke="none" />}
              </g>
            )
          })}
        </Svg>
        {PEOPLE.map(({ name, y, color }, i) => {
          const o = hands * (i ? enter(t, b.oversell) : 1)
          const side = i ? 6 : -6
          return (
            <Scene key={name} o={o}>
              <Client x={15} y={y} w={12} label={act === 1 ? "买家" : `买家${name}`} color={color} size={2.6} />
              <T x={15} y={y + side} size={2.8} weight={600} color={color} o={act < 3 ? saw * (1 - (act === 1 ? enter(t, b.oversell - 0.3, 0.3) : enter(t, b.atomic - 0.4, 0.3))) : 0} className="tabular">
                看到 <M>{seen}</M>{write > 0.05 ? <>，写回 <M>{seen - 1}</M></> : ""}
              </T>
              <T x={15} y={y + side} size={2.8} weight={600} color={GOOD} o={act === 3 ? go[i] : 0} className="tabular">
                买到了
              </T>
            </Scene>
          )
        })}
        {/* the two steps */}
        <Svg>
          <g opacity={hands * enter(t, b.look - 0.3)}>
            <rect x={lerp(31, 36.5, one)} y={42} width={14} height={6} rx={0.9} fill={PAPER} stroke={one > 0.5 ? GOOD : "currentColor"} strokeWidth={0.35} />
            <rect x={lerp(55, 50.3, one)} y={42} width={14} height={6} rx={0.9} fill={PAPER} stroke={one > 0.5 ? GOOD : "currentColor"} strokeWidth={0.35} opacity={enter(t, b.minus - 0.3)} />
            <path d="M46 45H54" stroke={ERR} strokeWidth={0.35} strokeDasharray="0.9 0.7" opacity={during(t, b.oversell + 0.2, b.atomic)} />
          </g>
        </Svg>
        <T x={lerp(38, 43.5, one)} y={45} size={2.8} weight={600} o={hands * enter(t, b.look - 0.3)}>
          看一眼
        </T>
        <T x={lerp(62, 57.3, one)} y={45} size={2.8} weight={600} o={hands * enter(t, b.minus - 0.3)}>
          减一
        </T>
        <T x={50} y={40.4} size={2.5} weight={600} color={ERR} o={during(t, b.oversell + 0.2, b.atomic)}>
          隔 <M>10</M> 毫秒
        </T>
        <T x={50.4} y={51} size={2.8} weight={600} color={GOOD} o={hands * enter(t, b.one + 0.3)}>
          一步做完，中间插不进人
        </T>
        <T x={DB.x} y={DB.y + 13} size={3.2} weight={600} color={ERR} o={during(t, b.less - 0.2, b.atomic - 0.1)} scale={land(t, b.less - 0.2, still)}>
          卖了 2 件，只少 1 件
        </T>

        {/* the row, the counter, the orders */}
        <Svg>
          <g opacity={row}>
            {Array.from({ length: pile }, (_, i) => <circle key={i} cx={69 - Math.floor(i / 8) * 2.6} cy={DB.y - 9 + (i % 8) * 2.6} r={0.95} fill={ERR} stroke="none" />)}
            {mem > 0.5 && Array.from({ length: 22 }, (_, i) => {
              const q = (t * 1.9 + i * 0.618) % 1
              return <circle key={i} cx={lerp(8, 27, q)} cy={DB.y + (((i * 5) % 7) - 3) * 1.6 * (1 - q * 0.6)} r={0.8} fill={REQ} stroke="none" opacity={Math.min(1, q * 6)} />
            })}
          </g>
          <g opacity={row * enter(t, b.order - 0.4)}>
            <path d={`M45.6 ${DB.y}H49M70.6 ${DB.y}H73`} stroke={FAINT} strokeWidth={0.26} />
            <Cells x={50} y={DB.y} slots={7} n={orders} color={GOOD} />
          </g>
        </Svg>
        <Server x={36} y={DB.y} w={18} h={11} label="内存计数" color={SEC} o={row * mem} sub={<>每秒 <M>10 万</M> 次</>} />
        <T x={60} y={DB.y - 5} size={2.6} weight={600} color={GOOD} o={row * enter(t, b.order - 0.1)}>
          抢到的，排队写订单
        </T>
        <Big x={50} y={44} t={t} at={b.five - 0.1} until={b.mem - 0.1} still={still} color={ERR} size={4.4}>
          一行，每秒最多 500 次
        </Big>
        <Database x={DB.x + 0.4} y={DB.y} w={15} h={13} label={t < b.naive - 0.1 ? <>库存 <M>1000</M></> : t < b.row - 0.1 ? <>库存 <M className="tabular">{stock}</M></> : t < b.mem ? "库存" : "订单"} color={act === 2 && t > b.less - 0.2 ? ERR : t > b.five - 0.2 && t < b.mem ? ERR : undefined} o={enter(t, 0.3) * (1 - enter(t, b.queue - 0.3, 0.4))} />

        {/* everybody in one line */}
        <Svg>
          <g opacity={line}>
            {snake.map(([x, y], i) => <circle key={i} cx={x} cy={y} r={0.95} fill={i < 3 ? GOOD : i === 77 ? ERR : FAINT} stroke="none" opacity={enter(t, b.queue + i * 0.012, 0.2)} />)}
          </g>
        </Svg>
        <Server x={80} y={20} w={15} h={9} label={<>库存 <M>0</M></>} color={ERR} o={line} />
        <T x={9} y={14} size={2.8} anchor="start" color={GOOD} weight={600} o={line * enter(t, b.queue + 0.8)}>
          前 1000 个抢完了
        </T>
        <T x={snake[77][0]} y={39.6} size={2.8} anchor="start" weight={600} color={ERR} o={line * enter(t, b.queue + 1.2)}>
          ↑ 最后一个
        </T>
        <Big x={50} y={47} t={t} at={b.wait - 0.1} until={b.gate - 0.2} still={still} color={ERR} size={4.6}>
          等 <M className="tabular">{minutes.toFixed(1)}</M> 分钟，没抢到
        </Big>

        {/* the gate */}
        <Svg>
          <g opacity={gate}>
            <path d="M48 8V20M48 30V44" stroke={CAP} strokeWidth={1.1} />
            {t < b.outro && Array.from({ length: 70 }, (_, i) => {
              const q = (t * 0.9 + i * 0.7549) % 1
              const lane = 9 + ((i * 0.5698) % 1) * 34
              const pass = i % 23 === 0 && inside
              if (pass) return <circle key={i} cx={lerp(8, 72, q)} cy={lerp(lane, 25, Math.min(1, q * 1.7))} r={0.9} fill={GOOD} stroke="none" />
              return q < 0.5
                ? <circle key={i} cx={lerp(8, 46.4, q * 2)} cy={lane} r={0.8} fill={REQ} stroke="none" opacity={0.85} />
                : <circle key={i} cx={lerp(46.4, 34, (q - 0.5) * 2)} cy={lane + (q - 0.5) * 6} r={0.8} fill={PAPER} stroke={MUTED} strokeWidth={0.3} opacity={1 - (q - 0.5) * 2} />
            })}
          </g>
        </Svg>
        <T x={50.4} y={11} size={2.8} anchor="start" weight={600} color={CAP} o={gate * enter(t, b.let - 0.1)}>
          每秒只放 <M>2000</M> 个
        </T>
        <Server x={80} y={25} w={16} h={10} label={<>库存 <M className="tabular">{left}</M></>} color={left ? undefined : GOOD} o={gate} />
        <T x={80} y={34} size={3} weight={600} color={GOOD} o={gate * enter(t, b.sold)} scale={land(t, b.sold, still)}>
          半秒抢完
        </T>
        <T x={27} y={49} size={3.4} weight={600} color={MUTED} o={gate * enter(t, b.tell - 0.1)} scale={land(t, b.tell - 0.1, still, 1.15)}>
          当场回：没抢到
        </T>
      </Scene>
      <Outro t={t} at={b.outro} drag={b.drag} still={still}>
        把抢的人往上拖，由你拍板
      </Outro>
    </>
  )
}

export const film: FilmDef = { title: "秒杀", audio, timing, poster: 22, Stage }

export default function FlashSaleFilm() {
  return <FilmPlayer film={film} />
}
