import * as React from "react"
import { ControlField, FlowMap, Label, Lab, LabControls, LabNote, LabReadouts, LabStage, Readout, Segmented, SliderField, VsReadout, formatDuration, percent, sig, trace } from "@/lab"
import { leaseOdds, leaseTheory, simulateLease, WORK, type Guard, type LeaseRun } from "./lease"
import { Legend } from "@/widgets/replication/parts"

/*
 * The old leader A stops (a long GC pause) while the lock service hands the lease to B, then wakes up. Timeline rows:
 * A, B and the storage. Bars are the leases as each node sees them, the grey block is A's pause, ticks are writes,
 * and the storage row shows what it took (dots) and turned away (crosses). Switch what guards the storage. The
 * readout puts the share of 300 random pauses that ended with two leaders writing in turn beside the theory.
 * Model: ./lease.ts, on the replicas kernel.
 *
 * Picture, 340 × 178: names at x 4; time from x 52 to 334. Rows: A y 50, B y 96, 存储 y 142. Pause label above A
 * (y 34), the verdict at y 172.
 */

const INITIAL = { guard: "lease" as Guard, pause: 15, lease: 10 }
const X0 = 52
const X1 = 334
const ROW = { A: 50, B: 96, S: 142 }
const pct = (v: number) => (v === 0 ? "0%" : v < 0.001 ? "不到 0.1%" : percent(v, v < 0.1 ? 1 : 0))
const secs = (s: number) => `${sig(s, 2)} s`

/** The pause drawn: it starts just after a check, at the point of the renew cycle where the lease has least left. */
function worstStart(lease: number) {
  const period = lease / 3 + 0.001
  let best = 3
  let bestAge = -1
  for (let c = 3; c <= 3 + Math.max(3, lease); c++) {
    const age = (c - 0.001) % period
    if (age > bestAge) {
      bestAge = age
      best = c
    }
  }
  return best + 0.05
}

function Picture({ run }: { run: LeaseRun }) {
  const t0 = run.pauseAt - 2.5
  const t1 = run.pauseAt + run.pause + 2.6
  const x = (t: number) => X0 + ((Math.min(t1, Math.max(t0, t)) - t0) / (t1 - t0)) * (X1 - X0)
  const aUntil = Math.max(...run.aLease.map(([, u]) => u))
  const bFirst = run.writes.find((w) => w.by === 2 && w.accepted)?.at ?? Infinity
  const bad = run.writes.some((w) => w.by === 1 && w.accepted && w.at > bFirst)
  const refused = run.writes.some((w) => !w.accepted)
  const shown = run.writes.filter((w) => w.at >= t0 && w.at <= t1)
  return (
    <FlowMap width={340} height={178} label={bad ? "旧主醒来后，和新主轮流写进了存储" : refused ? "旧主醒来后写的被存储拒绝" : "旧主醒来后没有写进存储"}>
      {(
        [
          ["旧主 A", ROW.A],
          ["新主 B", ROW.B],
          ["存储", ROW.S],
        ] as const
      ).map(([name, y]) => (
        <g key={name}>
          <Label x={4} y={y + 4} anchor="start" size={12} muted>
            {name}
          </Label>
          <path d={`M${X0} ${y}H${X1}`} stroke="var(--border)" />
        </g>
      ))}
      {/* A's lease as A sees it, B's once granted */}
      <rect x={X0} y={ROW.A + 6} width={Math.max(0, x(aUntil) - X0)} height={4} rx={2} fill={trace.capacity} stroke="none" />
      {Number.isFinite(run.bGranted) && <rect x={x(run.bGranted)} y={ROW.B + 6} width={Math.max(0, X1 - x(run.bGranted))} height={4} rx={2} fill={trace.capacity} stroke="none" />}
      <Label x={x(aUntil)} y={ROW.A + 22} size={12} color={trace.capacity}>
        A 的租约到期
      </Label>
      {/* the pause */}
      <rect x={x(run.pauseAt)} y={ROW.A - 10} width={x(run.pauseAt + run.pause) - x(run.pauseAt)} height={20} rx={3} fill="var(--muted)" stroke="none" />
      <Label x={(x(run.pauseAt) + x(run.pauseAt + run.pause)) / 2} y={ROW.A - 16} size={12} muted>
        {`停顿 ${secs(run.pause)}，A 不知道`}
      </Label>
      {/* writes as they leave each node, and what the storage did with them */}
      {shown.map((w, i) => {
        const y = w.by === 1 ? ROW.A : ROW.B
        const late = w.by === 1 && w.accepted && w.at > bFirst
        const c = !w.accepted ? trace.error : late ? trace.error : w.by === 1 ? trace.request : trace.second
        return (
          <g key={i}>
            <path d={`M${x(w.at)} ${y - 6}V${y + 2}`} stroke={c} strokeWidth={2} />
            {w.accepted ? (
              <circle cx={x(w.at)} cy={ROW.S} r={late ? 4.5 : 3.2} fill={c} stroke="none" />
            ) : (
              <path d={`M${x(w.at) - 4} ${ROW.S - 4}L${x(w.at) + 4} ${ROW.S + 4}M${x(w.at) + 4} ${ROW.S - 4}L${x(w.at) - 4} ${ROW.S + 4}`} stroke={trace.error} strokeWidth={1.8} />
            )}
          </g>
        )
      })}
      {Number.isFinite(run.bGranted) && run.bGranted <= t1 && (
        <Label x={x(run.bGranted)} y={ROW.B + 22} size={12} color={trace.capacity}>
          B 拿到租约
        </Label>
      )}
      <Label x={X0} y={172} anchor="start" size={12} color={bad ? trace.error : refused ? trace.good : "var(--muted-foreground)"}>
        {bad ? "A 醒来接着写：存储里两个主的写交替出现" : refused ? "A 醒来写的带着旧令牌，被存储拒绝" : run.pause < 1 ? "停顿很短，租约还没到期，什么也没发生" : "A 醒来先查了租约，发现过期，自己退下"}
      </Label>
    </FlowMap>
  )
}

export function LeaseLab() {
  const [guard, setGuard] = React.useState<Guard>(INITIAL.guard)
  const [pause, setPause] = React.useState(INITIAL.pause)
  const [lease, setLease] = React.useState(INITIAL.lease)
  const reset = () => {
    setGuard(INITIAL.guard)
    setPause(INITIAL.pause)
    setLease(INITIAL.lease)
  }
  const run = React.useMemo(() => simulateLease(guard, lease, pause, worstStart(lease)), [guard, lease, pause])
  const odds = React.useMemo(() => leaseOdds(guard, lease, pause), [guard, lease, pause])
  const theory = leaseTheory(guard, lease, pause)
  const danger = Math.max(0, (2 / 3) * lease + WORK)

  const note =
    guard === "none"
      ? `只靠心跳：A 停了 ${secs(pause)}，锁服务等不到它的心跳，${secs(lease)} 后把位置交给 B。A 醒来根本不知道自己已经被换掉，接着每秒写一次。停顿超过约 ${secs(danger - WORK)}，就有两个主同时在写。`
      : guard === "lease"
        ? `租约：A 每次干活前先看自己的租约到期没有，醒来后多半会发现已经过期、自己退下。漏掉的是停在「查完、还没写」那 ${WORK} 秒里的停顿：A 醒来直接把那次写发出去，不再查一遍。`
        : `防护令牌：每次换主，锁服务发的令牌号加一，写入都带着它，存储只收不比见过的小的号。A 醒来那次写带着旧号，被存储挡下。租约挡住大多数，令牌挡住剩下的。`

  return (
    <Lab title="旧主醒来的那一刻" hint="切换用什么挡旧主的写，拖 A 停顿多久和租约多长。图上画的是最糟的时刻：A 刚查完租约就停了。" onReset={reset}>
      <LabStage>
        <Picture run={run} />
        <Legend
          items={[
            { label: "租约", color: trace.capacity },
            { label: "A 的写", color: trace.request },
            { label: "B 的写", color: trace.second },
            { label: "两个主都写进去了 / 被拒绝", color: trace.error },
          ]}
        />
      </LabStage>
      <LabControls>
        <ControlField label="用什么挡旧主" className="col-span-full">
          <Segmented<Guard>
            value={guard}
            onValueChange={setGuard}
            aria-label="用什么挡旧主"
            options={[
              { value: "none", label: "只靠心跳" },
              { value: "lease", label: "租约" },
              { value: "fencing", label: "租约 + 防护令牌" },
            ]}
          />
        </ControlField>
        <SliderField label="A 停顿多久（GC、虚拟机暂停）" value={pause} onChange={setPause} min={0.5} max={60} log format={(v) => formatDuration(v)} color={trace.latency} />
        <SliderField label="租约多长" value={lease} onChange={setLease} min={2} max={30} log format={(v) => formatDuration(v)} color={trace.capacity} />
      </LabControls>
      <LabReadouts>
        <VsReadout label="这样一次停顿后，两个主轮流写进存储" sim={pct(odds.share)} theory={pct(theory)} color={trace.error} note="停顿的时刻随机，仿真 300 次" />
        <Readout label="被存储挡下的写" value={pct(odds.refusedShare)} sub={guard === "fencing" ? "旧令牌，一律拒绝" : "没有令牌，存储来者不拒"} />
        <Readout label="停顿超过多久开始危险" value={`约 ${secs(guard === "lease" ? danger : danger - WORK)}`} sub="租约最少还剩 ⅔，再加上 B 接手的时间" />
      </LabReadouts>
      <LabNote tone={theory === 0 && odds.share === 0 ? "good" : guard === "none" ? "bad" : "warn"}>{note}</LabNote>
    </Lab>
  )
}
