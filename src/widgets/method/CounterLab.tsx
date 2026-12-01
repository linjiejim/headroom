import * as React from "react"
import { ControlField, Lab, LabControls, LabNote, LabReadouts, LabStage, Plot, Readout, Segmented, SliderField, VsReadout, formatCount, formatDuration, percent, trace } from "@/lab"
import { BURST, MEMORY_OP, ROW_LOCK, counterTheory, likeTime, simulateCounter, type CounterMode, type CounterSettings } from "./counter"

/*
 * Where a hot photo's like count lives. The plot is the mean time a like spends at the counter against likes
 * per second, one curve per design (theory, over a one-minute burst); the dot is the simulated burst at the
 * current settings.
 */

const INITIAL: CounterSettings = { likes: 1000, mode: "row", shards: 8, flush: 1 }
const MODES: { value: CounterMode; label: string }[] = [
  { value: "row", label: "一行" },
  { value: "sharded", label: "分几行" },
  { value: "buffered", label: "内存里攒着" },
]
const COLORS: Record<CounterMode, string> = { row: trace.error, sharded: trace.capacity, buffered: trace.good }
const Y_MIN = 5e-6
const Y_MAX = 300
const time = (v: number) => formatDuration(v, 2)
const tick = (v: number) => (v >= 1 ? `${v}s` : v >= 1e-3 ? `${Math.round(v * 1e3)}ms` : `${Math.round(v * 1e6)}μs`)
const perSec = (v: number) => `${formatCount(v)} 次/秒`
const clampY = (v: number) => Math.min(Y_MAX, Math.max(Y_MIN, v))

export function CounterLab() {
  const [s, setS] = React.useState<CounterSettings>(INITIAL)
  const d = React.useDeferredValue(s)
  const sim = React.useMemo(() => simulateCounter(d), [d])
  const th = counterTheory(d)
  const overloaded = th.rho >= 1

  const series = [
    { fn: (x: number) => clampY(likeTime(x, ROW_LOCK)), label: "一行", color: COLORS.row, dashed: d.mode !== "row" },
    { fn: (x: number) => clampY(likeTime(x / d.shards, ROW_LOCK)), label: `分 ${d.shards} 行`, color: COLORS.sharded, dashed: d.mode !== "sharded" },
    { fn: (x: number) => clampY(likeTime(x, MEMORY_OP)), label: "内存", color: COLORS.buffered, dashed: d.mode !== "buffered" },
  ]

  let note: string
  let tone: "bad" | "warn" | "good"
  if (overloaded) {
    tone = "bad"
    note = `每次加 1 都要锁住同一行 ${time(ROW_LOCK)}，这一行每秒最多加 ${formatCount(th.capacity)} 次。每秒来 ${formatCount(d.likes)} 个赞，排队越排越长：一分钟后，平均一个赞要等 ${time(sim.time)}。真实的数据库早就报锁等待超时了，用户看到的是「点赞失败」。`
  } else if (d.mode === "buffered") {
    tone = th.lostMax > 1000 ? "warn" : "good"
    note = `每个赞只在内存里加 1，数据库每 ${time(d.flush)} 才写一次。代价有两个：数据库里的数最多落后 ${time(d.flush)}；内存那台机器挂了，没写下去的赞就丢了，平均丢 ${formatCount(sim.lost)} 个，最多 ${formatCount(th.lostMax)} 个。点赞数可以接受，余额不行。`
  } else if (d.mode === "sharded") {
    tone = th.rho > 0.7 ? "warn" : "good"
    note = `赞随机落到 ${d.shards} 行中的一行，每行只扛 ${formatCount(d.likes / d.shards)} 次/秒，利用率 ${percent(th.rho)}，一共能扛 ${formatCount(th.capacity)} 次/秒。代价在读：显示点赞数要把 ${d.shards} 行加起来，而看的人比点赞的人多得多。`
  } else {
    tone = th.rho > 0.7 ? "warn" : "good"
    note = `这一行利用率 ${percent(th.rho)}，还扛得住。可它的上限是每秒 ${formatCount(th.capacity)} 次，和照片有多火没关系：下一张火起来的照片就会越过去。`
  }

  return (
    <Lab
      title="一张火了的照片，点赞数放在哪"
      hint={`推送后的一分钟里，同一张照片每秒收到很多赞。数据库里改一行要锁住它 ${time(ROW_LOCK)}。拖每秒的点赞数，换一种存法，看一个赞要等多久、要付什么代价。`}
      onReset={() => setS(INITIAL)}
    >
      <LabStage plain>
        <Plot
          height={220}
          x={{ min: 10, max: 10_000, log: true, label: "这张照片每秒收到的赞", ticks: [10, 100, 1000, 10_000], format: (v) => formatCount(v) }}
          y={{ min: Y_MIN, max: Y_MAX, log: true, label: "一个赞平均要等多久", ticks: [1e-5, 1e-3, 0.1, 10], format: tick }}
          series={series}
          lines={[{ x: 1 / ROW_LOCK, label: "一行的上限" }]}
          markers={[{ x: d.likes, y: clampY(sim.time), label: `仿真 ${time(sim.time)}`, color: COLORS[d.mode] }]}
        />
      </LabStage>
      <LabControls columns={2}>
        <ControlField label="点赞数怎么存" className="col-span-full">
          <Segmented<CounterMode> aria-label="点赞数怎么存" value={s.mode} onValueChange={(v) => v && setS((p) => ({ ...p, mode: v }))} options={MODES} />
        </ControlField>
        <SliderField label="每秒点赞" value={s.likes} onChange={(v) => setS((p) => ({ ...p, likes: v }))} min={10} max={5000} log format={perSec} color={trace.request} />
        {s.mode === "buffered" ? (
          <SliderField label="多久写一次数据库" value={s.flush} onChange={(v) => setS((p) => ({ ...p, flush: v }))} min={0.1} max={10} log format={time} color={COLORS.buffered} />
        ) : (
          <SliderField label="分成几行" value={s.shards} onChange={(v) => setS((p) => ({ ...p, shards: Math.round(v) }))} min={1} max={64} log format={(v) => `${Math.round(v)} 行`} color={COLORS.sharded} disabled={s.mode !== "sharded"} />
        )}
      </LabControls>
      <LabReadouts>
        <VsReadout label="一个赞平均等" sim={time(sim.time)} theory={time(th.time)} color={COLORS[d.mode]} note={`持续 ${BURST} 秒`} />
        <VsReadout label="最忙那一处的利用率" sim={percent(sim.rho)} theory={overloaded ? `${percent(th.rho)}（超载）` : percent(th.rho)} color={trace.capacity} />
        <Readout label="数据库每秒写" value={perSec(th.dbWrites)} sub={d.mode === "buffered" ? "攒够一批写一次" : "每个赞写一次"} />
        <Readout label="显示点赞数要读" value={`${th.readRows} 行`} sub={d.mode === "sharded" ? "把几行加起来" : "读一行"} />
        <VsReadout label="宕机丢掉的赞" sim={formatCount(sim.lost)} theory={formatCount(th.lostMean)} color={trace.error} note={d.mode === "buffered" ? `最多 ${formatCount(th.lostMax)}` : "写进数据库才算数"} />
      </LabReadouts>
      <LabNote tone={tone}>{note}</LabNote>
    </Lab>
  )
}
