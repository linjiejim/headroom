import * as React from "react"
import { Lab, LabControls, LabNote, LabReadouts, LabStage, Plot, Readout, SliderField, SwitchField, VsReadout, formatCount, percent, sig, trace } from "@/lab"
import { BASE, COLD, COLD_FACTOR, EVAL, HORIZON, PEAK, SURGE, TIMEOUT, autoscale, safeTarget, traffic, type ScaleSettings } from "./autoscale"

/*
 * Target utilisation and how long a new server takes to start, against a surge that doubles the traffic.
 * Top: demand (dashed, the input), simulated arrivals, and the capacity the autoscaler brings up (a
 * staircase; one server serves one request a second, so servers and requests share the axis). Bottom: requests waiting in the simulated queue against the fluid model. The run is about
 * 72 000 requests on up to 70 servers (50–80 ms), so it trails the sliders by a frame (useDeferredValue).
 */

const INITIAL: ScaleSettings = { target: 0.6, startup: 180, cold: false }
const MIN = 60

const dur = (s: number) => (s < 60 ? `${Math.round(s)} 秒` : `${sig(s / 60, 2)} 分钟`)

export function AutoscaleLab() {
  const [s, setS] = React.useState<ScaleSettings>(INITIAL)
  const deferred = React.useDeferredValue(s)
  const a = React.useMemo(() => autoscale(deferred), [deferred])
  const safe = safeTarget(deferred.startup)
  const peakServers = Math.max(...a.steps.map((x) => x.count))
  const minutes = (t: number) => t / MIN
  const bins = Array.from(a.tl.t, (t) => t + a.tl.dt / 2)

  const capacity: [number, number][] = []
  for (let i = 0; i < a.steps.length; i++) {
    const st = a.steps[i]
    capacity.push([minutes(st.at), st.count], [minutes(a.steps[i + 1]?.at ?? HORIZON), st.count])
  }

  let tone: "neutral" | "good" | "warn" | "bad" = "neutral"
  let note: string
  if (a.timedOutShare < 0.002) {
    tone = "good"
    note = `目标利用率 ${percent(deferred.target)}：平时每台机器只忙 ${percent(deferred.target)} 的时间，留下的余量扛住了新机器上来之前那几分钟。代价是平时就多开着机器：${sig(a.serverHours, 3)} 机器·小时。`
  } else if (deferred.target > safe + 0.02) {
    tone = a.timedOutShare > 0.1 ? "bad" : "warn"
    note = `流量在 2 分钟里翻倍，可新机器要 ${dur(deferred.startup)} 才能干活，再加上看一分钟数据、半分钟才决定一次：容量落后需求 ${dur(30 + EVAL + deferred.startup)}。目标定在 ${percent(deferred.target)}，余量不够顶这段时间，最多 ${formatCount(a.maxQueued)} 个请求在排队，${percent(a.timedOutShare, 1)} 的请求等过了 ${TIMEOUT} 秒（客户端放弃了，服务器还在做）。要么把目标降到 ${percent(safe)} 以下，要么让新机器起得更快。`
  } else {
    tone = "warn"
    note = `余量刚好够：排队不多，可还是有 ${percent(a.timedOutShare, 2)} 的请求超时，随机的到达总会在边上多出一点。`
  }
  if (deferred.cold && a.timedOutShare >= 0.002) note += ` 新机器前 ${COLD / 60} 分钟只有 1/${COLD_FACTOR} 的速度，刚上来的容量打了折扣，排得更久。`

  return (
    <Lab
      title="扩容慢半拍"
      hint={`平时每秒 ${BASE} 个请求，第 10 分钟起两分钟里涨到 ${PEAK} 个，第 30 分钟回落。每个请求占一台机器 1 秒。拖目标利用率和新机器的启动时间，看排队、超时和花了多少机器。`}
      onReset={() => setS(INITIAL)}
    >
      <LabStage plain>
        <div className="grid gap-4">
          <Plot
            height={190}
            x={{ min: 0, max: HORIZON / MIN, label: "时间 (分钟)", ticks: [0, 10, 20, 30, 40] }}
            y={{ min: 0, max: 140, label: "请求 (个/秒)", ticks: [0, 40, 80, 120] }}
            series={[
              { fn: (m) => traffic.at(m * MIN), label: "需求", color: trace.theory, dashed: true },
              { points: bins.map((t, b) => [minutes(t), a.tl.firsts[b]] as [number, number]), label: "到达（仿真）", color: trace.request },
              { points: capacity, label: "容量（在干活的机器）", color: trace.capacity },
            ]}
            lines={[{ x: SURGE.from / MIN, label: "突增" }]}
          />
          <Plot
            height={170}
            x={{ min: 0, max: HORIZON / MIN, label: "时间 (分钟)", ticks: [0, 10, 20, 30, 40] }}
            y={{ min: 0, max: 2000, label: "在排队的请求", ticks: [0, 500, 1000, 1500, 2000] }}
            series={[
              { points: bins.map((t, b) => [minutes(t), Math.min(2000, a.queued[b])] as [number, number]), label: "仿真", color: trace.latency },
              { points: Array.from(a.fluid.t, (t, i) => [minutes(t), Math.min(2000, a.fluid.backlog[i])] as [number, number]), label: "流体模型（理论）", color: trace.theory, dashed: true },
            ]}
          />
        </div>
      </LabStage>
      <LabControls columns={2}>
        <SliderField label="目标利用率（扩容阈值）" value={s.target} onChange={(v) => setS((p) => ({ ...p, target: v }))} min={0.3} max={0.9} step={0.01} format={(v) => percent(v)} color={trace.capacity} />
        <SliderField label="新机器多久能干活" value={s.startup} onChange={(v) => setS((p) => ({ ...p, startup: v }))} min={30} max={600} log format={dur} color={trace.latency} />
        <SwitchField label="冷启动" hint={`新机器前 ${COLD / 60} 分钟慢一倍：缓存是空的，代码还没预热`} checked={s.cold} onChange={(v) => setS((p) => ({ ...p, cold: v }))} />
      </LabControls>
      <LabReadouts>
        <VsReadout label="最多排队" sim={formatCount(a.maxQueued, "个")} theory={formatCount(a.maxFluid, "个")} color={trace.latency} />
        <Readout label={`等过 ${TIMEOUT} 秒的请求`} value={percent(a.timedOutShare, a.timedOutShare < 0.01 ? 2 : 1)} color={trace.error} sub={`${formatCount(a.timedOut, "个")}`} />
        <Readout label="不排队的目标上限" value={percent(safe)} color={trace.capacity} sub={`落后 ${dur(30 + EVAL + deferred.startup)} 时`} />
        <Readout label="机器·小时" value={sig(a.serverHours, 3)} sub={`一直按高峰开 ${sig(a.staticHours, 3)}，最多 ${peakServers} 台`} />
      </LabReadouts>
      <LabNote tone={tone}>{note}</LabNote>
    </Lab>
  )
}
