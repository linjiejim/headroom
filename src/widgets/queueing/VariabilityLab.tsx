import * as React from "react"
import { FlowMap, Lab, LabControls, LabNote, LabReadouts, LabStage, Label, Plot, Readout, SliderField, Tex, VsReadout, dist, formatSI, mg1, percent, rng, simulateQueue, trace } from "@/lab"

/*
 * M/G/1 with the mean service time held at 100 ms and its spread set by the coefficient of variation C:
 * 0 is a fixed time, 1 exponential (the first lesson's model), above 1 lognormal with a long tail.
 * The plot is the mean wait in the queue against C at the current utilisation: Pollaczek–Khinchine
 * dashed, simulated runs as dots. Above C ≈ 2 the runs converge slowly and usually land low: the
 * mean is carried by a few very slow requests that a run of 100 000 may barely meet.
 */

export const S = 0.1
export const COUNT = 100_000
export const SEED = 7
const Y_MAX = 4000
/** Dots along the curve: shorter runs, cached per utilisation for the whole page. */
const DOT_C = [0, 1, 2, 3, 4]
const DOT_COUNT = 16_000
/** A typical seed for the dots, picked from several: on the line up to C = 1, then increasingly low, as most runs are. */
const DOT_SEED = 6
const dotCache = new Map<number, { x: number; y: number }[]>()
function dotsAt(rho: number) {
  const key = Math.round(rho * 100)
  let dots = dotCache.get(key)
  if (!dots) {
    dots = DOT_C.map((cv) => {
      const run = simulateQueue({ lambda: rho / S, service: dist.withCv(S, cv), count: DOT_COUNT, seed: DOT_SEED })
      return { x: cv, y: run.stats.meanWq * 1000 }
    })
    dotCache.set(key, dots)
  }
  return dots
}

const ms = (s: number) => formatSI(s, "s")

/** Forty service times drawn from the current distribution, as bars: what C looks like. */
function ServiceStrip({ cv }: { cv: number }) {
  const N = 40
  const CAP = 0.4
  const xs = React.useMemo(() => {
    const d = dist.withCv(S, cv)
    const r = rng(21)
    return Array.from({ length: N }, () => d.sample(r))
  }, [cv])
  const base = 64
  const top = 22
  const h = base - top
  const y = (v: number) => base - (Math.min(v, CAP) / CAP) * h
  const clipped = xs.filter((v) => v > CAP).length
  return (
    <FlowMap width={340} height={84} label="随机抽 40 个请求的处理时间">
      <Label x={10} y={14} anchor="start" size={12} muted>
        随机抽 40 个请求的处理时间
      </Label>
      {xs.map((v, i) => (
        <rect key={i} x={10 + i * 8} y={y(v)} width={6} height={Math.max(1, base - y(v))} rx={1} stroke="none" fill={v > CAP ? trace.latency : trace.second} />
      ))}
      <path d={`M8 ${y(S)}H332`} stroke="var(--muted-foreground)" strokeWidth={1} strokeDasharray="4 3" />
      <path d={`M8 ${base + 0.5}H332`} stroke="var(--border)" strokeWidth={1} />
      <Label x={10} y={80} anchor="start" size={12} muted>
        {clipped > 0 ? `虚线：平均 100 ms；橙色 ${clipped} 个超过 400 ms` : "虚线：平均 100 ms"}
      </Label>
    </FlowMap>
  )
}

export function VariabilityLab() {
  const [cv, setCv] = React.useState(1)
  const [rho, setRho] = React.useState(0.8)
  const reset = () => {
    setCv(1)
    setRho(0.8)
  }
  const lambda = rho / S
  const run = React.useMemo(() => simulateQueue({ lambda, service: dist.withCv(S, cv), count: COUNT, seed: SEED }), [lambda, cv])
  const theory = mg1(lambda, S, cv)
  // the dots follow the utilisation a beat behind, so dragging stays smooth
  const dotRho = React.useDeferredValue(rho)
  const dots = React.useMemo(() => dotsAt(dotRho), [dotRho])
  const service = dist.withCv(S, cv)
  const factor = (1 + cv * cv) / 2
  const ratio = run.stats.meanWq / theory.Wq

  const tone = cv >= 2.5 ? "warn" : "neutral"
  return (
    <Lab title="同样的平均处理时间，不同的波动" hint="拖动变异系数 C 和利用率，平均处理时间始终是 100 毫秒。虚线是公式；带数字的圆点是当前设置跑 10 万个请求的仿真，其他圆点各跑 1.6 万个。" onReset={reset}>
      <LabStage>
        <div className="grid items-center gap-x-6 gap-y-4 @xl:grid-cols-[auto_minmax(0,1fr)]">
          <ServiceStrip cv={cv} />
          <Plot
            height={210}
            x={{ min: 0, max: 4, label: "变异系数 C", ticks: [0, 1, 2, 3, 4], format: (v) => v.toFixed(1) }}
            y={{ min: 0, max: Y_MAX, label: "平均排队时间 (ms)" }}
            series={[{ fn: (c) => mg1(lambda, S, c).Wq * 1000, label: "理论 P-K 公式", color: trace.latency, dashed: true }]}
            markers={[
              ...dots.filter((d) => Math.abs(d.x - cv) > 0.25 && d.y <= Y_MAX).map((d) => ({ x: d.x, y: d.y, color: trace.latency })),
              { x: cv, y: Math.min(Y_MAX, run.stats.meanWq * 1000), label: ms(run.stats.meanWq), color: trace.latency },
            ]}
            lines={[{ x: 1, label: "指数分布" }]}
          />
        </div>
      </LabStage>
      <LabControls>
        <SliderField label="变异系数 C（忽快忽慢的程度）" value={cv} onChange={setCv} min={0} max={4} step={0.1} format={(v) => v.toFixed(1)} color={trace.second} />
        <SliderField label="利用率 ρ" value={rho} onChange={setRho} min={0.3} max={0.9} step={0.05} format={(v) => percent(v)} color={trace.request} />
      </LabControls>
      <LabReadouts>
        <VsReadout label="平均排队时间" sim={ms(run.stats.meanWq)} theory={ms(theory.Wq)} color={trace.latency} />
        <VsReadout label="平均响应时间" sim={ms(run.stats.meanW)} theory={ms(theory.W)} color={trace.latency} />
        <Readout label="p99 响应时间（仿真）" value={ms(run.stats.p99)} color={trace.latency} />
        <Readout label="处理时间：中位数 / p99" value={`${ms(service.quantile(0.5))} / ${ms(service.quantile(0.99))}`} color={trace.second} sub="平均都是 100 ms" />
      </LabReadouts>
      <LabNote tone={tone}>
        <Tex>{`W_q = \\frac{\\rho S}{1-\\rho}\\cdot\\frac{1+C^2}{2} = ${Math.round(mg1(lambda, S, 1).Wq * 1000)}\\,\\mathrm{ms} \\times ${factor.toFixed(2)} = ${Math.round(theory.Wq * 1000)}\\,\\mathrm{ms}`}</Tex>
        {cv < 0.05
          ? "。每个请求都一样长，排队时间只有指数分布时的一半。"
          : cv < 1.05
            ? cv > 0.95
              ? "。这就是第一课的 M/M/1：处理时间是指数分布。"
              : "。"
            : cv < 2.5
              ? `。平均处理时间没变，排队时间是指数分布时的 ${factor.toFixed(1)} 倍。`
              : `。${ratio < 0.9 ? `这次仿真只有理论的 ${percent(ratio)}` : ratio > 1.1 ? `这次仿真比理论高 ${percent(ratio - 1)}` : "这次仿真碰巧和理论差不多"}。决定平均值的是极少数特别慢的请求，跑 10 万个也碰不到几个，所以长尾分布的仿真收敛很慢：通常偏低，偶尔碰上一个特别慢的又会偏高。`}
      </LabNote>
    </Lab>
  )
}
