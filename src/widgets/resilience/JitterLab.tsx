import * as React from "react"
import { ControlField, Lab, LabControls, LabNote, LabReadouts, LabStage, Plot, Segmented, SliderField, VsReadout, formatDuration, formatSI, trace } from "@/lab"
import { BASE, CAP, SLOT, completions, herdStairs, herdTheory, simulateHerd, type Jitter } from "./retry"

/*
 * A server restarts and N clients lose their connection at the same instant. All retry with exponential backoff
 * (10 ms, doubling); the server takes 10 requests per 10 ms. The plot: clients back in against time (log), one line
 * per kind of jitter (simulated), and the exact staircase without jitter (dashed). Model: ./retry.ts.
 */

const JITTERS: { value: Jitter; label: string }[] = [
  { value: "none", label: "不抖动" },
  { value: "full", label: "全抖动" },
  { value: "equal", label: "半抖动" },
]
const COLORS: Record<Jitter, string> = { none: trace.error, full: trace.good, equal: trace.second }
const time = (s: number) => (s >= 1 ? formatDuration(s) : formatSI(s, "s"))

export function JitterLab() {
  const [n, setN] = React.useState(100)
  const [jitter, setJitter] = React.useState<Jitter>("none")
  const runs = React.useMemo(() => Object.fromEntries(JITTERS.map((j) => [j.value, simulateHerd(n, j.value)])) as Record<Jitter, ReturnType<typeof simulateHerd>>, [n])
  const run = runs[jitter]
  const th = herdTheory(n)
  const none = runs.none
  return (
    <Lab title="一起断线的客户端" hint="服务重启，所有客户端同时断线、一起重试。拖客户端数，切换抖动方式，看多久全部重新连上、一共发了多少请求。" onReset={() => (setN(100), setJitter("none"))}>
      <LabStage>
        <Plot
          height={220}
          x={{ min: 0.01, max: 60, log: true, label: "重启后的时间 (s)", ticks: [0.01, 0.1, 1, 10, 60] }}
          y={{ min: 0, max: n, label: "已经连上的客户端" }}
          series={[
            { points: herdStairs(n), step: true, label: "不抖动（理论）", color: trace.theory, dashed: true },
            ...JITTERS.map((j) => ({ points: completions(runs[j.value]), step: true, label: `${j.label}（仿真）`, color: COLORS[j.value], width: j.value === jitter ? 2.5 : 1.2 })),
          ]}
        />
      </LabStage>
      <LabControls>
        <SliderField label="同时断线的客户端" value={n} onChange={(v) => setN(Math.round(v))} min={10} max={120} step={10} format={(v) => `${v} 个`} color={trace.request} />
        <ControlField label="退避时间加多少随机">
          <Segmented<Jitter> value={jitter} onValueChange={setJitter} aria-label="抖动" options={JITTERS} />
        </ControlField>
      </LabControls>
      <LabReadouts>
        <VsReadout label="全部连上用了" sim={time(run.finish)} theory={jitter === "none" ? time(th.finish) : "—"} color={COLORS[jitter]} note={jitter === "none" ? `${th.rounds} 轮，每轮多等一倍` : "随机的，没有简单的式子"} />
        <VsReadout label="一共发了多少请求" sim={`${run.attempts} 个`} theory={jitter === "none" ? `${th.attempts} 个` : "—"} color={trace.request} note={`服务每 ${formatSI(SLOT, "s")} 只接 ${CAP} 个`} />
      </LabReadouts>
      <LabNote tone={jitter === "none" ? "bad" : "good"}>
        {jitter === "none"
          ? `不抖动：${n} 个客户端每一轮都挤在同一个 ${formatSI(SLOT, "s")} 里，服务只接得下 ${CAP} 个，其余的一起退避、下一轮又一起回来。退避一轮比一轮长（从 ${formatSI(BASE, "s")} 起翻倍），${th.rounds} 轮之后才全部连上：${time(th.finish)}。`
          : `${jitter === "full" ? "全抖动：每次在 0 到退避时间之间随便挑一个时刻" : "半抖动：一半固定、一半随机"}，同一轮的客户端被摊开到不同的时刻，大部分在头几轮就连上了：${time(run.finish)}，比不抖动快 ${Math.round(none.finish / run.finish)} 倍，请求也少了 ${Math.round((1 - run.attempts / none.attempts) * 100)}%。`}
      </LabNote>
    </Lab>
  )
}
