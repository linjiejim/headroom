import * as React from "react"
import { Lab, LabControls, LabNote, LabReadouts, LabStage, SliderField, Timing, VsReadout, formatCount, percent, sig, trace, type Level, type TimingSpan } from "@/lab"
import { CYCLE, DOWN, PER_SERVER, RISE, SERVERS, flakyTimeline, healthTheory, simulateHealth, type HealthSettings } from "./health"

/*
 * Probe interval, failures in a row before removal, and how often a healthy server fails a probe anyway.
 * The timing diagram is the flaky server probe by probe: what it really is, what the probe said, whether
 * the balancer kept sending it traffic. Highlighted spans are where it was down but still in rotation.
 * The readouts put the probe-by-probe simulation (six hours of the flaky server, a day of 19 healthy
 * ones) beside the formulas in ./health.ts.
 */

const INITIAL: HealthSettings = { interval: 10, fails: 3, q: 0.01 }
const SLOTS = 36

const times = (v: number) => (v < 0.01 ? "不到 0.01" : sig(v, 2))
const secs = (s: number) => (s < 60 ? `${sig(s, s < 10 ? 2 : 3)} 秒` : `${sig(s / 60, 2)} 分钟`)

function spansOf(up: boolean[], inRotation: boolean[]): TimingSpan[] {
  const out: TimingSpan[] = []
  let from = -1
  for (let i = 0; i <= up.length; i++) {
    const bad = i < up.length && !up[i] && inRotation[i]
    if (bad && from < 0) from = i
    if (!bad && from >= 0) {
      out.push({ from, to: i, label: i - from >= 3 ? "打到坏机器" : "错", highlight: true })
      from = -1
    }
  }
  return out
}

export function HealthCheckLab() {
  const [s, setS] = React.useState<HealthSettings>(INITIAL)
  const set = (k: keyof HealthSettings) => (v: number) => setS((p) => ({ ...p, [k]: k === "fails" ? Math.round(v) : v }))
  const sim = React.useMemo(() => simulateHealth(s), [s])
  const th = healthTheory(s)
  const { probes } = React.useMemo(() => flakyTimeline(s, SLOTS), [s])
  const up = probes.map((p) => p.up)
  const rot = probes.map((p) => p.inRotation)
  const lv = (b: boolean): Level => (b ? 1 : 0)

  let tone: "neutral" | "good" | "warn" | "bad" = "neutral"
  let note: string
  if (!th.caught) {
    tone = "bad"
    note = `要连续 ${s.fails} 次失败才摘，至少要 ${secs((s.fails - 1) * s.interval)}，可这台每次只坏 ${DOWN} 秒：还没摘掉它就自己好了。它坏着的每一秒都在接请求，每小时 ${formatCount(th.errorsPerHour)} 个打在它身上。`
  } else if (th.falsePerDay >= 24) {
    tone = "warn"
    note = `坏机器 ${secs(th.detect)} 就能发现，可健康的机器也一天被误摘 ${formatCount(sim.falsePerDay)} 次：偶尔一次探测失败（概率 ${percent(s.q, 1)}）就足够凑出 ${s.fails} 次连败。每次误摘至少要 ${RISE} 次探测才放回来，这段时间它白白闲着。`
  } else {
    note = `平均 ${secs(th.detect)} 发现一台挂了，(F − ½) × 间隔；这期间它照样在接请求。健康机器一天被误摘约 ${times(th.falsePerDay)} 次。想发现得更快，就要缩短间隔或少等一次：间隔减半，误摘翻倍；少等一次，误摘乘上 1/q（现在是 ${Math.round(1 / s.q)} 倍）。`
  }
  if (th.caught && s.q ** s.fails > 0.01) note += ` 误判这么多时，坏机器有时在坏之前就被误摘了，所以仿真的出错数比公式少。`

  return (
    <Lab
      title="多久发现一台坏了"
      hint={`${SERVERS} 台机器，每台每秒 ${PER_SERVER} 个请求，其中一台每 ${CYCLE / 60} 分钟会坏 ${DOWN} 秒。拖探测间隔、连败几次才摘、健康机器的误判率。时序图是那台坏机器，一格一次探测。`}
      onReset={() => setS(INITIAL)}
    >
      <LabStage>
        <Timing
          signals={[
            { label: "实际", values: up.map(lv), color: trace.good },
            { label: "探测", values: probes.map((p) => lv(p.pass)), color: trace.request },
            { label: "接流量", values: rot.map(lv), color: trace.capacity },
          ]}
          spans={spansOf(up, rot)}
          minSlot={9}
          ariaLabel={`坏机器的 ${SLOTS} 次探测：真实状态、探测结果、负载均衡是否还在给它发请求`}
        />
        <p className="mt-2 text-caption text-muted-foreground">{`每格一次探测，${secs(s.interval)}。实际：机器好不好；探测：这次探测通没通过；接流量：负载均衡还给不给它发请求。高 = 是。高亮的格子：机器坏着，还在接流量。`}</p>
      </LabStage>
      <LabControls columns={3}>
        <SliderField label="探测间隔" value={s.interval} onChange={set("interval")} min={1} max={30} log format={(v) => `${sig(v, 2)} 秒`} color={trace.request} />
        <SliderField label="连续失败几次才摘" value={s.fails} onChange={set("fails")} min={1} max={5} step={1} format={(v) => `${v} 次`} color={trace.capacity} />
        <SliderField label="健康机器一次探测失败的概率" value={s.q} onChange={set("q")} min={0.001} max={0.05} log format={(v) => percent(v, 1)} color={trace.error} />
      </LabControls>
      <LabReadouts>
        <VsReadout label="发现挂了要多久" sim={th.caught && Number.isFinite(sim.detect) ? secs(sim.detect) : "抓不住"} theory={th.caught ? secs(th.detect) : "抓不住"} color={trace.latency} />
        <VsReadout label="每小时打到坏机器上" sim={formatCount(sim.errorsPerHour, "个")} theory={formatCount(th.errorsPerHour, "个")} color={trace.error} />
        <VsReadout label="每天误摘健康机器" sim={`${formatCount(sim.falsePerDay)} 次`} theory={`${times(th.falsePerDay)} 次`} color={trace.capacity} />
      </LabReadouts>
      <LabNote tone={tone}>{note}</LabNote>
    </Lab>
  )
}
