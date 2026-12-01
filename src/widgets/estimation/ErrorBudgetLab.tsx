import * as React from "react"
import { ControlField, Lab, LabControls, LabNote, LabReadouts, LabStage, Readout, Segmented, SliderField, VsReadout, percent, rng, sig, trace, useWidth } from "@/lab"

/*
 * An error budget being spent on releases. Model, the same for the formula and the simulation:
 * each release independently goes bad with probability p; a bad release takes the service down until
 * it is noticed and rolled back, an exponentially distributed time with mean `mttr` minutes.
 * One simulated month = R releases; 120 months = 10 years.
 */

export const MONTH_MINUTES = 30 * 24 * 60
const MONTHS = 120
export const MAX_RELEASES = 60

type Slo = "0.995" | "0.999" | "0.9995" | "0.9999"
const SLOS: { value: Slo; label: string }[] = [
  { value: "0.995", label: "99.5%" },
  { value: "0.999", label: "99.9%" },
  { value: "0.9995", label: "99.95%" },
  { value: "0.9999", label: "99.99%" },
]

/**
 * Expected bad minutes a month and the chance a month goes over budget.
 * Bad releases K ~ Binomial(R, p); given K = k the downtime is a sum of k exponentials (Erlang k), so
 * P(over) = Σₖ P(K = k) · P(Erlang(k, mttr) > budget), with P(Erlang > b) = e^(−x) Σ_{i<k} xⁱ/i!, x = b / mttr.
 */
export function budgetTheory(releases: number, p: number, mttr: number, budget: number) {
  const mean = releases * p * mttr
  if (!(p > 0) || releases < 1) return { mean, over: 0, clean: 1 }
  const x = budget / mttr
  const ex = Math.exp(-x)
  let binom = (1 - p) ** releases // P(K = 0)
  const clean = binom
  let term = ex // e^(−x) x^(k−1)/(k−1)!
  let tail = 0 // P(Erlang(k) > b)
  let over = 0
  for (let k = 1; k <= releases; k++) {
    binom *= ((releases - k + 1) / k) * (p / (1 - p))
    tail += term
    term *= x / k
    over += binom * Math.min(1, tail)
  }
  return { mean, over: Math.min(1, over), clean }
}

/**
 * Uniforms deciding which release goes bad, and unit-mean exponentials for how long each lasts: release i of
 * month m is entry m · MAX_RELEASES + i. Fewer months give a prefix of the same stream.
 */
export function budgetDraws(seed = 29, months = MONTHS) {
  const r = rng(seed)
  const bad = new Float64Array(months * MAX_RELEASES)
  const len = new Float64Array(months * MAX_RELEASES)
  for (let i = 0; i < bad.length; i++) {
    bad[i] = r()
    len[i] = -Math.log(1 - r())
  }
  return { bad, len }
}

function useDraws() {
  return React.useMemo(() => budgetDraws(), [])
}

export function simulateBudget(draws: { bad: Float64Array; len: Float64Array }, releases: number, p: number, mttr: number) {
  const months = new Float64Array(MONTHS)
  for (let m = 0; m < MONTHS; m++) {
    let minutes = 0
    for (let i = 0; i < releases; i++) {
      const at = m * MAX_RELEASES + i
      if (draws.bad[at] < p) minutes += mttr * draws.len[at]
    }
    months[m] = minutes
  }
  return months
}

const mins = (v: number) => (v >= 600 ? `${sig(v / 60, 3)} 小时` : `${sig(v, v >= 10 ? 3 : 2)} 分钟`)

/*
 * Ten years of months as bars, in shares of the month's budget (0–300%, taller ones are cut at the top).
 * A month over budget is drawn solid, one within it faint; the budget (100%) and the formula's mean are
 * dashed lines, named in the legend above rather than on the bars.
 */
const Y_MAX = 3
function MonthBars({ months, budget, mean }: { months: Float64Array; budget: number; mean: number }) {
  const [ref, width] = useWidth<HTMLDivElement>(640)
  const height = 200
  const m = { l: 44, r: 10, t: 26, b: 40 }
  const pw = Math.max(60, width - m.l - m.r)
  const ph = height - m.t - m.b
  const sy = (share: number) => m.t + ph * (1 - Math.min(Y_MAX, Math.max(0, share)) / Y_MAX)
  const bw = pw / MONTHS
  const gap = bw > 3 ? 1 : 0.35
  const meanShare = mean / budget
  const legend = (dash: string | undefined, color: string, text: string, bar?: number) => (
    <span className="inline-flex items-center gap-1.5">
      <svg aria-hidden width="16" height="10" className="shrink-0">
        {bar != null ? <rect x="3" y="0" width="10" height="10" rx="1" fill={color} opacity={bar} /> : <line x1="1" y1="5" x2="15" y2="5" stroke={color} strokeWidth="2" strokeDasharray={dash} />}
      </svg>
      {text}
    </span>
  )
  return (
    <div ref={ref} className="w-full min-w-0">
      <div className="mb-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-caption text-muted-foreground">
        {legend(undefined, trace.error, "超支的月份", 1)}
        {legend(undefined, trace.error, "没超支", 0.35)}
        {legend("4 3", trace.capacity, `预算 ${mins(budget)}`)}
        {legend("4 3", trace.theory, `理论平均 ${mins(mean)}`)}
      </div>
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label="10 年里每个月用掉的错误预算" className="block max-w-full">
        <g stroke="var(--border)" strokeWidth="1">
          {[0, 1, 2, 3].map((v) => (
            <line key={v} x1={m.l} x2={m.l + pw} y1={sy(v)} y2={sy(v)} />
          ))}
        </g>
        <g className="tabular fill-faint-foreground text-caption">
          {[0, 1, 2, 3].map((v) => (
            <text key={v} x={m.l - 6} y={sy(v) + 4} textAnchor="end">
              {percent(v)}
            </text>
          ))}
          {[0, 2, 4, 6, 8, 10].map((y) => (
            <text key={y} x={m.l + (y * 12 * pw) / MONTHS} y={m.t + ph + 16} textAnchor={y === 0 ? "start" : y === 10 ? "end" : "middle"}>
              {y} 年
            </text>
          ))}
          <text x={m.l + pw / 2} y={height - 6} textAnchor="middle">
            仿真的 10 年（每根柱子一个月）
          </text>
          <text x={4} y={14} textAnchor="start">
            用掉的错误预算
          </text>
        </g>
        <g>
          {Array.from(months, (v, i) => {
            if (!(v > 0)) return null
            const top = sy(v / budget)
            return <rect key={i} x={m.l + i * bw + gap / 2} y={top} width={Math.max(0.5, bw - gap)} height={m.t + ph - top} fill={trace.error} opacity={v > budget ? 1 : 0.35} />
          })}
        </g>
        <line x1={m.l} x2={m.l + pw} y1={sy(1)} y2={sy(1)} stroke={trace.capacity} strokeWidth="1.5" strokeDasharray="4 3" />
        {meanShare <= Y_MAX && <line x1={m.l} x2={m.l + pw} y1={sy(meanShare)} y2={sy(meanShare)} stroke={trace.theory} strokeWidth="1.5" strokeDasharray="4 3" />}
        <rect x={m.l} y={m.t} width={pw} height={ph} fill="none" stroke="var(--input)" strokeWidth="1" />
      </svg>
    </div>
  )
}

const INITIAL = { slo: "0.999" as Slo, releases: 20, p: 0.05, mttr: 30 }

/**
 * Releases a month, the share that go bad and the minutes to notice and roll back → bad minutes each
 * month for ten simulated years against the budget, with the formula's mean and over-budget share beside.
 */
export function ErrorBudgetLab() {
  const [slo, setSlo] = React.useState<Slo>(INITIAL.slo)
  const [releases, setReleases] = React.useState(INITIAL.releases)
  const [p, setP] = React.useState(INITIAL.p)
  const [mttr, setMttr] = React.useState(INITIAL.mttr)
  const draws = useDraws()
  const budget = (1 - Number(slo)) * MONTH_MINUTES
  const months = React.useMemo(() => simulateBudget(draws, releases, p, mttr), [draws, releases, p, mttr])
  const theory = budgetTheory(releases, p, mttr, budget)

  let total = 0
  let overCount = 0
  let worst = 0
  for (const v of months) {
    total += v
    if (v > budget) overCount++
    worst = Math.max(worst, v)
  }
  const simMean = total / MONTHS
  const used = theory.mean / budget

  const reset = () => {
    setSlo(INITIAL.slo)
    setReleases(INITIAL.releases)
    setP(INITIAL.p)
    setMttr(INITIAL.mttr)
  }

  let tone: "good" | "warn" | "bad" = "good"
  let note: string
  if (theory.mean === 0) {
    note = "没有会出问题的发布，预算一分钟也没动。真实系统里，硬件和依赖的故障也在花这份预算。"
  } else if (used > 1) {
    tone = "bad"
    const need = budget / (releases * p)
    note = `平均每月故障 ${mins(theory.mean)}，预算只有 ${mins(budget)}：平均就超支。要么把发现加回滚压到 ${mins(need)}以内，要么让出问题的发布少 ${percent(1 - 1 / used)}。`
  } else if (theory.over > 0.1) {
    tone = "warn"
    note = `平均只用掉预算的 ${percent(used)}，可 10 年里有 ${overCount} 个月超支：故障一次来一整块，撞上两次就超了。`
  } else {
    note = `平均用掉预算的 ${percent(used)}，10 年里 ${overCount} 个月超支。剩下的预算可以拿去多发布、做实验。`
  }

  return (
    <Lab title="一个月的错误预算怎么花掉" hint="每根柱子是仿真的一个月：出问题的发布让服务停到回滚为止。超支的月份用实色，没超支的用淡色。试试只缩短回滚时间，和只减少发布次数，哪个更管用。" onReset={reset}>
      <LabStage plain>
        <MonthBars months={months} budget={budget} mean={theory.mean} />
      </LabStage>
      <LabControls columns={2}>
        <ControlField label="可用性目标（SLO）" className="col-span-full">
          <Segmented aria-label="可用性目标" value={slo} onValueChange={setSlo} options={SLOS} />
        </ControlField>
        <SliderField label="每月发布几次" value={releases} onChange={setReleases} min={1} max={MAX_RELEASES} step={1} format={(v) => `${v} 次`} color={trace.request} />
        <SliderField label="出问题的发布占多少" value={p} onChange={setP} min={0} max={0.3} step={0.01} format={(v) => percent(v)} color={trace.error} />
        <SliderField label="发现加回滚要多久" value={mttr} onChange={setMttr} min={1} max={240} log format={mins} color={trace.latency} />
      </LabControls>
      <LabReadouts>
        <Readout label="每月错误预算" value={mins(budget)} color={trace.capacity} sub={`1 − ${percent(Number(slo), slo.length > 5 ? 2 : 1)}，按 30 天算`} />
        <VsReadout label="平均每月故障" sim={mins(simMean)} theory={mins(theory.mean)} color={trace.error} />
        <VsReadout label="超支的月份" sim={percent(overCount / MONTHS)} theory={percent(theory.over)} />
        <Readout label="最糟的一个月" value={mins(worst)} sub={`${percent(theory.clean)} 的月份一次没出事（理论）`} />
      </LabReadouts>
      <LabNote tone={tone}>{note}</LabNote>
    </Lab>
  )
}
