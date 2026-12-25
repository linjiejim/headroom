import { APP, dayProfile } from "@/widgets/method/app"
import { FilmPlayer } from "../../FilmPlayer"
import { M, Scene, Svg, T, enter, lerp, type FilmDef, type StageProps } from "../../kit"
import { Axes, Big, CAP, ERR, FAINT, GOOD, MUTED, Outro, REQ, behindOutro, during, land, move, pathOf } from "../../parts"
import timing from "./timing.json"
import audio from "./audio.mp3"

/*
 * 从需求到约束. Three adjectives, then one chart that stays to the end.
 *
 *   three phrases, each with nothing under it → a number lands under each → the two that count people slide together into
 *     one rate, which becomes the flat line of a chart → the day's real curve is drawn over it: down before dawn, up at nine
 *   → the clock axis opens up around eight in the evening; the push stands up as a column and the scale has to stretch for
 *     it (held)
 *   → machines for the column: a line over everything, idle but for two minutes; the same visits spread over ten minutes
 *     (the same area, five times wider) and the line comes down with them.
 */

const AVG = (APP.dau * APP.viewsPerUser) / 86_400
const DAY = dayProfile(AVG)
const PUSHED = 500_000 * 6
const CH = { x0: 12, x1: 90, y0: 45, y1: 15 }
const WORDS = [
  { x: 20, word: "要快" },
  { x: 50, word: "用户很多" },
  { x: 80, word: "不能挂" },
]

function Stage({ t, b, still }: StageProps) {
  const p = (at: number, d = 0.7) => move(t, at, d, still)
  const words = 1 - enter(t, b.avg - 0.3, 0.5)
  const chart = enter(t, b.avg + 0.5, 0.6)
  const z = p(b.push + 0.6, 2.2)
  const [h0, h1] = [lerp(0, 19.4, z), lerp(24, 20.6, z)]
  const g = p(b.rush - 0.1, b.thirty - b.rush + 0.5)
  const sp = p(b.spread - 0.1, 1.5)
  const top = 8200 * (36_000 / 8200) ** g
  const minutes = lerp(2, 10, sp)
  const extra = (PUSHED / (minutes * 60)) * g
  const X = (h: number) => lerp(CH.x0, CH.x1, (h - h0) / (h1 - h0))
  const Y = (v: number) => lerp(CH.y0, CH.y1, v / top)
  const upto = t < b.push ? lerp(h0, h1, t < b.low ? p(b.shape + 0.2, b.low - b.shape - 0.1) * (4.5 / 24) : lerp(4.5 / 24, 21.5 / 24, p(b.low + 0.4, b.peak - b.low - 0.3)) + (2.5 / 24) * p(b.peak + 0.3, 0.8)) : h1
  const hours = Array.from({ length: 97 }, (_, i) => lerp(h0, h1, i / 96)).filter((h) => h <= upto)
  const curve = hours.map((h) => [X(h), Y(DAY.at(h * 3600))] as [number, number])
  const drawn = t > b.shape + 0.2 && curve.length > 1
  const head = curve.at(-1)
  const [s0, s1] = [20, 20 + minutes / 60]
  const base = DAY.at(20 * 3600)
  const cap = lerp(32_000, 11_600, sp)
  const capO = enter(t, b.buy - 0.1)
  const tick = (h: number, label: string, o: number) => (
    <T key={label} x={X(h)} y={CH.y0 + 2.6} size={2.2} color={MUTED} o={o * chart} className="tabular">
      {label}
    </T>
  )
  const put = (at: number) => ({ o: enter(t, at - 0.1) * words, scale: land(t, at - 0.1, still) })
  return (
    <>
      <Scene o={behindOutro(t, b.outro)}>
        {WORDS.map(({ x, word }, i) => (
          <T key={word} x={x} y={p(b.numbers - 0.2) * -4 + 22} size={5} weight={600} color={t > b.useless ? FAINT : undefined} o={enter(t, b.intro + 0.1 + i * 1.05) * words}>
            {word}
          </T>
        ))}
        <Svg>
          {WORDS.map(({ x }, i) => <path key={x} d={`M${x - 9} 33H${x + 9}`} stroke={FAINT} strokeWidth={0.3} strokeDasharray="1 1" opacity={enter(t, b.useless - 0.3 + i * 0.12) * words * (1 - 0.6 * p(b.numbers))} />)}
        </Svg>
        {WORDS.map(({ x }) => (
          <T key={x} x={x} y={29.4} size={4} weight={600} color={ERR} o={during(t, b.useless - 0.1, b.numbers - 0.3)}>
            ?
          </T>
        ))}
        <T x={50} y={28} size={4.2} weight={600} color={REQ} {...put(b.n1)}><M>500 万人</M></T>
        <T x={50} y={36.5} size={4.2} weight={600} color={REQ} {...put(b.n2)}><M>× 60 张</M></T>
        <T x={20} y={29.5} size={4.2} weight={600} color={REQ} {...put(b.n3)}><M>200 毫秒</M></T>
        <T x={80} y={29.5} size={4.2} weight={600} color={REQ} {...put(b.n3 + 0.9)}><M>99.9%</M></T>
        <T x={50} y={7} size={3} color={MUTED} o={during(t, b.avg, b.push)} className="tabular">
          500 万人 × 60 张 ÷ 一天的 86 400 秒
        </T>

        <Svg>
          <Axes {...CH} p={p(b.avg + 0.4)} />
          {/* the average, flat */}
          <path d={`M${CH.x0} ${Y(AVG)}H${lerp(CH.x0, CH.x1, p(b.avgn - 0.6, 0.8))}`} stroke={MUTED} strokeWidth={0.4} strokeDasharray="1.4 1" opacity={chart} />
          {drawn && <path d={`${pathOf(curve)}V${CH.y0}H${CH.x0}Z`} fill={REQ} fillOpacity={0.12} stroke="none" />}
          {/* what the machines could do and nobody asks for */}
          {capO > 0 && <path d={`M${CH.x0} ${Y(cap)}H${CH.x1}V${curve.at(-1)![1]}${curve.slice().reverse().map(([x, y]) => `L${x.toFixed(2)} ${y.toFixed(2)}`).join("")}Z`} fill={CAP} fillOpacity={0.09 * capO} stroke="none" />}
          {g > 0 && <path d={`M${X(s0)} ${Y(base)}V${Y(base + extra)}H${X(s1)}V${Y(base)}Z`} fill={REQ} fillOpacity={0.85} stroke="none" />}
          {drawn && <path d={pathOf(curve)} stroke={REQ} strokeWidth={0.6} fill="none" strokeLinejoin="round" />}
          {drawn && t < b.push && head && <circle cx={head[0]} cy={head[1]} r={0.9} fill={REQ} stroke="none" />}
          <path d={`M${CH.x0} ${Y(cap)}H${lerp(CH.x0, CH.x1, p(b.buy - 0.1, 0.8))}`} stroke={CAP} strokeWidth={0.55} opacity={capO} />
        </Svg>
        {[0, 6, 12, 18, 24].map((h) => tick(h, `${h} 点`, 1 - enter(t, b.push + 0.5, 0.4)))}
        {[["19:30", 19.5], ["20:00", 20], ["20:30", 20.5]].map(([l, h]) => tick(h as number, l as string, enter(t, b.push + 2, 0.5)))}
        <Big x={51} y={Y(AVG) - 4} t={t} at={b.avgn - 0.1} until={b.shape + 0.1} still={still} size={4}>
          每秒 3500 次
        </Big>
        <T x={CH.x1 + 1} y={Y(AVG)} size={2.6} anchor="start" color={MUTED} o={enter(t, b.avgn) * (1 - enter(t, b.rush - 0.2))}>
          平均
        </T>
        <T x={X(4.5)} y={Y(AVG * 0.18) - 3} size={2.8} weight={600} color={REQ} o={during(t, b.low, b.push + 0.3)}>
          <M>1/5</M>
        </T>
        <T x={X(21.5)} y={Y(AVG * 1.9) - 3} size={2.8} weight={600} color={REQ} o={during(t, b.peak, b.push + 0.3)}>
          <M>× 1.9</M>
        </T>
        <T x={X(20)} y={11} size={3} weight={600} color={REQ} o={during(t, b.send - 0.1, b.rush + 0.1)} scale={land(t, b.send, still)}>
          推送：拾光有新照片
        </T>
        <Svg>
          <path d={`M${X(20)} 13.4V${Y(base) - 1}`} stroke={REQ} strokeWidth={0.35} strokeDasharray="0.9 0.7" opacity={during(t, b.send, b.rush + 0.1)} />
        </Svg>
        <Big x={X(s1) + 3} y={20} t={t} at={b.thirty} until={b.choice - 0.2} still={still} color={ERR} size={4.6} anchor="start">
          每秒 3 万次
        </Big>
        <T x={X(s1) + 3} y={25.5} size={3.2} anchor="start" weight={600} color={MUTED} o={during(t, b.nine, b.choice - 0.2)}>
          平均的 <M>8.8</M> 倍
        </T>
        <T x={CH.x0 + 2} y={Y(cap) - 2.4} size={2.8} anchor="start" weight={600} color={CAP} o={capO}>
          要准备的机器
        </T>
        <T x={33} y={27} size={3} weight={600} color={CAP} o={during(t, b.buy + 0.8, b.spread - 0.2)}>
          只用两分钟，其余全闲着
        </T>
        <T x={X(20) + 8} y={Y(base + extra) - 6} size={3} weight={600} color={REQ} o={enter(t, b.spread + 0.8)}>
          分批发，10 分钟
        </T>
        <T x={50} y={13} size={3.8} weight={600} color={GOOD} o={enter(t, b.top - 0.1)} scale={land(t, b.top - 0.1, still, 1.15)}>
          最忙时每秒 <M>1.1</M> 万次，200 毫秒内打开
        </T>
      </Scene>
      <Outro t={t} at={b.outro} drag={b.drag} still={still}>
        拖一拖推送的比例
      </Outro>
    </>
  )
}

export const film: FilmDef = { title: "从需求到约束", audio, timing, poster: 36, Stage }

export default function RequirementsFilm() {
  return <FilmPlayer film={film} />
}
