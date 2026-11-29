import * as React from "react"
import { Lab, LabControls, LabNote, LabReadouts, LabStage, PlayButton, Readout, SliderField, SwitchField, VsReadout, dist, formatSI, mg1, percent, quantileSorted, simulateQueue, trace, usePlayback, useTime, type QueueRun } from "@/lab"
import { HolScene, replaySplit } from "./HolScene"

/*
 * Head-of-line blocking. 50 requests a second, 99% fast and 1% slow, both fixed lengths, with the mean held
 * at 10 ms: making the slow ones slower makes the fast ones faster, so the server stays 50% busy. In one
 * FIFO queue every request waits the same on average (Pollaczek–Khinchine on the mixture), so the fast
 * ones wait behind the slow ones. The switch replays the very same requests with the slow ones sent to a
 * second server of their own: the fast server becomes M/D/1 and its wait collapses, at the price of a
 * machine that is idle most of the time.
 */

const LAMBDA = 50
const MEAN = 0.01
const SHARE = 0.01
const COUNT = 80_000
const SEED = 3
/** Animation at a tenth of real time: an 8 ms request blinks, a 200 ms one sits for two seconds. */
const SLOW_MO = 0.1
const LOOP = 6

const ms = (s: number) => formatSI(s, "s")

interface ClassStats {
  fastWq: number
  slowWq: number
  fastP99: number
}

function classStats(run: QueueRun, slow: Uint8Array): ClassStats {
  const from = Math.floor(run.n * 0.1)
  let fq = 0
  let fn = 0
  let sq = 0
  let sn = 0
  const fw: number[] = []
  for (let i = from; i < run.n; i++) {
    const q = run.start[i] - run.arrive[i]
    if (slow[i]) {
      sq += q
      sn++
    } else {
      fq += q
      fn++
      fw.push(run.end[i] - run.arrive[i])
    }
  }
  return { fastWq: fn ? fq / fn : 0, slowWq: sn ? sq / sn : 0, fastP99: fw.length ? quantileSorted(Float64Array.from(fw).sort(), 0.99) : 0 }
}

export function HeadOfLineLab() {
  const [slowTime, setSlowTime] = React.useState(0.2)
  const [split, setSplit] = React.useState(false)
  const reset = () => {
    setSlowTime(0.2)
    setSplit(false)
  }
  const playback = usePlayback()
  const t = useTime(playback.playing, SLOW_MO)

  const fastTime = (MEAN - SHARE * slowTime) / (1 - SHARE)
  const mix = React.useMemo(
    () =>
      dist.mixture([
        { weight: 1 - SHARE, dist: dist.fixed(fastTime) },
        { weight: SHARE, dist: dist.fixed(slowTime) },
      ]),
    [fastTime, slowTime],
  )
  const mixed = React.useMemo(() => simulateQueue({ lambda: LAMBDA, service: mix, count: COUNT, seed: SEED }), [mix])
  // which requests are slow: their work is the long one (the two lengths are at least 10 ms apart)
  const slow = React.useMemo(() => {
    const cut = (fastTime + slowTime) / 2
    const out = new Uint8Array(mixed.n)
    for (let i = 0; i < mixed.n; i++) out[i] = mixed.end[i] - mixed.start[i] > cut ? 1 : 0
    return out
  }, [mixed, fastTime, slowTime])
  // replayed only while the switch is on: the same requests, the slow ones on a server of their own
  const separate = React.useMemo(() => (split ? replaySplit(mixed, slow) : null), [mixed, slow, split])
  const run = separate ?? mixed
  const stats = React.useMemo(() => classStats(run, slow), [run, slow])

  const theory = split
    ? { fast: mg1(LAMBDA * (1 - SHARE), fastTime, 0).Wq, slow: mg1(LAMBDA * SHARE, slowTime, 0).Wq }
    : { fast: mg1(LAMBDA, mix.mean, mix.cv).Wq, slow: mg1(LAMBDA, mix.mean, mix.cv).Wq }
  const slowWork = (SHARE * slowTime) / MEAN
  const baseline = mg1(LAMBDA, MEAN, 0).Wq

  // start the loop just before the first slow request after the warm-up, so there is something to see
  const T0 = React.useMemo(() => {
    for (let i = Math.floor(mixed.n * 0.1); i < mixed.n; i++) if (slow[i]) return mixed.arrive[i] - 0.5
    return mixed.arrive[Math.floor(mixed.n * 0.1)]
  }, [mixed, slow])
  const now = T0 + (t % LOOP)

  const tone = split ? "good" : slowWork >= 0.3 ? "bad" : slowWork >= 0.1 ? "warn" : "neutral"
  return (
    <Lab
      title="一个慢请求堵住一整队"
      hint="拖动慢请求的时长：快请求会跟着变快，平均始终是 10 毫秒，工作量始终够一台服务器忙 50%。动画放慢了 10 倍，粉色的大点是慢请求。"
      actions={<PlayButton playback={playback} />}
      onReset={reset}
    >
      <LabStage>
        <HolScene run={run} t={now} slow={slow} split={split} />
      </LabStage>
      <LabControls>
        <SliderField label="慢请求要多久（占 1%）" value={slowTime} onChange={setSlowTime} min={0.02} max={0.5} log unit="s" color={trace.third} />
        <SwitchField label="慢请求单独一台服务器" hint="同样的请求，慢的另排一条队" checked={split} onChange={setSplit} />
      </LabControls>
      <LabReadouts>
        <Readout label="处理时间" value={`快 ${ms(fastTime)} · 慢 ${ms(slowTime)}`} color={trace.second} sub={`平均 10 ms，C = ${mix.cv.toFixed(2)}`} />
        <VsReadout label="快请求平均排队" sim={ms(stats.fastWq)} theory={ms(theory.fast)} color={trace.request} />
        <VsReadout label="慢请求平均排队" sim={ms(stats.slowWq)} theory={ms(theory.slow)} color={trace.third} />
        <Readout label="快请求 p99 响应（仿真）" value={ms(stats.fastP99)} color={trace.latency} />
        <Readout
          label="服务器利用率"
          value={split ? `A ${percent(run.stats.utilization[0])} · B ${percent(run.stats.utilization[1])}` : percent(run.stats.utilization[0])}
          color={trace.capacity}
          sub={split ? "B 大部分时间闲着" : `慢请求占了 ${percent(slowWork)} 的时间`}
        />
      </LabReadouts>
      <LabNote tone={tone}>
        {split
          ? `快请求不再排在慢请求后面，平均只排 ${ms(stats.fastWq)}。代价是多了一台服务器 B，它 ${percent(1 - run.stats.utilization[1])} 的时间闲着；慢请求只剩一台，两个挨着来时，后一个要等前一个做完。`
          : slowWork < 0.05
            ? `慢请求只比快请求慢一点，和人人都是 10 ms 差不多：平均排队 ${ms(theory.fast)}。`
            : `每 100 个请求只有 1 个慢的，却占了服务器 ${percent(slowWork)} 的时间。它一开始处理，后面来的快请求全得等：快请求平均排队 ${ms(stats.fastWq)}，是它自己处理时间的 ${(stats.fastWq / fastTime).toFixed(1)} 倍。人人都是 10 ms 时只排 ${ms(baseline)}。`}
      </LabNote>
    </Lab>
  )
}
