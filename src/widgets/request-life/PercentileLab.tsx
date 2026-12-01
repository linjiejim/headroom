import * as React from "react"
import { ControlField, Lab, LabControls, LabNote, LabReadouts, LabStage, Plot, Readout, Segmented, SliderField, VsReadout, dist, formatSI, normal, percent, quantileSorted, rng, sig, trace } from "@/lab"

/*
 * Latency as two populations at once: most requests are lognormal around a mean of 40 ms; a small share
 * hit a slow path (a GC pause, a cold cache, a retry) and take `factor` times as long, with the same spread.
 * 40 000 seeded requests are drawn, sorted, and their mean and percentiles put beside the mixture's own
 * (dist.mixture(...).quantile). Each request keeps its own two random numbers across settings (which
 * population it falls in, where inside it), so dragging a slider moves the same requests instead of
 * drawing new ones.
 */

export const N = 40_000
export const MEAN = 0.04
export const SEED = 11
/** Histogram range and bins, log-spaced. */
const XMIN = 0.002
const XMAX = 10
const BINS = 60
const LN_MIN = Math.log(XMIN)
const STEP = (Math.log(XMAX) - LN_MIN) / BINS
const EDGES = Array.from({ length: BINS + 1 }, (_, j) => Math.exp(LN_MIN + j * STEP))

export const INITIAL = { share: 0.02, factor: 20, cv: 0.5 }

export const ms = (s: number) => (s >= 1 ? `${sig(s, 3)} s` : `${sig(s * 1000, s < 0.1 ? 2 : 3)} ms`)

export function mixtureOf(share: number, factor: number, cv: number) {
  return dist.mixture([
    { weight: 1 - share, dist: dist.lognormal(MEAN, cv) },
    { weight: share, dist: dist.lognormal(MEAN * factor, cv) },
  ])
}

/** Each request's two random numbers, drawn once: which population it falls in (slow if u < share) and where inside it (z). */
export function drawRequests(n = N, seed = SEED) {
  const r = rng(seed)
  const u = new Float64Array(n)
  const z = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    u[i] = r()
    z[i] = normal(r)
  }
  return { u, z }
}

/** The two populations' lognormal parameters: the fast and slow log-means, and the log-sd they share. */
export function populations(factor: number, cv: number) {
  const s2 = Math.log(1 + cv * cv)
  const s = Math.sqrt(s2)
  const muFast = Math.log(MEAN) - s2 / 2
  return { s, muFast, muSlow: muFast + Math.log(factor) }
}

export function PercentileLab() {
  const [share, setShare] = React.useState(INITIAL.share)
  const [factor, setFactor] = React.useState(INITIAL.factor)
  const [cv, setCv] = React.useState(INITIAL.cv)
  const [scale, setScale] = React.useState<"linear" | "log">("linear")
  const reset = () => {
    setShare(INITIAL.share)
    setFactor(INITIAL.factor)
    setCv(INITIAL.cv)
    setScale("linear")
  }

  const draws = React.useMemo(() => drawRequests(), [])

  const sim = React.useMemo(() => {
    const { s, muFast, muSlow } = populations(factor, cv)
    const xs = new Float64Array(N)
    const counts = new Array<number>(BINS).fill(0)
    let sum = 0
    for (let i = 0; i < N; i++) {
      const lx = (draws.u[i] < share ? muSlow : muFast) + s * draws.z[i]
      const x = Math.exp(lx)
      xs[i] = x
      sum += x
      const k = Math.floor((lx - LN_MIN) / STEP)
      if (k >= 0 && k < BINS) counts[k]++
    }
    xs.sort()
    return {
      mean: sum / N,
      p50: quantileSorted(xs, 0.5),
      p99: quantileSorted(xs, 0.99),
      p999: quantileSorted(xs, 0.999),
      counts,
    }
  }, [draws, share, factor, cv])

  const theory = React.useMemo(() => {
    const d = mixtureOf(share, factor, cv)
    const base = dist.lognormal(MEAN, cv)
    const bins = EDGES.slice(0, -1).map((e, j) => d.cdf(EDGES[j + 1]) - d.cdf(e))
    return {
      mean: d.mean,
      p50: d.quantile(0.5),
      p99: d.quantile(0.99),
      p999: d.quantile(0.999),
      bins,
      base: { p50: base.quantile(0.5), p99: base.quantile(0.99) },
    }
  }, [share, factor, cv])

  const log = scale === "log"
  const floor = 0.002
  // shares in percent, as a staircase over the bin edges (the last edge repeats the last bin)
  const stairs = (vals: number[]) => {
    const pts: [number, number][] = vals.map((v, j) => [EDGES[j], v])
    pts.push([EDGES[BINS], vals[BINS - 1]])
    return pts
  }
  const simPts = stairs(sim.counts.map((c) => (c / N) * 100))
  const theoryPts = stairs(theory.bins.map((b) => b * 100))

  const rise = theory.base.p99 > 0 ? theory.p99 / theory.base.p99 : 1
  const tone = share === 0 ? "neutral" : rise >= 3 ? "bad" : rise >= 1.5 ? "warn" : "neutral"
  const note =
    share === 0
      ? `没有慢请求：p99 是 p50 的 ${sig(theory.p99 / theory.p50, 2)} 倍，只是正常的波动。往右拖「慢请求占比」看看。`
      : share < 0.01
        ? share < 0.002
          ? `慢请求只占 ${percent(share, 1)}：p99（${ms(theory.p99)}）还落在正常请求里，p99.9（${ms(theory.p999)}）也才刚碰到慢请求。`
          : `慢请求占 ${percent(share, 1)}，不到 1%：p99 还落在正常请求里（${ms(theory.p99)}），可 p99.9 已经是慢请求了（${ms(theory.p999)}）。`
        : `慢请求占 ${percent(share, 1)}、慢 ${factor} 倍：平均从 ${ms(MEAN)} 涨到 ${ms(theory.mean)}，p50 几乎不动（${ms(theory.p50)}），p99 却从 ${ms(theory.base.p99)} 涨到 ${ms(theory.p99)}，是原来的 ${sig(rise, 2)} 倍。（这里是理论值；仿真的尾巴只有几百个样本，会差几个百分点。）`

  return (
    <Lab
      title="四万个请求的延迟分布"
      hint="拖动慢请求的占比和倍数。横轴是对数轴；纵轴换成对数，才看得见尾巴里那一小群慢请求。竖线是仿真算出的平均和各个百分位。"
      onReset={reset}
    >
      <LabStage>
        <Plot
          height={240}
          x={{ min: XMIN, max: XMAX, log: true, label: "延迟（对数轴）", ticks: [0.01, 0.1, 1, 10], format: (v) => formatSI(v, "s") }}
          y={
            log
              ? { min: floor, max: 30, log: true, label: "占全部请求 (%)", ticks: [0.01, 0.1, 1, 10], format: (v) => `${sig(v, 2)}%` }
              : { min: 0, max: 20, label: "占全部请求 (%)", format: (v) => `${sig(v, 2)}%` }
          }
          series={[
            { points: simPts, step: true, area: true, label: "仿真", color: trace.latency },
            { points: theoryPts.map(([x, y]) => [x, log ? Math.max(y, floor / 2) : y] as [number, number]), step: true, dashed: true, label: "理论", color: trace.theory },
          ]}
          // the trailing spaces widen the boxes Plot reserves for the labels, so neighbours keep a gap.
          // Plot places labels in this order, each right of its line unless that spot is taken: the
          // right-hand line of each close pair goes first, so on a phone the left one's label moves to
          // the left of its own line instead of sitting across its neighbour's.
          lines={[
            { x: sim.mean, label: "平均", color: trace.second },
            { x: sim.p50, label: "p50 ", color: trace.good },
            { x: sim.p999, label: "p99.9", color: trace.error },
            { x: sim.p99, label: "p99  ", color: trace.latency },
          ]}
        />
      </LabStage>
      <LabControls columns={2}>
        <SliderField label="慢请求占比" value={share} onChange={setShare} min={0} max={0.05} step={0.001} format={(v) => percent(v, 1)} color={trace.latency} />
        <SliderField label="慢请求慢多少倍" value={factor} onChange={setFactor} min={5} max={50} step={1} format={(v) => `${v}×`} color={trace.latency} />
        <SliderField label="每群请求自己的波动（变异系数）" value={cv} onChange={setCv} min={0.3} max={1} step={0.05} format={(v) => v.toFixed(2)} />
        <ControlField label="纵轴">
          <Segmented
            value={scale}
            onValueChange={setScale}
            aria-label="纵轴刻度"
            options={[
              { value: "linear", label: "线性" },
              { value: "log", label: "对数" },
            ]}
          />
        </ControlField>
      </LabControls>
      <LabReadouts>
        <VsReadout label="平均" sim={ms(sim.mean)} theory={ms(theory.mean)} color={trace.second} />
        <VsReadout label="p50（中位数）" sim={ms(sim.p50)} theory={ms(theory.p50)} color={trace.good} />
        <VsReadout label="p99" sim={ms(sim.p99)} theory={ms(theory.p99)} color={trace.latency} />
        <VsReadout label="p99.9" sim={ms(sim.p999)} theory={ms(theory.p999)} color={trace.error} />
        <Readout label="没有慢请求时的 p99" value={ms(theory.base.p99)} sub={`p50 ${ms(theory.base.p50)}`} />
      </LabReadouts>
      <LabNote tone={tone}>{note}</LabNote>
    </Lab>
  )
}
