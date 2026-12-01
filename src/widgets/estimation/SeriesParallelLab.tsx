import * as React from "react"
import { ClientNode, FlowMap, Label, Lab, LabControls, LabNote, LabReadouts, LabStage, PlayButton, Readout, ServerNode, SliderField, VsReadout, trace, usePlayback, useTime, type Pt } from "@/lab"
import { YEAR_MINUTES, availability, availabilityOf, downtime, eventSlots, replicaSeed, share, slotTime } from "./slots"

/*
 * k layers in series, n identical replicas in parallel in each, every replica up with probability a.
 * Theory: a layer is down only when all n are, 1 − (1 − a)^n up; the chain is up when every layer is.
 * Simulation: one year in minute slots, every replica down in a slot independently with probability 1 − a.
 */

export const MAX_LAYERS = 6
export const MAX_REPLICAS = 4
const SEED = 5
/** How many eventful minutes (some replica down) the picture steps through. */
const FRAMES = 24
const FRAME_SECONDS = 1.6
const LETTERS = "ABCDEF"

/** Availability of a layer and of the chain, with their unavailabilities computed without losing digits near 1. */
export function chainTheory(k: number, n: number, a: number) {
  const layerU = (1 - a) ** n
  const totalU = -Math.expm1(k * Math.log1p(-layerU))
  return { layer: 1 - layerU, layerU, total: 1 - totalU, totalU }
}

export interface Moment {
  slot: number
  /** down[j][i]: replica i of layer j is down in this minute. */
  down: boolean[][]
}

export function simulateChain(k: number, n: number, a: number, seed = SEED) {
  const u = 1 - a
  const sys = new Uint8Array(YEAR_MINUTES)
  const cnt = new Uint8Array(YEAR_MINUTES)
  let downMinutes = 0
  const firsts: Int32Array[][] = []
  for (let j = 0; j < k; j++) {
    if (j > 0) cnt.fill(0)
    firsts.push([])
    for (let i = 0; i < n; i++) {
      const slots = eventSlots(u, YEAR_MINUTES, replicaSeed(seed, j, i))
      for (let e = 0; e < slots.length; e++) {
        const s = slots[e]
        if (++cnt[s] === n && !sys[s]) {
          sys[s] = 1
          downMinutes++
        }
      }
      firsts[j].push(slots.subarray(0, FRAMES))
    }
  }
  // the first FRAMES minutes when anything at all was down: each replica's first FRAMES failures cover them
  const all = [...new Set(firsts.flatMap((layer) => layer.flatMap((s) => Array.from(s))))].sort((x, y) => x - y).slice(0, FRAMES)
  const moments: Moment[] = all.map((slot) => ({ slot, down: firsts.map((layer) => layer.map((s) => s.includes(slot))) }))
  return { downMinutes, availability: 1 - downMinutes / YEAR_MINUTES, moments }
}

/*
 * Picture, 340 wide. The user pill at (24, mid), 40 × 28, right port x = 44. Layers sit in columns between
 * the buses at x = 56 + P·j (P = 270 / k), the last bus at x = 326 and an arrow out to 336. Replicas in a
 * column are rows 36 apart from y = 46, boxes 26 high and w = clamp(P − 22, 26, 64) wide, so each stub
 * from a bus to a box is (P − w) / 2 ≥ 9.5 long. Layer letters sit 22 above the first row (baseline 24);
 * a fully down layer is marked「全停」18 below the last box.
 */
const X0 = 56
const X1 = 326
const TOP = 46
const ROW = 36
const BOX_H = 26

function ChainMap({ k, n, moment }: { k: number; n: number; moment?: Moment }) {
  const P = (X1 - X0) / k
  const w = Math.max(26, Math.min(64, P - 22))
  const ys = Array.from({ length: n }, (_, i) => TOP + i * ROW)
  const mid = (ys[0] + ys[n - 1]) / 2
  const bottom = ys[n - 1] + BOX_H / 2
  const height = bottom + 30
  const busX = (j: number) => X0 + P * j
  const cx = (j: number) => X0 + P * (j + 0.5)
  const layerDown = (j: number) => !!moment && moment.down[j].every(Boolean)
  const anyDown = moment ? moment.down.some((_, j) => layerDown(j)) : false
  const wire = anyDown ? trace.error : undefined
  const lines: React.ReactNode[] = []
  for (let j = 0; j <= k; j++) {
    const x = busX(j)
    if (n > 1) lines.push(<path key={`bus${j}`} d={`M${x} ${ys[0]}V${ys[n - 1]}`} />)
    for (const y of ys) {
      if (j > 0) lines.push(<path key={`in${j}-${y}`} d={`M${cx(j - 1) + w / 2} ${y}H${x}`} />)
      if (j < k) lines.push(<path key={`out${j}-${y}`} d={`M${x} ${y}H${cx(j) - w / 2}`} />)
    }
  }
  const user: Pt = [44, mid]
  return (
    <FlowMap width={340} height={height} label={`请求依次经过 ${k} 层，每层 ${n} 台副本`}>
      <ClientNode x={24} y={mid} w={40} h={28} label="用户" />
      <g style={wire ? { color: wire } : undefined}>
        <path d={`M${user[0]} ${mid}H${X0}`} strokeDasharray={anyDown ? "4 4" : undefined} />
        <path d={`M${X1} ${mid}H336`} />
        <path d={`M330 ${mid - 3.5}L336 ${mid}L330 ${mid + 3.5}`} />
      </g>
      <g>{lines}</g>
      {Array.from({ length: k }, (_, j) => (
        <g key={j}>
          <Label x={cx(j)} y={TOP - BOX_H / 2 - 9} muted size={12}>
            {k <= 3 ? `${LETTERS[j]} 层` : LETTERS[j]}
          </Label>
          {ys.map((y, i) => (
            <ServerNode key={i} x={cx(j)} y={y} w={w} h={BOX_H} label={`${LETTERS[j]}${i + 1}`} status={moment?.down[j][i] ? "down" : "ok"} />
          ))}
          {layerDown(j) && (
            <Label x={cx(j)} y={bottom + 18} color={trace.error} size={12} weight={500}>
              全停
            </Label>
          )}
        </g>
      ))}
    </FlowMap>
  )
}

function describe(m: Moment, n: number): { text: string; bad: boolean } {
  const names: string[] = []
  m.down.forEach((layer, j) => layer.forEach((d, i) => d && names.push(`${LETTERS[j]}${i + 1}`)))
  const dead = m.down.map((layer, j) => (layer.every(Boolean) ? LETTERS[j] : "")).filter(Boolean)
  if (dead.length) {
    const why = n === 1 ? `${dead.join("、")} 层只有一台` : `${dead.join("、")} 层的 ${n} 台同时坏了`
    return { text: `${slotTime(m.slot)}：${names.join("、")} 坏了。${why}，整条链路不可用。`, bad: true }
  }
  return { text: `${slotTime(m.slot)}：${names.join("、")} 坏了，同一层还有别的副本顶着，请求照常通过。`, bad: false }
}

/**
 * Layers in series, replicas in parallel, a per-replica availability: the chain drawn at the minutes
 * when something broke, and its availability from a simulated year beside 1 − (1 − a)^n per layer, to the k-th power.
 */
export function SeriesParallelLab() {
  const [k, setK] = React.useState(5)
  const [n, setN] = React.useState(1)
  const [nines, setNines] = React.useState(3)
  const a = 1 - 10 ** -nines
  const playback = usePlayback()
  const t = useTime(playback.playing, 1)
  const run = React.useMemo(() => simulateChain(k, n, a), [k, n, a])
  const theory = chainTheory(k, n, a)
  const moment = run.moments.length ? run.moments[Math.floor(t / FRAME_SECONDS) % run.moments.length] : undefined
  const scene = moment ? describe(moment, n) : null
  const expected = theory.totalU * YEAR_MINUTES

  const reset = () => {
    setK(5)
    setN(1)
    setNines(3)
  }

  const u = 1 - a
  let note: string
  if (n === 1) {
    note = k === 1 ? "只有一台，没有备份：它停多久，服务就停多久。" : `每层只有一台，${k} 层串联：哪台坏了都是全停。不可用差不多是各层相加：${k} × ${share(u)} ≈ ${share(theory.totalU)}。`
  } else {
    note = `每层 ${n} 台：同一分钟里 ${n} 台都坏，这一层才停，概率是 ${share(u)} 的 ${n} 次方，${share(u ** n)}。前提是它们各坏各的。`
  }
  if (expected < 30) note += expected * 60 < 1e-3 ? `一年预期停机不到 1 毫秒，仿真的一年里多半一次也碰不上。` : `一年预期只停 ${downtime(expected * 60)}，仿真里碰上几次全凭运气。`

  return (
    <Lab
      title="串联的层，并联的副本"
      hint="动画逐个播放仿真这一年里最早 24 次有机器坏掉的那一分钟：打叉的是坏的，一层全坏才会断。先看每层一台，再把每层改成 2 台。"
      actions={<PlayButton playback={playback} />}
      onReset={reset}
    >
      <LabStage>
        <ChainMap k={k} n={n} moment={moment} />
        <p className={`mt-2 min-h-10 text-center text-small ${scene?.bad ? "text-destructive" : "text-muted-foreground"}`} aria-live="off">
          {scene ? scene.text : "这一年没有一台坏过。"}
        </p>
      </LabStage>
      <LabControls columns={3}>
        <SliderField label="串联几层" value={k} onChange={setK} min={1} max={MAX_LAYERS} step={1} format={(v) => `${v} 层`} color={trace.request} />
        <SliderField label="每层几台" value={n} onChange={setN} min={1} max={MAX_REPLICAS} step={1} format={(v) => `${v} 台`} color={trace.good} />
        <SliderField label="每台的可用性" value={nines} onChange={setNines} min={2} max={4} step={0.1} format={(v) => availability(1 - 10 ** -v)} />
      </LabControls>
      <LabReadouts>
        <Readout label="每层 1 − (1−a)ⁿ" value={availabilityOf(theory.layerU)} color={trace.good} />
        <VsReadout label="整条链路的可用性" sim={availability(run.availability)} theory={availabilityOf(theory.totalU)} />
        <VsReadout label="一年停机" sim={downtime(run.downMinutes * 60)} theory={downtime(expected * 60)} color={trace.error} />
      </LabReadouts>
      <LabNote tone={theory.totalU <= 1e-4 ? "good" : theory.totalU > 0.01 ? "bad" : "neutral"}>{note}</LabNote>
    </Lab>
  )
}
