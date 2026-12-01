import * as React from "react"
import { ControlField, Lab, LabControls, LabNote, LabReadouts, LabStage, Plot, Readout, Segmented, SliderField, VsReadout, formatCount, formatSI, percent, trace } from "@/lab"
import { READS, ROUTES, WRITES, replicaTheory, simulateReplicas, staleTheory, type ReplicaSettings, type Route } from "./replicas"

/*
 * How far behind the replicas are, and how a user's read of their own write is routed. The plot is the
 * chance of reading something older than what you just wrote, against the mean lag, for the three routes
 * (theory dashed) with the simulation as a dot (its value is in the readouts: a label would sit on the curves on a phone). Readouts: staleness, the reads the primary takes back, the
 * extra wait.
 */

const INITIAL: ReplicaSettings = { route: "any", lag: 0.5, window: 1 }
const COLORS: Record<Route, string> = { any: trace.error, primary: trace.capacity, wait: trace.good }
const LABELS: Record<Route, string> = { any: "读从库", primary: "写后读主库", wait: "等从库追上" }
const secs = (s: number) => formatSI(s, "s")

export function ReplicaLab() {
  const [s, setS] = React.useState<ReplicaSettings>(INITIAL)
  const d = React.useDeferredValue(s)
  const sim = React.useMemo(() => simulateReplicas(d), [d])
  const th = React.useMemo(() => replicaTheory(d), [d])
  // the three routes' theory curves, 48 points each, redrawn only when the window moves
  const curves = React.useMemo(
    () =>
      ROUTES.map(({ value }) => ({
        points: Array.from({ length: 48 }, (_, i) => {
          const lag = 0.01 * 1000 ** (i / 47)
          return [lag, staleTheory({ route: value, lag, window: d.window }, 120)] as [number, number]
        }),
        label: `${LABELS[value]}（理论）`,
        color: COLORS[value],
        dashed: true,
      })),
    [d.window],
  )
  const stalePct = (v: number) => (v < 0.001 ? `${(v * 100).toFixed(2)}%` : percent(v, v < 0.1 ? 1 : 0))

  let tone: "neutral" | "good" | "warn" | "bad" = "neutral"
  let note: string
  if (d.route === "any") {
    tone = th.stale > 0.05 ? "bad" : "warn"
    note = `从库平均落后 ${secs(d.lag)}，可落后多少忽长忽短。用户写完平均 1 秒后刷新页面，${stalePct(sim.stale)} 的时候从库还没追上：刚改的资料又变回了旧的。读的量全由从库扛（每秒 ${formatCount(READS)} 次），主库只管写。`
  } else if (d.route === "primary") {
    tone = th.stale > 0.02 ? "warn" : "good"
    note = `写完 ${secs(d.window)} 内，这个人的读都发主库：旧值降到 ${stalePct(sim.stale)}，主库每秒多扛 ${formatCount(sim.primaryReads)} 次读。窗口短于从库偶尔的落后，就还会读到旧的；窗口太长，主库又要扛回一大块读。`
  } else {
    tone = "good"
    note = `读请求带上「我写到了哪里」的位置，从库没追上就等一会儿：一定读得到自己的写。代价是等待：平均多等 ${secs(sim.meanWait)}，最慢的百分之一要等 ${secs(sim.p99Wait)}。从库落后越多，读就越慢。`
  }

  return (
    <Lab
      title="写完马上读，读到了什么"
      hint={`每秒 ${formatCount(WRITES)} 次写走主库，${formatCount(READS)} 次读走从库。从库按平均延迟追主库，偶尔落后很多。用户写完平均 1 秒后读自己写的东西。拖平均复制延迟，切换读的路由。`}
      onReset={() => setS(INITIAL)}
    >
      <LabStage plain>
        <Plot
          height={220}
          x={{ min: 0.01, max: 10, log: true, label: "平均复制延迟 (s)", ticks: [0.01, 0.1, 1, 10], format: (v) => secs(v) }}
          y={{ min: 0, max: 1, label: "读到自己写之前的旧值", ticks: [0, 0.25, 0.5, 0.75, 1], format: (v) => `${Math.round(v * 100)}%` }}
          series={curves}
          markers={[{ x: d.lag, y: sim.stale, color: COLORS[d.route] }]}
        />
      </LabStage>
      <LabControls columns={2}>
        <ControlField label="写完之后的读走哪里" className="col-span-full">
          <Segmented<Route> aria-label="写完之后的读走哪里" value={s.route} onValueChange={(v) => v && setS((p) => ({ ...p, route: v }))} options={ROUTES.map((r) => ({ value: r.value, label: LABELS[r.value] }))} />
        </ControlField>
        <SliderField label="平均复制延迟" value={s.lag} onChange={(v) => setS((p) => ({ ...p, lag: v }))} min={0.01} max={10} log format={secs} color={trace.latency} />
        <SliderField label="写后多久内读主库" value={s.window} onChange={(v) => setS((p) => ({ ...p, window: v }))} min={0.1} max={10} log format={secs} color={trace.capacity} disabled={s.route !== "primary"} />
      </LabControls>
      <LabReadouts>
        <VsReadout label="读到旧值" sim={stalePct(sim.stale)} theory={stalePct(th.stale)} color={trace.error} />
        <VsReadout label="主库多扛的读" sim={`${formatCount(sim.primaryReads)} 次/秒`} theory={`${formatCount(th.primaryReads)} 次/秒`} color={trace.capacity} />
        <VsReadout label="读平均多等" sim={secs(sim.meanWait)} theory={secs(th.meanWait)} color={trace.latency} />
        <Readout label="最慢 1% 的读多等" value={d.route === "wait" ? secs(sim.p99Wait) : "0"} sub="只有「等从库追上」会等" />
      </LabReadouts>
      <LabNote tone={tone}>{note}</LabNote>
    </Lab>
  )
}
