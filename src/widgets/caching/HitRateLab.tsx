import * as React from "react"
import { Lab, LabControls, LabNote, LabReadouts, LabStage, Plot, Readout, SliderField, VsReadout, cacheTheory, formatCount, percent, sig, trace } from "@/lab"
import { KEYS, MAX_SIZE, TRAFFIC, lruCurve, popularity, simCurve, simHit, sizeFor } from "./hitrate"

/*
 * Cache size and skew against hit rate and the load left for the database. Left: hit rate against size
 * (log), Che's LRU curve dashed, the top-k ceiling dashed, simulated LRU as dots. Right: requests per second
 * that reach the database (log), where 99% → 90% is a tenfold jump.
 */

const INITIAL = { size: 1000, skew: 1 }

const pct = (v: number) => (v >= 0.995 && v < 1 ? `${sig(v * 100, 4)}%` : v < 0.1 ? `${sig(v * 100, 2)}%` : `${Math.round(v * 100)}%`)
const qps = (v: number) => formatCount(v, "次/秒")

export function HitRateLab() {
  const [size, setSize] = React.useState(INITIAL.size)
  const [skew, setSkew] = React.useState(INITIAL.skew)
  const z = popularity(skew)
  const curve = React.useMemo(() => lruCurve(z), [z])
  const dots = React.useMemo(() => simCurve(skew), [skew])
  const sim = React.useMemo(() => simHit(skew, Math.round(size)), [skew, size])
  const theory = cacheTheory.lru(z, size).hitRate
  const ceiling = z.topShare(size)
  const doubled = cacheTheory.lru(z, size * 2).hitRate
  const for99 = sizeFor(curve, 0.99)
  const top1 = z.topShare(KEYS / 100)

  const tone = sim >= 0.95 ? "good" : sim >= 0.8 ? "neutral" : "warn"
  const missNow = 1 - theory
  const missDouble = 1 - doubled
  const note =
    `命中 ${pct(sim)}，每秒 ${qps(TRAFFIC * (1 - sim))} 打到数据库。缓存再大一倍，未命中只从 ${pct(missNow)} 降到 ${pct(missDouble)}${missDouble > 0 ? `，少 ${percent(1 - missDouble / missNow)}` : ""}：越往后越不划算。${skew < 0.8 ? "访问越平均，缓存越不管用：没有一小撮键扛住大部分请求。" : `最热的 1% 的键扛了 ${percent(top1)} 的请求，这是缓存有用的原因。`}`

  return (
    <Lab
      title="缓存放多大，后端还剩多少"
      hint={`目录里有 ${formatCount(KEYS)} 个键，每秒 ${formatCount(TRAFFIC)} 次读，按 Zipf 热度分布；缓存是 LRU。拖缓存大小和访问倾斜 s。左图是命中率，右图是打到数据库的请求，都用对数轴。`}
      onReset={() => {
        setSize(INITIAL.size)
        setSkew(INITIAL.skew)
      }}
    >
      <LabStage plain>
        <div className="grid gap-4 @xl:grid-cols-2">
          <Plot
            height={220}
            x={{ min: 10, max: KEYS, log: true, label: "缓存放多少个键", ticks: [10, 100, 1000, 10_000], format: (v) => formatCount(v) }}
            y={{ min: 0, max: 1, label: "命中率", format: (v) => `${Math.round(v * 100)}%`, ticks: [0, 0.25, 0.5, 0.75, 1] }}
            series={[
              { points: curve.filter(([c]) => c >= 10 && c <= KEYS), label: "LRU（理论）", color: trace.good, dashed: true },
              { fn: (c) => z.topShare(c), label: "只放最热的（上限）", color: trace.theory, dashed: true },
            ]}
            markers={[...dots.map(([c, h]) => ({ x: c, y: h, color: trace.good })), { x: size, y: sim, label: `仿真 ${pct(sim)}`, color: trace.good }]}
          />
          <Plot
            height={220}
            x={{ min: 10, max: KEYS, log: true, label: "缓存放多少个键", ticks: [10, 100, 1000, 10_000], format: (v) => formatCount(v) }}
            y={{ min: 100, max: TRAFFIC, log: true, label: "打到数据库 (次/秒)", ticks: [100, 1000, 10_000, 100_000], format: (v) => formatCount(v) }}
            series={[{ points: curve.filter(([c]) => c >= 10 && c <= KEYS).map(([c, h]) => [c, Math.max(100, TRAFFIC * (1 - h))] as [number, number]), label: "LRU（理论）", color: trace.request, dashed: true }]}
            markers={[...dots.map(([c, h]) => ({ x: c, y: Math.max(100, TRAFFIC * (1 - h)), color: trace.request })), { x: size, y: Math.max(100, TRAFFIC * (1 - sim)), label: qps(TRAFFIC * (1 - sim)), color: trace.request }]}
            lines={[
              { y: TRAFFIC * 0.1, label: "命中 90%" },
              { y: TRAFFIC * 0.01, label: "命中 99%" },
            ]}
          />
        </div>
      </LabStage>
      <LabControls columns={2}>
        <SliderField label="缓存放多少个键" value={size} onChange={setSize} min={10} max={MAX_SIZE} log format={(v) => `${formatCount(Math.round(v))} 个（${sig((v / KEYS) * 100, 2)}%）`} color={trace.capacity} />
        <SliderField label="访问倾斜 s（0 是人人一样热）" value={skew} onChange={(v) => setSkew(Math.round(v * 20) / 20)} min={0.5} max={1.3} step={0.05} format={(v) => v.toFixed(2)} color={trace.request} />
      </LabControls>
      <LabReadouts>
        <VsReadout label="命中率" sim={pct(sim)} theory={pct(theory)} color={trace.good} />
        <VsReadout label="打到数据库" sim={qps(TRAFFIC * (1 - sim))} theory={qps(TRAFFIC * (1 - theory))} color={trace.request} />
        <Readout label="命中率能到多少" value={pct(ceiling)} sub="只放最热的那么多个键" />
        <Readout label="要命中 99%" value={Number.isFinite(for99) && for99 < KEYS ? `${formatCount(for99)} 个键` : "放下整个目录"} sub={`占目录的 ${Number.isFinite(for99) ? percent(Math.min(1, for99 / KEYS)) : "100%"}`} color={trace.capacity} />
      </LabReadouts>
      <LabNote tone={tone}>{note}</LabNote>
    </Lab>
  )
}
