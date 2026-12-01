import * as React from "react"
import { ControlField, FlowMap, Label, Lab, LabControls, LabNote, LabReadouts, LabStage, Readout, Segmented, SliderField, majority, trace } from "@/lab"

/*
 * Five nodes, the network cut into two groups. A group may pick a leader if it holds at least k of the five votes.
 * Too few votes needed and both sides pick one (split brain); too many and neither side can (nobody can write).
 * Exactly a majority, ⌊n/2⌋ + 1, is the only rule under which at most one side ever has a leader, whatever the cut:
 * two groups can't both hold more than half of five.
 *
 * Picture, 340 × 150: two dashed group boxes; nodes are circles (r 15) in a row inside each, the elected one bold
 * with "主" under it; captions above (y 18) and the verdict at y 142.
 */

type Split = "5" | "4+1" | "3+2"
const SPLITS: Record<Split, number[]> = { "5": [5], "4+1": [4, 1], "3+2": [3, 2] }
const N = 5
const INITIAL = { split: "3+2" as Split, k: 2 }

export function VoteLab() {
  const [split, setSplit] = React.useState<Split>(INITIAL.split)
  const [k, setK] = React.useState(INITIAL.k)
  const groups = SPLITS[split]
  const leaders = groups.filter((g) => g >= k).length
  const usable = groups.filter((g) => g >= k).reduce((s, g) => s + g, 0)
  const m = majority(N)

  // layout: boxes side by side, widths in proportion to their nodes
  const gap = 24
  const cell = 46
  const widths = groups.map((g) => g * cell + 12)
  const total = widths.reduce((s, w) => s + w, 0) + gap * (groups.length - 1)
  let x0 = (340 - total) / 2
  const boxes = groups.map((g, i) => {
    const b = { x: x0, w: widths[i], size: g, elected: g >= k }
    x0 += widths[i] + gap
    return b
  })
  const tone = leaders > 1 ? "bad" : leaders === 0 ? "warn" : "good"
  const note =
    leaders > 1
      ? `只要 ${k} 票就能当主：断成 ${split} 后两边各凑够了票，各选出一个主，都接受写入。这就是脑裂，网络一恢复就有两份对不上的数据。`
      : leaders === 0
        ? `要 ${k} 票才能当主：哪一边都凑不够，整个系统没有主，写不进去。${k > m ? `票数要求比多数（${m}）还高，挂一台都不行。` : ""}`
        : k === m
          ? `要 ${m} 票，正好是多数：五台里不可能有两边都超过一半，所以最多一个主。少数那一侧没有主，只能拒绝写入，这就是 CAP 里的「拒绝」。`
          : `这次只有一边凑够了 ${k} 票。可换一种断法，${k < m ? "两边可能都凑够" : "可能谁都凑不够"}：只有要求正好是多数（${m} 票）时，任何断法都最多一个主。`

  return (
    <Lab title="当主要几票" hint="选网络怎么断，再拖当主需要的票数。看有几边能选出主。" onReset={() => (setSplit(INITIAL.split), setK(INITIAL.k))}>
      <LabStage>
        <FlowMap width={340} height={150} label={`5 台断成 ${split}，要 ${k} 票当主：${leaders} 个主`}>
          {boxes.map((b, i) => {
            const cx = (j: number) => b.x + 6 + cell / 2 + j * cell
            return (
              <g key={i}>
                {groups.length > 1 && <rect x={b.x} y={30} width={b.w} height={88} rx={8} strokeDasharray="4 4" stroke="var(--muted-foreground)" />}
                <Label x={b.x + b.w / 2} y={22} size={12} muted>
                  {`${b.size} 台`}
                </Label>
                {Array.from({ length: b.size }, (_, j) => {
                  const lead = b.elected && j === 0
                  return (
                    <g key={j}>
                      <circle cx={cx(j)} cy={68} r={15} fill={lead ? trace.second : "var(--background)"} fillOpacity={lead ? 0.25 : 1} strokeWidth={lead ? 2.5 : 1.5} />
                      <Label x={cx(j)} y={100} size={12} color={lead ? trace.second : undefined} muted={!lead} weight={lead ? 600 : undefined}>
                        {lead ? "主" : "从"}
                      </Label>
                    </g>
                  )
                })}
              </g>
            )
          })}
          {groups.length > 1 && <path d={`M${boxes[0].x + boxes[0].w + 6} 62L${boxes[1].x - 6} 74M${boxes[0].x + boxes[0].w + 6} 74L${boxes[1].x - 6} 62`} stroke={trace.error} strokeWidth={2} />}
          <Label x={170} y={142} size={12} color={leaders > 1 ? trace.error : leaders === 0 ? trace.latency : trace.good}>
            {leaders > 1 ? "两个主：脑裂" : leaders === 0 ? "没有主：写不进去" : "一个主"}
          </Label>
        </FlowMap>
      </LabStage>
      <LabControls>
        <ControlField label="网络断成">
          <Segmented<Split>
            value={split}
            onValueChange={setSplit}
            aria-label="网络断成"
            options={[
              { value: "5", label: "不断" },
              { value: "4+1", label: "4 + 1" },
              { value: "3+2", label: "3 + 2" },
            ]}
          />
        </ControlField>
        <SliderField label="当主需要的票数" value={k} onChange={(v) => setK(Math.round(v))} min={1} max={5} step={1} format={(v) => `${v} 票`} color={trace.second} />
      </LabControls>
      <LabReadouts>
        <Readout label="主的个数" value={`${leaders} 个`} sub={leaders > 1 ? "脑裂" : leaders === 0 ? "不可用" : "正常"} />
        <Readout label="还能写的副本" value={`${usable} 台`} sub={`共 ${N} 台`} />
        <Readout label="多数" value={`${m} 票`} sub="⌊5/2⌋ + 1：两边不可能都有" />
      </LabReadouts>
      <LabNote tone={tone}>{note}</LabNote>
    </Lab>
  )
}
