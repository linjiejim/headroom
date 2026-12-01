import * as React from "react"
import { CacheNode, ClientNode, DatabaseNode, FlowMap, Lab, LabControls, LabNote, LabReadouts, LabStage, Label, Pipe, Readout, ServerNode, SliderField, SwitchField, VsReadout, formatCount, formatDuration, formatSI, percent, trace } from "@/lab"
import { APP } from "./app"
import { CDN_HIT, LINK_BPS, bottleneckOf, simulatePath, stationLoads, viewTimeTheory, writeTimeTheory, type PathSettings, type StationId, type StationLoad } from "./bottleneck"

/*
 * Find 拾光's bottleneck at peak. The diagram is the read path with each station's utilisation as a bar
 * (red at 100%), the first station to fill marked; the readouts compare a simulated minute of views and
 * writes with the Jackson-network theory; the decision log lists what each fix that is switched on costs.
 */

const INITIAL: PathSettings = { traffic: 6600, app: 8, hit: 0, replicas: 0, cdn: false }
const perSec = (v: number) => `${formatCount(v)} 次/秒`
const ms = (v: number) => (Number.isFinite(v) ? formatDuration(v, 2) : "越排越长")

function nameOf(id: StationId, s: PathSettings) {
  return { app: "应用服务器", cache: "缓存", primary: s.replicas ? "主库" : "数据库", replicas: "从库", link: "出口带宽" }[id]
}

function advice(b: StationLoad, s: PathSettings) {
  switch (b.id) {
    case "app":
      return "应用服务器不存状态，加机器就行。"
    case "cache":
      return "一个缓存节点每秒几万次就到顶了：缓存也要分片。"
    case "replicas":
      return "加从库，或者提高缓存命中率。"
    case "link":
      return s.cdn ? "CDN 之后还超，说明源站出口要扩容，或者把图片压得更小。" : "图片交给 CDN：源站只发没命中的那一小部分。"
    case "primary":
      return s.replicas || s.hit > 0.8
        ? "现在压垮主库的主要是写：从库和缓存都帮不上忙，要把写分片（存储扩展「分片」），或者把点赞这类写攒批。"
        : "加缓存，把大部分读挡在数据库前面；或者加从库分担读。"
  }
}

function Diagram({ s, loads, bottleneck }: { s: PathSettings; loads: StationLoad[]; bottleneck: StationLoad }) {
  const of = (id: StationId) => loads.find((l) => l.id === id)
  const node = (id: StationId) => {
    const l = of(id)
    return { load: l?.rho ?? 0, status: (l && l.rho >= 1 ? "hot" : "ok") as "hot" | "ok" }
  }
  const app = node("app")
  const cache = node("cache")
  const link = node("link")
  const primary = of("primary")!
  const replicas = of("replicas")
  const db = Math.max(primary.rho, replicas?.rho ?? 0)
  const mark: Record<StationId, [number, number]> = { app: [118, 22], cache: [205, 22], primary: [292, 18], replicas: [292, 18], link: [205, 127] }
  const [mx, my] = mark[bottleneck.id]
  return (
    <FlowMap width={340} height={224} label={`看图的路径：最先到顶的是${nameOf(bottleneck.id, s)}，利用率 ${percent(bottleneck.rho)}`}>
      <ClientNode x={30} y={108} w={48} h={36} label="用户" />
      <Pipe points={[[54, 100], [68, 100], [68, 58], [86, 58]]} />
      <Pipe points={[[54, 116], [68, 116], [68, 160], [86, 160]]} />
      <ServerNode x={118} y={58} w={64} label="应用" load={app.load} status={app.status} sub={`${s.app} 台`} sub2={percent(app.load)} />
      <Pipe points={[[150, 58], [175, 58]]} dashed={!s.hit} />
      <CacheNode x={205} y={58} w={56} label="缓存" dim={!s.hit} load={s.hit ? cache.load : undefined} status={cache.status} sub={s.hit ? `命中 ${percent(s.hit)}` : "没有"} sub2={s.hit ? percent(cache.load) : undefined} />
      <Pipe points={[[237, 58], [263, 58]]} />
      <DatabaseNode x={292} y={58} w={56} h={48} label="数据库" load={db} status={db >= 1 ? "hot" : "ok"} sub={`主 ${percent(primary.rho)}`} sub2={replicas ? `从 ${s.replicas} 台 ${percent(replicas.rho)}` : "没有从库"} />
      <CacheNode x={118} y={160} w={64} label="CDN" dim={!s.cdn} sub={s.cdn ? `命中 ${percent(CDN_HIT)}` : "没有"} />
      <Pipe points={[[150, 160], [175, 160]]} dashed={!s.cdn} />
      <ServerNode x={205} y={160} w={56} label="出口" load={link.load} status={link.status} sub={formatSI(link.load * LINK_BPS, "bps", 2)} sub2={`共 ${formatSI(LINK_BPS, "bps", 2)}`} />
      <Label x={mx} y={my} size={12} color={bottleneck.rho >= 1 ? trace.error : trace.latency}>
        {bottleneck.rho >= 1 ? "到顶了" : "下一个瓶颈"}
      </Label>
    </FlowMap>
  )
}

function Decisions({ s, cacheDown }: { s: PathSettings; cacheDown: number }) {
  const rows: [string, string][] = [[`应用服务器 ${s.app} 台`, "不存状态，加机器就行；每台都是一份钱。"]]
  if (s.hit > 0) rows.push([`缓存，命中 ${percent(s.hit)}`, `数据库的读少了 ${percent(s.hit)}；数据最多旧一个过期时间；缓存挂了，数据库要接住全部读，利用率 ${percent(cacheDown)}。`])
  if (s.replicas) rows.push([`从库 ${s.replicas} 台`, "读分出去；从库落后零点几秒，刚改的要读主库；写仍然全在主库。"])
  if (s.cdn) rows.push(["图片走 CDN", `源站出口只发 ${percent(1 - CDN_HIT)}；删掉的图要等 CDN 过期或主动清除；按流量付费。`])
  return (
    <div className="border-t px-4 py-3 text-small">
      <div className="mb-1.5 font-medium">决策记录：换来了什么，付出了什么</div>
      <ul className="space-y-1 text-muted-foreground">
        {rows.map(([what, cost]) => (
          <li key={what}>
            <span className="text-foreground">{what}</span>：{cost}
          </li>
        ))}
      </ul>
    </div>
  )
}

export function BottleneckLab() {
  const [s, setS] = React.useState<PathSettings>(INITIAL)
  const d = React.useDeferredValue(s)
  const sim = React.useMemo(() => simulatePath(d), [d])
  const loads = stationLoads(d)
  const b = bottleneckOf(loads)
  const view = viewTimeTheory(d)
  const write = writeTimeTheory(d)
  const cacheDown = Math.max(...stationLoads({ ...d, hit: 0 }).filter((l) => l.id === "primary" || l.id === "replicas").map((l) => l.rho))
  const set = (patch: Partial<PathSettings>) => setS((p) => ({ ...p, ...patch }))
  const name = nameOf(b.id, d)

  let tone: "bad" | "warn" | "good"
  let note: string
  if (b.rho >= 1) {
    tone = "bad"
    note = `${name}到顶了：它每秒最多扛 ${formatCount(b.capacity)} 次看图，来了 ${formatCount(d.traffic)} 次，利用率 ${percent(b.rho)}。${advice(b, d)}`
  } else if (b.rho >= 0.8) {
    tone = "warn"
    note = `都扛得住，可${name}已经 ${percent(b.rho)}：峰值再涨 ${percent(1 / b.rho - 1)} 就到顶，排队也已经变长。${advice(b, d)}`
  } else {
    tone = "good"
    note = `每一处都在 80% 以下。整个系统的上限由最先到顶的${name}决定：每秒 ${formatCount(b.capacity)} 次看图，是现在峰值的 ${+(b.capacity / d.traffic).toFixed(1)} 倍。`
  }

  return (
    <Lab
      title="拾光的瓶颈在哪"
      hint={`峰值每秒看图次数拖大，看哪一处最先到顶，再加机器、缓存、从库或 CDN 把它移开。每台应用服务器每秒约 1000 次，每台数据库约 1600 次，每次看图下载 ${formatCount(APP.viewBytes / 1000)} KB。`}
      onReset={() => setS(INITIAL)}
    >
      <LabStage>
        <Diagram s={d} loads={loads} bottleneck={b} />
      </LabStage>
      <LabControls columns={2}>
        <SliderField label="峰值每秒看图" value={s.traffic} onChange={(v) => set({ traffic: Math.round(v) })} min={1000} max={100_000} log format={perSec} color={trace.request} />
        <SliderField label="应用服务器" value={s.app} onChange={(v) => set({ app: Math.round(v) })} min={1} max={100} log format={(v) => `${Math.round(v)} 台`} color={trace.capacity} />
        <SliderField label="缓存命中率" value={s.hit} onChange={(v) => set({ hit: v })} min={0} max={0.99} step={0.01} format={(v) => (v === 0 ? "不加缓存" : percent(v))} color={trace.good} />
        <SliderField label="从库" value={s.replicas} onChange={(v) => set({ replicas: Math.round(v) })} min={0} max={8} step={1} format={(v) => (v === 0 ? "没有" : `${Math.round(v)} 台`)} color={trace.capacity} />
        <SwitchField label="图片走 CDN" hint={`CDN 就近缓存图片，命中 ${percent(CDN_HIT)}`} checked={s.cdn} onChange={(v) => set({ cdn: v })} />
      </LabControls>
      <LabReadouts>
        <VsReadout label="看一张图平均" sim={Number.isFinite(view) ? ms(sim.view.meanW) : "越排越长"} theory={ms(view)} color={trace.request} />
        <VsReadout label="写一次平均" sim={Number.isFinite(write) ? ms(sim.write.meanW) : "越排越长"} theory={ms(write)} color={trace.latency} />
        <Readout label="整个系统的上限" value={perSec(b.capacity)} sub={`由${name}决定`} color={b.rho >= 1 ? trace.error : undefined} />
        <Readout label="缓存挂了，数据库" value={d.hit > 0 ? percent(cacheDown) : "—"} sub={d.hit > 0 ? "全部读压回数据库" : "没有缓存"} color={d.hit > 0 && cacheDown >= 1 ? trace.error : undefined} />
      </LabReadouts>
      <LabNote tone={tone}>{note}</LabNote>
      <Decisions s={d} cacheDown={cacheDown} />
    </Lab>
  )
}
