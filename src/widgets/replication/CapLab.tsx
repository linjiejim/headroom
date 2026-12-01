import * as React from "react"
import { ControlField, FlowMap, Label, Lab, LabControls, LabNote, LabReadouts, LabStage, Plot, Segmented, SliderField, VsReadout, formatSI, sig, trace } from "@/lab"
import { RATE, SHARE_A, capTheory, simulateCap, type Choice } from "./cap"
import { Legend, Replica } from "./parts"

/*
 * Two data centres, five replicas, a cut between them. Choose what the replicas do while the network is cut:
 * refuse writes that can't reach a majority (CP), or take every write locally (AP). Left: the two rooms during the
 * cut and what happened on each side. Right: writes that went wrong against how long the cut lasts, both choices'
 * theory dashed and the current run as a dot. Model: ./cap.ts.
 *
 * Picture, 340 × 172:
 *   机房 A: dashed box x 6–170, y 30–118, replicas at x 38, 88, 138, y 78 (40 × 28)
 *   机房 B: dashed box x 214–334, y 30–118, replicas at x 248, 300, y 78
 *   the link: y 78 from x 170 to 214, a red cross at x 192 while cut
 *   room captions at y 44 (inside the boxes); outcomes at y 140, 158
 */

const INITIAL = { choice: "cp" as Choice, duration: 30, keys: 1000, rtt: 0.03 }
const ms = (s: number) => (s <= 0 ? "0 ms" : formatSI(s, "s"))
const n0 = (v: number) => Math.round(v).toLocaleString("en-US")

function Picture({ choice, errors, conflicts, writesB }: { choice: Choice; errors: number; conflicts: number; writesB: number }) {
  return (
    <FlowMap width={340} height={172} label={choice === "cp" ? `断网期间，机房 B 的 ${errors} 次写全部报错` : `断网期间两边照常写，${conflicts} 个键两边的值不一样`}>
      <rect x={6} y={30} width={164} height={88} rx={8} strokeDasharray="4 4" stroke="var(--muted-foreground)" />
      <rect x={214} y={30} width={120} height={88} rx={8} strokeDasharray="4 4" stroke="var(--muted-foreground)" />
      <Label x={14} y={22} anchor="start" size={12} muted>{`机房 A · ${Math.round(SHARE_A * 100)}% 的写`}</Label>
      <Label x={222} y={22} anchor="start" size={12} muted>{`机房 B · ${Math.round((1 - SHARE_A) * 100)}% 的写`}</Label>
      {[38, 88, 138].map((x) => (
        <Replica key={x} x={x} y={74} w={40} h={28} label="副本" />
      ))}
      {[248, 300].map((x) => (
        <Replica key={x} x={x} y={74} w={40} h={28} label="副本" dim={choice === "cp"} />
      ))}
      <path d="M170 74H214" />
      <path d="M186 68L198 80M198 68L186 80" stroke={trace.error} strokeWidth={2} />
      <Label x={192} y={100} size={12} color={trace.error}>
        断了
      </Label>
      <Label x={88} y={110} size={12} muted>
        3 台，够多数
      </Label>
      <Label x={274} y={110} size={12} muted>
        2 台，不够
      </Label>
      {choice === "cp" ? (
        <>
          <Label x={88} y={142} size={12} color={trace.good}>
            照常写
          </Label>
          <Label x={274} y={142} size={12} color={trace.error}>
            {`${n0(errors)} 次写全部报错`}
          </Label>
          <Label x={170} y={164} size={12} muted>
            数据没有分叉，B 这边的用户却用不了
          </Label>
        </>
      ) : (
        <>
          <Label x={88} y={142} size={12} color={trace.good}>
            照常写
          </Label>
          <Label x={274} y={142} size={12} color={trace.good}>
            {`照常写 ${n0(writesB)} 次`}
          </Label>
          <Label x={170} y={164} size={12} color={trace.error}>
            {`${n0(conflicts)} 个键两边的值不一样，合并时要丢掉一边`}
          </Label>
        </>
      )}
    </FlowMap>
  )
}

export function CapLab() {
  const [choice, setChoice] = React.useState<Choice>(INITIAL.choice)
  const [duration, setDuration] = React.useState(INITIAL.duration)
  const [keys, setKeys] = React.useState(INITIAL.keys)
  const [rtt, setRtt] = React.useState(INITIAL.rtt)
  const reset = () => {
    setChoice(INITIAL.choice)
    setDuration(INITIAL.duration)
    setKeys(INITIAL.keys)
    setRtt(INITIAL.rtt)
  }
  const run = React.useMemo(() => simulateCap(choice, duration, rtt, keys), [choice, duration, rtt, keys])
  const theory = capTheory(choice, duration, rtt, keys)
  const cp = capTheory("cp", duration, rtt, keys)
  const ap = capTheory("ap", duration, rtt, keys)
  const writesB = run.writes.filter((w) => w.side === "B" && w.at >= 2 && w.at < 2 + duration).length
  const bad = choice === "cp" ? run.errors : run.conflicts

  const note =
    choice === "cp"
      ? `断网的 ${sig(duration, 2)} 秒里，机房 B 只连得上 2 台，凑不够 5 台里的 3 台，它的 ${n0(run.errors)} 次写全部超时报错；机房 A 照常写。没断网的时候也要付钱：B 的每次写都要等一个跨机房的确认，${ms(rtt)}。`
      : `两边都照常写，没有一个用户看到报错。可同一个键在两边各写了一次的有 ${n0(run.conflicts)} 个：网络恢复后按时间戳只能留一个值，另一边以为成功了的写被悄悄覆盖。写入越集中在少数几个键上，冲突越多。`

  return (
    <Lab title="网络断了，答还是不答" hint="选断网时副本怎么做，拖断网的时长和写入集中在多少个键上。最后一个滑块是没断网时的事：跨机房往返多久。" onReset={reset}>
      <LabStage>
        <div className="grid items-center gap-x-6 gap-y-4 @xl:grid-cols-[auto_minmax(0,1fr)]">
          <div>
            <Picture choice={choice} errors={run.errors} conflicts={run.conflicts} writesB={writesB} />
            <Legend
              items={[
                { label: "报错的写（拒绝）", color: trace.error },
                { label: "被悄悄覆盖的写（照答）", color: trace.third },
              ]}
            />
          </div>
          <Plot
            height={220}
            x={{ min: 1, max: 120, log: true, label: "断网多久 (s)", ticks: [1, 10, 100], format: (v) => sig(v, 2) }}
            y={{ min: 1, max: 10000, log: true, label: "出问题的写 (次)", ticks: [1, 10, 100, 1000, 10000], format: (v) => (v >= 10000 ? "1 万" : sig(v, 1)) }}
            series={[
              { fn: (t) => capTheory("cp", t, rtt, keys).errors, label: "理论·拒绝：报错", color: trace.error, dashed: true },
              { fn: (t) => Math.max(1e-3, capTheory("ap", t, rtt, keys).conflicts), label: "理论·照答：被覆盖", color: trace.third, dashed: true },
            ]}
            markers={bad > 0 ? [{ x: duration, y: Math.max(1, bad), color: choice === "cp" ? trace.error : trace.third, label: `仿真 ${n0(bad)}` }] : []}
          />
        </div>
      </LabStage>
      <LabControls>
        <ControlField label="断网时">
          <Segmented<Choice>
            value={choice}
            onValueChange={setChoice}
            aria-label="断网时"
            options={[
              { value: "cp", label: "拒绝，保一致" },
              { value: "ap", label: "照答，保可用" },
            ]}
          />
        </ControlField>
        <SliderField label="断网多久" value={duration} onChange={setDuration} min={1} max={120} log unit="s" color={trace.error} />
        <SliderField label="写入分散在多少个键上" value={keys} onChange={(v) => setKeys(Math.round(v))} min={10} max={100000} log format={(v) => `${n0(v)} 个`} color={trace.request} />
        <SliderField label="跨机房往返（没断网时）" value={rtt} onChange={setRtt} min={0.001} max={0.1} log unit="s" color={trace.latency} />
      </LabControls>
      <LabReadouts>
        <VsReadout label="断网期间报错的写" sim={`${n0(run.errors)} 次`} theory={`${n0(theory.errors)} 次`} color={trace.error} note={`拒绝时 ${n0(cp.errors)} 次 · 每秒 ${RATE * (1 - SHARE_A)} 次 × 时长`} />
        <VsReadout label="被悄悄覆盖的写" sim={`${n0(run.conflicts)} 次`} theory={`${n0(theory.conflicts)} 次`} color={trace.third} note={`照答时 ${n0(ap.conflicts)} 次 · 两边写了同一个键`} />
        <VsReadout label="没断网时，机房 B 写一次要等" sim={ms(run.latencyB)} theory={ms(theory.latencyB)} color={trace.latency} note={choice === "cp" ? `机房 A ${ms(run.latencyA)}：多数就在本地` : "本地写完就算，对面稍后才看到"} />
      </LabReadouts>
      <LabNote tone={choice === "cp" ? "warn" : run.conflicts > 0 ? "bad" : "warn"}>{note}</LabNote>
    </Lab>
  )
}
