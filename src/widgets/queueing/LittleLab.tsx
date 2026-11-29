import * as React from "react"
import { Lab, LabControls, LabNote, LabReadouts, LabStage, PlayButton, Plot, Readout, SliderField, Tex, VsReadout, dist, formatSI, meanInSystem, mmc, percent, sig, simulateQueue, trace, usePlayback, useTime } from "@/lab"
import { PoolScene } from "./PoolScene"

/*
 * Little's law on a connection pool. Queries arrive at λ per second and each holds a connection for S on
 * average (exponential); the pool has c connections sharing one queue, so this is M/M/c. The readouts
 * count the requests in flight directly (meanInSystem samples the run at evenly spaced instants) and put
 * that beside throughput × measured time in the system, which is Little's law; the wait for a connection
 * sits beside Erlang C. A pool smaller than λS is unstable: the queue grows for as long as it runs.
 */

const COUNT = 50_000
const SEED = 11
/** The pool animation runs 50 times slower than real time, so a 15 ms query is visible. */
const SLOW = 0.02
const C_MAX = 80
const L_MAX = 120

const ms = (s: number) => formatSI(s, "s")
/** Waits so short they round to nothing read as such, not as picoseconds. */
const wait = (s: number) => (!Number.isFinite(s) ? "无穷大" : s < 1e-6 ? "≈ 0" : ms(s))
const count = (x: number) => (x >= 100 ? x.toFixed(0) : sig(x, 3))

export function LittleLab() {
  const [lambda, setLambda] = React.useState(2000)
  const [S, setS] = React.useState(0.015)
  const [c, setC] = React.useState(40)
  const reset = () => {
    setLambda(2000)
    setS(0.015)
    setC(40)
  }
  const playback = usePlayback()
  const t = useTime(playback.playing, SLOW)

  const run = React.useMemo(() => simulateQueue({ lambda, service: dist.exponential(S), servers: c, routing: "shared", count: COUNT, seed: SEED }), [lambda, S, c])
  const theory = mmc(lambda, S, c)
  const stable = theory.stable
  const offered = lambda * S
  const from = run.arrive[Math.floor(run.n * 0.1)]

  // L counted on its own: how many requests are in the system at 400 evenly spaced instants
  const counted = React.useMemo(() => (stable ? meanInSystem(run, from, run.horizon) : Number.NaN), [run, from, stable])
  const product = run.stats.throughput * run.stats.meanW
  // an unstable pool: how many are still in flight when the run stops
  const leftOver = React.useMemo(() => {
    let n = 0
    for (let i = 0; i < run.n; i++) if (run.end[i] > run.horizon) n++
    return n
  }, [run])

  const T0 = from
  const LOOP = Math.max(0.5, Math.min(4, (run.horizon - T0) * 0.9))
  const now = T0 + (t % LOOP)

  const curve = React.useMemo(
    () =>
      Array.from({ length: C_MAX }, (_, k) => {
        const q = mmc(lambda, S, k + 1)
        return [k + 1, q.stable ? q.L : Number.NaN] as [number, number]
      }),
    [lambda, S],
  )

  const rho = theory.rho
  const tone = !stable ? "bad" : rho >= 0.9 ? "warn" : "neutral"
  const growth = lambda - c / S
  return (
    <Lab
      title="连接池里的在途请求"
      hint="拖动三个滑块。动画放慢了 50 倍：每个格子是一个连接，蓝色表示有查询正占着它。图里是平均在途请求数随池子大小的变化。"
      actions={<PlayButton playback={playback} />}
      onReset={reset}
    >
      <LabStage>
        <div className="grid items-center gap-x-6 gap-y-4 @xl:grid-cols-[auto_minmax(0,1fr)]">
          <PoolScene run={run} t={now} inRate={lambda} outRate={Math.min(lambda, c / S)} scale={3000} />
          <Plot
            height={210}
            x={{ min: 1, max: C_MAX, label: "连接池大小 c (个)", ticks: [1, 20, 40, 60, 80], format: (v) => `${Math.round(v)}` }}
            y={{ min: 0, max: L_MAX, label: "平均在途请求 (个)", format: (v) => (Number.isFinite(v) ? count(v) : "无穷大") }}
            series={[{ points: curve, label: "理论 L = λW", color: trace.request, dashed: true }]}
            markers={stable ? [{ x: c, y: Math.min(L_MAX, counted), label: `数出来 ${count(counted)}`, color: trace.request }] : []}
            lines={[
              ...(offered >= 1 && offered <= C_MAX ? [{ x: offered, label: `λS = ${count(offered)}`, color: trace.capacity }] : []),
              // a pool smaller than λS has no average to plot: mark where it is instead
              ...(stable ? [] : [{ x: c, label: "无穷大", color: trace.error }]),
            ]}
          />
        </div>
      </LabStage>
      <LabControls columns={3}>
        <SliderField label="到达速率 λ" value={lambda} onChange={setLambda} min={100} max={3000} log format={(v) => `${Math.round(v)} 个/秒`} color={trace.request} />
        <SliderField label="每个查询占用连接 S" value={S} onChange={setS} min={0.001} max={0.05} log unit="s" color={trace.latency} />
        <SliderField label="连接池大小 c" value={c} onChange={setC} min={1} max={C_MAX} step={1} format={(v) => `${v} 个`} color={trace.capacity} />
      </LabControls>
      <LabReadouts>
        <Readout label="数出来的在途请求" value={stable ? count(counted) : "一直在涨"} color={trace.request} sub={stable ? "均匀取 400 个时刻数一数，取平均" : `仿真停下时还有 ${leftOver} 个`} />
        <Readout
          label="吞吐 × 平均停留时间"
          value={stable ? count(product) : "一直在涨"}
          sub={stable ? `${Math.round(run.stats.throughput)}/秒 × ${ms(run.stats.meanW)}` : "停留时间越排越长"}
        />
        <VsReadout label="平均等连接时间" sim={stable ? wait(run.stats.meanWq) : "一直在涨"} theory={wait(theory.Wq)} color={trace.latency} />
        <Readout label="池子利用率 λS/c" value={stable ? percent(rho) : "100%"} color={trace.capacity} sub={`至少要 λS = ${count(offered)} 个连接`} />
      </LabReadouts>
      <LabNote tone={tone}>
        {!stable ? (
          <>
            需要 λS = {count(offered)} 个连接同时在用，池子只有 {c} 个：每秒最多处理 {Math.round(c / S)} 个，多出来的 {Math.round(growth)} 个每秒都在排队，队伍不会停下来。理论值是无穷大。
          </>
        ) : (
          <>
            <Tex>{`L = \\lambda W = ${Math.round(run.stats.throughput)} \\times ${(run.stats.meanW * 1000).toFixed(2)}\\,\\mathrm{ms} = ${count(product)}`}</Tex>
            ，和直接数出来的 {count(counted)} 对得上。
            {rho >= 0.9
              ? `池子用到 ${percent(rho)}：在途比 λS 多出 ${count(Math.max(0, counted - offered))} 个，都在排队等连接。这么满的时候仿真读数会晃。`
              : rho >= 0.6
                ? `其中平均 ${count(offered)} 个正占着连接，排队的很少。`
                : `池子用了 ${percent(rho)}，大部分连接闲着：再加连接也不会让在途更少，它的下限就是 λS。`}
          </>
        )}
      </LabNote>
    </Lab>
  )
}
