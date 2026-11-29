import * as React from "react"
import { Button, ClientNode, ControlField, FlowMap, Label, Lab, LabControls, LabNote, LabReadouts, LabStage, Pipe, Plot, Readout, ServerNode, SliderField, SwitchField, VsReadout, rng, sig, trace } from "@/lab"
import { Legend } from "./HBars"
import { HEDGE_AT, SLOW_PAGE, callQuantile, drawPage, hedgeDelay, pageQuantile, pageSlow, simulatePages, type CallState, type Hedge } from "./fanout"

/*
 * A page that calls N backends in parallel and waits for the slowest. Left: one page, drawn call by call
 * (one cell per backend). Right: the share of slow pages against N, the formula 1 − (1 − q)ᴺ dashed and
 * the Monte Carlo of 20 000 pages as a dot. The model and the sampler are in ./fanout.ts.
 */

const PAGES = 20_000
const SEED = 23
const PAGE_SEED = 1005
const INITIAL = { n: 100, p: 0.01 }

const ms = (s: number) => (s >= 1 ? `${sig(s, 3)} s` : `${sig(s * 1000, s < 0.1 ? 2 : 3)} ms`)
const pct = (v: number) => (v <= 0 ? "0%" : v < 0.001 ? `${sig(v * 100, 1)}%` : v < 0.1 ? `${sig(v * 100, 2)}%` : `${Math.round(v * 100)}%`)

/*
 * Page picture, 340 × 156:
 *   用户 ClientNode (26, 70) 44 × 30 → right port (48, 70)
 *   前端 ServerNode (96, 70) 56 × 36 → left (68, 70), right (124, 70); readings under it at y 104, 119
 *   fan pipes from (124, 70) to x 158, ending at y 40 / 70 / 100
 *   the backends: a grid of cells inside x 166–334, y 28–112; caption above at y 16, tally below at y 132
 */
const GRID = { x0: 166, x1: 334, y0: 28, y1: 112 }

function cellColor(s: CallState) {
  return s === "slow" ? trace.latency : s === "rescued" ? trace.good : trace.request
}

function PagePicture({ calls, latency }: { calls: CallState[]; latency: number }) {
  const n = calls.length
  const w = GRID.x1 - GRID.x0
  const h = GRID.y1 - GRID.y0
  const cols = Math.max(1, Math.ceil(Math.sqrt((n * w) / h)))
  const rows = Math.ceil(n / cols)
  const cell = Math.min(w / cols, h / rows, 24)
  const gap = cell > 10 ? 3 : 2
  const left = GRID.x0 + (w - cols * cell) / 2
  const top = GRID.y0 + (h - rows * cell) / 2
  const slow = calls.filter((c) => c === "slow").length
  const rescued = calls.filter((c) => c === "rescued").length
  return (
    <FlowMap width={340} height={142} label={`一个页面并行调用 ${n} 个后端，其中 ${slow} 个慢，页面耗时 ${ms(latency)}`}>
      <ClientNode x={26} y={70} w={44} h={30} label="用户" />
      <Pipe points={[[48, 70], [68, 70]]} />
      <ServerNode x={96} y={70} w={56} h={36} label="前端" sub="等最慢的" sub2={ms(latency)} />
      <Pipe points={[[124, 70], [158, 40]]} />
      <Pipe points={[[124, 70], [158, 70]]} />
      <Pipe points={[[124, 70], [158, 100]]} />
      <Label x={(GRID.x0 + GRID.x1) / 2} y={16} size={12} muted>
        {`${n} 个后端，同时调用`}
      </Label>
      <g stroke="none">
        {calls.map((c, i) => (
          <rect
            key={i}
            x={left + (i % cols) * cell + gap / 2}
            y={top + Math.floor(i / cols) * cell + gap / 2}
            width={cell - gap}
            height={cell - gap}
            rx={Math.min(2, (cell - gap) / 4)}
            fill={cellColor(c)}
            opacity={c === "ok" ? 0.35 : 1}
          />
        ))}
      </g>
      <Label x={(GRID.x0 + GRID.x1) / 2} y={132} size={12} color={slow > 0 ? trace.latency : "var(--muted-foreground)"}>
        {rescued > 0 ? `慢 ${slow} 个 · 对冲救回 ${rescued} 个` : `慢 ${slow} 个`}
      </Label>
    </FlowMap>
  )
}

export function FanOutLab() {
  const [n, setN] = React.useState(INITIAL.n)
  const [p, setP] = React.useState(INITIAL.p)
  const [hedged, setHedged] = React.useState(false)
  const [correlated, setCorrelated] = React.useState(false)
  const [draw, setDraw] = React.useState(0)
  const reset = () => {
    setN(INITIAL.n)
    setP(INITIAL.p)
    setHedged(false)
    setCorrelated(false)
    setDraw(0)
  }

  const hedge: Hedge = !hedged ? "off" : correlated ? "correlated" : "independent"
  const d = React.useMemo(() => hedgeDelay(p), [p])
  const run = React.useMemo(() => simulatePages(rng(SEED), PAGES, n, p, hedge, d), [n, p, hedge, d])
  // the first page shown (seed 1005) has one slow call at the initial settings, and hedging rescues it
  const page = React.useMemo(() => drawPage(rng(PAGE_SEED + draw), n, p, hedge, d), [n, p, hedge, d, draw])

  const slowTheory = pageSlow(SLOW_PAGE, n, p, hedge, d)
  const slowOff = pageSlow(SLOW_PAGE, n, p, "off", d)
  const medianTheory = pageQuantile(0.5, n, p, hedge, d)
  const callP99 = callQuantile(0.99, p, hedge, d)
  const callSlow = pageSlow(SLOW_PAGE, 1, p, hedge, d)
  const extraTheory = hedged ? 1 - HEDGE_AT : 0
  const late = hedged && d >= 0.8 * SLOW_PAGE

  const tone = !hedged ? (slowTheory >= 0.3 ? "bad" : slowTheory >= 0.05 ? "warn" : "neutral") : correlated || late ? "bad" : slowTheory < 0.05 ? "good" : "warn"
  const note = (() => {
    if (n === 1) return `只调一个后端：页面慢的概率就是一次调用慢的概率 ${pct(callSlow)}。往右拖「后端个数」。`
    if (!hedged)
      return `每次调用只有 ${pct(p)} 的概率慢，可页面要等 ${n} 个里最慢的那个：${pct(slowTheory)} 的页面超过 100 ms。页面的中位数 ${ms(medianTheory)}，已经${medianTheory > callP99 ? "比" : "接近"}后端单次调用的 p99（${ms(callP99)}）${medianTheory > callP99 ? "还慢" : ""}。`
    if (correlated) return `慢是共同的原因造成的，备份到了另一个副本也一样慢：变慢的页面还是 ${pct(slowTheory)}（不对冲时 ${pct(slowOff)}），却白白多发了 ${pct(run.extra)} 的请求，压在本来就慢的后端上。`
    if (late) return `慢调用占到 ${pct(p)}，p95 已经落进慢的那群里（${ms(d)}）：等到 p95 再发备份，回来时页面已经算慢了。慢的这么多，已经不是尾巴，要去查原因。`
    return `等到 p95（${ms(d)}）还没回就发一份备份：单次调用慢的概率从 ${pct(p)} 降到约 ${pct(callSlow)}（约 p²），变慢的页面从 ${pct(slowOff)} 降到 ${pct(slowTheory)}，代价是多发 ${pct(run.extra)} 的请求。`
  })()

  return (
    <Lab
      title="并行调 N 个后端，等最慢的那个"
      hint="拖动后端个数和每次调用变慢的概率；左图是抽出来的一个页面，每格是一次调用。再打开对冲请求，看变慢的页面和多发的请求。"
      onReset={reset}
    >
      <LabStage>
        <div className="grid items-center gap-x-6 gap-y-4 @xl:grid-cols-[auto_minmax(0,1fr)]">
          <div>
            <PagePicture calls={page.calls} latency={page.latency} />
            <Legend
              items={[
                { label: "正常", color: trace.request },
                { label: "慢（超过 100 ms）", color: trace.latency },
                ...(hedged ? [{ label: "对冲救回", color: trace.good }] : []),
              ]}
            />
          </div>
          <Plot
            height={220}
            x={{ min: 1, max: 200, log: true, label: "并行调用的后端个数 N", ticks: [1, 10, 100, 200], format: (v) => sig(v, 3) }}
            y={{ min: 0, max: 1, label: "变慢的页面", format: (v) => `${Math.round(v * 100)}%`, ticks: [0, 0.25, 0.5, 0.75, 1] }}
            series={[
              { fn: (x) => pageSlow(SLOW_PAGE, x, p, "off", d), label: "不对冲（理论）", color: trace.latency, dashed: true },
              ...(hedged ? [{ fn: (x: number) => pageSlow(SLOW_PAGE, x, p, hedge, d), label: correlated ? "对冲，备份也慢（理论）" : "对冲（理论）", color: trace.good, dashed: true }] : []),
            ]}
            markers={[{ x: n, y: run.slowShare, label: `仿真 ${pct(run.slowShare)}`, color: hedged && !correlated ? trace.good : trace.latency }]}
          />
        </div>
      </LabStage>
      <LabControls>
        <SliderField label="并行调用的后端个数 N" value={n} onChange={(v) => setN(Math.max(1, Math.round(v)))} min={1} max={200} log format={(v) => `${Math.round(v)} 个`} color={trace.request} />
        <SliderField label="每次调用变慢的概率 p" value={p} onChange={setP} min={0.001} max={0.1} log format={pct} color={trace.latency} />
        <SwitchField label="对冲请求" hint="等到 p95 还没回，就向另一个副本再发一份" checked={hedged} onChange={setHedged} />
        <SwitchField label="慢是共同原因" hint="整层过载、请求本身就重：备份也一样慢" checked={correlated} onChange={setCorrelated} />
        <ControlField label="左图">
          <Button variant="secondary" onClick={() => setDraw((k) => k + 1)}>
            换一个页面请求
          </Button>
        </ControlField>
      </LabControls>
      <LabReadouts>
        <VsReadout label="变慢的页面（超过 100 ms）" sim={pct(run.slowShare)} theory={pct(slowTheory)} color={trace.latency} note="理论 1 − (1 − q)ᴺ" />
        <VsReadout label="页面延迟的中位数" sim={ms(run.median)} theory={ms(medianTheory)} color={trace.latency} />
        <Readout label="单次调用的 p99" value={ms(callP99)} sub={`单次变慢的概率 q ${pct(callSlow)}`} />
        <VsReadout label="多发的请求" sim={pct(run.extra)} theory={pct(extraTheory)} color={trace.request} note={hedged ? `等 ${ms(d)}（p95）后发备份` : "没开对冲"} />
      </LabReadouts>
      <LabNote tone={tone}>{note}</LabNote>
    </Lab>
  )
}
