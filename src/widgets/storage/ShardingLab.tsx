import * as React from "react"
import { ControlField, Lab, LabControls, LabNote, LabReadouts, LabStage, Plot, Readout, Segmented, Select, SliderField, VsReadout, formatCount, percent, sig, trace } from "@/lab"
import { KEYS, QUERY, REQUESTS, SLOW, shardTheory, simulateShards, type Heat, type Scheme, type ShardSettings } from "./sharding"

/*
 * Range or hash, and whether popularity follows the key, against how evenly the shards are loaded and what a
 * range query costs. The plot is each shard's share of the traffic (log axis): simulated as a solid staircase,
 * exact as a dashed one, the fair share 1/S as a line.
 */

const INITIAL: ShardSettings = { scheme: "range", heat: "newest", shards: 10, skew: 1 }
const SCHEMES: { value: Scheme; label: string }[] = [
  { value: "range", label: "按范围" },
  { value: "hash", label: "按哈希" },
]
const HEATS: { value: Heat; label: string }[] = [
  { value: "newest", label: "新的最热（时间递增的 ID）" },
  { value: "unrelated", label: "热度和 ID 无关" },
]
const pct = (v: number) => (v < 0.01 ? `${sig(v * 100, 2)}%` : percent(v, v < 0.1 ? 1 : 0))

export function ShardingLab() {
  const [s, setS] = React.useState<ShardSettings>(INITIAL)
  const d = React.useDeferredValue(s)
  const sim = React.useMemo(() => simulateShards(d), [d])
  const th = React.useMemo(() => shardTheory(d), [d])
  const stair = (share: number[]) => [...share.map((v, k) => [k, Math.max(5e-4, v)] as [number, number]), [share.length, Math.max(5e-4, share[share.length - 1])] as [number, number]]
  const fair = 1 / d.shards

  let tone: "neutral" | "good" | "warn" | "bad" = "neutral"
  let note: string
  if (d.scheme === "range" && d.heat === "newest") {
    tone = "bad"
    note = `按 ID 范围切，最新的那一段落在最后一个分片上，而最新的数据最热：它一个扛了 ${pct(th.busiest)} 的流量，是平均的 ${sig(th.busiest / fair, 2)} 倍，其余的分片闲着。好处是查「最近 ${QUERY} 条」只问一个分片。`
  } else if (d.scheme === "range") {
    note = `热度和 ID 无关时，按范围切也挺匀，最忙的是平均的 ${sig(th.busiest / fair, 2)} 倍。查连续 ${QUERY} 条只问 ${sig(th.touched, 2)} 个分片。`
  } else {
    tone = th.busiest > 3 * fair ? "warn" : "good"
    note = `哈希把相邻的 ID 撒到各个分片，负载匀了。可一个键只能在一个分片上：最热的那一个键独占 ${pct(th.hottestKey)} 的请求，分片再多也分不开它。代价在查询：查连续 ${QUERY} 条要问 ${sig(th.touched, 2)} 个分片，每个分片有 1% 的时候慢，这种查询有 ${pct(th.slowQuery)} 的时候变慢。`
  }

  return (
    <Lab
      title="按什么切"
      hint={`${formatCount(KEYS)} 行数据分到几个分片上，请求按 Zipf 热度挑行。切换分片方式和热度跟不跟着 ID 走，拖分片数和访问倾斜。图上是每个分片分到的流量（对数轴，仿真 ${formatCount(REQUESTS)} 次请求）。`}
      onReset={() => setS(INITIAL)}
    >
      <LabStage plain>
        <Plot
          height={220}
          x={{ min: 0, max: d.shards, label: "分片编号" }}
          y={{ min: 5e-4, max: 1, log: true, label: "分到的流量", ticks: [0.001, 0.01, 0.1, 1], format: (v) => pct(v) }}
          series={[
            { points: stair(sim.share), step: true, label: "仿真", color: trace.request },
            { points: stair(th.share), step: true, label: "理论", color: trace.theory, dashed: true },
            { fn: () => fair, label: "平均分 1/S", color: trace.capacity, dashed: true },
          ]}
        />
      </LabStage>
      <LabControls columns={2}>
        <ControlField label="分片方式">
          <Segmented<Scheme> aria-label="分片方式" value={s.scheme} onValueChange={(v) => v && setS((p) => ({ ...p, scheme: v }))} options={SCHEMES} />
        </ControlField>
        <ControlField label="热度">
          <Select aria-label="热度" value={s.heat} onValueChange={(v) => v && setS((p) => ({ ...p, heat: v as Heat }))} options={HEATS} />
        </ControlField>
        <SliderField label="分片数 S" value={s.shards} onChange={(v) => setS((p) => ({ ...p, shards: Math.round(v) }))} min={2} max={64} log format={(v) => `${Math.round(v)} 个`} color={trace.capacity} />
        <SliderField label="访问倾斜 s" value={s.skew} onChange={(v) => setS((p) => ({ ...p, skew: Math.round(v * 20) / 20 }))} min={0.5} max={1.3} step={0.05} format={(v) => v.toFixed(2)} color={trace.request} />
      </LabControls>
      <LabReadouts>
        <VsReadout label="最忙的分片" sim={pct(sim.busiest)} theory={pct(th.busiest)} color={trace.error} note={`平均 ${pct(fair)}`} />
        <Readout label="最热的一个键" value={pct(th.hottestKey)} sub="一个键只能在一个分片上" color={trace.latency} />
        <VsReadout label={`查连续 ${QUERY} 条问几个分片`} sim={sig(sim.touched, 3)} theory={sig(th.touched, 3)} color={trace.request} />
        <Readout label="这种查询变慢" value={pct(th.slowQuery)} sub={`每个分片 ${percent(SLOW)} 的时候慢`} color={trace.latency} />
      </LabReadouts>
      <LabNote tone={tone}>{note}</LabNote>
    </Lab>
  )
}
