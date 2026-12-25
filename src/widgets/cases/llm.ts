import { dist, formatCount, formatDuration, percent, rng } from "@/lab"
import type { CaseDef, CaseReadout, CaseState, Choices } from "./CaseLab"

/*
 * A help centre that adds「问一问」: a language model reads the matching articles and writes an answer. x is the
 * number of questions a second at the peak, 0.5 to 40.
 *
 * One answer: IN tokens read (rules, articles, the question), OUT written on average (lognormal, cv OUT_CV). The first
 * token comes after TTFT, the rest at SPEED tokens a second, so T = TTFT + OUT / SPEED ≈ 21 s. TTFT, SPEED and the
 * token counts are assumptions, said so in the lesson: replace them with the numbers in your own logs.
 *
 * - In flight: L = λT (Little), measured on simulated arrivals at random moments. The site has THREADS threads, of
 *   which BASE_THREADS are busy with everything else.
 * - The provider's limit is on tokens a minute: OTPM output tokens, so OTPM / 60 / OUT answers a second. Our own limiter
 *   is a single line emptied at that rate; a question that would wait more than PATIENCE gets the search results
 *   instead. Theory for the share answered: min(1, capacity / λ).
 * - Retrying a 429 at once, up to RETRIES times: with a share p of the tries refused, λ(1 − p^(r+1)) get through, and
 *   that can't exceed the capacity, so p^(r+1) = 1 − capacity/λ; tries a second = λ(1 − p^(r+1)) / (1 − p).
 * - Money: prices per million tokens as published on 2026-12-25 (Claude Sonnet 5.6 and Haiku 5.5, platform.claude.com
 *   → Pricing), limits from the same site's Rate limits page (Start and Scale tiers). A month is peak / PEAK_FACTOR on
 *   average, for 30 days.
 */

export const IN = 3000
export const OUT = 1000
export const OUT_CV = 0.6
export const TTFT = 1
export const SPEED = 50
export const ANSWER = TTFT + OUT / SPEED

export const THREADS = 200
export const BASE_THREADS = 100
export const MORE_THREADS = 300

export const OTPM = 400_000
export const OTPM_TOP = 2_000_000
export const PATIENCE = 5
export const RETRIES = 3

export const PRICE = { big: { in: 2, out: 10 }, small: { in: 0.1, out: 0.5 } }
export const PEAK_FACTOR = 2.5
export const BUDGET = 120_000
/** Of the questions: answered from saved answers, and of the rest, easy enough for the small model. Assumptions. */
export const SAVED = 0.3
export const EASY = 0.8

export const inFlightTheory = (x: number) => x * ANSWER
export const capacity = (otpm = OTPM) => otpm / 60 / OUT

/** Answers being written at a random moment, averaged over many moments. */
export function simulateInFlight(x: number, seed = 4) {
  const r = rng(seed)
  const gap = dist.exponential(1 / x)
  const words = dist.lognormal(OUT, OUT_CV)
  const n = 20_000
  const from = new Float64Array(n)
  const to = new Float64Array(n)
  let t = 0
  for (let i = 0; i < n; i++) {
    from[i] = t += gap.sample(r)
    to[i] = t + TTFT + words.sample(r) / SPEED
  }
  // count by differences: +1 at each start, −1 at each end, on a fine grid after the first answers are under way
  const cells = 2000
  const lo = 200
  const width = (from[n - 1] - lo) / cells
  let sum = 0
  for (let i = 0; i < n; i++) sum += Math.max(0, Math.min(to[i], lo + width * cells) - Math.max(from[i], lo))
  return sum / (width * cells)
}

/** Our own limiter in front of the model: the share answered by it, and the longest wait it lets anyone have. */
export function simulateLimiter(x: number, otpm = OTPM, seed = 9) {
  const r = rng(seed)
  const gap = dist.exponential(1 / x)
  const words = dist.lognormal(OUT, OUT_CV)
  const perSec = otpm / 60
  let line = 0
  let answered = 0
  const n = 40_000
  for (let i = 0; i < n; i++) {
    line = Math.max(0, line - gap.sample(r))
    if (line <= PATIENCE) {
      answered++
      line += words.sample(r) / perSec
    }
  }
  return answered / n
}
export const limiterTheory = (x: number, otpm = OTPM) => Math.min(1, capacity(otpm) / x)

/** Tries a second when every 429 is retried at once, and the share that fails all the same. */
export function hammering(x: number, otpm = OTPM) {
  const fail = Math.max(0, 1 - capacity(otpm) / x)
  const p = fail ** (1 / (RETRIES + 1))
  return { tries: (x * (1 - fail)) / (1 - p), fail }
}

export const answerCost = (m: { in: number; out: number }, out = OUT) => (IN * m.in + out * m.out) / 1e6
export const perMonth = (x: number) => (x / PEAK_FACTOR) * 30 * 86_400
export function monthly(x: number, how: "big" | "short" | "route") {
  const n = perMonth(x)
  if (how === "big") return n * answerCost(PRICE.big)
  if (how === "short") return n * answerCost(PRICE.big, OUT / 2)
  return n * (1 - SAVED) * (EASY * answerCost(PRICE.small) + (1 - EASY) * answerCost(PRICE.big))
}

export const MILESTONES = [
  {
    at: 0.5,
    title: "用户盯着空白",
    question: `一个答案要写约 ${Math.round(ANSWER)} 秒。这段时间里给用户看什么？`,
    options: [
      { id: "whole", label: "转圈，等答案写完一次返回" },
      { id: "short", label: "超时设成 5 秒，超了就自动重试" },
      { id: "stream", label: "流式输出：写出几个字就发几个字" },
    ],
  },
  {
    at: 5,
    title: "整个网站跟着变慢",
    question: `网站有 ${THREADS} 个线程，平时别的接口占着约 ${BASE_THREADS} 个。每个提问要占一个线程 ${Math.round(ANSWER)} 秒，线程不够了。怎么办？`,
    options: [
      { id: "threads", label: `线程池加到 ${MORE_THREADS} 个` },
      { id: "apart", label: "问答单独一个服务，用异步连接，同时进行的数量设上限" },
    ],
  },
  {
    at: 10,
    title: "撞上供应商的限额",
    question: `供应商每分钟最多让你写 ${formatCount(OTPM)} 个 token，合每秒 ${capacity().toFixed(1)} 个答案。每秒来 10 个提问，多出来的怎么办？`,
    options: [
      { id: "retry", label: `被拒（429）就立刻重试，最多 ${RETRIES} 次` },
      { id: "queue", label: "都排进队列，等额度空出来" },
      { id: "shed", label: `自己先限流：最多排 ${PATIENCE} 秒，排不上的给原来的搜索结果` },
    ],
  },
  {
    at: 30,
    title: "账单来了",
    question: `额度提到了每分钟 ${formatCount(OTPM_TOP)} 个 token。可每月预算是 ${formatCount(BUDGET)} 美元。怎么花？`,
    options: [
      { id: "big", label: "体验优先，全部用大模型" },
      { id: "short", label: "还用大模型，答案限短一半" },
      { id: "route", label: "常见问题用存好的答案；其余的先给小模型，难的才给大模型" },
    ],
  },
]

const sec = (v: number) => formatDuration(v, 2)
const perSec = (v: number) => `每秒 ${v < 10 ? +v.toFixed(1) : Math.round(v)} 个`
const usd = (v: number) => `${formatCount(v, "")} 美元`

function works(k: number, id: string) {
  return id === ["stream", "apart", "shed", "route"][k]
}

function evaluate(x: number, c: Choices, open: number | null): CaseState {
  const reached = MILESTONES.map((_, k) => k).filter((k) => MILESTONES[k].at <= x * (1 + 1e-9))
  const focus = open ?? reached[reached.length - 1] ?? 0
  const pick = c[focus]
  const readouts: CaseReadout[] = []
  let note = ""
  let tone: CaseState["tone"] = "neutral"
  const inFlight = inFlightTheory(x)

  if (focus === 0) {
    const flying = { label: "同时在写的答案", sim: `${simulateInFlight(x).toFixed(1)} 个`, theory: `${inFlight.toFixed(1)} 个`, sub: "L = λT" }
    if (pick === "stream") {
      readouts.push({ label: "多久看到第一个字", value: sec(TTFT), sub: `写完还是 ${sec(ANSWER)}` }, flying)
      tone = "good"
      note = `第 ${TTFT} 秒就有字出来，之后边写边看。总时间没变，占着的连接也没少，变的只是等的感觉。代价：连接要开 ${Math.round(ANSWER)} 秒，中间的代理不能攒着不发，断在半截要能接着来。`
    } else if (pick === "short") {
      readouts.push({ label: "5 秒内写得完的", value: percent(dist.lognormal(OUT, OUT_CV).cdf((5 - TTFT) * SPEED), 1), sub: "其余全被掐掉" }, flying)
      tone = "bad"
      note = `5 秒只够写 ${(5 - TTFT) * SPEED} 个 token，绝大多数答案写到一半就被掐掉。重试也写不完，只是把额度又花了一遍。`
    } else if (pick === "whole") {
      readouts.push({ label: "多久看到第一个字", value: sec(ANSWER), sub: "写完才返回" }, flying)
      tone = "bad"
      note = `用户对着转圈等 ${Math.round(ANSWER)} 秒，多半会刷新再问一遍，于是又多一个在写的答案。`
    } else {
      readouts.push(flying)
      note = `普通接口 50 毫秒就回，这个要约 ${Math.round(ANSWER)} 秒：第一个字 ${TTFT} 秒，之后每秒写 ${SPEED} 个 token，一共 ${formatCount(OUT)} 个。`
    }
  } else if (focus === 1) {
    const threads = pick === "threads" ? MORE_THREADS : THREADS
    readouts.push({ label: "同时在写的答案", sim: `${Math.round(simulateInFlight(x))} 个`, theory: `${Math.round(inFlight)} 个`, sub: "L = λT" })
    if (pick === "apart") {
      readouts.push({ label: "网站的线程", value: `${BASE_THREADS} / ${THREADS}`, sub: "问答不占它的" })
      tone = "good"
      note = `问答搬出去，用异步连接：等模型的时候不占线程，挂着几百个也不要紧。它再慢、再挂，网站别的页面照常。代价：多一个服务要管，同时进行的数量要自己设上限。`
    } else {
      const need = BASE_THREADS + inFlight
      readouts.push({ label: "要用的线程", value: `${Math.round(need)} / ${threads}`, sub: `到${perSec((threads - BASE_THREADS) / ANSWER)}就用光`, color: undefined })
      tone = "bad"
      note =
        pick === "threads"
          ? `加了 ${MORE_THREADS - THREADS} 个线程，只多撑到${perSec((MORE_THREADS - BASE_THREADS) / ANSWER)}提问，到不了下一步。问答和别的接口还绑在一起，模型一变慢，全站照样一起停。`
          : `问答占住 ${Math.round(inFlight)} 个线程，加上别的接口的 ${BASE_THREADS} 个，超过了 ${THREADS}。登录、搜索这些 50 毫秒的请求也排不上队：一个新功能拖垮了全站。`
    }
  } else if (focus === 2) {
    const cap = capacity()
    if (pick === "retry") {
      const h = hammering(x)
      readouts.push({ label: "实际打过去的", value: perSec(h.tries), sub: `用户只问了${perSec(x)}` }, { label: "重试完还是失败", value: percent(h.fail), sub: "额度就这么多" })
      tone = "bad"
      note = `重试变不出额度：每秒最多还是 ${cap.toFixed(1)} 个答案，${percent(h.fail)} 的人照样失败，请求倒翻了 ${(h.tries / x).toFixed(1)} 倍。`
    } else if (pick === "queue") {
      const wait = ((x - cap) * 600) / cap
      readouts.push({ label: "十分钟后要排", value: sec(wait), sub: "还在变长" }, { label: "每秒多出来", value: perSec(x - cap) })
      tone = "bad"
      note = `进来的比额度多，队伍只会越来越长：十分钟后，新来的要先等 ${sec(wait)} 才轮到。队列不解决过载。`
    } else if (pick === "shed") {
      readouts.push({ label: "得到 AI 回答的", sim: percent(simulateLimiter(x)), theory: percent(limiterTheory(x)), sub: "其余的给搜索结果" }, { label: "最多排", value: sec(PATIENCE), sub: "排不上马上降级" })
      tone = x > cap * 2 ? "warn" : "good"
      note = `额度花得满满的，又没有人白等：排得上的有 AI 回答，排不上的马上看到搜索结果，和没有这个功能时一样。代价：忙的时候一部分人用不上，所以要尽早去申请更高的额度。`
    } else {
      readouts.push({ label: "每分钟要写", value: `${formatCount(x * 60 * OUT)} token`, sub: `额度 ${formatCount(OTPM)}` })
      tone = "bad"
      note = `先到顶的是每分钟的 token，不是请求次数。每秒 ${+x.toFixed(1)} 个提问，要写 ${formatCount(x * 60 * OUT)} 个 token，超过了额度。`
    }
  } else {
    const how = (pick ?? "big") as "big" | "short" | "route"
    const cost = monthly(x, how)
    readouts.push({ label: "每月花费", value: usd(cost), sub: `预算 ${usd(BUDGET)}` }, { label: "平均一个提问", value: `${((cost / perMonth(x)) * 100).toFixed(2)} 美分`, sub: `一个月 ${formatCount(perMonth(x), "个")}` })
    if (!pick) {
      tone = "bad"
      note = `全用大模型，一个答案 ${(answerCost(PRICE.big) * 100).toFixed(1)} 美分，听上去不多，乘上一个月的提问就是 ${usd(cost)}。`
    } else if (pick === "route") {
      tone = cost > BUDGET ? "bad" : "good"
      note = `${percent(SAVED)} 的提问用存好的答案，不花钱；剩下的 ${percent(EASY)} 给便宜二十倍的小模型。每月 ${usd(cost)}，在预算里。代价：要有一套题目来量小模型答得对不对，分错了，难题就得到一个差答案；存好的答案会过期。`
    } else {
      tone = "bad"
      note = pick === "big" ? `每月 ${usd(cost)}，是预算的 ${(cost / BUDGET).toFixed(1)} 倍。每多一个提问就多一份钱，不像服务器，买了就能一直用。` : `答案短一半，省的只是输出那部分，读进去的 ${formatCount(IN)} 个 token 一个没少：还要 ${usd(cost)}。`
    }
  }

  const apart = works(1, c[1] ?? "")
  const gate = works(2, c[2] ?? "")
  const routed = works(3, c[3] ?? "")
  const webLoad = Math.min(1, (BASE_THREADS + (apart ? 0 : inFlight)) / (c[1] === "threads" ? MORE_THREADS : THREADS))
  const otpm = focus === 3 ? OTPM_TOP : OTPM
  const bigShare = routed ? (1 - SAVED) * (1 - EASY) : 1
  const modelLoad = Math.min(1, (x * bigShare) / capacity(otpm))
  const stations: CaseState["stations"] = [
    [
      { kind: "client", label: "用户" },
      { kind: "server", label: "网站", load: webLoad, sub: `线程 ${percent(webLoad)}` },
      { kind: "server", label: "问答", dim: !apart, sub: gate ? `最多排 ${PATIENCE} 秒` : apart ? "异步" : "没拆开" },
      { kind: "server", label: routed ? "大模型" : "模型", load: modelLoad, sub: `额度 ${percent(modelLoad)}` },
    ],
  ]
  if (gate || routed) {
    // tried in this order: a saved answer, the small model, and the search results when nothing else will do
    const last = { kind: "db" as const, label: "搜索", sub: "兜底" }
    stations.push(routed ? [{ kind: "cache", label: "存好的", sub: percent(SAVED) }, { kind: "server", label: "小模型", sub: percent((1 - SAVED) * EASY) }, last] : [last])
  }
  return { stations, readouts, note, tone }
}

export const LLM_FEATURE: CaseDef = {
  title: "帮助中心加上「问一问」",
  hint: "拖高峰时每秒的提问数，到了撑不住的数字会停下来等你拍板。价格和限额取自公开价目，写字的速度和答案的长短是假设。",
  traffic: { label: "高峰时的提问", min: 0.5, max: 40, format: perSec },
  milestones: MILESTONES,
  works,
  evaluate,
  cost(k, id) {
    const costs: Record<string, string> = {
      "0:stream": "连接要开二十秒，断了要能接",
      "1:apart": "多一个服务，并发上限自己定",
      "2:shed": "忙时一部分人只有搜索结果",
      "3:route": "要量小模型答得对不对，存的答案会过期",
    }
    return costs[`${k}:${id}`] ?? ""
  },
}
