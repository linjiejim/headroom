import { dist, formatBytes, formatCount, formatDuration, mg1, orderStatMean, percent, rng, simulateQueue } from "@/lab"
import { CACHE_SERVICE } from "@/widgets/method/bottleneck"
import type { CaseDef, CaseReadout, CaseState, Choices } from "./CaseLab"

/*
 * A news feed growing from 100 000 to 100 million daily users.
 *
 * Each user follows 200 accounts, posts 0.5 times and opens the feed 10 times a day; the peak is twice the
 * average. Timelines live in a cache cluster, 50 000 operations a second per node (kept under 70 %).
 *
 * - Pull (fan-out on read): opening the feed reads the recent posts of all 200 followees, R·F operations;
 *   the 200 reads land on every cache node, so a feed waits for the slowest of them: E[max of K], the order
 *   statistic of K lognormal node latencies (replicas.ts), against a Monte Carlo of the same.
 * - Push (fan-out on write): a post is written into each follower's timeline, P·F operations; a feed read is
 *   one. Fan-out workers write FANOUT timeline entries a second. A celebrity with 30 % of the users as
 *   followers takes followers / FANOUT seconds, and every post behind it waits: posts are jobs in one FIFO
 *   pipeline, an M/G/1 with ordinary posts (200 writes) and celebrity posts mixed (mean wait by
 *   Pollaczek–Khinchine, simulated with simulateQueue).
 * - Hybrid: celebrities (over 100 000 followers) are not pushed; a feed read also pulls the few celebrities
 *   the reader follows (CELEBS_FOLLOWED on average).
 * - Timelines keep the newest 200 post ids, about 20 bytes each; registered users are three times the DAU,
 *   users seen in the last week 1.5 times.
 */

export const FOLLOWS = 200
export const POSTS = 0.5
export const READS = 10
export const PEAK = 2
export const NODE_OPS = 1 / CACHE_SERVICE
export const FANOUT = 200_000
export const CELEB_SHARE = 0.3
export const CELEB_POSTS = 0.0116
export const CELEBS_FOLLOWED = 5
export const TIMELINE = 200 * 20
export const CLUSTER_MEMORY = 960e9
const NODE_LATENCY = dist.lognormal(0.001, 1)

export const rates = (dau: number) => ({ posts: (dau * POSTS * PEAK) / 86_400, reads: (dau * READS * PEAK) / 86_400 })
const nodesFor = (ops: number) => Math.max(1, Math.ceil(ops / (0.7 * NODE_OPS)))

/** Mean of the slowest of k node reads (theory). */
export const slowestTheory = (k: number) => orderStatMean(NODE_LATENCY, k, k)
/** The same, by Monte Carlo. */
export function slowestSim(k: number, trials = 20_000, seed = 9) {
  const r = rng(seed)
  let s = 0
  for (let i = 0; i < trials; i++) {
    let m = 0
    for (let j = 0; j < k; j++) m = Math.max(m, NODE_LATENCY.sample(r))
    s += m
  }
  return s / trials
}

/** The fan-out pipeline at `dau` users: ordinary posts and celebrity posts in one FIFO queue. */
function pipeline(dau: number, celebPushed: boolean, speedup = 1) {
  const { posts } = rates(dau)
  const w = FANOUT * speedup
  const normal = FOLLOWS / w
  const celeb = (CELEB_SHARE * dau) / w
  const lambda = posts + (celebPushed ? CELEB_POSTS : 0)
  const service = celebPushed ? dist.mixture([{ weight: posts / lambda, dist: dist.fixed(normal) }, { weight: CELEB_POSTS / lambda, dist: dist.fixed(celeb) }]) : dist.fixed(normal)
  return { lambda, service, normal, celeb }
}

export function pipelineTheory(dau: number, celebPushed: boolean, speedup = 1) {
  const p = pipeline(dau, celebPushed, speedup)
  const q = mg1(p.lambda, p.service.mean, p.service.cv)
  return { ...p, rho: q.rho, wait: q.Wq, celebSeen: q.Wq + p.celeb / 2, celebLast: q.Wq + p.celeb }
}

const pipeSims = new Map<string, number>()
/** Mean wait in the fan-out pipeline, simulated (an hour of posts at most 200 000 of them). */
export function pipelineWaitSim(dau: number, celebPushed: boolean, speedup = 1) {
  const key = `${Math.round(dau)}:${celebPushed}:${speedup}`
  let v = pipeSims.get(key)
  if (v == null) {
    const p = pipeline(dau, celebPushed, speedup)
    const run = simulateQueue({ lambda: p.lambda, service: p.service, count: Math.min(200_000, Math.ceil(p.lambda * 3600 * 6)), seed: 5 })
    v = run.stats.meanWq
    pipeSims.set(key, v)
  }
  return v
}

export const MILESTONES = [
  {
    at: 100_000,
    title: "信息流怎么来",
    question: "每人关注 200 人，每天发 0.5 条、刷 10 次首页。首页的信息流怎么拼出来？",
    options: [
      { id: "pull", label: "读时拉：打开首页时，去关注的 200 人那里各取最新几条，合并" },
      { id: "push", label: "写时推：发帖时把帖子 ID 塞进每个粉丝的时间线，首页直接读自己的" },
    ],
  },
  {
    at: 10_000_000,
    title: "大 V 发了一条",
    question: "最大的账号有 300 万粉丝。要求：关注的人发帖，5 秒内出现在粉丝的首页。怎么办？",
    options: [
      { id: "pushAll", label: "照样全推" },
      { id: "faster", label: "推送集群扩大十倍" },
      { id: "hybrid", label: "粉丝超过 10 万的不推；粉丝刷首页时，另外拉一下关注的大 V，合并进来" },
    ],
  },
  {
    at: CLUSTER_MEMORY / (3 * TIMELINE),
    title: "时间线的内存不够了",
    question: `每人的时间线存最新 200 条，约 4 KB；注册用户是日活的 3 倍。缓存集群一共 ${formatBytes(CLUSTER_MEMORY)}。`,
    options: [
      { id: "everyone", label: "给每个注册用户都存一份" },
      { id: "active", label: "只给 7 天内来过的人存；其他人回来时，读时拉现算一次" },
      { id: "more", label: "把缓存集群的内存加一倍" },
    ],
  },
]

const perSec = (v: number) => formatCount(v, "次/秒")
const sec = (v: number) => formatDuration(v, 2)

function works(k: number, id: string) {
  if (k === 0) return id === "push"
  if (k === 1) return id === "hybrid"
  return id !== "everyone"
}

/** Cache operations a second for the feed at `dau` with these choices. */
function cacheOps(dau: number, c: Choices) {
  const { posts, reads } = rates(dau)
  if (c[0] === "pull") return reads * FOLLOWS
  const hybrid = c[1] === "hybrid"
  return posts * FOLLOWS + reads * (hybrid ? 1 + CELEBS_FOLLOWED : 1)
}

function memory(dau: number, c: Choices) {
  const users = c[2] === "active" ? 1.5 * dau : 3 * dau
  return users * TIMELINE
}

function evaluate(x: number, c: Choices, open: number | null): CaseState {
  const reached = MILESTONES.map((_, k) => k).filter((k) => MILESTONES[k].at <= x * (1 + 1e-9))
  const focus = open ?? reached[reached.length - 1] ?? 0
  const pick = c[focus]
  const { posts, reads } = rates(x)
  const ops = cacheOps(x, c)
  const nodes = nodesFor(ops)
  const readouts: CaseReadout[] = []
  let note = ""
  let tone: CaseState["tone"] = "neutral"
  const celebPushed = c[1] !== "hybrid"
  const speedup = c[1] === "faster" ? 10 : 1

  if (focus === 0) {
    const next = MILESTONES[1].at
    readouts.push({ label: "高峰每秒", value: `发帖 ${formatCount(posts)}`, sub: `刷首页 ${perSec(reads)}` })
    if (pick === "pull") {
      const kNext = Math.min(FOLLOWS, nodesFor(rates(next).reads * FOLLOWS))
      readouts.push({ label: "缓存每秒操作", value: perSec(reads * FOLLOWS), sub: `推的话只要 ${perSec(posts * FOLLOWS + reads)}` })
      readouts.push({ label: "1000 万日活时，首页等最慢的一台", sim: sec(slowestSim(kNext)), theory: sec(slowestTheory(kNext)), sub: `${kNext} 台缓存，平均一台 ${sec(NODE_LATENCY.mean)}` })
      tone = "bad"
      note = `现在扛得住，可每次刷首页要读 200 份列表：缓存每秒 ${formatCount(reads * FOLLOWS, "次")}，是推的 ${Math.round((reads * FOLLOWS) / (posts * FOLLOWS + reads))} 倍。长到 1000 万日活时要 ${kNext} 台缓存，每次首页都要等其中最慢的一台。刷首页比发帖多 20 倍，读时拉把成本放在了多的那一边。`
    } else if (pick === "push") {
      readouts.push({ label: "缓存每秒操作", value: perSec(posts * FOLLOWS + reads), sub: `拉的话要 ${perSec(reads * FOLLOWS)}` })
      readouts.push({ label: "1000 万日活时", value: perSec(rates(next).posts * FOLLOWS + rates(next).reads), sub: `${nodesFor(rates(next).posts * FOLLOWS + rates(next).reads)} 台缓存` })
      tone = "good"
      note = `发一条写 200 次，刷一次首页只读 1 次。刷首页比发帖多 20 倍，把成本放在少的那一边：缓存每秒 ${formatCount(posts * FOLLOWS + reads, "次")}，是拉的二十分之一。代价：每条帖子要存 200 份；粉丝特别多的人发帖会很贵。`
    } else {
      note = "首页的信息流有两种拼法：读的时候去拉，或者写的时候推好。先看读和写哪个多。"
    }
  } else if (focus === 1) {
    const th = pipelineTheory(x, celebPushed, speedup)
    const sim = pipelineWaitSim(x, celebPushed, speedup)
    readouts.push({ label: "大 V 的一条推完要", value: celebPushed ? sec(th.celeb) : "不推", sub: `${formatCount(CELEB_SHARE * x, "个粉丝")}，每秒推 ${formatCount(FANOUT * speedup, "条")}` })
    readouts.push({ label: "普通帖子在推送队列里等", sim: sec(sim), theory: sec(th.wait), sub: `推送利用率 ${percent(th.rho)}` })
    if (celebPushed) readouts.push({ label: "粉丝平均多久看到大 V 的帖", value: sec(th.celebSeen), sub: `最后一个粉丝 ${sec(th.celebLast)}` })
    else readouts.push({ label: "刷一次首页的读", value: `${1 + CELEBS_FOLLOWED} 次`, sub: `多读关注的 ${CELEBS_FOLLOWED} 个大 V` })
    if (!pick) {
      tone = "bad"
      note = `最大的账号有 ${formatCount(CELEB_SHARE * x, "个粉丝")}：它发一条，要往 ${formatCount(CELEB_SHARE * x, "条")}时间线里写，推送集群要忙 ${sec(th.celeb)}；排在它后面的普通帖子也跟着等。`
    } else if (pick === "pushAll") {
      tone = "bad"
      note = `大 V 一条要推 ${sec(th.celeb)}，粉丝平均 ${sec(th.celebSeen)}后才看到，超过 5 秒；更糟的是排在它后面的普通帖子：平均多等 ${sec(th.wait)}，碰上了就等十几秒。`
    } else if (pick === "faster") {
      const t5 = pipelineTheory(MILESTONES[2].at, true, 10)
      tone = "bad"
      note = `十倍的机器，大 V 一条 ${sec(th.celeb)}就推完，现在过关了；可这些机器大部分时间闲着（利用率 ${percent(th.rho)}），而且粉丝数跟着日活涨：到 5000 万日活时，一条又要 ${sec(t5.celeb)}。`
    } else {
      tone = "good"
      note = `大 V 不推了，推送队列里只剩普通帖子，平均等 ${sec(th.wait)}。代价在读：每次刷首页多读 ${CELEBS_FOLLOWED} 份大 V 的列表，缓存每秒 ${formatCount(ops, "次")}；这些列表很热，正好在缓存里。`
    }
  } else {
    const need = memory(x, c)
    const all = 3 * x * TIMELINE
    readouts.push({ label: "时间线要的内存", value: formatBytes(need), sub: `集群 ${formatBytes(c[2] === "more" ? 2 * CLUSTER_MEMORY : CLUSTER_MEMORY)}` })
    readouts.push({ label: "缓存每秒操作", value: perSec(ops), sub: `${nodes} 台` })
    if (pick === "active") {
      const back = (x * 0.02 * PEAK) / 86_400
      const k = Math.min(FOLLOWS, nodes)
      readouts.push({ label: "回来的人现算一次首页", sim: sec(slowestSim(k)), theory: sec(slowestTheory(k)), sub: `每秒约 ${formatCount(back, "人")}，等 ${k} 台里最慢的` })
      tone = "good"
      note = `只给一周内来过的人存，内存减半到 ${formatBytes(need)}。一周没来的人回来时（每天约日活的 2%），用读时拉现算一次，等 ${k} 台缓存里最慢的一台，之后照常推给他。`
    } else if (pick === "everyone") {
      tone = "bad"
      note = `存所有注册用户要 ${formatBytes(all)}，已经占满了集群的 ${formatBytes(CLUSTER_MEMORY)}，日活再涨一点就放不下；而且三分之二的人今天根本不会来，他们的时间线一直在被写、从来没人读。`
    } else if (pick === "more") {
      tone = "warn"
      note = `内存加一倍到 ${formatBytes(2 * CLUSTER_MEMORY)}，能存下，日活还能再涨一倍。代价是一半多的内存给了今天不会来的人：每条帖子照样写进他们的时间线，从来没人读。能用，但贵。`
    } else {
      tone = "bad"
      note = `存所有注册用户的时间线要 ${formatBytes(all)}，已经占满了集群的 ${formatBytes(CLUSTER_MEMORY)}。`
    }
  }

  const pull = c[0] === "pull"
  const pipe = pipelineTheory(x, celebPushed && focus >= 1, speedup)
  const stations: CaseState["stations"] = pull
    ? [
        [{ kind: "client", label: "作者" }, { kind: "cache", label: "发帖列表", sub: "每人一份" }],
        [{ kind: "client", label: "读者" }, { kind: "server", label: "应用", sub: "合并 200 份" }, { kind: "cache", label: "发帖列表", load: ops / (nodes * NODE_OPS), sub: `${nodes} 台`, sub2: perSec(ops) }],
      ]
    : [
        [{ kind: "client", label: "作者" }, { kind: "queue", label: "推送队列", dim: !c[0] }, { kind: "server", label: "推送", load: c[0] ? pipe.rho : undefined, dim: !c[0], sub: c[0] ? percent(pipe.rho) : "" }, { kind: "cache", label: "时间线", dim: !c[0], sub: c[0] ? `${nodes} 台` : "" }],
        [{ kind: "client", label: "读者" }, { kind: "server", label: "应用", sub: c[1] === "hybrid" ? "另拉大 V" : "" }, { kind: "cache", label: "时间线", dim: !c[0], load: c[0] ? ops / (nodes * NODE_OPS) : undefined, sub: c[0] ? perSec(ops) : "" }],
      ]
  return { stations, readouts, note, tone }
}

export const FEED: CaseDef = {
  title: "信息流，从十万日活长到一亿",
  hint: "拖日活，到了撑不住的数字会停下来等你拍板。每人关注 200 人，每天发 0.5 条、刷 10 次首页；最大的账号的粉丝是日活的 30%。",
  traffic: { label: "日活", min: 100_000, max: 100_000_000, format: (v) => formatCount(v, "人") },
  milestones: MILESTONES,
  works,
  evaluate,
  cost(k, id) {
    const costs: Record<string, string> = {
      "0:push": "每条帖子存 200 份",
      "1:hybrid": "刷首页多读几份大 V 的列表",
      "2:active": "回来的人首页要现算一次",
      "2:more": "一半的内存给了不来的人",
    }
    return costs[`${k}:${id}`] ?? ""
  },
}
