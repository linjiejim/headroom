import * as React from "react"
import { ControlField, Lab, LabControls, LabNote, LabReadouts, LabStage, Plot, Segmented, SliderField, VsReadout, formatDuration, percent, trace } from "@/lab"
import { BUDGET, BURN_RULES, INCIDENTS, MINUTES, THRESHOLD_WINDOW, budgetTheory, budgetUsed, detection, detectionTheory, falseAlarmsTheory, pages, simulateMonth, windowRate, type AlertMode, type AlertSettings } from "./alerts"

/*
 * A month of 拾光's errors and the pages two alerting rules would have sent. The plot is the error rate on
 * a log axis, per half hour: the worst 5 minutes in it, and the trailing 1-hour and 6-hour rates; the
 * rule's lines are dashed, every page is a dot (green: an incident, red: a false alarm).
 */

const INITIAL: AlertSettings = { mode: "threshold", threshold: 0.01 }
const MODES: { value: AlertMode; label: string }[] = [
  { value: "threshold", label: "固定阈值" },
  { value: "burn", label: "错误预算燃烧率" },
]
const BUCKET = 30
const Y_MIN = 1e-4
const clampY = (v: number) => Math.min(1, Math.max(Y_MIN, v))
const pct = (v: number) => (v >= 0.01 ? `${+(v * 100).toPrecision(2)}%` : `${+(v * 100).toPrecision(1)}%`)
const delay = (min: number) => (!Number.isFinite(min) ? "没发现" : min < 1 ? "不到 1 分钟" : formatDuration(min * 60, 2))

const month = simulateMonth()
const BUDGET_THEORY = budgetTheory()
const SERIES = (() => {
  const worst: [number, number][] = []
  const hour: [number, number][] = []
  const six: [number, number][] = []
  for (let b = 0; b < MINUTES / BUCKET; b++) {
    let w = 0
    for (let m = b * BUCKET; m < (b + 1) * BUCKET; m++) w = Math.max(w, windowRate(month, m, THRESHOLD_WINDOW))
    const end = (b + 1) * BUCKET - 1
    const x = (end + 1) / 1440
    worst.push([x, clampY(w)])
    hour.push([x, clampY(windowRate(month, end, 60))])
    six.push([x, clampY(windowRate(month, end, 360))])
  }
  return { worst, hour, six }
})()

export function AlertLab() {
  const [s, setS] = React.useState<AlertSettings>(INITIAL)
  const d = React.useDeferredValue(s)
  const list = React.useMemo(() => pages(month, d), [d])
  const falseSim = list.filter((p) => p.incident === null).length
  const falseTh = falseAlarmsTheory(d)
  const a = detection(list, "A")
  const b = detection(list, "B")
  const used = budgetUsed(month)
  const signal = (m: number) => windowRate(month, m, d.mode === "threshold" ? THRESHOLD_WINDOW : 60)

  const lines =
    d.mode === "threshold"
      ? []
      : BURN_RULES.map((r) => ({ y: r.factor * BUDGET, label: `${r.factor}×（${r.long / 60} 小时）`, color: r.id === "fast" ? trace.error : trace.latency }))

  let tone: "bad" | "warn" | "good"
  let note: string
  if (!Number.isFinite(b)) {
    tone = "bad"
    note = `阈值 ${pct(d.threshold)}：${Number.isFinite(a) ? `事故 A ${delay(a)}就报了` : "事故 A 也没报出来"}，可事故 B 的 0.8% 从头到尾没越过这条线。它烧了两天，用掉一个月 ${percent(BUDGET_THEORY.B)} 的错误预算，没有人被叫醒。${falseSim ? `同时还有 ${falseSim} 次误报。` : ""}`
  } else if (d.mode === "threshold") {
    tone = falseSim >= 10 ? "bad" : "warn"
    note = `阈值压到 ${pct(d.threshold)}，事故 B 也能报出来了（${delay(b)}），代价是一个月 ${falseSim} 次误报：几分钟的小抖动也叫人。半夜被叫醒十几次什么事都没有，值班的人就不再看告警了。`
  } else {
    tone = "good"
    note = `只在预算烧得快时叫人：事故 A 烧得极快，${delay(a)}后由 1 小时窗口的规则报出；事故 B 慢，${delay(b)}后由 6 小时窗口的规则报出。几分钟的抖动摊到 1 小时里不到阈值，一个月 ${falseSim} 次误报。`
  }

  return (
    <Lab
      title="一个月的错误，叫醒了谁几次"
      hint={`拾光一个月的错误率，SLO 99.9%。两次事故：A 发版出错，20% 的请求失败 15 分钟；B 一台从库出错，0.8% 持续两天。另外有几十次几分钟的小抖动。换一种告警规则，看谁先被发现、误报几次。`}
      onReset={() => setS(INITIAL)}
    >
      <LabStage plain>
        <Plot
          height={240}
          x={{ min: 0, max: 30, label: "第几天", ticks: [0, 5, 10, 15, 20, 25, 30], format: (v) => `${Math.round(v)}` }}
          y={{ min: Y_MIN, max: 1, log: true, label: "错误率", ticks: [1e-4, 1e-3, 1e-2, 0.1, 1], format: pct }}
          series={
            d.mode === "threshold"
              ? [
                  { points: SERIES.worst, label: "最近 5 分钟（每半小时里最糟的）", color: trace.request, width: 1 },
                  { fn: () => d.threshold, label: `阈值 ${pct(d.threshold)}`, color: trace.error, dashed: true },
                ]
              : [
                  { points: SERIES.hour, label: "最近 1 小时", color: trace.request, width: 1 },
                  { points: SERIES.six, label: "最近 6 小时", color: trace.capacity },
                ]
          }
          lines={[...lines, ...INCIDENTS.map((i) => ({ x: i.start / 1440, label: i.id }))]}
          markers={list.map((p) => ({ x: p.at / 1440, y: clampY(signal(p.at)), color: p.incident ? trace.good : trace.error }))}
        />
      </LabStage>
      <LabControls columns={2}>
        <ControlField label="告警规则">
          <Segmented<AlertMode> aria-label="告警规则" value={s.mode} onValueChange={(v) => v && setS((p) => ({ ...p, mode: v }))} options={MODES} />
        </ControlField>
        <SliderField label="最近 5 分钟错误率超过" value={s.threshold} onChange={(v) => setS((p) => ({ ...p, threshold: v }))} min={0.001} max={0.2} log format={pct} color={trace.error} disabled={s.mode !== "threshold"} />
      </LabControls>
      <LabReadouts>
        <VsReadout label="事故 A 多久被发现" sim={delay(a)} theory={delay(detectionTheory(d, "A"))} color={trace.error} />
        <VsReadout label="事故 B 多久被发现" sim={delay(b)} theory={delay(detectionTheory(d, "B"))} color={trace.latency} />
        <VsReadout label="一个月误报" sim={`${falseSim} 次`} theory={`${falseTh} 次`} color={falseSim >= 10 ? trace.error : undefined} note="理论不算随机波动" />
        <VsReadout label="错误预算用掉" sim={percent(used)} theory={percent(BUDGET_THEORY.used)} note={`A ${percent(BUDGET_THEORY.A)}，B ${percent(BUDGET_THEORY.B)}，抖动 ${percent(BUDGET_THEORY.blips)}`} />
      </LabReadouts>
      <LabNote tone={tone}>{note}</LabNote>
    </Lab>
  )
}
