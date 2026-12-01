import * as React from "react"
import { Button, ControlField, FlowMap, Label, Lab, LabControls, LabNote, LabReadouts, LabStage, Plot, Readout, Segmented, SliderField, VsReadout, formatSI, percent, rng, trace } from "@/lab"
import { canRead, canWrite, latencyTheory, overlaps, simulateQuorum, staleTheory, trial, type QuorumSetup } from "./quorum"
import { Legend } from "./parts"

/*
 * N replicas, write to W, read from R. Left: one write and a read right after it, replica by replica: who has the
 * new value, who acknowledged the write, who the read asked. Right: the chance a read returns the old value
 * against how long after the write it comes, theory dashed and Monte Carlo dots. Model: ./quorum.ts.
 *
 * Picture, 340 × 140: up to 7 replicas centred on y 64, 40 × 30, spaced 48 (centres from 170 − 24(N−1));
 * read markers above at y 30–44, "确认"/"挂了" under at y 96, the verdict at y 128.
 */

const INITIAL: QuorumSetup = { n: 3, w: 1, r: 1, down: 0 }
const DOTS = [0, 0.002, 0.005, 0.01, 0.02]
const ms = (s: number) => (Number.isFinite(s) ? formatSI(s, "s") : "做不到")
const pct = (v: number) => (Number.isNaN(v) ? "—" : v === 0 ? "0%" : v < 0.001 ? "不到 0.1%" : percent(v, v < 0.1 ? 1 : 0))

function Picture({ q, draw }: { q: QuorumSetup; draw: number }) {
  const t = React.useMemo(() => trial(q, 0, rng(31 + draw)), [q, draw])
  const xs = Array.from({ length: q.n }, (_, i) => 170 + 48 * (i - (q.n - 1) / 2))
  // the live replicas are the first n − down; the ones that are out sit at the right end
  return (
    <FlowMap width={340} height={140} label={t ? `${q.n} 个副本，写 ${q.w} 个、读 ${q.r} 个：${t.stale ? "读到了旧值" : "读到了新值"}` : "写不进去或读不出来"}>
      {xs.map((x, i) => {
        const rep = t?.replicas[i]
        const out = i >= q.n - q.down
        const has = !!rep?.has
        return (
          <g key={i} opacity={out ? 0.4 : undefined}>
            {rep?.read && (
              <>
                <Label x={x} y={26} size={12} color={trace.request}>
                  读
                </Label>
                <path d={`M${x} 32V44M${x - 3.5} 40L${x} 44L${x + 3.5} 40`} stroke={trace.request} />
              </>
            )}
            <rect x={x - 20} y={49} width={40} height={30} rx={6} fill={has ? trace.second : "var(--background)"} fillOpacity={has ? 0.25 : 1} strokeWidth={rep?.read ? 2.5 : 1.5} />
            <text x={x} y={68.5} textAnchor="middle" fontSize={13} fontWeight={500} stroke="none" fill={has ? "var(--foreground)" : "var(--muted-foreground)"}>
              {out ? "—" : has ? "新" : "旧"}
            </text>
            {out && <path d={`M${x - 14} 55L${x + 14} 73M${x + 14} 55L${x - 14} 73`} stroke={trace.error} />}
            <Label x={x} y={98} size={12} muted color={rep?.acked ? trace.good : out ? trace.error : undefined}>
              {out ? "挂了" : rep?.acked ? "确认" : ""}
            </Label>
          </g>
        )
      })}
      <Label x={170} y={130} size={12} color={!t ? trace.error : t.stale ? trace.error : trace.good}>
        {!t ? (canWrite(q) ? "活着的副本不够 R 个，读不出来" : "活着的副本不够 W 个，写不进去") : t.stale ? "写完立刻读：问到的副本都还是旧值" : "写完立刻读：问到的副本里有新值"}
      </Label>
    </FlowMap>
  )
}

export function QuorumLab() {
  const [q, setQ] = React.useState<QuorumSetup>(INITIAL)
  const [draw, setDraw] = React.useState(0)
  const set = (patch: Partial<QuorumSetup>) =>
    setQ((old) => {
      const n = patch.n ?? old.n
      const clamp = (v: number, hi: number) => Math.max(1, Math.min(hi, Math.round(v)))
      return { n, w: clamp(patch.w ?? old.w, n), r: clamp(patch.r ?? old.r, n), down: Math.max(0, Math.min(n - 1, Math.round(patch.down ?? old.down))) }
    })
  const reset = () => {
    setQ(INITIAL)
    setDraw(0)
  }

  const ok = canWrite(q) && canRead(q)
  const dots = React.useMemo(() => (ok ? DOTS.map((d) => ({ d, s: simulateQuorum(q, d, 3000, 4) })) : []), [q, ok])
  const now = dots[0]?.s
  const theory0 = staleTheory(q, 0)
  const lat = latencyTheory(q)
  const safe = overlaps(q)

  const tone = !ok ? "bad" : safe ? "good" : theory0 >= 0.1 ? "bad" : "warn"
  const note = !canWrite(q)
    ? `挂了 ${q.down} 台，只剩 ${q.n - q.down} 台，凑不够 W = ${q.w} 个确认：写入全部失败。W 越大，越容易写不进去。`
    : !canRead(q)
      ? `只剩 ${q.n - q.down} 台，凑不够 R = ${q.r} 个回答：读全部失败。`
      : safe
        ? `R + W = ${q.r + q.w} > N = ${q.n}：读的 ${q.r} 台和写的 ${q.w} 台至少重叠一台，一定读得到刚写的值。代价是写要等第 ${q.w} 快的副本（平均 ${ms(lat.write)}），读要等第 ${q.r} 快的（${ms(lat.read)}）。`
        : `R + W = ${q.r + q.w}，不大于 N = ${q.n}：读的和写的可能完全错开。写完立刻读，有 ${pct(theory0)} 的机会读到旧值；等几毫秒，没确认的副本也陆续收到了，这个比例很快变小，但不会变成 0。`

  return (
    <Lab title="写几份、读几份" hint="选副本数 N，拖写入要等的确认数 W 和读要问的副本数 R，再让几台挂掉。右图是读到旧值的概率随「写完之后多久读」的变化。" onReset={reset}>
      <LabStage>
        <div className="grid items-center gap-x-6 gap-y-4 @xl:grid-cols-[auto_minmax(0,1fr)]">
          <div>
            <Picture q={q} draw={draw} />
            <Legend
              items={[
                { label: "有新值", color: trace.second },
                { label: "读问了它", color: trace.request, hollow: true },
                { label: "算进 W 个确认", color: trace.good },
              ]}
            />
          </div>
          <Plot
            height={210}
            x={{ min: 0, max: 0.02, label: "写完之后多久读 (ms)", format: (v) => `${Math.round(v * 1000)}`, ticks: [0, 0.005, 0.01, 0.015, 0.02] }}
            y={{ min: 0, max: 1, label: "读到旧值的概率", format: (v) => `${Math.round(v * 100)}%`, ticks: [0, 0.25, 0.5, 0.75, 1] }}
            series={ok ? [{ fn: (d) => staleTheory(q, d, 300), label: "理论", color: trace.error, dashed: true }] : []}
            markers={dots.map((p, i) => ({ x: p.d, y: p.s.stale, color: trace.error, label: i === 0 ? `仿真 ${pct(p.s.stale)}` : undefined }))}
          />
        </div>
      </LabStage>
      <LabControls>
        <ControlField label="副本数 N">
          <Segmented<string>
            value={String(q.n)}
            onValueChange={(v) => set({ n: Number(v) })}
            aria-label="副本数"
            options={[
              { value: "3", label: "3 个" },
              { value: "5", label: "5 个" },
              { value: "7", label: "7 个" },
            ]}
          />
        </ControlField>
        <SliderField label="写入要等几个确认 W" value={q.w} onChange={(v) => set({ w: v })} min={1} max={q.n} step={1} format={(v) => `${v} 个`} color={trace.good} />
        <SliderField label="读要问几个副本 R" value={q.r} onChange={(v) => set({ r: v })} min={1} max={q.n} step={1} format={(v) => `${v} 个`} color={trace.request} />
        <SliderField label="挂掉的副本" value={q.down} onChange={(v) => set({ down: v })} min={0} max={q.n - 1} step={1} format={(v) => `${v} 个`} color={trace.error} />
        <ControlField label="左图">
          <Button variant="secondary" onClick={() => setDraw((k) => k + 1)}>
            再写一次
          </Button>
        </ControlField>
      </LabControls>
      <LabReadouts>
        <VsReadout label="写完立刻读，读到旧值" sim={ok ? pct(now!.stale) : "—"} theory={pct(theory0)} color={trace.error} note={safe ? "R + W > N：读写一定重叠" : "R + W ≤ N：可能错开"} />
        <VsReadout label="写入要等（平均）" sim={ok ? ms(now!.write) : "做不到"} theory={ms(lat.write)} color={trace.latency} note={`第 ${q.w} 快的往返`} />
        <VsReadout label="读要等（平均）" sim={ok ? ms(now!.read) : "做不到"} theory={ms(lat.read)} color={trace.latency} note={`第 ${q.r} 快的往返`} />
        <Readout label="最多能挂几台" value={`写 ${q.n - q.w} 台 · 读 ${q.n - q.r} 台`} sub={`现在挂了 ${q.down} 台`} />
      </LabReadouts>
      <LabNote tone={tone}>{note}</LabNote>
    </Lab>
  )
}
