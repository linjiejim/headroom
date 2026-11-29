import * as React from "react"
import { trace } from "@/lab/colors"
import { dist } from "@/lab/random"
import { simulateQueue, snapshot } from "@/lab/sim"
import { FilmPlayer } from "../../FilmPlayer"
import { Draw, Frac, M, Scene, Svg, T, V, easeInOut, enter, glide, lerp, span, type FilmDef, type StageProps } from "../../kit"
import timing from "./timing.json"
import audio from "./audio.mp3"

const REQ = trace.request
const LAT = trace.latency
const ERR = trace.error
const CAP = trace.capacity
const MUTED = "var(--muted-foreground)"
const FAINT = "var(--faint-foreground)"

/*
 * 利用率与等待, 62 s. Scenes, each keyed to the words that introduce it:
 *   title (+20% traffic → ×5 latency) → a live queue in front of one server, bursts and all
 *   → W = S / (1 − ρ) assembles → bars at 50 / 80 / 90%, most of each bar is waiting
 *   → the curve, flat then turning up past 80% → the p99 is 4.6 × the mean
 *   → four servers at 70%, one dies, the rest jump to 93% → "try it below".
 */

// The queue scene plays a real M/M/1 run at ρ = 0.85 (service time 1 unit), from a moment where it starts
// empty and a burst builds up right as the narration says 扎堆.
const RUN = simulateQueue({ lambda: 0.85, service: dist.exponential(1), count: 400, seed: 34, warmup: 0 })
const SIM_T0 = 10
const SIM_SPEED = 1.6

function Stage({ t, b, still }: StageProps) {
  const rise = (at: number, d = 1.6) => (still ? 0 : (1 - enter(t, at, 0.5)) * d)

  const title = span(t, 0.25, b.queue - 0.45)
  const queue = span(t, b.queue - 0.25, b.law - 0.45)
  const law = span(t, b.law - 0.2, b.numbers - 0.45)
  const numbers = span(t, b.numbers - 0.2, b.curve - 0.45)
  const curve = span(t, b.curve - 0.2, b.tail - 0.45)
  const tail = span(t, b.tail - 0.2, b.headroom - 0.45)
  const headroom = span(t, b.headroom - 0.2, b.outro - 0.45)
  const outro = enter(t, b.outro - 0.1, 0.5)

  return (
    <>
      <Scene o={title}>
        <T x={50} y={17} size={7.4} weight={600} o={enter(t, 0.3, 0.6)} dy={rise(0.3)}>
          利用率与等待
        </T>
        <T x={30} y={34} size={4.4} weight={600} color={REQ} o={enter(t, b.more)} dy={rise(b.more)}>
          流量 +20%
        </T>
        <Svg>
          <Draw d="M43 34 H55 M53.2 32.6 L55 34 L53.2 35.4" p={enter(t, b.more + 0.5, 0.6)} stroke={MUTED} strokeWidth={0.35} />
        </Svg>
        <T x={71} y={34} size={4.4} weight={600} color={LAT} o={enter(t, b.slow)} dy={rise(b.slow)}>
          响应时间 ×5
        </T>
        <T x={50} y={44} size={2.4} color={MUTED} o={enter(t, b.slow + 0.8)}>
          <M className="tabular">利用率 80% → 96%</M>
        </T>
      </Scene>

      <Scene o={queue}>
        <QueueShot t={t} b={b} />
      </Scene>

      <Scene o={law}>
        <Law t={t} b={b} />
      </Scene>

      <Scene o={numbers}>
        <Bars t={t} b={b} still={still} />
      </Scene>

      <Scene o={curve}>
        <Curve t={t} b={b} />
      </Scene>

      <Scene o={tail}>
        <Tail t={t} b={b} still={still} />
      </Scene>

      <Scene o={headroom}>
        <Headroom t={t} b={b} still={still} />
      </Scene>

      <Scene o={outro}>
        <T x={50} y={24} size={6} weight={600} dy={rise(b.outro)}>
          动手试试
        </T>
        <T x={50} y={32.5} size={2.8} color={MUTED} o={enter(t, b.drag)} dy={rise(b.drag, 1)}>
          拖动下面实验台的利用率
        </T>
        <Svg>
          <g opacity={enter(t, b.drag + 0.3)} transform={`translate(0 ${still ? 0 : Math.sin(t * 3.2) * 0.6})`} strokeWidth={0.45}>
            <path d="M50 38 V45 M47.6 42.6 L50 45 L52.4 42.6" />
          </g>
        </Svg>
      </Scene>
    </>
  )
}

/** Users → queue → server → done, drawn from the simulated run. */
function QueueShot({ t, b }: Pick<StageProps, "t" | "b">) {
  const simT = SIM_T0 + Math.max(0, t - b.queue) * SIM_SPEED
  const snap = snapshot(RUN, simT, true)
  const waiting = snap.waiting[0].length
  const busy = snap.serving[0] >= 0
  const Y = 25
  const SLOTS = 8
  const cell = 2.8
  const gap = 0.6
  const q0 = 32
  const q1 = q0 + SLOTS * cell + (SLOTS - 1) * gap + 1.2
  const travel = 1.1 // simulated units along a pipe
  const dots: React.ReactNode[] = []
  for (let i = 0; i < RUN.n; i++) {
    const a = RUN.arrive[i]
    if (a > simT + travel) break
    if (a > simT) {
      const p = 1 - (a - simT) / travel
      dots.push(<circle key={`i${i}`} cx={lerp(9, q0 - 1, p)} cy={Y} r={0.75} fill={REQ} stroke="none" />)
    }
    const e = RUN.end[i]
    if (e <= simT && simT < e + travel) {
      const p = (simT - e) / travel
      dots.push(<circle key={`o${i}`} cx={lerp(82, 95, p)} cy={Y} r={0.75} fill={REQ} stroke="none" />)
    }
  }
  const meter = enter(t, b.busy, 0.6)
  return (
    <>
      <Svg>
        <g opacity={enter(t, b.queue - 0.1)}>
          <path d={`M9 ${Y} H${q0 - 1}`} stroke={FAINT} strokeWidth={0.25} />
          <rect x={q0 - 0.6} y={Y - 2.6} width={q1 - q0 + 0.6} height={5.2} rx={0.8} fill="var(--background)" strokeWidth={0.25} />
          {Array.from({ length: SLOTS }, (_, k) => (
            <rect key={k} x={q0 + 0.6 + k * (cell + gap)} y={Y - 1.6} width={cell} height={3.2} rx={0.4} stroke="none" fill={k >= SLOTS - waiting ? REQ : "var(--muted)"} />
          ))}
          <path d={`M${q1} ${Y} H66`} stroke={FAINT} strokeWidth={0.25} />
          <rect x={66} y={Y - 4.5} width={16} height={9} rx={1.2} fill="var(--background)" strokeWidth={0.3} />
          <rect x={68} y={Y - 1.6} width={cell} height={3.2} rx={0.4} stroke="none" fill={busy ? REQ : "var(--muted)"} />
          <path d={`M82 ${Y} H95`} stroke={FAINT} strokeWidth={0.25} />
        </g>
        {dots}
        <g opacity={meter}>
          <rect x={30} y={44} width={40} height={1.6} rx={0.8} fill="var(--muted)" stroke="none" />
          <rect x={30} y={44} width={40 * 0.85 * easeInOut((t - b.busy) / 1.2)} height={1.6} rx={0.8} fill={CAP} stroke="none" />
        </g>
      </Svg>
      <T x={9} y={Y - 5.5} size={2.3} anchor="start" color={MUTED} o={enter(t, b.random)}>
        随机到达
      </T>
      <T x={(q0 + q1) / 2} y={Y - 5.5} size={2.3} color={MUTED} o={enter(t, b.queue)}>
        队列
      </T>
      <T x={(q0 + q1) / 2} y={Y + 6} size={2.4} weight={600} color={waiting >= 5 ? LAT : MUTED} o={enter(t, b.wait - 0.3)} className="tabular">
        排队 {waiting}
      </T>
      <T x={76.5} y={Y + 0.1} size={2.3} o={enter(t, b.queue)}>
        服务器
      </T>
      <T x={30} y={40.5} size={2.4} anchor="start" color={MUTED} o={meter}>
        利用率 <V>ρ</V>
      </T>
      <T x={70} y={40.5} size={2.4} anchor="end" weight={600} color={CAP} o={meter} className="tabular">
        85%
      </T>
    </>
  )
}

function Law({ t, b }: Pick<StageProps, "t" | "b">) {
  const words: [number, string, React.ReactNode, number][] = [
    [26, "平均响应时间", <V key="w">W</V>, b.lawW + 0.3],
    [50, "处理时间", <V key="s">S</V>, b.lawS],
    [74, "空闲的比例", <M key="r">1 − <V>ρ</V></M>, b.lawRho],
  ]
  return (
    <>
      <T x={50} y={22} size={8}>
        <span className="inline-flex items-center gap-[0.3em]">
          <span style={{ opacity: enter(t, b.lawW) }} className="inline-flex items-center gap-[0.3em]">
            <V c={LAT}>W</V>
            <M>=</M>
          </span>
          <Frac
            top={
              <span style={{ opacity: enter(t, b.lawS) }}>
                <V>S</V>
              </span>
            }
            bottom={
              <span style={{ opacity: enter(t, b.lawRho) }}>
                <M>
                  1 − <V c={CAP}>ρ</V>
                </M>
              </span>
            }
            bar={enter(t, b.lawS + 0.2, 0.5)}
          />
        </span>
      </T>
      {words.map(([x, word, sym, at]) => (
        <T key={word} x={x} y={44} size={2.5} color={MUTED} o={enter(t, at + 0.2)}>
          <span className="inline-flex items-baseline gap-[0.5em]">
            <span className="text-foreground">{sym}</span>
            {word}
          </span>
        </T>
      ))}
    </>
  )
}

/** Response time at 50 / 80 / 90%: a grey stretch of processing, the rest waiting. */
function Bars({ t, b, still }: Pick<StageProps, "t" | "b" | "still">) {
  const X0 = 26
  const PER_MS = 0.06 // stage units per millisecond: 1 s → 60
  const rows: [string, number, string, number][] = [
    ["50%", 200, "200 ms", b.n50],
    ["80%", 500, "500 ms", b.n80],
    ["90%", 1000, "1 s", b.n90],
  ]
  return (
    <>
      <T x={50} y={9} size={2.6} color={MUTED} o={enter(t, b.numbers)}>
        处理一个请求 <M className="tabular">100 ms</M>，其余都在排队
      </T>
      <Svg>
        {rows.map(([, ms, , at], i) => {
          const y = 18 + i * 11
          const grow = still ? enter(t, at) : easeInOut((t - at) / 0.8)
          const w = ms * PER_MS * grow
          const proc = Math.min(w, 100 * PER_MS)
          return (
            <g key={ms} stroke="none">
              {grow > 0.001 && <rect x={X0} y={y - 2.2} width={proc} height={4.4} rx={0.6} fill="var(--muted-foreground)" opacity={0.55} />}
              {w > proc && <rect x={X0 + proc} y={y - 2.2} width={w - proc} height={4.4} rx={0.6} fill={LAT} />}
            </g>
          )
        })}
      </Svg>
      {rows.map(([label, ms, value, at], i) => {
        const y = 18 + i * 11
        return (
          <React.Fragment key={label}>
            <T x={X0 - 2} y={y} size={2.8} anchor="end" color={MUTED} o={enter(t, at - 0.2)} className="tabular">
              利用率 {label}
            </T>
            <T x={X0 + ms * PER_MS + 1.6} y={y} size={3} anchor="start" weight={600} color={LAT} o={enter(t, at + 0.6)} className="tabular">
              <M>{value}</M>
            </T>
          </React.Fragment>
        )
      })}
    </>
  )
}

/** W / S against ρ: flat, then turning up past 80%. */
function Curve({ t, b }: Pick<StageProps, "t" | "b">) {
  const OX = 18
  const OY = 47
  const XS = 66 // ρ 0 → 1
  const YS = 1.9 // per multiple of S; 20 × S reaches y ≈ 9
  const px = (r: number) => OX + r * XS
  const py = (m: number) => OY - m * YS
  const path = (a: number, z: number) => {
    let d = ""
    for (let k = 0; k <= 60; k++) {
      const r = a + ((z - a) * k) / 60
      d += `${k ? "L" : "M"}${px(r).toFixed(2)} ${py(1 / (1 - r)).toFixed(2)}`
    }
    return d
  }
  const axes = enter(t, b.axes, 0.6)
  return (
    <>
      <Svg>
        <Draw d={`M${OX} ${OY} H${OX + XS + 2}`} p={axes} />
        <Draw d={`M${OX} ${OY} V7`} p={axes} />
        <g opacity={enter(t, b.axes + 0.4)} strokeWidth={0.2}>
          {[0.5, 0.8, 1].map((r) => (
            <path key={r} d={`M${px(r)} ${OY} v0.9`} />
          ))}
          {[5, 10, 20].map((m) => (
            <path key={m} d={`M${OX} ${py(m)} h-0.9`} />
          ))}
        </g>
        <g opacity={enter(t, b.knee - 0.1)}>
          <path d={`M${px(0.8)} ${OY} V8`} stroke={FAINT} strokeWidth={0.25} strokeDasharray="0.8 0.8" />
        </g>
        <Draw d={path(0, 0.8)} p={easeInOut((t - (b.flat - 0.7)) / 1.6)} stroke={LAT} strokeWidth={0.45} />
        <Draw d={path(0.8, 0.95)} p={easeInOut((t - (b.up - 0.4)) / 0.9)} stroke={LAT} strokeWidth={0.45} />
      </Svg>
      <T x={OX + XS + 3} y={OY} size={2.3} anchor="start" color={MUTED} o={enter(t, b.axes + 0.4)}>
        利用率
      </T>
      <T x={OX - 1} y={4.4} size={2.3} anchor="start" color={MUTED} o={enter(t, b.axes + 0.4)}>
        响应时间是处理时间的几倍
      </T>
      {(
        [
          [0.5, "50%"],
          [0.8, "80%"],
          [1, "100%"],
        ] as const
      ).map(([r, s]) => (
        <T key={s} x={px(r)} y={OY + 2.8} size={2.1} color={r === 0.8 ? "var(--foreground)" : MUTED} weight={r === 0.8 ? 600 : undefined} o={enter(t, r === 0.8 ? b.knee : b.axes + 0.5)} className="tabular">
          {s}
        </T>
      ))}
      {[5, 10, 20].map((m) => (
        <T key={m} x={OX - 1.6} y={py(m)} size={2.1} anchor="end" color={MUTED} o={enter(t, b.axes + 0.5)} className="tabular">
          {m}×
        </T>
      ))}
      <T x={px(0.4)} y={py(1.67) - 3.5} size={2.4} color={MUTED} o={enter(t, b.flat)}>
        很平
      </T>
      <T x={px(0.95) - 2} y={py(20) + 1} size={2.6} anchor="end" weight={600} color={LAT} o={enter(t, b.up + 0.3)}>
        往上翻
      </T>
    </>
  )
}

/** At 80%: the mean is 500 ms, the slowest 1% wait about 2.3 s. */
function Tail({ t, b, still }: Pick<StageProps, "t" | "b" | "still">) {
  const X0 = 28
  const PER_MS = 0.026 // 2.3 s → 60 units
  const mean = 500
  const p99 = 500 * Math.log(100)
  const g1 = still ? enter(t, b.avg) : easeInOut((t - b.avg) / 0.7)
  const g2 = still ? enter(t, b.p99) : easeInOut((t - b.p99) / 1.2)
  return (
    <>
      <T x={50} y={10} size={2.6} color={MUTED} o={enter(t, b.tail)}>
        利用率 <M className="tabular">80%</M> 时
      </T>
      <Svg>
        <rect x={X0} y={20} width={mean * PER_MS * g1} height={4.4} rx={0.6} fill={LAT} stroke="none" opacity={g1 > 0.001 ? 0.6 : 0} />
        <rect x={X0} y={31} width={p99 * PER_MS * g2} height={4.4} rx={0.6} fill={LAT} stroke="none" opacity={g2 > 0.001 ? 1 : 0} />
      </Svg>
      <T x={X0 - 2} y={22.2} size={2.8} anchor="end" color={MUTED} o={enter(t, b.avg - 0.2)}>
        平均
      </T>
      <T x={X0 + mean * PER_MS + 1.6} y={22.2} size={3} anchor="start" weight={600} o={enter(t, b.avg + 0.5)} className="tabular">
        <M>500 ms</M>
      </T>
      <T x={X0 - 2} y={33.2} size={2.8} anchor="end" color={MUTED} o={enter(t, b.p99 - 0.2)}>
        最慢的 1%
      </T>
      <T x={X0 + p99 * PER_MS + 1.6} y={33.2} size={3} anchor="start" weight={600} color={LAT} o={enter(t, b.p99 + 1)} className="tabular">
        <M>2.3 s</M>
      </T>
      <T x={50} y={45} size={3.4} weight={600} color={LAT} o={enter(t, b.four)} className="tabular">
        <M>p99 ≈ 4.6 × 平均</M>
      </T>
    </>
  )
}

/** Four servers at 70%; one dies and the other three carry its load at 93%. */
function Headroom({ t, b, still }: Pick<StageProps, "t" | "b" | "still">) {
  const BASE = 46
  const H = 26
  const xs = [26, 42, 58, 74]
  const broken = enter(t, b.broken, 0.4)
  const level = still ? lerp(0.7, 0.933, broken) : glide(t, b.broken + 0.3, 0.7, 0.933, 0.9)
  const hot = level > 0.9
  return (
    <>
      <T x={50} y={8.5} size={3.2} weight={600} o={enter(t, b.headroom)}>
        机器不能用满
      </T>
      <T x={50} y={14} size={2.5} color={MUTED} o={enter(t, b.target)}>
        余量从延迟目标倒推，按坏掉一台之后算
      </T>
      <Svg>
        {xs.map((x, i) => {
          const dead = i === 3 && broken > 0.01
          const u = dead ? 0.7 * (1 - broken) : level
          return (
            <g key={x} stroke="none">
              <rect x={x - 4} y={BASE - H} width={8} height={H} rx={0.8} fill="var(--muted)" opacity={dead ? 0.5 : 1} />
              <rect x={x - 4} y={BASE - H * u} width={8} height={H * u} rx={0.8} fill={hot && !dead ? ERR : CAP} opacity={enter(t, b.headroom + 0.2 + i * 0.12)} />
              {dead && <path d={`M${x - 5} ${BASE - H - 1}L${x + 5} ${BASE + 1}M${x + 5} ${BASE - H - 1}L${x - 5} ${BASE + 1}`} stroke={ERR} strokeWidth={0.45} opacity={broken} />}
            </g>
          )
        })}
      </Svg>
      {xs.map((x, i) => {
        const dead = i === 3 && broken > 0.01
        return (
          <T key={x} x={x} y={BASE + 3} size={2.3} color={MUTED} o={enter(t, b.headroom + 0.2 + i * 0.12)}>
            {dead ? "挂了" : String.fromCharCode(65 + i)}
          </T>
        )
      })}
      {xs.slice(0, 3).map((x) => (
        <T key={x} x={x} y={BASE - H - 2.2} size={2.4} weight={600} color={hot ? ERR : CAP} o={enter(t, b.headroom + 0.5)} className="tabular">
          {Math.round(level * 100)}%
        </T>
      ))}
      <T x={88} y={30} size={2.6} anchor="middle" weight={600} color={ERR} o={enter(t, b.broken + 1)} className="tabular">
        <span className="flex flex-col items-center gap-[0.4em]">
          <span>响应时间</span>
          <M>3.3× → 15×</M>
        </span>
      </T>
    </>
  )
}

export const film: FilmDef = {
  title: "利用率与等待",
  audio,
  timing,
  poster: 4.9,
  Stage,
}

export default function UtilizationFilm() {
  return <FilmPlayer film={film} />
}
