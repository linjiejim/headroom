import * as React from "react"
import { ControlField, FlowMap, Label, Lab, LabControls, LabNote, LabReadouts, LabStage, Readout, Segmented, SliderField, SwitchField, VsReadout, formatSI, percent, trace } from "@/lab"
import { RTT_LEADER, checked, consistencyTheory, measure, simulateHistory, violates, type History, type Model } from "./consistency"
import { Legend } from "./parts"

/*
 * One stretch of history, drawn as a space-time diagram: rows for client A (writes and reads back), client B (reads),
 * the leader and the two followers. Each read is a dot on its client's row with the version it got, and a thin line to
 * the replica it asked. Pick a model: the reads it forbids turn red. Switch "让系统保证" on: the same reads are
 * rerouted, held or pinned the way a real system would, and the red goes away at a price shown in the readouts.
 * Model and theory: ./consistency.ts. Shares and latencies come from 2000 simulated seconds.
 *
 * Picture, 340 × 200: names at x 4 (start); time runs x 58 → 332 over WINDOW seconds.
 *   rows: A y 26, B y 64, 主库 y 104, 从库 1 y 138, 从库 2 y 172; time label y 194
 */

const INITIAL = { model: "linear" as Model, lag: 0.1 }
const LONG = 2000
const WINDOW = 1.6
const X0 = 58
const X1 = 332
const ROW = { A: 26, B: 64, leader: 104, f1: 138, f2: 172 }
const REPLICA_Y = [ROW.leader, ROW.f1, ROW.f2]

const MODELS: { value: Model; label: string }[] = [
  { value: "eventual", label: "最终一致" },
  { value: "monotonic", label: "单调读" },
  { value: "ryw", label: "读己之写" },
  { value: "linear", label: "线性一致" },
]
const ms = (s: number) => formatSI(s, "s")
const pct = (v: number) => (v === 0 ? "0%" : v < 0.001 ? "不到 0.1%" : percent(v, v < 0.1 ? 1 : 0))

/**
 * A window that shows every kind of trouble at once (a stale read by B, A missing its own write, B going back in
 * time) and is easy to read (writes not bunched, reads not on top of each other). Candidates start a little before
 * each time B went back; the least crowded one wins.
 */
function findWindow(h: History) {
  const cost = (t0: number) => {
    const ws = h.writes.filter((w) => w >= t0 - 2 * h.lag && w < t0 + WINDOW)
    const all = h.reads.filter((r) => r.t >= t0 && r.t < t0 + WINDOW)
    let c = 0
    if (ws.length < 3) c += 10 * (3 - ws.length)
    c += Math.max(0, ws.length - 6) * 3 + Math.max(0, all.length - 11) * 3
    for (let i = 1; i < ws.length; i++) if (ws[i] - ws[i - 1] < 0.12) c += 2
    for (const who of ["A", "B"]) {
      const rs = all.filter((r) => r.who === who)
      for (let i = 1; i < rs.length; i++) if (rs[i].t - rs[i - 1].t < (who === "B" ? 0.05 : 0.08)) c += 2
    }
    if (all.some((r) => r.t < t0 + 0.03 || r.t > t0 + WINDOW - 0.03)) c += 1
    if (!all.some((r) => violates(r, "monotonic"))) c += 20
    if (!all.some((r) => violates(r, "ryw"))) c += 20
    if (!all.some((r) => r.who === "B" && violates(r, "linear"))) c += 20
    return c
  }
  let best = 1
  let bestCost = Infinity
  const anchors = h.reads.filter((r) => violates(r, "monotonic")).slice(0, 120)
  for (const r of anchors.length ? anchors : h.reads.filter((x) => violates(x, "linear")).slice(0, 120)) {
    for (const back of [0.4, 0.6, 0.8, 1.0, 1.2]) {
      const t0 = r.t - back
      if (t0 < 1) continue
      const c = cost(t0)
      if (c < bestCost) {
        bestCost = c
        best = t0
      }
      if (c === 0) return t0
    }
  }
  return best
}

function Diagram({ h, t0, model }: { h: History; t0: number; model: Model }) {
  const x = (t: number) => X0 + ((t - t0) / WINDOW) * (X1 - X0)
  const inside = (t: number) => t >= t0 && t <= t0 + WINDOW
  const ws = h.writes.map((w, i) => ({ t: w, v: i + 1 })).filter((w) => w.t >= t0 - 2 * h.lag && w.t <= t0 + WINDOW)
  // the enforced run has the same writes and reads at the same moments: only where they go and how long they wait differ
  const reads = h.reads.filter((r) => inside(r.t))
  const lags = [0, h.lag, 2 * h.lag]
  // versions are renumbered so the oldest one on screen (follower 2's, at the left edge) reads 1
  const base = h.writes.filter((w) => w + lags[2] < t0).length - 1
  const startVersion = (k: number) => h.writes.filter((w) => w + lags[k] < t0).length - base
  const bad = reads.filter((r) => checked(r, model) && violates(r, model)).length
  return (
    <FlowMap width={340} height={200} label={`一段读写记录：${reads.length} 次读，${bad} 次违反所选的一致性`}>
      {(
        [
          ["A", ROW.A],
          ["B", ROW.B],
          ["主库", ROW.leader],
          ["从库 1", ROW.f1],
          ["从库 2", ROW.f2],
        ] as const
      ).map(([name, y]) => (
        <Label key={name} x={4} y={y + 4} anchor="start" size={12} muted>
          {name}
        </Label>
      ))}
      {/* replicas: a line per replica, a tick where it applies each write, the version after it */}
      {REPLICA_Y.map((y, k) => (
        <g key={k}>
          <path d={`M${X0} ${y}H${X1}`} stroke="var(--border)" />
          {/* the version it starts the window with, unless its first change is right there */}
          {!ws.some((w) => inside(w.t + lags[k]) && x(w.t + lags[k]) < X0 + 16) && (
            <Label x={X0 + 2} y={y - 6} anchor="start" size={12} muted>
              {`${startVersion(k)}`}
            </Label>
          )}
          {ws
            .filter((w) => inside(w.t + lags[k]))
            .map((w) => (
              <g key={w.v}>
                <path d={`M${x(w.t + lags[k])} ${y - 5}V${y + 5}`} stroke={trace.second} strokeWidth={2} />
                <Label x={x(w.t + lags[k]) + 3} y={y - 6} anchor="start" size={12} color={trace.second}>
                  {`${w.v - base}`}
                </Label>
              </g>
            ))}
        </g>
      ))}
      {/* A's writes go down to the leader */}
      {ws
        .filter((w) => inside(w.t))
        .map((w) => (
          <g key={w.v}>
            <path d={`M${x(w.t)} ${ROW.A + 6}V${ROW.leader - 6}`} stroke={trace.second} strokeDasharray="2 3" strokeWidth={1} />
            <path d={`M${x(w.t) - 4.5} ${ROW.A + 3.5}L${x(w.t)} ${ROW.A - 4.5}L${x(w.t) + 4.5} ${ROW.A + 3.5}Z`} fill={trace.second} stroke="none" />
          </g>
        ))}
      {/* reads: a line to the replica asked, a dot with the version it got */}
      {reads.map((r, i) => {
        const y = r.who === "A" ? ROW.A : ROW.B
        // a read right after another on the same row puts its number under the dot
        const prev = reads.slice(0, i).filter((p) => p.who === r.who).pop()
        const below = !!prev && x(r.t + r.wait) - x(prev.t + prev.wait) < 16 && r.who === "B"
        const ry = REPLICA_Y[r.replica]
        const done = r.t + r.wait
        const wrong = checked(r, model) && violates(r, model)
        const c = wrong ? trace.error : "var(--foreground)"
        return (
          <g key={i}>
            <path d={`M${x(r.t)} ${y + 4}L${x(r.t)} ${ry - 3}`} stroke={wrong ? trace.error : "var(--muted-foreground)"} strokeWidth={1} opacity={0.55} />
            {r.latency > 0.005 && <path d={`M${x(r.t)} ${y}H${x(Math.min(t0 + WINDOW, r.t + r.latency))}`} stroke={trace.latency} strokeWidth={3} />}
            <circle cx={x(Math.min(t0 + WINDOW, done))} cy={y} r={4} fill={wrong ? trace.error : "var(--background)"} stroke={c} strokeWidth={1.5} />
            <Label x={x(Math.min(t0 + WINDOW, done)) + (below ? 6 : 0)} y={below ? y + 16 : y - 8} anchor={below ? "start" : "middle"} size={12} color={wrong ? trace.error : undefined}>
              {`${r.version - base}`}
            </Label>
          </g>
        )
      })}
      <Label x={X1} y={196} anchor="end" size={12} muted>
        {`时间 →（共 ${ms(WINDOW)}）`}
      </Label>
    </FlowMap>
  )
}

export function ConsistencyLab() {
  const [model, setModel] = React.useState<Model>(INITIAL.model)
  const [lag, setLag] = React.useState(INITIAL.lag)
  const [enforced, setEnforced] = React.useState(false)
  const reset = () => {
    setModel(INITIAL.model)
    setLag(INITIAL.lag)
    setEnforced(false)
  }

  const base = React.useMemo(() => simulateHistory(lag, model, false, LONG), [lag, model])
  const kept = React.useMemo(() => simulateHistory(lag, model, true, LONG), [lag, model])
  const run = enforced ? kept : base
  const t0 = React.useMemo(() => findWindow(base), [base])
  const free = measure(base, model)
  const paid = measure(kept, model)
  const theory = consistencyTheory(model, lag)
  const name = MODELS.find((m) => m.value === model)!.label

  const note =
    model === "eventual"
      ? "最终一致只保证：不再写的话，副本迟早一样。每一次读读到什么都不算错，所以图上没有红点，但你能看到 B 读到的数字时新时旧、甚至往回跳。"
      : enforced
        ? model === "linear"
          ? `每次读都去主库，主库先和多数副本确认自己还是主库，再回答：两个跨地域往返，${ms(2 * RTT_LEADER)}。红点没了，所有读也都压在主库上。`
          : model === "ryw"
            ? `A 读的时候带上自己最后一次写的版本号，从库还没追上就先等着。A 平均多等 ${ms(theory.latency - 0.001)}；B 不受影响，照样可能读到旧值。`
            : "B 整个会话只问同一台从库。从库的值只会往前走，B 就不会再看到时间倒流，读也不变慢。代价是被钉在这台上：它慢了、挂了，换一台之前还要先对齐版本。"
        : model === "linear"
          ? `线性一致要求：一次写入一旦确认，之后开始的读都要读到它。随便问一台从库，有 ${pct(theory.share)} 的读会读到旧值（红点）。`
          : model === "ryw"
            ? `读己之写只管 A 自己：A 刚写完就读，问到还没追上的从库就看不到自己刚写的（红点）。不保证的话，A 的读有 ${pct(theory.share)} 是这样。`
            : `单调读要求同一个人不会看到时间倒流：B 先问了较新的从库 1，再问落后的从库 2，读到的数字比上一次还小（红点）。这种情况少（${pct(theory.share)}），但用户会以为数据被删了。`

  return (
    <Lab
      title="同一组读写，四种一致性"
      hint="选一种一致性，图上违反它的读变成红色。再打开「让系统保证」，看同一批读被改成去哪读、等多久。三角是 A 的写，圆点是读，旁边的数字是读到的版本。"
      onReset={reset}
    >
      <LabStage>
        <Diagram h={run} t0={t0} model={model} />
        <Legend
          items={[
            { label: "A 写入", color: trace.second },
            { label: "违反所选一致性的读", color: trace.error },
            { label: "为了保证它多花的时间", color: trace.latency },
          ]}
        />
      </LabStage>
      <LabControls>
        <ControlField label="一致性" className="col-span-full">
          <Segmented<Model> value={model} onValueChange={setModel} aria-label="一致性" options={MODELS} />
        </ControlField>
        <SliderField label="复制延迟 d（从库 2 落后 2d）" value={lag} onChange={setLag} min={0.01} max={0.5} log unit="s" color={trace.latency} />
        <SwitchField label="让系统保证这一条" hint={model === "linear" ? "去主库读，并确认它还是主库" : model === "ryw" ? "从库没追上 A 的写就先等" : model === "monotonic" ? "B 的会话钉在一台从库上" : "最终一致不需要额外做什么"} checked={enforced} onChange={setEnforced} />
      </LabControls>
      <LabReadouts>
        <VsReadout
          label={`不保证时，违反「${name}」的读`}
          sim={model === "eventual" ? "—" : pct(free.share)}
          theory={model === "eventual" ? "—" : pct(theory.share)}
          color={trace.error}
          note={model === "linear" ? "B 的读" : model === "ryw" ? "A 的读" : model === "monotonic" ? "B 的读" : "没有逐次的要求"}
        />
        <VsReadout label="保证之后，读平均要等" sim={ms(paid.latency)} theory={ms(theory.latency)} color={trace.latency} note={enforced ? "现在就是这样跑的" : "现在不保证：问附近的从库，1 ms"} />
        <Readout label="这段时间线上" value={`${run.reads.filter((r) => r.t >= t0 && r.t <= t0 + WINDOW && checked(r, model) && violates(r, model)).length} 个红点`} sub={`仿真 ${LONG} 秒，${run.reads.length.toLocaleString("en-US")} 次读`} />
      </LabReadouts>
      <LabNote tone={model === "eventual" ? "neutral" : enforced ? "good" : "warn"}>{note}</LabNote>
    </Lab>
  )
}
