import * as React from "react"
import { ControlField, Lab, LabControls, LabNote, LabReadouts, LabStage, Plot, Readout, Segmented, SliderField, VsReadout, formatCount, percent, trace } from "@/lab"
import { availability, downtime } from "@/widgets/estimation/slots"
import { HBars, type BarRow } from "@/widgets/request-life/HBars"
import { APP } from "./app"
import { PRICE, bestReserved, bill, serversTheory, simulateZones, zoneTheory, type CostSettings } from "./cost"

/*
 * 拾光's monthly bill (illustrative prices). Bars: the four lines of the bill. Plot: app servers needed hour
 * by hour, with the reserved ones as a line (what sticks out above it is bought on demand). Readouts: the
 * total and per million views, the cheapest reserved count, and availability by zones, simulated over ten
 * years against the correlated-failure formula.
 */

type Zones = CostSettings["zones"]
interface UiSettings {
  dau: number
  /** Reserved servers as a share of the day's peak. */
  reservedShare: number
  zones: Zones
  month: number
}

const INITIAL: UiSettings = { dau: APP.dau, reservedShare: 0, zones: 1, month: 12 }
const ZONES: { value: string; label: string }[] = [
  { value: "1", label: "1 个" },
  { value: "2", label: "2 个" },
  { value: "3", label: "3 个" },
]
const usd = (v: number) => `$${Math.round(v).toLocaleString("en-US")}`
const cents = (v: number) => `$${v.toFixed(2)}`

function niceMax(v: number) {
  const p = 10 ** Math.floor(Math.log10(v))
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p
  return 10 * p
}

const ZONE_SIM = new Map<number, ReturnType<typeof simulateZones>>()
function zoneSim(z: number) {
  let r = ZONE_SIM.get(z)
  if (!r) ZONE_SIM.set(z, (r = simulateZones(z)))
  return r
}

export function CostLab() {
  const [s, setS] = React.useState<UiSettings>(INITIAL)
  const d = React.useDeferredValue(s)
  const base: CostSettings = { dau: d.dau, reserved: 0, zones: d.zones, month: d.month }
  const hourly = serversTheory(base)
  const peak = Math.max(...hourly)
  const reserved = Math.round(d.reservedShare * peak)
  const cs = { ...base, reserved }
  const b = bill(cs, hourly)
  const best = bestReserved(hourly)
  const bestBill = bill({ ...base, reserved: best }, hourly)
  const oneZone = bill({ ...cs, zones: 1, reserved: Math.round(d.reservedShare * Math.max(...serversTheory({ ...base, zones: 1 }))) })
  const sim = zoneSim(d.zones)
  const U = zoneTheory(d.zones)

  const items = [
    { key: "servers", label: "应用服务器", v: b.servers, color: trace.request },
    { key: "data", label: "数据库和缓存", v: b.dataTier, color: trace.capacity },
    { key: "storage", label: "照片存储", v: b.storage, color: trace.latency },
    { key: "egress", label: "CDN 流量", v: b.egress, color: trace.second },
  ]
  const max = niceMax(Math.max(...items.map((i) => i.v)))
  const rows: BarRow[] = items.map((i) => ({ key: i.key, label: i.label, segments: [{ start: 0, end: i.v, color: i.color }], value: usd(i.v), dot: i.color }))
  const top = items.reduce((a, c) => (c.v > a.v ? c : a))

  const set = (patch: Partial<UiSettings>) => setS((p) => ({ ...p, ...patch }))
  const extra = b.total - oneZone.total
  let note: string
  let tone: "good" | "warn" | "neutral" = "neutral"
  if (d.zones > 1) {
    note = `${d.zones} 个可用区，挂掉一个时剩下的要接住全部流量：服务器、数据库和缓存是一个区时的 ${d.zones === 2 ? "2" : "1.5"} 倍，每月多花 ${usd(extra)}（${percent(extra / oneZone.total)}）。换来的是一年停机从约 ${downtime(zoneTheory(1) * 525_600 * 60)}降到 ${downtime(U * 525_600 * 60)}；剩下的几乎都是所有区一起出事的那一部分。${d.zones === 2 ? "3 个区每个只要多备一半，更便宜。" : ""}`
    tone = "warn"
  } else if (reserved > best + 1) {
    note = `预留了 ${reserved} 台：半夜用不上的也要付钱。峰值只有平均的 1.9 倍时，按峰值全部预留比全按量还贵；最省的是预留 ${best} 台（一天里至少有六成以上的时间用得上的那部分），其余按量。不过服务器只占账单的 ${percent(b.servers / b.total)}。`
    tone = "warn"
  } else {
    note = `账单里最大的一项：${top.label}，${usd(top.v)}，占 ${percent(top.v / b.total)}。每百万次看图 ${cents(b.perMillion)}。照片只增不减，存储费每个月都在涨；把月份拖到第 36 个月看看。`
  }

  return (
    <Lab
      title="拾光一个月花多少钱"
      hint={`价格是示意的量级：服务器按量每小时 $${PRICE.onDemand}、预留 $${PRICE.reserved}；对象存储每 GB 每月 $${PRICE.storage}；CDN 每 GB $${PRICE.egress}。拖日活、预留多少、几个可用区、上线第几个月。`}
      onReset={() => setS(INITIAL)}
    >
      <LabStage plain>
        <HBars rows={rows} axis={{ min: 0, max, ticks: [0, max / 2, max], format: usd, label: "每月（美元，示意）" }} ariaLabel={`每月账单：${items.map((i) => `${i.label} ${usd(i.v)}`).join("，")}，合计 ${usd(b.total)}`} />
        <div className="mt-3">
          <Plot
            height={150}
            x={{ min: 0, max: 24, label: "时刻", ticks: [0, 6, 12, 18, 24], format: (v) => `${Math.round(v)}:00` }}
            y={{ min: 0, max: Math.ceil(peak * 1.2), label: "需要的应用服务器（台）", format: (v) => `${Math.round(v)}` }}
            series={[{ points: [...hourly.map((n, h) => [h, n] as [number, number]), [24, hourly[23]]], label: "每小时需要", color: trace.request, step: true, area: true }]}
            lines={reserved > 0 ? [{ y: reserved, label: `预留 ${reserved} 台`, color: trace.capacity }] : []}
          />
        </div>
      </LabStage>
      <LabControls columns={2}>
        <SliderField label="日活" value={s.dau} onChange={(v) => set({ dau: v })} min={500_000} max={50_000_000} log format={(v) => `${formatCount(v)} 人`} color={trace.request} />
        <SliderField label="应用服务器预留峰值的" value={s.reservedShare} onChange={(v) => set({ reservedShare: v })} min={0} max={1} step={0.05} format={(v) => (v === 0 ? "全按量" : percent(v))} color={trace.capacity} />
        <SliderField label="上线第几个月" value={s.month} onChange={(v) => set({ month: Math.round(v) })} min={1} max={36} step={1} format={(v) => `第 ${Math.round(v)} 个月`} color={trace.latency} />
        <ControlField label="可用区">
          <Segmented<string> aria-label="可用区" value={String(s.zones)} onValueChange={(v) => v && set({ zones: Number(v) as Zones })} options={ZONES} />
        </ControlField>
      </LabControls>
      <LabReadouts>
        <Readout label="每月合计" value={usd(b.total)} sub={`每百万次看图 ${cents(b.perMillion)}`} />
        <Readout label="应用服务器" value={usd(b.servers)} sub={`最省：预留 ${best} 台，${usd(bestBill.servers)}`} color={trace.request} />
        <VsReadout label="可用性" sim={availability(1 - sim.unavailability)} theory={availability(1 - U)} color={trace.good} note={`一年停 ${downtime(sim.downPerYear * 60)}（仿真十年）`} />
        <Readout label="比 1 个区多花" value={d.zones > 1 ? usd(extra) : "—"} sub={d.zones > 1 ? `每月 +${percent(extra / oneZone.total)}` : "每区可用性 99.9%"} />
      </LabReadouts>
      <LabNote tone={tone}>{note}</LabNote>
    </Lab>
  )
}
