import * as React from "react"
import { ControlField, Lab, LabControls, LabNote, LabReadouts, LabStage, Readout, Segmented, SliderField, SwitchField, percent, sig, trace } from "@/lab"
import { HBars, Legend, type BarRow } from "./HBars"

/*
 * One HTTPS request as a time waterfall. Every step waits for the one before it:
 *   DNS → TCP handshake (1 RTT) → TLS 1.3 handshake (1 RTT) → request out (½ RTT) → load balancer →
 *   application → cache (→ database on a miss) → response back (½ RTT).
 * The round-trip time is the access network's own delay plus light in fibre: 200 000 km/s, so every
 * 1000 km of fibre is 5 ms one way, 10 ms there and back. Reusing a connection skips DNS and both
 * handshakes. The server-side times are typical values for one data centre (see the lesson).
 */

/** Light in glass, km per second. */
export const FIBER = 200_000
export const ACCESS = {
  broadband: { rtt: 0.01, label: "家用宽带", short: "宽带" },
  mobile: { rtt: 0.05, label: "4G", short: "4G" },
} as const
type Access = keyof typeof ACCESS
/** The resolver sits near the user: one access round trip plus a little. */
export const DNS_EXTRA = 0.002
export const LB = 0.0005
export const APP = 0.002
export const CACHE = 0.0005
const DB = 0.005
/** Axis lengths to choose from, in seconds: the smallest that holds the slowest case at this distance. */
const LADDER = [0.02, 0.03, 0.05, 0.08, 0.1, 0.15, 0.2, 0.3, 0.5, 0.8, 1]

const ms = (s: number) => `${sig(s * 1000, s < 0.001 ? 1 : s < 0.1 ? 2 : 3)} ms`
const km = (v: number) => `${Number(v.toPrecision(2))} km`

function ticksFor(max: number): number[] {
  const step = max / 4
  return [0, step, 2 * step, 3 * step, max]
}

export function WaterfallLab() {
  const [distance, setDistance] = React.useState(1000)
  const [access, setAccess] = React.useState<Access>("broadband")
  const [reuse, setReuse] = React.useState(false)
  const [hit, setHit] = React.useState(true)
  const reset = () => {
    setDistance(1000)
    setAccess("broadband")
    setReuse(false)
    setHit(true)
  }

  const fiber = (2 * distance) / FIBER
  const rtt = ACCESS[access].rtt + fiber
  const dns = ACCESS[access].rtt + DNS_EXTRA
  const steps = [
    { key: "dns", label: "DNS 查询", t: reuse ? 0 : dns, net: true, skip: reuse ? "已复用" : "" },
    { key: "tcp", label: "TCP 握手", t: reuse ? 0 : rtt, net: true, skip: reuse ? "已复用" : "" },
    { key: "tls", label: "TLS 握手", t: reuse ? 0 : rtt, net: true, skip: reuse ? "已复用" : "" },
    { key: "up", label: "请求去程", t: rtt / 2, net: true, skip: "" },
    { key: "lb", label: "负载均衡", t: LB, net: false, skip: "" },
    { key: "app", label: "应用处理", t: APP, net: false, skip: "" },
    { key: "cache", label: hit ? "查缓存，命中" : "查缓存，未中", t: CACHE, net: false, skip: "" },
    { key: "db", label: "查数据库", t: hit ? 0 : DB, net: false, skip: hit ? "不用查" : "" },
    { key: "down", label: "响应回程", t: rtt / 2, net: true, skip: "" },
  ]
  let clock = 0
  const rows: BarRow[] = steps.map((s) => {
    const start = clock
    clock += s.t
    const color = s.net ? trace.latency : trace.second
    return { key: s.key, label: s.label, segments: s.t > 0 ? [{ start, end: clock, color }] : [], value: s.skip || ms(s.t), muted: !!s.skip }
  })
  const total = clock
  const network = steps.filter((s) => s.net).reduce((a, s) => a + s.t, 0)
  const server = total - network
  // the axis follows distance and network only, never the switches, so toggling them compares on one scale
  const worst = (dns + 3 * rtt + LB + APP + CACHE + DB) * 0.999
  const axisMax = LADDER.find((v) => v >= worst) ?? 1
  const saved = dns + 2 * rtt

  const tone = reuse ? "good" : rtt >= 0.1 ? "warn" : "neutral"
  return (
    <Lab
      title="一个 HTTPS 请求的时间瀑布"
      hint="拖动距离、换接入网络，再拨一下两个开关。每一行等上一行做完才开始；橙色是网络往返，青色是服务器里的处理。"
      onReset={reset}
    >
      <LabStage>
        <HBars
          rows={rows}
          axis={{ min: 0, max: axisMax, ticks: ticksFor(axisMax), narrowTicks: [0, axisMax / 2, axisMax], format: (v) => `${sig(v * 1000, 3)}`, label: "从发起到这一步结束的时间 (ms)" }}
          ariaLabel={`请求的时间瀑布：一共 ${ms(total)}，其中网络往返 ${ms(network)}，服务器处理 ${ms(server)}`}
        />
        <Legend
          items={[
            { label: "网络往返", color: trace.latency },
            { label: "服务器里的处理", color: trace.second },
          ]}
        />
      </LabStage>
      <LabControls>
        <SliderField label="到服务器的光纤距离" value={distance} onChange={setDistance} min={10} max={20000} log format={km} color={trace.latency} />
        <ControlField label="接入网络">
          <Segmented
            value={access}
            onValueChange={setAccess}
            aria-label="接入网络"
            options={[
              { value: "broadband", label: "家用宽带" },
              { value: "mobile", label: "4G" },
            ]}
          />
        </ControlField>
        <SwitchField label="连接复用" hint="已经连过这台服务器：跳过 DNS 和两次握手" checked={reuse} onChange={setReuse} />
        <SwitchField label="缓存命中" hint="没命中就要再查一次数据库" checked={hit} onChange={setHit} />
      </LabControls>
      <LabReadouts>
        <Readout label="一次往返 RTT" value={ms(rtt)} color={trace.latency} sub={`光纤 ${ms(fiber)} + ${ACCESS[access].short} ${ms(ACCESS[access].rtt)}`} />
        <Readout label="拿到响应" value={ms(total)} sub={reuse ? "1 次往返 + 处理" : "DNS + 3 次往返 + 处理"} />
        <Readout label="花在网络上" value={percent(network / total)} color={trace.latency} sub={ms(network)} />
        <Readout label="服务器处理" value={ms(server)} color={trace.second} sub={`占 ${percent(server / total)}`} />
      </LabReadouts>
      <LabNote tone={tone}>
        {reuse
          ? `连接复用：省掉了 DNS 和两次握手，共 ${ms(saved)}，只剩一次往返 ${ms(rtt)} 加服务器的 ${ms(server)}。`
          : rtt >= 0.1
            ? `往返 ${ms(rtt)}：光两次握手就要 ${ms(2 * rtt)}。把服务器的 ${ms(server)} 优化到零，也只省 ${ms(server)}；复用连接能省 ${ms(saved)}。`
            : `新连接要先查 DNS、握手两次，再用一次往返发请求、收响应，一共 ${ms(total)}。服务器只占其中的 ${ms(server)}（${percent(server / total)}）。`}
      </LabNote>
    </Lab>
  )
}
