import * as React from "react"
import { Lab, LabControls, LabNote, LabReadouts, LabStage, Plot, Readout, SliderField, VsReadout, formatCount, sig, trace } from "@/lab"
import { BASE, BURST_AT, MU, PEAK, bufferTheory, buffering, type BufferSettings } from "./buffering"

/*
 * Burst length and queue size against what the queue keeps, drops and makes wait. Top: messages arriving per
 * second (simulated), the workers' capacity, and what was dropped. Bottom: messages waiting, simulated
 * against the fluid model, with the queue's limit. Up to ~200 000 messages, 20–60 ms (useDeferredValue).
 */

const INITIAL: BufferSettings = { burst: 30, limit: 10_000 }
const secs = (s: number) => (s < 1 ? `${Math.round(s * 1000)} ms` : s < 60 ? `${sig(s, 2)} 秒` : `${sig(s / 60, 2)} 分钟`)

export function BufferingLab() {
  const [s, setS] = React.useState<BufferSettings>(INITIAL)
  const d = React.useDeferredValue(s)
  const r = React.useMemo(() => buffering(d), [d])
  const th = bufferTheory(d)
  const bins = Array.from(r.tl.t, (t) => t + r.tl.dt / 2)
  const yMax = Math.max(2000, Math.min(60_000, th.backlog * 1.15))

  let tone: "neutral" | "good" | "warn" | "bad" = "neutral"
  let note: string
  if (th.dropped === 0) {
    tone = th.longestWait > 10 ? "warn" : "good"
    note = `突发 ${secs(d.burst)}，每秒多出 ${formatCount(PEAK - MU)} 条，一共积下 ${formatCount(th.backlog)} 条，队列放得下，一条没丢。代价是等：最后进队的那条要等 ${secs(th.longestWait)}，平时的余量（每秒 ${formatCount(MU - BASE)} 条）还要 ${secs(th.drain)} 才把积压消化完。`
  } else {
    tone = "bad"
    note = `突发 ${secs(d.burst)} 要积下 ${formatCount((PEAK - MU) * d.burst)} 条，可队列只放 ${formatCount(d.limit)} 条：放满之后，多出来的每秒 ${formatCount(PEAK - MU)} 条全被丢掉，一共 ${formatCount(th.dropped)} 条。要么把队列加大（等得更久），要么扩容，要么让上游慢下来。`
  }

  return (
    <Lab
      title="队列吸收突发"
      hint={`10 个消费者，每秒能处理 ${formatCount(MU)} 条；平时每秒来 ${formatCount(BASE)} 条，第 ${BURST_AT} 秒起来一阵每秒 ${formatCount(PEAK)} 条的突发。拖突发的时长和队列能放多少条。`}
      onReset={() => setS(INITIAL)}
    >
      <LabStage plain>
        <div className="grid gap-4">
          <Plot
            height={180}
            x={{ min: 0, max: r.horizon, label: "时间 (秒)" }}
            y={{ min: 0, max: 2000, label: "消息 (条/秒)", ticks: [0, 500, 1000, 1500, 2000] }}
            series={[
              { points: bins.map((t, b) => [t, r.tl.firsts[b]] as [number, number]), label: "进来的（仿真）", color: trace.request },
              { points: bins.map((t, b) => [t, r.tl.rejected[b]] as [number, number]), label: "被丢掉的（仿真）", color: trace.error },
              { fn: () => MU, label: "处理能力", color: trace.capacity, dashed: true },
            ]}
          />
          <Plot
            height={180}
            x={{ min: 0, max: r.horizon, label: "时间 (秒)" }}
            y={{ min: 0, max: yMax, label: "排队的消息 (条)", format: (v) => formatCount(v) }}
            series={[
              { points: bins.map((t, b) => [t, Math.min(yMax, r.waiting[b])] as [number, number]), label: "仿真", color: trace.latency },
              { points: Array.from(r.fluid.t, (t, i) => [t, Math.min(yMax, r.fluid.backlog[i])] as [number, number]), label: "流体模型（理论）", color: trace.theory, dashed: true },
            ]}
            lines={d.limit <= yMax ? [{ y: d.limit, label: "队列上限", color: trace.capacity }] : []}
          />
        </div>
      </LabStage>
      <LabControls columns={2}>
        <SliderField label="突发持续多久" value={s.burst} onChange={(v) => setS((p) => ({ ...p, burst: v }))} min={1} max={60} log format={secs} color={trace.request} />
        <SliderField label="队列能放多少条" value={s.limit} onChange={(v) => setS((p) => ({ ...p, limit: Math.round(v) }))} min={100} max={100_000} log format={(v) => `${formatCount(Math.round(v))} 条`} color={trace.capacity} />
      </LabControls>
      <LabReadouts>
        <VsReadout label="最多积压" sim={`${formatCount(r.maxWaiting)} 条`} theory={`${formatCount(th.backlog)} 条`} color={trace.latency} />
        <VsReadout label="被丢掉" sim={`${formatCount(r.dropped)} 条`} theory={`${formatCount(th.dropped)} 条`} color={trace.error} />
        <VsReadout label="等得最久的一条" sim={secs(r.maxWait)} theory={secs(th.longestWait)} color={trace.latency} />
        <Readout label="积压消化完要" value={secs(th.drain)} sub={`靠平时的余量 ${formatCount(MU - BASE)} 条/秒`} />
      </LabReadouts>
      <LabNote tone={tone}>{note}</LabNote>
    </Lab>
  )
}
