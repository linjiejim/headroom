import * as React from "react"
import { Lab, LabControls, LabNote, LabReadouts, LabStage, PlayButton, Plot, Readout, SliderField, Tex, VsReadout, dist, formatSI, mm1, percent, simulateQueue, trace, usePlayback, useTime } from "@/lab"
import { QueueScene } from "./QueueScene"

/** Mean service time: one request takes 100 ms of the server's time on average. */
const S = 0.1
/** The animation runs at a quarter of real time, so single requests can be followed. */
const SLOW = 0.25
/** Start the picture after the queue has filled from empty, and loop this many simulated seconds. */
const T0 = 30
const LOOP = 120

const ms = (s: number) => formatSI(s, "s")

/** Sim points along the curve: the dots that land on the theory line. Computed once per page load (~70 ms). */
let simCurve: { x: number; y: number }[] | null = null
function useSimCurve() {
  return React.useMemo(
    () =>
      (simCurve ??= [0.2, 0.4, 0.6, 0.7, 0.8, 0.85, 0.9].map((rho) => {
        const run = simulateQueue({ lambda: rho / S, service: dist.exponential(S), count: 60_000, seed: 3 })
        return { x: rho, y: run.stats.meanW * 1000 }
      })),
    [],
  )
}

/**
 * M/M/1 at a utilisation you set: the live queue, and mean response time against utilisation with the
 * theory curve W = S / (1 − ρ). The readouts put the simulated mean and p99 beside the formula's.
 */
export function UtilizationLab({ compact }: { /** Shorter version for the home page. */ compact?: boolean }) {
  const [rho, setRho] = React.useState(0.8)
  const playback = usePlayback()
  const t = useTime(playback.playing, SLOW)
  const run = React.useMemo(() => simulateQueue({ lambda: rho / S, service: dist.exponential(S), count: 100_000, seed: 7 }), [rho])
  const theory = mm1(rho / S, S)
  const curve = useSimCurve()
  const now = T0 + (t % LOOP)
  const slow = theory.W / S

  const tone = rho >= 0.9 ? "bad" : rho >= 0.8 ? "warn" : "neutral"
  return (
    <Lab
      title="一台服务器前的队伍"
      hint={compact ? undefined : "拖动利用率。动画放慢了 4 倍：每个点是一个请求，平均要处理 100 毫秒。右图的圆点是仿真结果，虚线是公式。"}
      actions={<PlayButton playback={playback} />}
      onReset={() => setRho(0.8)}
    >
      <LabStage>
        <div className="grid items-center gap-x-6 gap-y-4 @xl:grid-cols-[auto_minmax(0,1fr)]">
          <QueueScene run={run} t={now} serverSub={() => `利用率 ${percent(rho)}`} />
          <Plot
            height={compact ? 180 : 210}
            x={{ min: 0, max: 1, label: "利用率", format: (v) => `${Math.round(v * 100)}%`, ticks: [0, 0.2, 0.4, 0.6, 0.8, 1] }}
            y={{ min: 0, max: 2000, label: "平均响应时间 (ms)" }}
            series={[{ fn: (x) => (x < 1 ? (S / (1 - x)) * 1000 : Number.NaN), label: "理论 S/(1−ρ)", color: trace.latency, dashed: true }]}
            markers={[
              ...curve.map((p) => ({ x: p.x, y: p.y, color: trace.latency })),
              { x: rho, y: Math.min(2000, run.stats.meanW * 1000), label: ms(run.stats.meanW), color: trace.latency },
            ]}
            lines={[{ x: 0.8, label: "80%" }]}
          />
        </div>
      </LabStage>
      <LabControls columns={1}>
        <SliderField label="利用率 ρ（服务器有多少时间在干活）" value={rho} onChange={setRho} min={0.1} max={0.98} step={0.01} format={(v) => percent(v)} color={trace.request} />
      </LabControls>
      {compact ? (
        <LabNote tone={tone}>
          <Tex>{`W = \\frac{S}{1-\\rho} = \\frac{100\\,\\mathrm{ms}}{1-${rho.toFixed(2)}} = ${Math.round(theory.W * 1000)}\\,\\mathrm{ms}`}</Tex>
        </LabNote>
      ) : (
        <>
          <LabReadouts>
            <Readout label="到达速率 λ" value={`${(rho / S).toFixed(1)} 个/秒`} color={trace.request} sub={`处理能力 ${(1 / S).toFixed(0)} 个/秒`} />
            <VsReadout label="平均响应时间" sim={ms(run.stats.meanW)} theory={ms(theory.W)} color={trace.latency} />
            <VsReadout label="p99 响应时间" sim={ms(run.stats.p99)} theory={ms(theory.quantileW!(0.99))} color={trace.latency} />
            <VsReadout label="平均在排队的请求" sim={(run.stats.meanWq * (rho / S)).toFixed(1)} theory={theory.Lq.toFixed(1)} />
          </LabReadouts>
          <LabNote tone={tone}>
            {rho < 0.5
              ? `利用率 ${percent(rho)}：大多数请求一来就有人处理，响应时间是处理时间的 ${slow.toFixed(1)} 倍。`
              : rho < 0.8
                ? `利用率 ${percent(rho)}：响应时间已经是处理时间的 ${slow.toFixed(1)} 倍，多出来的都在排队。`
                : rho < 0.9
                  ? `利用率 ${percent(rho)}：响应时间是处理时间的 ${slow.toFixed(1)} 倍。再加一点流量，等待就要翻倍。`
                  : `利用率 ${percent(rho)}：响应时间是处理时间的 ${slow.toFixed(0)} 倍，p99 超过 ${ms(theory.quantileW!(0.99))}。仿真值也开始大幅晃动：队伍时长时短，很久才能平均下来。`}
          </LabNote>
        </>
      )}
    </Lab>
  )
}
