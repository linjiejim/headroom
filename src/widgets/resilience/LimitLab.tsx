import * as React from "react"
import { ControlField, FlowMap, Label, Lab, LabControls, LabNote, LabReadouts, LabStage, Plot, Readout, Segmented, SliderField, VsReadout, formatSI, trace } from "@/lab"
import { HORIZON, LIMIT, limitBound, rollingCount, simulateLimit, type Limiter } from "./limit"

/*
 * The same traffic through four rate limiters: a steady stream and a burst straddling the boundary at t = 1. Top:
 * every request as a tick (arrived, let through, refused). Bottom: requests let through in the second before each
 * moment, against the limit (100) and twice the limit; the dashed line is the bound for the chosen limiter.
 * Model: ./limit.ts.
 *
 * Picture, 340 × 110: time from x 52 to 330 over 3 s; rows 来的 y 26, 放行 y 56, 拒绝 y 86; window edges dashed.
 */

const LIMITERS: { value: Limiter; label: string }[] = [
  { value: "fixed", label: "固定窗口" },
  { value: "sliding", label: "滑动窗口" },
  { value: "token", label: "令牌桶" },
  { value: "leaky", label: "漏桶" },
]
const X0 = 52
const X1 = 330
const ROWS = { in: 26, ok: 56, no: 86 }
const INITIAL = { kind: "fixed" as Limiter, burst: 200, bucket: 50 }

export function LimitLab() {
  const [kind, setKind] = React.useState<Limiter>(INITIAL.kind)
  const [burst, setBurst] = React.useState(INITIAL.burst)
  const [bucket, setBucket] = React.useState(INITIAL.bucket)
  const run = React.useMemo(() => simulateLimit(kind, burst, bucket), [kind, burst, bucket])
  const bound = limitBound(kind, bucket)
  const x = (t: number) => X0 + (t / HORIZON) * (X1 - X0)
  const usesBucket = kind === "token" || kind === "leaky"
  const note =
    kind === "fixed"
      ? `固定窗口：每个整秒重新数。突发正好跨在第 1 秒的边界上，边界前放过一批、边界后计数清零又放过一批：在跨边界的那 1 秒里放过了 ${run.maxPerSecond} 个，接近限额的 2 倍。`
      : kind === "sliding"
        ? `滑动窗口：任何时候都数「过去 1 秒放了几个」，所以任意 1 秒最多 ${LIMIT} 个，边界不再是漏洞。代价是要记住过去一秒每个请求的时间（或者用两个窗口加权估算）。`
        : kind === "token"
          ? `令牌桶：每秒往桶里放 ${LIMIT} 个令牌，最多攒 ${bucket} 个。平时攒下的令牌允许一小段突发直接通过，攒完了就只能按 ${LIMIT} 个每秒放行。桶越大越能容忍突发，但下游要扛得住 ${LIMIT + bucket} 个的那一秒。`
          : `漏桶：请求先排进最多 ${bucket} 个的队，再按每秒 ${LIMIT} 个均匀放出去。下游看到的流量最平，代价是排队：最长等了 ${formatSI(run.maxDelay, "s")}；队满了才拒绝。`
  return (
    <Lab title="同一阵突发，四种限流" hint="切换限流算法，拖突发的大小和桶的大小。上图每一道是一个请求，下图是「过去 1 秒放行了几个」。限额是每秒 100 个。" onReset={() => (setKind(INITIAL.kind), setBurst(INITIAL.burst), setBucket(INITIAL.bucket))}>
      <LabStage>
        <div className="flex flex-col gap-3">
          <FlowMap width={340} height={110} label={`${run.allowedCount} 个放行，${run.rejectedCount} 个被拒`}>
            {(
              [
                ["来的", ROWS.in],
                ["放行", ROWS.ok],
                ["拒绝", ROWS.no],
              ] as const
            ).map(([name, y]) => (
              <g key={name}>
                <Label x={4} y={y + 4} anchor="start" size={12} muted>
                  {name}
                </Label>
                <path d={`M${X0} ${y + 9}H${X1}`} stroke="var(--border)" />
              </g>
            ))}
            {[1, 2].map((s) => (
              <path key={s} d={`M${x(s)} 12V100`} stroke="var(--muted-foreground)" strokeDasharray="3 3" strokeWidth={1} opacity={kind === "fixed" ? 1 : 0.35} />
            ))}
            <g stroke={trace.theory} strokeWidth={1}>
              {run.arrivals.map((t, i) => (
                <path key={i} d={`M${x(t)} ${ROWS.in - 8}V${ROWS.in + 8}`} opacity={0.5} />
              ))}
            </g>
            <g stroke={trace.good} strokeWidth={1}>
              {run.out.map((t, i) => (Number.isNaN(t) ? null : <path key={i} d={`M${x(t)} ${ROWS.ok - 8}V${ROWS.ok + 8}`} />))}
            </g>
            <g stroke={trace.error} strokeWidth={1}>
              {run.arrivals.map((t, i) => (run.allowed[i] ? null : <path key={i} d={`M${x(t)} ${ROWS.no - 8}V${ROWS.no + 8}`} />))}
            </g>
            {[0, 1, 2, 3].map((s) => (
              <Label key={s} x={x(s)} y={108} size={12} muted>
                {`${s} s`}
              </Label>
            ))}
          </FlowMap>
          <Plot
            height={190}
            x={{ min: 0, max: HORIZON, label: "时间 (s)", ticks: [0, 1, 2, 3] }}
            y={{ min: 0, max: 320, label: "过去 1 秒放行了几个" }}
            series={[
              { points: rollingCount(run), label: "仿真", color: trace.good },
              { fn: () => bound.perSecond, label: "这种算法的上限", color: trace.theory, dashed: true },
            ]}
            lines={[{ y: LIMIT, label: "限额 100" }]}
          />
        </div>
      </LabStage>
      <LabControls>
        <ControlField label="算法" className="col-span-full">
          <Segmented<Limiter> value={kind} onValueChange={setKind} aria-label="限流算法" options={LIMITERS} />
        </ControlField>
        <SliderField label="突发：0.2 秒里涌来多少个" value={burst} onChange={(v) => setBurst(Math.round(v))} min={0} max={300} step={10} format={(v) => `${v} 个`} color={trace.request} />
        <SliderField label="桶的大小" value={bucket} onChange={(v) => setBucket(Math.round(v))} min={10} max={200} step={10} format={(v) => `${v} 个`} color={trace.capacity} disabled={!usesBucket} />
      </LabControls>
      <LabReadouts>
        <VsReadout label="任意 1 秒内最多放行" sim={`${run.maxPerSecond} 个`} theory={`${bound.perSecond} 个`} color={trace.good} note="理论是这种算法的上限" />
        <Readout label="放行 / 拒绝" value={`${run.allowedCount} / ${run.rejectedCount}`} sub={`3 秒里来了 ${run.arrivals.length} 个`} />
        <Readout label="最长要等" value={kind === "leaky" ? formatSI(run.maxDelay, "s") : "不等"} sub={kind === "leaky" ? `最多 ${formatSI(bound.delay, "s")}：桶 ÷ 速率` : "不排队，当场放行或拒绝"} />
      </LabReadouts>
      <LabNote tone={kind === "fixed" && run.maxPerSecond > LIMIT * 1.3 ? "bad" : "neutral"}>{note}</LabNote>
    </Lab>
  )
}
