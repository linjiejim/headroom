import * as React from "react"
import { Lab, LabControls, LabNote, LabReadouts, LabStage, Readout, SliderField, SwitchField, formatCount, formatSI, percent, trace } from "@/lab"
import { HBars, type BarRow } from "./HBars"

/*
 * A latency budget: how many of each operation one request does, and what they add up to.
 * Unit costs are the reference page's orders of magnitude (src/reference/reference.mdx):
 * memory 100 ns, SSD random 4 KB read 100 μs, a round trip inside one data centre 0.5 ms,
 * Beijing–Shanghai 30 ms, China–US west coast 150 ms. Everything runs one after another,
 * unless the data-centre queries are sent in parallel: then they cost about one round trip.
 * The log chart shows how far apart the items are; the linear bar under it shows who eats the budget.
 */

const BUDGET = 0.1
export const ITEMS = [
  { key: "mem", label: "读内存", unit: 100e-9, color: trace.second },
  { key: "ssd", label: "SSD 随机读", unit: 100e-6, color: trace.fourth },
  { key: "dc", label: "同机房往返", unit: 0.5e-3, color: trace.request },
  { key: "city", label: "跨城往返", unit: 30e-3, color: trace.third },
  { key: "ocean", label: "跨洲往返", unit: 150e-3, color: trace.latency },
] as const
type Key = (typeof ITEMS)[number]["key"]
export const INITIAL: Record<Key, number> = { mem: 10_000, ssd: 20, dc: 21, city: 0, ocean: 0 }

/** 0.5 ms reads as "0.5 ms" (the way the reference table writes it), 100 μs as "100 μs". */
export function time(s: number): string {
  if (s <= 0) return "0"
  if (s > 1e-4 && s < 1e-3) return `${Number((s * 1000).toPrecision(2))} ms`
  return formatSI(s, "s")
}

const TICKS = [1e-7, 1e-6, 1e-5, 1e-4, 1e-3, 1e-2, 1e-1, 1]
const tick = (v: number) => formatSI(v, "s")
/** The linear bar's axis: twice the budget, fixed. */
const LINEAR_MAX = 2 * BUDGET

export function BudgetLab() {
  const [count, setCount] = React.useState<Record<Key, number>>(INITIAL)
  const [parallel, setParallel] = React.useState(false)
  const set = (k: Key) => (v: number) => setCount((c) => ({ ...c, [k]: Math.round(v) }))
  const reset = () => {
    setCount(INITIAL)
    setParallel(false)
  }

  const cost = ITEMS.map((it) => {
    const n = count[it.key]
    const t = it.key === "dc" && parallel ? (n > 0 ? it.unit : 0) : n * it.unit
    return { ...it, n, t }
  })
  const total = cost.reduce((a, c) => a + c.t, 0)
  const top = cost.reduce((a, c) => (c.t > a.t ? c : a), cost[0])
  const roundTrips = (parallel ? Math.min(1, count.dc) : count.dc) + count.city + count.ocean
  const over = total > BUDGET

  const rows: BarRow[] = [
    ...cost.map((c) => ({ key: c.key, label: c.label, dot: c.color, segments: c.t > 0 ? [{ start: 1e-7, end: c.t, color: c.color }] : [], value: time(c.t), muted: c.t === 0 })),
    { key: "total", label: "合计", segments: [{ start: 1e-7, end: total, color: over ? trace.error : trace.good }], value: time(total), strong: true },
  ]
  let at = 0
  const stack: BarRow = {
    key: "stack",
    label: "合计（线性）",
    segments: cost
      .filter((c) => c.t > 0)
      .map((c) => {
        const seg = { start: at, end: at + c.t, color: c.color }
        at += c.t
        return seg
      }),
    value: time(total),
    strong: true,
  }

  const share = total > 0 ? top.t / total : 0
  const tone = over ? "bad" : total > 0.8 * BUDGET ? "warn" : "good"
  const note = (() => {
    if (over && top.key === "ocean") return `一次跨洲往返 150 ms 就超出了 100 ms 的预算，别的项都优化到零也救不回来：只能少跨洲，把数据或服务放到用户这一边。`
    if (over && top.key === "city") return `${count.city} 次跨城往返占了 ${percent(share)}。顺序跨城调用要么合并成一次，要么把要用的数据复制到本地。`
    if (over && top.key === "dc") return `${count.dc} 次顺序的同机房往返就用掉了 ${time(top.t)}。合成一次批量查询，或者并行发出（打开开关试试）。`
    if (over) return `合计 ${time(total)}，超出预算 ${time(total - BUDGET)}。最大的一项是${top.label}，占 ${percent(share)}。`
    if (top.key === "dc" && !parallel && count.dc > 1) return `合计 ${time(total)}，在预算内。大头是 ${count.dc} 次顺序的同机房往返（${percent(share)}）：数据库换到另一个城市，每次就要 30 ms。`
    return `合计 ${time(total)}，在预算内，还剩 ${time(BUDGET - total)}。最大的一项是${top.label}，占 ${percent(share)}。`
  })()

  return (
    <Lab title="一个请求的延迟预算" hint="拖动每种操作做几次，看合计离 100 ms 的预算还有多远。上图是对数轴，看各项差几个数量级；下面的线性条看谁吃掉了预算。" onReset={reset}>
      <LabStage>
        <HBars
          rows={rows}
          axis={{ min: 1e-7, max: 1, log: true, ticks: TICKS, narrowTicks: [1e-6, 1e-3, 1], format: tick, label: "耗时（对数轴）" }}
          lines={[{ x: BUDGET, label: "预算 100 ms", color: trace.capacity }]}
          ariaLabel={`各项耗时：${cost.map((c) => `${c.label} ${time(c.t)}`).join("，")}，合计 ${time(total)}`}
        />
        <div className="mt-3">
          <HBars
            rows={[stack]}
            axis={{ min: 0, max: LINEAR_MAX, ticks: [0, 0.05, 0.1, 0.15, 0.2], narrowTicks: [0, 0.1, 0.2], format: (v) => `${Math.round(v * 1000)} ms`, label: total > LINEAR_MAX ? `线性轴，超过 200 ms 的部分画不下` : "线性轴" }}
            lines={[{ x: BUDGET, label: "预算", color: trace.capacity }]}
            ariaLabel={`线性的合计条：${time(total)}，预算 100 ms`}
          />
        </div>
      </LabStage>
      <LabControls>
        <SliderField label="读内存（每次 100 ns）" value={count.mem} onChange={set("mem")} min={1} max={1_000_000} log format={(v) => formatCount(v, "次")} color={trace.second} />
        <SliderField label="SSD 随机读（每次 100 μs）" value={count.ssd} onChange={set("ssd")} min={1} max={10_000} log format={(v) => formatCount(v, "次")} color={trace.fourth} />
        <SliderField label="同机房往返（每次 0.5 ms）" value={count.dc} onChange={set("dc")} min={0} max={100} step={1} format={(v) => `${v} 次`} color={trace.request} />
        <SwitchField label="同机房的查询并行发出" hint="一起发出去，只等最慢的一个：约一次往返" checked={parallel} onChange={setParallel} />
        <SliderField label="跨城往返（每次 30 ms）" value={count.city} onChange={set("city")} min={0} max={5} step={1} format={(v) => `${v} 次`} color={trace.third} />
        <SliderField label="跨洲往返（每次 150 ms）" value={count.ocean} onChange={set("ocean")} min={0} max={3} step={1} format={(v) => `${v} 次`} color={trace.latency} />
      </LabControls>
      <LabReadouts>
        <Readout label="合计" value={time(total)} color={over ? trace.error : trace.good} sub={over ? `超出预算 ${time(total - BUDGET)}` : `预算还剩 ${time(BUDGET - total)}`} />
        <Readout label="最大的一项" value={total > 0 ? top.label : "无"} color={top.color} sub={`占 ${percent(share)}`} />
        <Readout label="要等的网络往返" value={`${roundTrips} 次`} sub="一次接一次" />
      </LabReadouts>
      <LabNote tone={tone}>{note}</LabNote>
    </Lab>
  )
}
