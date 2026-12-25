# 课程编写规范

一节课 = 一个 MDX 文件 + 它用到的交互组件。读者是没接触过大流量的工程师、学生和产品：零基础要能跟上，有经验的人回来查时要能快速扫到重点。

先读示范课，照着它的结构和语气写：

- `src/content/queueing/utilization.mdx` + `src/widgets/queueing/UtilizationLab.tsx`（排队动画用的 `QueueScene.tsx` 也在那个目录）

## 这门课站在哪

- **空地**：面试八股和真实线上事故之间。不背方案，讲**为什么要它、什么时候需要、代价是什么**。
- **招牌**：一节课、一个小模型、一条规律。仿真值旁边列出理论值：公式看得见，数值是真算的。
- **不写具体代码，不绑定云厂商。** 产品名（Redis、Kafka、PostgreSQL）可以当例子出现，结论不能依赖某一家。
- **不做自由拖拽的架构沙盘。** 每个实验只讲一件事，两三个滑块就能看到规律。

## 文件放哪

| 内容 | 位置 |
| --- | --- |
| 课程正文 | `src/content/<章 id>/<课 slug>.mdx` |
| 这一章的交互组件 | `src/widgets/<章 id>/<组件名>.tsx`，一个组件一个文件，具名导出 |
| 课程目录（标题、摘要、难度、时长、关键词） | `src/curriculum/curriculum.ts`，标题和 slug 已定，不要改 |
| 交互工具包 | `src/lab/`，从 `@/lab` 统一导入 |
| 章节页的示意图 | `src/art/<章 id>.tsx`，一章一个文件，见下文「示意图」 |
| 术语 | `src/site/glossary-data.ts`，`lesson` 填讲它的那一课 |
| 速查页 | `src/reference/reference.mdx` |

标题、难度、时长由页面从 `curriculum.ts` 读出来显示，**MDX 里不要再写一级标题和 frontmatter**。`curriculum.ts` 里列了、还没写正文的课，页面上显示「编写中」，不进搜索。

外壳、课程页、实验外框和图表、设计系统组件都在 [jim-learn/kit](https://github.com/linjiejim/jim-learn/blob/main/docs/kit.md) 里，各门课共用，不在本仓库。缺什么零件，先在自己章节的 `widgets` 目录里做一个；要改公共部分，到 jim-learn 改，各门课一起升级。

## 一节课的合同

- **正文 550–850 个汉字，最多 960**（`src/tests/length.test.ts` 会查）。口径是去掉 `Quiz`、`Guess`、`Predict`、`Deeper` 之后剩下的全部汉字，表格和小结都算。讲协议的课（Raft、分布式事务）可以靠近上限，其余的往 700 收。
- **一个意思只说一遍。** 实验、小测、片子已经说过的，正文不再说；表格里有的，不再用一段话念一遍；实验后面只留点破的那两三句。
- **删字不能删掉让说法成立的条件。** 一句话要靠一长串限定才对，就整句删掉，别只删限定。
- 时长对得上 `curriculum.ts` 里的 `minutes`，算法见下文「时长怎么算」。
- 至少 **1 个 `<Lab>` 实验**，核心规律必须能动手调，数值由模型真算。
- 至少 **2 道 `<Quiz>`**，最后一节是 `## 小结`。
- **结果值得猜的地方，先让人猜再揭晓**：在实验前放一个 `<Guess>`（猜一个数）或 `<Predict>`（猜一个选项）。
- **每个方案都讲代价和失效方式**：它花什么（钱、延迟、复杂度），什么情况下不灵，坏的时候是什么样子。
- **可扫读**：有经验的人只看小标题、表格、公式和小结就能复习，所以关键结论进表格和小结，不埋在长段落里。

```mdx
import { SomethingLab } from "@/widgets/<章 id>/SomethingLab"

开头一段：这节课解决什么问题，为什么值得学。不寒暄。

## 第一个概念

先给画面和直觉，再给公式。每个公式后面跟一个带真实数字的算例。

<Guess question="…" min={1} max={10} answer={5} explain="…" />

<SomethingLab />

实验之后用两三句话点破「刚才看到了什么」。

<Quiz question="…" options={["…", "…", "…"]} answer={1} explain="…" />

## 代价和失效方式

## 小结

- 三到五条，每条一句话。
```

### 小测：错误选项要是真实的误解

小测考的是会不会拍板，不是会不会背。错误选项从真实的误解里来，读者选错时要能认出「我原来就是这么想的」。常见的误解：

- 背方案，不会拍板（「加缓存」「上消息队列」当成万能答案）；
- 估算算完，不改变任何决定；
- 只看平均延迟；
- 以为延迟和流量成正比；
- 把 CAP 当三选二，给数据库贴 CP / AP 标签；
- 以为加队列能解决过载；
- 以为缓存只有好处（空缓存时后端被打穿，自己恢复不了）；
- 以为重试无害；
- 以为副本越多越可靠，不管它们会不会一起坏。

`explain` 写清为什么，带数字的给出算式。

### 时长怎么算

`curriculum.ts` 里的 `minutes` 不手填：改完内容跑 `npm run minutes -- --write`，算出来写回目录，`src/tests/length.test.ts` 会查两边一致。

> 分钟 = 片长 + 要读的字 ÷ 260 + 每个实验 2 分钟（案例的实验 5 分钟），四舍五入

要读的字是正文、表格和题目（连选项和解释），标题和折起来的 `Deeper` 不算。260 的出处、为什么这么定，在 `scripts/minutes.ts` 开头。Descent 用同一套算法。

### 核对来源

写之前对照可靠来源核对概念和数字，用自己的话写，不抄原文：

- Martin Kleppmann《Designing Data-Intensive Applications》第 2 版（2026，中文译本 <https://ddia.vonng.com/>）
- Roberto Vitillo《Understanding Distributed Systems》
- Google《Site Reliability Engineering》
- MIT 6.5840 分布式系统课程
- AWS Builders' Library、Marc Brooker 的博客（brooker.co.za）
- Jeff Dean「The Tail at Scale」、Hello Interview

拿不准的数值不要写。经验值（「普通业务高峰是平均的 2–3 倍」）要写明是经验值，给范围不给假精确。

### 语气和格式

- 直接、口语化、短句。不用「让我们」「首先……其次……」「值得注意的是」这类套话，不用感叹号。
- 术语第一次出现时加粗并给一句解释，之后保持同一个叫法。英文缩写第一次出现时给中文。
- 中文和英文、数字之间加空格；数字和单位之间加空格：`100 ms`、`10 Gbps`、`2.5 TB`；百分号不加：`80%`。大数用「万」「亿」：每秒 1.2 万次。
- 用全角中文标点，引号用「」。
- 不用 emoji。

### MDX 里能直接用的组件

| 组件 | 用途 |
| --- | --- |
| `<Note title="…">` | 补充知识、类比、为什么是这样 |
| `<Tip title="…">` | 经验值、口算窍门 |
| `<Warn title="…">` | 常见错误、事故里的坑 |
| `<Figure caption="…">` | 静态插图（里面放一个 `<FlowMap>` 或 `<Plot>`） |
| `<Quiz question options answer explain />` | 单选题，`answer` 是正确选项的下标（从 0 起）；答错可以重试，答对才显示解释 |
| `<Guess question min max step? log? unit? format? initial? answer explain />` | 先猜一个数：拖滑块、点「揭晓答案」，再显示答案、差距和解释 |
| `<Predict question options answer explain />` | 先猜一个选项：选了就揭晓，不论对错都给解释 |

公式用 KaTeX：行内 `$W = S/(1-\rho)$`，独立成行用 `$$ … $$`（`$$` 各占一行）。表格用 GFM 语法。课程里要链到速查页的某一节时写 `[延迟数量级](/reference#latency)`。

MDX 的坑：

- 正文里的 `{`、`}`、`<` 会被当成代码。要写这些字符时用行内代码或公式，或者写成 `{"<"}`。「小于 5 ms」比「< 5 ms」安全。
- 公式里的花括号没问题（`$W_{99}$` 可以）。
- 组件标签的开闭要各占一行，标签不要缩进。组件属性里的字符串用 `"…"`，里面不要再出现英文双引号，中文引号用「」。
- 表格单元格里不要用竖线。

## 交互组件怎么写

组件是普通的 React 函数组件（TypeScript），状态用 `useState`，全部零件从 `@/lab` 导入。

好的交互组件：

- **一个组件讲一件事。** 两三个滑块，一拖就能看到这节课的核心规律。
- **模型是真的。** 数值由公式或仿真算出来，不是摆拍的动画。读数要和正文里的公式对得上。能仿真的地方，**仿真值和理论值并排**（`<VsReadout>`），对不齐时用 `<LabNote>` 说清为什么（样本不够、模型假设不成立）。
- **可复现。** 随机数一律用 `rng(seed)`，不用 `Math.random()`。同一个设置每次打开都是同一组数。
- **初始值就有看头**，而且是现实里常见的取值。范围覆盖「太小、合适、太大」，让人能拖到出问题的地方。
- **用 `<LabNote>` 把当前状态说成人话**，超限时换 `tone="warn"` 或 `"bad"`（「利用率 95%：响应时间是处理时间的 20 倍」）。
- 任何滑块拖到两端、任何开关拨到任何位置，都不能出现 `NaN`、`undefined`、除以零或图形飞出画面。利用率到 100% 以上时理论值是 `Infinity`，要显示成「无穷大」或「队伍无限变长」，不能显示成乱码。
- 仿真要快：滑块每动一下都会重算，一次控制在 20 ms 以内（单队列 10 万个请求约 15 ms）。只算一次的东西（曲线上的仿真点）放在模块级缓存里。重的计算放 `React.useMemo`。

### 外框

| 零件 | 说明 |
| --- | --- |
| `<Lab title hint? onReset? actions?>` | 外框。`title` 是名词短语；`hint` 一句话告诉人拖什么、看什么；给了 `onReset` 就有「恢复初始值」按钮 |
| `<LabStage>` | 放图的区域（下沉底色）。`plain` 去掉底色 |
| `<LabControls columns={1\|2\|3}>` | 控件网格 |
| `<LabReadouts>` + `<Readout label value color? sub?>` | 一排实时读数。`value` 传格式化好的字符串 |
| `<VsReadout label sim theory color? note?>` | 仿真值和理论值并排，放在 `<LabReadouts>` 里 |
| `<LabNote tone="neutral\|good\|warn\|bad">` | 一句随状态变化的解释 |

`<Lab>` 的各部分之间自动有分隔线。不要在里面再套带边框的卡片。

### 控件

| 零件 | 说明 |
| --- | --- |
| `<SliderField label value onChange min max step? unit? log? color? format?>` | 主力控件。`log` 用于跨数量级的量（QPS、日活、延迟）；`unit` 是 `s`、`B`、`bps` 时自动加 SI 前缀（`0.1` + `s` 显示成 `100 ms`）；`format` 自定义显示 |
| `<SwitchField label checked onChange hint?>` | 开关 |
| `<ControlField label>` 里放 `<Segmented value onValueChange options={[{value, label}]} />` | 2–4 个互斥模式（各排各的 / 一条队） |
| `<ControlField label>` 里放 `<Select options value onValueChange />` | 5–8 个选项 |
| `<ControlField label>` 里放 `<Button onClick>` | 触发一次动作（「清空缓存」「剪断网络」）。按钮文字是动词加对象 |
| `<PlayButton playback={playback} />` | 放进 `<Lab actions>`，配合 `usePlayback()` |

**滑条要起作用。** 拖到两端，实验里的字、曲线或柱子至少有一处要变，不然学的人只会觉得坏了。暂时不起作用的（选的模式用不上它、要先拍板才能往下走），设成 `disabled`，旁边写一句为什么（限流的「桶的大小」、案例推演开头的滑杆）。只在一段范围里起作用的，出了那段也要在滑条下面说为什么（淘汰策略的 TTL：缓存先满了，再长也一样），范围别比起作用的那段宽太多。`src/tests/sliders.test.tsx` 会把每个没禁用的滑条拖到两端，什么都没变就报错。

### 画流量图：`<FlowMap>`

这门课的舞台，相当于 Ohmwork 的电路图。节点是客户端、负载均衡、服务器、缓存、队列、数据库，请求是沿管道流动的点。

坐标系：1 单位 = 1 px，原点在左上，按 20 的网格摆放。宽度尽量不超过 340（手机一屏放得下），最大 520；窄屏上先缩到 90%，再横向滚动。

节点以 `(x, y)` 为中心，标准尺寸 72 × 44（`NODE`），`ports(x, y, w?, h?)` 返回四边中点（`left`、`right`、`top`、`bottom`），管道从这些点连。

```tsx
<FlowMap width={340} height={120} label="用户经负载均衡访问两台服务器">
  <ClientNode x={36} y={60} w={56} h={36} label="用户" />
  <BalancerNode x={130} y={60} label="LB" />
  <ServerNode x={270} y={30} label="A" load={0.8} sub="ρ 80%" />
  <ServerNode x={270} y={90} label="B" status="down" />
  <Pipe points={[[64, 60], [94, 60]]} rate={800} scale={1000} />
  <Pipe points={[[166, 60], [190, 60], [190, 30], [234, 30]]} rate={800} scale={1000} label="800 QPS" />
</FlowMap>
```

| 零件 | 说明 |
| --- | --- |
| `ClientNode`（胶囊形）、`ServerNode`（方框）、`BalancerNode`（两头尖）、`CacheNode`（两层）、`DatabaseNode`（圆柱，默认 64 × 52） | 共同属性：`label`（框里的名字，四个字以内）、`sub` / `sub2`（框下的读数，`subSide="top"` 放到上面）、`load`（0–1 利用率条，到 1 变红）、`busy`（框里一个格子，表示正在处理一个请求）、`status="ok\|hot\|down"`（过载描红 / 宕机打叉变淡）、`dim`、`w`、`h` |
| `QueueNode x y length slots? capacity? label? sub?` | 一排格子，右边是最早来的；`length` 个填满，超出的在左上角写「+N」；给了 `capacity` 就画成那么长，满了描红 |
| `Pipe points rate? scale? label? dashed? arrow?` | 管道，末端有箭头。给了 `rate` 就有点流动：越忙点越密；`scale` 取这个组件里会出现的最大速率 |
| `Packets points dots={[{ at, color?, hollow? }]}` | 仿真里真实的请求：每个点在路径上 `at`（0–1）的位置；`hollow` 表示会失败或已放弃的请求 |
| `Label x y anchor? color? muted?`、`Arrow from to label?` | 文字标注和箭头 |
| `along(points, p)`、`pathLength(points)` | 折线上某个比例处的坐标、折线长度 |

摆放时自己核对坐标：管道端点要正好落在节点的端口上，文字不压文字、不压管道。画之前先在注释里列出每个节点的中心和端口。读数用文字写出来（「排队 3」「ρ 80%」），颜色不是唯一的信号。

### 仿真：`simulateQueue`

```tsx
const run = React.useMemo(
  () => simulateQueue({ lambda: 8, service: dist.exponential(0.1), servers: 1, count: 150_000, seed: 7 }),
  [],
)
run.stats.meanW      // 平均响应时间（秒），去掉了开头 10% 的预热
run.stats.p99        // 也有 p50、p90、p999、meanWq、utilization[]、throughput、rejected、waitedShare
snapshot(run, t)     // t 时刻谁在排队（waiting[队列][]）、谁在被处理（serving[服务器]）、系统里一共几个
```

- 选项：`lambda`（每秒到达数）、`service`（服务时间分布）、`servers`、`routing`（`"shared"` 一条队；`"random"`、`"round-robin"`、`"least"`、`"two-choices"` 各排各的）、`speeds`（每台的快慢倍数）、`capacity`（每条队最多排几个，多了拒绝）、`count`、`seed`、`warmup`。
- 同一个种子，改 `lambda` 只是把同一串到达按比例压缩：拖滑块时画面连续变化，不会整个跳掉。
- 动画：`const t = useTime(playback.playing, 0.25)` 得到放慢 4 倍的仿真时钟，每帧用 `snapshot(run, T0 + (t % LOOP))` 画。`QueueScene`（`src/widgets/queueing/`）已经把「用户 → 队列 → 服务器」画好，单台和多台都行，排队相关的实验直接用。
- 利用率越接近 1，仿真收敛越慢，读数会在理论值附近晃。这是真的，不要用加大样本把它藏起来；在 `LabNote` 里点一句。
- `meanInSystem(run, from, to)` 在时间轴上均匀取点数系统里有几个请求，用来独立验证利特尔定律。

### 随时间变化的流量、超时、故障和重试

`simulateQueue` 的另一半选项，给削峰、过载、弹性伸缩、超时、重试和亚稳态用。不给这些选项时，结果和原来一模一样（同一个种子，逐位相同）。

```tsx
const run = React.useMemo(
  () => simulateQueue({
    lambda: rate.burst(600, 1200, 20, 30, 2000), // 平时每秒 600，20–30 秒涨到 1200；max 定成滑块能到的最大值
    service: dist.exponential(0.01), servers: 8, duration: 60,
    timeout: 1, onTimeout: "serve",              // 客户端等 1 秒就走，服务端不知道，照样做完
    retry: { max: 2, base: 0.1, jitter: "full", budget: 0.1 },
    seed: 3,
  }),
  [],
)
const tl = timeline(run, 0, 60, 120)  // 每 0.5 秒一格：firsts、retries、ok、timedOut（每秒多少个），inSystem、busy、wasted
```

| 选项 | 说明 |
| --- | --- |
| `lambda: rate.constant / steps / burst / curve / of` | 到达率随时间变：阶梯（突发、故障时段）、折线（日内曲线、爬坡）、任意函数。用 thinning 实现：先按 `max` 生成候选，再按 at(t)/max 留下。**`max` 定死**（取滑块的最大值），拖滑块时候选不动，调高只会多出请求，画面连续 |
| `duration` | 到这个时刻不再来新请求（已经排上的重试照样来）。给了它，`count` 默认不限 |
| `timeout` + `onTimeout` | 客户端从到达起等多久。`"serve"`（默认）：服务端不知道人走了，照样做完，做完时已过期限的是「白做的工作」（`late`）；`"leave"`：服务端开工前看一眼期限，过期的直接丢掉（`abandoned`），已经开工的照样做完 |
| `slowdown(t, k)`、`errorRate(t, k)`、`errorCost` | 第 k 台在 t 时刻开工的请求慢几倍、出错的概率；出错的请求花 `errorCost` 倍的处理时间（0.05 = 快速失败） |
| `retry: { max, base, factor, cap, jitter, budget, budgetBurst, on }` | 失败（被拒、超时、出错）的请求在客户端得知失败后，等 min(cap, base·factor^(k−1)) 再作为新到达进来；`jitter`：`"none"`、`"full"`（0 到退避之间均匀）、`"equal"`（一半固定、一半均匀）；`budget` 是令牌桶：每个首次请求存入 `budget` 个令牌，每次重试花 1 个，没令牌就不重试，重试最多占首次请求的这个比例 |

- 结果每行是一次**尝试**：`outcome[i]` 是 `Outcome.ok / rejected / abandoned / late / error`，`request[i]` 是它属于第几个请求，`attempt[i]` 是第几次（0 = 首次）。`answeredAt(run, i)` 是客户端得知结果的时刻（重试从这里起算退避）。
- `stats` 多了 `ok`、`late`、`abandoned`、`errors`、`timedOut`、`goodput`（每秒有效完成数）、`wasted`（忙的时间里有多少花在了白做的工作上）、`amplification`（每个请求平均尝试几次，没有重试是 1）、`success`（算上重试，最后成功的请求占比）。`run.denied` 是被预算拦下的重试。
- 理论（`queueing.ts`）：`mm1Deadline(λ, S, τ)` 是「等到期限就走」的 M/M/1（`onTimeout: "leave"`），过载时也成立；`retryTheory(p, r, budget?)` 给每个请求的尝试次数 1 + p + … + p^r 和最终失败率 p^(r+1)；`fluidQueue(profile, μ, from, to)` 是突发时积压的流体近似（积压按 λ(t) − μ 涨、按 μ 消，可设上限），请求量上千时和仿真几乎重合；`meanCapped(dist, τ)`（`random.ts`）是 E[min(X, τ)]，乘以 λ 就是超时 τ 时占住的线程数。
- 过载时队伍可能有几万人，`snapshot` 默认只往回看 4000 个到达，要数清就把 `lookback` 传大，或者直接用 `timeline` 的 `inSystem`。

### 缓存：`simulateCache`

```tsx
const z = React.useMemo(() => zipf(10_000, 0.9), [])
const run = simulateCache({ keys: 10_000, skew: 0.9, popularity: z, size: 500, policy: "lru", rate: 1000, count: 100_000 })
run.stats.hitRate               // 去掉开头 10% 的预热；还有 backendRate（每秒打到后端的次数）、meanHeld
cacheTimeline(run, 0, 100, 100) // 每格的 hitRate、requests、misses（每秒）、held
cacheTheory.lru(z, 500).hitRate // Che 近似；cacheTheory.lfu(z, 500) = z.topShare(500)；cacheTheory.ttl(z, rate, ttl)
```

- 请求按 `rate` 的泊松流到达，键按 Zipf 抽（`key` 0 最热）。同一个种子下，换策略、加扫描、清空缓存都不改其余请求，两次运行可以逐个对比。
- 策略：`"lru"`；`"lfu"`（每个键的计数一直记着，新键的计数要超过缓存里最冷的那个才放进来，所以扫描挤不进来；`halfLife` 让计数按半衰期衰减）；`"ttl"`（取回后 `ttl` 秒过期，满了先扔最快过期的）。`ttl` 也能加在 LRU、LFU 上，过期的条目被访问时算未命中。
- 场景：`scan: { at, length, rate? }` 一次全表扫描，和正常流量并行，每个键只读一次；`shift: { at, by }` 热度整体挪走（昨天的热键变冷）；`flush: [t]` 在这些时刻清空缓存（重启、发布）。
- 理论只在热度不变时成立：LFU 收敛到「最热的 size 个键」的份额，也是不预知未来时能做到的最好；LRU 用 Che 近似（误差不到 1%）；TTL 不限容量时每个键命中 λp·ttl/(1 + λp·ttl)。`zipf(n, s)` 现在还有 `probs`、`share(k)`。

### 分片：`hashRing`

```tsx
const before = hashRing(10, 100)            // 10 个节点，每个 100 个虚拟节点；也可以传 id 列表，[0, 1, 3] 就是去掉了 2 号
const after = hashRing(11, 100)
movedShare(before.node, after.node, 100_000) // 搬走的键的比例，约 1/(N+1)；取模用 modNode(k, n)，约 N/(N+1)
ringSpread(before.shares)                    // 各节点份额的变异系数和「最多那台 ÷ 平均」
ringTheory.shareCv(10, 100)                  // √((N−1)/(N·v+1))，约 1/√v
```

- 节点的位置只由 id、虚拟节点编号和种子决定：加一个节点只多出它自己的点，别的点不动，所以搬走的键全部去了新节点。`pos`、`owner` 是环上排好序的点，画环直接用。`hash01(a, b?, seed?)` 是同一个哈希，结果在 [0, 1)。

### 副本与网络：`simulateNet`

复制、一致性和共识几课的舞台：n 个节点跑同一个协议，消息有随机延迟，连线会断，节点会宕机、会卡住，时钟会偏。

```tsx
const run = simulateNet(protocol, {
  n: 5, delay: dist.lognormal(0.01, 0.3), until: 3, seed: 2,
  faults: [{ kind: "crash", node: 0, from: 0.8, to: 1.25 }, { kind: "partition", groups: [[1, 2], [0, 3, 4]], from: 1.5 }],
  clocks: [{}, { offset: -0.02 }],             // 2 号的钟慢 20 ms
  inputs: [{ at: 0.1, node: 0, input: 7 }],    // 客户端请求
})
messagesAt(run, t)       // 此刻在路上的消息，各走了几成：画动画用
upAt(run.faults, i, t)   // 还有 linkUp(faults, a, b, t)、pauseAt、clockAt
```

- 协议是一个状态机：`init`、`receive`、`timer`、`input`，以及 `restart`（宕机重启后留下什么，默认从头来）。处理器里用 `ctx.send`、`broadcast`、`after`（同名定时器后设的顶掉先设的）、`cancel`、`note`。`ctx.now` 是真实时间；`ctx.clock` 和 `after` 走本机的钟，有偏差、漂移时和真实时间不一样。
- 故障：`crash`（期间收不到消息，定时器作废）、`pause`（GC 停顿：发给它的一切排队等它醒来，钟照走）、`cut`（一条连线）、`partition`（分组）。消息在发出和到达时各查一次链路，断了就丢（`lost`）。
- `run.notes` 是协议自己记下的事（选上主、提交、丢了一个写），组件按时间回放；`run.messages` 按发送顺序排。
- 一起提供的理论：`choose`、`binomialPmf`、`atLeast`、`majority`、`orderStatMean(dist, k, n)`（n 个里第 k 快的平均：写等第 W 个确认要多久）。
- 各课的协议在 `src/widgets/<章 id>/*.ts`，文件头写着模型和理论；测试在 `src/tests/replicas.test.ts`。

### 随机数和分布：`@/lab` 的 `random.ts`

| 零件 | 说明 |
| --- | --- |
| `rng(seed)` | 种子随机数，返回 `[0, 1)` |
| `dist.fixed(m)`、`dist.exponential(m)`、`dist.lognormal(m, cv)`、`dist.withCv(m, cv)`、`dist.mixture([{ weight, dist }])` | 分布：都按平均值和变异系数（标准差 ÷ 平均值）定；有 `sample(r)`、`cdf(x)`、`quantile(p)`、`mean`、`cv` |
| `zipf(n, s)` | 热度分布：`sample(r)` 抽一个排名，`topShare(k)` 是前 k 名占的请求比例，`share(k)` 是第 k 名的，`probs` 是全部 |
| `meanCapped(dist, cap)`、`hash32`、`hash01` | E[min(X, cap)]；整数的哈希（分片、哈希环用） |
| `normal(r)`、`normalCdf(x)`、`normalQuantile(p)` | 标准正态 |
| `mean`、`sorted`、`quantileSorted(sorted, p)`、`histogram(xs, lo, hi, bins)` | 统计 |

### 理论：`queueing.ts`

`mm1(λ, S)`、`mg1(λ, S, cv)`、`mmc(λ, S, c)`、`separateQueues(λ, S, c)`、`erlangC(c, a)`、`slowdown(ρ)`；超时、重试和突发的 `mm1Deadline`、`retryTheory`、`fluidQueue` 见「随时间变化的流量、超时、故障和重试」。返回 `{ rho, stable, W, Wq, L, Lq, pWait, quantileW?, quantileWq? }`；不稳定（$\rho \ge 1$）时等待是 `Infinity`。

### 画图：`<Plot>`

```tsx
<Plot
  height={210}
  x={{ min: 0, max: 1, label: "利用率", format: (v) => `${Math.round(v * 100)}%` }}
  y={{ min: 0, max: 2000, label: "平均响应时间 (ms)" }}
  series={[{ fn: (r) => 100 / (1 - r), label: "理论 S/(1−ρ)", color: trace.latency, dashed: true }]}
  markers={[{ x: rho, y: simW, label: "509 ms", color: trace.latency }]}
  lines={[{ x: 0.8, label: "80%" }]}
/>
```

- 一条曲线用 `fn`（自动采样）或 `points`（`[x, y][]`，x 递增）；`step: true` 画成阶梯；`area: true` 填充到 0。
- **理论曲线画虚线，仿真结果画实线或圆点**，图例写明「理论」「仿真」。
- 每条曲线都要有 `label`，颜色不能是唯一的区分方式。
- 坐标轴标题写成「量 (单位)」。范围自己定死，不要随数据自动缩放：轴不动，曲线变化才看得出来。跨数量级的量用 `log: true`。
- 延迟分布、CDF、时间线都用它；重试、限流这类按时间片的开关量可以用 `<Timing>`。

### 画时序图：`<Timing>`

时间轴切成等宽的「格」，每路信号给出每一格的值（`0`、`1`、`"z"` 虚线、`"x"` 不确定）。`spans` 在上方给一段格子起名字，`marks` 是竖虚线，`cursor` 是「现在」。适合画令牌桶放行与拒绝、熔断器状态这类按时间片的开关量。

### 动画

- `const t = useTime(running, speed)`：秒表，只在组件出现在屏幕上时走。配合 `const playback = usePlayback()` 和 `<PlayButton>` 让人能暂停（系统开了「减少动态效果」时默认暂停）。
- `useFrame((dt) => …, active)`：需要逐帧推进状态的仿真用它。
- 先用 `React.useMemo` 把整段仿真跑完，再按 `t` 取一帧来画（画面是 `t` 的纯函数），比逐帧推进更稳，暂停和回放都对。
- 动画只用来表现请求流动、排队、故障这些过程，不做装饰。

### 数值工具

`formatSI(0.0047, "s")` → `4.7 ms`；`formatCount(12000, "次")` → `1.2 万次`；`formatBytes(2.5e12)` → `2.5 TB`；`formatDuration(31536)` → `8.76 小时`；`sig(x, 3)`、`fixed(x, 2)`、`percent(0.25)`；`clamp`、`lerp`、`linspace`、`logspace`。

### 公式：`<Tex>`

组件里的公式和正文一样用 KaTeX 排：

```tsx
<LabNote>
  <Tex>{`W = \\frac{S}{1-\\rho} = \\frac{100\\,\\mathrm{ms}}{1-${rho.toFixed(2)}} = ${w}\\,\\mathrm{ms}`}</Tex>
</LabNote>
```

- `LabNote` 里用 `\frac`；`Readout` 的标签地方小，用斜杠 `S/(1−ρ)`。
- 中文留在公式外面。SVG 里（`Plot`、`FlowMap` 的标签）不能用 KaTeX。
- 课程冒烟测试会检查每节课没有 `.katex-error`。

### 颜色

颜色有固定含义，全站一致（定义在 `src/lab/colors.ts`，说明见 `docs/DESIGN.md`）：

| 含义 | 取值 |
| --- | --- |
| 请求流量、吞吐、管道上的点 | `trace.request`（蓝） |
| 延迟、等待、响应时间 | `trace.latency`（橙） |
| 错误、丢弃、超时、白做的工作 | `trace.error`（红） |
| 在 SLO 内、达标、健康 | `trace.good`（绿） |
| 容量、上限、单机能力、预算线 | `trace.capacity`（紫） |
| 第二、三、四个量 | `trace.second`（青）、`trace.third`（粉）、`trace.fourth`（琥珀） |
| 理论曲线（画虚线）、参考线 | `trace.theory`、`trace.ref`（灰） |

## 课前动画讲解

每节课开头放一段一分钟左右的动画，把这节课的要点先讲一遍。它是网页动画，不是视频文件：画面实时绘制，跟着声音走；声音只在点播放时才下载（一分钟约 500 KB）。示例有四段，画面各是一种做法：

| 示例 | 主角 | 怎么接下去 |
| --- | --- | --- |
| `request-life/fan-out` | 一张瀑布图（一个页面的所有调用） | 一行拆成一百行；镜头拉远让出右半边算概率；时间轴放大到前 50 ms 看对冲 |
| `queueing/utilization` | 队列，然后是那条曲线 | 「响应时间」那根条变成队列；柱子的端点飞到坐标上成了曲线；曲线挪到右边，机器坏一台时工作点顺着它往上爬 |
| `queueing/pooling` | 四台服务器和它们的队（真仿真） | 四条队滑到一起并成一条；镜头往下走到数字和图，再甩回队列 |
| `estimation/back-of-envelope` | 「一台机器」和一本账 | 每一步的结果进下一行；开头那台机器在角落等着，最后立起来成了比较线 |

一段动画是一个目录 `src/films/<章 id>/<课 slug>/`，放进去课程页就会自动显示：

| 文件 | 谁写 | 内容 |
| --- | --- | --- |
| `film.json` | 人 | 配音的嗓音和语速、每句旁白、句子里要对齐画面的词（beats）、音效 |
| `audio.mp3`、`timing.json` | 脚本生成 | 配音加音效；每句、每个 beat、每条字幕的时间 |
| `Film.tsx` | 人 | 画面：`Stage` 组件，按时间 `t` 画出这一刻 |

改了 `film.json` 就重新生成（已生成过的句子有缓存，不重复计费）：

```bash
set -a; source ~/.config/letpot-film/minimax.env; set +a
npx jim-learn-films build src/films/queueing/utilization   # 管线在 jim-learn/kit 里
```

**先用静音草稿做画面，配音留到最后。** 配音按字数收费，旁白和画面又总要来回改，所以先估一条时间轴：

```bash
npm run films:draft src/films/queueing/utilization   # 不联网，不花钱
```

它按字数和标点估出每句、每个 beat 的时间，写一份带 `"draft": true` 的 `timing.json` 和等长的静音 `audio.mp3`；有真配音的目录它拒绝覆盖。草稿照样能播，播放器下面会写「这段还没有配音，看字幕就行」。以后用上面的 `build` 配音会直接覆盖草稿；真配音的停顿和估的不一样，配完要重看一遍帧。

- 旁白用口语写。数字写成要念的汉字（「百分之八十」「一百毫秒」），屏幕上要显示成 80%、100 ms 的句子另写 `caption`。
- 多音字单独成词时，配音容易念错：「可能重」「行数」「调下游」「跟着时间长的」「钟差」都念错过。换成不会念错的说法：「重复」「多少行」「调用」「往上涨」「差距」。把录音转写回文字能找出大部分错，多音字要另外听，转写常常照样写对字。
- 接口有每分钟次数上限，一次只配一段；断了直接重跑，配好的句子在 `.cache/films` 里有缓存。删工作树之前把缓存并进主工作区，不然以后重做要再付一次。
- `beats` 用句子里的词给画面定时：`"wait": "等待"` 就是念到「等待」的那一刻（同一个词出现两次，按顺序往后找）。画面里写 `b.wait`，音效也挂在 `"at": "wait"` 上，改了旁白两边一起跟着动。
- 画面只能是 `t` 的函数，不用 state、不用定时器，这样拖进度条、暂停、重播都对。工具在 `jim-learn/kit/films`（片子里照旧 `import … from "../../kit"`）：`enter` / `span` / `glide` 管时间，`spring` 给落点一点回弹，`pulse` 闪一下，`camera` + `World` 是镜头（推近、拉远、平移，`still` 时直接切），`T` 放文字，`Svg` + `Draw` 画线，`V` / `M` / `Frac` 拼公式（和课文的 KaTeX 用同一套字体）。坐标是舞台宽度的百分比（100 × 56.25）。
- 服务器、数据库、用户、队列、请求流、坐标轴、落下来的大数字、结尾那张卡片，用 `src/films/parts.tsx` 里现成的，形状和 `<FlowMap>` 一致。
- 同一页会同时画很多帧，SVG 里不要用 `id`（`clipPath`、`mask`、渐变会互相串）；要遮挡就用底色盖。
- 颜色和课文一致：请求蓝、延迟橙、错误红。一屏一个重点，但下一个重点要从这一屏里长出来，见下面的「画面的标准」。
- 能用课文实验的模型就用同一个（`simulateQueue`、`@/widgets/…` 里的函数），旁白指着的那一刻（「这台闲着，那台排了三个」）从仿真里搜出来，不手摆。
- `src/tests/films.test.tsx` 会检查 `timing.json` 是否已按最新的 `film.json` 生成、每一帧有没有 `NaN`、画面有没有用到没定义的 beat。

### 画面的标准

拿「利用率与等待」的第一版和 Ohmwork 的动画对照，最大的问题不是哪一帧不好看，而是**像一页一页翻的幻灯片**：8 场，7 个换场全是整屏淡出、空一下、再淡入下一屏，没有任何东西从上一场带到下一场；每一场都是同一个形状（淡入、元素逐个出现、淡出），长度都在 5–8 秒；24 秒处整帧空白，旁白却在讲「一百毫秒」；全片最有冲击的一幕（坏一台，其余三台冲到 93%）只露了不到 1 秒；标题卡上先出现了「利用率 80% → 96%」，利用率三句话之后才讲。下面这些规则就是从这里来的，动作上的说法借自 onetake 的动效词汇。

- **换场要有东西接着走。** 每个换场写清楚是谁带着画面过去：一个元素变形（条变成队列、柱子的端点飞成曲线上的点）、拆开（一行拆成一百行）、合并（四条队并成一条）、挪位（曲线让到右半边）、镜头推拉平移（`camera`）。整屏淡出再淡入只留给结尾那张「动手试试」。写 `Film.tsx` 前先在开头的注释里列出每个换场靠什么接。
- **节奏要有长有短。** 至少一处**定住**：关键结果落下后 1.5 秒以上不加新东西（63%、差 5.4 倍、67%）；至少一处**连发**：一秒多里接连落下三四下（十个页面一个个闪过、存储的四个乘数一个个落下）。不要每一场都是同一个形状。
- **有因才有果。** 画面上的变化要看得见原因：时间线扫过去，调用一个个回来；机器坏一台，剩下的柱子跳高，曲线上的点跟着往上爬；租户的慢请求进来，服务器一台台变色。结果比原因晚 0.2–0.4 秒出现。
- **讲到什么就出现什么，不提前，不落后。** 旁白里的每个数字，画面上同时出现同一个数；还没讲的概念不上屏；画面不空着。画面可以比旁白多一个读数（67%），但不能和旁白对不上。
- **落点要有分量。** 数字、柱子、点落定用 `spring`（略微过冲再回来），移动和镜头用 `easeInOut`，淡入只给文字。不要所有东西都用同一条淡入曲线。
- **主角要大，字要能读。** 主角占画面的大半；舞台上的字不小于 2.4 个单位，结论数字不小于 3。手机上整段会缩到四成左右，所以全屏才是看片的方式，但缩小后主角的形状仍要看得出。
- **镜头只在有意义的地方动。** 推近是为了看清一个细节（对冲的那 20 ms），拉远是为了腾出地方放推导，平移是从一个地方走到下一个地方；镜头外的文字要藏起来（帧检查会把它们报成「出了舞台」）。
- **旁白是说给人听的。** 一句一个意思，逗号之间不超过十五个字左右；开头是一个具体的场景或一个反常的数（「一百次里只慢一次，可页面六成多是慢的」），不是题目；先现象后公式；结尾点名下面实验里先拖哪一个。读一遍，有书面腔（「即」「该」「其」「从而」）就改。
- **长度** 60–75 秒，11 句以内。

### 音效和混音

音效是给画面「落点」的，不能和人声抢。`jim-learn-films build`（jim-learn/kit 的 `kit/films/build.py`，各门课共用）按下面的规则混，规则写在代码里，`film.json` 只决定放不放、放在哪：

- **少放，挂在画面的事件上。** 关键结论落下（`glass`）、出事（`knock`：机器挂了、四台被占满）、镜头真的推拉甩过去（`air`），开场可以放一个 `thump`。不给淡入淡出配 `air`，那只会让换页更像换页。一分钟的片子 5–8 个，不给每个出现的元素配音效。
- **按响度定电平，不按峰值。** 每个音效先量出它自己的响度（400 ms 窗口的最大瞬时响度，和 EBU R128 的 momentary 一致），再放到比人声整体响度低 18 dB 的位置。所有音效同一个电平，`film.json` 里不再写 `gain`。
- **人声说话时自动压低。** 侧链闪避：人声响起时音效再降 6 dB，启动 50 ms、释放 300 ms。所以句子中间的音效比人声低约 24 dB，落在句间空档的低约 18 dB。
- **起音变软。** 每个音效有 15 ms 的淡入（`attack` 可设 10–30 ms），整条音效总线过 6 kHz 低通；`glass` 的击打噪声和 `knock` 的高频 snap 都已减弱。
- **整体响度** 两遍 `loudnorm` 到 −16 LUFS、真峰值 −1.5 dBTP，按测量值线性调整，不做动态压缩。

每次构建结束，脚本用 `ffmpeg -af ebur128` 分别量人声段和每个音效所在位置的响度，打印出差值；有音效不在 −24 到 −18 dB 之间就报错退出。

为什么定这些数：用同一把尺子（音效的最大瞬时响度减人声的整体响度）量 Ohmwork「欧姆定律」那段动画的旧混法，26 个音效、60 秒，音效比人声**高** 1.6 dB（中位数），开场那一下高 14 dB，难怪听起来突兀、抢人声。用新规则重混同一段（同样的 26 个音效），24 个落在 −18 到 −24 dB；剩下两个是开场同时响的 thump 和 glass，叠在一起到了 −15 dB，被自检拦下，这正是「少放、别叠」的理由。Headroom 的四段样片各放 6–7 个，实测都在 −18.0 到 −24.2 dB 之间。

### 看画面

开着 `npm run dev`，把一段动画的画面拍成一张联系表（每 2 秒一帧），并检查文字有没有出舞台、有没有压在别的文字上：

```bash
npx jim-learn-films frames queueing/utilization                 # .cache/films/frames/queueing-utilization.png
npx jim-learn-films frames queueing/utilization --t 21,22.5 --w 960 --cols 2   # 放大看几帧
npx jim-learn-films frames queueing/utilization --dark
```

逐帧看一遍，过关的标准：

- 旁白在讲的时候，画面不能空着超过 1.5 秒：讲到什么，画面上就要有它。
- 每一帧和下面那行字幕说的是同一件事；画面跟着词出现，不提前也不落后。
- 文字不压文字、不压线，不出舞台；底部留 3 个单位的边。
- 一屏一个重点，元素不超过 6～8 个；舞台左右都用上，不挤在中间一小块。
- 按上面「画面的标准」逐个换场看：每个换场有东西接着走，有一处定住、一处连发，没有哪一帧和字幕说的不是一件事。
- 浅色和深色都看一遍（`--dark`）。
- 封面（`poster` 那一帧）在课程页上再看一眼：播放按钮压在舞台中间偏下（大约 x 36–64、y 43–50），那里不能是关键的字；挑画面最满、冲突最清楚的一刻，不挑刚换场的一帧。

## 示意图

每节课在章节页上是一张卡片，配一张图，画在 `src/art/<章 id>.tsx`，按课的 slug 登记。漏画了 `src/tests/art.test.ts` 会报。

放哪、怎么画、用哪些零件，各门课一样，见 jim-learn 的[示意图](https://github.com/linjiejim/jim-learn/blob/main/docs/kit.md#示意图)。零件从 `jim-learn/kit/art` 引；这门课自己的在 `src/art/parts/`。这门课另外几条：

- 机器、队列、数据库、缓存用 `src/art/parts/` 里的，画法和 `<FlowMap>` 一致；队列右边先出。
- 请求蓝、延迟橙、错误红、达标绿、容量紫，和正文一样（`src/lab/colors.ts`）。
- 柱高、面积、曲线按正文的公式和算例算，不估。课里已有的数据和公式直接引用（从具体文件引，不从 `@/lab` 引，不然章节页会把整个实验工具包一起下载）。

## 设计守则（有自动检查）

本站用 jim-uiux 设计系统，见 `docs/DESIGN.md`。写组件时：

- 不写色值：不用 hex、`rgb()`、`bg-white`、`text-gray-500` 这类。只用语义类名（`text-foreground`、`text-muted-foreground`、`text-faint-foreground`、`bg-background`、`bg-sunken`、`bg-muted`、`border`）和上面的颜色变量。
- 字号只用 `text-caption`（12）、`text-small`（13）、`text-body`（14）、`text-heading`（16）。不写 `text-[11px]`、`text-xs`。SVG 里的文字用 `<Label>`（最小 12）。
- 字重只用 400、500、600（`font-medium`、`font-semibold`）。
- 不用阴影，不在 `<Lab>` 里套卡片，不用 emoji（图标用 `lucide-react`）。
- 组件内部要并排布局时，用容器查询而不是窗口断点：`@xl:grid-cols-2`、`@md:flex-row`（`<Lab>` 本身是容器）。手机上（约 310 px 宽）必须自动堆叠成一列。
- 数字加 `tabular` 类。

## 提交前检查

```bash
npx tsc --noEmit
npx vitest run src/tests/lessons.test.tsx -t "<章 id>/"
npx vitest run src/tests/sliders.test.tsx -t "<章 id>/"
npx vitest run src/tests/art.test.ts
npx vitest run src/tests/design
```

第二条会渲染这一章的每节课，把每个滑块拖到两端、每个开关和按钮点一遍，检查有没有报错和 `NaN`，并检查至少 1 个实验、2 道小测、以「小结」结尾。第三条检查每个没禁用的滑条拖到两端时实验里有东西在变（见上面「滑条要起作用」）。第四条检查每节课都有示意图。五条都要通过。

版面检查（文字重叠、出界、图上标签压在线或点上、横向溢出）：开着开发服务器，`npm run audit -- --prefix <章 id>/`，桌面（1280）和手机（390）宽度各跑一遍，有问题就退出码 1。
