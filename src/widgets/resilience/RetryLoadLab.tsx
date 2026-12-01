import * as React from "react"
import { Lab, LabControls, LabNote, LabReadouts, LabStage, Plot, Readout, SliderField, SwitchField, VsReadout, percent, sig, trace } from "@/lab"
import { HORIZON, OUTAGE_AT, RATE, loadTheory, simulateLoad, type LoadSetup } from "./retry"

/*
 * A dependency that fails outright for a while; clients retry with exponential backoff (0.2 s, doubling). The plot:
 * attempts reaching the dependency per second (solid), the answers that came back fine (green), and the theory for
 * the outage, λ·(1 + r) or λ·(1 + budget) (dashed). Model: ./retry.ts on simulateQueue.
 */

const INITIAL: LoadSetup = { outage: 8, max: 3, base: 0.2, jitter: false, budget: false }
const Y_MAX = 1000

export function RetryLoadLab() {
  const [s, setS] = React.useState<LoadSetup>(INITIAL)
  const set = (p: Partial<LoadSetup>) => setS((o) => ({ ...o, ...p }))
  const run = React.useMemo(() => simulateLoad(s), [s])
  const th = loadTheory(s)
  const end = OUTAGE_AT + s.outage
  const attempts: [number, number][] = Array.from(run.tl.t, (t, i) => [t + run.tl.dt / 2, run.tl.firsts[i] + run.tl.retries[i]] as [number, number])
  const ok: [number, number][] = Array.from(run.tl.t, (t, i) => [t + run.tl.dt / 2, run.tl.ok[i]] as [number, number])
  // after the outage and its echo: is the service answering again?
  const tail = ok.filter(([t]) => t > end + 6)
  const after = tail.length ? tail.reduce((a, [, v]) => a + v, 0) / tail.length : RATE
  const stuck = after < RATE * 0.5
  const theoryAt = (t: number) => (t >= OUTAGE_AT && t < end ? th.load : RATE)

  const note = stuck
    ? `故障结束了，服务却没回来：故障快结束时失败的请求一齐重试，加上正常流量超过了处理能力，请求开始排队、超时，超时又引来重试，系统被自己的重试锁在过载里。这就是最后一课的「重试风暴」。`
    : s.max === 0
      ? `不重试：故障期间下游照常每秒收到 ${RATE} 个请求，失败的就是失败了。`
      : s.budget
        ? `有重试预算：重试最多是首次请求的 10%，故障期间下游只收到 ${sig(th.perRequest, 2)} 倍的请求。代价是故障期间大部分请求直接失败，不再挣扎。`
        : `每个请求最多重试 ${s.max} 次：下游已经全挂了，收到的请求却是平时的 ${sig(th.perRequest, 2)} 倍。重试救回的只是故障快结束时的那一小撮，挂得越久，重试越是白费。`

  return (
    <Lab title="下游挂了，客户端在重试" hint="拖故障时长和重试次数，再打开重试预算。蓝线是打到下游的请求，绿线是成功回来的。" onReset={() => setS(INITIAL)}>
      <LabStage>
        <Plot
          height={230}
          x={{ min: 0, max: HORIZON, label: "时间 (s)", ticks: [0, 10, 20, 30, 40] }}
          y={{ min: 0, max: Y_MAX, label: "每秒请求数" }}
          series={[
            { points: attempts, label: "打到下游的请求（仿真）", color: trace.request },
            { points: ok, label: "成功（仿真）", color: trace.good },
            { fn: theoryAt, label: "理论 λ(1 + r)", color: trace.theory, dashed: true, step: true },
          ]}
          lines={[
            { x: OUTAGE_AT, label: "故障" },
            { x: end, label: "恢复" },
          ]}
        />
      </LabStage>
      <LabControls columns={3}>
        <SliderField label="故障持续" value={s.outage} onChange={(v) => set({ outage: v })} min={1} max={20} step={0.5} unit="s" color={trace.error} />
        <SliderField label="最多重试几次 r" value={s.max} onChange={(v) => set({ max: Math.round(v) })} min={0} max={5} step={1} format={(v) => `${v} 次`} color={trace.request} />
        <SwitchField label="重试预算 10%" hint="重试最多占首次请求的十分之一" checked={s.budget} onChange={(v) => set({ budget: v })} />
      </LabControls>
      <LabReadouts>
        <VsReadout label="故障期间每个请求打几次" sim={sig(run.perRequest, 3)} theory={sig(th.perRequest, 3)} color={trace.request} note={s.budget ? "1 + 预算" : "1 + r：每次都失败"} />
        <Readout label="最高的一刻" value={`每秒 ${Math.round(run.peak)} 个`} sub={`平时每秒 ${RATE} 个`} />
        <Readout label="最后还是失败的请求" value={percent(run.failed, 1)} sub={stuck ? "故障结束后也没恢复" : "算上所有重试"} />
      </LabReadouts>
      <LabNote tone={stuck ? "bad" : s.max > 0 && !s.budget ? "warn" : "neutral"}>{note}</LabNote>
    </Lab>
  )
}
