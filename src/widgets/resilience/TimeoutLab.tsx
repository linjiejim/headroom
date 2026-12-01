import * as React from "react"
import { Lab, LabControls, LabNote, LabReadouts, LabStage, Plot, Readout, SliderField, VsReadout, formatDuration, formatSI, logspace, percent, sig, trace } from "@/lab"
import { POOL, RATE, simulateTimeout, timeoutTheory } from "./timeout"

/*
 * How long to wait for a dependency. The plot: threads the caller has tied up against the timeout, theory dashed
 * (Little's law, λ·E[min(X, τ)]) and the simulated caller as a dot, with the pool's size as a line. A timeout far
 * into the tail lets the stuck calls hold threads for ages; past the pool, everything queues. Too short, and healthy
 * calls get cut off. Model: ./timeout.ts.
 */

const INITIAL = { tau: 30, stuck: 0.01 }
const ms = (s: number) => (s >= 1 ? formatDuration(s) : formatSI(s, "s"))
const pct = (v: number) => (v < 0.0001 ? "约 0" : v < 0.01 ? percent(v, 2) : percent(v, 1))

/** The theory curve, once per stuck share (each point integrates the tail numerically). */
const curves = new Map<number, [number, number][]>()
function curve(stuck: number) {
  const key = Math.round(stuck * 1e4)
  if (!curves.has(key)) curves.set(key, logspace(0.01, 60, 70).map((x) => [x, timeoutTheory(x, stuck, 600).held] as [number, number]))
  return curves.get(key)!
}

export function TimeoutLab() {
  const [tau, setTau] = React.useState(INITIAL.tau)
  const [stuck, setStuck] = React.useState(INITIAL.stuck)
  const sim = React.useMemo(() => simulateTimeout(tau, stuck), [tau, stuck])
  const th = timeoutTheory(tau, stuck)
  const full = th.load >= 1
  const tone = full ? "bad" : th.killed > 0.01 ? "warn" : th.load > 0.7 ? "warn" : "good"
  const note = full
    ? `超时 ${ms(tau)}：卡死的调用每个都占一个线程 ${ms(tau)}，按利特尔定律要 ${Math.round(th.held)} 个线程，可池子只有 ${POOL} 个。线程用光，新请求只能排队，调用方自己的 p99 变成 ${ms(sim.p99)}：一个下游卡住，把上游也拖死了。`
    : th.killed > 0.01
      ? `超时 ${ms(tau)}：比正常调用的尾巴还短，${pct(th.killed)} 本来会成功的调用被砍掉了。它们大多会被重试，反而给下游多加了负载。`
      : `超时 ${ms(tau)}：正常调用几乎都赶得上（只砍掉 ${pct(th.killed)}），卡死的调用最多占一个线程 ${ms(tau)}，平均用 ${sig(th.held, 2)} 个线程，池子还有余量。`
  return (
    <Lab title="等下游多久" hint="拖超时，看调用方占住的线程和被砍掉的正常调用。再调卡死的调用有多少。" onReset={() => (setTau(INITIAL.tau), setStuck(INITIAL.stuck))}>
      <LabStage>
        <Plot
          height={230}
          x={{ min: 0.01, max: 60, log: true, label: "超时 (s)", ticks: [0.01, 0.1, 1, 10, 60], format: (v) => (v >= 1 ? `${v}` : `${v}`) }}
          y={{ min: 0, max: 80, label: "占住的线程 (个)" }}
          series={[{ points: curve(stuck), label: "理论 λ·E[min(X, τ)]，圆点是仿真", color: trace.capacity, dashed: true }]}
          lines={[{ y: POOL, label: `线程池 ${POOL}` }, { x: 0.04, label: "正常 40 ms" }]}
          // no label on the dot: with the pool full it sits right on the pool's line; the readouts give the number
          markers={[{ x: tau, y: Math.min(80, sim.held), color: trace.capacity }]}
        />
      </LabStage>
      <LabControls>
        <SliderField label="超时 τ" value={tau} onChange={setTau} min={0.01} max={60} log format={ms} color={trace.latency} />
        <SliderField label="卡死不回的调用" value={stuck} onChange={setStuck} min={0} max={0.03} step={0.001} format={(v) => percent(v, 1)} color={trace.error} />
      </LabControls>
      <LabReadouts>
        <VsReadout label="占住的线程（平均）" sim={sig(sim.held, 3)} theory={th.load >= 1 ? `${sig(th.held, 3)}，超过 ${POOL}` : sig(th.held, 3)} color={trace.capacity} note={`每秒 ${RATE} 次调用`} />
        <VsReadout label="被超时砍掉的正常调用" sim={pct(sim.killed)} theory={pct(th.killed)} color={trace.error} note="本来会成功的" />
        <Readout label="调用方自己的 p99" value={ms(sim.p99)} sub={sim.waited > 0.01 ? `${percent(sim.waited, 0)} 的请求要等线程` : "不用等线程"} />
      </LabReadouts>
      <LabNote tone={tone}>{note}</LabNote>
    </Lab>
  )
}
