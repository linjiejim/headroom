/*
 * The reference page's sections (src/reference/reference.mdx): their anchors, names and the words ⌘K
 * matches. Kept apart from the page so the sidebar's palette doesn't pull in the page and KaTeX.
 * Ids are URLs (/reference#<id>): don't rename one that has shipped.
 */
export interface ReferenceSection {
  id: string
  title: string
  keywords: string[]
}

export const REFERENCE_SECTIONS: ReferenceSection[] = [
  { id: "latency", title: "延迟数量级", keywords: ["latency numbers", "延迟数字", "纳秒", "微秒", "毫秒", "内存", "SSD", "机房", "跨洲", "RTT"] },
  { id: "nines", title: "几个 9 与停机时间", keywords: ["availability", "可用性", "nines", "SLA", "SLO", "停机时间", "downtime", "错误预算"] },
  { id: "estimation", title: "估算常用数", keywords: ["back-of-the-envelope", "估算", "QPS", "一天多少秒", "2 的幂", "KB", "MB", "GB", "TB"] },
  { id: "single-machine", title: "一台机器大概能做多少", keywords: ["单机", "capacity", "容量", "数据库写入", "网卡", "带宽", "连接数"] },
  { id: "formulas", title: "常用公式", keywords: ["formula", "公式", "利特尔定律", "Little's law", "M/M/1", "Erlang C", "串联", "并联", "扇出", "尾延迟"] },
  { id: "scaling", title: "负载均衡与扩容", keywords: ["load balancing", "负载均衡", "轮询", "最少连接", "power of two choices", "健康检查", "health check", "弹性伸缩", "autoscaling", "粘滞会话"] },
  { id: "caching", title: "缓存", keywords: ["cache", "缓存", "命中率", "hit rate", "LRU", "LFU", "TTL", "Zipf", "缓存击穿", "缓存雪崩", "旁路缓存"] },
  { id: "queues", title: "队列与异步", keywords: ["queue", "消息队列", "削峰", "积压", "backlog", "过载", "goodput", "背压", "at-least-once", "幂等", "去重窗口"] },
  { id: "storage", title: "存储扩展", keywords: ["index", "索引", "B+ 树", "B-tree", "读写分离", "read replica", "分片", "sharding", "一致性哈希", "consistent hashing", "虚拟节点"] },
  { id: "resilience", title: "韧性", keywords: ["timeout", "超时", "retry", "重试", "退避", "抖动", "rate limiting", "限流", "令牌桶", "熔断", "circuit breaker", "亚稳态", "metastable"] },
  { id: "replication", title: "复制与一致性", keywords: ["replication", "复制", "主从", "同步复制", "异步复制", "quorum", "法定人数", "NWR", "一致性模型", "线性一致", "CAP", "PACELC"] },
  { id: "consensus", title: "时间与共识", keywords: ["clock", "时钟", "Lamport", "lease", "租约", "fencing", "防护令牌", "Raft", "多数派", "2PC", "两阶段提交", "Saga"] },
  { id: "method", title: "设计方法", keywords: ["requirements", "需求", "峰值", "热点行", "hot row", "瓶颈", "bottleneck", "燃烧率", "burn rate", "告警", "RED", "USE", "成本", "cost", "预留", "可用区"] },
  { id: "cases", title: "案例推演", keywords: ["URL shortener", "短链接", "生日问题", "news feed", "信息流", "写时推", "读时拉", "大 V", "chat", "聊天", "长连接", "序号", "flash sale", "秒杀", "超卖", "限流"] },
]

export const referencePath = (id?: string) => (id ? `/reference#${id}` : "/reference")
