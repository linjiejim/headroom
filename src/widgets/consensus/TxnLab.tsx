import * as React from "react"
import { ControlField, FlowMap, Label, Lab, LabControls, LabNote, LabReadouts, LabStage, Readout, Segmented, SliderField, SwitchField, VsReadout, formatCount, formatDuration, formatSI, trace } from "@/lab"
import { Legend } from "@/widgets/replication/parts"
import { NAMES, simulateTxn, txnTheory, type CrashAt, type Mode, type TxnRun } from "./txn"

/*
 * One order across 订单, 库存 and 支付, as a sequence diagram on its side: a row per node, time to the right, each
 * message a line from when it left to when it arrived. Purple bars are rows locked; the teal band on 库存 (saga) is
 * stock visibly taken for an order not yet settled. A crash of the coordinator cuts the time axis: the zigzag stands
 * for however long it was down. Model: ./txn.ts, on the replicas kernel; round trips of 2 ms, disk writes of 1 ms.
 *
 * Picture, 340 × 172: names at x 4; time from x 52 to 334. Rows: 协调者 y 30, 订单 y 66, 库存 y 102, 支付 y 138.
 * The verdict at y 166.
 */

const RTT = 0.002
const X0 = 52
const X1 = 334
const GAPW = 34
const ROWS = [30, 66, 102, 138]
const INITIAL = { mode: "2pc" as Mode, crashAt: "voted" as CrashAt, recover: 10, fail: false }

function axis(run: TxnRun) {
  const end = run.end + 0.0015
  if (!run.crash) return (t: number) => X0 + (Math.min(t, end) / end) * (X1 - X0)
  const a = run.crash.from
  const b = run.crash.to
  const before = a
  const after = Math.max(1e-6, end - b)
  const room = X1 - X0 - GAPW
  const xa = X0 + room * (before / (before + after))
  return (t: number) => (t <= a ? X0 + (t / a) * (xa - X0) : t < b ? xa + ((t - a) / (b - a)) * GAPW : xa + GAPW + (Math.min(t, end) - b) / after * (X1 - xa - GAPW))
}

function kindOf(p: { t: string; yes?: boolean; commit?: boolean; ok?: boolean; undo?: boolean }) {
  if (p.t === "vote") return p.yes ? trace.second : trace.error
  if (p.t === "decide") return p.commit ? trace.good : trace.error
  if (p.t === "done") return p.ok ? trace.second : trace.error
  if (p.t === "step" && p.undo) return trace.latency
  return trace.request
}

function Picture({ run }: { run: TxnRun }) {
  const x = axis(run)
  const stock = run.mode === "2pc" ? run.locks.filter((l) => l.node === 2) : run.shown.filter((s) => s.node === 2)
  const held = stock.length ? stock[stock.length - 1].to - stock[0].from : 0
  return (
    <FlowMap width={340} height={172} label={`一笔订单${run.outcome === "commit" ? "提交" : "回滚"}，库存${run.mode === "2pc" ? "被锁" : "被扣着"} ${formatDuration(held)}`}>
      {NAMES.map((name, i) => (
        <g key={name}>
          <Label x={4} y={ROWS[i] + 4} anchor="start" size={12} muted>
            {name}
          </Label>
          <path d={`M${X0} ${ROWS[i]}H${X1}`} stroke="var(--border)" />
        </g>
      ))}
      {/* saga: the stock that is gone for an order not settled yet */}
      {run.mode === "saga" &&
        run.shown
          .filter((s) => s.node === 2)
          .map((s, i) => <rect key={i} x={x(s.from)} y={ROWS[2] - 9} width={Math.max(1, x(s.to) - x(s.from))} height={18} rx={3} fill={trace.second} fillOpacity={0.2} stroke="none" />)}
      {run.locks.map((l, i) => (
        <rect key={i} x={x(l.from)} y={ROWS[l.node] + 5} width={Math.max(2, x(l.to) - x(l.from))} height={4} rx={2} fill={trace.capacity} stroke="none" />
      ))}
      {run.messages.map((m) => {
        const c = kindOf(m.payload as never)
        const y0 = ROWS[m.from] + (m.to > m.from ? 3 : -3)
        const y1 = ROWS[m.to] + (m.to > m.from ? -3 : 3)
        return <path key={m.id} d={`M${x(m.sent)} ${y0}L${x(m.arrive)} ${y1}`} stroke={m.lost ? trace.error : c} strokeWidth={1.2} strokeDasharray={m.lost ? "2 3" : undefined} opacity={m.lost ? 0.8 : 0.85} />
      })}
      {run.crash && (
        <g>
          {(() => {
            const a = x(run.crash.from)
            const b = x(run.crash.to)
            return (
              <>
                <path d={`M${a} ${ROWS[0] - 8}V${ROWS[3] + 8}M${b} ${ROWS[0] - 8}V${ROWS[3] + 8}`} stroke="var(--muted-foreground)" strokeDasharray="2 3" strokeWidth={1} />
                <path d={`M${a} ${ROWS[0]}l${GAPW / 6} -5l${GAPW / 3} 10l${GAPW / 3} -10l${GAPW / 6} 5`} stroke={trace.error} strokeWidth={1.5} />
                <Label x={(a + b) / 2} y={ROWS[0] - 12} size={12} color={trace.error}>
                  {`崩了 ${formatDuration(run.recover)}`}
                </Label>
              </>
            )
          })()}
        </g>
      )}
      <Label x={X0} y={166} anchor="start" size={12} color={held > 0.5 ? trace.error : run.outcome === "commit" ? trace.good : "var(--muted-foreground)"}>
        {run.mode === "2pc"
          ? `${run.outcome === "commit" ? "提交" : "回滚"}；库存那一行锁了 ${formatDuration(held)}`
          : `${run.outcome === "commit" ? "完成" : "补偿回去了"}；库存被扣着、订单没定的时间 ${formatDuration(held)}`}
      </Label>
    </FlowMap>
  )
}

export function TxnLab() {
  const [mode, setMode] = React.useState<Mode>(INITIAL.mode)
  const [crashAt, setCrashAt] = React.useState<CrashAt>(INITIAL.crashAt)
  const [recover, setRecover] = React.useState(INITIAL.recover)
  const [fail, setFail] = React.useState(INITIAL.fail)
  const reset = () => {
    setMode(INITIAL.mode)
    setCrashAt(INITIAL.crashAt)
    setRecover(INITIAL.recover)
    setFail(INITIAL.fail)
  }
  const crash: CrashAt = mode === "saga" && crashAt === "half" ? "voted" : crashAt
  const run = React.useMemo(() => simulateTxn(mode, crash, recover, fail, RTT), [mode, crash, recover, fail])
  const theory = txnTheory(mode, crash, recover, fail, RTT)
  const stock = mode === "2pc" ? run.locks.filter((l) => l.node === 2) : run.shown.filter((s) => s.node === 2)
  const held = stock.length ? stock[stock.length - 1].to - stock[0].from : 0
  const lockOnly = mode === "2pc" ? held : Math.max(...run.locks.filter((l) => l.node === 2).map((l) => l.to - l.from))

  const note =
    mode === "2pc"
      ? crash === "none"
        ? `正常时一次两阶段提交，库存那一行锁约 ${formatSI(held, "s")}：一个往返加三次写盘。${fail ? "支付投了反对票，大家一起回滚，什么都没发生。" : ""}`
        : crash === "voted"
          ? `库存投了同意票，就不能自己做主了：协调者没告诉它结果之前，它不能提交也不能回滚，那一行一直锁着，直到协调者 ${formatDuration(recover)} 后恢复。协调者的日志里还没有决定，只好通知大家回滚。这段时间里所有要改这件商品库存的订单都在排队。`
          : `协调者只把「提交」告诉了订单就崩了。订单已经提交，库存和支付却还锁着等结果，三方的状态对不上，直到协调者 ${formatDuration(recover)} 后恢复、把「提交」重发一遍。`
      : crash === "none"
        ? `Saga 每一步都在本地提交，锁只占 ${formatSI(lockOnly, "s")}。${fail ? "扣款失败，就反着跑补偿：先把库存加回去，再取消订单。" : ""}代价是别人能看到中间状态：库存已经扣了，订单却还没定，约 ${formatSI(held, "s")}。`
        : `协调者在扣完库存后崩了 ${formatDuration(recover)}。没有锁被一直占着，别的订单照常扣库存；可这一单扣掉的库存就这么挂着，直到协调者恢复、接着往下跑${fail ? "并补偿回去" : ""}。它重发的那一步，下游必须能识别重复。`

  return (
    <Lab
      title="一笔订单，三个服务"
      hint="切换两阶段提交和 Saga，选协调者在什么时候崩、多久恢复，再打开「支付失败」。紫色是被锁住的行，横线是消息。"
      onReset={reset}
    >
      <LabStage>
        <Picture run={run} />
        <Legend
          items={[
            { label: "锁住", color: trace.capacity },
            { label: "请求", color: trace.request },
            { label: "同意 / 完成", color: trace.second },
            { label: "提交", color: trace.good },
            { label: "反对 / 回滚 / 丢失", color: trace.error },
            ...(mode === "saga" ? [{ label: "补偿", color: trace.latency }, { label: "库存被扣着", color: trace.second, hollow: true }] : []),
          ]}
        />
      </LabStage>
      <LabControls>
        <ControlField label="怎么做">
          <Segmented<Mode>
            value={mode}
            onValueChange={setMode}
            aria-label="怎么做"
            options={[
              { value: "2pc", label: "两阶段提交" },
              { value: "saga", label: "Saga" },
            ]}
          />
        </ControlField>
        <ControlField label="协调者崩在">
          <Segmented<CrashAt>
            value={crash}
            onValueChange={setCrashAt}
            aria-label="协调者崩在"
            options={
              mode === "2pc"
                ? [
                    { value: "none", label: "不崩" },
                    { value: "voted", label: "投完票" },
                    { value: "half", label: "提交发了一半" },
                  ]
                : [
                    { value: "none", label: "不崩" },
                    { value: "voted", label: "扣完库存" },
                  ]
            }
          />
        </ControlField>
        <SliderField label="协调者多久恢复" value={recover} onChange={setRecover} min={0.1} max={60} log format={(v) => formatDuration(v)} color={trace.error} disabled={crash === "none"} />
        <SwitchField label="支付失败" hint="余额不足：两阶段提交投反对票，Saga 走补偿" checked={fail} onChange={setFail} />
      </LabControls>
      <LabReadouts>
        <VsReadout label={mode === "2pc" ? "库存那一行被锁住" : "库存被扣着、订单没定"} sim={formatDuration(held)} theory={formatDuration(theory)} color={mode === "2pc" ? trace.capacity : trace.second} note={mode === "2pc" ? "从收到「准备」到收到结果" : "别人此时看到的库存少了一件"} />
        <Readout label="这件商品最多卖多快" value={1 / lockOnly >= 1 ? `每秒 ${formatCount(Math.floor(1 / lockOnly))} 单` : `每 ${formatDuration(lockOnly)} 1 单`} sub={mode === "2pc" ? "热点行一次只能被一笔事务锁住" : "锁只在每一步本地提交时占着"} />
        <Readout label="结果" value={run.outcome === "commit" ? "下单成功" : "没下成"} sub={fail ? (mode === "2pc" ? "支付反对，一起回滚" : "扣款失败，补偿了前两步") : "三方一致"} />
      </LabReadouts>
      <LabNote tone={held > 0.5 ? "bad" : mode === "saga" ? "warn" : "neutral"}>{note}</LabNote>
    </Lab>
  )
}
