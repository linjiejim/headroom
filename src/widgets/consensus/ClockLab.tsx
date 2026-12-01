import * as React from "react"
import { Button, ControlField, FlowMap, Label, Lab, LabControls, LabNote, LabReadouts, LabStage, Readout, Segmented, SliderField, VsReadout, formatSI, percent, trace } from "@/lab"
import { HOP, clockTheory, simulateClocks, type ClockRun, type Stamp } from "./clocks"
import { Legend } from "@/widgets/replication/parts"

/*
 * Two app servers write the same key; the store keeps the larger timestamp. Top axis: when each write really
 * happened. Bottom axis: the stamp it carried, which is the order the store goes by. A line joins the two. B's
 * clock is behind, so its lines lean left; where two lines cross, the store gets the order backwards and the later
 * write is thrown away (red). With Lamport clocks the bottom axis is the counter, and the lines stop crossing.
 * Model: ./clocks.ts, on the replicas kernel.
 *
 * Picture, 340 × 172: axes from x 20 to 330. Real time on y 44 (A/B tags above at y 30), stamps on y 124 (values
 * under at y 142). Captions at y 14 and y 164.
 */

const INITIAL = { stamp: "physical" as Stamp, skew: 0.02, lambda: 10 }
const XA = 20
const XB = 330
const YT = 44
const YS = 124
const pct = (v: number) => (v === 0 ? "0%" : v < 0.001 ? "不到 0.1%" : percent(v, v < 0.1 ? 1 : 0))

/** A stretch around the k-th lost write that holds a few writes, as wide as it needs to show the skew. */
function windowOf(run: ClockRun, lambda: number, k: number) {
  const w = Math.min(4, Math.max(6 * run.skew, 5 / lambda))
  const lost = run.writes.filter((x) => !x.kept && x.at > 2)
  const pick = lost.length ? lost[k % lost.length] : run.writes[200 + ((k * 7) % 100)]
  const t0 = pick.at - 0.6 * w
  return { t0, w, writes: run.writes.filter((x) => x.at >= t0 && x.at <= t0 + w) }
}

function Picture({ run, lambda, k }: { run: ClockRun; lambda: number; k: number }) {
  const { t0, w, writes } = windowOf(run, lambda, k)
  const xt = (t: number) => XA + ((t - t0) / w) * (XB - XA)
  // stamps: seconds on the axis (same scale), or Lamport numbers spread evenly in order
  const lamport = run.stamp === "lamport"
  const order = [...writes].sort((a, b) => a.ts - b.ts)
  const xs = (wr: (typeof writes)[number]) => (lamport ? XA + ((order.indexOf(wr) + 0.5) / Math.max(1, order.length)) * (XB - XA) : xt(wr.ts))
  const lost = writes.filter((x) => !x.kept).length
  return (
    <FlowMap width={340} height={172} label={`${writes.length} 次写入，${lost} 次被时间戳更早的写盖住`}>
      <Label x={XA} y={14} anchor="start" size={12} muted>
        真实发生的先后 →
      </Label>
      <path d={`M${XA} ${YT}H${XB}`} stroke="var(--border)" />
      <path d={`M${XA} ${YS}H${XB}`} stroke="var(--border)" />
      {writes.map((x, i) => {
        const c = x.server === 1 ? trace.request : trace.second
        const bad = !x.kept
        const a = xt(x.at)
        const s = Math.max(XA - 4, Math.min(XB + 4, xs(x)))
        // A is a dot, B a square, so the two can be told apart without colour; a letter too where there is room
        const roomy = i === 0 || a - xt(writes[i - 1].at) > 14
        const mark = (cx: number, cy: number, fill: string, stroke = "none") =>
          x.server === 1 ? <circle cx={cx} cy={cy} r={4} fill={fill} stroke={stroke} strokeWidth={1.5} /> : <rect x={cx - 3.8} y={cy - 3.8} width={7.6} height={7.6} rx={1} fill={fill} stroke={stroke} strokeWidth={1.5} />
        return (
          <g key={x.id}>
            <path d={`M${a} ${YT + 4}L${s} ${YS - 4}`} stroke={bad ? trace.error : c} strokeWidth={bad ? 1.8 : 1.2} opacity={bad ? 1 : 0.6} />
            {mark(a, YT, c)}
            {roomy && (
              <Label x={a} y={30} size={12} color={c}>
                {x.server === 1 ? "A" : "B"}
              </Label>
            )}
            {mark(s, YS, bad ? "var(--background)" : c, bad ? trace.error : "none")}
            <Label x={s} y={142} size={12} color={bad ? trace.error : undefined} muted={!bad}>
              {bad ? "丢" : lamport && (i === 0 || Math.abs(s - xs(writes[i - 1])) > 14) ? String(x.ts) : ""}
            </Label>
          </g>
        )
      })}
      <Label x={XA} y={164} anchor="start" size={12} muted>
        {lamport ? "Lamport 序号：存储按它排 →" : `时间戳：存储按它排 →（B 的钟慢 ${formatSI(run.skew, "s")}）`}
      </Label>
    </FlowMap>
  )
}

export function ClockLab() {
  const [stamp, setStamp] = React.useState<Stamp>(INITIAL.stamp)
  const [skew, setSkew] = React.useState(INITIAL.skew)
  const [lambda, setLambda] = React.useState(INITIAL.lambda)
  const [k, setK] = React.useState(0)
  const reset = () => {
    setStamp(INITIAL.stamp)
    setSkew(INITIAL.skew)
    setLambda(INITIAL.lambda)
    setK(0)
  }
  const run = React.useMemo(() => simulateClocks(stamp, skew, lambda), [stamp, skew, lambda])
  const phys = React.useMemo(() => (stamp === "physical" ? run : simulateClocks("physical", skew, lambda)), [stamp, run, skew, lambda])
  const theory = clockTheory(stamp, skew, lambda)

  const note =
    stamp === "physical"
      ? `B 的钟慢 ${formatSI(skew, "s")}。A 刚写完，B 在这 ${formatSI(skew, "s")} 里接着写，B 的时间戳反而更小，存储留下 A 的旧值，B 的写被悄悄扔掉：${pct(theory)} 的写是这样没的，没有任何报错。`
      : `每次写先向存储要一次最新的序号，再加一：只要是在别人写完之后才写的，序号一定更大，钟慢多少都没关系。代价是每次写多一个往返（${formatSI(2 * HOP, "s")}）；剩下 ${pct(theory)} 是两边真的同时在写，谁也没看见谁，只能按规则挑一个。`

  return (
    <Lab title="两台机器，两只钟" hint="拖 B 的时钟偏差和写入速率。上面是写入真实的先后，下面是存储按时间戳排的先后，线交叉的地方就排反了。再切到 Lamport 时钟。" onReset={reset}>
      <LabStage>
        <Picture run={run} lambda={lambda} k={k} />
        <Legend
          items={[
            { label: "A 的写（圆）", color: trace.request },
            { label: "B 的写（方）", color: trace.second },
            { label: "被更早的写盖住", color: trace.error, hollow: true },
          ]}
        />
      </LabStage>
      <LabControls>
        <ControlField label="时间戳用">
          <Segmented<Stamp>
            value={stamp}
            onValueChange={setStamp}
            aria-label="时间戳"
            options={[
              { value: "physical", label: "本机时钟" },
              { value: "lamport", label: "Lamport 时钟" },
            ]}
          />
        </ControlField>
        <SliderField label="B 的时钟慢多少" value={skew} onChange={setSkew} min={0.0001} max={1} log unit="s" color={trace.latency} />
        <SliderField label="写入速率" value={lambda} onChange={setLambda} min={1} max={100} log format={(v) => `每秒 ${v < 10 ? v.toFixed(1) : Math.round(v)} 次`} color={trace.request} />
        <ControlField label="上图">
          <Button variant="secondary" onClick={() => setK((x) => x + 1)}>
            换一段
          </Button>
        </ControlField>
      </LabControls>
      <LabReadouts>
        <VsReadout label="被悄悄丢掉的写" sim={pct(run.lostShare)} theory={pct(theory)} color={trace.error} note={stamp === "physical" ? "理论 ½(1 − e^(−λ·偏差/2))" : "只剩真正同时的写"} />
        <Readout label="用本机时钟时" value={pct(phys.lostShare)} sub="同样的写入、同样的偏差" />
        <Readout label="每次写多花" value={stamp === "lamport" ? formatSI(2 * HOP, "s") : "0"} sub={stamp === "lamport" ? "先读一次最新序号" : "直接盖本机时间"} />
      </LabReadouts>
      <LabNote tone={stamp === "physical" ? (theory > 0.01 ? "bad" : "warn") : "good"}>{note}</LabNote>
    </Lab>
  )
}
