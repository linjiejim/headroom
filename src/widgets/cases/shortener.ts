import { cacheTheory, formatCount, formatDuration, hashRing, modNode, percent, ringTheory, simulateCache, zipf } from "@/lab"
import { CACHE_SERVICE, DB_SERVICE, DB_WORKERS } from "@/widgets/method/bottleneck"
import { ROW_LOCK, counterTheory, simulateCounter } from "@/widgets/method/counter"
import type { CaseDef, CaseReadout, CaseState, Choices } from "./CaseLab"

/*
 * A URL shortener growing from 100 to 100 000 redirects a second.
 *
 * Traffic: redirects a second at the peak. One new link is created per 100 redirects. 99.5 % of redirects
 * go to the 20 000 "active" links, Zipf s = 1; the other 0.5 % to old links nobody else asks for (always a
 * cache miss). Capacities are the method chapter's: a database node about 1600 queries a second, a cache
 * node 50 000, one row updated at most 1 / 2 ms = 500 times a second.
 *
 * Models: cache hit rates are cache.ts (LRU simulated against Che's approximation); the click counter's hot
 * row is the method chapter's counter model (a one-minute burst through one row); scaling out the cache is
 * ring.ts (hash-mod-N against a consistent-hashing ring, the moved traffic weighted by popularity);
 * duplicate short codes are the birthday problem, n − S·(1 − e^(−n/S)) codes taken twice.
 */

export const ACTIVE = 20_000
export const SKEW = 1
export const COLD = 0.005
export const WRITE_RATIO = 0.01
export const DB_CAP = DB_WORKERS / DB_SERVICE
export const CACHE_CAP = 1 / CACHE_SERVICE
export const CACHE_NODES = 4
export const REPLICAS = 3
export const HOT_CACHE = 2000
const SPACE = { hash6: 62 ** 6, rand7: 62 ** 7 }
const Z = zipf(ACTIVE, SKEW)

/** Links created over three years at x redirects a second at the peak (the day averages half the peak). */
export const linksAfter3y = (x: number) => x * WRITE_RATIO * 0.5 * 86_400 * 365 * 3

/** Expected number of codes drawn twice when n codes are drawn uniformly from `space`. */
export function duplicates(n: number, space: number) {
  const r = n / space
  return r < 1e-3 ? ((n * r) / 2) * (1 - r / 3) : n + space * Math.expm1(-r)
}

/** Shortest base-62 code that numbers n links. */
export const seqLength = (n: number) => Math.max(1, Math.ceil(Math.log(Math.max(2, n)) / Math.log(62)))

const cacheSize = (id: string | undefined) => (id === "cacheHot" ? HOT_CACHE : id === "cacheAll" ? ACTIVE : 0)

/** Hit rate of the redirects (theory): LRU over the active links, the cold ones always miss. */
export function hitTheory(size: number) {
  if (!size) return 0
  return (1 - COLD) * (size >= ACTIVE ? 1 : cacheTheory.lru(Z, size).hitRate)
}

const hitSims = new Map<number, number>()
/** Hit rate of the redirects, simulated (LRU on a million Zipf requests, the first half to fill it). */
export function hitSim(size: number) {
  if (!size) return 0
  let h = hitSims.get(size)
  if (h == null) {
    h = simulateCache({ keys: ACTIVE, skew: SKEW, size, policy: "lru", count: 1_000_000, popularity: Z, warmup: 0.5 }).stats.hitRate
    hitSims.set(size, h)
  }
  return (1 - COLD) * h
}

/** Share of the active links that change cache node going from 4 to 5 nodes (on average also the share of their traffic). */
export function movedTraffic(kind: "mod" | "ring") {
  const a = hashRing(CACHE_NODES, 100, 3)
  const b = hashRing(CACHE_NODES + 1, 100, 3)
  let moved = 0
  for (let k = 0; k < ACTIVE; k++) {
    const changed = kind === "mod" ? modNode(k, CACHE_NODES, 3) !== modNode(k, CACHE_NODES + 1, 3) : a.node(k) !== b.node(k)
    if (changed) moved++
  }
  return moved / ACTIVE
}
const MOVED = { mod: movedTraffic("mod"), ring: movedTraffic("ring") }
export const movedTheory = { mod: ringTheory.modMoved(CACHE_NODES), ring: ringTheory.ringMoved(CACHE_NODES) }

/** The hottest link's share of all redirects. */
export const TOP_SHARE = (1 - COLD) * Z.share(1)

export const MILESTONES = [
  {
    at: 100,
    title: "短码怎么来",
    question: "每条长链接要一个短码，越短越好，不能重。怎么生成？",
    options: [
      { id: "seq", label: "数据库自增 ID，转成 62 进制" },
      { id: "hash6", label: "长链接的哈希取前 6 位，直接存" },
      { id: "rand7", label: "随机 7 位，存之前查一下有没有重复" },
    ],
  },
  {
    at: Math.floor(DB_CAP / (1 + WRITE_RATIO)),
    title: "数据库读到顶了",
    question: "每次跳转都查一次数据库，它每秒只能查 1600 次。怎么办？",
    options: [
      { id: "cacheHot", label: `缓存最热的 ${formatCount(HOT_CACHE, "条")}` },
      { id: "cacheAll", label: `缓存全部 ${formatCount(ACTIVE, "条")}活跃短链（约 4 MB）` },
      { id: "replicas", label: `加 ${REPLICAS} 台从库，读走从库` },
    ],
  },
  {
    at: 20_000,
    title: "要统计点击了",
    question: "运营要看每条短链被点了多少次。点击数怎么记？",
    options: [
      { id: "update", label: "每次跳转 UPDATE 一下这条链接的点击数" },
      { id: "queue", label: "点击写进消息队列，统计服务每分钟汇总，写进单独的分析库" },
      { id: "301", label: "改用 301 永久跳转：浏览器记住了就不再来问，点击少一大半" },
    ],
  },
  {
    at: CACHE_CAP,
    title: "一台缓存扛不住",
    question: "一个缓存节点每秒约 5 万次，满了，要拆成 4 台，以后还会再加。键怎么分？",
    options: [
      { id: "mod", label: "键的哈希对台数取模" },
      { id: "ring", label: "一致性哈希（每台 100 个虚拟节点）" },
      { id: "warm", label: "一致性哈希；加新节点时先把要接手的键拷过去，再接流量" },
    ],
  },
]

interface Loads {
  hit: number
  primary: number
  replicas: number
  cache: number
  nodes: number
  clicks: boolean
  capacity: number
}

function loads(x: number, c: Choices): Loads {
  const hit = hitTheory(cacheSize(c[1]))
  const writes = WRITE_RATIO
  const clickWrites = c[2] === "update" ? 1 : 0
  const replicaReads = c[1] === "replicas"
  const readPerX = replicaReads ? 0 : 1 - hit
  const primaryPerX = readPerX + writes + clickWrites
  const nodes = c[3] ? CACHE_NODES : 1
  const capacity = Math.min(DB_CAP / primaryPerX, replicaReads ? (REPLICAS * DB_CAP) / 1 : Infinity, hit > 0 ? CACHE_CAP * nodes : Infinity)
  return {
    hit,
    primary: (x * primaryPerX) / DB_CAP,
    replicas: replicaReads ? x / (REPLICAS * DB_CAP) : 0,
    cache: hit > 0 ? x / (CACHE_CAP * nodes) : 0,
    nodes,
    clicks: c[2] != null,
    capacity,
  }
}

const perSec = (v: number) => formatCount(v, "次/秒")
const times = (v: number) => `${v >= 10 ? Math.round(v) : +v.toFixed(1)} 倍`

function works(k: number, id: string, c: Choices) {
  if (k === 0) return id !== "hash6"
  if (k === 1) return loads(MILESTONES[2].at, [c[0], id]).capacity >= MILESTONES[2].at
  if (k === 2) return id === "queue"
  return id === "warm"
}

function evaluate(x: number, c: Choices, open: number | null): CaseState {
  const reached = MILESTONES.map((_, k) => k).filter((k) => MILESTONES[k].at <= x * (1 + 1e-9))
  const focus = open ?? reached[reached.length - 1] ?? 0
  const pick = c[focus]
  const L = loads(x, c)
  const readouts: CaseReadout[] = []
  let note = ""
  let tone: CaseState["tone"] = "neutral"

  const dbReadout: CaseReadout = { label: "主库利用率", value: percent(L.primary), sub: `这套设计能扛到 ${perSec(L.capacity)}`, color: L.primary >= 1 ? "var(--destructive)" : undefined }

  if (focus === 0) {
    const n = linksAfter3y(x)
    const len = pick === "seq" ? seqLength(n) : pick === "hash6" ? 6 : pick === "rand7" ? 7 : seqLength(n)
    const dup = pick === "hash6" ? duplicates(n, SPACE.hash6) : 0
    readouts.push({ label: "三年后的短链", value: formatCount(n, "条"), sub: `新建是跳转的 1%` })
    readouts.push({ label: "短码长度", value: `${len} 位`, sub: pick ? "" : "按自增 ID 算" })
    readouts.push({ label: "撞在一起的短码", value: pick === "hash6" ? `约 ${formatCount(dup, "对")}` : pick === "rand7" ? "查到就重抽" : "0", sub: pick === "hash6" ? "生日问题：n²/(2·62⁶)" : pick === "rand7" ? `每 ${formatCount(SPACE.rand7 / n, "次写")}撞一次` : "每个 ID 只发一次" })
    if (!pick) note = "先定短码怎么来：它决定了短码有多长、会不会撞、能不能被人猜出来。"
    else if (pick === "hash6") {
      tone = "bad"
      note = `三年后约 ${formatCount(n, "条")}短链，6 位只有 568 亿种。按生日问题，会有约 ${formatCount(dup, "对")}短码撞在一起：后存的覆盖先存的，有人点开就跳到了别人的网址。`
    } else if (pick === "seq") {
      tone = "good"
      note = `${len} 位就够，不会重。代价：短码是连续的，别人能挨个把所有链接扫一遍；以后写多了，一个自增序列也会成为瓶颈，可以按号段分给多台机器。`
    } else {
      tone = "good"
      note = `7 位有 3.5 万亿种，三年后也只用掉 ${formatCount(SPACE.rand7 / n)}分之一。存之前查一下，平均 ${formatCount(SPACE.rand7 / n, "次写")}才撞一次，重抽一次就行；代价是每次写多一次读。`
    }
  } else if (focus === 1) {
    const size = cacheSize(pick)
    readouts.push(dbReadout)
    if (size) readouts.push({ label: "缓存命中率", sim: percent(hitSim(size), 1), theory: percent(hitTheory(size), 1), sub: `LRU，存 ${formatCount(size, "条")}` })
    if (pick === "replicas") readouts.push({ label: "从库利用率", value: percent(L.replicas), sub: `${REPLICAS} 台分担读` })
    readouts.push({ label: "下一站", value: perSec(MILESTONES[2].at), sub: L.capacity >= MILESTONES[2].at ? "撑得到" : "撑不到" })
    if (!pick) {
      tone = "bad"
      note = `每次跳转都查一次数据库，每秒 ${formatCount(x, "次跳转")}加上新建，正好是它的上限。`
    } else if (pick === "cacheHot") {
      tone = "bad"
      note = `最热的 ${formatCount(HOT_CACHE, "条")}命中 ${percent(L.hit)}，剩下的还要查数据库：这套设计只能扛到 ${perSec(L.capacity)}，离下一站还差很远。活跃的短链一共才几 MB，没必要只放一部分。`
    } else if (pick === "cacheAll") {
      tone = "good"
      note = `活跃的 ${formatCount(ACTIVE, "条")}全放进缓存只要约 4 MB，命中 ${percent(L.hit, 1)}：数据库只剩冷门链接和新建，能扛到 ${perSec(L.capacity)}。代价：改了或删了的链接要同时删缓存。`
    } else {
      tone = "bad"
      note = `${REPLICAS} 台从库分走读，只能扛到 ${perSec(L.capacity)}。还有一个坑：刚建的链接马上点，从库可能还没复制到，用户看到的是 404（读己之写）。`
    }
  } else if (focus === 2) {
    readouts.push(dbReadout)
    if (pick === "update") {
      const hot = x * TOP_SHARE
      const s = { likes: hot, mode: "row" as const, shards: 1, flush: 1 }
      const sim = simulateCounter(s)
      const th = counterTheory(s)
      readouts.push({ label: "最热那条链接的那一行", value: perSec(hot), sub: `一行最多 ${formatCount(1 / ROW_LOCK)} 次/秒` })
      readouts.push({ label: "点一次要等（排一分钟后）", sim: formatDuration(sim.time, 2), theory: formatDuration(th.time, 2) })
      tone = "bad"
      note = `每次跳转一次 UPDATE，主库每秒多写 ${formatCount(x, "次")}，是上限的 ${times(L.primary)}。最热的那条链接占了 ${percent(TOP_SHARE)} 的点击，它那一行每秒要改 ${formatCount(hot, "次")}，一行最多 500 次：越排越长。`
    } else if (pick === "queue") {
      readouts.push({ label: "队列每秒收到", value: perSec(x), sub: "每次点击一条消息" })
      readouts.push({ label: "统计晚多久", value: "约 1 分钟", sub: "每分钟汇总一次" })
      tone = "good"
      note = "点击写进队列，统计服务每分钟汇总一次，写进单独的分析库（只追加）：主库一行也不多写。代价：统计晚一分钟；队列至少投递一次，汇总时要按事件 ID 去重。"
    } else if (pick === "301") {
      readouts.push({ label: "能统计到的点击", value: "不到一半", sub: "回头点的不再经过我们" })
      tone = "bad"
      note = "301 让浏览器记住跳转地址，同一个人再点就不来问了：服务器轻松了，可点击统计从此少了一大块，需求没满足。要统计就得用 302，每次都经过我们。"
    } else {
      readouts.push({ label: "最热那条链接", value: percent(TOP_SHARE), sub: "占全部点击" })
      note = `新需求：统计每条短链的点击数。每秒 ${formatCount(x, "次跳转")}，每次都要记一笔。`
    }
  } else {
    readouts.push({ label: "缓存利用率", value: percent(L.cache), sub: `${L.nodes} 台，每台约 ${perSec(CACHE_CAP)}` })
    if (pick === "mod" || pick === "ring") {
      const moved = MOVED[pick]
      const spike = (x * (1 - COLD) * moved + x * (COLD + WRITE_RATIO)) / DB_CAP
      readouts.push({ label: "加第 5 台时换了家的键", sim: percent(moved), theory: percent(movedTheory[pick]), sub: "2 万个活跃键" })
      readouts.push({ label: "那一刻的主库", value: percent(spike), sub: "命中不了的都压回来", color: "var(--destructive)" })
      tone = "bad"
      note =
        pick === "mod"
          ? `平时没问题；下次加第 5 台时，${percent(moved)} 的键换了缓存节点，全部扑空，主库那一刻要扛平时的 ${times(spike / L.primary)}：直接压垮。`
          : `一致性哈希只搬走 ${percent(moved)}，可主库平时只接冷门链接和新建；突然多出每秒 ${formatCount(x * (1 - COLD) * moved, "次")}，仍是上限的 ${times(spike)}。光换分法不够。`
    } else if (pick === "warm") {
      readouts.push({ label: "加第 5 台时换了家的键", sim: percent(MOVED.ring), theory: percent(movedTheory.ring), sub: "先拷过去，不扑空" })
      readouts.push(dbReadout)
      tone = "good"
      note = `一致性哈希只让新节点接手约 ${percent(MOVED.ring)} 的键，先把它们从旧节点拷过去再接流量，主库就看不到尖峰。代价：扩容多一步，要有工具做这件事。`
    } else {
      readouts.push(dbReadout)
      tone = "bad"
      note = `一个缓存节点每秒约 ${formatCount(CACHE_CAP, "次")}，已经满了：要拆成几台，而且以后还要再加。`
    }
  }

  if (open == null && focus === MILESTONES.length - 1 && c[3] === "warm") {
    if (L.primary >= 0.8) {
      tone = "warn"
      note = `一路长到了每秒 ${formatCount(x, "次")}。下一个瓶颈是主库（${percent(L.primary)}）：新建短链的写和冷门链接的读。加从库分读，或者按短码分片（存储扩展那一章）。`
    }
  }

  const stations: CaseState["stations"] = [
    [
      { kind: "client", label: "用户" },
      { kind: "server", label: "应用", sub: `${Math.max(1, Math.ceil(x / 700))} 台` },
      { kind: "cache", label: "缓存", dim: !L.hit, load: L.hit ? L.cache : undefined, sub: L.hit ? `${L.nodes} 台` : "没有", sub2: L.hit ? percent(L.cache) : undefined },
      { kind: "db", label: "数据库", load: L.primary, sub: `主 ${percent(L.primary)}`, sub2: c[1] === "replicas" ? `从库 ${percent(L.replicas)}` : undefined },
    ],
  ]
  if (L.clicks || focus >= 2) stations.push([{ kind: "queue", label: "点击队列", dim: c[2] !== "queue" }, { kind: "db", label: "统计库", dim: c[2] !== "queue", sub: c[2] === "queue" ? "每分钟汇总" : "没有" }])
  return { stations, readouts, note, tone }
}

export const SHORTENER: CaseDef = {
  title: "短链接，从每秒一百次长到十万次",
  hint: "拖跳转次数，到了撑不住的数字会停下来，等你拍板；选错了也能看到错在哪。新建是跳转的 1%，2 万条活跃短链按 Zipf 分布被点。",
  traffic: { label: "每秒跳转", min: 100, max: 100_000, format: perSec },
  milestones: MILESTONES,
  works,
  evaluate,
  cost(k, id) {
    const costs: Record<string, string> = {
        "0:seq": "短码连续，能被人顺着猜",
        "0:rand7": "每次写多查一次",
        "1:cacheAll": "改链接要同时删缓存",
        "2:queue": "统计晚一分钟，要去重",
        "3:warm": "扩容多一步预热",
      }
    return costs[`${k}:${id}`] ?? ""
  },
}
