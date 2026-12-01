import { trace } from "@/lab/colors"
import { BASE, MU, PEAK, buffering } from "@/widgets/async/buffering"
import { FilmPlayer } from "../../FilmPlayer"
import { M, Scene, Svg, T, World, camera, easeInOut, enter, lerp, spring, type FilmDef, type StageProps } from "../../kit"
import timing from "./timing.json"
import audio from "./audio.mp3"

const REQ = trace.request
const ERR = trace.error
const GOOD = trace.good
const CAP = trace.capacity
const LAT = trace.latency
const MUTED = "var(--muted-foreground)"
const FAINT = "var(--faint-foreground)"

/*
 * 削峰, 64 s. One world: a rate chart on top, the system below (a push source, the queue as a reservoir,
 * the consumers). Two runs of the lab's model, the same 30-second burst to 1800 a second:
 *   the burst starts and the chart's blue line jumps past the purple capacity line → what doesn't fit goes
 *   into the reservoir, its fill grows to 2.4 万, the consumers keep their pace → hold on「一条也没丢」→ the
 *   last message to go in is marked and walks to the front while a timer counts its 24 s → the burst is over
 *   and the reservoir drains on the 400 a second of spare capacity → a wall slides in at 1 万 (the camera
 *   pushes in): the reservoir fills in 12.5 s and the rest falls away, red → pull back: the chart's red line is
 *   what was dropped → 「动手试试」.
 * Fill levels and rates are the runs' own timeline bins (simulateQueue), the walk of the last message is the
 * fluid model the lesson quotes (24 000 ahead, served 1000 a second).
 */

const A = buffering({ burst: 30, limit: 100_000 })
const B = buffering({ burst: 30, limit: 10_000 })
const PEAK_BACKLOG = (PEAK - MU) * 30
const START = 20
const END = 50

const bin = (run: typeof A, key: "firsts" | "rejected", sim: number) => {
  const a = run.tl[key]
  const i = Math.max(0, Math.min(a.length - 1, Math.floor(sim / run.tl.dt)))
  return a[i]
}
const waitingAt = (run: typeof A, sim: number) => {
  const i = Math.max(0, Math.min(run.waiting.length - 1, Math.floor(sim / run.tl.dt)))
  return run.waiting[i]
}

// ── geometry ─────────────────────────────────────────────────────────────────
// Chart: x 10 … 90 ↔ simulated 15 … 115 s, y 22 … 6 ↔ 0 … 2000 a second.
// System on y 42: source pill (9, 42) 10 × 5; the reservoir x 24 … 70, y 37 … 47, filling from the right
// (the front, next to the consumers) at 46 units per 2.4 万; for the small queue its left edge slides in to
// the 1 万 mark; consumers box 74 … 88; out to 97.
const CX = (sim: number) => lerp(10, 90, (sim - 15) / 100)
const CY = (r: number) => lerp(22, 6, Math.min(1, r / 2000))
const Q0 = 24
const Q1 = 70
const QW = Q1 - Q0
const fillW = (n: number) => (Math.min(PEAK_BACKLOG, n) / PEAK_BACKLOG) * QW
const SY = 42

function clockOf(keys: [number, number][]) {
  return (t: number) => {
    if (t <= keys[0][0]) return keys[0][1]
    for (let i = 1; i < keys.length; i++) {
      const [t1, s1] = keys[i]
      if (t <= t1) {
        const [t0, s0] = keys[i - 1]
        return t1 > t0 ? lerp(s0, s1, (t - t0) / (t1 - t0)) : s1
      }
    }
    return keys[keys.length - 1][1]
  }
}

/** Dots along a segment at a density that follows the rate (particle i shows while i < n), at fixed phases. */
function dots(t: number, n: number, max: number, from: [number, number], to: [number, number], speed: number, color: string, key: string) {
  const len = Math.hypot(to[0] - from[0], to[1] - from[1])
  return Array.from({ length: Math.min(max, Math.round(n)) }, (_, i) => {
    const p = (((t * speed + ((i * 0.618034) % 1) * len) % len) + len) % len / len
    return <circle key={`${key}${i}`} cx={lerp(from[0], to[0], p)} cy={lerp(from[1], to[1], p)} r={0.6} fill={color} stroke="none" />
  })
}

function Stage({ t, b, still }: StageProps) {
  const simA = clockOf([
    [0, 18],
    [b.push, START],
    [b.none, END],
    [b.last, END],
    [b.twentyfour, END + 24],
    [b.cleared, 110],
    [b.small - 0.3, 112],
  ])(t)
  const bStart = b.tenk
  const simB = clockOf([
    [bStart, START],
    [b.fills, START + 12.5],
    [b.longer, END],
    [b.short, 75],
  ])(t)
  const onB = t >= b.small
  const run = onB ? B : A
  const sim = onB ? simB : simA
  const backlog = onB ? (t < bStart ? 0 : waitingAt(B, simB)) : waitingAt(A, simA)
  const arriving = t < b.push && !onB ? BASE : bin(run, "firsts", sim)
  const dropping = onB ? bin(B, "rejected", sim) : 0
  const full = onB && backlog >= 9900

  // ── camera: push into the reservoir while the small queue fills, pull back for the chart ──
  const cam = camera(
    t,
    [
      { t: 0, x: 50, y: 28.125, zoom: 1 },
      { t: b.small - 0.3, x: 48, y: 41, zoom: 1.25, dur: 1 },
      { t: b.longer - 0.4, x: 50, y: 28.125, zoom: 1, dur: 1 },
    ],
    still,
  )
  const close = enter(t, b.small - 0.4, 0.3) * (1 - enter(t, b.longer + 0.3, 0.4))
  const outro = enter(t, b.outro - 0.1, 0.6)
  const appear = enter(t, 0.2, 0.6)
  const land = (at: number) => (still ? 1 : lerp(1.3, 1, Math.min(1, Math.max(0, spring(t, at)))))

  // the wall of the small queue slides in from the left when it is asked about
  const wallX = Q1 - fillW(10_000)
  const wall = still ? (t >= b.tenk ? 1 : 0) : easeInOut((t - b.tenk + 0.6) / 0.8)
  const qLeft = onB ? lerp(Q0, wallX, wall) : Q0

  // the chart: arrivals up to the clock; for run B, the drops too
  const line = (r: typeof A, key: "firsts" | "rejected", upto: number) => {
    const pts: string[] = []
    for (let i = 0; i < r.tl.t.length; i++) {
      const s = r.tl.t[i] + r.tl.dt / 2
      if (s < 15) continue
      if (s > upto) break
      pts.push(`${CX(s).toFixed(2)} ${CY(r.tl[key][i]).toFixed(2)}`)
    }
    return pts.length > 1 ? `M${pts.join("L")}` : ""
  }
  const chartA = line(A, "firsts", onB ? 115 : simA)
  const chartB = onB ? line(B, "firsts", simB) : ""
  const dropsB = onB ? line(B, "rejected", simB) : ""

  // the last message of the burst (run A): enters at 50 s, walks to the front as the 24 000 ahead are served
  const ahead = Math.max(0, PEAK_BACKLOG - MU * (simA - END))
  const lastX = Q1 - fillW(ahead) + 0.6
  const lastOn = !onB && t >= b.last - 0.3 && simA <= END + 24.5
  const waited = Math.max(0, Math.min(24, simA - END))

  return (
    <>
      <World cam={cam}>
        <Scene o={1 - 0.9 * outro}>
          <Svg>
            {/* chart */}
            <g opacity={appear * (1 - close)}>
              <path d={`M10 22 H90 M10 22 V5`} stroke={FAINT} strokeWidth={0.22} />
              <path d={`M10 ${CY(MU)} H90`} stroke={CAP} strokeWidth={0.28} strokeDasharray="0.9 0.7" />
              <path d={`M${CX(START)} 22.6 V21.4 M${CX(END)} 22.6 V21.4`} stroke={FAINT} strokeWidth={0.22} />
              {chartA && <path d={chartA} stroke={REQ} strokeWidth={0.45} fill="none" opacity={onB ? 0.3 : 1} />}
              {chartB && <path d={chartB} stroke={REQ} strokeWidth={0.45} fill="none" />}
              {dropsB && <path d={dropsB} stroke={ERR} strokeWidth={0.45} fill="none" />}
            </g>
            {/* system */}
            <g opacity={appear}>
              <rect x={4} y={SY - 2.5} width={10} height={5} rx={2.5} fill="var(--background)" strokeWidth={0.28} />
              <path d={`M14 ${SY} H${qLeft - 0.6}`} stroke={FAINT} strokeWidth={0.22} />
              <rect x={qLeft} y={SY - 5} width={Q1 - qLeft} height={10} rx={1} fill="var(--background)" strokeWidth={full ? 0.4 : 0.28} stroke={full ? ERR : onB && wall > 0.5 ? CAP : "currentColor"} />
              <rect x={Q1 - fillW(backlog)} y={SY - 4.2} width={fillW(backlog)} height={8.4} rx={0.6} fill={REQ} opacity={0.75} stroke="none" />
              <path d={`M${Q1} ${SY} H74`} stroke={FAINT} strokeWidth={0.22} />
              <rect x={74} y={SY - 4} width={14} height={8} rx={1} fill="var(--background)" strokeWidth={0.28} />
              <path d={`M88 ${SY} H97`} stroke={FAINT} strokeWidth={0.22} />
            </g>
            <g opacity={appear * (1 - outro)}>
              {dots(t, arriving / 160, 12, [14, SY], [qLeft - 0.6, SY], 7, REQ, "in")}
              {dots(t, MU / 160, 7, [88, SY], [97, SY], 7, GOOD, "out")}
              {/* what doesn't fit falls away */}
              {full && dots(t, dropping / 160, 8, [wallX - 1.5, SY + 1], [wallX - 6, SY + 8.5], 5, ERR, "drop")}
            </g>
            {lastOn && <circle cx={lastX} cy={SY} r={1.1} fill={LAT} stroke="var(--background)" strokeWidth={0.3} />}
          </Svg>
          {/* labels */}
          <Scene o={appear * (1 - close)}>
            <T x={10} y={3} size={2.4} anchor="start" color={MUTED}>
              每秒消息数
            </T>
            <T x={90} y={CY(MU) - 1.6} size={2.4} anchor="end" color={CAP} o={enter(t, b.thousand - 0.1)} className="tabular">
              下游能处理 <M>1000</M> 条/秒
            </T>
            <T x={CX(42)} y={CY(PEAK) - 3} size={2.6} weight={600} color={REQ} o={enter(t, b.triple - 0.2) * (onB ? 0 : 1)} className="tabular" scale={land(b.triple)}>
              <M>1800</M> 条/秒
            </T>
            <T x={CX(35)} y={CY(1400)} size={2.4} color={MUTED} o={enter(t, b.eight - 0.1) * (1 - enter(t, b.small - 0.4, 0.3))} className="tabular">
              多出 <M>800</M> 条/秒
            </T>
            <T x={CX(70)} y={CY(450)} size={2.4} weight={600} color={ERR} o={onB ? enter(t, b.longer) : 0} className="tabular">
              被丢掉的
            </T>
          </Scene>
          <Scene o={appear}>
            <T x={9} y={SY} size={2.4} o={1 - close}>
              推送
            </T>
            <T x={81} y={SY} size={2.4}>
              消费者
            </T>
            <T x={81} y={SY + 7} size={2.4} color={CAP} o={enter(t, b.thousand - 0.1)} className="tabular">
              <M>1000</M> 条/秒
            </T>
            <T x={47} y={SY - 8} size={2.8} weight={600} color={full ? ERR : REQ} o={enter(t, b.queueIn - 0.1)} className="tabular" scale={land(b.total)}>
              积压 <M>{backlog >= 10_000 ? `${(backlog / 10_000).toFixed(1)} 万` : Math.round(backlog)}</M> 条
            </T>
            <T x={47} y={SY + 8.4} size={2.4} color={MUTED} o={enter(t, b.queueIn) * (1 - enter(t, b.last - 0.6, 0.3)) + enter(t, b.over + 1.4, 0.4) * (1 - enter(t, b.small - 0.5, 0.3))}>
              队列
            </T>
            <T x={(wallX + Q1) / 2} y={SY + 8.4} size={2.4} color={CAP} weight={600} o={onB ? enter(t, b.tenk) : 0} className="tabular">
              上限 <M>1</M> 万条
            </T>
            <T x={58} y={SY + 10.5} size={3} weight={600} color={GOOD} o={enter(t, b.none - 0.1) * (1 - enter(t, b.waitAll, 0.4))} scale={land(b.none)}>
              一条也没丢
            </T>
            <T x={lastX} y={SY + 8.4} size={2.4} weight={600} color={LAT} o={lastOn ? enter(t, b.last) * (1 - enter(t, b.over + 1.2, 0.4)) : 0} className="tabular">
              最后一条 · 已等 <M>{Math.round(waited)}</M> 秒
            </T>
            <T x={47} y={SY + 11.5} size={2.6} color={MUTED} o={enter(t, b.spare - 0.2) * (1 - enter(t, b.small - 0.5, 0.3))} className="tabular">
              余量 <M>{MU - BASE}</M> 条/秒，再要 <M>60</M> 秒
            </T>
            <T x={wallX - 8} y={SY + 11} size={2.6} weight={600} color={ERR} o={onB ? enter(t, b.drop - 0.1) * (1 - enter(t, b.longer + 0.3, 0.4)) : 0}>
              装不下的，丢掉
            </T>
          </Scene>
          <Scene o={appear * (1 - close) * enter(t, b.short - 0.3)}>
            <T x={66} y={7.6} size={3} weight={600} scale={land(b.short)}>
              队列只吸收短的突发
            </T>
          </Scene>
        </Scene>
      </World>

      <Scene o={outro}>
        <T x={50} y={24} size={6} weight={600} dy={still ? 0 : (1 - enter(t, b.outro, 0.5)) * 1.6}>
          动手试试
        </T>
        <T x={50} y={32.5} size={2.8} color={MUTED} o={enter(t, b.drag - 0.4)}>
          拖突发的时长和队列的大小
        </T>
        <Svg>
          <g opacity={enter(t, b.drag)} transform={`translate(0 ${still ? 0 : Math.sin(t * 3.2) * 0.6})`} strokeWidth={0.45}>
            <path d="M50 38 V45 M47.6 42.6 L50 45 L52.4 42.6" />
          </g>
        </Svg>
      </Scene>
    </>
  )
}

/** For checking the film against its narration in the browser console. */
export const debug = { A, B }

export const film: FilmDef = {
  title: "削峰：队列吸收突发",
  audio,
  timing,
  poster: 23.5,
  Stage,
}

export default function BufferingFilm() {
  return <FilmPlayer film={film} />
}
