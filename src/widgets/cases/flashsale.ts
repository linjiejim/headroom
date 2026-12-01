import { formatCount, formatDuration, percent, rng } from "@/lab"
import { ROW_LOCK, counterTheory, simulateCounter } from "@/widgets/method/counter"
import type { CaseDef, CaseReadout, CaseState, Choices } from "./CaseLab"

/*
 * A flash sale: ITEMS items, and from the second the sale opens, x purchase requests a second, from 100 up
 * to a million.
 *
 * - Read, then write (SELECT the stock, then UPDATE it to what was read minus one, GAP later): everyone who
 *   reads a value before the first of them has written it back buys the same unit. A value is committed,
 *   the next arrival reads it and writes it back GAP later, and all arrivals in between read it too:
 *   1 + λ·GAP sales per unit, ITEMS·(1 + λ·GAP) sold in all. Simulated request by request.
 * - A conditional UPDATE (… WHERE stock > 0) never oversells, but every request locks the one row for
 *   ROW_LOCK: the method chapter's hot-row model (M/D/1, a fluid backlog once over 500 a second).
 * - Split into SHARDS rows (each request picks one at random) or kept in an in-memory counter (atomic
 *   decrement, MEMORY_OPS a second), orders written to the database afterwards through a queue.
 * - At the entrance: a limiter that lets ADMIT requests a second through and answers the rest at once, or a
 *   queue that keeps everyone waiting in order while ADMIT a second are served.
 */

export const ITEMS = 1000
export const GAP = 0.01
export const SHARDS = 10
export const MEMORY_OPS = 100_000
export const ADMIT = 2000
export const APP_RPS = 1000
export const SALE = 10

/** Units sold when every request reads the stock, then writes back what it read minus one GAP later. */
export function simulateOversell(lambda: number, items = ITEMS, seed = 2) {
  const r = rng(seed)
  let stock = items
  let sold = 0
  const pending: [number, number][] = []
  let head = 0
  let t = 0
  for (let i = 0; i < items * 50 + 1000; i++) {
    t += -Math.log(1 - r()) / lambda
    while (head < pending.length && pending[head][0] <= t) stock = pending[head++][1]
    if (stock <= 0 && head === pending.length) break
    if (stock > 0) {
      sold++
      pending.push([t + GAP, stock - 1])
    }
  }
  return sold
}
export const oversellTheory = (lambda: number, items = ITEMS) => items * (1 + lambda * GAP)

/** Requests a second that reach the stock, and how the rest are answered. */
export function entrance(x: number, how: string | undefined) {
  if (how === "limit") return { admitted: Math.min(x, ADMIT), rejectedNow: Math.max(0, x - ADMIT) / x, waitForNothing: 0 }
  if (how === "queue") {
    // everyone who arrives during the sale waits in line; the line drains at ADMIT a second
    const line = x * SALE
    return { admitted: Math.min(x, ADMIT), rejectedNow: 0, waitForNothing: line / ADMIT }
  }
  return { admitted: x, rejectedNow: 0, waitForNothing: 0 }
}

export const MILESTONES = [
  {
    at: 100,
    title: "库存怎么扣",
    question: `${formatCount(ITEMS, "件")}商品，开抢后每秒 100 个下单请求。库存怎么扣？`,
    options: [
      { id: "rmw", label: "先 SELECT 查库存，大于 0 就 UPDATE 成查到的数减一" },
      { id: "cond", label: "一条语句：UPDATE … SET stock = stock − 1 WHERE stock > 0，看改了几行" },
    ],
  },
  {
    at: 2000,
    title: "那一行扛不住了",
    question: "条件更新不超卖，可每个请求都要锁住同一行 2 毫秒：一行每秒最多 500 次。怎么办？",
    options: [
      { id: "replicas", label: "加两台从库" },
      { id: "shards", label: `库存拆成 ${SHARDS} 行，每个请求随机扣其中一行` },
      { id: "memory", label: "库存放进内存里的计数器（比如 Redis），原子地减一；抢到的再排队写订单" },
    ],
  },
  {
    at: 100_000,
    title: "一秒涌进十万人",
    question: `只有 ${formatCount(ITEMS, "件")}，每秒却来了十万个请求。全放进来吗？`,
    options: [
      { id: "all", label: "全放进来，按需加机器" },
      { id: "queue", label: "所有人进一个排队队列，按先后处理" },
      { id: "limit", label: `入口限流：每秒只放 ${formatCount(ADMIT, "个")}进来，其余直接回「没抢到」` },
    ],
  },
]

const sec = (v: number) => formatDuration(v, 2)
const perSec = (v: number) => formatCount(v, "次/秒")

function works(k: number, id: string) {
  if (k === 0) return id === "cond"
  if (k === 1) return id !== "replicas"
  return id === "limit"
}

function evaluate(x: number, c: Choices, open: number | null): CaseState {
  const reached = MILESTONES.map((_, k) => k).filter((k) => MILESTONES[k].at <= x * (1 + 1e-9))
  const focus = open ?? reached[reached.length - 1] ?? 0
  const pick = c[focus]
  const readouts: CaseReadout[] = []
  let note = ""
  let tone: CaseState["tone"] = "neutral"
  const gate = entrance(x, c[2])
  const load = gate.admitted
  const store = c[1]
  const rowRate = store === "shards" ? load / SHARDS : load
  const stockRho = store === "memory" ? load / MEMORY_OPS : rowRate * ROW_LOCK
  const appServers = Math.max(1, Math.ceil(load / (APP_RPS * 0.7)))

  if (focus === 0) {
    if (pick === "rmw") {
      const sold = simulateOversell(x)
      readouts.push({ label: "卖出去的", sim: formatCount(sold, "件"), theory: formatCount(oversellTheory(x), "件"), sub: `库存只有 ${formatCount(ITEMS, "件")}` })
      readouts.push({ label: "读和写之间", value: sec(GAP), sub: `这段时间里平均又来 ${+(x * GAP).toFixed(2)} 个请求` })
      tone = "bad"
      note = `读和写之间隔了 ${sec(GAP)}，这段时间里来的请求读到的都是同一个数，写回去的也是同一个数：每一件平均卖给了 ${+(1 + x * GAP).toFixed(1)} 个人，一共卖出 ${formatCount(sold, "件")}。这就是超卖。`
    } else if (pick === "cond") {
      const s = { likes: x, mode: "row" as const, shards: 1, flush: 1 }
      readouts.push({ label: "卖出去的", value: formatCount(ITEMS, "件"), sub: "判断和扣减在同一条语句里" })
      readouts.push({ label: "下一单平均等", sim: sec(simulateCounter(s).time), theory: sec(counterTheory(s).time), sub: `那一行的利用率 ${percent(x * ROW_LOCK)}` })
      tone = "good"
      note = "「还有没有」和「减一」在同一条语句里，数据库锁住这一行一起做完：一件也不会多卖。代价：所有下单都要排队锁同一行。"
    } else {
      note = `开抢后每秒 ${formatCount(x, "个")}下单请求，抢 ${formatCount(ITEMS, "件")}。库存是同一行里的一个数。`
    }
  } else if (focus === 1) {
    if (store === "memory") {
      readouts.push({ label: "库存计数器的利用率", value: percent(stockRho), sub: `每秒约 ${formatCount(MEMORY_OPS, "次")}` })
      readouts.push({ label: "进订单队列的", value: formatCount(ITEMS, "笔"), sub: "抢到的才写订单" })
      tone = "good"
      note = "内存里的计数器每秒能减十万次，减到的才去排队写订单，数据库只写一千笔。代价：计数器和数据库是两份库存，要对账；计数器挂了，要从数据库恢复，抢到却没写成订单的要补偿。"
    } else {
      const s = { likes: load, mode: store === "shards" ? ("sharded" as const) : ("row" as const), shards: SHARDS, flush: 1 }
      readouts.push({ label: "下一单平均等（一分钟里）", sim: sec(simulateCounter(s).time), theory: sec(counterTheory(s).time), sub: `每行的利用率 ${percent(stockRho)}` })
      if (store === "shards") readouts.push({ label: "一共能扛", value: perSec(SHARDS / ROW_LOCK), sub: `${SHARDS} 行，每行 500` })
      if (store === "replicas") readouts.push({ label: "从库分走的", value: "0", sub: "扣库存是写，只能在主库" })
      if (store === "shards") {
        tone = "warn"
        note = `拆成 ${SHARDS} 行，每行只扛十分之一，一共能扛每秒 ${formatCount(SHARDS / ROW_LOCK, "次")}。代价在快抢完时：有的行先扣光了，扣到它的人被告知「售罄」，别的行其实还有货；要换一行再试，或者最后把剩下的并回一行。`
      } else {
        tone = "bad"
        note = store === "replicas" ? "从库只能分担读，扣库存是写，还是全压在主库那一行上：等待一点没变。" : `每秒 ${formatCount(load, "个")}请求排队锁同一行，一行每秒最多 500 次：越排越长，一分钟里平均要等 ${sec(counterTheory(s).time)}。`
      }
    }
  } else {
    readouts.push({ label: "放进来的请求", value: perSec(load), sub: `应用服务器 ${appServers} 台` })
    if (pick === "limit") {
      readouts.push({ label: "当场回「没抢到」", value: percent(gate.rejectedNow, 1), sub: "在入口，几乎不花钱" })
      readouts.push({ label: "多久抢完", value: sec(ITEMS / ADMIT), sub: `每秒放 ${formatCount(ADMIT, "个")}进来` })
      tone = "good"
      note = `一共只有 ${formatCount(ITEMS, "件")}，放 ${formatCount(ADMIT, "个/秒")}进来半秒就抢完了。其余 ${percent(gate.rejectedNow, 1)} 在入口当场回「没抢到」，不占应用服务器，也不碰库存。代价：靠运气，不完全按先后；要防刷，一个人只算一次。`
    } else if (pick === "queue") {
      readouts.push({ label: "最后一个人等多久才知道", value: sec(gate.waitForNothing), sub: `开抢 ${SALE} 秒来了 ${formatCount(x * SALE, "人")}` })
      tone = "bad"
      note = `开抢 ${SALE} 秒里来了 ${formatCount(x * SALE, "人")}，前 ${formatCount(ITEMS, "个")}就把货抢完了，剩下的人还在队里，按每秒 ${formatCount(ADMIT, "个")}往前挪：最后一个要等 ${sec(gate.waitForNothing)}，才被告知「已售罄」。排队对稀缺的东西没用。`
    } else if (pick === "all") {
      readouts.push({ label: "库存计数器", value: percent(stockRho), sub: "满了" })
      tone = "bad"
      note = `全放进来，要 ${appServers} 台应用服务器，只为了这几秒；库存计数器也到了顶。可一共只有 ${formatCount(ITEMS, "件")}：${percent(1 - ITEMS / (x * SALE), 1)} 的请求注定抢不到，让它们走完整条链路是白花钱。`
    } else {
      tone = "bad"
      note = `每秒 ${formatCount(x, "个")}请求，比库存计数器能扛的还多，可一共只有 ${formatCount(ITEMS, "件")}。`
    }
  }

  const stations: CaseState["stations"] = [
    [
      { kind: "client", label: "用户" },
      { kind: "server", label: "入口", dim: !c[2], sub: c[2] === "limit" ? `放 ${formatCount(ADMIT)}/秒` : c[2] === "queue" ? "排队" : "全放行" },
      { kind: "server", label: "应用", sub: `${appServers} 台` },
      store === "memory" ? { kind: "cache", label: "库存计数", load: stockRho, sub: percent(stockRho) } : { kind: "db", label: "库存", load: stockRho, sub: store === "shards" ? `${SHARDS} 行，每行 ${percent(stockRho)}` : `一行 ${percent(stockRho)}` },
    ],
  ]
  if (store === "memory") stations.push([{ kind: "queue", label: "订单队列" }, { kind: "db", label: "订单库", sub: `${formatCount(ITEMS, "笔")}` }])
  return { stations, readouts, note, tone }
}

export const FLASH_SALE: CaseDef = {
  title: "秒杀：一千件商品，越来越多的人来抢",
  hint: "拖开抢后每秒的下单请求，到了撑不住的数字会停下来等你拍板。一共 1000 件；一行库存每秒最多改 500 次。",
  traffic: { label: "每秒下单请求", min: 100, max: 1_000_000, format: perSec },
  milestones: MILESTONES,
  works,
  evaluate,
  cost(k, id) {
    const costs: Record<string, string> = {
      "0:cond": "所有下单排队锁同一行",
      "1:shards": "快抢完时会假售罄",
      "1:memory": "两份库存要对账，挂了要恢复",
      "2:limit": "靠运气不按先后，要防刷",
    }
    return costs[`${k}:${id}`] ?? ""
  },
}
