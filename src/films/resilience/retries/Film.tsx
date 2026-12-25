import { HORIZON, OUTAGE_AT, RATE, completions, simulateHerd, simulateLoad } from "@/widgets/resilience/retry"
import { FilmPlayer } from "../../FilmPlayer"
import { M, Scene, Svg, T, World, camera, enter, lerp, type FilmDef, type StageProps } from "../../kit"
import { Axes, Big, Client, ERR, FAINT, GOOD, LAT, MUTED, Outro, Packet, REQ, Server, behindOutro, during, land, move, pathOf } from "../../parts"
import timing from "./timing.json"
import audio from "./audio.mp3"

/*
 * 重试、退避与抖动. Two places, one camera move between them.
 *
 *   a request fails, a second one gets through → the service dies, one request becomes four, thrown at it in a burst
 *   → below, the same thing measured: the lab's run of 150 a second through an eight-second outage, the line jumping to
 *     600; then the budget's line under it, barely over 150 (held)
 *   → the camera goes down: a hundred clients as a hundred dots, each at the moment it got through, on a log axis.
 *     Without jitter they stand in columns of ten, each column twice as far off; with it the same dots slide apart to the
 *     left (simulateHerd, the lab's own).
 */

const OUTAGE = 8
const PLAIN = simulateLoad({ outage: OUTAGE, max: 3, base: 0.2, jitter: false, budget: false }).tl
const SAVED = simulateLoad({ outage: OUTAGE, max: 3, base: 0.2, jitter: false, budget: true }).tl
const CH = { x0: 14, x1: 90, y0: 50, y1: 27 }
const cx = (s: number) => lerp(CH.x0, CH.x1, s / 30)
const cy = (v: number) => lerp(CH.y0, CH.y1, v / 700)
const lineOf = (tl: typeof PLAIN, upto: number) => pathOf(Array.from(tl.t, (s, i) => [cx(s), cy(tl.firsts[i] + tl.retries[i])] as const).filter((_, i) => tl.t[i] <= Math.min(29.5, upto) && tl.t[i] < HORIZON))

/** The hundred clients: when each got through, and its place in a column of those that did at about the same moment. */
const LX = { x0: 14, x1: 90 }
const lx = (s: number) => lerp(LX.x0, LX.x1, Math.log(Math.max(0.01, s) / 0.01) / Math.log(20 / 0.01))
const place = (kind: "none" | "full") => {
  const run = simulateHerd(100, kind)
  const heap = new Map<number, number>()
  const order = run.done.map((d, i) => [d, i] as const).sort((a, b) => a[0] - b[0])
  const out: [number, number][] = []
  for (const [d, i] of order) {
    const col = Math.round(lx(d) / 1.9)
    const n = heap.get(col) ?? 0
    heap.set(col, n + 1)
    out[i] = [col * 1.9, 98 - n * 1.9]
  }
  return { at: out, last: completions(run).at(-1)![0], median: order[49][0] }
}
const NONE = place("none")
const FULL = place("full")

function Stage({ t, b, still }: StageProps) {
  const p = (at: number, d = 0.7) => move(t, at, d, still)
  const dead = enter(t, b.down - 0.1, 0.3)
  const sysO = enter(t, 0.3, 0.5)
  const chart = enter(t, b.load - 0.3, 0.5)
  const plain = lerp(4, 30, p(b.six - 1.2, 2.2))
  const saved = lerp(4, 30, p(b.purse + 0.2, 2.6))
  const cam = camera(t, [{ t: 0, x: 50, y: 28.125 }, { t: b.herd - 0.2, x: 50, y: 84, dur: 1.2 }], still)
  const upper = 1 - enter(t, b.herd, 0.5)
  const lower = enter(t, b.herd + 0.4, 0.5)
  const land1 = p(b.ten - 0.2, 2.6)
  const spread = p(b.random, 1.6)
  const from: [number, number] = [22, 13]
  const to: [number, number] = [71, 13]
  return (
    <>
      <Scene o={behindOutro(t, b.outro)}>
        <World cam={cam}>
          <Scene o={upper}>
            <Client x={16} y={13} label="客户端" w={12} o={sysO} />
            <Server x={79} y={13} w={16} label="下游" dead={dead} color={dead > 0.5 ? ERR : undefined} o={sysO} />
            <Svg>
              <path d={`M22 13H71`} stroke={FAINT} strokeWidth={0.22} opacity={sysO} />
              {/* one fails, the second gets through */}
              <Packet p={p(b.intro + 0.3, 0.9)} from={from} to={to} color={ERR} hollow />
              <Packet p={p(b.ok - 0.9, 0.9)} from={from} to={to} color={GOOD} />
              {/* the same request, four times over */}
              {t > b.down && [0, 1, 2, 3].map((i) => <Packet key={i} p={p(b.use - 0.2 + i * 0.32, 0.9)} from={from} to={to} color={ERR} hollow={i > 0} />)}
              {t > b.load && t < b.budget && Array.from({ length: 16 }, (_, i) => <Packet key={i} p={(((t - b.load) * 0.8 + i / 16) % 1) + 0.001} from={from} to={to} color={ERR} hollow={i % 4 > 0} />)}
              {t > b.budget && Array.from({ length: 5 }, (_, i) => <Packet key={i} p={(((t - b.load) * 0.5 + i / 5) % 1) + 0.001} from={from} to={to} color={REQ} />)}
              <g opacity={chart}>
                <Axes x0={CH.x0} x1={CH.x1} y0={CH.y0} y1={CH.y1} p={1} />
                <rect x={cx(OUTAGE_AT)} y={CH.y1} width={cx(OUTAGE_AT + OUTAGE) - cx(OUTAGE_AT)} height={CH.y0 - CH.y1} fill={ERR} fillOpacity={0.08} stroke="none" />
                <path d={`M${CH.x0} ${cy(RATE)}H${CH.x1}`} stroke={FAINT} strokeWidth={0.24} strokeDasharray="0.8 0.7" />
                <path d={lineOf(PLAIN, plain)} stroke={ERR} strokeWidth={0.55} fill="none" opacity={t > b.purse ? 0.45 : 1} />
                {t > b.purse && <path d={lineOf(SAVED, saved)} stroke={GOOD} strokeWidth={0.6} fill="none" />}
              </g>
            </Svg>
            <T x={46} y={7.5} size={3.2} weight={600} color={GOOD} o={during(t, b.ok, b.whatif)}>
              再来一次，成了
            </T>
            <Big x={46} y={7.5} t={t} at={b.four} until={b.budget} still={still} color={ERR} size={4.4}>
              <M>1 → 4</M> 次
            </Big>
            <T x={46} y={7.5} size={3.2} weight={600} color={GOOD} o={enter(t, b.tenth - 0.2)}>
              重试最多 <M>10%</M>
            </T>
            <T x={CH.x0} y={CH.y1 - 2.4} size={2.4} anchor="start" color={MUTED} o={chart}>
              每秒打到下游的请求
            </T>
            <T x={CH.x0 - 1} y={cy(RATE)} size={2.4} anchor="end" color={MUTED} o={chart} className="tabular">
              <M>150</M>
            </T>
            <T x={cx(OUTAGE_AT + OUTAGE / 2)} y={CH.y0 + 2.8} size={2.4} color={ERR} o={chart}>
              挂了 <M>8</M> 秒
            </T>
            <Big x={cx(OUTAGE_AT + OUTAGE) + 2} y={cy(600)} t={t} at={b.six} until={b.cap11} still={still} color={ERR} anchor="start">
              <M>600</M>
            </Big>
            <Big x={cx(OUTAGE_AT + OUTAGE) + 2} y={cy(300)} t={t} at={b.cap11} still={still} color={GOOD} anchor="start">
              <M>×1.1</M>
            </Big>
          </Scene>
          <Scene o={lower}>
            <Svg>
              <path d={`M${LX.x0} 100H${LX.x1}`} stroke={FAINT} strokeWidth={0.26} />
              {NONE.at.map(([x, y], i) => {
                // all at the door on the left first, then each lands where it got through; jitter slides them apart
                const col = Math.min(1, Math.max(0, land1 * 2 - (x - LX.x0) / 80))
                const a: [number, number] = [6 + (i % 5) * 1.2, 74 + Math.floor(i / 5) * 1.2]
                const m: [number, number] = [lerp(a[0], x, col), lerp(a[1], y, col)]
                return <circle key={i} cx={lerp(m[0], FULL.at[i][0], spread)} cy={lerp(m[1], FULL.at[i][1], spread)} r={t > b.same && t < b.again ? 0.4 : 0.75} fill={t > b.same && t < b.again ? ERR : spread > 0.5 ? GOOD : LAT} stroke="none" />
              })}
              {[0.1, 1, 10].map((s) => <path key={s} d={`M${lx(s)} 100v0.9`} stroke={FAINT} strokeWidth={0.24} />)}
            </Svg>
            {[0.1, 1, 10].map((s) => (
              <T key={s} x={lx(s)} y={103} size={2.4} color={MUTED} className="tabular">
                <M>{s} s</M>
              </T>
            ))}
            <T x={50} y={62} size={2.8} color={MUTED}>
              一个点是一个客户端，落在它连上的那一刻
            </T>
            <T x={50} y={69} size={4} weight={600} color={LAT} o={during(t, b.double - 0.2, b.jitter)} scale={land(t, b.double, still)}>
              每一轮，都挤成一堆
            </T>
            <T x={50} y={69} size={4} weight={600} color={GOOD} o={enter(t, b.spread - 0.1) * (1 - enter(t, b.quick, 0.3))} scale={land(t, b.spread, still)}>
              加一点随机
            </T>
            <T x={lx(NONE.last)} y={90} size={3} anchor="end" weight={600} color={LAT} o={enter(t, b.slow - 0.2)} className="tabular">
              不加随机：<M>{Math.round(NONE.last)}</M> 秒
            </T>
            <T x={lx(FULL.median) + 2} y={69} size={3.4} weight={600} color={GOOD} o={enter(t, b.early - 0.1)} scale={land(t, b.early, still)} className="tabular">
              一半人 <M>{FULL.median < 1 ? `${Math.round(FULL.median * 1000)} ms` : `${FULL.median.toFixed(1)} s`}</M> 内连上
            </T>
          </Scene>
        </World>
      </Scene>
      <Outro t={t} at={b.outro} drag={b.drag} still={still}>
        先打开重试预算，再看抖动
      </Outro>
    </>
  )
}

export const film: FilmDef = { title: "重试、退避与抖动", audio, timing, poster: 20, Stage }

export default function RetriesFilm() {
  return <FilmPlayer film={film} />
}
