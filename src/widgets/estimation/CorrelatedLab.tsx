import * as React from "react"
import { ControlField, Lab, LabControls, LabNote, LabReadouts, LabStage, Plot, Readout, Segmented, SliderField, VsReadout, percent, trace } from "@/lab"
import { YEAR_MINUTES, YEAR_SECONDS, availability, availabilityOf, downtime, eventSlots, replicaSeed, share } from "./slots"

/*
 * Correlated failures, as an explicit model the formula and the simulation share. A year in minute
 * slots; u = 1 − a. In every slot, first a common-cause event (same rack, same bad deploy, same expired
 * certificate) with probability βu takes every replica down; otherwise each replica fails on its own
 * with probability (1 − β)u. The system is down when the event happens or all n fail on their own:
 *   U = βu + (1 − βu) · ((1 − β)u)^n
 */

export const MAX_N = 6
const SEED = 16

export function correlatedTheory(n: number, a: number, beta: number) {
  const u = 1 - a
  const common = beta * u
  const U = common + (1 - common) * ((1 - beta) * u) ** n
  return { U, floor: common, independent: u ** n, commonShare: U > 0 ? common / U : 0 }
}

/**
 * Down minutes in one simulated year for n = 1 … MAX_N, from the same streams: replica i fails at the
 * same minutes whatever n is, so adding a replica only ever removes down minutes.
 */
export function simulateCorrelated(a: number, beta: number, seed = SEED) {
  const u = 1 - a
  const commonSlots = eventSlots(beta * u, YEAR_MINUTES, replicaSeed(seed, 9, 0))
  const common = new Uint8Array(YEAR_MINUTES)
  for (const s of commonSlots) common[s] = 1
  const cnt = new Uint8Array(YEAR_MINUTES)
  const down: number[] = []
  for (let i = 1; i <= MAX_N; i++) {
    const own = eventSlots((1 - beta) * u, YEAR_MINUTES, replicaSeed(seed, 0, i))
    let allOwn = 0
    for (let e = 0; e < own.length; e++) {
      const s = own[e]
      // replicas 1 … i each add at most one per minute, so i means all of them are down on their own
      if (++cnt[s] === i && !common[s]) allOwn++
    }
    down.push(commonSlots.length + allOwn)
  }
  return { down, commonMinutes: commonSlots.length }
}

type Place = "rack" | "racks" | "zones"
/** Illustrative shares of failures that hit every replica at once. Real ones come from your own incident history. */
const PLACES: Record<Place, { label: string; beta: number }> = {
  rack: { label: "同一机架", beta: 0.3 },
  racks: { label: "跨机架", beta: 0.1 },
  zones: { label: "跨可用区", beta: 0.03 },
}

const shortDuration = (s: number) => (s >= 86_400 * 0.999 && s < 86_400 * 2 ? `${Number((s / 86_400).toPrecision(2))} 天` : downtime(s))
const INITIAL = { n: 3, nines: 2, beta: 0.1 }

/**
 * Replicas, their availability and the share of failures they suffer together: downtime per year against
 * the number of replicas, with independence's promise below it and the common-cause floor βu.
 */
export function CorrelatedLab() {
  const [n, setN] = React.useState(INITIAL.n)
  const [nines, setNines] = React.useState(INITIAL.nines)
  const [beta, setBeta] = React.useState(INITIAL.beta)
  const a = 1 - 10 ** -nines
  const u = 1 - a
  const run = React.useMemo(() => simulateCorrelated(a, beta), [a, beta])
  const theory = correlatedTheory(n, a, beta)
  const ns = Array.from({ length: MAX_N }, (_, i) => i + 1)
  const place = (Object.keys(PLACES) as Place[]).find((k) => Math.abs(PLACES[k].beta - beta) < 1e-9) ?? ""
  const simDown = run.down[n - 1]
  const expected = theory.U * YEAR_MINUTES

  const reset = () => {
    setN(INITIAL.n)
    setNines(INITIAL.nines)
    setBeta(INITIAL.beta)
  }

  let tone: "good" | "warn" | "bad" | "neutral" = "neutral"
  let note: string
  if (n === 1) {
    note = "只有一台：一起坏和自己坏没有区别，坏了就是停。加一台看看 β 怎么吃掉第二台的作用。"
  } else if (beta === 0) {
    tone = "good"
    note = `β 为 0：副本各坏各的，每多一台，不可用再乘以 ${share(u)}。现实里几乎不会这样。`
  } else {
    tone = "warn"
    note = `地板是 βu = ${share(theory.floor)}，一年 ${downtime(theory.floor * YEAR_SECONDS)}。现在 ${n} 个副本一年停 ${downtime(theory.U * YEAR_SECONDS)}，其中 ${percent(theory.commonShare, theory.commonShare > 0.99 && theory.commonShare < 1 ? 1 : 0)} 是一起坏的。再加副本也低不过这条线，要降 β（拆开故障域、灰度发布）或者降 u。`
  }
  if (expected < 30) note += expected * 60 < 1e-3 ? `一年预期停机不到 1 毫秒，仿真的一年里多半一次也碰不上。` : `一年预期只停 ${downtime(expected * 60)}，仿真里碰上几次全凭运气。`

  return (
    <Lab
      title="一起坏的副本"
      hint="拖副本数和 β（一起坏的故障占多少）。红虚线是这个模型的公式，灰虚线是假设各坏各的会得到的结果，圆点是仿真一年（每分钟一格）。"
      onReset={reset}
    >
      <LabStage plain>
        <Plot
          height={230}
          x={{ min: 1, max: MAX_N, label: "副本数", ticks: ns, format: (v) => `${Math.round(v)} 台` }}
          y={{ min: 1, max: 1e6, log: true, label: "每年停机", ticks: [1, 60, 3600, 86_400], format: shortDuration }}
          series={[
            { points: ns.map((k) => [k, (1 - a) ** k * YEAR_SECONDS] as [number, number]), label: "各坏各的（理论）", color: trace.theory, dashed: true },
            { points: ns.map((k) => [k, correlatedTheory(k, a, beta).U * YEAR_SECONDS] as [number, number]), label: "有一起坏的（理论）", color: trace.error, dashed: true },
          ]}
          markers={ns
            .filter((k) => run.down[k - 1] > 0)
            .map((k) => ({ x: k, y: run.down[k - 1] * 60, color: trace.error, label: k === n ? `仿真 ${downtime(run.down[k - 1] * 60)}` : undefined }))}
          lines={[...(beta > 0 ? [{ y: theory.floor * YEAR_SECONDS, label: "地板 βu", color: trace.capacity }] : []), { x: n }]}
        />
      </LabStage>
      <LabControls columns={3}>
        <SliderField label="副本数 n" value={n} onChange={setN} min={1} max={MAX_N} step={1} format={(v) => `${v} 台`} color={trace.good} />
        <SliderField label="每台的可用性 a" value={nines} onChange={setNines} min={2} max={4} step={0.1} format={(v) => availability(1 - 10 ** -v)} />
        <SliderField label="一起坏的占多少 β" value={beta} onChange={setBeta} min={0} max={1} step={0.01} format={(v) => percent(v)} color={trace.error} />
        <ControlField label="副本放在哪（β 取示意值 30%、10%、3%）" className="col-span-full">
          <Segmented<Place | "">
            aria-label="副本放在哪"
            value={place}
            onValueChange={(v) => v && setBeta(PLACES[v].beta)}
            options={(Object.keys(PLACES) as Place[]).map((k) => ({ value: k, label: PLACES[k].label }))}
          />
        </ControlField>
      </LabControls>
      <LabReadouts>
        <VsReadout label="可用性" sim={availability(1 - simDown / YEAR_MINUTES)} theory={availabilityOf(theory.U)} color={trace.good} />
        <VsReadout label="一年停机" sim={downtime(simDown * 60)} theory={downtime(theory.U * YEAR_SECONDS)} color={trace.error} />
        <Readout label="各坏各的话" value={availabilityOf(theory.independent)} sub={`一年停 ${downtime(theory.independent * YEAR_SECONDS)}`} />
      </LabReadouts>
      <LabNote tone={tone}>{note}</LabNote>
    </Lab>
  )
}
