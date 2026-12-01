import * as React from "react"
import { ControlField, Lab, LabControls, LabNote, LabReadouts, LabStage, PlayButton, Plot, Readout, Select, VsReadout, formatSI, trace, usePlayback, useTime, type Fault } from "@/lab"
import { Legend } from "@/widgets/replication/parts"
import { commitsOver, electedAfter, electionTheory, firstLeader, simulateRaft, timelines, type RaftRun } from "./raft"
import { RaftScene } from "./RaftScene"

/*
 * Five Raft nodes taking 100 commands a second. At 0.7 s something goes wrong (pick what), at 1.5 s it is over
 * (crashed nodes restart, the cut heals). Left: the cluster at the playback moment, messages in flight (requests and
 * heartbeats blue, votes orange, lost ones hollow red). Right: entries committed over time, simulated (solid) and the
 * no-split-vote theory (dashed), with the playback moment as a dot. Model: ./raft.ts, on the replicas kernel.
 */

type Trouble = "none" | "leader" | "two" | "three" | "split"
const TROUBLES: { value: Trouble; label: string }[] = [
  { value: "none", label: "不出事" },
  { value: "leader", label: "主挂了" },
  { value: "two", label: "主和一台从挂了（剩 3 台）" },
  { value: "three", label: "挂了 3 台（剩 2 台）" },
  { value: "split", label: "主和一台从被网络隔开" },
]
const RATE = 100
const SPREAD = 0.15
const FAULT = 0.7
const HEAL = 1.5
const END = 2.3
const SEED = 3
const SLOW = 0.12

/** The first leader of the undisturbed run: identical to every run up to the fault, since the seed is the same. */
const CALM = simulateRaft({ until: END, rate: RATE, spread: SPREAD, seed: SEED })
const FIRST = firstLeader(CALM)!

function faultsFor(trouble: Trouble): Fault[] {
  const L = FIRST.node
  const others = [0, 1, 2, 3, 4].filter((i) => i !== L)
  const crash = (nodes: number[]) => nodes.map((node) => ({ kind: "crash" as const, node, from: FAULT, to: HEAL }))
  if (trouble === "leader") return crash([L])
  if (trouble === "two") return crash([L, others[0]])
  if (trouble === "three") return crash([L, others[0], others[1]])
  if (trouble === "split") return [{ kind: "partition", groups: [[L, others[0]], others.slice(1)], from: FAULT, to: HEAL }]
  return []
}

const ms = (s: number) => formatSI(s, "s")

export function RaftLab() {
  const [trouble, setTrouble] = React.useState<Trouble>("leader")
  const playback = usePlayback()
  const clock = useTime(playback.playing, SLOW)
  const t = clock % END
  const run: RaftRun = React.useMemo(() => (trouble === "none" ? CALM : simulateRaft({ until: END, rate: RATE, spread: SPREAD, seed: SEED, faults: faultsFor(trouble) })), [trouble])
  const lines = React.useMemo(() => timelines(run), [run])
  const steps = React.useMemo(() => commitsOver(run), [run])

  const alive = trouble === "two" ? 3 : trouble === "three" ? 2 : trouble === "leader" ? 4 : 5
  const majorityLeft = trouble !== "three"
  const termBefore = FIRST.term
  const reelect = trouble === "none" ? Number.NaN : electedAfter(run, FAULT, termBefore)
  const E = electionTheory(SPREAD)
  const committed = (a: number, b: number) => {
    const at = (x: number) => steps.filter(([tt]) => tt <= x).pop()![1]
    return at(b) - at(a)
  }
  const during = committed(FAULT, HEAL)
  // commands go to a random node: those landing on a crashed node, or on the side without a majority, never commit
  const reach = trouble === "leader" ? 4 / 5 : trouble === "two" ? 3 / 5 : trouble === "split" ? 3 / 5 : trouble === "none" ? 1 : 0
  const duringTheory = trouble === "none" ? RATE * (HEAL - FAULT) : majorityLeft ? Math.max(0, RATE * reach * (HEAL - FAULT - E)) : 0
  const theoryAt = (x: number) => {
    const before = Math.max(0, Math.min(x, FAULT) - FIRST.t) * RATE
    if (trouble === "none" || x < FAULT) return Math.max(0, x - FIRST.t) * RATE
    // leaderless for E after the fault (without a majority: until E after the heal); then the share that reaches the majority
    if (!majorityLeft) return before + Math.max(0, x - (HEAL + E)) * RATE
    const inFault = Math.max(0, Math.min(x, HEAL) - (FAULT + E)) * RATE * reach
    return before + inFault + Math.max(0, x - HEAL) * RATE
  }
  const now = steps.filter(([tt]) => tt <= t).pop()![1]

  const note =
    trouble === "none"
      ? `主每收到一条命令就发给四台从，三台（算上自己）写下就算提交。每秒 ${RATE} 条，提交几乎跟得上，只差一个往返。`
      : trouble === "leader"
        ? `主挂了。从们等不到心跳，最先超时的那台变成候选，要来 3 票当选，用了 ${ms(reelect)}。这段时间来的命令没有主接，丢了；新主接着提交，四台够多数。发给挂掉那台的命令照样丢，客户端要换一台重试。`
        : trouble === "two"
          ? `挂了 2 台，还剩 3 台，正好是多数：选出新主（${ms(reelect)}）后照常提交。再挂一台就不行了。`
          : trouble === "three"
            ? `挂了 3 台，只剩 2 台，凑不够 3 票：选不出主，一条也提交不了，直到 ${HEAL} 秒那几台重启回来。数据没丢，只是停了。`
            : `主和一台从被隔到少数一侧。旧主还以为自己是主，可它的新日志凑不够 3 台，提交不了；多数那边 ${ms(reelect)} 后选出了新主照常提交。网络恢复后，旧主看到更大的任期就退下，没提交的那段日志被新主的覆盖。`

  return (
    <Lab title="五台机器，坏几台还能写" hint="选在 0.7 秒出什么事，1.5 秒恢复。左图放慢了约 8 倍：蓝点是命令和心跳，橙点是拉票，空心红点是被网络吞掉的消息。" actions={<PlayButton playback={playback} />} onReset={() => setTrouble("leader")}>
      <LabStage>
        <div className="grid items-center gap-x-6 gap-y-4 @xl:grid-cols-[auto_minmax(0,1fr)]">
          <div>
            <RaftScene run={run} lines={lines} t={t} />
            <Legend
              items={[
                { label: "命令、心跳", color: trace.request },
                { label: "拉票", color: trace.latency },
                { label: "主", color: trace.second },
              ]}
            />
          </div>
          <Plot
            height={230}
            x={{ min: 0, max: END, label: "时间 (s)", ticks: [0, 0.5, 1, 1.5, 2] }}
            y={{ min: 0, max: 220, label: "已提交的命令 (条)" }}
            series={[
              { points: steps, step: true, label: "仿真", color: trace.second },
              { fn: (x) => Math.max(0, theoryAt(x)), label: "理论（不分票）", color: trace.theory, dashed: true },
            ]}
            lines={trouble === "none" ? [] : [{ x: FAULT, label: "出事" }, { x: HEAL, label: "恢复" }]}
            markers={[{ x: t, y: Math.min(220, now), color: trace.second }]}
          />
        </div>
      </LabStage>
      <LabControls columns={1}>
        <ControlField label="0.7 秒时">
          <Select value={trouble} onValueChange={(v) => setTrouble(v as Trouble)} aria-label="出什么事" options={TROUBLES} />
        </ControlField>
      </LabControls>
      <LabReadouts>
        <VsReadout label="出事后多久有新主" sim={trouble === "none" ? "—" : Number.isFinite(reelect) ? ms(reelect) : "选不出"} theory={trouble === "none" ? "—" : majorityLeft ? ms(E) : "选不出"} color={trace.second} note="理论不算分票" />
        <VsReadout label="出事期间提交了" sim={`${during} 条`} theory={`${Math.round(duringTheory)} 条`} color={trace.request} note={`0.7–1.5 秒，每秒来 ${RATE} 条，${trouble === "none" ? "全部" : `落在多数一侧的 ${Math.round(reach * 100)}%`}`} />
        <Readout label="还连在一起的" value={trouble === "split" ? "3 台 + 2 台" : `${alive} 台`} sub={majorityLeft ? "有一边够多数（3 台）" : "不够多数"} />
      </LabReadouts>
      <LabNote tone={trouble === "none" ? "neutral" : majorityLeft ? "good" : "bad"}>{note}</LabNote>
    </Lab>
  )
}
