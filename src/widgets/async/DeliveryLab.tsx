import * as React from "react"
import { ControlField, FlowMap, Label, Lab, LabControls, LabNote, LabReadouts, LabStage, Readout, Select, SliderField, VsReadout, formatCount, trace } from "@/lab"
import { CRASH_AT, MESSAGES, MODES, STRIP, deliveryTheory, simulateDelivery, stripFates, type DeliverySettings, type Fate, type Mode } from "./delivery"

/*
 * When to commit the consumer's position, against what a crash costs. The strip is one crash: 24 messages,
 * the batch the crash falls in bracketed, the committed position, and how each message ended up. The readouts
 * are a million messages simulated (./delivery.ts) beside crashes × N/2.
 *
 * Strip, 340 × 150: cells 11 wide on a 13 pitch from x 14 (message i at 14 + 13i), y 52 … 66; the batch
 * bracket on y 40 with its words on y 30; the crash mark between two cells at y 76 … 84 with "崩溃" on y 98;
 * the committed position a purple line from y 44 to 72 with its words on y 116; a legend on y 140.
 */

const INITIAL: DeliverySettings = { mode: "after", batch: 10, crash: 1e-4 }
const X0 = 14
const PITCH = 13
const CELL = 11
const cellX = (i: number) => X0 + i * PITCH
const FATE: Record<Fate, { label: string; color: string; hollow?: boolean; dashed?: boolean }> = {
  once: { label: "处理一次", color: trace.request },
  twice: { label: "处理两次", color: trace.latency },
  lost: { label: "丢了", color: trace.error, hollow: true },
  skipped: { label: "去重跳过", color: trace.good, dashed: true },
}
const every = (p: number) => `每 ${formatCount(Math.round(1 / p))} 步一次`

function Strip({ mode, batch }: { mode: Mode; batch: number }) {
  const { fates, batchStart, batchEnd } = stripFates(mode, batch)
  const commitAt = mode === "first" ? batchEnd : batchStart
  const crashX = cellX(CRASH_AT) - (PITCH - CELL) / 2
  const commitX = commitAt >= STRIP ? cellX(STRIP - 1) + CELL + 1 : cellX(commitAt) - (PITCH - CELL) / 2
  const used = [...new Set(fates)]
  return (
    <FlowMap width={340} height={150} label={`消费者在第 ${CRASH_AT + 1} 条消息前崩溃：${fates.filter((f) => f === "lost").length} 条丢了，${fates.filter((f) => f === "twice").length} 条处理了两次`}>
      <path d={`M${cellX(batchStart)} 40H${cellX(batchEnd - 1) + CELL}M${cellX(batchStart)} 36V44M${cellX(batchEnd - 1) + CELL} 36V44`} stroke="var(--muted-foreground)" strokeWidth={1.2} />
      <Label x={(cellX(batchStart) + cellX(batchEnd - 1) + CELL) / 2} y={30} size={12} muted>
        {batch > STRIP ? `这一批的一部分（一批 ${Math.round(batch)} 条）` : `崩溃所在的这一批（${Math.round(batch)} 条）`}
      </Label>
      {fates.map((f, i) => {
        const st = FATE[f]
        return <rect key={i} x={cellX(i)} y={52} width={CELL} height={14} rx={2} fill={st.hollow ? "var(--background)" : st.color} stroke={st.hollow || st.dashed ? st.color : "none"} strokeWidth={1.4} strokeDasharray={st.dashed ? "2 2" : undefined} fillOpacity={st.dashed ? 0.25 : 1} />
      })}
      <path d={`M${crashX - 4} 76L${crashX + 4} 84M${crashX + 4} 76L${crashX - 4} 84`} stroke={trace.error} strokeWidth={1.8} />
      <Label x={crashX} y={98} size={12} color={trace.error} weight={600}>
        崩溃
      </Label>
      <path d={`M${commitX} 44V72`} stroke={trace.capacity} strokeWidth={2} />
      <Label x={Math.min(300, Math.max(40, commitX))} y={116} size={12} color={trace.capacity}>
        {mode === "first" ? "已提交（处理之前就提交了）" : "已提交的位置：重启后从这里读"}
      </Label>
      {used.map((f, j) => {
        const st = FATE[f]
        const x = 14 + j * 82
        return (
          <g key={f}>
            <rect x={x} y={132} width={10} height={10} rx={2} fill={st.hollow ? "var(--background)" : st.color} stroke={st.hollow || st.dashed ? st.color : "none"} strokeWidth={1.4} strokeDasharray={st.dashed ? "2 2" : undefined} fillOpacity={st.dashed ? 0.25 : 1} />
            <Label x={x + 15} y={141} anchor="start" size={12} muted>
              {st.label}
            </Label>
          </g>
        )
      })}
    </FlowMap>
  )
}

export function DeliveryLab() {
  const [s, setS] = React.useState<DeliverySettings>(INITIAL)
  const d = React.useDeferredValue(s)
  const sim = React.useMemo(() => simulateDelivery(d), [d])
  const th = deliveryTheory(d)

  let tone: "neutral" | "good" | "warn" | "bad" = "neutral"
  let note: string
  if (d.mode === "first") {
    tone = "bad"
    note = `先把位置提交了再处理：崩溃时这一批里还没处理的消息，重启后不会再读到，就这样丢了。一百万条里崩了 ${sim.crashes} 次，丢了 ${formatCount(sim.lost)} 条，每次平均一批的一半。这是「至多一次」：不重，但会丢。`
  } else if (d.mode === "after") {
    tone = "warn"
    note = `处理完一批才提交：崩溃时这一批里已经处理过的，重启后从上次提交的位置再读一遍，又处理一次。一条不丢，可 ${formatCount(sim.duplicates)} 条处理了两遍，每次崩溃平均一批的一半。这是「至少一次」：扣款、发短信这类事会做两次。`
  } else {
    tone = "good"
    note = `还是至少一次的读法，但消费者记住处理过的消息 ID，重读到的 ${formatCount(sim.deduped)} 条直接跳过：效果上恰好一次。代价是要存 ID、每条都查一次；ID 要存多久，下一课讲。`
  }

  return (
    <Lab
      title="消费者崩了之后"
      hint={`消费者按批读消息，每批提交一次读到的位置，任何一步之前都可能崩溃，重启后从上次提交的位置接着读。切换确认的时机，拖每批多少条和崩溃的频率。读数是 ${formatCount(MESSAGES)} 条消息的仿真。`}
      onReset={() => setS(INITIAL)}
    >
      <LabStage>
        <Strip mode={s.mode} batch={s.batch} />
      </LabStage>
      <LabControls columns={2}>
        <ControlField label="什么时候提交位置" className="col-span-full">
          <Select aria-label="什么时候提交位置" value={s.mode} onValueChange={(v) => v && setS((p) => ({ ...p, mode: v as Mode }))} options={MODES} />
        </ControlField>
        <SliderField label="每处理多少条提交一次" value={s.batch} onChange={(v) => setS((p) => ({ ...p, batch: Math.round(v) }))} min={1} max={1000} log format={(v) => `${Math.round(v)} 条`} color={trace.capacity} />
        <SliderField label="崩溃的频率" value={s.crash} onChange={(v) => setS((p) => ({ ...p, crash: v }))} min={1e-6} max={1e-3} log format={every} color={trace.error} />
      </LabControls>
      <LabReadouts>
        <VsReadout label="崩溃" sim={`${sim.crashes} 次`} theory={`${formatCount(th.crashes)} 次`} color={trace.error} />
        <VsReadout label="丢掉的消息" sim={formatCount(sim.lost)} theory={formatCount(th.lost)} color={trace.error} />
        <VsReadout label="处理了两遍的" sim={formatCount(sim.duplicates)} theory={formatCount(th.duplicates)} color={trace.latency} />
        <Readout label="去重挡掉的" value={formatCount(sim.deduped)} sub={d.mode === "dedupe" ? "重读到、被认出来跳过的" : "没开去重"} color={trace.good} />
      </LabReadouts>
      <LabNote tone={tone}>{note}</LabNote>
    </Lab>
  )
}
