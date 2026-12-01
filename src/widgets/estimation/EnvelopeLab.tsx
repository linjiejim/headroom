import * as React from "react"
import { ControlField, Lab, LabControls, LabNote, LabReadouts, LabStage, Readout, Segmented, SliderField, formatBytes, formatCount, formatSI, percent, sig, trace } from "@/lab"
import { cn } from "@/lib/utils"

/*
 * Back-of-the-envelope: from daily actives to QPS, writes, storage and bandwidth, each divided by what
 * one machine does (orders of magnitude from /reference#single-machine). Every number is linear in
 * DAU, so the one with the largest ratio is the first to cross its machine as the product grows.
 */

export interface EnvelopeInput {
  /** Daily active users (or devices). */
  dau: number
  /** Requests each of them sends per day. */
  perUser: number
  /** Share of requests that write a record, 0–1. */
  writeShare: number
  /** Bytes per record; every read and write moves one record. */
  bytes: number
  /** Years the records are kept. */
  years: number
  /** Peak hour ÷ daily average. */
  peak: number
}

export function envelope(p: EnvelopeInput) {
  const perDay = p.dau * p.perUser
  const avg = perDay / 86_400
  const peakQps = avg * p.peak
  const peakWrite = peakQps * p.writeShare
  const peakRead = peakQps - peakWrite
  const storageYear = perDay * p.writeShare * p.bytes * 365
  const storageTotal = storageYear * p.years
  /** bits per second at the peak */
  const bandwidth = peakQps * p.bytes * 8
  return { perDay, avg, peakQps, peakWrite, peakRead, storageYear, storageTotal, bandwidth }
}

/** One machine, as an order of magnitude, from the reference page's ranges. */
export const SINGLE = {
  app: 5000, // 应用服务器：每秒几千次
  cache: 100_000, // 内存缓存单实例：每秒约 10 万次
  dbWrite: 2000, // 关系数据库带事务写入并落盘：每秒千次到万次级，取偏保守的一头（它最难拆）
  disk: 10e12, // SSD：几 TB 到几十 TB
  nic: 10e9, // 网卡：10–25 Gbps，取常见的万兆
} as const

type Key = "qps" | "read" | "write" | "storage" | "bandwidth"

export interface Row {
  key: Key
  name: string
  machine: string
  value: number
  capacity: number
  ratio: number
  text: string
  capText: string
  /** What to change when this is the number that crosses first. */
  action: string
}

/** 6944 次/秒, 1.16 万次/秒: whole numbers below 10 000 so the text matches the arithmetic. */
const qps = (v: number) => (v >= 1e4 ? formatCount(v, "次/秒") : v >= 10 ? `${Math.round(v)} 次/秒` : `${sig(v, 2)} 次/秒`)
const bps = (v: number) => formatSI(v, "bps")

export function rows(p: EnvelopeInput): Row[] {
  const e = envelope(p)
  const r = (key: Key, name: string, machine: string, value: number, capacity: number, text: string, capText: string, action: string): Row => ({
    key,
    name,
    machine,
    value,
    capacity,
    ratio: value / capacity,
    text,
    capText,
    action,
  })
  return [
    r("qps", "峰值请求", "应用服务器", e.peakQps, SINGLE.app, qps(e.peakQps), qps(SINGLE.app), "应用服务器没有状态，加机器就行"),
    r("read", "峰值读", "缓存", e.peakRead, SINGLE.cache, qps(e.peakRead), qps(SINGLE.cache), "加缓存节点或只读副本"),
    r("write", "峰值写入", "数据库主库", e.peakWrite, SINGLE.dbWrite, qps(e.peakWrite), qps(SINGLE.dbWrite), "写入要分片、批量写或换更适合写的存储，这是最难拆的一种"),
    r("storage", `${p.years} 年总存储`, "硬盘", e.storageTotal, SINGLE.disk, formatBytes(e.storageTotal), formatBytes(SINGLE.disk), "先把冷数据归档、压缩，还不够再分片"),
    r("bandwidth", "峰值带宽", "网卡", e.bandwidth, SINGLE.nic, bps(e.bandwidth), bps(SINGLE.nic), "静态内容交给 CDN，或者压缩、多台分担"),
  ]
}

/** "2.3 倍", "1.39 万倍", "23%", "不到 1%". */
export function ratioText(ratio: number): string {
  if (!Number.isFinite(ratio)) return "—"
  if (ratio >= 1e4 * 0.9995) return formatCount(ratio, "倍")
  if (ratio >= 1) return `${sig(ratio, 3)} 倍`
  if (ratio >= 0.01) return percent(ratio)
  return "不到 1%"
}

type Preset = "social" | "news" | "iot"
const PRESETS: Record<Preset, { label: string; input: EnvelopeInput }> = {
  social: { label: "社交短文", input: { dau: 1e7, perUser: 20, writeShare: 0.1, bytes: 1000, years: 5, peak: 3 } },
  news: { label: "资讯阅读", input: { dau: 5e7, perUser: 40, writeShare: 0.01, bytes: 1000, years: 3, peak: 5 } },
  iot: { label: "设备上报", input: { dau: 1e6, perUser: 1440, writeShare: 0.95, bytes: 100, years: 1, peak: 2 } },
}
const INITIAL = PRESETS.social.input

const same = (a: EnvelopeInput, b: EnvelopeInput) => (Object.keys(a) as (keyof EnvelopeInput)[]).every((k) => Math.abs(a[k] - b[k]) <= 1e-9 * Math.abs(b[k]))

/** Ratio axis: 1/10 000 … 10 000 times one machine, the machine line in the middle. */
const LO = -4
const HI = 4
const pos = (ratio: number) => (Math.min(HI, Math.max(LO, Math.log10(Math.max(ratio, 1e-12)))) - LO) / (HI - LO)
const TICKS: [number, string][] = [
  [-4, "万分之一"],
  [-2, "1%"],
  [0, "1 台"],
  [2, "100 倍"],
  [4, "1 万倍"],
]

function RatioBars({ data, first }: { data: Row[]; first: Key }) {
  return (
    <div className="flex flex-col gap-3" role="list" aria-label="每个数和一台机器的比值，对数轴">
      {data.map((row) => {
        const over = row.ratio >= 1
        const lead = row.key === first
        return (
          <div key={row.key} role="listitem" className="min-w-0">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-small">
              <span className={cn("min-w-0", lead && "font-medium")}>
                {row.name} <span className="tabular">{row.text}</span>
                {lead && <span className="ml-1.5 text-caption text-muted-foreground">{over ? "最先越线" : "最接近"}</span>}
              </span>
              <span className={cn("tabular text-caption", over ? "text-foreground" : "text-muted-foreground")}>
                {row.machine} {row.capText} · {over ? `${ratioText(row.ratio)}，至少 ${formatCount(Math.ceil(row.ratio - 1e-9), "台")}` : ratioText(row.ratio)}
              </span>
            </div>
            <div className="relative mt-1 h-2.5 rounded-sm bg-muted">
              <div className="absolute inset-y-0 left-0 rounded-sm" style={{ width: `${pos(row.ratio) * 100}%`, background: over ? trace.error : trace.request }} />
              <div aria-hidden className="absolute -inset-y-1 w-0.5 -translate-x-1/2" style={{ left: `${pos(1) * 100}%`, background: trace.capacity }} />
            </div>
          </div>
        )
      })}
      <div aria-hidden className="relative h-4 text-caption text-faint-foreground">
        {TICKS.map(([e, label], i) => (
          <span
            key={e}
            className={cn("tabular absolute top-0 whitespace-nowrap", i === 0 ? "" : i === TICKS.length - 1 ? "-translate-x-full" : "-translate-x-1/2")}
            style={{ left: `${((e - LO) / (HI - LO)) * 100}%` }}
          >
            {label}
          </span>
        ))}
      </div>
    </div>
  )
}

/**
 * Daily actives → peak QPS, reads, writes, storage and bandwidth, each against one machine on a log axis.
 * Names the number that crosses its machine first and how many machines it needs.
 */
export function EnvelopeLab() {
  const [input, setInput] = React.useState<EnvelopeInput>(INITIAL)
  const set = (k: keyof EnvelopeInput) => (v: number) => setInput((s) => ({ ...s, [k]: v }))
  const e = envelope(input)
  const data = rows(input)
  const ranked = [...data].sort((a, b) => b.ratio - a.ratio)
  const lead = ranked[0]
  const crossed = data.filter((r) => r.ratio >= 1)
  const preset = (Object.keys(PRESETS) as Preset[]).find((k) => same(PRESETS[k].input, input)) ?? ""

  let note: string
  if (lead.ratio >= 1) {
    note = `最先越线的是「${lead.name}」：${lead.text}，是一台机器（${lead.machine} ${lead.capText}）的 ${ratioText(lead.ratio)}。${lead.action}。`
    if (lead.key === "storage" && e.storageYear > 0) {
      const years = SINGLE.disk / e.storageYear
      if (years < input.years) note += years < 1 ? `每年新增 ${formatBytes(e.storageYear)}，不到一年就装不下一台。` : `每年新增 ${formatBytes(e.storageYear)}，约 ${sig(years, 2)} 年后装不下一台。`
    }
    const others = ranked.slice(1).filter((r) => r.ratio >= 1)
    if (others.length) note += `跟着越线的还有${others.map((r) => `「${r.name}」（${ratioText(r.ratio)}）`).join("、")}。`
    const rest = data.filter((r) => r.ratio < 1).map((r) => `「${r.name}」`)
    if (rest.length) note += `${rest.join("、")}还在一台机器以内，先别动。`
  } else {
    note = `五个数都在一台机器的能力以内，最接近的是「${lead.name}」（单机的 ${ratioText(lead.ratio)}）。一台应用服务器加一主一从的数据库就够，先别拆。`
  }
  const tone = crossed.some((r) => r.key === "write" || r.key === "storage") ? "warn" : lead.ratio >= 1 ? "neutral" : "good"

  return (
    <Lab
      title="哪个数先越过一台机器"
      hint="选一个业务，或者自己拖滑块。每一行是一个数除以对应的单机能力，画在对数轴上：越过紫色竖线，一台机器就扛不住了。"
      onReset={() => setInput(INITIAL)}
    >
      <LabStage>
        <RatioBars data={data} first={lead.key} />
      </LabStage>
      <LabControls columns={2}>
        <ControlField label="业务" className="col-span-full">
          <Segmented<Preset | "">
            aria-label="业务"
            value={preset}
            onValueChange={(v) => v && setInput(PRESETS[v].input)}
            options={(Object.keys(PRESETS) as Preset[]).map((k) => ({ value: k, label: PRESETS[k].label }))}
          />
        </ControlField>
        <SliderField label="日活（用户或设备）" value={input.dau} onChange={set("dau")} min={1e4} max={1e9} log format={(v) => formatCount(v)} color={trace.request} />
        <SliderField label="每个每天请求几次" value={input.perUser} onChange={set("perUser")} min={1} max={10_000} log format={(v) => formatCount(v, "次")} color={trace.request} />
        <SliderField label="写的占比" value={input.writeShare} onChange={set("writeShare")} min={0.01} max={1} step={0.01} format={(v) => percent(v)} />
        <SliderField label="每条记录多大（读写都按它算）" value={input.bytes} onChange={set("bytes")} min={100} max={5e6} log format={(v) => formatBytes(v)} />
        <SliderField label="数据保存几年" value={input.years} onChange={set("years")} min={1} max={10} step={1} format={(v) => `${v} 年`} />
        <SliderField label="高峰是平均的几倍（经验值）" value={input.peak} onChange={set("peak")} min={2} max={10} step={0.5} format={(v) => `${v} 倍`} />
      </LabControls>
      <LabReadouts>
        <Readout label="每天请求" value={formatCount(e.perDay, "次")} color={trace.request} />
        <Readout label="平均 QPS" value={qps(e.avg)} color={trace.request} sub={`高峰 ${qps(e.peakQps)}`} />
        <Readout label="每年新增存储" value={formatBytes(e.storageYear)} sub="不含副本和索引" />
      </LabReadouts>
      <LabNote tone={tone}>{note}</LabNote>
      <LabNote>单机线取自速查页的数量级：应用服务器 5000 次/秒，数据库写入 2000 次/秒（它最难拆，取偏保守的一头），缓存 10 万次/秒，硬盘 10 TB，网卡 10 Gbps。「至少几台」是刚好扛住，还没算余量和备份。</LabNote>
    </Lab>
  )
}
