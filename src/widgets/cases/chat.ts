import { dist, formatCount, formatDuration, normalQuantile, percent, rng, simulateNet, type Protocol } from "@/lab"
import type { CaseDef, CaseReadout, CaseState, Choices } from "./CaseLab"

/*
 * A chat app growing from 10 000 to 10 million users online at once. Every online user sends a message a
 * minute; requirement: delivered within a second, in the same order for everyone, none lost.
 *
 * Delivery: polling every POLL seconds delays a message by the time to the next poll, uniform, mean POLL/2
 * (a Monte Carlo of random arrivals against random poll phases), and most polls come back empty (e^(−rate·POLL)).
 * Long connections deliver in a one-way network delay; a gateway holds about CONNS_PER_GATEWAY of them.
 *
 * Order, on the replicas kernel (simulateNet): a busy group of MEMBERS phones (each clock off by a fixed
 * amount, spread like a normal with sd PHONE_SKEW) and one server; every hop takes a lognormal delay. Threads
 * start at random; whoever receives a message replies with probability REPLY_P after an exponential think
 * time. Three ways to order the group:
 * - by the sender's phone clock: a reply lands above the message it answers when the phones' offsets differ
 *   by more than the gap between them; theory, averaged over the member pairs, P(Exp(think) < Δ − 2·hop).
 * - each phone in the order it received: everyone's order differs a little (measured: adjacent pairs that
 *   another member has the other way round).
 * - a sequence number the server gives each message of the group: one order for everyone, replies always below.
 *
 * Offline: a user is online for ON minutes, then offline for OFF minutes (both exponential); messages to them
 * arrive at random. Pushing only to online users loses OFF/(ON + OFF); retrying three times 10 s apart barely
 * helps (an offline spell is memoryless); storing every message and pulling from the last sequence number on
 * reconnect loses none, at a mean delay of OFF for the ones sent while offline.
 */

export const MSG_PER_USER = 1 / 60
export const POLL = 5
export const CONNS_PER_GATEWAY = 100_000
export const HOP = 0.05
export const MEMBERS = 6
export const PHONE_SKEW = 1
export const THINK = 3
export const REPLY_P = 0.15
export const ON = 10 * 60
export const OFF = 50 * 60
export const RETRIES = 3
export const RETRY_GAP = 10

const msgRate = (online: number) => online * MSG_PER_USER

// ── delivery ────────────────────────────────────────────────────────────────

/** Mean delay of a message under polling, by Monte Carlo: random arrival, random poll phase. */
export function pollDelaySim(T = POLL, n = 20_000, seed = 3) {
  const r = rng(seed)
  let s = 0
  for (let i = 0; i < n; i++) {
    const phase = r() * T
    const at = r() * 1000
    s += (phase - (at % T) + T) % T
  }
  return s / n
}
export const pollDelayTheory = (T = POLL) => T / 2
export const emptyPolls = (T = POLL) => Math.exp(-MSG_PER_USER * T)

// ── order ───────────────────────────────────────────────────────────────────

type Payload = { t: "send"; id: number } | { t: "deliver"; id: number }

export interface ChatMessage {
  id: number
  sender: number
  cause: number
  /** The sender's phone clock when it was sent. */
  stamp: number
  /** The server's sequence number. */
  seq: number
}

export const OFFSETS = Array.from({ length: MEMBERS }, (_, i) => PHONE_SKEW * normalQuantile((i + 0.5) / MEMBERS))
const HOP_DELAY = dist.lognormal(HOP, 0.8)

export function simulateGroup(minutes = 15, seed = 4) {
  const until = minutes * 60
  const msgs: ChatMessage[] = []
  const seen: number[][] = Array.from({ length: MEMBERS }, () => [])
  const server = MEMBERS
  let seq = 0
  const post = (sender: number, cause: number, ctx: { clock: number; send: (to: number, p: Payload) => void }) => {
    const id = msgs.length
    msgs.push({ id, sender, cause, stamp: ctx.clock, seq: -1 })
    seen[sender].push(id)
    ctx.send(server, { t: "send", id })
  }
  const protocol: Protocol<null, Payload, number> = {
    init: () => null,
    input(_s, _thread, ctx) {
      post(ctx.id, -1, ctx)
    },
    receive(_s, _from, p, ctx) {
      if (ctx.id === server) {
        if (p.t !== "send") return
        msgs[p.id].seq = seq++
        for (let m = 0; m < MEMBERS; m++) if (m !== msgs[p.id].sender) ctx.send(m, { t: "deliver", id: p.id })
        return
      }
      if (p.t !== "deliver") return
      seen[ctx.id].push(p.id)
      if (ctx.rand() < REPLY_P) ctx.after(-THINK * Math.log(1 - ctx.rand()), `reply:${p.id}`)
    },
    timer(_s, name, ctx) {
      post(ctx.id, Number(name.slice(6)), ctx)
    },
  }
  const r = rng(seed)
  const inputs: { at: number; node: number; input: number }[] = []
  for (let t = 1; t < until - 30; ) {
    t += -Math.log(1 - r()) / 0.2
    inputs.push({ at: t, node: Math.floor(r() * MEMBERS), input: inputs.length })
  }
  simulateNet(protocol, { n: MEMBERS + 1, delay: HOP_DELAY, until, seed, clocks: [...OFFSETS.map((offset) => ({ offset })), {}], inputs })
  const done = msgs.filter((m) => m.seq >= 0)
  const replies = done.filter((m) => m.cause >= 0 && msgs[m.cause].seq >= 0)
  const above = (key: (m: ChatMessage) => number) => replies.filter((m) => key(m) < key(msgs[m.cause])).length / Math.max(1, replies.length)
  // each phone's own order: replies shown above their cause, and adjacent pairs another phone has reversed
  let causalRecv = 0
  let swapped = 0
  let pairs = 0
  const pos = seen.map((list) => {
    const p = new Map<number, number>()
    list.forEach((id, i) => p.set(id, i))
    return p
  })
  for (let a = 0; a < MEMBERS; a++) {
    for (const m of replies) {
      const pr = pos[a].get(m.id)
      const pc = pos[a].get(m.cause)
      if (pr != null && pc != null && pr < pc) causalRecv++
    }
    const b = (a + 1) % MEMBERS
    for (let i = 1; i < seen[a].length; i++) {
      const x = pos[b].get(seen[a][i - 1])
      const y = pos[b].get(seen[a][i])
      if (x == null || y == null) continue
      pairs++
      if (x > y) swapped++
    }
  }
  return {
    messages: done.length,
    replies: replies.length,
    phoneAbove: above((m) => m.stamp),
    seqAbove: above((m) => m.seq),
    recvAbove: causalRecv / Math.max(1, replies.length * MEMBERS),
    recvSwapped: swapped / Math.max(1, pairs),
  }
}

/** Replies shown above their cause when ordered by phone clocks, averaged over the member pairs. */
export function phoneAboveTheory() {
  let s = 0
  let n = 0
  for (let i = 0; i < MEMBERS; i++)
    for (let j = 0; j < MEMBERS; j++) {
      if (i === j) continue
      const d = OFFSETS[i] - OFFSETS[j] - 2 * HOP
      s += d > 0 ? 1 - Math.exp(-d / THINK) : 0
      n++
    }
  return s / n
}

let groupRun: ReturnType<typeof simulateGroup> | null = null
const group = () => (groupRun ??= simulateGroup())

// ── offline ─────────────────────────────────────────────────────────────────

/** Share of messages lost, and the mean delay of the ones delivered, for each way of handling offline users. */
export function simulateOffline(hours = 8000, messages = 60_000, seed = 6) {
  const r = rng(seed)
  // an on/off timeline: starts of the online spells, and their ends
  const on: [number, number][] = []
  const end = hours * 3600
  for (let t = 0; t < end; ) {
    t += -OFF * Math.log(1 - r())
    const len = -ON * Math.log(1 - r())
    on.push([t, t + len])
    t += len
  }
  const starts = on.map((x) => x[0])
  const spellAt = (t: number) => {
    let lo = 0
    let hi = on.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (starts[mid] <= t) lo = mid + 1
      else hi = mid
    }
    return lo - 1
  }
  const online = (t: number) => {
    const k = spellAt(t)
    return k >= 0 && t < on[k][1]
  }
  let pushOk = 0
  let retryOk = 0
  let storeDelay = 0
  let stored = 0
  for (let i = 0; i < messages; i++) {
    const t = r() * (end - 4 * 3600)
    const now = online(t)
    if (now) pushOk++
    let got = now
    for (let k = 1; k <= RETRIES && !got; k++) got = online(t + k * RETRY_GAP)
    if (got) retryOk++
    if (!now) {
      storeDelay += on[spellAt(t) + 1][0] - t
      stored++
    }
  }
  return { pushLost: 1 - pushOk / messages, retryLost: 1 - retryOk / messages, storeDelay: storeDelay / Math.max(1, stored) }
}
export const offlineTheory = {
  pushLost: OFF / (ON + OFF),
  retryLost: (OFF / (ON + OFF)) * Math.exp((-RETRIES * RETRY_GAP) / OFF),
  storeDelay: OFF,
}
let offlineRun: ReturnType<typeof simulateOffline> | null = null
const offline = () => (offlineRun ??= simulateOffline())

// ── the case ────────────────────────────────────────────────────────────────

export const MILESTONES = [
  {
    at: 10_000,
    title: "消息怎么到对方手机",
    question: "要求一秒内送到。对方的手机怎么知道有新消息？",
    options: [
      { id: "poll", label: `手机每 ${POLL} 秒问一次服务器` },
      { id: "longpoll", label: "长轮询：问了先不回，有消息或者 30 秒到了再回" },
      { id: "ws", label: "长连接（WebSocket）：一直连着，有消息服务器直接推下去" },
    ],
  },
  {
    at: 100_000,
    title: "群里的顺序乱了",
    question: "大家在群里你一句我一句。群消息按什么排？",
    options: [
      { id: "phone", label: "按发送方手机上的时间排" },
      { id: "recv", label: "每台手机按自己收到的先后排" },
      { id: "seq", label: "服务器给每个群的消息发递增序号，按序号排" },
    ],
  },
  {
    at: 1_000_000,
    title: "对方不在线",
    question: `一个人平均在线 ${ON / 60} 分钟、离线 ${OFF / 60} 分钟。发给离线的人的消息怎么办？`,
    options: [
      { id: "drop", label: "只推给在线的人" },
      { id: "retry", label: `推不到就重试，每 ${RETRY_GAP} 秒一次，最多 ${RETRIES} 次` },
      { id: "store", label: "先按会话序号存下来；对方上线后，从自己收到的最后一个序号往后拉" },
    ],
  },
]

const sec = (v: number) => formatDuration(v, 2)

function works(k: number, id: string) {
  if (k === 0) return id !== "poll"
  if (k === 1) return id === "seq"
  return id === "store"
}

function evaluate(x: number, c: Choices, open: number | null): CaseState {
  const reached = MILESTONES.map((_, k) => k).filter((k) => MILESTONES[k].at <= x * (1 + 1e-9))
  const focus = open ?? reached[reached.length - 1] ?? 0
  const pick = c[focus]
  const readouts: CaseReadout[] = []
  let note = ""
  let tone: CaseState["tone"] = "neutral"
  const msgs = msgRate(x)
  const gateways = Math.max(1, Math.ceil(x / CONNS_PER_GATEWAY))

  if (focus === 0) {
    readouts.push({ label: "每秒消息", value: formatCount(msgs, "条"), sub: "每人每分钟一条" })
    if (pick === "poll") {
      readouts.push({ label: "消息平均晚到", sim: sec(pollDelaySim()), theory: sec(pollDelayTheory()), sub: "等下一次问" })
      readouts.push({ label: "每秒的请求", value: formatCount(x / POLL, "次"), sub: `${percent(emptyPolls())} 问了个空` })
      tone = "bad"
      note = `每 ${POLL} 秒问一次，消息平均晚到 ${sec(pollDelayTheory())}，超过一秒的要求；每秒 ${formatCount(x / POLL, "次")}请求里 ${percent(emptyPolls())} 什么也没问到。问得更勤，延迟降了，空请求更多。`
    } else if (pick === "longpoll") {
      readouts.push({ label: "消息晚到", value: sec(HOP), sub: "一次网络单程" })
      readouts.push({ label: "每秒的请求", value: formatCount(x / 30 + msgs, "次"), sub: "30 秒超时重问，加上有消息的" })
      tone = "good"
      note = "问了先挂着，有消息马上回，没消息 30 秒后回一个空的再重问：延迟只剩一次网络单程。代价：每条消息之后都要重新发一次请求，服务器要同时挂着所有人的请求。"
    } else if (pick === "ws") {
      readouts.push({ label: "消息晚到", value: sec(HOP), sub: "一次网络单程" })
      readouts.push({ label: "网关", value: `${gateways} 台`, sub: `每台挂 ${formatCount(CONNS_PER_GATEWAY, "条")}连接` })
      tone = "good"
      note = `一直连着，有消息服务器直接推下去，延迟是一次网络单程。代价：网关要记住每个人连在哪一台；每台挂着上万条连接，挂掉一台，这些人会同时重连。`
    } else {
      note = "聊天要的是「有消息马上知道」：要么手机去问，要么服务器来推。"
    }
  } else if (focus === 1) {
    const g = group()
    const share = (v: number) => percent(v, 1)
    if (pick === "phone" || !pick) readouts.push({ label: "回复排到了被回的那条上面", sim: share(g.phoneAbove), theory: share(phoneAboveTheory()), sub: `手机时钟相差约 ${PHONE_SKEW} 秒` })
    if (pick === "recv") {
      readouts.push({ label: "相邻两条，别人那里是反的", value: share(g.recvSwapped), sub: "同一个群，各人看到的顺序不同" })
      readouts.push({ label: "回复排到了被回的那条上面", value: share(g.recvAbove), sub: "很少，但有" })
    }
    if (pick === "seq") readouts.push({ label: "回复排到了被回的那条上面", sim: share(g.seqAbove), theory: share(0), sub: "序号由同一台服务器发" })
    readouts.push({ label: "仿真的群", value: `${MEMBERS} 人`, sub: `15 分钟 ${g.messages} 条消息` })
    if (!pick) {
      tone = "bad"
      note = `群越来越大，有人看到的回复排在了被回的那条上面，「答非所问」。手机时钟差一秒是常事，网络有快有慢。`
    } else if (pick === "phone") {
      tone = "bad"
      note = `手机的时钟彼此差上一两秒很常见。回复只比被回的那条晚几秒，钟快的人发的旧消息就排到了后面：${share(g.phoneAbove)} 的回复出现在被回的那条上面。`
    } else if (pick === "recv") {
      tone = "bad"
      note = `每台手机按收到的先后排，回复几乎不会跑到上面，可网络有快有慢：几乎同时发的两条，${share(g.recvSwapped)} 的情况下有人看到的是反的。「刚才那句」在每个人那里指的不是同一句。`
    } else {
      tone = "good"
      note = "群里的每条消息都经过同一台服务器，由它按到达的先后发序号：所有人看到同一个顺序，回复一定在被回的下面。代价：一个群的消息只能由一台机器排序，特别大的群会成为热点。"
    }
  } else {
    const o = offline()
    if (pick === "drop" || !pick) readouts.push({ label: "丢掉的消息", sim: percent(o.pushLost), theory: percent(offlineTheory.pushLost), sub: "发的时候对方不在线" })
    if (pick === "retry") readouts.push({ label: "丢掉的消息", sim: percent(o.retryLost), theory: percent(offlineTheory.retryLost), sub: `重试 ${RETRIES} 次也没碰上` })
    if (pick === "store") {
      readouts.push({ label: "丢掉的消息", value: "0", sub: "上线后按序号补拉" })
      readouts.push({ label: "离线时的消息多久收到", sim: sec(o.storeDelay), theory: sec(offlineTheory.storeDelay), sub: "等对方上线；可以再发一条推送通知" })
      readouts.push({ label: "每秒存下", value: formatCount(msgs, "条"), sub: "每条都写一次库" })
    }
    if (!pick) {
      tone = "bad"
      note = `一个人一天里大部分时间不在线：发出去的消息，有 ${percent(offlineTheory.pushLost)} 碰上对方离线。`
    } else if (pick === "drop") {
      tone = "bad"
      note = `只推给在线的人，${percent(o.pushLost)} 的消息就这么丢了。`
    } else if (pick === "retry") {
      tone = "bad"
      note = `离线一次平均 ${OFF / 60} 分钟，${RETRIES * RETRY_GAP} 秒内回来的机会很小：重试 ${RETRIES} 次，还是丢 ${percent(o.retryLost)}。`
    } else {
      tone = "good"
      note = `每条消息先按会话序号写进库，再推给在线的人；手机记住自己收到的最后一个序号，上线后从那里往后拉，一条不丢，也不会重复。离线时的消息平均要等 ${sec(o.storeDelay)}，等对方上线，所以还要发一条系统推送叫他回来。`
    }
  }

  const ws = c[0] === "ws" || c[0] === "longpoll"
  const stations: CaseState["stations"] = [
    [
      { kind: "client", label: "发送方" },
      { kind: "server", label: c[0] === "ws" ? "网关" : "应用", sub: c[0] === "ws" ? `${gateways} 台` : "" },
      { kind: "server", label: "消息服务", sub: c[1] === "seq" ? "按群发序号" : "" },
      { kind: "client", label: "接收方", sub: ws ? "长连接" : c[0] === "poll" ? `每 ${POLL} 秒问` : "" },
    ],
  ]
  if (focus >= 2) stations.push([{ kind: "db", label: "消息库", dim: c[2] !== "store", sub: c[2] === "store" ? formatCount(msgs, "条/秒") : "没有" }, { kind: "client", label: "离线的人", sub: c[2] === "store" ? "上线后补拉" : "收不到" }])
  return { stations, readouts, note, tone }
}

export const CHAT: CaseDef = {
  title: "聊天，从一万人在线长到一千万",
  hint: "拖同时在线的人数，到了撑不住的数字会停下来等你拍板。每人每分钟发一条；要求一秒内送到、每人看到同一个顺序、一条不丢。",
  traffic: { label: "同时在线", min: 10_000, max: 10_000_000, format: (v) => formatCount(v, "人") },
  milestones: MILESTONES,
  works,
  evaluate,
  cost(k, id) {
    const costs: Record<string, string> = {
      "0:longpoll": "每条消息后都要重新发请求",
      "0:ws": "挂掉一台网关，上万人同时重连",
      "1:seq": "一个群只能由一台机器排序",
      "2:store": "每条消息写一次库，离线的人要靠推送通知叫回来",
    }
    return costs[`${k}:${id}`] ?? ""
  },
}
