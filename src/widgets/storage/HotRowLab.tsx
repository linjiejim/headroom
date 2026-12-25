import * as React from "react"
import { ControlField, Lab, LabControls, LabNote, LabReadouts, LabStage, Plot, Segmented, SliderField, VsReadout, fixed, formatDuration, percent, trace } from "@/lab"
import { hotTheory, simulateHotRow, type HotMode } from "./isolation"

/*
 * Many transactions on one row: read it, commit a new value g later. The plot is how many changes a second are still
 * there afterwards, against how many come in; the dots are the simulation at a few rates and at the slider's.
 * Theory and simulation: ./isolation.ts.
 */

const INITIAL = { mode: "rc" as HotMode, rate: 20, gap: 0.02 }
const MODES: { value: HotMode; label: string }[] = [
  { value: "rc", label: "读已提交" },
  { value: "si", label: "快照加重试" },
  { value: "lock", label: "先锁住再读" },
]
const COLOR: Record<HotMode, string> = { rc: trace.error, si: trace.second, lock: trace.capacity }
const DOTS = [5, 10, 20, 30, 40]
/** Rates the simulation settles at: the retries only thin out below about nine tenths of the row's limit. */
const MAX_RHO = 0.9

export function HotRowLab() {
  const [mode, setMode] = React.useState<HotMode>(INITIAL.mode)
  const [rate, setRate] = React.useState(INITIAL.rate)
  const [gap, setGap] = React.useState(INITIAL.gap)
  const d = React.useDeferredValue({ mode, rate, gap })
  const sim = React.useMemo(() => simulateHotRow(d.mode, d.rate, d.gap), [d.mode, d.rate, d.gap])
  const th = hotTheory(d.mode, d.rate, d.gap)
  const dots = React.useMemo(
    () => DOTS.filter((r) => r * d.gap <= MAX_RHO && r !== d.rate).map((r) => ({ x: r, y: d.mode === "rc" ? r * (1 - simulateHotRow("rc", r, d.gap, 8000).lost) : r, color: COLOR[d.mode] })),
    [d.mode, d.gap, d.rate],
  )
  const kept = d.rate * (1 - sim.lost)
  const limit = 1 / d.gap
  const tone = d.mode === "rc" ? (th.lost > 0.02 ? "bad" : "warn") : th.rho > 0.7 ? "warn" : "good"
  const note =
    d.mode === "rc"
      ? `每笔从读到写回隔 ${formatDuration(d.gap)}。这段时间里只要有别人也读了这一行，它的改动就会被盖掉：每秒来 ${d.rate} 笔，留下的只有约 ${fixed(kept, 1)} 笔，全都报了成功。`
      : d.mode === "si"
        ? `一笔都不丢。代价是重做：平均每笔要做 ${fixed(sim.runs, 2)} 遍。这一行每秒最多做成 ${Math.round(limit)} 笔，越接近它，重做的次数涨得越快。`
        : `一笔都不丢，也不用重做。代价是排队：平均每笔先等 ${formatDuration(sim.wait)} 才拿到锁。这一行每秒最多过 ${Math.round(limit)} 笔。`

  return (
    <Lab
      title="同一行，越来越多的人来改"
      hint="很多事务都要先读这一行、算好、再写回去。拖每秒来多少笔、从读到写回隔多久，换一种做法，看最后留下几笔。"
      onReset={() => {
        setMode(INITIAL.mode)
        setRate(INITIAL.rate)
        setGap(INITIAL.gap)
      }}
    >
      <LabStage plain>
        <Plot
          height={220}
          x={{ min: 0, max: 45, label: "每秒来几笔", ticks: [0, 10, 20, 30, 40] }}
          y={{ min: 0, max: 45, label: "每秒留下几笔", ticks: [0, 10, 20, 30, 40] }}
          series={[
            { fn: (r) => r, label: "一笔不丢", color: trace.ref },
            { fn: (r) => hotTheory("rc", r, d.gap).kept, label: "读已提交，理论", color: COLOR.rc, dashed: true },
          ]}
          lines={limit <= 45 ? [{ x: limit, label: "这一行的上限" }] : []}
          markers={[...dots, { x: d.rate, y: kept, label: `仿真 ${fixed(kept, 1)}`, color: COLOR[d.mode] }]}
        />
      </LabStage>
      <LabControls columns={2}>
        <ControlField label="怎么改" className="col-span-full">
          <Segmented<HotMode> value={mode} onValueChange={(v) => v && setMode(v)} aria-label="怎么改" options={MODES} />
        </ControlField>
        <SliderField label="每秒来几笔" value={rate} onChange={(v) => setRate(Math.round(v))} min={1} max={36} step={1} format={(v) => `${v} 笔`} color={trace.request} />
        <SliderField label="从读到写回" value={gap} onChange={setGap} min={0.005} max={0.025} step={0.001} format={(v) => `${Math.round(v * 1000)} ms`} color={trace.latency} />
      </LabControls>
      <LabReadouts>
        <VsReadout label="被悄悄盖掉的" sim={percent(sim.lost, 1)} theory={percent(th.lost, 1)} color={trace.error} />
        <VsReadout label="平均每笔做几遍" sim={fixed(sim.runs, 2)} theory={fixed(th.runs, 2)} color={trace.second} />
        <VsReadout label="平均等锁" sim={formatDuration(sim.wait)} theory={formatDuration(th.wait)} color={trace.latency} />
      </LabReadouts>
      <LabNote tone={tone}>{note}</LabNote>
    </Lab>
  )
}
