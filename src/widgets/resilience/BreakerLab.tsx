import * as React from "react"
import { Lab, LabControls, LabNote, LabReadouts, LabStage, Plot, Readout, SliderField, SwitchField, Timing, VsReadout, formatDuration, percent, sig, trace, type Level } from "@/lab"
import { HORIZON, OUTAGE_FROM, OUTAGE_TO, RATE, breakerMeans, breakerTheory, simulateBreaker, stateAt, type BreakerSetup } from "./breaker"

/*
 * A dependency down from 15 s to 35 s, slow to fail (a 1 s timeout), behind a circuit breaker. Top: the breaker's
 * state over time (a timing diagram: high = open, dashed = half-open) under the dependency's health. Bottom: calls
 * reaching the dependency, errors users see and fallback answers, per second. The readouts average 12 runs (the
 * recovery landing at different points of the breaker's cycle) against the theory. Model: ./breaker.ts.
 */

const INITIAL: BreakerSetup = { enabled: true, threshold: 0.5, cooldown: 5, noise: 0.02 }
const SLOT = 2

export function BreakerLab() {
  const [s, setS] = React.useState<BreakerSetup>(INITIAL)
  const set = (p: Partial<BreakerSetup>) => setS((o) => ({ ...o, ...p }))
  const run = React.useMemo(() => simulateBreaker(s), [s])
  const means = React.useMemo(() => breakerMeans(s), [s])
  const th = breakerTheory(s)

  const bins = Math.round(HORIZON)
  const per = (pick: (a: (typeof run.answers)[number]) => number | null): [number, number][] => {
    const c = new Float64Array(bins)
    for (const a of run.answers) {
      const t = pick(a)
      if (t != null && t < HORIZON) c[Math.floor(t)] += 1
    }
    return Array.from(c, (v, i) => [i + 0.5, v] as [number, number])
  }
  const reached = per((a) => (a.reached ? a.t : null))
  const errors = per((a) => (a.kind === "error" ? a.at : null))
  const fallback = per((a) => (a.kind === "fallback" ? a.at : null))

  const slots = HORIZON / SLOT
  const health: Level[] = Array.from({ length: slots }, (_, i) => ((i + 0.5) * SLOT >= OUTAGE_FROM && (i + 0.5) * SLOT < OUTAGE_TO ? 1 : 0))
  const breaker: Level[] = Array.from({ length: slots }, (_, i) => {
    if (!s.enabled) return 0
    const st = stateAt(run, (i + 0.5) * SLOT)
    return st === "open" ? 1 : st === "half" ? "z" : 0
  })

  const healthyErrors = s.noise > 0 && means.falseTrips >= 1
  const note = !s.enabled
    ? `没有熔断器：下游挂了 20 秒，调用照样每秒 ${RATE} 个打过去，每个都要等满 1 秒超时才失败。下游被压着恢复不了，调用方的线程也全耗在等待上，用户看到的是又慢又错。`
    : healthyErrors
      ? `阈值 ${percent(s.threshold, 0)} 对平时 ${percent(s.noise, 0)} 的错误率太敏感：下游好好的，熔断器也一次次打开（平均 ${sig(means.falseTrips, 2)} 次），把正常的请求挡成了降级。这是熔断的误伤。`
      : `熔断器在故障开始后约 ${sig(1 + (s.threshold * 50) / RATE, 2)} 秒打开，之后只有每 ${formatDuration(s.cooldown)} 一次的探测打到下游，用户立刻拿到降级的回答，不用等超时。下游恢复后，要等下一次探测才会关上：平均又挡了 ${formatDuration(means.lag)}。`

  return (
    <Lab title="下游挂了 20 秒" hint="打开、关上熔断器，拖错误率阈值、打开后冷却多久，以及下游平时的错误率。上图是熔断器的状态，下图是每秒的请求。" onReset={() => setS(INITIAL)}>
      <LabStage>
        <div className="flex flex-col gap-3">
          <Timing
            signals={[
              { label: "下游坏", values: health, color: trace.error },
              { label: "熔断开", values: breaker, color: trace.fourth },
            ]}
            spans={[{ from: OUTAGE_FROM / SLOT, to: OUTAGE_TO / SLOT, label: "下游挂了", highlight: true }]}
            minSlot={6}
            ariaLabel="熔断器的状态随时间变化"
          />
          <Plot
            height={200}
            x={{ min: 0, max: HORIZON, label: "时间 (s)", ticks: [0, 15, 35, 60] }}
            y={{ min: 0, max: 130, label: "每秒个数" }}
            series={[
              { points: reached, step: true, label: "打到下游", color: trace.request },
              { points: errors, step: true, label: "用户看到报错", color: trace.error },
              { points: fallback, step: true, label: "降级回答", color: trace.fourth },
            ]}
          />
        </div>
      </LabStage>
      <LabControls>
        <SwitchField label="熔断器" hint="失败多了就先不调下游，直接给降级回答" checked={s.enabled} onChange={(v) => set({ enabled: v })} />
        <SliderField label="打开的阈值（最近 50 次里失败的比例）" value={s.threshold} onChange={(v) => set({ threshold: v })} min={0.1} max={0.9} step={0.05} format={(v) => percent(v, 0)} color={trace.fourth} />
        <SliderField label="打开后冷却多久再探测" value={s.cooldown} onChange={(v) => set({ cooldown: v })} min={1} max={30} log format={(v) => formatDuration(v)} color={trace.latency} />
        <SliderField label="下游平时的错误率" value={s.noise} onChange={(v) => set({ noise: v })} min={0} max={0.2} step={0.01} format={(v) => percent(v, 0)} color={trace.error} />
      </LabControls>
      <LabReadouts>
        <VsReadout label="故障 20 秒里打到下游的调用" sim={`${Math.round(means.reached)} 个`} theory={`${Math.round(th.reached)} 个`} color={trace.request} note={s.enabled ? "超时内发出的 + 凑够阈值的 + 探测" : `每秒 ${RATE} 个 × 20 秒`} />
        <VsReadout label="下游好了以后还被挡着" sim={formatDuration(means.lag)} theory={formatDuration(th.lag)} color={trace.fourth} note="等下一次探测，约冷却时间的一半" />
        <Readout label="下游正常时误开" value={`${sig(means.falseTrips, 2)} 次`} sub={`每个满窗口误判的概率 ${th.falseTrip < 1e-4 ? "约 0" : percent(th.falseTrip, 1)}`} />
      </LabReadouts>
      <LabNote tone={!s.enabled ? "bad" : healthyErrors ? "warn" : "good"}>{note}</LabNote>
    </Lab>
  )
}
