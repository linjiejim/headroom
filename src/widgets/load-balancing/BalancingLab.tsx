import * as React from "react"
import { BalancerNode, ControlField, FlowMap, Label, Lab, LabControls, LabNote, LabReadouts, LabStage, PlayButton, Pipe, Plot, Readout, Segmented, ServerNode, SliderField, VsReadout, formatSI, percent, snapshot, trace, usePlayback, useTime, type QueueRun } from "@/lab"
import { N, SLOW_SPEED, STRATEGIES, S, balance, balanceTheory, capacityOf, isSlow, p99Curves, type Strategy } from "./balancing"

/*
 * Ten servers, some slow, one balancing rule. Left: the live queues from the simulation. Right: p99
 * against cluster utilisation for all four rules (solid, simulated), with the formulas for random and
 * round-robin dashed, and a dot where the settings are.
 *
 * Servers, 340 × 262, rows 24 apart from y 22:
 *   LB BalancerNode (32, mid) 44 × 32 → right port (54, mid) → bus x 68 → row pipe to x 80
 *   overflow "+N" x 112 (end) · queue cells x 116 … 210 (8 of 10 + 2) · pipe 212 → 224
 *   server ServerNode (244, row) 40 × 18 · reading x 270 (start)
 */

const INITIAL = { strategy: "round-robin" as Strategy, slow: 2, rho: 0.7 }
const SLOTS = 8
const TOP = 22
const ROW = 24
/** The animation runs at a fifth of real time; the picture starts once the queues have had time to form. */
const SLOW_MO = 0.2
const T0 = 40
const LOOP = 60
const Y_MAX = 20

const ms = (s: number) => (Number.isFinite(s) ? formatSI(s, "s") : "无穷大")
const name = (k: number) => String.fromCharCode(65 + k)

function Servers({ run, t, slow }: { run: QueueRun; t: number; slow: number }) {
  // overloaded slow servers queue thousands: look back over the whole run
  const snap = snapshot(run, t, false, run.n)
  const ys = Array.from({ length: N }, (_, k) => TOP + k * ROW)
  const mid = (ys[0] + ys[N - 1]) / 2
  const util = run.stats.utilization
  return (
    <FlowMap width={340} height={TOP + N * ROW} label={`负载均衡把请求分给 ${N} 台服务器，其中 ${slow} 台慢一倍`}>
      <BalancerNode x={32} y={mid} w={44} h={32} label="LB" />
      <Pipe points={[[54, mid], [68, mid]]} arrow={false} />
      <path d={`M68 ${ys[0]}V${ys[N - 1]}`} />
      {ys.map((y, k) => {
        const q = snap.waiting[k].length
        const shown = Math.min(SLOTS, q)
        const slowK = isSlow(k, slow)
        const hot = util[k] > 0.97
        return (
          <g key={k}>
            <Pipe points={[[68, y], [80, y]]} />
            {q > SLOTS && (
              <Label x={112} y={y + 4} anchor="end" size={12} weight={600} color={trace.request}>
                {`+${q - SLOTS}`}
              </Label>
            )}
            {Array.from({ length: SLOTS }, (_, i) => (
              <rect key={i} x={116 + i * 12} y={y - 6} width={10} height={12} rx={2} stroke="none" fill={i >= SLOTS - shown ? trace.request : "var(--muted)"} />
            ))}
            <Pipe points={[[212, y], [224, y]]} />
            <ServerNode x={244} y={y} w={40} h={18} label={name(k)} busy={snap.serving[k] >= 0} status={hot ? "hot" : "ok"} />
            <Label x={270} y={y + 4} anchor="start" size={12} muted={!hot} color={hot ? trace.error : undefined}>
              {`${slowK ? "慢 · " : ""}ρ ${percent(util[k])}`}
            </Label>
          </g>
        )
      })}
    </FlowMap>
  )
}

export function BalancingLab() {
  const [strategy, setStrategy] = React.useState<Strategy>(INITIAL.strategy)
  const [slow, setSlow] = React.useState(INITIAL.slow)
  const [rho, setRho] = React.useState(INITIAL.rho)
  const reset = () => {
    setStrategy(INITIAL.strategy)
    setSlow(INITIAL.slow)
    setRho(INITIAL.rho)
  }
  const playback = usePlayback()
  const t = useTime(playback.playing, SLOW_MO)
  const run = React.useMemo(() => balance(strategy, slow, rho), [strategy, slow, rho])
  const curves = React.useMemo(() => p99Curves(slow), [slow])
  const th = balanceTheory(strategy, slow, rho)
  const label = STRATEGIES.find((s) => s.value === strategy)!.label
  const lambda = rho * capacityOf(slow)
  const slowRho = slow ? (lambda / N) * (S / SLOW_SPEED) : 0
  const simP99 = run.stats.p99
  // random and round-robin past a slow server's capacity: the queue has no steady state, whatever one finite run says
  const stuck = th ? !th.stable : false
  const shown = (v: number) => (stuck ? "越排越长" : ms(v))

  const plotTheory = (st: "random" | "round-robin") =>
    ({
      points: Array.from({ length: 60 }, (_, i) => {
        const r = 0.3 + (0.65 * i) / 59
        const v = balanceTheory(st, slow, r)!.p99
        return [r, Number.isFinite(v) && v <= Y_MAX ? v : Number.NaN] as [number, number]
      }),
      label: `${st === "random" ? "随机" : "轮询"}（理论）`,
      color: st === "random" ? trace.second : trace.latency,
      dashed: true,
    }) as const

  let tone: "neutral" | "good" | "warn" | "bad" = "neutral"
  let note: string
  if (strategy === "random" || strategy === "round-robin") {
    if (slow && slowRho >= 1) {
      tone = "bad"
      note = `${label}不看机器忙不忙，慢的 ${slow} 台和快的一样分到 1/${N} 的请求，可它们只有一半的处理能力：利用率要到 ${percent(slowRho)}，超过 100%，队伍只会越排越长。集群总共才用了 ${percent(rho)}，p99 已经没有上限。`
    } else if (slow) {
      tone = "warn"
      note = `慢的 ${slow} 台分到的请求和快的一样多，利用率 ${percent(slowRho)}，p99 几乎全由它们决定。集群总利用率再涨到 ${percent(1 / (slowRho / rho))}，它们就撑不住了。`
    } else {
      note = `机器一样快时，${label}${strategy === "round-robin" ? "比随机好一点：每台每隔 10 个请求轮到一次，到达比随机更均匀" : "相当于每台各自一条 M/M/1 队"}。可它们都不看队伍长短，一台偶然排长了也照样往里塞。`
    }
  } else if (strategy === "least") {
    tone = "good"
    note = `每次都发给手上请求最少的那台：慢机器积压一点就少分给它。${slow ? `慢的 ${slow} 台利用率降到 ${percent(Math.min(...run.stats.utilization.slice(N - slow)))} 左右，` : ""}p99 是四种里最低的。代价是负载均衡要知道每台此刻的连接数：一台负载均衡好办，几十台各看各的、信息又有延迟时，会一起扑向同一台刚空下来的机器。`
  } else {
    tone = "good"
    note = `随机挑两台，发给其中闲的那台：只看两台、信息旧一点也不怕，效果却接近最少连接。${slow ? "慢机器只要排得比随便哪台长，就会被比下去。" : ""}只多看一台，排长队的机器就少得多。`
  }

  return (
    <Lab
      title="十台机器，四种分法"
      hint="切换分发策略，拖慢机器的台数和集群的总利用率。左边是仿真里此刻的队伍，动画放慢了 5 倍；右图是四种策略的 p99，实线是仿真，虚线是轮询和随机的公式。"
      actions={<PlayButton playback={playback} />}
      onReset={reset}
    >
      <LabStage>
        <div className="grid items-center gap-x-6 gap-y-4 @xl:grid-cols-[auto_minmax(0,1fr)]">
          <Servers run={run} t={T0 + (t % LOOP)} slow={slow} />
          <Plot
            height={250}
            x={{ min: 0.3, max: 0.95, label: "集群总利用率", format: (v) => `${Math.round(v * 100)}%`, ticks: [0.3, 0.5, 0.7, 0.9] }}
            y={{ min: 0.1, max: Y_MAX, log: true, label: "p99 响应时间 (s)", ticks: [0.1, 0.3, 1, 3, 10], format: (v) => String(v) }}
            series={[
              ...STRATEGIES.map(({ value, label: l }, i) => ({
                // an unstable run's p99 just grows with the run: pin it to the top edge
                points: curves[value].map(([x, y]) => [x, Math.min(Y_MAX, y)] as [number, number]),
                label: `${l}（仿真）`,
                color: [trace.latency, trace.second, trace.good, trace.request][i],
              })),
              plotTheory("round-robin"),
              plotTheory("random"),
            ]}
            markers={[{ x: rho, y: stuck ? Y_MAX : Math.min(Y_MAX, Math.max(0.1, simP99)), label: stuck || simP99 > Y_MAX ? "越排越长" : ms(simP99), color: trace.capacity }]}
          />
        </div>
      </LabStage>
      <LabControls columns={2}>
        <ControlField label="分发策略" className="col-span-full">
          <Segmented<Strategy> aria-label="分发策略" value={strategy} onValueChange={(v) => v && setStrategy(v)} options={STRATEGIES} />
        </ControlField>
        <SliderField label="慢一倍的机器" value={slow} onChange={(v) => setSlow(Math.round(v))} min={0} max={5} step={1} format={(v) => `${v} 台`} color={trace.error} />
        <SliderField label="集群总利用率" value={rho} onChange={setRho} min={0.3} max={0.95} step={0.01} format={(v) => percent(v)} color={trace.request} />
      </LabControls>
      <LabReadouts>
        <VsReadout label={`p99（${label}）`} sim={shown(simP99)} theory={th ? (th.stable ? ms(th.p99) : "无穷大") : "无闭式解"} color={trace.latency} />
        <VsReadout label="平均响应时间" sim={shown(run.stats.meanW)} theory={th ? (th.stable ? ms(th.mean) : "无穷大") : "无闭式解"} color={trace.latency} />
        <Readout label="到达速率" value={`${Math.round(lambda)} 个/秒`} sub={`集群能处理 ${Math.round(capacityOf(slow))} 个/秒`} color={trace.request} />
      </LabReadouts>
      <LabNote tone={tone}>{note}</LabNote>
    </Lab>
  )
}
