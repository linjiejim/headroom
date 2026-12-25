import { Calculator, Clock, Copy, Database, Hourglass, Inbox, Layers, LifeBuoy, Route, Ruler, Split, Workflow } from "lucide-react"
import { defineCurriculum, type Stage } from "jim-learn/kit/config"

export type { Chapter, Level, LessonMeta, LessonRef, Stage } from "jim-learn/kit/config"

/*
 * The whole course in one place: stages → chapters → lessons, in learning
 * order. A lesson's text lives in src/content/<chapter id>/<lesson slug>.mdx;
 * everything the site needs to list, link and search it lives here.
 * A lesson listed here without its .mdx yet shows as「编写中」.
 *
 * The lookups and paths (LESSONS, findLesson, lessonPath…) are jim-learn/kit's defineCurriculum.
 * vite.config.ts and the kit's scripts load this file in plain Node.
 */

export const STAGES: Stage[] = [
  {
    id: "intuition",
    title: "第一阶段 · 量化直觉",
    summary: "先学会算：一个请求的时间花在哪，队伍为什么会突然变长，一台机器够不够，几个 9 意味着什么。",
    chapters: [
      {
        id: "request-life",
        title: "一个请求的一生",
        summary: "从点下按钮到拿到结果，时间花在哪，为什么看 p99 不看平均。",
        icon: Route,
        terms: ["p99", "往返时间", "扇出", "尾延迟", "握手", "数量级"],
        lessons: [
          { slug: "anatomy", title: "请求经过的环节", summary: "DNS、握手、负载均衡、服务、缓存、数据库：画出一张时间瀑布，看清时间花在哪。", level: "入门", minutes: 10, keywords: ["request lifecycle", "RTT", "往返时延", "DNS", "TCP", "TLS", "握手", "连接复用", "keep-alive", "瀑布图", "waterfall", "CDN"] },
          { slug: "latency-numbers", title: "延迟的数量级", summary: "内存、SSD、机房内、跨大洲差的是几个数量级，它决定了哪些设计行得通。", level: "入门", minutes: 9, keywords: ["latency numbers", "延迟数字", "纳秒", "微秒", "毫秒", "光速", "光纤", "Jeff Dean", "数量级"] },
          { slug: "percentiles", title: "百分位：别只看平均", summary: "平均值会骗人：p50、p99、p99.9 各说明什么，慢请求为什么藏在尾巴里。", level: "基础", minutes: 10, keywords: ["percentile", "p99", "p50", "p999", "tail latency", "尾延迟", "长尾", "中位数", "平均延迟", "直方图", "CDF", "对数正态"] },
          { slug: "fan-out", title: "扇出放大尾延迟", summary: "一个页面并行调一百个后端，后端的 p99 就成了用户的常态。对冲请求怎么把它救回来。", level: "进阶", minutes: 11, keywords: ["fan-out", "扇出", "tail at scale", "hedged request", "对冲请求", "备份请求", "尾延迟放大", "并行调用", "scatter-gather"] },
        ],
      },
      {
        id: "queueing",
        title: "排队",
        summary: "系统变慢多半不是算得慢，是在排队。等多久，看有多忙、怎么排。",
        icon: Hourglass,
        terms: ["利用率", "利特尔定律", "M/M/1", "方差", "合并队列"],
        lessons: [
          { slug: "utilization", title: "利用率与等待：80% 那条线", summary: "利用率越逼近 100%，等待涨得越快：M/M/1 模型告诉你该留多少余量。", level: "基础", minutes: 12, keywords: ["utilization", "利用率", "M/M/1", "queueing theory", "排队论", "排队延迟", "容量规划", "capacity planning", "headroom", "余量", "泊松到达"] },
          { slug: "littles-law", title: "利特尔定律：在途请求有多少", summary: "L = λW：吞吐、延迟、在途数只要知道两个就能算出第三个；连接池和线程池该开多大。", level: "基础", minutes: 9, keywords: ["Little's law", "利特尔定律", "并发数", "in-flight", "在途请求", "连接池", "线程池", "吞吐量", "throughput", "concurrency"] },
          { slug: "variability", title: "服务时间的方差", summary: "平均一样快，忽快忽慢的那个排队更久：一个慢请求会堵住后面一整队。", level: "进阶", minutes: 11, keywords: ["variance", "方差", "变异系数", "coefficient of variation", "Pollaczek–Khinchine", "M/G/1", "队头阻塞", "head-of-line blocking", "慢查询"] },
          { slug: "pooling", title: "合并队列：一条队胜过各排各的", summary: "同样几台机器、同样的负载，共用一条队要等的时间少得多：资源池化的道理和代价。", level: "基础", minutes: 10, keywords: ["pooling", "资源池化", "M/M/c", "Erlang C", "多服务台", "共享队列", "shared queue", "work stealing", "隔离"] },
        ],
      },
      {
        id: "estimation",
        title: "估算与可用性",
        summary: "先估一估要不要上分布式；几个 9 能停多久，冗余什么时候不管用。",
        icon: Calculator,
        cover: "series-parallel",
        terms: ["几个 9", "错误预算", "日活", "冗余", "相关故障"],
        lessons: [
          { slug: "back-of-envelope", title: "估算：哪个数字先越过单机", summary: "从日活算到 QPS、存储和带宽，找出最先撑破一台机器的那个数，再决定要不要拆。", level: "入门", minutes: 11, keywords: ["back-of-the-envelope", "估算", "QPS", "DAU", "日活", "峰值", "peak", "存储量", "带宽", "容量规划", "单机上限"] },
          { slug: "nines", title: "几个 9：可用性与错误预算", summary: "99.9% 和 99.99% 差在哪：一年能停多久，错误预算怎么花在发布和实验上。", level: "入门", minutes: 9, keywords: ["availability", "可用性", "nines", "几个 9", "SLA", "SLO", "SLI", "错误预算", "error budget", "停机时间", "downtime"] },
          { slug: "series-parallel", title: "串联与并联", summary: "依赖越多越脆，副本越多越稳：可用性怎么相乘，冗余怎么补回来。", level: "基础", minutes: 10, keywords: ["serial", "parallel", "串联", "并联", "冗余", "redundancy", "副本", "单点故障", "SPOF", "依赖"] },
          { slug: "correlated-failures", title: "相关故障吃掉冗余", summary: "三个副本放在同一个机架、跑同一版代码，就不再是三次独立的机会。", level: "进阶", minutes: 10, keywords: ["correlated failure", "相关故障", "共因故障", "common-mode failure", "故障域", "failure domain", "爆炸半径", "blast radius", "可用区", "灰度发布"] },
        ],
      },
    ],
  },
  {
    id: "scale",
    title: "第二阶段 · 撑住更多流量和数据",
    summary: "一台机器不够之后：怎么分流量，怎么少算，怎么削峰，怎么把数据拆开。",
    chapters: [
      {
        id: "load-balancing",
        title: "负载均衡与水平扩展",
        summary: "把请求分给多台机器：前提是无状态，难点是分得匀、坏了能及时摘掉。",
        icon: Split,
        cover: "balancing",
        terms: ["无状态", "随机挑两台", "健康检查", "弹性伸缩", "冷启动"],
        lessons: [
          { slug: "stateless", title: "无状态与水平扩展", summary: "状态放在哪，决定了能不能随手加机器；会话粘滞省了事，也留下了隐患。", level: "入门", minutes: 10, keywords: ["stateless", "无状态", "horizontal scaling", "水平扩展", "垂直扩展", "scale up", "scale out", "session", "会话粘滞", "sticky session"] },
          { slug: "balancing", title: "均衡策略", summary: "轮询、随机、最少连接、随机挑两台：机器快慢不均时，谁的 p99 最好。", level: "基础", minutes: 12, keywords: ["load balancing", "负载均衡", "round robin", "轮询", "least connections", "最少连接", "power of two choices", "随机挑两台", "加权"] },
          { slug: "health-checks", title: "健康检查与摘除", summary: "多久能发现一台坏了，摘错了会怎样：探测间隔、阈值和抖动。", level: "基础", minutes: 10, keywords: ["health check", "健康检查", "摘除", "failover", "心跳", "heartbeat", "readiness", "liveness", "探针"] },
          { slug: "autoscaling", title: "弹性伸缩", summary: "扩容总是慢半拍：按什么指标扩、要提前多少、冷启动有什么坑。", level: "进阶", minutes: 10, keywords: ["autoscaling", "弹性伸缩", "扩容", "缩容", "冷启动", "cold start", "预热", "HPA"] },
        ],
      },
      {
        id: "caching",
        title: "缓存",
        summary: "少算少查：命中率从哪里来，数据怎么保持新鲜，缓存没了系统会不会跟着倒。",
        icon: Layers,
        terms: ["命中率", "雪崩", "LRU", "旁路缓存", "过期时间", "请求合并"],
        lessons: [
          { slug: "hit-rate", title: "命中率与访问倾斜", summary: "命中率从 99% 掉到 90%，后端流量变成 10 倍；缓存加大的收益为什么递减。", level: "基础", minutes: 11, keywords: ["cache hit rate", "命中率", "Zipf", "访问倾斜", "热点", "hot key", "工作集", "working set", "Redis", "Memcached"] },
          { slug: "eviction", title: "淘汰策略", summary: "满了先扔谁：LRU、LFU、TTL 各适合什么访问模式。", level: "基础", minutes: 10, keywords: ["eviction", "淘汰", "LRU", "LFU", "TTL", "过期", "缓存大小", "扫描污染"] },
          { slug: "invalidation", title: "失效与一致性", summary: "改了数据库，缓存怎么跟上：旁路缓存、先删还是先写、读到旧值的窗口有多宽。", level: "进阶", minutes: 12, keywords: ["cache invalidation", "缓存失效", "cache-aside", "旁路缓存", "write-through", "双写", "旧数据", "stale", "延迟双删"] },
          { slug: "stampede", title: "击穿、雪崩与冷启动", summary: "缓存是容量的一部分：清空之后后端被打穿、自己恢复不了；请求合并怎么救场。", level: "进阶", minutes: 12, keywords: ["cache stampede", "缓存击穿", "缓存雪崩", "thundering herd", "惊群", "请求合并", "request coalescing", "singleflight", "冷缓存", "预热"] },
        ],
      },
      {
        id: "async",
        title: "队列与异步",
        summary: "先记下来再慢慢做：能削峰，不能救过载；消息会丢，也会重。",
        icon: Inbox,
        terms: ["削峰", "幂等", "背压", "至少一次", "丢弃"],
        lessons: [
          { slug: "buffering", title: "削峰：队列吸收突发", summary: "短突发被队列吃掉，长突发把队列撑满：队列容量和突发时长的关系。", level: "基础", minutes: 10, keywords: ["message queue", "消息队列", "削峰", "burst", "突发", "缓冲", "buffer", "Kafka", "异步"] },
          { slug: "overload", title: "队列不解决过载", summary: "进来的比处理的多，队列只会一直长；超时之后做的都是白做。", level: "进阶", minutes: 11, keywords: ["overload", "过载", "backpressure", "背压", "load shedding", "丢弃", "goodput", "有效吞吐", "LIFO"] },
          { slug: "delivery", title: "投递语义", summary: "至多一次、至少一次、恰好一次：确认在什么时候发，决定了消息是丢还是重。", level: "基础", minutes: 10, keywords: ["delivery semantics", "at-least-once", "at-most-once", "exactly-once", "投递语义", "ack", "确认", "重复消息", "消费位点"] },
          { slug: "idempotency", title: "幂等", summary: "同一个请求做一遍和做两遍结果一样：幂等键和去重窗口。", level: "基础", minutes: 9, keywords: ["idempotency", "幂等", "幂等键", "idempotency key", "去重", "deduplication", "重复扣款"] },
        ],
      },
      {
        id: "storage",
        title: "存储扩展",
        summary: "一台机器装不下、读不过来时，索引、副本、分片各解决什么。",
        icon: Database,
        cover: "consistent-hashing",
        terms: ["分片", "索引", "只读副本", "复制延迟", "一致性哈希"],
        lessons: [
          { slug: "indexes", title: "索引", summary: "从扫全表到查三层树：索引让读快了多少，又让写慢了多少。", level: "入门", minutes: 10, keywords: ["index", "索引", "B-tree", "B 树", "全表扫描", "LSM", "写放大", "覆盖索引"] },
          { slug: "isolation", title: "隔离级别", summary: "两个事务同时跑会读到什么：丢失更新、写偏斜，每个级别挡住哪些，又要付什么。", level: "进阶", minutes: 10, keywords: ["isolation level", "隔离级别", "事务", "transaction", "丢失更新", "lost update", "写偏斜", "write skew", "快照隔离", "snapshot isolation", "可串行化", "serializable", "读已提交", "可重复读", "MVCC", "FOR UPDATE"] },
          { slug: "read-replicas", title: "读写分离与复制延迟", summary: "从库分担读流量，代价是可能读到刚才的旧值：「读己之写」怎么保证。", level: "基础", minutes: 11, keywords: ["read replica", "读写分离", "从库", "复制延迟", "replication lag", "read-your-writes", "读己之写"] },
          { slug: "sharding", title: "分片", summary: "按什么切：范围分片、哈希分片，以及热点分片和跨分片查询的代价。", level: "进阶", minutes: 12, keywords: ["sharding", "分片", "partitioning", "分区", "hot shard", "热点", "shard key", "分片键", "跨分片查询"] },
          { slug: "consistent-hashing", title: "一致性哈希", summary: "加一台机器，取模要搬走几乎所有键，哈希环只搬一小份；虚拟节点让负载更匀。", level: "进阶", minutes: 11, keywords: ["consistent hashing", "一致性哈希", "哈希环", "virtual node", "虚拟节点", "rebalancing", "数据迁移", "取模"] },
        ],
      },
    ],
  },
  {
    id: "failure",
    title: "第三阶段 · 出错是常态",
    summary: "网络会断、机器会挂、时钟会错：怎么让系统带着故障继续工作，又不把自己打垮。",
    chapters: [
      {
        id: "resilience",
        title: "韧性",
        summary: "超时、重试、限流、熔断：每一招都能救命，用错了都会放大故障。",
        icon: LifeBuoy,
        cover: "circuit-breakers",
        terms: ["熔断", "重试", "超时", "限流", "抖动", "重试风暴"],
        lessons: [
          { slug: "timeouts", title: "超时", summary: "等多久才放弃：从延迟分布定超时，多层调用怎么分超时预算。", level: "基础", minutes: 10, keywords: ["timeout", "超时", "deadline", "超时预算", "级联超时", "cascading failure"] },
          { slug: "retries", title: "重试、退避与抖动", summary: "重试把负载乘了上去：指数退避、随机抖动和重试预算各管什么。", level: "进阶", minutes: 12, keywords: ["retry", "重试", "exponential backoff", "指数退避", "jitter", "抖动", "retry budget", "重试预算"] },
          { slug: "rate-limiting", title: "限流", summary: "固定窗口在边界上放过两倍流量，令牌桶在突发和均速之间取舍。", level: "基础", minutes: 11, keywords: ["rate limiting", "限流", "token bucket", "令牌桶", "leaky bucket", "漏桶", "sliding window", "滑动窗口", "429"] },
          { slug: "circuit-breakers", title: "熔断与降级", summary: "下游已经倒了就别再敲门：熔断器的三种状态，降级时给用户什么。", level: "基础", minutes: 10, keywords: ["circuit breaker", "熔断", "降级", "degradation", "fallback", "half-open", "半开"] },
          { slug: "metastability", title: "重试风暴与亚稳态", summary: "触发原因消失了，系统却站不起来：亚稳态故障是怎么自己维持下去的。", level: "进阶", minutes: 12, keywords: ["metastable failure", "亚稳态", "retry storm", "重试风暴", "雪崩", "congestion collapse", "拥塞崩溃"] },
        ],
      },
      {
        id: "replication",
        title: "复制与一致性",
        summary: "数据存多份：同步还是异步，读几份写几份，网络断了是答还是不答。",
        icon: Copy,
        cover: "quorums",
        terms: ["法定人数", "CAP", "主从", "最终一致", "故障切换"],
        lessons: [
          { slug: "leader-follower", title: "主从复制与故障切换", summary: "同步复制慢但不丢，异步复制快，切换时却可能丢掉最后几秒的数据。", level: "基础", minutes: 11, keywords: ["replication", "主从复制", "leader", "follower", "同步复制", "异步复制", "半同步", "failover", "故障切换", "RPO"] },
          { slug: "quorums", title: "法定人数", summary: "N 份副本、写 W 份、读 R 份：R + W > N 才保证读得到最新值。", level: "进阶", minutes: 12, keywords: ["quorum", "法定人数", "NWR", "Dynamo", "Cassandra", "副本", "sloppy quorum"] },
          { slug: "consistency-models", title: "一致性模型", summary: "线性一致、读己之写、单调读、最终一致：每升一档要付多少延迟。", level: "进阶", minutes: 12, keywords: ["consistency model", "一致性模型", "linearizability", "线性一致性", "eventual consistency", "最终一致", "causal consistency", "因果一致", "单调读"] },
          { slug: "cap", title: "CAP 与 PACELC", summary: "CAP 只在网络分区时让你二选一；平时的取舍是拿延迟换一致。", level: "进阶", minutes: 11, keywords: ["CAP", "PACELC", "partition", "网络分区", "可用性", "一致性", "CP", "AP"] },
        ],
      },
      {
        id: "consensus",
        title: "时间与共识",
        summary: "没有可信的全局时钟，多台机器怎么就「谁是主」和「先后顺序」达成一致。",
        icon: Clock,
        cover: "raft",
        terms: ["Raft", "脑裂", "租约", "时钟漂移", "两阶段提交"],
        lessons: [
          { slug: "clocks", title: "时钟不可信", summary: "时钟会漂也会跳：按时间戳定先后会丢数据，逻辑时钟怎么帮忙。", level: "进阶", minutes: 11, keywords: ["clock", "时钟", "clock skew", "时钟漂移", "NTP", "last write wins", "Lamport", "逻辑时钟", "向量时钟", "TrueTime"] },
          { slug: "split-brain", title: "脑裂与租约", summary: "两台都以为自己是主：租约、多数派和防护令牌怎么防。", level: "进阶", minutes: 11, keywords: ["split brain", "脑裂", "lease", "租约", "fencing token", "防护令牌", "多数派", "分布式锁"] },
          { slug: "raft", title: "Raft 的直觉", summary: "选主、复制日志、多数确认：为什么 5 台机器能容忍 2 台挂掉。", level: "进阶", minutes: 13, keywords: ["Raft", "consensus", "共识", "leader election", "选主", "日志复制", "Paxos", "etcd", "多数派"] },
          { slug: "transactions", title: "分布式事务", summary: "两阶段提交为什么会卡住；Saga 和发件箱模式用补偿换可用。", level: "进阶", minutes: 12, keywords: ["distributed transaction", "分布式事务", "2PC", "两阶段提交", "Saga", "outbox", "发件箱", "补偿事务"] },
        ],
      },
    ],
  },
  {
    id: "systems",
    title: "第四阶段 · 把零件拼成系统",
    summary: "从需求到架构：先估算，再找瓶颈，再取舍。用几个经典系统完整走一遍。",
    chapters: [
      {
        id: "method",
        title: "设计方法",
        summary: "拍板有顺序：需求、估算、接口、数据、瓶颈、取舍，再看花多少钱。",
        icon: Ruler,
        cover: "bottlenecks",
        terms: ["瓶颈", "取舍", "估算", "接口", "可观测", "成本"],
        lessons: [
          { slug: "requirements", title: "从需求到约束", summary: "功能需求之外，把规模、延迟、可用性和一致性写成数字。", level: "入门", minutes: 10, keywords: ["requirements", "需求", "非功能需求", "约束", "SLO", "规模"] },
          { slug: "api-and-data", title: "接口与数据模型", summary: "先定接口和数据怎么存：访问模式决定选什么存储。", level: "基础", minutes: 11, keywords: ["API", "接口", "data model", "数据模型", "access pattern", "访问模式", "SQL", "NoSQL"] },
          { slug: "bottlenecks", title: "找瓶颈，做取舍", summary: "每个方案都有代价：把瓶颈逐个移开，并记下换掉了什么。", level: "基础", minutes: 11, keywords: ["bottleneck", "瓶颈", "trade-off", "取舍", "架构决策", "ADR"] },
          { slug: "observability", title: "可观测性", summary: "指标、日志、链路追踪：怎么在用户发现之前知道出事了。", level: "基础", minutes: 10, keywords: ["observability", "可观测性", "metrics", "指标", "logs", "tracing", "链路追踪", "RED", "USE", "告警"] },
          { slug: "cost", title: "成本", summary: "一个请求多少钱：算力、存储、流量，以及多一个 9 要多花多少。", level: "基础", minutes: 9, keywords: ["cost", "成本", "云成本", "带宽费用", "storage cost", "预留", "按量"] },
        ],
      },
      {
        id: "cases",
        title: "案例推演",
        summary: "同一个系统随流量逐步长大：每一步你来拍板，再看它的后果。",
        icon: Workflow,
        cover: "news-feed",
        terms: ["短链接", "信息流", "聊天", "秒杀", "接大模型", "审 AI 的方案"],
        lessons: [
          { slug: "url-shortener", title: "短链接", summary: "读远多于写：ID 生成、缓存和跳转，从一台机器长到每秒十万次。", level: "基础", minutes: 13, keywords: ["URL shortener", "短链接", "ID 生成", "base62", "重定向", "缓存", "雪花算法"] },
          { slug: "news-feed", title: "信息流", summary: "写时推还是读时拉：大 V 发一条，几千万粉丝怎么收到。", level: "进阶", minutes: 14, keywords: ["news feed", "信息流", "fan-out on write", "推模式", "拉模式", "timeline", "大 V"] },
          { slug: "chat", title: "聊天", summary: "长连接、消息顺序和离线投递：在线的人即时收到，离线的人一条不丢。", level: "进阶", minutes: 14, keywords: ["chat", "聊天", "IM", "WebSocket", "长连接", "消息顺序", "离线消息", "已读回执"] },
          { slug: "flash-sale", title: "秒杀", summary: "一秒涌进百万人抢一千件：限流、排队、库存扣减和防超卖。", level: "进阶", minutes: 14, keywords: ["flash sale", "秒杀", "库存", "超卖", "热点行", "限流", "排队"] },
          { slug: "llm-feature", title: "给系统接上大模型", summary: "一次调用从几十毫秒变成二十多秒：并发、流式输出、限额、降级和账单，一步步拍板。", level: "进阶", minutes: 13, keywords: ["LLM", "大模型", "AI 功能", "流式输出", "streaming", "SSE", "token", "限额", "rate limit", "429", "降级", "模型路由", "推理费用"] },
          { slug: "review-ai-design", title: "审一份 AI 给的架构", summary: "拿一份看起来很全的方案，用这门课的工具逐条核对：数字对不对，代价写没写。", level: "进阶", minutes: 12, keywords: ["AI", "LLM", "架构评审", "design review", "方案评审", "检查清单"] },
        ],
      },
    ],
  },
]

export const curriculum = defineCurriculum(STAGES)

export const { CHAPTERS, LESSONS, findLesson, findChapter, lessonPath, chapterPath } = curriculum
