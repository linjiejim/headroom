import * as React from "react"
import { Lab, LabControls, LabNote, LabStage, Plot, SliderField, SwitchField, formatCount, sig, trace, type CachePolicy } from "@/lab"
import { HORIZON, KEYS, PHASES, POLICIES, SCAN, SHIFT, hitBetween, normalTimeline, runPolicy, theoryOf, type EvictionSettings } from "./eviction"

/*
 * The same three minutes of requests through LRU, LFU and TTL caches of the same size: a hit-rate line per
 * policy (normal requests only, 2 s bins), and a table of the phases. Three simulations of ~186 000
 * requests each, about 55 ms together, so the work trails the sliders (useDeferredValue).
 */

const INITIAL: EvictionSettings = { size: 300, ttl: 10, decay: false }
const COLORS: Record<CachePolicy, string> = { lru: trace.request, lfu: trace.second, ttl: trace.fourth }
const pct = (v: number) => (Number.isFinite(v) ? `${Math.round(v * 100)}%` : "—")

export function EvictionLab() {
  const [s, setS] = React.useState<EvictionSettings>(INITIAL)
  const d = React.useDeferredValue(s)
  const runs = React.useMemo(() => Object.fromEntries(POLICIES.map(({ value }) => [value, runPolicy(value, d)])) as Record<CachePolicy, ReturnType<typeof runPolicy>>, [d])
  const lines = React.useMemo(() => POLICIES.map(({ value }) => ({ policy: value, points: normalTimeline(runs[value]) })), [runs])
  const table = POLICIES.map(({ value, label }) => ({
    value,
    label,
    theory: theoryOf(value, d),
    phases: PHASES.map((p) => hitBetween(runs[value], p.a, p.b)),
    held: runs[value].stats.meanHeld,
  }))
  const row = (p: CachePolicy) => table.find((r) => r.value === p)!
  const lru = row("lru")
  const lfu = row("lfu")
  const ttl = row("ttl")

  const ttlFull = ttl.held >= d.size * 0.97
  const note = `平时 LFU 最好（${pct(lfu.phases[0])}，它记得谁最热）。扫描那两秒，LRU 从 ${pct(lru.phases[0])} 掉到 ${pct(lru.phases[1])}：${formatCount(SCAN.length)} 个只读一次的键把热键挤了出去；LFU 不让它们进来。热度一变，轮到 LFU 吃亏：旧热键的计数太高，新热键挤不进来，${d.decay ? `计数会衰减时恢复得快（最后 ${pct(lfu.phases[3])}）。` : `最后 20 秒还只有 ${pct(lfu.phases[3])}；打开「计数会衰减」看看。`}${ttlFull ? `TTL 这时被容量卡住，等于先进先出，比 LRU 还差。` : `TTL 只放 ${formatCount(ttl.held)} 个条目，省内存，命中也低。`}`

  return (
    <Lab
      title="同一串请求，三种淘汰"
      hint={`${formatCount(KEYS)} 个键、每秒 ${formatCount(1000)} 次读，三分钟。第 ${SCAN.at} 秒有一次全表扫描，第 ${SHIFT.at} 秒热度整体换了一批键。三条线是同样大的 LRU、LFU、TTL 缓存的命中率（不算扫描本身的请求）。`}
      onReset={() => setS(INITIAL)}
    >
      <LabStage plain>
        <Plot
          height={230}
          x={{ min: 0, max: HORIZON, label: "时间 (秒)", ticks: [0, 30, 60, 90, 120, 150, 180] }}
          y={{ min: 0, max: 1, label: "命中率", ticks: [0, 0.25, 0.5, 0.75, 1], format: (v) => `${Math.round(v * 100)}%` }}
          series={lines.map(({ policy, points }) => ({ points, label: `${POLICIES.find((p) => p.value === policy)!.label}（仿真）`, color: COLORS[policy] }))}
          lines={[
            { x: SCAN.at, label: "扫描" },
            { x: SHIFT.at, label: "热度变了" },
          ]}
        />
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-small tabular">
            <thead>
              <tr className="text-muted-foreground">
                <th className="py-1 pr-3 text-left font-medium">命中率</th>
                <th className="py-1 pr-3 text-right font-medium">平时（理论）</th>
                {PHASES.map((p) => (
                  <th key={p.label} className="py-1 pr-3 text-right font-medium">
                    {p.label}
                  </th>
                ))}
                <th className="py-1 text-right font-medium">平均占用</th>
              </tr>
            </thead>
            <tbody>
              {table.map((r) => (
                <tr key={r.value} className="border-t">
                  <td className="py-1 pr-3 font-medium">
                    <span className="mr-1.5 inline-block size-2 rounded-full" style={{ background: COLORS[r.value] }} />
                    {r.label}
                  </td>
                  <td className="py-1 pr-3 text-right text-muted-foreground">{pct(r.theory)}</td>
                  {r.phases.map((v, i) => (
                    <td key={i} className="py-1 pr-3 text-right">
                      {pct(v)}
                    </td>
                  ))}
                  <td className="py-1 text-right text-muted-foreground">{formatCount(r.held)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </LabStage>
      <LabControls columns={2}>
        <SliderField label="缓存放多少个键（三种一样大）" value={s.size} onChange={(v) => setS((p) => ({ ...p, size: Math.round(v) }))} min={50} max={2000} log format={(v) => `${formatCount(Math.round(v))} 个`} color={trace.capacity} />
        {/* When the cache fills before entries expire, a longer TTL changes nothing: say so at the slider, or it looks broken.
            The range stops at 20 s: past that even the largest cache is full. */}
        <div className="min-w-0">
          <SliderField label="TTL：取回后多久过期" value={s.ttl} onChange={(v) => setS((p) => ({ ...p, ttl: v }))} min={0.1} max={20} log format={(v) => `${sig(v, 2)} 秒`} color={trace.fourth} />
          <p className="mt-1.5 text-small text-muted-foreground">
            {ttlFull
              ? "缓存先满了：没到期的条目也按放进来的先后被挤掉，TTL 再长也一样。往短拖，或把缓存调大，才看得到 TTL 的作用。"
              : `平均只占 ${formatCount(Math.round(ttl.held))} / ${formatCount(d.size)} 个：TTL 越短越省内存，命中也越低。`}
          </p>
        </div>
        <SwitchField label="LFU 的计数会衰减" hint="计数每 10 秒减半，旧的热度慢慢淡掉" checked={s.decay} onChange={(v) => setS((p) => ({ ...p, decay: v }))} />
      </LabControls>
      <LabNote>{note}</LabNote>
    </Lab>
  )
}
