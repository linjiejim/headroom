import { MU, overload } from "@/widgets/async/overload"
import { FilmPlayer } from "../../FilmPlayer"
import { M, Scene, Svg, T, clamp01, enter, lerp, type FilmDef, type StageProps } from "../../kit"
import { Axes, Big, CAP, Cells, ERR, FAINT, GOOD, MUTED, Outro, REQ, Server, Stream, behindOutro, cellsWidth, during, land, move, pathOf } from "../../parts"
import timing from "./timing.json"
import audio from "./audio.mp3"

/*
 * 队列不解决过载. A queue that only grows, over the line that says what it is good for.
 *
 *   120 in, 100 out: every second twenty stay; the queue runs off its cells → a mark on it: one second's worth; past it
 *     everybody has already left
 *   → under it the lab's own run: useful answers a second, falling to zero while the server's meter stays full (held)
 *   → the queue is cut: the cells past the mark drop off, the ones that don't fit bounce at the door in red, and the
 *     second line climbs back to a hundred.
 */

const GROW = overload("grow", { load: 1.2, timeout: 1, limit: 30 }).tl
const BOUND = overload("bound", { load: 1.2, timeout: 1, limit: 30 }).tl
const SPAN = 30
const CH = { x0: 14, x1: 90, y0: 50, y1: 32 }
const cx = (s: number) => lerp(CH.x0, CH.x1, s / SPAN)
const cy = (v: number) => lerp(CH.y0, CH.y1, v / 125)
const lineOf = (tl: typeof GROW, upto: number) => pathOf([[cx(0), cy(MU)] as const, ...Array.from(tl.t, (s, i) => [cx(s + tl.dt / 2), cy(tl.ok[i])] as const).filter((_, i) => tl.t[i] + tl.dt / 2 <= Math.min(SPAN, upto))])
const SLOTS = 14
const Q = { x: 27, y: 14 }
const W = cellsWidth(SLOTS)

function Stage({ t, b, still }: StageProps) {
  const over = t >= b.more - 0.2
  const cut = move(t, b.cut - 0.1, 0.7, still)
  // twenty more every second: ten to a cell
  const secs = t < b.left ? 0 : t < b.onesec ? 5 * clamp01((t - b.left) / (b.onesec - b.left)) : 5 + (t - b.onesec) * 1.2
  const waiting = cut > 0 ? 30 : Math.round(20 * secs)
  const n = cut > 0 ? 3 : Math.min(SLOTS, 1 + Math.round(waiting / 10))
  const late = t > b.each - 0.3 && cut < 0.5
  const chart = enter(t, b.wasted - 0.3, 0.6)
  const upto = lerp(0, SPAN, move(t, b.each, 4.2, still))
  const upto2 = lerp(0, SPAN, move(t, b.cut + 0.5, 4.5, still))
  const mark = Q.x + W - 10 * 3 + 0.1
  const srvX = Q.x + W + 11
  // a short queue first, then a bigger one
  const slots = Math.round(lerp(5, SLOTS, move(t, b.big - 0.1, 0.7, still)))
  const small = enter(t, b.queue - 0.2, 0.4)
  return (
    <>
      <Scene o={behindOutro(t, b.outro)}>
        <Svg>
          <g opacity={enter(t, 0.3, 0.5)}>
            <Stream t={t} from={[8, Q.y]} to={[Q.x - 1, Q.y]} n={over ? 7 : 5} speed={over ? 11 : 8} />
            <g opacity={small}>
              <Cells x={Q.x + (SLOTS - slots) * 3} y={Q.y} slots={slots} n={t < b.more ? 1 : n} color={late ? ERR : REQ} hot={late && n >= SLOTS} />
            </g>
            <path d={`M${Q.x + W + 1} ${Q.y}H${srvX - 6}`} stroke={FAINT} strokeWidth={0.24} />
            <Stream t={t} from={[srvX + 7, Q.y]} to={[96, Q.y]} n={4} speed={8} color={late ? ERR : GOOD} hollow={late} />
            {/* one second's worth of queue */}
            {t > b.onesec - 0.3 && <path d={`M${mark} ${Q.y - 2.6}V${Q.y + 4.8}`} stroke={ERR} strokeWidth={0.5} strokeDasharray="1 0.7" opacity={enter(t, b.onesec - 0.3) * (1 - cut)} />}
            {/* past the cut: gone, and what doesn't fit is turned away at the door */}
            {cut > 0 && <rect x={Q.x - 1} y={Q.y - 2.4} width={W - 5 * 3 + 0.4} height={4.8} fill="var(--muted)" stroke="none" opacity={0.92 * cut} />}
            {t > b.reject - 0.6 && [0, 1].map((i) => {
              const p = ((t * 0.7 + i / 2) % 1)
              return <circle key={i} cx={Q.x + W - 16 - p * 3} cy={Q.y + 1 + p * 11} r={0.8} fill="var(--background)" stroke={ERR} strokeWidth={0.35} opacity={1 - p} />
            })}
          </g>
          <g opacity={chart}>
            <Axes x0={CH.x0} x1={CH.x1} y0={CH.y0} y1={CH.y1 - 1} p={1} />
            <path d={`M${CH.x0} ${cy(MU)}H${CH.x1}`} stroke={CAP} strokeWidth={0.3} strokeDasharray="1 0.8" />
            <path d={lineOf(GROW, upto)} stroke={ERR} strokeWidth={0.6} fill="none" opacity={1 - 0.55 * cut} />
            {cut > 0 && <path d={lineOf(BOUND, upto2)} stroke={GOOD} strokeWidth={0.6} fill="none" />}
          </g>
        </Svg>
        <Server x={srvX} y={Q.y} w={13} label="服务器" size={2.5} load={over ? 1 : 0.9} o={enter(t, 0.3)} />
        <T x={8} y={Q.y - 4.6} size={3} anchor="start" weight={600} color={REQ} o={enter(t, b.more - 0.1)} className="tabular">
          每秒 <M>120</M>
        </T>
        <T x={srvX} y={Q.y - 6.6} size={3} weight={600} color={CAP} o={enter(t, b.in120 + 0.4)} className="tabular">
          每秒 <M>100</M>
        </T>
        <T x={Q.x + 4} y={Q.y - 6.6} size={3} anchor="start" weight={600} color={late ? ERR : undefined} o={enter(t, b.left - 0.1) * (1 - enter(t, b.short, 0.3))} className="tabular">
          排队 <M>{waiting}</M>
        </T>
        <T x={mark} y={Q.y + 7} size={2.8} weight={600} color={ERR} o={during(t, b.onesec - 0.1, b.short)}>
          要等 <M>1</M> 秒
        </T>
        <T x={82} y={Q.y + 7.4} size={3} weight={600} color={ERR} o={during(t, b.nobody - 0.1, b.short)} scale={land(t, b.nobody, still)}>
          没人要了
        </T>
        <T x={Q.x + 9} y={Q.y} size={2.8} weight={600} color={MUTED} o={enter(t, b.cut + 0.3)}>
          不许再长
        </T>
        <T x={Q.x + W - 19} y={Q.y + 14.6} size={2.8} weight={600} color={ERR} o={enter(t, b.reject - 0.1)}>
          当场说不
        </T>
        <T x={Q.x + W - 4} y={Q.y + 6.4} size={2.8} weight={600} color={GOOD} o={enter(t, b.intime - 0.1)}>
          来得及
        </T>
        <T x={CH.x0 + 1} y={CH.y1 - 3} size={2.4} anchor="start" color={MUTED} o={chart}>
          每秒做完、还有人要的
        </T>
        <T x={CH.x0 - 1} y={cy(MU)} size={2.4} anchor="end" color={CAP} o={chart} className="tabular">
          <M>100</M>
        </T>
        <Big x={56} y={cy(28)} t={t} at={b.none} until={b.bigger} still={still} color={ERR} size={6}>
          <M>0</M>
        </Big>
        <T x={56} y={cy(28)} size={3.2} weight={600} color={ERR} o={during(t, b.longer - 0.2, b.short)}>
          加长队列，只是等得更久
        </T>
        <Big x={56} y={cy(60)} t={t} at={b.served} still={still} color={GOOD} size={4.2}>
          大多数人拿到了结果
        </Big>
      </Scene>
      <Outro t={t} at={b.outro} drag={b.drag} still={still}>
        先看只加长队列，再换成限制长度
      </Outro>
    </>
  )
}

export const film: FilmDef = { title: "队列不解决过载", audio, timing, poster: 26, Stage }

export default function OverloadFilm() {
  return <FilmPlayer film={film} />
}
