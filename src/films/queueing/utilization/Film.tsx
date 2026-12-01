import * as React from "react"
import { trace } from "@/lab/colors"
import { dist } from "@/lab/random"
import { simulateQueue, snapshot } from "@/lab/sim"
import { FilmPlayer } from "../../FilmPlayer"
import { Draw, Frac, M, Scene, Svg, T, V, World, camera, easeInOut, enter, glide, lerp, spring, type FilmDef, type StageProps } from "../../kit"
import timing from "./timing.json"
import audio from "./audio.mp3"

const REQ = trace.request
const LAT = trace.latency
const ERR = trace.error
const CAP = trace.capacity
const GOOD = trace.good
const MUTED = "var(--muted-foreground)"
const FAINT = "var(--faint-foreground)"

/*
 * 利用率与等待, 72 s. Each beat grows out of the one before; nothing fades to an empty stage.
 *
 *   two bars: traffic +20%, response time ×5. "Where did the time go?"
 *   → the response-time bar becomes the queue, the traffic bar its incoming pipe: a real M/M/1 run at 80%,
 *     bursts and all, with the server's busy meter
 *   → the queue shrinks to a header and W = S / (1 − ρ) assembles under it
 *   → the formula moves to the corner; 50 / 80 / 90%: 100 ms of work, the rest waiting
 *   → the scale pulls back so the slowest 1% at 80% fits: 2.3 s
 *   → the three bar ends fly to their places on the axes and the curve is drawn through them
 *   → the curve moves right; four servers at 70% sit on it at 3.3×; one dies, the point climbs to 15×
 *   → a latency target across the curve, read down to the most it may run, counted after a failure
 *   → "try it below".
 */

const B = timing.beats as Record<string, number>
const RHO = 0.8
const SIM_SPEED = 1.6
const TRAVEL = 1.1
const SLOTS = 8

// The queue scene plays a real M/M/1 run at 80% (service time 1 unit). Its starting moment is found in the run:
// the queue is empty when the scene appears and a burst of at least four builds up as the narration says 扎堆.
const RUN = simulateQueue({ lambda: RHO, service: dist.exponential(1), count: 600, seed: 21, warmup: 0 })
const simAt = (t: number, t0: number) => t0 + Math.max(0, t - B.queue) * SIM_SPEED
const SIM_T0 = (() => {
  for (let t0 = 5; t0 < RUN.horizon - 60; t0 += 0.05) {
    if (snapshot(RUN, t0, true).waiting[0].length) continue
    let ok = true
    let peak = 0
    for (let ft = B.queue; ft < B.law; ft += 0.1) {
      const w = snapshot(RUN, simAt(ft, t0), true).waiting[0].length
      if (w > SLOTS - 1) ok = false
      if (ft >= B.burst && ft <= B.wait + 1) peak = Math.max(peak, w)
      if (ft < B.burst - 0.5 && w > 2) ok = false
      if (ft >= B.wait - 0.6 && ft <= B.wait + 1.2 && w < 3) ok = false
    }
    if (ok && peak >= 4) return t0
  }
  throw new Error("no burst")
})()

// ── geometry of the queue scene ─────────────────────────────────────────────
const Y = 24
const CELL = 3.2
const GAP = 0.7
const Q0 = 30
const Q1 = Q0 + SLOTS * CELL + (SLOTS - 1) * GAP + 1.2
const SV = { x: 68, w: 16, h: 10 }

// ── the curve: ρ 0 → 1 across 66 units from x 18, W/S up 1.9 units per multiple from y 47 ──
const OX = 18
const OY = 47
const XS = 66
const YS = 1.9
const px = (r: number) => OX + r * XS
const py = (m: number) => OY - m * YS
const curvePath = (a: number, z: number) => {
  let d = ""
  for (let k = 0; k <= 60; k++) {
    const r = a + ((z - a) * k) / 60
    d += `${k ? "L" : "M"}${px(r).toFixed(2)} ${py(1 / (1 - r)).toFixed(2)}`
  }
  return d
}

// ── the bars: 50 / 80 / 90% ──
const X0 = 26
const ROWS: [number, number, string][] = [
  [0.5, 200, "200 ms"],
  [0.8, 500, "500 ms"],
  [0.9, 1000, "1 s"],
]
const P99 = 500 * Math.log(100)
const RHO_MAX = 1 - 1 / 3 // a target of 3 × S

/**
 * The servers' utilisation through the last three lines: four at 70%; one dies, three at 93%; planned from the
 * target, four at 50%; one dies, three at 67%, right on the target.
 */
function opLevel(t: number, b: Record<string, number>, still: boolean) {
  const g = (at: number, from: number, to: number) => (still ? (t >= at ? to : from) : glide(t, at, from, to, 1.1))
  if (t < b.goal - 0.2) return g(b.dies + 0.3, 0.7, 14 / 15)
  if (t < b.after + 0.3) return g(b.goal - 0.2, 14 / 15, 0.5)
  return g(b.after + 0.3, 0.5, RHO_MAX)
}
const isDead = (t: number, b: Record<string, number>) => (t >= b.dies && t < b.goal - 0.2) || t >= b.after + 0.3
const levelColor = (t: number, b: Record<string, number>, level: number) => (level > 0.9 ? ERR : t >= b.after + 0.3 ? GOOD : CAP)

function Stage({ t, b, still }: StageProps) {
  const rise = (at: number, d = 1.6) => (still ? 0 : (1 - enter(t, at, 0.5)) * d)
  const pop = (at: number, from = 1.3) => (still || t < at ? 1 : lerp(from, 1, spring(t, at)))

  // phases (each one hands over to the next instead of fading to empty)
  const hookOut = still ? (t >= b.queue ? 1 : 0) : easeInOut((t - (b.queue - 0.5)) / 0.9)
  const queueOut = enter(t, b.numbers - 0.3, 0.5)
  const lawIn = enter(t, b.law - 0.1, 0.4)
  const lawToCorner = still ? (t >= b.numbers ? 1 : 0) : easeInOut((t - (b.numbers - 0.3)) / 0.9)
  const toCurve = still ? (t >= b.axes ? 1 : 0) : easeInOut((t - (b.axes - 0.1)) / 1.1)
  const curveAside = still ? (t >= b.headroom ? 1 : 0) : easeInOut((t - (b.headroom - 0.2)) / 1.0)
  const outro = enter(t, b.outro - 0.1, 0.6)

  // the queue scene's camera: full size, then a header above the formula
  const qcam = camera(
    t,
    [
      { t: 0, x: 50, y: 28.125, zoom: 1 },
      { t: b.law - 0.4, x: 50, y: 52, zoom: 0.55, dur: 0.9 },
    ],
    still,
  )
  // the curve's camera: full size, then the right half
  const ccam = camera(
    t,
    [
      { t: 0, x: 50, y: 28.125, zoom: 1 },
      { t: b.headroom - 0.2, x: 23, y: 27, zoom: 0.68, dur: 1.0 },
    ],
    still,
  )

  return (
    <>
      <Scene o={1 - 0.9 * outro}>
        {/* the hook: two bars, and the response-time bar becomes the queue */}
        <Hook t={t} b={b} still={still} out={hookOut} />

        <Scene o={(1 - queueOut) * enter(t, b.queue - 0.2, 0.3)}>
          <World cam={qcam}>
            <QueueShot t={t} b={b} pop={pop} header={enter(t, b.law - 0.4, 0.5)} />
          </World>
        </Scene>

        <Scene o={lawIn * (1 - enter(t, b.axes - 0.3, 0.5))}>
          <Law t={t} b={b} corner={lawToCorner} />
        </Scene>

        <Scene o={enter(t, b.numbers - 0.1, 0.3) * (1 - enter(t, b.axes + 0.8, 0.4))}>
          <Bars t={t} b={b} still={still} toCurve={toCurve} />
        </Scene>

        <Scene o={enter(t, b.axes - 0.2, 0.3)}>
          <World cam={ccam}>
            <Curve t={t} b={b} still={still} toCurve={toCurve} />
          </World>
        </Scene>

        <Scene o={curveAside}>
          <Servers t={t} b={b} still={still} />
        </Scene>
      </Scene>

      <Scene o={outro}>
        <T x={50} y={24} size={6} weight={600} dy={rise(b.outro)}>
          动手试试
        </T>
        <T x={50} y={32.5} size={2.8} color={MUTED} o={enter(t, b.drag)} dy={rise(b.drag, 1)}>
          拖动利用率，看队伍怎么变长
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

/** Traffic +20%, response time ×5; then the orange bar turns into the queue and the blue one into its pipe. */
function Hook({ t, b, still, out }: Pick<StageProps, "t" | "b" | "still"> & { out: number }) {
  const traffic = still ? (t >= b.more ? 1.2 : 1) : lerp(1, 1.2, easeInOut((t - b.more) / 0.6))
  const resp = still ? (t >= b.slow ? 5 : 1) : glide(t, b.slow, 1, 5, 0.9)
  const labels = enter(t, 0.3, 0.6) * (1 - enter(t, b.queue - 0.6, 0.3))
  // bars: traffic at y 18, response at y 30, from x 30
  const tb = { x: 30, y: 16, w: 30 * traffic, h: 4 }
  const rb = { x: 30, y: 28, w: 7 * resp, h: 4 }
  // their places in the queue scene
  const pipe = { x: 9, y: Y - 0.12, w: Q0 - 10, h: 0.25 }
  const lane = { x: Q0 - 0.6, y: Y - 2.6, w: Q1 - Q0 + 0.6, h: 5.2 }
  const m = (a: typeof tb, z: typeof tb) => ({ x: lerp(a.x, z.x, out), y: lerp(a.y, z.y, out), w: lerp(a.w, z.w, out), h: lerp(a.h, z.h, out) })
  const T1 = m(tb, pipe)
  const R1 = m(rb, lane)
  if (out >= 0.999) return null
  return (
    <>
      <Svg>
        <g opacity={enter(t, 0.3, 0.5)}>
          <rect x={T1.x} y={T1.y} width={T1.w} height={T1.h} rx={Math.min(0.6, T1.h / 2)} fill={REQ} stroke="none" opacity={lerp(1, 0.5, out)} />
          <rect x={R1.x} y={R1.y} width={R1.w} height={R1.h} rx={lerp(0.6, 0.8, out)} fill={LAT} stroke="none" opacity={1 - out} />
          <rect x={R1.x} y={R1.y} width={R1.w} height={R1.h} rx={0.8} fill="none" stroke={LAT} strokeWidth={0.35} opacity={out} />
        </g>
      </Svg>
      <T x={50} y={8} size={2.6} color={MUTED} o={enter(t, b.code) * labels}>
        代码一行没改
      </T>
      <T x={28} y={18} size={2.8} anchor="end" color={MUTED} o={labels}>
        流量
      </T>
      <T x={28} y={30} size={2.8} anchor="end" color={MUTED} o={labels}>
        响应时间
      </T>
      <T x={tb.x + tb.w + 1.6} y={18} size={3.4} anchor="start" weight={600} color={REQ} o={enter(t, b.more + 0.3) * labels} className="tabular">
        <M>+20%</M>
      </T>
      <T x={rb.x + rb.w + 1.6} y={30} size={3.4} anchor="start" weight={600} color={LAT} o={enter(t, b.slow + 0.5) * labels} className="tabular">
        <M>×5</M>
      </T>
      <T x={50} y={42} size={3.4} weight={600} o={enter(t, b.where) * labels}>
        时间去哪了？
      </T>
    </>
  )
}

/** Users → queue → server → done, drawn from the simulated run. */
function QueueShot({ t, b, pop, header }: Pick<StageProps, "t" | "b"> & { pop: (at: number, from?: number) => number; header: number }) {
  const simT = simAt(t, SIM_T0)
  const snap = snapshot(RUN, simT, true)
  const waiting = snap.waiting[0].length
  const busy = snap.serving[0] >= 0
  const dots: React.ReactNode[] = []
  for (let i = 0; i < RUN.n; i++) {
    const a = RUN.arrive[i]
    if (a > simT + TRAVEL) break
    if (a > simT) {
      const p = 1 - (a - simT) / TRAVEL
      dots.push(<circle key={`i${i}`} cx={lerp(9, Q0 - 1, p)} cy={Y} r={0.85} fill={REQ} stroke="none" />)
    }
    const e = RUN.end[i]
    if (e <= simT && simT < e + TRAVEL) {
      const p = (simT - e) / TRAVEL
      dots.push(<circle key={`o${i}`} cx={lerp(SV.x + SV.w, 96, p)} cy={Y} r={0.85} fill={REQ} stroke="none" />)
    }
  }
  const meter = enter(t, b.busy, 0.6)
  const hot = waiting >= 4
  const labels = 1 - header
  return (
    <>
      <Svg>
        <g opacity={enter(t, b.queue - 0.1)}>
          <path d={`M${Q1} ${Y} H${SV.x}`} stroke={FAINT} strokeWidth={0.25} />
          {Array.from({ length: SLOTS }, (_, k) => (
            <rect key={k} x={Q0 + 0.6 + k * (CELL + GAP)} y={Y - 1.6} width={CELL} height={3.2} rx={0.4} stroke="none" fill={k >= SLOTS - waiting ? REQ : "var(--muted)"} />
          ))}
          <rect x={SV.x} y={Y - SV.h / 2} width={SV.w} height={SV.h} rx={1.2} fill="var(--background)" strokeWidth={0.3} stroke={busy && t >= b.busy ? CAP : "currentColor"} />
          <rect x={SV.x + 2} y={Y - 1.6} width={CELL} height={3.2} rx={0.4} stroke="none" fill={busy ? REQ : "var(--muted)"} />
          <path d={`M${SV.x + SV.w} ${Y} H96`} stroke={FAINT} strokeWidth={0.25} />
        </g>
        <path d={`M9 ${Y} H${Q0 - 1}`} stroke={FAINT} strokeWidth={0.25} />
        <rect x={Q0 - 0.6} y={Y - 2.6} width={Q1 - Q0 + 0.6} height={5.2} rx={0.8} fill="none" stroke={hot && t >= b.wait - 0.4 ? LAT : "currentColor"} strokeWidth={0.28} />
        {dots}
        <g opacity={meter * labels}>
          <rect x={30} y={40} width={40} height={1.8} rx={0.9} fill="var(--muted)" stroke="none" />
          <rect x={30} y={40} width={40 * RHO * easeInOut((t - b.busy) / 1.2)} height={1.8} rx={0.9} fill={CAP} stroke="none" />
        </g>
      </Svg>
      <T x={9} y={Y - 6} size={2.6} anchor="start" color={MUTED} o={enter(t, b.random) * labels}>
        随机到达
      </T>
      <T x={(Q0 + Q1) / 2} y={Y - 6} size={2.6} color={MUTED} o={enter(t, b.queue) * labels}>
        队列
      </T>
      <T x={(Q0 + Q1) / 2} y={Y + 6.4} size={2.8} weight={600} color={hot ? LAT : MUTED} o={enter(t, b.wait - 0.6) * labels} className="tabular">
        <span className="inline-block" style={{ transform: `scale(${hot ? pop(b.wait - 0.6, 1.2) : 1})` }}>
          排队 {waiting}
        </span>
      </T>
      <T x={SV.x + SV.w / 2 + 2.2} y={Y} size={2.6} o={enter(t, b.queue) * labels}>
        服务器
      </T>
      <T x={30} y={36.6} size={2.8} anchor="start" color={MUTED} o={meter * labels}>
        利用率 <V>ρ</V>：干活的时间占比
      </T>
      <T x={70} y={36.6} size={2.8} anchor="end" weight={600} color={CAP} o={meter * labels} className="tabular">
        <M>80%</M>
      </T>
    </>
  )
}

/** W = S / (1 − ρ), assembled under the queue; then it moves to the top-left corner as a reference. */
function Law({ t, b, corner }: Pick<StageProps, "t" | "b"> & { corner: number }) {
  const words: [number, string, React.ReactNode, number][] = [
    [26, "平均响应时间", <V key="w">W</V>, b.lawW + 0.3],
    [50, "处理时间", <V key="s">S</V>, b.lawS],
    [
      74,
      "闲着的比例",
      <M key="r">
        1 − <V>ρ</V>
      </M>,
      b.lawRho,
    ],
  ]
  const x = lerp(50, 12, corner)
  const y = lerp(33, 7.2, corner)
  const scale = lerp(1, 0.4, corner)
  return (
    <>
      <T x={x} y={y} size={7} scale={scale}>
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
      {words.map(([wx, word, sym, at]) => (
        <T key={word} x={wx} y={48} size={2.6} color={MUTED} o={enter(t, at + 0.2) * (1 - corner)}>
          <span className="inline-flex items-baseline gap-[0.5em]">
            <span className="text-foreground">{sym}</span>
            {word}
          </span>
        </T>
      ))}
    </>
  )
}

/** 50 / 80 / 90%: 100 ms of work, the rest waiting. Then the slowest 1% at 80%, and the ends fly to the curve. */
function Bars({ t, b, still, toCurve }: Pick<StageProps, "t" | "b" | "still"> & { toCurve: number }) {
  const per = still ? (t >= b.p99 ? 0.026 : 0.06) : lerp(0.06, 0.026, easeInOut((t - (b.p99 - 0.4)) / 1.0))
  const tail = still ? enter(t, b.p99) : easeInOut((t - b.p99) / 1.3)
  const dimOthers = 1 - 0.6 * enter(t, b.avg - 0.2) * (1 - enter(t, b.axes - 0.4, 0.3))
  const ys = [16, 26, lerp(36, 46, enter(t, b.avg - 0.2, 0.6))]
  const P99_Y = 36
  const proc = enter(t, b.base - 0.1, 0.4)
  return (
    <>
      <T x={62} y={7.2} size={2.6} anchor="start" color={MUTED} o={enter(t, b.base) * (1 - enter(t, b.avg - 0.3, 0.3))}>
        处理 <M className="tabular">100 ms</M>，其余都在排队
      </T>
      <Svg>
        {ROWS.map(([rho, ms, ,], i) => {
          const at = [b.n50, b.n80, b.n90][i]
          const grow = still ? enter(t, at) : easeInOut((t - at) / 0.8)
          const y = ys[i]
          const w = ms * per * grow
          const pw = 100 * per
          const o = (i === 1 ? 1 : dimOthers) * (1 - toCurve)
          // the end of the bar is where the dot leaves from
          const endX = X0 + Math.max(w, pw * proc)
          const dot = { x: lerp(endX, px(rho), toCurve), y: lerp(y, py(1 / (1 - rho)), toCurve) }
          return (
            <g key={ms} stroke="none">
              <g opacity={o}>
                {proc > 0.01 && <rect x={X0} y={y - 2.2} width={pw * proc} height={4.4} rx={0.6} fill="var(--muted-foreground)" opacity={0.5} />}
                {w > pw && <rect x={X0 + pw} y={y - 2.2} width={w - pw} height={4.4} rx={0.6} fill={LAT} />}
              </g>
              {toCurve > 0.001 && <circle cx={dot.x} cy={dot.y} r={lerp(0.6, 1, toCurve)} fill={LAT} />}
            </g>
          )
        })}
        <g opacity={(1 - toCurve) * (tail > 0.001 ? 1 : 0)}>
          <rect x={X0} y={P99_Y - 2.2} width={P99 * per * tail} height={4.4} rx={0.6} fill={LAT} stroke="none" />
        </g>
      </Svg>
      {ROWS.map(([rho, ms, value], i) => {
        const at = [b.n50, b.n80, b.n90][i]
        const y = ys[i]
        const o = (i === 1 ? 1 : dimOthers) * (1 - toCurve)
        return (
          <React.Fragment key={rho}>
            <T x={X0 - 2} y={y} size={2.8} anchor="end" color={MUTED} o={enter(t, at - 0.2) * o} className="tabular">
              {i === 1 && t > b.avg - 0.2 ? "80% 平均" : `利用率 ${Math.round(rho * 100)}%`}
            </T>
            <T x={X0 + ms * per + 1.6} y={y} size={3} anchor="start" weight={600} color={LAT} o={enter(t, at + 0.6) * o} className="tabular">
              <M>{value}</M>
            </T>
          </React.Fragment>
        )
      })}
      <T x={X0 - 2} y={P99_Y} size={2.8} anchor="end" color={MUTED} o={enter(t, b.p99 - 0.2) * (1 - toCurve)}>
        最慢的 1%
      </T>
      <T x={X0 + P99 * per + 1.6} y={P99_Y} size={3} anchor="start" weight={600} color={LAT} o={enter(t, b.p99 + 1.1) * (1 - toCurve)} className="tabular">
        <M>2.3 s</M>
      </T>
      <T x={X0 + P99 * 0.026 - 4} y={P99_Y + 5.4} size={2.8} anchor="end" weight={600} color={LAT} o={enter(t, b.four) * (1 - toCurve)} className="tabular">
        <M>≈ 4.6 × 平均</M>
      </T>
    </>
  )
}

/** W / S against ρ, drawn through the three points the bars became; later it holds the operating point and the target. */
function Curve({ t, b, still, toCurve }: Pick<StageProps, "t" | "b" | "still"> & { toCurve: number }) {
  const axes = enter(t, b.axes, 0.6)
  const level = opLevel(t, b, still)
  const color = levelColor(t, b, level)
  const point = enter(t, b.seventy - 0.2)
  const goal = enter(t, b.goal, 0.6)
  const back = still ? enter(t, b.back) : easeInOut((t - b.back) / 0.8)
  const rhoMax = RHO_MAX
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
        <g opacity={enter(t, b.knee - 0.1) * (1 - enter(t, b.headroom - 0.2, 0.5))}>
          <path d={`M${px(0.8)} ${OY} V8`} stroke={FAINT} strokeWidth={0.25} strokeDasharray="0.8 0.8" />
        </g>
        <Draw d={curvePath(0, 0.8)} p={easeInOut((t - (b.flat - 0.9)) / 1.6)} stroke={LAT} strokeWidth={0.45} />
        <Draw d={curvePath(0.8, 0.95)} p={easeInOut((t - (b.up - 0.4)) / 0.9)} stroke={LAT} strokeWidth={0.45} />
        {/* the three points the bars flew to stay as dots */}
        {toCurve >= 0.999 && ROWS.map(([rho]) => <circle key={rho} cx={px(rho)} cy={py(1 / (1 - rho))} r={1} fill={LAT} stroke="none" opacity={1 - enter(t, b.headroom, 0.5)} />)}
        {/* the operating point: four servers at 70%, then three at 93% */}
        <g opacity={point}>
          <path d={`M${px(level)} ${OY} V${py(1 / (1 - level))}`} stroke={color} strokeWidth={0.25} strokeDasharray="0.7 0.6" />
          <circle cx={px(level)} cy={py(1 / (1 - level))} r={1.3} fill={color} stroke="var(--background)" strokeWidth={0.3} />
        </g>
        {/* the target, read down to the most it may run */}
        <g opacity={goal}>
          <path d={`M${OX} ${py(3)} H${lerp(OX, px(rhoMax), goal)}`} stroke={GOOD} strokeWidth={0.3} strokeDasharray="1 0.7" />
          {back > 0.01 && <path d={`M${px(rhoMax)} ${py(3)} V${lerp(py(3), OY, back)}`} stroke={GOOD} strokeWidth={0.3} strokeDasharray="1 0.7" />}
          <circle cx={px(rhoMax)} cy={py(3)} r={1} fill={GOOD} stroke="none" />
        </g>
      </Svg>
      <T x={OX + XS + 3} y={OY} size={2.4} anchor="start" color={MUTED} o={enter(t, b.axes + 0.4)}>
        利用率
      </T>
      <T x={OX - 1} y={4.4} size={2.4} anchor="start" color={MUTED} o={enter(t, b.axes + 0.4)}>
        响应时间是处理时间的几倍
      </T>
      {(
        [
          [0.5, "50%"],
          [0.8, "80%"],
          [1, "100%"],
        ] as const
      ).map(([r, s]) => (
        <T
          key={s}
          x={px(r)}
          y={OY + 2.8}
          size={2.3}
          color={r === 0.8 && t < b.headroom ? "var(--foreground)" : MUTED}
          weight={r === 0.8 && t < b.headroom ? 600 : undefined}
          o={enter(t, r === 0.8 ? b.knee : b.axes + 0.5) * (r === 0.5 || r === 0.8 ? 1 - enter(t, b.goal - 0.4, 0.3) : 1)}
          className="tabular"
        >
          {s}
        </T>
      ))}
      {[5, 10, 20].map((m) => (
        <T key={m} x={OX - 1.6} y={py(m)} size={2.3} anchor="end" color={MUTED} o={enter(t, b.axes + 0.5)} className="tabular">
          {m}×
        </T>
      ))}
      <T x={px(0.4)} y={py(1.67) - 3.5} size={2.6} color={MUTED} o={enter(t, b.flat) * (1 - enter(t, b.headroom - 0.2, 0.4))}>
        很平
      </T>
      <T x={px(0.95) - 2} y={py(20) + 1} size={2.8} anchor="end" weight={600} color={LAT} o={enter(t, b.up + 0.3) * (1 - enter(t, b.headroom - 0.2, 0.4))}>
        往上翻
      </T>
      {/* operating point labels */}
      <T x={px(level) - 2} y={py(1 / (1 - level))} size={3.2} anchor="end" weight={600} color={color} o={point * (1 - enter(t, b.goal - 0.3, 0.3))} className="tabular">
        <M>{1 / (1 - level) >= 9.95 ? Math.round(1 / (1 - level)) : (1 / (1 - level)).toFixed(1)}×</M>
      </T>
      <T x={px(14 / 15) - 2} y={py(15) - 5} size={3.2} anchor="end" weight={600} color={ERR} o={enter(t, b.slower) * (1 - enter(t, b.goal - 0.3, 0.3))} className="tabular">
        慢了 <M>4.5</M> 倍
      </T>
      <T x={px(level)} y={OY + 2.8} size={2.6} weight={600} color={color} o={enter(t, b.goal) * (t < b.after + 0.3 ? 1 : 0)} className="tabular">
        <M>{Math.round(level * 100)}%</M>
      </T>
      {/* the target */}
      <T x={OX + 1} y={py(3) - 3} size={3.6} anchor="start" weight={600} color={GOOD} o={goal}>
        延迟目标 <M className="tabular">3×</M>
      </T>
      <T x={px(rhoMax)} y={OY + 2.8} size={2.6} weight={600} color={GOOD} o={enter(t, b.back + 0.6)} className="tabular">
        <M>67%</M>
      </T>
    </>
  )
}

/** Four servers beside the curve, at the same level as its operating point. Left half. */
function Servers({ t, b, still }: Pick<StageProps, "t" | "b" | "still">) {
  const BASE = 44
  const H = 24
  const xs = [9, 18, 27, 36]
  const dead = isDead(t, b)
  const fall = dead ? enter(t, t >= b.after + 0.3 ? b.after + 0.3 : b.dies, 0.4) : 0
  const level = opLevel(t, b, still)
  const color = levelColor(t, b, level)
  const plan = enter(t, b.goal - 0.2, 0.4)
  return (
    <>
      <T x={22.5} y={8.5} size={3.2} weight={600} o={enter(t, b.full)}>
        机器不能用满
      </T>
      <Svg>
        {xs.map((x, i) => {
          const isD = i === 3
          // D comes back for the plan, growing from nothing rather than reappearing at the old level
          const back = isD && t >= b.goal - 0.2 && t < b.after + 0.3 ? enter(t, b.goal - 0.2, 0.9) : 1
          const u = isD && dead ? (t >= b.after + 0.3 ? 0.5 : 0.7) * (1 - fall) : level * back
          return (
            <g key={x} stroke="none">
              <rect x={x - 3.2} y={BASE - H} width={6.4} height={H} rx={0.8} fill="var(--muted)" opacity={(isD && dead ? 0.5 : 1) * enter(t, b.fourBox - 0.2 + i * 0.1)} />
              <rect x={x - 3.2} y={BASE - H * u} width={6.4} height={H * u} rx={0.8} fill={color} opacity={enter(t, b.fourBox + i * 0.1)} />
              {isD && dead && <path d={`M${x - 4} ${BASE - H - 1}L${x + 4} ${BASE + 1}M${x + 4} ${BASE - H - 1}L${x - 4} ${BASE + 1}`} stroke={ERR} strokeWidth={0.45} opacity={fall} />}
            </g>
          )
        })}
      </Svg>
      {xs.map((x, i) => (
        <T key={x} x={x} y={BASE + 3} size={2.4} color={MUTED} o={enter(t, b.fourBox + i * 0.1)}>
          {i === 3 && dead ? "挂了" : String.fromCharCode(65 + i)}
        </T>
      ))}
      {xs.map((x, i) => (
        <T key={x} x={x} y={BASE - H * level - 2.4} size={2.4} weight={600} color={color} o={enter(t, b.seventy + i * 0.08) * (i === 3 && dead ? 0 : 1)} className="tabular">
          {Math.round(level * 100)}%
        </T>
      ))}
      <T x={22.5} y={51.5} size={2.6} color={MUTED} o={enter(t, b.spare) * (1 - enter(t, b.dies - 0.2, 0.3))}>
        看着还有余量
      </T>
      <T x={22.5} y={51.5} size={2.6} weight={600} color={CAP} o={plan * (1 - enter(t, b.after + 0.2, 0.3))}>
        平时只跑到 <M className="tabular">50%</M>
      </T>
      <T x={22.5} y={51.5} size={2.6} weight={600} color={GOOD} o={enter(t, b.after + 1.2)}>
        坏一台，正好 <M className="tabular">67%</M>
      </T>
    </>
  )
}

export const film: FilmDef = {
  title: "利用率与等待",
  audio,
  timing,
  poster: 12.2,
  Stage,
}

export default function UtilizationFilm() {
  return <FilmPlayer film={film} />
}
