import * as React from "react"
import { Button, ControlField, FlowMap, Label, Lab, LabControls, LabNote, LabReadouts, LabStage, Segmented, SliderField, SwitchField, VsReadout, formatSI, sig, trace } from "@/lab"
import { cn } from "jim-learn/kit/lib"
import { lostAt, replicationTheory, simulateReplication, writesBefore, type Mode } from "./leader"
import { Cell, Legend, Replica } from "./parts"

/*
 * One leader, two followers, a stream of writes; the leader dies at some moment. Left: the last 16 writes before
 * that moment, one column each: was the client told "done" (top row), and which follower had it (rows below).
 * Right: the three ways of saying "done" side by side at the current settings, from theory. The readouts put
 * the simulated mean (over 1500 crash moments) beside it. The model is ./leader.ts.
 *
 * Picture, 340 × 178:
 *   replicas at x 38 (64 × 30): 主库 y 46, 从库 A y 92, 从库 B y 138
 *   cells: 16 columns from x 82, 13 wide + 2 gap (to 320), 16 tall, centred on each row
 *   crash line x 327 from y 26 to 156; caption y 16; tally y 172
 */

const INITIAL = { mode: "async" as Mode, lag: 0.05, lambda: 100 }
const COLS = 16
const X0 = 82
const CW = 13
const GAP = 2
const ROWS = [46, 92, 138]
const CRASH_X = X0 + COLS * (CW + GAP) + 5

const ms = (s: number) => (!Number.isFinite(s) ? "等不到" : s <= 0 ? "不等" : formatSI(s, "s"))
const count = (v: number) => (v === 0 ? "0" : v < 0.1 ? sig(v, 1) : v < 10 ? v.toFixed(1) : Math.round(v).toLocaleString("en-US"))
const MODES: { value: Mode; label: string }[] = [
  { value: "async", label: "异步" },
  { value: "semi", label: "半同步" },
  { value: "sync", label: "同步" },
]
const modeName = (m: Mode) => MODES.find((x) => x.value === m)!.label

/** Crash moments to choose from, spread over the run (a fixed low-discrepancy sequence). */
function moment(horizon: number, lag: number, k: number) {
  const t0 = Math.min(horizon * 0.2, 10 * lag)
  const t1 = horizon * 0.95
  return t0 + ((0.37 + k * 0.6180339887) % 1) * (t1 - t0)
}

export function ReplicationLab() {
  const [mode, setMode] = React.useState<Mode>(INITIAL.mode)
  const [lag, setLag] = React.useState(INITIAL.lag)
  const [lambda, setLambda] = React.useState(INITIAL.lambda)
  const [down, setDown] = React.useState(false)
  const [draw, setDraw] = React.useState(0)
  const reset = () => {
    setMode(INITIAL.mode)
    setLag(INITIAL.lag)
    setLambda(INITIAL.lambda)
    setDown(false)
    setDraw(0)
  }

  const run = React.useMemo(() => simulateReplication(mode, lambda, lag, down, 1), [mode, lambda, lag, down])
  // the same writes and the same follower delays under every mode: only when "done" is said differs
  const asyncRun = React.useMemo(() => (mode === "async" ? run : simulateReplication("async", lambda, lag, down, 1)), [mode, run, lambda, lag, down])
  const theory = replicationTheory(mode, lambda, lag, down)
  const all = MODES.map((m) => ({ ...m, th: replicationTheory(m.value, lambda, lag, down) }))

  // the first moment shown is a typical one: an async crash there loses about the average
  const T = React.useMemo(() => {
    const want = Math.round(replicationTheory("async", lambda, lag, down).lost)
    let k0 = 0
    for (let k = 0; k < 200; k++) {
      if (lostAt(asyncRun, moment(asyncRun.horizon, lag, k)) === want) {
        k0 = k
        break
      }
    }
    return moment(asyncRun.horizon, lag, k0 + draw)
  }, [asyncRun, lambda, lag, down, draw])

  const cols = writesBefore(run, T, COLS)
  const lost = lostAt(run, T)
  const pending = cols.filter((c) => !c.acked).length
  const blocked = !theory.writable

  const tone = blocked ? "bad" : mode === "async" ? (theory.lost >= 1 ? "bad" : "warn") : "good"
  const note = blocked
    ? "同步复制要等每一台从库都写下来。从库 B 挂了，就没有一次写入能完成：主库还活着，客户端却全部卡住。这就是为什么很少有人跑全同步。"
    : mode === "async"
      ? `异步：主库自己写完就回「成功」，从库平均落后 ${ms(lag)}。主库这时挂掉，还没传到任何一台从库的写就没了：平均丢 ${count(theory.lost)} 次，约等于写入速率 × 最快那台从库的延迟。${down ? "只剩一台从库，丢得更多。" : ""}`
      : mode === "semi"
        ? `半同步：至少一台从库写下来才回「成功」，平均多等 ${ms(theory.wait)}。主库挂掉时，回过「成功」的写总有一台从库有，一次也不丢。${down ? "只剩一台从库时，它一慢，所有写都跟着慢。" : ""}`
        : `同步：两台从库都写下来才回「成功」，要等最慢的那台，平均 ${ms(theory.wait)}。不丢数据，可任何一台从库变慢或挂掉，写入就跟着慢或停。`

  return (
    <Lab
      title="主库挂掉的那一刻"
      hint="切换确认时机，拖复制延迟和写入速率。左图是主库挂掉前的最后 16 次写入：上一行是客户端有没有收到「成功」，下面两行是从库有没有。"
      onReset={reset}
    >
      <LabStage>
        <div className="grid items-center gap-x-6 gap-y-4 @xl:grid-cols-[auto_minmax(0,1fr)]">
          <div>
            <FlowMap width={340} height={180} label={`主库挂掉前的最后 ${cols.length} 次写入：丢了 ${lost} 次已经确认的写`}>
              <Label x={X0} y={16} anchor="start" size={12} muted>
                {`最后 ${COLS} 次写入，越往右越新`}
              </Label>
              <Replica x={38} y={ROWS[0]} label="主库" lead down />
              <Replica x={38} y={ROWS[1]} label="从库 A" />
              <Replica x={38} y={ROWS[2]} label="从库 B" down={down} />
              <g stroke="none">
                {cols.map((c, i) => {
                  const x = X0 + (COLS - cols.length + i) * (CW + GAP)
                  return (
                    <React.Fragment key={c.id}>
                      <Cell x={x} y={ROWS[0] - 8} w={CW} h={16} state={c.lost ? "bad" : c.acked ? "filled" : "pending"} />
                      <Cell x={x} y={ROWS[1] - 8} w={CW} h={16} state={c.has[0] ? "filled" : "empty"} color={trace.second} />
                      <Cell x={x} y={ROWS[2] - 8} w={CW} h={16} state={c.has[1] ? "filled" : "empty"} color={trace.second} />
                    </React.Fragment>
                  )
                })}
              </g>
              <path d={`M${CRASH_X} 26V156`} stroke={trace.error} strokeDasharray="4 4" />
              <Label x={CRASH_X} y={16} anchor="end" size={12} color={trace.error}>
                挂了
              </Label>
              <Label x={X0} y={174} anchor="start" size={12} color={blocked ? trace.error : lost > 0 ? trace.error : trace.good}>
                {blocked ? "一次也没写成：都在等从库 B" : lost > 0 ? `丢了 ${lost} 次已经回过「成功」的写${lost > COLS ? `（只画得下 ${COLS} 次）` : ""}` : pending > 0 ? `没丢：${pending} 次还没回「成功」，客户端会重试` : "没丢已经回过「成功」的写"}
              </Label>
            </FlowMap>
            <Legend
              items={[
                { label: "已回「成功」", color: trace.request },
                { label: "还在等从库", color: trace.request, hollow: true },
                { label: "从库已有", color: trace.second },
                { label: "确认过却丢了", color: trace.error },
              ]}
            />
          </div>
          <div className="table-wrap">
            <table className="w-full text-small">
              <thead>
                <tr className="text-caption text-muted-foreground">
                  <th className="py-1 text-left font-normal">确认时机</th>
                  <th className="py-1 text-right font-normal">写入要等</th>
                  <th className="py-1 text-right font-normal">主库挂了丢</th>
                </tr>
              </thead>
              <tbody>
                {all.map((m) => (
                  <tr key={m.value} className={cn("border-t", m.value === mode ? "font-semibold text-foreground" : "text-muted-foreground")}>
                    <td className="py-1.5">{m.label}</td>
                    <td className="tabular py-1.5 text-right">{m.th.writable ? ms(m.th.wait) : "写不进去"}</td>
                    <td className="tabular py-1.5 text-right">{m.th.writable ? `${count(m.th.lost)} 次` : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-2 text-caption text-muted-foreground">理论值，当前设置下。「丢」指客户端收到过「成功」、却没有任何一台从库有的写。</p>
          </div>
        </div>
      </LabStage>
      <LabControls>
        <ControlField label="主库什么时候回「成功」">
          <Segmented<Mode> value={mode} onValueChange={setMode} aria-label="确认时机" options={MODES} />
        </ControlField>
        <SliderField label="复制延迟（从库多久才写下来）" value={lag} onChange={setLag} min={0.001} max={1} log unit="s" color={trace.latency} />
        <SliderField label="写入速率" value={lambda} onChange={setLambda} min={10} max={2000} log format={(v) => `每秒 ${Math.round(v).toLocaleString("en-US")} 次`} color={trace.request} />
        <SwitchField label="从库 B 挂了" hint="只剩一台从库" checked={down} onChange={setDown} />
        <ControlField label="左图">
          <Button variant="secondary" onClick={() => setDraw((k) => k + 1)}>
            换个时刻挂掉
          </Button>
        </ControlField>
      </LabControls>
      <LabReadouts>
        <VsReadout label={`写入要等（${modeName(mode)}，平均）`} sim={blocked ? "等不到" : ms(run.meanAck)} theory={ms(theory.wait)} color={trace.latency} />
        <VsReadout label="主库挂掉丢的已确认写入（平均）" sim={blocked ? "—" : `${count(run.meanLost)} 次`} theory={blocked ? "—" : `${count(theory.lost)} 次`} color={trace.error} note={mode === "async" ? "理论 λ × E[最快那台从库的延迟]" : "回「成功」前已有从库写下"} />
      </LabReadouts>
      <LabNote tone={tone}>{note}</LabNote>
    </Lab>
  )
}
