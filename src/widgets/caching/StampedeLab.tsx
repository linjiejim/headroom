import * as React from "react"
import { Lab, LabControls, LabNote, LabReadouts, LabStage, Plot, Readout, SliderField, SwitchField, VsReadout, formatCount, percent, sig, trace } from "@/lab"
import { FLUSH_AT, HORIZON, LAMBDA, SIZE, STEADY_HIT, TIMEOUT, minHit, stampede, type StampedeSettings } from "./stampede"

/*
 * Empty the cache and see whether the system comes back. Top: hit rate and successful requests over time,
 * with the steady hit rate and the lowest the database can live with dashed. Bottom: queries per second
 * offered to the database against what it can do. One run of 90 000 requests, ~30 ms.
 */

const INITIAL: StampedeSettings = { flush: true, coalesce: false, capacity: 400 }

const pct = (v: number) => (Number.isFinite(v) ? `${Math.round(v * 100)}%` : "—")

export function StampedeLab() {
  const [s, setS] = React.useState<StampedeSettings>(INITIAL)
  const d = React.useDeferredValue(s)
  const run = React.useMemo(() => stampede(d), [d])
  const floor = minHit(d.capacity)
  const steadyQ = LAMBDA * (1 - STEADY_HIT)
  const stuck = d.flush && !Number.isFinite(run.recovery)
  const tail = run.ok.slice(-10).reduce((a, b) => a + b, 0) / 10

  let tone: "neutral" | "good" | "warn" | "bad" = "neutral"
  let note: string
  if (!d.flush) {
    note = `平时命中 ${pct(run.hitBefore)}，数据库每秒只收到 ${formatCount(run.queriesBefore)} 次查询，能力是 ${formatCount(d.capacity)} 次，看上去余量很足。打开「清空缓存」看看。`
  } else if (stuck) {
    tone = "bad"
    note = `缓存一空，每秒 ${formatCount(LAMBDA)} 个请求里大半要查库，远超它每秒 ${formatCount(d.capacity)} 次的能力。队伍越排越长，查询回来时请求早已超时（${TIMEOUT} 秒），结果没人要，也就填不回缓存：命中率卡在 ${pct(run.hit[run.hit.length - 1])}，只有 ${pct(tail)} 的请求成功，数据库 ${percent(run.wasted)} 的工作是白做的。清空缓存的那一下早就过去了，系统却回不来。`
  } else if (d.coalesce) {
    tone = "good"
    note = `同一个键正在查，后来的请求就等那一次的结果，不再另发查询：数据库的压力封顶在「每个键一次」，热键很快填回，${sig(run.recovery, 2)} 秒后命中率回到原来的水平。`
  } else {
    tone = "warn"
    note = `数据库的能力够大（每秒 ${formatCount(d.capacity)} 次），清空后的那阵查询它扛得住，${sig(run.recovery, 2)} 秒后就恢复了。把能力往下拖，到某个点以下它就再也回不来。`
  }

  return (
    <Lab
      title="清空缓存之后"
      hint={`每秒 ${formatCount(LAMBDA)} 个请求，缓存放 ${formatCount(SIZE)} 个键，平时命中九成多。第 ${FLUSH_AT} 秒缓存被清空（重启、发布、一批键同时过期）。没命中的请求查数据库，${TIMEOUT} 秒内没结果就算失败，结果也不再放回缓存。`}
      onReset={() => setS(INITIAL)}
    >
      <LabStage plain>
        <div className="grid gap-4">
          <Plot
            height={200}
            x={{ min: 0, max: HORIZON, label: "时间 (秒)", ticks: [0, 15, 30, 45] }}
            y={{ min: 0, max: 1, label: "占全部请求", ticks: [0, 0.25, 0.5, 0.75, 1], format: (v) => `${Math.round(v * 100)}%` }}
            series={[
              { points: run.t.map((t, i) => [t, run.hit[i]] as [number, number]), label: "命中率（仿真）", color: trace.good },
              { points: run.t.map((t, i) => [t, run.ok[i]] as [number, number]), label: "成功的请求（仿真）", color: trace.request },
              { fn: () => STEADY_HIT, label: "平时的命中率（理论）", color: trace.good, dashed: true },
              ...(floor > 0 ? [{ fn: () => floor, label: "数据库扛得住的最低命中率", color: trace.error, dashed: true }] : []),
            ]}
            lines={d.flush ? [{ x: FLUSH_AT, label: "清空" }] : []}
          />
          <Plot
            height={170}
            x={{ min: 0, max: HORIZON, label: "时间 (秒)", ticks: [0, 15, 30, 45] }}
            y={{ min: 0, max: 1500, label: "查数据库 (次/秒)", ticks: [0, 500, 1000, 1500] }}
            series={[
              { points: run.t.map((t, i) => [t, Math.min(1500, run.queries[i])] as [number, number]), label: "发给数据库的查询（仿真）", color: trace.request },
              { fn: () => Math.min(1500, d.capacity), label: "数据库能做多少", color: trace.capacity, dashed: true },
            ]}
          />
        </div>
      </LabStage>
      <LabControls columns={2}>
        <SwitchField label={`第 ${FLUSH_AT} 秒清空缓存`} checked={s.flush} onChange={(v) => setS((p) => ({ ...p, flush: v }))} />
        <SwitchField label="请求合并" hint="同一个键已经在查，就等那一次的结果" checked={s.coalesce} onChange={(v) => setS((p) => ({ ...p, coalesce: v }))} />
        <SliderField label="数据库每秒能做多少次查询" value={s.capacity} onChange={(v) => setS((p) => ({ ...p, capacity: v }))} min={200} max={2500} log format={(v) => `${formatCount(Math.round(v))} 次`} color={trace.capacity} />
      </LabControls>
      <LabReadouts>
        <VsReadout label="平时的命中率" sim={pct(run.hitBefore)} theory={pct(STEADY_HIT)} color={trace.good} />
        <VsReadout label="平时查数据库" sim={`${formatCount(run.queriesBefore)} 次/秒`} theory={`${formatCount(steadyQ)} 次/秒`} color={trace.request} />
        <Readout label="数据库扛得住的最低命中率" value={floor > 0 ? pct(floor) : "0%"} sub="1 − 数据库能力 ÷ 请求" color={trace.error} />
        <Readout label="清空后多久恢复" value={!d.flush ? "—" : stuck ? "回不来" : `${sig(run.recovery, 2)} 秒`} sub={d.flush ? `白做的查询 ${percent(run.wasted)}` : undefined} color={stuck ? trace.error : trace.good} />
      </LabReadouts>
      <LabNote tone={tone}>{note}</LabNote>
    </Lab>
  )
}
