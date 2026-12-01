import * as React from "react"
import { Lab, LabControls, LabNote, LabReadouts, LabStage, Plot, Readout, SliderField, SwitchField, VsReadout, formatCount, percent, sig, trace } from "@/lab"
import { BACKOFF, MAX_RETRIES, PAYMENTS, RATE, REPLAY, REPLAY_DELAY, paymentsTheory, simulatePayments, type IdemSettings } from "./idempotency"

/*
 * Idempotency key or not, and how long the provider remembers it, against payments charged twice. The plot
 * is double charges per million against the window (log), theory dashed, the simulation as a dot; the two
 * reference lines are where automatic retries end and where half the crash replays have arrived.
 */

const INITIAL: IdemSettings = { keyed: true, window: 10, timeout: 0.5 }

function span(s: number) {
  if (s < 60) return `${sig(s, 2)} 秒`
  if (s < 3600) return `${sig(s / 60, 2)} 分钟`
  if (s < 86_400) return `${sig(s / 3600, 2)} 小时`
  return `${sig(s / 86_400, 2)} 天`
}
const perMillion = (p: number) => formatCount(Math.round(p * 1e6))

export function IdempotencyLab() {
  const [s, setS] = React.useState<IdemSettings>(INITIAL)
  const d = React.useDeferredValue(s)
  const sim = React.useMemo(() => simulatePayments(d), [d])
  const th = paymentsTheory(d)
  const noKey = paymentsTheory({ ...d, keyed: false }).doubled
  const lastRetry = MAX_RETRIES * d.timeout + BACKOFF.reduce((a, b) => a + b, 0)
  const replayMedian = REPLAY_DELAY.quantile(0.5)

  let tone: "neutral" | "good" | "warn" | "bad" = "neutral"
  let note: string
  if (!d.keyed) {
    tone = "bad"
    note = `没有幂等键，服务端分不出重发的请求：每次超时重试都可能再扣一次款。超时 ${span(d.timeout)} 时 ${percent(th.q, 1)} 的请求会超时，一百万笔里约 ${perMillion(sim.doubled)} 笔被扣了两次。`
  } else if (d.window < lastRetry) {
    tone = "warn"
    note = `去重窗口只有 ${span(d.window)}，可自动重试最晚要到 ${span(lastRetry)} 才发出：晚到的重试找不到记录，照样扣款。窗口至少要盖住重试的最长间隔。`
  } else if (th.doubled > 1e-5) {
    tone = "warn"
    note = `自动重试都盖住了，剩下的重复来自崩溃后的重放：客户端重启后才把请求再发一遍，可能是几分钟后，也可能是几小时后（中位数 ${span(replayMedian)}）。窗口越长，挡下的越多，要记住的键也越多：每秒 ${RATE} 笔，就要存约 ${formatCount(RATE * d.window)} 个键。`
  } else {
    tone = "good"
    note = `窗口 ${span(d.window)} 已经盖住了几乎所有的重发，重复扣款接近零。代价是存储：每秒 ${RATE} 笔，要记住约 ${formatCount(RATE * d.window)} 个键和它们的结果。`
  }

  const curve = (w: number) => paymentsTheory({ ...d, keyed: true, window: w }).doubled * 1e6
  return (
    <Lab
      title="同一笔支付，到了两次"
      hint={`支付接口平均 300 ms 回复，偶尔很慢。客户端超时就重试，最多 ${MAX_RETRIES} 次，间隔 1、3、9、27 秒（加了抖动）；还有 ${percent(REPLAY, 1)} 的客户端在拿到结果前崩溃，重启后再发一次。拖去重窗口和超时，开关幂等键。`}
      onReset={() => setS(INITIAL)}
    >
      <LabStage plain>
        <Plot
          height={230}
          x={{ min: 1, max: 172_800, log: true, label: "去重窗口", ticks: [1, 60, 3600, 86_400], format: span }}
          y={{ min: 0.1, max: 1e6, log: true, label: "每百万笔重复扣款", ticks: [1, 100, 10_000, 1e6], format: (v) => formatCount(v) }}
          series={[
            { fn: (w) => (curve(w) >= 0.1 ? curve(w) : Number.NaN), label: "有幂等键（理论）", color: trace.good, dashed: true },
            { fn: () => noKey * 1e6, label: "没有幂等键（理论）", color: trace.error, dashed: true },
          ]}
          markers={[{ x: d.window, y: Math.max(0.1, sim.doubled * 1e6), label: `仿真 ${perMillion(sim.doubled)}`, color: d.keyed ? trace.good : trace.error }]}
          lines={[
            { x: lastRetry, label: "自动重试最晚" },
            { x: replayMedian, label: "重放的中位数" },
          ]}
        />
      </LabStage>
      <LabControls columns={2}>
        <SwitchField label="幂等键" hint="请求带一个唯一的键，服务端按它认出重发" checked={s.keyed} onChange={(v) => setS((p) => ({ ...p, keyed: v }))} />
        <SliderField label="去重窗口：键记多久" value={s.window} onChange={(v) => setS((p) => ({ ...p, window: v }))} min={1} max={172_800} log format={span} color={trace.good} disabled={!s.keyed} />
        <SliderField label="客户端超时" value={s.timeout} onChange={(v) => setS((p) => ({ ...p, timeout: v }))} min={0.3} max={3} log format={(v) => (v < 1 ? `${Math.round(v * 1000)} ms` : `${sig(v, 2)} 秒`)} color={trace.latency} />
      </LabControls>
      <LabReadouts>
        <VsReadout label="每百万笔重复扣款" sim={perMillion(sim.doubled)} theory={perMillion(th.doubled)} color={trace.error} />
        <Readout label="被去重挡下" value={`${perMillion(sim.deduped)} 次`} sub={`每百万笔重发 ${perMillion(sim.repeats)} 次（仿真 ${formatCount(PAYMENTS)} 笔）`} color={trace.good} />
        <Readout label="要记住的键" value={d.keyed ? `${formatCount(RATE * d.window)} 个` : "0"} sub={`每秒 ${RATE} 笔 × 窗口`} color={trace.capacity} />
      </LabReadouts>
      <LabNote tone={tone}>{note}</LabNote>
    </Lab>
  )
}
