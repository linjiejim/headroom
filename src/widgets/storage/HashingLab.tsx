import * as React from "react"
import { ControlField, FlowMap, Label, Lab, LabControls, LabNote, LabReadouts, LabStage, Plot, Segmented, SliderField, VsReadout, formatCount, percent, sig, trace } from "@/lab"
import { KEYS, SAMPLE_KEYS, hashing, hashingTheory, idsOf, keyPosition, type Change, type HashSettings, type Placement } from "./hashing"

/*
 * Mod-N or a ring, add or remove a node. Left: the ring. Every key sits at its hash position; the ones that
 * changed node are orange. On a ring, the arcs alternate two shades so each node's stretches show, and the
 * nodes' points are ticks (when there are few enough to draw). Right: each node's share of the keys after
 * the change, against the fair 1/N.
 *
 * Ring, 340 × 250: centre (170, 125), radius 88; arcs as 360 short strokes on r 88; key dots on r 100; ticks
 * from r 80 to 96; a caption on y 18.
 */

const INITIAL: HashSettings = { placement: "ring", change: "add", nodes: 10, vnodes: 1 }
const CX = 170
const CY = 125
const R = 88
const SEGMENTS = 360

const polar = (p: number, r: number): [number, number] => {
  const a = p * 2 * Math.PI - Math.PI / 2
  return [CX + r * Math.cos(a), CY + r * Math.sin(a)]
}

function Ring({ s, run }: { s: HashSettings; run: ReturnType<typeof hashing> }) {
  const moved = (k: number) => run.owner.before(k) !== run.owner.after(k)
  const keys = Array.from({ length: SAMPLE_KEYS }, (_, k) => ({ p: keyPosition(k), moved: moved(k) }))
  const ring = run.rings?.after
  const arcs: React.ReactNode[] = []
  if (ring) {
    for (let i = 0; i < SEGMENTS; i++) {
      const p0 = i / SEGMENTS
      const p1 = (i + 1) / SEGMENTS
      const owner = ring.locate((p0 + p1) / 2)
      const changed = run.rings!.before.locate((p0 + p1) / 2) !== owner
      const [x0, y0] = polar(p0, R)
      const [x1, y1] = polar(p1, R)
      arcs.push(<path key={i} d={`M${x0.toFixed(2)} ${y0.toFixed(2)}L${x1.toFixed(2)} ${y1.toFixed(2)}`} stroke={changed ? trace.latency : owner % 2 ? trace.request : trace.second} strokeWidth={changed ? 6 : 4} strokeLinecap="butt" />)
    }
  }
  const ticks = ring && ring.pos.length <= 600 ? Array.from(ring.pos, (p, i) => ({ p, node: ring.owner[i] })) : []
  const movedCount = keys.filter((k) => k.moved).length
  return (
    <FlowMap width={340} height={250} label={`${SAMPLE_KEYS} 个键里有 ${movedCount} 个换了节点`}>
      <Label x={CX} y={16} size={12} muted>
        {s.placement === "ring" ? "环上的位置 = 哈希值；橙色是换了节点的" : "按哈希值排成一圈；橙色是换了节点的"}
      </Label>
      {!ring && <circle cx={CX} cy={CY} r={R} stroke="var(--faint-foreground)" strokeWidth={1} fill="none" />}
      {arcs}
      {ticks.map((t, i) => {
        const [x0, y0] = polar(t.p, R - 8)
        const [x1, y1] = polar(t.p, R + 8)
        return <path key={i} d={`M${x0} ${y0}L${x1} ${y1}`} stroke="var(--foreground)" strokeWidth={1} />
      })}
      {keys.map((k, i) => {
        const [x, y] = polar(k.p, R + 13)
        return <circle key={i} cx={x} cy={y} r={2} fill={k.moved ? trace.latency : "var(--muted-foreground)"} stroke="none" opacity={k.moved ? 1 : 0.5} />
      })}
      <Label x={CX} y={CY - 4} size={13} weight={600} color={trace.latency}>
        {`${percent(run.moved)} 换了节点`}
      </Label>
      <Label x={CX} y={CY + 14} size={12} muted>
        {s.change === "add" ? `${s.nodes} 台 → ${s.nodes + 1} 台` : `${s.nodes} 台 → ${s.nodes - 1} 台`}
      </Label>
    </FlowMap>
  )
}

export function HashingLab() {
  const [s, setS] = React.useState<HashSettings>(INITIAL)
  const d = React.useDeferredValue(s)
  const run = React.useMemo(() => hashing(d), [d])
  const th = hashingTheory(d)
  const { after } = idsOf(d)
  const shares = run.rings ? run.rings.after.shares : after.map(() => 1 / after.length)
  const fair = 1 / after.length

  let tone: "neutral" | "good" | "warn" | "bad" = "neutral"
  let note: string
  if (d.placement === "mod") {
    tone = "bad"
    note = `键 → 哈希 mod N。N 一变，几乎每个键算出来的节点都变了：${percent(run.moved)} 的键要搬家（理论 ${percent(th.moved)}），缓存几乎全部失效、存储要搬几乎全部数据。负载倒是很匀。`
  } else if (d.vnodes < 20) {
    tone = "warn"
    note = `哈希环上只有新节点接手的那几段要搬：这次是 ${percent(run.moved)}，平均来说是 1/(N+1) = ${percent(th.moved)}。可每台只有 ${d.vnodes} 个点，段长全靠运气：最忙的一台是平均的 ${sig(run.spread.maxOverMean, 2)} 倍，搬多少也忽多忽少。把虚拟节点拖多一些。`
  } else {
    tone = "good"
    note = `每台机器在环上放 ${d.vnodes} 个点，段长的运气被平均掉：负载的变异系数 ${sig(run.spread.cv, 2)}（理论 ${sig(th.cv, 2)}，约 1/√v），最忙的一台是平均的 ${sig(run.spread.maxOverMean, 2)} 倍。${d.change === "add" ? "新机器" : "去掉的那台"}的 ${d.vnodes} 段从各台身上各${d.change === "add" ? "接一点" : "分出去一点"}，只搬 ${percent(run.moved)}。`
  }

  return (
    <Lab
      title="加一台机器，要搬多少"
      hint={`${formatCount(KEYS)} 个键分在 N 台机器上。切换取模和哈希环，加一台或去掉一台，拖机器数和每台的虚拟节点数。左边是环（画了 ${SAMPLE_KEYS} 个键），右边是改动后每台分到多少。`}
      onReset={() => setS(INITIAL)}
    >
      <LabStage>
        <div className="grid items-center gap-x-6 gap-y-4 @xl:grid-cols-[auto_minmax(0,1fr)]">
          <Ring s={s} run={run} />
          <Plot
            height={220}
            x={{ min: 0, max: shares.length, label: "机器（改动后）" }}
            y={{ min: 0, max: 4, label: "分到的键是平均的几倍", ticks: [0, 1, 2, 3, 4], format: (v) => `${v}×` }}
            series={[
              { points: [...shares.map((v, k) => [k, Math.min(4, v / fair)] as [number, number]), [shares.length, Math.min(4, shares[shares.length - 1] / fair)] as [number, number]], step: true, label: "每台", color: trace.request },
              { fn: () => 1, label: "平均", color: trace.capacity, dashed: true },
            ]}
          />
        </div>
      </LabStage>
      <LabControls columns={2}>
        <ControlField label="怎么放">
          <Segmented<Placement>
            aria-label="怎么放"
            value={s.placement}
            onValueChange={(v) => v && setS((p) => ({ ...p, placement: v }))}
            options={[
              { value: "mod", label: "哈希取模" },
              { value: "ring", label: "哈希环" },
            ]}
          />
        </ControlField>
        <ControlField label="改动">
          <Segmented<Change>
            aria-label="改动"
            value={s.change}
            onValueChange={(v) => v && setS((p) => ({ ...p, change: v }))}
            options={[
              { value: "add", label: "加一台" },
              { value: "remove", label: "去掉一台" },
            ]}
          />
        </ControlField>
        <SliderField label="机器数 N" value={s.nodes} onChange={(v) => setS((p) => ({ ...p, nodes: Math.round(v) }))} min={3} max={50} step={1} format={(v) => `${v} 台`} color={trace.request} />
        <SliderField label="每台的虚拟节点数 v" value={s.vnodes} onChange={(v) => setS((p) => ({ ...p, vnodes: Math.round(v) }))} min={1} max={500} log format={(v) => `${Math.round(v)} 个`} color={trace.second} disabled={s.placement !== "ring"} />
      </LabControls>
      <LabReadouts>
        <VsReadout label="要搬家的键" sim={percent(run.moved)} theory={percent(th.moved)} color={trace.latency} />
        <VsReadout label="最忙的一台是平均的" sim={`${sig(run.spread.maxOverMean, 3)} 倍`} theory={`约 ${sig(th.busiest, 3)} 倍`} color={trace.capacity} />
        <VsReadout label="份额的变异系数" sim={sig(run.spread.cv, 2)} theory={sig(th.cv, 2)} />
      </LabReadouts>
      <LabNote tone={tone}>{note}</LabNote>
    </Lab>
  )
}
