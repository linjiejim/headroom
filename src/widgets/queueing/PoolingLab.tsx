import * as React from "react"
import { ControlField, Lab, LabControls, LabNote, LabReadouts, LabStage, PlayButton, Plot, Readout, Segmented, SliderField, VsReadout, dist, formatSI, mmc, percent, separateQueues, simulateQueue, trace, usePlayback, useTime } from "@/lab"
import { QueueScene } from "./QueueScene"

/*
 * c servers at utilisation ρ each, mean service time 100 ms (exponential), arranged two ways:
 * every server with its own queue and arrivals spread at random (c independent M/M/1), or one queue that
 * the next free server takes from (M/M/c, Erlang C). Same machines, same load; only the queue changes.
 * The plot draws both theory curves against utilisation with the simulated point of the chosen mode.
 */

type Mode = "separate" | "shared"

const S = 0.1
const COUNT = 100_000
const SEED = 7
const SLOW = 0.25
const T0 = 30
const LOOP = 120
const Y_MAX = 2000

const ms = (s: number) => formatSI(s, "s")
const name = (m: Mode) => (m === "shared" ? "一条队" : "各排各的")
const theoryOf = (m: Mode, rho: number, c: number) => (m === "shared" ? mmc((rho * c) / S, S, c) : separateQueues((rho * c) / S, S, c))

export function PoolingLab() {
  const [mode, setMode] = React.useState<Mode>("separate")
  const [c, setC] = React.useState(4)
  const [rho, setRho] = React.useState(0.8)
  const reset = () => {
    setMode("separate")
    setC(4)
    setRho(0.8)
  }
  const playback = usePlayback()
  const t = useTime(playback.playing, SLOW)
  const lambda = (rho * c) / S
  const run = React.useMemo(
    () => simulateQueue({ lambda, service: dist.exponential(S), servers: c, routing: mode === "shared" ? "shared" : "random", count: COUNT, seed: SEED }),
    [lambda, c, mode],
  )
  const other: Mode = mode === "shared" ? "separate" : "shared"
  const theory = theoryOf(mode, rho, c)
  const alt = theoryOf(other, rho, c)
  const sep = theoryOf("separate", rho, c)
  const sh = theoryOf("shared", rho, c)
  const gain = sep.Wq / sh.Wq
  const now = T0 + (t % LOOP)

  return (
    <Lab
      title="同样几台服务器，两种排法"
      hint="切换排法，拖动台数和利用率。动画放慢了 4 倍：每个点是一个请求，平均处理 100 毫秒。图里两条虚线是两种排法的公式，圆点是当前设置的仿真。"
      actions={<PlayButton playback={playback} />}
      onReset={reset}
    >
      <LabStage>
        <div className="grid items-center gap-x-6 gap-y-4 @xl:grid-cols-[auto_minmax(0,1fr)]">
          <QueueScene run={run} t={now} shared={mode === "shared"} serverLabel={(k) => String.fromCharCode(65 + k)} label={mode === "shared" ? `${c} 台服务器共用一条队` : `${c} 台服务器各排各的队`} />
          <Plot
            height={230}
            x={{ min: 0, max: 1, label: "每台的利用率", format: (v) => `${Math.round(v * 100)}%`, ticks: [0, 0.2, 0.4, 0.6, 0.8] }}
            y={{ min: 0, max: Y_MAX, label: "平均响应时间 (ms)" }}
            series={[
              { fn: (x) => (x < 1 ? theoryOf("separate", x, c).W * 1000 : Number.NaN), label: "理论·各排各的", color: trace.latency, dashed: true },
              { fn: (x) => (x < 1 ? theoryOf("shared", x, c).W * 1000 : Number.NaN), label: `理论·一条队（${c} 台）`, color: trace.second, dashed: true },
            ]}
            // no label on the dot: on a phone two steep curves leave it no room, and the readouts below give the number
            markers={[{ x: rho, y: Math.min(Y_MAX, run.stats.meanW * 1000), color: mode === "shared" ? trace.second : trace.latency }]}
            lines={[{ x: 0.8, label: "80%" }]}
          />
        </div>
      </LabStage>
      <LabControls columns={3}>
        <ControlField label="排法">
          <Segmented<Mode>
            value={mode}
            onValueChange={setMode}
            aria-label="排法"
            options={[
              { value: "separate", label: "各排各的" },
              { value: "shared", label: "一条队" },
            ]}
          />
        </ControlField>
        <SliderField label="服务器台数 c" value={c} onChange={setC} min={2} max={8} step={1} format={(v) => `${v} 台`} color={trace.capacity} />
        <SliderField label="每台的利用率 ρ" value={rho} onChange={setRho} min={0.1} max={0.95} step={0.01} format={(v) => percent(v)} color={trace.request} />
      </LabControls>
      <LabReadouts>
        <VsReadout label={`平均响应时间（${name(mode)}）`} sim={ms(run.stats.meanW)} theory={ms(theory.W)} color={trace.latency} />
        <VsReadout label="p99 响应时间" sim={ms(run.stats.p99)} theory={ms(theory.quantileW!(0.99))} color={trace.latency} />
        <VsReadout label="需要排队的比例" sim={percent(run.stats.waitedShare)} theory={percent(theory.pWait)} />
        <Readout label={`换成${name(other)}（理论）`} value={ms(alt.W)} sub={`p99 ${ms(alt.quantileW!(0.99))}`} />
      </LabReadouts>
      <LabNote tone={mode === "shared" ? "good" : rho >= 0.8 ? "warn" : "neutral"}>
        {mode === "shared"
          ? sh.Wq < 0.001
            ? `一条队：谁先空下来谁接下一个，只要还有一台闲着就没人排队。利用率这么低，几乎没人要等；各排各的平均还要排 ${ms(sep.Wq)}。`
            : `一条队：谁先空下来谁接下一个，只要还有一台闲着就没人排队。平均排队 ${ms(sh.Wq)}，各排各的要 ${ms(sep.Wq)}，差 ${gain.toFixed(1)} 倍。每台的利用率一点没变。`
          : `各排各的：常常是一台闲着，旁边那台却排着队，请求换不了队。每台都是一个独立的 M/M/1，平均排队 ${ms(sep.Wq)}，和台数无关。`}
      </LabNote>
    </Lab>
  )
}
