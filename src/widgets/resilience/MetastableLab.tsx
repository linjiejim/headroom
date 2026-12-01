import * as React from "react"
import { ControlField, Lab, LabControls, LabNote, LabReadouts, LabStage, Plot, Readout, Select, SliderField, VsReadout, formatDuration, percent, sig, trace } from "@/lab"
import { HORIZON, LAMBDA, MU, SHED_FROM, SHED_RATE, SHED_TO, TRIGGER_AT, metaTheory, simulateMeta, type MetaSetup, type Remedy } from "./metastable"

/*
 * A service at 90% load, clients that give up after 1 s and retry at once. At 10 s the servers slow down 3× for a
 * while. The plot: attempts arriving per second (blue) and answers in time (green), against capacity (200 a second).
 * A short trigger is absorbed; a longer one tips the system into a state where nearly every answer is late and every
 * late answer brings retries, and it stays there after the trigger is gone. Model: ./metastable.ts on simulateQueue.
 */

const INITIAL: MetaSetup = { retries: 2, trigger: 2.5, remedy: "none" }
const REMEDIES: { value: Remedy; label: string }[] = [
  { value: "none", label: "什么也不做" },
  { value: "budget", label: "重试预算 10%" },
  { value: "backoff", label: "退避加抖动" },
  { value: "drop", label: "服务端丢掉已超时的请求" },
  { value: "shed", label: "入口限流 5 秒" },
  { value: "shed+drop", label: "入口限流 + 丢掉已超时的" },
]

export function MetastableLab() {
  const [s, setS] = React.useState<MetaSetup>(INITIAL)
  const set = (p: Partial<MetaSetup>) => setS((o) => ({ ...o, ...p }))
  const run = React.useMemo(() => simulateMeta(s), [s])
  const th = metaTheory(s)
  const end = TRIGGER_AT + s.trigger
  const attempts: [number, number][] = Array.from(run.tl.t, (t, i) => [t + run.tl.dt / 2, run.tl.firsts[i] + run.tl.retries[i]] as [number, number])
  const ok: [number, number][] = Array.from(run.tl.t, (t, i) => [t + run.tl.dt / 2, run.tl.ok[i]] as [number, number])
  const stuck = Number.isNaN(run.recovered)
  const shed = s.remedy === "shed" || s.remedy === "shed+drop"

  const note = stuck
    ? run.goodput > LAMBDA * 0.4
      ? `正在慢慢爬出来：重试预算把负载压到处理能力的 ${sig(th.stuckLoad, 2)} 倍，刚好低于 1，积压一点点消化，有效吞吐回到了每秒 ${Math.round(run.goodput)} 个，可离恢复还早。`
      : `触发原因 ${formatDuration(s.trigger)} 后就消失了，服务器早就恢复了正常速度，可有效吞吐一直是每秒 ${Math.round(run.goodput)} 个：队伍太长，每个请求轮到时客户端都已经走了，服务器做的 ${percent(run.wasted, 0)} 是白做的；每次超时又带来 ${s.retries} 次重试，负载是处理能力的 ${sig(run.load, 2)} 倍。系统被自己锁住了。`
    : s.retries === 0
      ? `没有重试：慢的那 ${formatDuration(s.trigger)} 里积压的请求，靠每秒 ${MU - LAMBDA} 个的余量慢慢消化，${formatDuration(run.recovered)} 后恢复。会超时一批，但不会越滚越大。`
      : s.trigger < th.tip * 0.8
        ? `触发只有 ${formatDuration(s.trigger)}：积压还没长到 1 秒的活，请求不超时，也就没有重试，系统自己恢复了。往右拖，过了约 ${formatDuration(th.tip)} 就会掉进去。`
        : `${REMEDIES.find((r) => r.value === s.remedy)!.label}：触发结束后 ${formatDuration(run.recovered)} 恢复。${s.remedy === "shed+drop" ? "限流把进来的请求压到每秒 50 个，服务端又不再为已经走了的客户端干活，积压几秒就清空了。" : ""}`

  return (
    <Lab title="站不起来的系统" hint="拖重试次数和服务变慢的时长，再选一个恢复手段。蓝线是每秒进来的请求（包括重试），绿线是按时回答的请求。" onReset={() => setS(INITIAL)}>
      <LabStage>
        <Plot
          height={240}
          x={{ min: 0, max: HORIZON, label: "时间 (s)", ticks: [0, 10, 20, 30, 40, 50] }}
          y={{ min: 0, max: 600, label: "每秒请求数" }}
          series={[
            { points: attempts, label: "进来的请求（含重试）", color: trace.request },
            { points: ok, label: "按时回答", color: trace.good },
          ]}
          lines={[
            { y: MU, label: "处理能力 200" },
            { x: TRIGGER_AT, label: "变慢" },
            { x: end, label: "恢复速度" },
            ...(shed ? [{ x: SHED_FROM, label: "限流" }, { x: SHED_TO, label: "" }] : []),
          ]}
        />
      </LabStage>
      <LabControls columns={3}>
        <SliderField label="客户端最多重试几次" value={s.retries} onChange={(v) => set({ retries: Math.round(v) })} min={0} max={3} step={1} format={(v) => `${v} 次`} color={trace.request} />
        <SliderField label="服务变慢 3 倍持续" value={s.trigger} onChange={(v) => set({ trigger: v })} min={0.2} max={5} step={0.1} unit="s" color={trace.latency} />
        <ControlField label="恢复手段">
          <Select value={s.remedy} onValueChange={(v) => set({ remedy: v as Remedy })} aria-label="恢复手段" options={REMEDIES} />
        </ControlField>
      </LabControls>
      <LabReadouts>
        <VsReadout label="最后 10 秒的负载（占处理能力）" sim={`${sig(run.load, 2)} 倍`} theory={stuck ? `${sig(th.stuckLoad, 2)} 倍` : `${sig(th.rho, 2)} 倍`} color={trace.request} note={stuck ? "卡住时：ρ × (1 + r)" : "恢复后：ρ"} />
        <Readout label="最后 10 秒的有效吞吐" value={`每秒 ${Math.round(run.goodput)} 个`} sub={`平时每秒 ${shed ? `${LAMBDA}（限流时 ${SHED_RATE}）` : LAMBDA} 个`} />
        <Readout label="掉进去的门槛（流体近似）" value={`变慢约 ${formatDuration(th.tip)}`} sub={th.sticks ? `ρ(1 + r) = ${sig(th.stuckLoad, 2)} > 1：掉进去就出不来` : `ρ(1 + r) = ${sig(th.stuckLoad, 2)} ≤ 1：能自己爬出来`} />
      </LabReadouts>
      <LabNote tone={stuck ? (run.goodput > LAMBDA * 0.4 ? "warn" : "bad") : "good"}>{note}</LabNote>
    </Lab>
  )
}
