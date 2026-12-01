import { cacheTheory, formatCount, formatDuration, percent, simulateCache, zipf } from "@/lab"
import { deliveryTheory, simulateDelivery } from "@/widgets/async/delivery"
import { correlatedTheory, simulateCorrelated } from "@/widgets/estimation/CorrelatedLab"
import { YEAR_MINUTES, availability } from "@/widgets/estimation/slots"
import { DB_SERVICE, DB_WORKERS } from "@/widgets/method/bottleneck"
import { MEMORY_OP } from "@/widgets/method/counter"
import { requirementsTheory, simulateDay } from "@/widgets/method/requirements"

/*
 * 「审一份 AI 给的架构」: a ticketing design an assistant might write, claim by claim, and the check for each,
 * computed with the course's own models. Each check returns one line of reasoning and, where the course has a
 * simulation for it, the simulated value beside the theory.
 */

export interface Check {
  /** The numbers, in one or two sentences. */
  line: string
  sim?: string
  theory?: string
}

export interface Claim {
  text: string
  /** Whether the claim holds up. */
  holds: boolean
  check: () => Check
  lesson: { href: string; title: string }
}

const DAU = 2_000_000
const PER_USER = 20
const RUSH = 0.3

export const CLAIMS: Claim[] = [
  {
    text: "预计日活 200 万，每人每天约 20 次请求，平均每秒约 460 次；按每秒 500 次准备服务器即可。",
    holds: false,
    lesson: { href: "/learn/method/requirements", title: "从需求到约束" },
    check() {
      const s = { dau: DAU, views: PER_USER, push: RUSH }
      const th = requirementsTheory(s)
      const sim = simulateDay(s)
      return {
        line: `平均算得没错（${formatCount(th.avg, "次")}），可容量要按峰值：晚高峰约 ${formatCount(th.avg * 1.9, "次")}；开票那两分钟，三成的人同时涌进来，每秒约 ${formatCount(th.peak, "次")}，是 500 的 ${Math.round(th.peak / 500)} 倍。`,
        sim: formatCount(sim.peakMinute, "次/秒"),
        theory: formatCount(th.peak, "次/秒"),
      }
    },
  },
  {
    text: "库存扣减放在单个 Redis 实例上，可轻松支撑每秒 50 万次。",
    holds: false,
    lesson: { href: "/learn/method/api-and-data", title: "接口与数据模型" },
    check: () => ({ line: `Redis 用一个线程处理命令，一次约 ${formatDuration(MEMORY_OP)}，每秒约 ${formatCount(1 / MEMORY_OP, "次")}。每秒 50 万次是它的 ${Math.round(500_000 * MEMORY_OP * 100)}%：要拆成几个实例，或者先在入口限流。` }),
  },
  {
    text: "数据库采用一主三从、读写分离，解决抢票时的写入瓶颈。",
    holds: false,
    lesson: { href: "/learn/method/bottlenecks", title: "找瓶颈，做取舍" },
    check: () => {
      const cap = DB_WORKERS / DB_SERVICE
      const writes = 3000
      return { line: `从库只能分走读。抢票时每秒约 ${formatCount(writes, "笔")}下单全写在主库，一台主库每秒约 ${formatCount(cap, "次")}，利用率 ${percent(writes / cap)}，加几台从库都一样。写的瓶颈要靠分片或者把扣减挪出数据库。` }
    },
  },
  {
    text: "场次和座位信息放进 Redis 缓存，缓存 1000 个热门场次，命中率可达 99%。",
    holds: false,
    lesson: { href: "/learn/caching/hit-rate", title: "命中率与访问倾斜" },
    check() {
      const z = zipf(100_000, 0.8)
      const th = cacheTheory.lru(z, 1000).hitRate
      const sim = simulateCache({ keys: 100_000, skew: 0.8, size: 1000, policy: "lru", count: 200_000, popularity: z }).stats.hitRate
      return { line: `10 万个场次，热度按 Zipf（s = 0.8）。缓存最热的 1% 远不够 99%：LRU 只命中约 ${percent(th)}。要么缓存得多得多，要么接受数据库扛剩下的。`, sim: percent(sim), theory: percent(th) }
    },
  },
  {
    text: "订单库三副本部署在同一机房的三台服务器上，可用性达到 99.999%。",
    holds: false,
    lesson: { href: "/learn/estimation/correlated-failures", title: "相关故障吃掉冗余" },
    check() {
      const a = 0.999
      const beta = 0.1
      const th = correlatedTheory(3, a, beta)
      const sim = simulateCorrelated(a, beta)
      return {
        line: `每台 99.9%，假设彼此独立才有 99.9999999%。同一机房里断电、交换机、发布出错会让三台一起挂：一成的故障一起发生时，只剩 ${availability(1 - th.U)}，比 99.999% 差了一个 9。`,
        sim: availability(1 - sim.down[2] / YEAR_MINUTES),
        theory: availability(1 - th.U),
      }
    },
  },
  {
    text: "订单消息通过 Kafka 实现恰好一次投递，下游的发票、积分服务无需去重。",
    holds: false,
    lesson: { href: "/learn/async/delivery", title: "投递语义" },
    check() {
      const s = { mode: "after" as const, batch: 100, crash: 1e-4 }
      const sim = simulateDelivery(s)
      const th = deliveryTheory(s)
      return { line: `下游处理完、确认之前崩了，重启后会把这一批再处理一遍：每次崩溃平均重复半批。每批 100 条、每一步万分之一的崩溃概率，一百万条里约有 ${formatCount(th.duplicates, "条")}被处理两次。下游要按消息 ID 去重。`, sim: formatCount(sim.duplicates, "条"), theory: formatCount(th.duplicates, "条") }
    },
  },
  {
    text: "北京、广州两地双活，订单数据强一致同步复制，写入延迟低于 10 毫秒。",
    holds: false,
    lesson: { href: "/reference#latency", title: "延迟数量级" },
    check: () => ({ line: "同步复制要等对方确认，至少一个来回。北京到广州光纤约 2000 公里，光在光纤里每秒约 20 万公里：单程 10 毫秒，来回 20 毫秒，加上路由实际约 30–40 毫秒。10 毫秒以内做不到，除非放弃同步。" }),
  },
  {
    text: "订单表按用户 ID 哈希分成 16 片；用户查自己的订单只访问一个分片。",
    holds: true,
    lesson: { href: "/learn/storage/sharding", title: "分片" },
    check: () => ({ line: `站得住：同一个用户的订单在同一片，查自己的订单不用扇出。要是按订单 ID 分，就要问遍 16 片，每片有 1% 的时候慢，整个查询约 ${percent(1 - 0.99 ** 16)} 的时候慢。` }),
  },
  {
    text: "支付回调按订单号做幂等：同一个订单的回调重复到达，只处理第一次。",
    holds: true,
    lesson: { href: "/learn/async/idempotency", title: "幂等" },
    check: () => ({ line: "站得住：支付平台的回调是至少一次的，超时就会重发。按订单号去重，重复的回调不会让订单被确认两次、积分被加两次。" }),
  },
]
