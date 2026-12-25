import { rng } from "@/lab"
import { FilmPlayer } from "../../FilmPlayer"
import { M, Scene, Svg, T, clamp01, enter, lerp, type FilmDef, type StageProps } from "../../kit"
import { Big, CAP, Cells, Client, Database, ERR, FAINT, GOOD, LAT, MUTED, Outro, PAPER, Packet, REQ, SEC, Server, Stream, behindOutro, during, land, move } from "../../parts"
import timing from "./timing.json"
import audio from "./audio.mp3"

/*
 * 短链接. One short code, from where it comes to what it costs.
 *
 *   a long address closes up into a few characters; a click opens it again → the characters are the front of a hash → they
 *     are dots dropped into a field of cells: nearly empty, and still some land on each other (ringed)
 *   → one of those cells, close up: the second address takes the place of the first, and a click on the first goes to the
 *     second (held) → numbers handed out one by one instead
 *   → clicks as a stream into the database, too many → a cache in front takes nearly all of them → the count goes the other
 *     way: a queue, and one sum a minute (held).
 */

const LONG = "https://shop.example/sale/2026/winter/item?id=81723&from=mail"
const CODE = "aB3x9k"
const HASH = `${CODE}7Qe2Zft0pLs`
const [COLS, ROWS_] = [44, 14]
const DROPS = (() => {
  const r = rng(12)
  return Array.from({ length: 62 }, () => Math.floor(r() * COLS * ROWS_))
})()
const HITS = [...new Set(DROPS.filter((c, i) => DROPS.indexOf(c) !== i))]
const cell = (c: number): [number, number] => [12.5 + (c % COLS) * 1.75, 12.5 + Math.floor(c / COLS) * 1.95]

function Stage({ t, b, still }: StageProps) {
  const p = (at: number, d = 0.7) => move(t, at, d, still)
  const shrink = p(b.code - 0.2, 0.9)
  const open = p(b.jump - 0.1, 0.6)
  const first = 1 - enter(t, b.source - 0.2, 0.4)
  const hash = enter(t, b.source + 0.3) * (1 - enter(t, b.clash - 0.2, 0.4))
  const cut = p(b.hash + 1, 0.7)
  const field = enter(t, b.clash - 0.1) * (1 - enter(t, b.wrong - 0.2, 0.4))
  const dropped = Math.floor(DROPS.length * clamp01((t - b.clash - 0.2) / (b.twenty - b.clash - 0.9)))
  const hits = HITS.filter((c) => t > b.twenty - 0.3 + HITS.indexOf(c) * 0.15)
  const table = enter(t, b.wrong - 0.1) * (1 - enter(t, b.read - 0.2, 0.4))
  const over = p(b.over - 0.1, 0.6)
  const goes = p(b.stranger - 0.3, 0.8)
  const safe = enter(t, b.check - 0.1)
  const flow = enter(t, b.read - 0.1)
  const cache = p(b.cache - 0.1, 0.8)
  const full = t > b.full - 0.1 && cache < 0.6
  const counting = enter(t, b.count - 0.1)
  const queued = t < b.queue ? 0 : t < b.sum ? Math.min(12, Math.floor((t - b.queue) / 0.13)) : 0
  const written = p(b.sum + 0.1, 0.7)
  const row = 24
  return (
    <>
      <Scene o={behindOutro(t, b.outro)}>
        {/* long to short, and back */}
        <Svg>
          <rect x={lerp(6, 34, shrink)} y={14} width={lerp(88, 32, shrink)} height={7} rx={1.2} fill={PAPER} stroke={shrink > 0.5 ? REQ : "currentColor"} strokeWidth={shrink > 0.5 ? 0.45 : 0.28} opacity={enter(t, 0.2) * first} />
          <path d={`M50 21.6V${lerp(21.6, 31, open)}`} stroke={REQ} strokeWidth={0.4} opacity={open > 0 ? first : 0} />
          <rect x={6} y={32} width={88} height={7} rx={1.2} fill={PAPER} opacity={first * enter(t, b.jump + 0.4)} />
        </Svg>
        <T x={50} y={17.5} size={2.6} o={enter(t, 0.3) * (1 - enter(t, b.code - 0.1, 0.3))}>
          <M>{LONG}</M>
        </T>
        <T x={50} y={17.5} size={3} weight={600} color={REQ} o={enter(t, b.code + 0.2) * first}>
          <M>s.example/{CODE}</M>
        </T>
        <T x={50} y={35.5} size={2.6} o={first * enter(t, b.jump + 0.5)}>
          <M>{LONG}</M>
        </T>

        {/* the front of a hash */}
        <T x={50} y={9} size={2.6} o={hash}>
          <M>{LONG}</M>
        </T>
        <T x={50} y={15} size={2.6} color={MUTED} o={hash * enter(t, b.hash - 0.4)}>
          算个哈希 ↓
        </T>
        {[...HASH].map((ch, i) => (
          <T key={i} x={lerp(23 + i * 3.2, i < 6 ? 38 + i * 4.8 : 23 + i * 3.2, cut)} y={22} size={lerp(4.2, 5.6, i < 6 ? cut : 0)} weight={600} color={i < 6 && cut > 0.3 ? REQ : undefined} o={enter(t, b.hash - 0.2 + i * 0.03) * hash * (i < 6 ? 1 : 1 - cut)}>
            <M>{ch}</M>
          </T>
        ))}
        <Big x={50} y={34} t={t} at={b.space - 0.1} until={b.clash - 0.2} still={still} size={4.4}>
          568 亿种
        </Big>

        {/* a field of codes, nearly empty */}
        <Svg>
          <g opacity={field}>
            <rect x={11} y={11} width={78} height={28.6} rx={1} fill="var(--muted)" fillOpacity={0.5} stroke="none" />
            {/* every pair can clash */}
            {DROPS.slice(0, 11).flatMap((a, i) => DROPS.slice(0, i).map((c, j) => {
              const [x1, y1] = cell(a)
              const [x2, y2] = cell(c)
              return <path key={`${i}-${j}`} d={`M${x1} ${y1}L${x2} ${y2}`} stroke={REQ} strokeWidth={0.14} opacity={0.5 * during(t, b.pair - 0.1, b.twenty - 0.4)} />
            }))}
            {DROPS.slice(0, dropped).map((c, i) => {
              const [x, y] = cell(c)
              return <circle key={i} cx={x} cy={y} r={0.62} fill={hits.includes(c) ? ERR : REQ} stroke="none" />
            })}
            {hits.map((c) => {
              const [x, y] = cell(c)
              return <circle key={c} cx={x} cy={y} r={lerp(3.4, 1.7, enter(t, b.twenty - 0.3 + HITS.indexOf(c) * 0.15, 0.4))} stroke={ERR} strokeWidth={0.4} fill="none" />
            })}
          </g>
        </Svg>
        <T x={11} y={7.4} size={2.6} anchor="start" color={MUTED} o={field}>
          所有的短码
        </T>
        <T x={89} y={7.4} size={2.8} anchor="end" weight={600} color={REQ} o={field} className="tabular">
          用掉 <M>{Math.round((4730 * dropped) / DROPS.length / 10) * 10}</M> 万
        </T>
        <Big x={50} y={46} t={t} at={b.twenty - 0.1} until={b.wrong - 0.2} still={still} color={ERR} size={4.6}>
          撞了约 2 万对
        </Big>

        {/* one cell, twice used */}
        <Svg>
          <g opacity={table}>
            <rect x={36} y={19} width={18} height={9} rx={1} fill={PAPER} />
            <rect x={54} y={19} width={30} height={9} rx={1} fill={PAPER} stroke={over > 0.5 && safe < 0.5 ? ERR : "currentColor"} strokeWidth={0.4} />
            <path d={`M20.6 ${row - 0.4}H35`} stroke={FAINT} strokeWidth={0.26} />
          </g>
          <Packet p={goes} from={[20.6, row - 0.4]} to={[54, row - 0.4]} color={ERR} />
        </Svg>
        <Client x={14} y={row - 0.4} w={13} label="点它的人" o={table} />
        <T x={45} y={23.5} size={3} weight={600} color={REQ} o={table}>
          <M>{CODE}</M>
        </T>
        <T x={69} y={23.5 - 3 * over} size={3} o={table * (1 - over)}>
          小王的网址
        </T>
        <T x={69} y={lerp(12, 23.5, over)} size={3} weight={600} color={safe > 0.5 ? undefined : ERR} o={table * enter(t, b.wrong + 0.3)}>
          小李的网址
        </T>
        <T x={69} y={33} size={3} weight={600} color={ERR} o={during(t, b.stranger, b.check - 0.2)} scale={land(t, b.stranger, still, 1.15)}>
          想去小王家，到了小李家
        </T>
        {["00001a", "00001b", "00001c"].map((c, i) => (
          <T key={c} x={36 + i * 16} y={38} size={3.2} weight={600} color={GOOD} o={enter(t, b.check + i * 0.35) * table}>
            <M>{c}</M>
          </T>
        ))}
        <T x={14} y={38} size={2.8} anchor="start" color={GOOD} o={safe * table}>
          挨个发号：
        </T>

        {/* clicks, too many for the database, then nearly none */}
        <Svg>
          <g opacity={flow}>
            <Stream t={t} from={[18, 17]} to={[41, 17]} n={lerp(2, 10, clamp01((t - b.read) / (b.full - b.read)))} speed={16} />
            <Stream t={t} from={[41, 17]} to={[74, 17]} n={cache > 0.3 ? 0 : lerp(3, 15, clamp01((t - b.read) / (b.full - b.read)))} speed={16} />
            {cache > 0.9 && <Stream t={t} from={[58, 17]} to={[74, 17]} n={1} speed={5} line={false} />}
          </g>
        </Svg>
        <Client x={11} y={17} o={flow} />
        <Server x={49} y={17} w={17} h={10} label="缓存" color={SEC} o={cache} sub={cache > 0.5 ? "2 万条，才几 MB" : undefined} />
        <Database x={82} y={17} w={15} h={12} label="数据库" color={full ? ERR : undefined} o={flow} />
        <T x={82} y={27.4} size={2.6} weight={600} color={ERR} o={during(t, b.full - 0.1, b.cache)}>
          到顶了
        </T>
        <T x={66} y={11.6} size={3} weight={600} color={GOOD} o={during(t, b.five - 0.1, b.count - 0.2)} className="tabular" scale={land(t, b.five - 0.1, still)}>
          <M>1000 → 5</M>
        </T>

        {/* the count, by another road */}
        <Svg>
          <g opacity={counting}>
            <path d={`M11 20.4V41H${lerp(11, 30, counting)}`} stroke={FAINT} strokeWidth={0.26} />
            {t < b.queue && [0, 1, 2].map((i) => <Packet key={i} p={(t * 1.4 + i / 3) % 1} from={[11, 41]} to={[74, 41]} color={ERR} hollow />)}
            {t < b.queue - 0.1 && <path d="M30 41H76" stroke={FAINT} strokeWidth={0.26} />}
          </g>
          <g opacity={enter(t, b.queue - 0.2)}>
            <Cells x={31} y={41} slots={12} n={t > b.sum ? 0 : queued} color={LAT} />
            <path d="M67.4 41H75" stroke={FAINT} strokeWidth={0.26} />
          </g>
          <Packet p={written} from={[67.4, 41]} to={[75, 41]} color={LAT} r={1.5} />
        </Svg>
        <Database x={82} y={41} w={15} h={11} label="点击数" color={t > b.each - 0.1 && t < b.queue ? ERR : t > b.sum + 0.6 ? GOOD : undefined} o={counting} />
        <T x={50} y={35.4} size={2.8} weight={600} color={ERR} o={during(t, b.each - 0.1, b.queue - 0.2)}>
          点一次写一次
        </T>
        <T x={48.5} y={35.4} size={2.8} weight={600} color={CAP} o={during(t, b.sum - 0.1, b.outro + 9)}>
          每分钟加总，只写一次
        </T>
      </Scene>
      <Outro t={t} at={b.outro} drag={b.drag} still={still}>
        把流量往上拖，由你拍板
      </Outro>
    </>
  )
}

export const film: FilmDef = { title: "短链接", audio, timing, poster: 28, Stage }

export default function UrlShortenerFilm() {
  return <FilmPlayer film={film} />
}
