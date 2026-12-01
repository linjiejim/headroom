import * as React from "react"
import { Lab, LabControls, LabNote, LabReadouts, LabStage, Plot, Readout, SliderField, VsReadout, formatSI, trace } from "@/lab"
import { T_MIN, electionTheory, electionTime } from "./raft"

/*
 * How long a Raft cluster is leaderless after the leader dies, against how much randomness goes into the election
 * timeout (150 ms plus a random part up to `spread`). Each point is the mean over 50 crashes at random moments
 * (Monte Carlo on ./raft.ts); the dashed line is the theory without split votes. With little randomness every
 * follower times out at once, they all stand, nobody gets a majority, and they try again: the dots climb far above
 * the line. Too much randomness and the first timeout simply comes later. Results are cached per slider value.
 */

const POINTS = [0, 0.01, 0.025, 0.05, 0.1, 0.15, 0.3]
const CAP = 3
const TRIALS = 50
const cache = new Map<number, ReturnType<typeof electionTime>>()
const at = (spread: number) => {
  const key = Math.round(spread * 1000)
  if (!cache.has(key)) cache.set(key, electionTime(key / 1000, TRIALS, 5, CAP))
  return cache.get(key)!
}
const ms = (s: number) => (s >= CAP ? `${CAP} s 以上` : formatSI(s, "s"))

export function ElectionLab() {
  const [spread, setSpread] = React.useState(0.15)
  const curve = React.useMemo(() => POINTS.map((p) => ({ x: p, y: at(p).mean })), [])
  const now = React.useMemo(() => at(spread), [spread])
  const theory = electionTheory(spread)
  const split = now.mean > theory * 1.5
  return (
    <Lab title="选举超时要有多随机" hint={`选举超时是 ${formatSI(T_MIN, "s")} 再加一段随机时间。拖这段随机的范围，看主挂掉后多久才有新主。`} onReset={() => setSpread(0.15)}>
      <LabStage>
        <Plot
          height={220}
          x={{ min: 0, max: 0.3, label: "随机部分的范围 (ms)", ticks: [0, 0.05, 0.1, 0.15, 0.2, 0.25, 0.3], format: (v) => `${Math.round(v * 1000)}` }}
          y={{ min: 0.1, max: CAP, log: true, label: "没有主的时间 (s)", ticks: [0.1, 0.2, 0.5, 1, 2, 3], format: (v) => `${v}` }}
          series={[{ fn: (x) => electionTheory(x), label: "理论（不分票）", color: trace.theory, dashed: true }]}
          markers={[...curve.map((p) => ({ x: p.x, y: Math.min(CAP, p.y), color: trace.second })), { x: spread, y: Math.min(CAP, now.mean), color: trace.second, label: `仿真 ${ms(now.mean)}` }]}
        />
      </LabStage>
      <LabControls columns={1}>
        <SliderField label="选举超时的随机部分" value={spread} onChange={(v) => setSpread(Math.round(v * 1000) / 1000)} min={0} max={0.3} step={0.005} format={(v) => `0–${Math.round(v * 1000)} ms`} color={trace.second} />
      </LabControls>
      <LabReadouts>
        <VsReadout label="没有主的时间（平均）" sim={ms(now.mean)} theory={ms(theory)} color={trace.second} note="理论不算分票" />
        <Readout label="中位数 · 最慢的一次" value={`${ms(now.p50)} · ${ms(Math.max(...now.times))}`} sub={`${TRIALS} 次主挂掉，随机时刻`} />
      </LabReadouts>
      <LabNote tone={split ? "bad" : spread > 0.2 ? "warn" : "good"}>
        {split
          ? `随机部分只有 ${Math.round(spread * 1000)} ms，比一次拉票的往返（约 20 ms）还短：几台从几乎同时超时，各投自己一票，谁也凑不够 3 票，只好重来，平均 ${ms(now.mean)} 才有主。`
          : spread > 0.2
            ? `随机得够了，但第一台超时本身也变晚了：平均 ${ms(now.mean)}。再加大随机部分，只会让每次换主都多等。`
            : `随机部分 ${Math.round(spread * 1000)} ms，比拉票的往返大得多：最先超时的那台通常能抢在别人之前拿到 3 票，平均 ${ms(now.mean)} 就有新主，接近不分票的理论值。`}
      </LabNote>
    </Lab>
  )
}
