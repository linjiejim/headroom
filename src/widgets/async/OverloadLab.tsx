import * as React from "react"
import { ControlField, Lab, LabControls, LabNote, LabReadouts, LabStage, Plot, Readout, Segmented, SliderField, VsReadout, percent, sig, trace } from "@/lab"
import { HORIZON, MU, STRATEGIES, overload, overloadTheory, type OverloadSettings, type Strategy } from "./overload"

/*
 * A server a little past its capacity, three ways to queue. The plot is goodput over time (answers back in
 * time, per second) for all three, simulated, with the selected one's theory dashed; the readouts compare the
 * selected one with its theory. Three runs of ~13 000 requests, a few ms each.
 */

const INITIAL = { strategy: "grow" as Strategy, load: 1.2, timeout: 1, limit: 30 }
const COLORS: Record<Strategy, string> = { grow: trace.error, skip: trace.latency, bound: trace.good }
const secs = (s: number) => (s < 1 ? `${Math.round(s * 1000)} ms` : `${sig(s, 2)} 秒`)

export function OverloadLab() {
  const [st, setSt] = React.useState(INITIAL)
  const s: OverloadSettings = { load: st.load, timeout: st.timeout, limit: st.limit }
  const runs = React.useMemo(
    () => Object.fromEntries(STRATEGIES.map(({ value }) => [value, overload(value, { load: st.load, timeout: st.timeout, limit: st.limit })])) as Record<Strategy, ReturnType<typeof overload>>,
    [st.load, st.timeout, st.limit],
  )
  const sel = runs[st.strategy]
  const th = overloadTheory(st.strategy, s)
  const lost = (sel.stats.rejected + sel.stats.abandoned) / Math.max(1, sel.stats.requests)
  const budget = MU * st.timeout
  const theoryLine: [number, number][] =
    st.strategy === "grow" && Number.isFinite(th.collapseAt)
      ? [
          [0, MU],
          [Math.min(HORIZON, th.collapseAt), MU],
          [Math.min(HORIZON, th.collapseAt), 0],
          [HORIZON, 0],
        ]
      : [
          [0, th.goodput],
          [HORIZON, th.goodput],
        ]

  let tone: "neutral" | "good" | "warn" | "bad" = "neutral"
  let note: string
  if (st.load < 1) {
    note = `来的比处理的少（${percent(st.load)}），三种排法都差不多：队伍时长时短，总会消下去。往右拖过 100% 看看。`
  } else if (st.strategy === "grow") {
    tone = "bad"
    note = `每秒多来 ${Math.round((st.load - 1) * MU)} 个，队伍每秒长 ${Math.round((st.load - 1) * MU)} 个，永远消不下去。约 ${secs(th.collapseAt)} 后，排队时间超过客户端的 ${secs(st.timeout)} 超时：服务器还是满负荷，可做完的每一个都没人要了，有效吞吐掉到零。队列越长，只是让每个人等得越久。`
  } else if (st.strategy === "skip") {
    tone = "warn"
    note = `开工前先看一眼期限，过期的直接跳过，多出来的那部分自己走掉了，队伍不再无限长。可排到的请求多半也快过期了：${percent(sel.stats.wasted)} 的工作做完时人已经走了，有效吞吐只有处理能力的 ${percent(sel.stats.goodput / MU)}。`
  } else if (st.limit >= budget) {
    tone = "bad"
    note = `队列上限 ${Math.round(st.limit)} 个，排满时最后一个要等 ${secs(st.limit / MU)}，比 ${secs(st.timeout)} 的超时还长：放进来的请求照样等到过期。上限要比「处理能力 × 超时」（${Math.round(budget)} 个）小得多才管用。`
  } else {
    tone = "good"
    note = `队列满了就当场拒绝：${percent(lost)} 的请求立刻失败，客户端可以马上重试别处或降级；放进来的都能在超时前做完，有效吞吐 ${Math.round(sel.stats.goodput)} 个/秒，几乎是全部处理能力。这就是丢弃和背压：过载时，拒绝一部分比让所有人一起等更好。`
  }

  return (
    <Lab
      title="来的比处理的多"
      hint={`一台服务器每秒能处理 ${MU} 个请求，客户端等不及就放弃。拖到达量、超时和队列上限，切换排法。图上是三种排法的有效吞吐：超时之前做完的请求，每秒多少个。`}
      onReset={() => setSt(INITIAL)}
    >
      <LabStage plain>
        <Plot
          height={220}
          x={{ min: 0, max: HORIZON, label: "时间 (秒)", ticks: [0, 30, 60, 90, 120] }}
          y={{ min: 0, max: 160, label: "有效吞吐 (个/秒)", ticks: [0, 50, 100, 150] }}
          series={[
            ...STRATEGIES.map(({ value, label }) => ({
              points: Array.from(runs[value].tl.t, (t, b) => [t + runs[value].tl.dt / 2, runs[value].tl.ok[b]] as [number, number]),
              label: `${label}（仿真）`,
              color: COLORS[value],
              width: value === st.strategy ? 2 : 1,
            })),
            { points: theoryLine, label: "选中的那种（理论）", color: trace.theory, dashed: true },
            { fn: () => MU, label: "处理能力", color: trace.capacity, dashed: true },
          ]}
        />
      </LabStage>
      <LabControls columns={3}>
        <ControlField label="排法" className="col-span-full">
          <Segmented<Strategy> aria-label="排法" value={st.strategy} onValueChange={(v) => v && setSt((p) => ({ ...p, strategy: v }))} options={STRATEGIES} />
        </ControlField>
        <SliderField label="到达量（处理能力的倍数）" value={st.load} onChange={(v) => setSt((p) => ({ ...p, load: v }))} min={0.8} max={1.5} step={0.01} format={(v) => percent(v)} color={trace.request} />
        <SliderField label="客户端超时" value={st.timeout} onChange={(v) => setSt((p) => ({ ...p, timeout: v }))} min={0.2} max={5} log format={secs} color={trace.latency} />
        <SliderField label="队列上限（限制长度时）" value={st.limit} onChange={(v) => setSt((p) => ({ ...p, limit: Math.round(v) }))} min={5} max={500} log format={(v) => `${Math.round(v)} 个`} color={trace.capacity} disabled={st.strategy !== "bound"} />
      </LabControls>
      <LabReadouts>
        <VsReadout label="有效吞吐" sim={`${Math.round(sel.stats.goodput)} 个/秒`} theory={`${Math.round(th.goodput)} 个/秒`} color={trace.good} />
        <VsReadout label="白做的工作" sim={percent(sel.stats.wasted)} theory={percent(th.wasted)} color={trace.error} />
        <Readout label="当场拒绝或放弃" value={percent(lost)} sub="不占服务器" />
        <Readout label="处理能力 × 超时" value={`${Math.round(budget)} 个`} sub="队列比它长就全超时" color={trace.capacity} />
      </LabReadouts>
      <LabNote tone={tone}>{note}</LabNote>
    </Lab>
  )
}
