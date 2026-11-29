export interface GlossaryEntry {
  term: string
  /** English name or what the abbreviation stands for. */
  en?: string
  /** One or two plain sentences. */
  text: string
  /** Lesson key ("queueing/utilization") where it is taught. */
  lesson?: string
}

/** Kept in rough learning order; the page filters it. */
export const GLOSSARY: GlossaryEntry[] = [
  { term: "延迟", en: "Latency", text: "一个请求从发出到拿到结果花的时间。说延迟时要讲清是平均、中位数还是 p99。", lesson: "request-life/anatomy" },
  { term: "往返时延", en: "Round-trip time, RTT", text: "一个数据包从这头到那头、再把回应带回来的时间。下限由距离和光速决定。", lesson: "request-life/anatomy" },
  { term: "握手", en: "Handshake", text: "正式发请求之前，双方为建立连接交换的几轮消息。TCP 要 1 次往返，TLS 1.3 再要 1 次。", lesson: "request-life/anatomy" },
  { term: "连接复用", en: "Connection reuse, keep-alive", text: "一条建好的连接留着给后面的请求用，省掉每次重新握手的往返。", lesson: "request-life/anatomy" },
  { term: "CDN", en: "Content delivery network", text: "分布在各地的缓存节点，把内容放到离用户近的地方，缩短往返距离。", lesson: "request-life/anatomy" },
  { term: "DNS", en: "Domain Name System", text: "把域名换成 IP 地址的系统。通常问一个离你近、有缓存的解析器，一次接入网往返就够。", lesson: "request-life/anatomy" },
  { term: "TLS", en: "Transport Layer Security", text: "HTTPS 下面的加密层。TLS 1.3 握手要 1 次往返，TLS 1.2 要 2 次。", lesson: "request-life/anatomy" },
  { term: "边缘节点", en: "Edge node, PoP", text: "放在用户附近的服务器：在近处做完握手，和源站之间保持长连接，能缓存的内容直接回答。", lesson: "request-life/anatomy" },
  { term: "延迟预算", en: "Latency budget", text: "把端到端的延迟目标分给一个请求要经过的每一步，看哪一步把预算用光了。", lesson: "request-life/latency-numbers" },
  { term: "N+1 查询", en: "N+1 queries", text: "先查出一个列表，再对每一项各查一次：一个请求变成 N+1 次顺序的往返。", lesson: "request-life/latency-numbers" },
  { term: "数量级", en: "Order of magnitude", text: "相差十倍算一个数量级。估算时先对准数量级，细节以后再说。", lesson: "request-life/latency-numbers" },
  { term: "百分位", en: "Percentile", text: "把所有请求的耗时从小到大排好，第 99% 位置上的那个值就是 p99：99% 的请求比它快。", lesson: "request-life/percentiles" },
  { term: "p99", en: "99th percentile", text: "第 99 百分位。每 100 个请求里最慢的那 1 个大约有多慢。常用来写 SLO。", lesson: "request-life/percentiles" },
  { term: "中位数", en: "Median, p50", text: "排在正中间的那个值，一半请求比它快。比平均值更不容易被少数极慢的请求带偏。", lesson: "request-life/percentiles" },
  { term: "p99.9", en: "99.9th percentile", text: "每一千个请求里最慢的那一个。要几万个样本才算得稳。", lesson: "request-life/percentiles" },
  { term: "尾延迟", en: "Tail latency", text: "延迟分布最慢的那一小截：p99、p99.9。量少，但每个用户都会撞上。", lesson: "request-life/percentiles" },
  { term: "扇出", en: "Fan-out", text: "处理一个请求时并行调用多个下游服务，要等最慢的那个回来才能回复。", lesson: "request-life/fan-out" },
  { term: "对冲请求", en: "Hedged request", text: "一个调用迟迟不回时，向另一个副本再发一份，谁先回来用谁。用一点额外负载换尾延迟。", lesson: "request-life/fan-out" },
  { term: "利用率", en: "Utilization, ρ", text: "服务器有多大比例的时间在干活。到达速率乘以平均服务时间：ρ = λS。", lesson: "queueing/utilization" },
  { term: "服务时间", en: "Service time, S", text: "服务器真正处理一个请求要用的时间，不含排队。", lesson: "queueing/utilization" },
  { term: "响应时间", en: "Response time, W", text: "请求在系统里待的总时间：排队时间加服务时间。", lesson: "queueing/utilization" },
  { term: "M/M/1", en: "M/M/1 queue", text: "最简单的排队模型：随机到达（泊松过程）、服务时间服从指数分布、一台服务器。平均响应时间 W = S / (1 − ρ)。", lesson: "queueing/utilization" },
  { term: "泊松到达", en: "Poisson arrivals", text: "大量互不相关的用户各自随机发请求时，到达的样子：平均速率固定，间隔忽长忽短。", lesson: "queueing/utilization" },
  { term: "余量", en: "Headroom", text: "平时故意不用满的那部分容量，留给流量波动、突发和故障时的转移。", lesson: "queueing/utilization" },
  { term: "利特尔定律", en: "Little's law", text: "系统里平均同时有多少个请求 = 到达速率 × 平均停留时间，L = λW。几乎对任何稳定的系统都成立。", lesson: "queueing/littles-law" },
  { term: "吞吐量", en: "Throughput", text: "单位时间里处理完的请求数，常用 QPS（每秒请求数）表示。", lesson: "queueing/littles-law" },
  { term: "在途请求", en: "In-flight requests, concurrency", text: "已经发出、还没有结果的请求。连接池、线程池的大小就是它的上限。", lesson: "queueing/littles-law" },
  { term: "级联故障", en: "Cascading failure", text: "一个下游变慢，上游在途的请求越积越多，线程和连接被占满，故障顺着调用链往上传。", lesson: "queueing/littles-law" },
  { term: "舱壁", en: "Bulkhead", text: "给每个依赖或每个租户单独的池子或并发上限，一个出问题，占不走所有人的资源。", lesson: "queueing/littles-law" },
  { term: "变异系数", en: "Coefficient of variation, C", text: "标准差除以平均值，衡量忽快忽慢的程度。固定时长是 0，指数分布是 1。", lesson: "queueing/variability" },
  { term: "M/G/1", en: "M/G/1 queue, Pollaczek–Khinchine formula", text: "随机到达、服务时间任意分布、一台服务器。平均排队时间 Wq = ρS/(1−ρ) · (1+C²)/2，服务时间越不稳定等得越久。", lesson: "queueing/variability" },
  { term: "队头阻塞", en: "Head-of-line blocking", text: "排在前面的一个慢请求，让后面所有本来很快的请求跟着等。", lesson: "queueing/variability" },
  { term: "资源池化", en: "Pooling", text: "几台机器共用一条队伍：谁先空下来谁接下一个，比各排各的等得少。", lesson: "queueing/pooling" },
  { term: "M/M/c", en: "M/M/c queue", text: "c 台服务器共用一条队，随机到达、指数分布的服务时间。", lesson: "queueing/pooling" },
  { term: "吵闹的邻居", en: "Noisy neighbour", text: "共用一个池子时，一个租户又慢又多的请求拖慢所有人。", lesson: "queueing/pooling" },
  { term: "Erlang C", en: "Erlang C formula", text: "M/M/c 模型里新来的请求需要排队的概率。电话交换机时代就用来算要配多少条线路。", lesson: "queueing/pooling" },
  { term: "QPS", en: "Queries per second", text: "每秒请求数。估算时先算平均，再乘一个高峰系数。", lesson: "estimation/back-of-envelope" },
  { term: "日活", en: "Daily active users, DAU", text: "一天里至少用过一次的用户数，估算请求量和存储量的起点。", lesson: "estimation/back-of-envelope" },
  { term: "高峰系数", en: "Peak factor", text: "高峰时段的流量是全天平均的几倍。普通业务 2–3 倍，活动可到 10 倍以上。", lesson: "estimation/back-of-envelope" },
  { term: "可用性", en: "Availability", text: "服务能正常响应的时间占总时间的比例，常写成几个 9：99.9%、99.99%。", lesson: "estimation/nines" },
  { term: "SLO", en: "Service level objective", text: "团队给自己定的服务目标，比如「99.9% 的请求在 300 ms 内成功返回」。", lesson: "estimation/nines" },
  { term: "SLA", en: "Service level agreement", text: "写进合同、对客户承诺的服务水平，达不到要赔偿。通常比内部 SLO 宽松。", lesson: "estimation/nines" },
  { term: "错误预算", en: "Error budget", text: "1 减去可用性目标：一段时间里允许失败的额度。用完之前可以冒险发布，用完就先修稳定性。", lesson: "estimation/nines" },
  { term: "SLI", en: "Service level indicator", text: "实际量出来的服务指标，比如成功请求占全部请求的比例。SLO 是给它定的目标。", lesson: "estimation/nines" },
  { term: "MTTR", en: "Mean time to recovery", text: "从出故障到恢复平均要多久，包括发现和回滚。缩短它通常是保住错误预算最便宜的办法。", lesson: "estimation/nines" },
  { term: "单点故障", en: "Single point of failure, SPOF", text: "坏了就会让整个系统不可用、又没有备份的那个部件。", lesson: "estimation/series-parallel" },
  { term: "冗余", en: "Redundancy", text: "多放几份同样的部件，坏一个还有别的顶上。只有在它们不会一起坏时才管用。", lesson: "estimation/series-parallel" },
  { term: "相关故障", en: "Correlated failure", text: "多个部件因为同一个原因一起坏：同一个机架断电、同一版有问题的代码、同一个过期的证书。", lesson: "estimation/correlated-failures" },
  { term: "故障域", en: "Failure domain", text: "会因为同一个原因一起出问题的一组东西：一台机器、一个机架、一个机房、一个地区。副本要跨故障域放。", lesson: "estimation/correlated-failures" },
  { term: "可用区", en: "Availability zone", text: "同一地区里供电、制冷和网络互相独立的机房。副本跨可用区放，能躲开机房级的故障。", lesson: "estimation/correlated-failures" },
  { term: "灰度发布", en: "Canary, staged rollout", text: "新版本先推给一小部分机器或用户，看没问题再推其余，把「一起坏」变成「先坏一个」。", lesson: "estimation/correlated-failures" },
  { term: "爆炸半径", en: "Blast radius", text: "一次故障或一次错误的发布最多能波及多少用户。灰度发布和分区部署都是为了把它缩小。", lesson: "estimation/correlated-failures" },
]
