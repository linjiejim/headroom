import * as React from "react"
import { ControlField, FlowMap, Label, Lab, LabControls, LabNote, LabReadouts, LabStage, Readout, Segmented, SliderField, VsReadout, formatBytes, formatCount, formatDuration, formatSI, percent, sig, trace } from "@/lab"
import { ROWS_PER_PAGE, buildTree, costs, fillTheory, type InsertOrder } from "./btree"

/*
 * A B+ tree built for real (./btree.ts) and what it buys. Left: the tree's levels, one row each, with the
 * pages a lookup reads lit. Readouts: levels and page fill measured against theory, then the full-scale table:
 * one lookup against a full scan, and what every index costs a write. The tree is built for at most SIM_MAX
 * keys (up to ~50 ms); the full-scale numbers are the formulas at the chosen row count.
 *
 * Levels, 340 wide, a row every 30 from y 34: name x 8, page blocks from x 62 (at most 14 drawn, 11 wide on a
 * 13 pitch, ending by x 242, then "…"), the page count right-aligned at x 332. A lookup lights the first block of every row.
 */

const SIM_MAX = 100_000
const time = (t: number) => (t < 60 ? formatSI(t, "s") : formatDuration(t))
const INITIAL = { rows: 1e8, fanout: 64, order: "random" as InsertOrder, indexes: 2 }
const ORDERS: { value: InsertOrder; label: string }[] = [
  { value: "random", label: "随机键（如 UUID）" },
  { value: "increasing", label: "递增键（如自增 ID）" },
]

function Levels({ levels, fanout }: { levels: number[]; fanout: number }) {
  const top = 34
  const height = top + levels.length * 30 + 6
  return (
    <FlowMap width={340} height={height} label={`B+ 树有 ${levels.length} 层，每页最多 ${fanout} 个键，找一行读 ${levels.length} 页`}>
      <Label x={8} y={16} anchor="start" size={12} muted>
        每一层有多少页（亮的是找一行时读到的）
      </Label>
      {levels.map((count, i) => {
        const y = top + i * 30
        const shown = Math.min(14, count)
        return (
          <g key={i}>
            <Label x={8} y={y + 4} anchor="start" size={12}>
              {i === 0 ? "根" : i === levels.length - 1 ? "叶子" : `第 ${i + 1} 层`}
            </Label>
            {Array.from({ length: shown }, (_, j) => (
              <rect key={j} x={62 + j * 13} y={y - 7} width={11} height={14} rx={2} stroke="none" fill={j === 0 ? trace.request : "var(--muted)"} />
            ))}
            {count > shown && (
              <Label x={62 + shown * 13 + 2} y={y + 4} anchor="start" size={12} muted>
                …
              </Label>
            )}
            <Label x={332} y={y + 4} anchor="end" size={12} muted={i > 0}>
              {`${formatCount(count)} 页`}
            </Label>
            {i > 0 && <path d={`M67.5 ${y - 23}V${y - 8}`} stroke={trace.request} strokeWidth={1.4} />}
          </g>
        )
      })}
    </FlowMap>
  )
}

export function IndexLab() {
  const [s, setS] = React.useState(INITIAL)
  const d = React.useDeferredValue(s)
  const simN = Math.min(SIM_MAX, Math.round(d.rows))
  const tree = React.useMemo(() => buildTree(simN, d.fanout, d.order), [simN, d.fanout, d.order])
  const phi = fillTheory(d.order)
  const levelsTheory = Math.log(simN) / Math.log(d.fanout * phi)
  const big = costs(d.rows, d.fanout, phi, d.indexes)

  const note =
    `${formatCount(d.rows)} 行的表：扫全表要读 ${formatCount(big.scanPages)} 页、约 ${time(big.scanTime)}；走索引是 ${big.height} 层，上面几层很小、常在内存里，只有叶子和那一行要去盘上读，约 ${formatSI(big.lookupTime, "s")}。` +
    (d.order === "random" ? `随机键让页面只装满七成左右，树更大、写到处都是随机位置。` : `递增键总写在最右边，页面装满，写入也集中。`) +
    (d.indexes ? `代价在写：每插一行要改 ${big.treesPerWrite} 棵树，${d.indexes} 个索引多占约 ${formatBytes(big.indexBytes)}。` : `没有索引，写入只改一棵树，可每次查询都要扫全表。`)

  return (
    <Lab
      title="走索引和扫全表"
      hint={`拖表的行数、每页能放多少个键、插入的顺序和索引的个数。左边是真的建出来的一棵 B+ 树（最多建到 ${formatCount(SIM_MAX)} 行），下面的读数换算到整张表：一行 200 字节、一页 16 KB，SSD 随机读一页 100 μs。`}
      onReset={() => setS(INITIAL)}
    >
      <LabStage>
        <Levels levels={tree.levels} fanout={d.fanout} />
      </LabStage>
      <LabControls columns={2}>
        <ControlField label="键的顺序" className="col-span-full">
          <Segmented<InsertOrder> aria-label="键的顺序" value={s.order} onValueChange={(v) => v && setS((p) => ({ ...p, order: v }))} options={ORDERS} />
        </ControlField>
        <SliderField label="表有多少行" value={s.rows} onChange={(v) => setS((p) => ({ ...p, rows: v }))} min={1e3} max={1e10} log format={(v) => `${formatCount(v)} 行`} color={trace.request} />
        <SliderField label="每页最多放多少个键" value={s.fanout} onChange={(v) => setS((p) => ({ ...p, fanout: Math.round(v) }))} min={16} max={1024} log format={(v) => `${Math.round(v)} 个`} color={trace.capacity} />
        <SliderField label="这张表有几个索引" value={s.indexes} onChange={(v) => setS((p) => ({ ...p, indexes: Math.round(v) }))} min={0} max={5} step={1} format={(v) => `${v} 个`} color={trace.latency} />
      </LabControls>
      <LabReadouts>
        <VsReadout label={`树有几层（${formatCount(simN)} 行）`} sim={`${tree.height} 层`} theory={`log ≈ ${sig(levelsTheory, 2)}`} color={trace.request} />
        <VsReadout label="页面装满了多少" sim={percent(tree.fill)} theory={percent(phi)} color={trace.capacity} />
        <Readout label="走索引找一行" value={`${big.height} 层 · 约 ${formatSI(big.lookupTime, "s")}`} sub={`全表 ${formatCount(d.rows)} 行`} color={trace.good} />
        <Readout label="扫全表" value={time(big.scanTime)} sub={`读 ${formatCount(big.scanPages)} 页，每页 ${ROWS_PER_PAGE} 行`} color={trace.error} />
        <Readout label="写一行要改几棵树" value={`${big.treesPerWrite} 棵`} sub={d.indexes ? `索引多占 ${formatBytes(big.indexBytes)}` : "只有表本身"} color={trace.latency} />
      </LabReadouts>
      <LabNote>{note}</LabNote>
    </Lab>
  )
}
