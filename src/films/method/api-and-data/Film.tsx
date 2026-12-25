import { FilmPlayer } from "../../FilmPlayer"
import { M, Scene, Svg, T, clamp01, enter, lerp, type FilmDef, type StageProps } from "../../kit"
import { Big, CAP, ERR, FAINT, GOOD, LAT, MUTED, Outro, PAPER, REQ, SEC, Server, behindOutro, during, land, move } from "../../parts"
import timing from "./timing.json"
import audio from "./audio.mp3"

/*
 * 接口与数据模型. One row in a table and the likes that want to change it.
 *
 *   a photo, a heart, a number: a like flies over, the number goes up by one → the same again with the lock drawn: shut,
 *     add, open, two milliseconds → a photo takes off: hearts come twice as fast as the row can take them and pile up on
 *     its left, a minute in a few seconds (held)
 *   → the row splits into eight, the pile drains into all of them; reading adds them up again
 *   → the eight close into one, and a counter in memory stands in front of it: a stream in, one write a second out; it dies
 *     with a second of likes in it (held)
 *   → what to ask first.
 */

const ROW = { x: 72, y: 24, w: 26, h: 8 }
const ONE = 128

function Heart({ x, y, s = 1, color = REQ, o = 1 }: { x: number; y: number; s?: number; color?: string; o?: number }) {
  return <path d={`M${x} ${y + s}C${x - 2.1 * s} ${y - 0.4 * s} ${x - 1 * s} ${y - 1.5 * s} ${x} ${y - 0.5 * s}C${x + 1 * s} ${y - 1.5 * s} ${x + 2.1 * s} ${y - 0.4 * s} ${x} ${y + s}Z`} fill={color} stroke="none" opacity={o} />
}

function Stage({ t, b, still }: StageProps) {
  const p = (at: number, d = 0.7) => move(t, at, d, still)
  const photo = enter(t, 0.2) * (1 - enter(t, b.thousand + 0.6, 0.4))
  // one like, slowly: once plain, once with the lock
  const fly = t < b.held ? p(b.plus - 0.5, 0.6) : p(b.held + 0.2, 0.8)
  const added = (t > b.plus + 0.1 ? 1 : 0) + (t > b.unlock - 0.3 ? 1 : 0)
  const shut = t > b.lock - 0.1 && t < b.unlock - 0.1 ? 1 : 0
  const ms = 2 * clamp01((t - b.lock) / (b.unlock - b.lock))
  // the flood: one heart is five hundred likes; a minute runs from "thousand" to just before "thirty"
  const sec = 60 * clamp01((t - b.thousand) / (b.thirty - 0.4 - b.thousand))
  const split = p(b.eight - 0.2, 0.8) * (1 - p(b.batch - 0.1, 0.8))
  const drain = p(b.eight + 0.4, 1.8)
  const waiting = t > b.flood ? Math.round((sec / 60) * 60 * (1 - drain)) : 0
  const flooding = t > b.flood && t < b.eight + 2.4
  const mem = enter(t, b.mem - 0.1) * (1 - enter(t, b.ask - 0.2, 0.4))
  const dead = enter(t, b.lose - 0.1, 0.3)
  const flush = t > b.write - 0.2 && t < b.lose - 0.1 ? (t - b.write + 0.2) % 1 : -1
  const inMem = t > b.lose - 0.1 ? 1000 : t < b.write - 0.2 ? 1000 * clamp01((t - b.mem) / (b.write - 0.2 - b.mem)) : 1000 * (((t - b.write + 0.2) % 1))
  const gone = 1 - enter(t, b.ask - 0.2, 0.4)
  const rowX = lerp(ROW.x, 82, p(b.batch, 0.8))
  const rowW = lerp(ROW.w, 20, p(b.batch, 0.8))
  const hot = t > b.pile - 0.2 && split < 0.5 && t < b.batch
  return (
    <>
      <Scene o={behindOutro(t, b.outro)}>
        {/* the photo */}
        <Svg>
          <g opacity={photo}>
            <rect x={13} y={13} width={20} height={16} rx={1.2} fill={PAPER} />
            <path d="M14.4 26.5L20 19.5L23.6 23.6L26.6 20.6L31.6 26.5Z" fill="var(--muted)" stroke="none" />
            <circle cx={27.6} cy={17} r={1.4} fill="var(--muted)" stroke="none" />
          </g>
          <Heart x={19} y={33.6} s={1.7} color={REQ} o={photo * enter(t, b.intro + 0.6)} />
          {/* one like on its way */}
          {fly > 0 && fly < 1 && <Heart x={lerp(21, ROW.x - ROW.w / 2 - 1, fly)} y={lerp(33, ROW.y, fly)} s={1.4} />}
        </Svg>
        <T x={22.4} y={33.8} size={3.4} anchor="start" weight={600} o={photo * enter(t, b.field - 0.6)} className="tabular">
          <M>{ONE + added}</M>
        </T>

        {/* the row, or its eight parts */}
        <Svg>
          {Array.from({ length: 8 }, (_, i) => {
            const y = lerp(ROW.y, 8.6 + i * 5, split)
            const h = lerp(ROW.h, 4, split)
            if (i > 0 && split <= 0.001) return null
            return <rect key={i} x={rowX - rowW / 2} y={y - h / 2} width={rowW} height={h} rx={0.9} fill={PAPER} stroke={hot ? ERR : shut || split > 0.2 ? CAP : "currentColor"} strokeWidth={hot || shut || split > 0.2 ? 0.42 : 0.28} opacity={enter(t, b.field - 0.4) * gone} />
          })}
          {/* the lock */}
          <g opacity={enter(t, b.lock - 0.3) * (1 - enter(t, b.flood - 0.2)) } stroke={shut ? CAP : FAINT}>
            <path d={`M${ROW.x + 16.4} ${ROW.y - 0.4}v-1.6a1.4 1.4 0 0 1 2.8 0${shut ? "v1.6" : ""}`} strokeWidth={0.6} fill="none" transform={shut ? undefined : "translate(0 -0.8)"} />
            <rect x={ROW.x + 15.6} y={ROW.y - 0.4} width={4.4} height={3.4} rx={0.6} fill={shut ? CAP : FAINT} stroke="none" />
          </g>
          <g opacity={during(t, b.lock - 0.1, b.flood - 0.2)}>
            <rect x={ROW.x - ROW.w / 2} y={33} width={ROW.w} height={1.8} rx={0.5} fill="var(--muted)" stroke="none" />
            <rect x={ROW.x - ROW.w / 2} y={33} width={(ROW.w * ms) / 2} height={1.8} rx={0.5} fill={CAP} stroke="none" />
          </g>
        </Svg>
        <T x={rowX - rowW / 2} y={lerp(ROW.y - 6.4, 3.8, split)} size={2.4} anchor="start" color={MUTED} o={enter(t, b.field - 0.3) * gone}>
          数据库里的一行{split > 0.5 ? "，拆成 8 行" : ""}
        </T>
        <T x={rowX} y={ROW.y} size={3.2} weight={600} o={enter(t, b.field - 0.2) * (1 - enter(t, b.eight - 0.3, 0.3) * (1 - enter(t, b.batch + 0.5))) * gone} className="tabular">
          点赞数 <M>{t < b.flood ? ONE + added : t < b.batch ? ONE + 2 + Math.round(500 * sec) : "6 万"}</M>
        </T>
        <T x={ROW.x + ROW.w / 2} y={37.4} size={3} anchor="end" weight={600} color={CAP} o={during(t, b.lock, b.flood - 0.2)} className="tabular">
          <M>{ms.toFixed(1)} 毫秒</M>
        </T>
        <Big x={50} y={47} t={t} at={b.five - 0.1} until={b.flood - 0.2} still={still} color={CAP} size={4.6}>
          一行，每秒最多改 500 次
        </Big>
        <T x={50} y={52} size={2.8} color={MUTED} o={during(t, b.nohelp - 0.1, b.flood - 0.2)}>
          加从库、加核，都还是这一行
        </T>

        {/* the pile */}
        <Svg>
          {flooding && Array.from({ length: waiting }, (_, i) => <Heart key={i} x={54 - Math.floor(i / 6) * 4.4} y={ROW.y - 10 + (i % 6) * 4} s={1.35} color={ERR} />)}
          {/* spread over the eight */}
          {drain > 0 && drain < 1 && Array.from({ length: 16 }, (_, i) => {
            const q = clamp01((drain * 1.6 - (i % 8) * 0.07 - (i > 7 ? 0.35 : 0)) / 0.5)
            return q > 0 && q < 1 ? <Heart key={i} x={lerp(50, ROW.x - ROW.w / 2, q)} y={lerp(ROW.y, 8.6 + (i % 8) * 5, q)} s={1.2} /> : null
          })}
          {/* and added up again */}
          {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => <path key={i} d={`M${ROW.x + ROW.w / 2} ${8.6 + i * 5}L${ROW.x + 19} ${26}`} stroke={LAT} strokeWidth={0.26} opacity={during(t, b.sum - 0.2, b.batch - 0.2)} />)}
        </Svg>
        <T x={33} y={42} size={2.6} color={MUTED} o={during(t, b.thousand + 0.4, b.split - 0.2)} className="tabular">
          等着的赞：<M>{Math.round(500 * sec).toLocaleString("en").replace(",", " ")}</M>（一颗算 500 个）
        </T>
        <T x={ROW.x} y={34.4} size={2.8} color={MUTED} o={during(t, b.thousand, b.split - 0.2)} className="tabular">
          第 <M>{sec.toFixed(0)}</M> 秒
        </T>
        <Big x={50} y={50} t={t} at={b.thirty - 0.1} until={b.split - 0.2} still={still} color={ERR} size={4.8}>
          平均要等 30 秒
        </Big>
        {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
          <T key={i} x={ROW.x} y={8.6 + i * 5} size={2.4} color={CAP} o={during(t, b.eight + 0.5, b.batch - 0.2)} className="tabular">
            <M>+{125} 次/秒</M>
          </T>
        ))}
        <T x={ROW.x + 20} y={26} size={3.4} anchor="start" weight={600} color={LAT} o={during(t, b.sum - 0.1, b.batch - 0.2)}>
          加
        </T>
        <T x={28} y={26} size={3.6} weight={600} color={GOOD} o={during(t, b.eight + 1.6, b.batch - 0.2)}>
          每行才 125 次，不用排
        </T>

        {/* a counter in memory */}
        <Svg>
          {mem > 0 && dead < 0.5 && Array.from({ length: 14 }, (_, i) => {
            const q = (t * 1.5 + i * 0.618) % 1
            return <Heart key={i} x={lerp(10, 34, q)} y={ROW.y + (((i * 7) % 5) - 2) * 1.7} s={1.05} o={mem * Math.min(1, q * 5)} />
          })}
          <path d={`M54 ${ROW.y}H${rowX - rowW / 2}`} stroke={FAINT} strokeWidth={0.24} opacity={mem} />
          {flush >= 0 && flush < 0.45 && <rect x={lerp(54, rowX - rowW / 2 - 3, flush / 0.45)} y={ROW.y - 1.2} width={3} height={2.4} rx={0.5} fill={SEC} stroke="none" />}
        </Svg>
        <Server x={45} y={ROW.y} w={18} h={11} label={dead > 0.5 ? "" : <>内存 <M className="tabular">+{Math.round(inMem / 50) * 50}</M></>} color={dead > 0.5 ? ERR : SEC} dead={dead} o={mem} />
        <T x={63} y={ROW.y - 3.4} size={2.6} weight={600} color={SEC} o={during(t, b.write - 0.1, b.ask - 0.2)}>
          每秒写一次
        </T>
        <Big x={45} y={36} t={t} at={b.lose} until={b.ask - 0.2} still={still} color={ERR} size={4}>
          丢了 1000 个赞
        </Big>

        {/* the questions */}
        <T x={50} y={26} size={4.6} weight={600} color={MUTED} o={during(t, b.ask + 0.1, b.q1 - 0.4)}>
          用哪种数据库？
        </T>
        <Svg>
          <path d={`M34 26.2H${lerp(34, 66, p(b.ask + 1.1, 0.4))}`} stroke={ERR} strokeWidth={0.6} opacity={during(t, b.ask + 1, b.q1 - 0.4)} />
        </Svg>
        {[["谁来读？", b.q1], ["谁来写？", b.q2], ["多少人改同一个数？", b.q3]].map(([q, at], i) => (
          <T key={q as string} x={50} y={16 + i * 10} size={i === 2 ? 4.8 : 4.2} weight={600} color={i === 2 ? REQ : undefined} o={enter(t, (at as number) - 0.1)} scale={land(t, (at as number) - 0.1, still, 1.15)}>
            {q}
          </T>
        ))}
      </Scene>
      <Outro t={t} at={b.outro} drag={b.drag} still={still}>
        换三种记法
      </Outro>
    </>
  )
}

export const film: FilmDef = { title: "接口与数据模型", audio, timing, poster: 26, Stage }

export default function ApiAndDataFilm() {
  return <FilmPlayer film={film} />
}
