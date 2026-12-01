import * as React from "react"
import { BalancerNode, CacheNode, ControlField, FlowMap, Label, Lab, LabControls, LabNote, LabReadouts, LabStage, Pipe, Readout, Segmented, SliderField, VsReadout, percent, trace } from "@/lab"
import { USERS, sessions, sessionsTheory, type SessionEvent, type SessionMode } from "./sessions"

/*
 * Three places to keep a session, and what happens when a server dies or one is added. One row per
 * server: the bar is the users whose session it holds, red where they lose it in this event.
 *
 * Layout, 340 wide, rows 18 apart from y 34:
 *   LB BalancerNode (40, mid) 52 × 34 → right port (66, mid) → bus x 84 (first row … last row) → x 92
 *   server name x 104 (end), bar x 110 … 214 (height 10), count x 220 (start)
 *   store mode: CacheNode (304, mid) 56 × 36, a dashed link from x 264 (past the longest count, "600 人") to its left port (276)
 */

const INITIAL = { mode: "sticky" as SessionMode, n: 4, event: "down" as SessionEvent }
const TOP = 34
const ROW = 18
const BAR = { x0: 110, x1: 214 }

const MODES: { value: SessionMode; label: string }[] = [
  { value: "local", label: "存在本机" },
  { value: "sticky", label: "粘滞会话" },
  { value: "store", label: "外部存储" },
]
const EVENTS: { value: SessionEvent; label: string }[] = [
  { value: "normal", label: "平时" },
  { value: "down", label: "坏掉一台" },
  { value: "add", label: "加一台" },
]

const name = (k: number) => String.fromCharCode(65 + k)

function Servers({ mode, out }: { mode: SessionMode; out: ReturnType<typeof sessions> }) {
  const rows = out.rows
  const height = TOP + rows.length * ROW + 14
  const ys = rows.map((_, k) => TOP + k * ROW)
  const mid = (ys[0] + ys[ys.length - 1]) / 2
  const most = Math.max(...rows.map((r) => r.users), 1)
  const scale = (BAR.x1 - BAR.x0) / most
  return (
    <FlowMap width={340} height={height} label={`负载均衡后面 ${rows.length} 台服务器，${out.lost} 个用户要重新登录`}>
      <Label x={BAR.x0} y={16} anchor="start" muted>
        {mode === "store" ? "每台登录过的用户（会话在会话库里）" : "每台存着谁的会话"}
      </Label>
      <BalancerNode x={40} y={mid} w={52} h={34} label="LB" />
      <Pipe points={[[66, mid], [84, mid]]} arrow={false} />
      <path d={`M84 ${ys[0]}V${ys[ys.length - 1]}`} />
      {rows.map((r, k) => {
        const y = ys[k]
        const keep = (r.users - r.lost) * scale
        const gone = r.lost * scale
        return (
          <g key={k} opacity={r.down ? 0.55 : undefined}>
            <Pipe points={[[84, y], [92, y]]} color={r.down ? trace.error : undefined} />
            <Label x={104} y={y + 4} anchor="end" size={12} color={r.down ? trace.error : undefined}>
              {name(k)}
            </Label>
            <rect x={BAR.x0} y={y - 5} width={Math.max(0, keep)} height={10} rx={2} fill={trace.request} stroke="none" opacity={mode === "local" ? 0.45 : 0.8} />
            <rect x={BAR.x0 + keep} y={y - 5} width={Math.max(0, gone)} height={10} rx={2} fill={trace.error} stroke="none" />
            <Label x={BAR.x0 + keep + gone + 6} y={y + 4} anchor="start" size={12} muted={!r.lost} color={r.lost ? trace.error : undefined}>
              {r.down
                ? r.lost
                  ? `挂了 · 掉线 ${r.lost}`
                  : "挂了 · 没人掉线"
                : r.added
                  ? r.arrived
                    ? `新加的 · 接手 ${r.arrived} 人`
                    : "新加的 · 马上能接"
                  : r.lost
                    ? `${r.users} 人 · 掉线 ${r.lost}`
                    : `${r.users} 人`}
            </Label>
          </g>
        )
      })}
      {mode === "store" && (
        <>
          <Pipe points={[[264, mid], [276, mid]]} dashed />
          <CacheNode x={304} y={mid} w={56} h={36} label="会话库" sub="每次都查" />
        </>
      )}
    </FlowMap>
  )
}

export function StatelessLab() {
  const [mode, setMode] = React.useState<SessionMode>(INITIAL.mode)
  const [n, setN] = React.useState(INITIAL.n)
  const [event, setEvent] = React.useState<SessionEvent>(INITIAL.event)
  const reset = () => {
    setMode(INITIAL.mode)
    setN(INITIAL.n)
    setEvent(INITIAL.event)
  }
  const out = React.useMemo(() => sessions(mode, n, event), [mode, n, event])
  const th = sessionsTheory(mode, n, event)
  const servers = out.rows.filter((r) => !r.down).length

  let tone: "neutral" | "good" | "warn" | "bad" = "neutral"
  let note: string
  if (mode === "local") {
    tone = "bad"
    note = `会话只在登录的那台机器上，负载均衡却把请求平均分给 ${n} 台：每个请求只有 1/${n} 的机会落回那台，${percent(out.missShare)} 的请求找不到会话，用户一刷新就被踢出去。这样根本用不了，要么粘滞，要么把会话搬出去。`
  } else if (mode === "sticky") {
    if (event === "normal") {
      note = `按用户 ID 哈希，每个人固定落在一台上，会话总能找到。代价是负载跟着人走：几个重度用户落在同一台，它就比平均忙 ${percent(out.busiest - 1)}。`
    } else if (event === "down") {
      tone = "warn"
      note = `${name(0)} 挂了，它上面 ${out.lost} 个用户的会话跟着没了，要重新登录（理论 U/N = ${Math.round(th.lost)}）。别的人不受影响；${name(0)} 上的人被挪到剩下 ${servers} 台，每台多扛 ${percent(n / (n - 1) - 1)}。`
    } else {
      tone = "bad"
      note = `只加了一台，哈希从对 ${n} 取模变成对 ${n + 1} 取模，${out.lost} 个用户（${percent(out.lost / USERS)}）被分到了别的机器，会话全丢。理论是 N/(N+1) = ${percent(n / (n + 1))}：扩容反而把大多数人踢下线。`
    }
  } else {
    tone = "good"
    note =
      event === "normal"
        ? "会话在外部存储里，哪台机器都能接任何请求，负载均衡想怎么分就怎么分。代价是每个请求多查一次会话库：机房内一次往返，约 0.5 ms。"
        : event === "down"
          ? `${name(0)} 挂了，没有人掉线：下一个请求落到别的机器，照样从会话库里读到会话。丢的只是那一刻正在 ${name(0)} 上处理的请求。`
          : "新加的机器马上就能接任何人的请求，没有人掉线，负载立刻摊匀。"
  }

  return (
    <Lab title="会话放在哪" hint="选一种做法，再切「坏掉一台」「加一台」。每一行是一台服务器，条的长度是它存着多少人的会话，红色是这次要重新登录的。" onReset={reset}>
      <LabStage>
        <Servers mode={mode} out={out} />
      </LabStage>
      <LabControls columns={1}>
        <ControlField label="会话存在哪">
          <Segmented<SessionMode> aria-label="会话存在哪" value={mode} onValueChange={(v) => v && setMode(v)} options={MODES} />
        </ControlField>
        <ControlField label="发生了什么">
          <Segmented<SessionEvent> aria-label="发生了什么" value={event} onValueChange={(v) => v && setEvent(v)} options={EVENTS} />
        </ControlField>
        <SliderField label="服务器台数 N" value={n} onChange={(v) => setN(Math.round(v))} min={2} max={16} step={1} format={(v) => `${v} 台`} color={trace.request} />
      </LabControls>
      <LabReadouts>
        {mode === "local" ? (
          <Readout label="找不到会话的请求" value={percent(out.missShare)} color={trace.error} sub={`(N−1)/N，${USERS} 个在线用户`} />
        ) : (
          <VsReadout label="要重新登录的用户" sim={`${out.lost} 人`} theory={`${Math.round(th.lost)} 人`} color={trace.error} />
        )}
        <VsReadout label="最忙的一台是平均的" sim={`${out.busiest.toFixed(2)} 倍`} theory={`${th.busiest.toFixed(2)} 倍`} color={trace.capacity} />
        <Readout label="每个请求多花" value={mode === "store" ? "约 0.5 ms" : "0 ms"} sub={mode === "store" ? "查一次会话库" : "会话就在本机"} color={trace.latency} />
      </LabReadouts>
      <LabNote tone={tone}>{note}</LabNote>
    </Lab>
  )
}
