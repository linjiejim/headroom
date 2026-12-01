import * as React from "react"
import { CacheNode, ClientNode, ControlField, DatabaseNode, FlowMap, Lab, LabControls, LabNote, LabReadouts, LabStage, Readout, Select, SliderField, VsReadout, formatCount, percent, sig, trace } from "@/lab"
import { DOUBLE_DELAY, ORDERS, STUCK, WRITE_GAP, invalidationTheory, simulateInvalidation, type InvalSettings, type Order } from "./invalidation"

/*
 * Four ways for a writer to keep the cache in step, and the interleaving that beats each one. Left: a
 * sequence diagram of that interleaving (who talks to whom, top to bottom). Right: the four orders
 * simulated on the same hot key (event-driven, ./invalidation.ts), as a table.
 *
 * Sequence diagram, 340 × 262: four lifelines at x 46 / 130 / 214 / 298, their nodes at y 26, dashed lines
 * from y 48 to 214; steps 30 apart from y 66, an arrow from one lifeline to another with its words on a
 * background patch just past the arrow's tail; the outcome on y 238.
 */

const INITIAL: InvalSettings & { order: Order } = { order: "write-del", reads: 500, ttl: 60 }
const LANES = [46, 130, 214, 298]
const TOP = 66
const STEP = 30

interface SeqStep {
  from: number
  to: number
  text: string
  tone?: "bad" | "fix"
}

const SEQUENCES: Record<Order, { actors: [string, string]; steps: SeqStep[]; outcome: string; tone: "bad" | "fix" }> = {
  "del-write": {
    actors: ["写", "读"],
    steps: [
      { from: 0, to: 3, text: "删除" },
      { from: 1, to: 3, text: "读，没有" },
      { from: 1, to: 2, text: "读到 v1" },
      { from: 0, to: 2, text: "写入 v2" },
      { from: 1, to: 3, text: "放入 v1", tone: "bad" },
    ],
    outcome: "缓存 v1，数据库 v2：旧值留到下次写或过期",
    tone: "bad",
  },
  "write-del": {
    actors: ["写", "读"],
    steps: [
      { from: 1, to: 3, text: "读，没有（刚过期）" },
      { from: 1, to: 2, text: "读到 v1" },
      { from: 0, to: 2, text: "写入 v2" },
      { from: 0, to: 3, text: "删除" },
      { from: 1, to: 3, text: "放入 v1（卡了一下）", tone: "bad" },
    ],
    outcome: "要刚好赶上过期、又卡一下，才留下旧值",
    tone: "bad",
  },
  "write-set": {
    actors: ["写 A", "写 B"],
    steps: [
      { from: 0, to: 2, text: "写入 v1" },
      { from: 1, to: 2, text: "写入 v2" },
      { from: 1, to: 3, text: "放入 v2" },
      { from: 0, to: 3, text: "放入 v1（卡了一下）", tone: "bad" },
    ],
    outcome: "两个写交错：缓存 v1，数据库 v2",
    tone: "bad",
  },
  double: {
    actors: ["写", "读"],
    steps: [
      { from: 0, to: 3, text: "删除" },
      { from: 1, to: 2, text: "没命中，读到 v1" },
      { from: 0, to: 2, text: "写入 v2" },
      { from: 1, to: 3, text: "放入 v1", tone: "bad" },
      { from: 0, to: 3, text: `${DOUBLE_DELAY} 秒后再删一次`, tone: "fix" },
    ],
    outcome: `旧值最多活 ${DOUBLE_DELAY} 秒`,
    tone: "fix",
  },
}

/** Rough width of a 12 px label: CJK about 12.5, the rest about 7. */
const textWidth = (s: string) => [...s].reduce((w, ch) => w + (/[　-鿿＀-￯]/.test(ch) ? 12.5 : 7), 0)

function Sequence({ order }: { order: Order }) {
  const seq = SEQUENCES[order]
  const names = [seq.actors[0], seq.actors[1], "数据库", "缓存"]
  const bottom = TOP + (seq.steps.length - 1) * STEP + 18
  const colorOf = (tone?: "bad" | "fix") => (tone === "bad" ? trace.error : tone === "fix" ? trace.good : "var(--muted-foreground)")
  return (
    <FlowMap width={340} height={bottom + 40} label={`${ORDERS.find((o) => o.value === order)!.label}时出问题的交错：${seq.outcome}`}>
      {names.map((n, i) => {
        const x = LANES[i]
        return (
          <g key={n}>
            <path d={`M${x} 44V${bottom}`} strokeDasharray="3 4" stroke="var(--faint-foreground)" strokeWidth={1} />
            {i < 2 ? <ClientNode x={x} y={26} w={56} h={28} label={n} /> : i === 2 ? <DatabaseNode x={x} y={26} w={56} h={36} label={n} /> : <CacheNode x={x} y={26} w={56} h={28} label={n} />}
          </g>
        )
      })}
      {seq.steps.map((st, i) => {
        const y = TOP + i * STEP
        const x0 = LANES[st.from]
        const x1 = LANES[st.to]
        const dir = Math.sign(x1 - x0)
        const color = colorOf(st.tone)
        const w = textWidth(st.text)
        const lx = dir > 0 ? x0 + 6 : x0 - 6 - w
        return (
          <g key={i}>
            <path d={`M${x0} ${y}H${x1 - dir * 2}`} stroke={color} strokeWidth={st.tone ? 1.8 : 1.3} />
            <path d={`M${x1 - dir * 8} ${y - 4}L${x1 - dir * 2} ${y}L${x1 - dir * 8} ${y + 4}`} stroke={color} strokeWidth={st.tone ? 1.8 : 1.3} />
            <rect x={lx - 2} y={y - 19} width={w + 4} height={15} fill="var(--sunken)" stroke="none" />
            <text x={lx} y={y - 7} fontSize={12} stroke="none" fill={st.tone ? color : "var(--foreground)"} fontWeight={st.tone ? 600 : undefined}>
              {`${i + 1}. ${st.text}`}
            </text>
          </g>
        )
      })}
      <text x={170} y={bottom + 24} textAnchor="middle" fontSize={13} fontWeight={600} stroke="none" fill={colorOf(seq.tone)}>
        {seq.outcome}
      </text>
    </FlowMap>
  )
}

const life = (s: number) => (Number.isFinite(s) ? (s < 60 ? `${sig(s, 2)} 秒` : `${sig(s / 60, 2)} 分钟`) : "—")
const perMille = (v: number) => (v === 0 ? "0" : v < 0.001 ? `${sig(v * 1000, 1)}` : `${sig(v * 1000, 2)}`)

export function InvalidationLab() {
  const [s, setS] = React.useState(INITIAL)
  const d = React.useDeferredValue(s)
  const settings = React.useMemo(() => ({ reads: d.reads, ttl: d.ttl }), [d.reads, d.ttl])
  const results = React.useMemo(() => Object.fromEntries(ORDERS.map(({ value }) => [value, simulateInvalidation(value, settings)])) as Record<Order, ReturnType<typeof simulateInvalidation>>, [settings])
  const sel = results[d.order]
  const th = invalidationTheory(d.order, settings)
  const label = ORDERS.find((o) => o.value === d.order)!.label
  const stuckCount = Math.round(sel.stuck * sel.writes)

  let tone: "neutral" | "good" | "warn" | "bad" = "neutral"
  let note: string
  if (d.order === "del-write") {
    tone = "bad"
    note = `删掉缓存到写进数据库之间有几毫秒，每秒 ${formatCount(d.reads)} 个读，总有人在这段时间里没命中、读到旧值又放回去：每千次写有 ${perMille(sel.stuck)} 次留下旧值（上限是 ${percent(th.raceBound)} 的写都中招），平均卡 ${life(sel.stuckLife)}，直到下次写或过期。${percent(sel.staleReads, 1)} 的读拿到的是旧值。`
  } else if (d.order === "write-del") {
    tone = sel.stuck > 0 ? "warn" : "neutral"
    note = `顺序对了，坏的交错就难得多：要有一个读恰好没命中（刚过期），读完旧值后又卡住，等写完、删完才放回去。每千次写 ${perMille(sel.stuck)} 次（两千次写里只有 ${stuckCount} 次，平均活多久的仿真值因此很不稳），可一旦发生就卡到下次写或过期（最长的一次 ${life(sel.longest)}）。写库和删缓存之间那一小段，读照样拿到旧值：窗口小了，没有消失。`
  } else if (d.order === "write-set") {
    note = `写完库直接放新值，读几乎不会失手；出事要靠两个写交错，又碰上先写的那个卡住。它的代价在别处：没人读的值也要写进缓存，两次写之间、写缓存失败时照样留下旧值。`
  } else {
    tone = "good"
    note = `先删再写的竞争照样发生，可 ${DOUBLE_DELAY} 秒后的第二次删除把读放回去的旧值清掉：旧值最多活 ${DOUBLE_DELAY} 秒左右，读到旧值的比例从 ${percent(results["del-write"].staleReads, 1)} 降到 ${percent(sel.staleReads, 2)}。代价是每次写多一次删除和一段延迟任务，第二次删除失败时照样留下旧值。`
  }

  return (
    <Lab
      title="写的时候，缓存怎么跟上"
      hint={`一个热键，读写都有耗时：缓存操作约 0.5 ms，读库 2 ms，写库 5 ms，百分之一的时候还会卡上 100 ms 左右。平均每 ${WRITE_GAP} 秒写一次。切换写的顺序，拖读的频率和 TTL。`}
      onReset={() => setS(INITIAL)}
    >
      <LabStage>
        <div className="grid items-start gap-x-6 gap-y-4 @xl:grid-cols-[auto_minmax(0,1fr)]">
          <Sequence order={s.order} />
          <div className="overflow-x-auto">
            <table className="w-full text-small tabular">
              <thead>
                <tr className="text-muted-foreground">
                  <th className="py-1 pr-3 text-left font-medium">写的顺序</th>
                  <th className="py-1 pr-3 text-right font-medium">{`每千次写卡住`}</th>
                  <th className="py-1 pr-3 text-right font-medium">读到旧值</th>
                  <th className="py-1 text-right font-medium">最长</th>
                </tr>
              </thead>
              <tbody>
                {ORDERS.map(({ value, label: l }) => {
                  const r = results[value]
                  return (
                    <tr key={value} className={value === d.order ? "border-t font-medium" : "border-t text-muted-foreground"}>
                      <td className="py-1 pr-3">{l}</td>
                      <td className="py-1 pr-3 text-right">{perMille(r.stuck)}</td>
                      <td className="py-1 pr-3 text-right">{percent(r.staleReads, r.staleReads < 0.01 ? 2 : 1)}</td>
                      <td className="py-1 text-right">{life(r.longest)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            <p className="mt-2 text-caption text-muted-foreground">{`「卡住」：旧值在缓存里活过 ${STUCK} 秒，不再是写自己那一小段窗口。仿真 ${formatCount(results[d.order].writes)} 次写。`}</p>
          </div>
        </div>
      </LabStage>
      <LabControls columns={2}>
        <ControlField label="写的顺序" className="col-span-full">
          <Select aria-label="写的顺序" value={s.order} onValueChange={(v) => v && setS((p) => ({ ...p, order: v as Order }))} options={ORDERS} />
        </ControlField>
        <SliderField label="这个键每秒被读多少次" value={s.reads} onChange={(v) => setS((p) => ({ ...p, reads: v }))} min={10} max={2000} log format={(v) => `${formatCount(Math.round(v))} 次`} color={trace.request} />
        <SliderField label="TTL：放进缓存后多久过期" value={s.ttl} onChange={(v) => setS((p) => ({ ...p, ttl: v }))} min={2} max={600} log format={life} color={trace.fourth} />
      </LabControls>
      <LabReadouts>
        <VsReadout label="卡住的旧值平均活多久" sim={stuckCount === 0 ? "没有" : stuckCount < 10 ? `${life(sel.stuckLife)}（${stuckCount} 次）` : life(sel.stuckLife)} theory={th.canStick ? life(th.stuckLife) : `不超过 ${STUCK} 秒`} color={trace.error} />
        <Readout label={`每千次写卡住（${label}）`} value={perMille(sel.stuck)} color={trace.error} />
        <Readout label="读到旧值" value={percent(sel.staleReads, sel.staleReads < 0.01 ? 2 : 1)} sub={`TTL ${life(d.ttl)}`} />
      </LabReadouts>
      <LabNote tone={tone}>{note}</LabNote>
    </Lab>
  )
}
