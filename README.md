# Headroom

交互式系统设计课：每个概念配一个能拖、能调、数值真算的小模型。排队、缓存、重试、复制、分片，讲为什么要它、什么时候需要、代价是什么。不写具体代码，不绑定云厂商。

名字的意思是「余量」：利用率一过 80%、90%，排队就失控，所以平时要留出一截不用满。容量规划和韧性讲的也是这件事：突发、扩容慢半拍、一台机器坏了要别人顶上，靠的都是这截余量。首页那台越来越忙的服务器，就是名字的由来。

**[开始学 →](https://headroom.linjiejim.com)**

**[试一节「利用率与等待」→](https://headroom.linjiejim.com/learn/queueing/utilization)**　拖动利用率滑块，看队伍和响应时间曲线怎么变。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/home-dark.png">
  <img alt="Headroom 首页：只忙了一点，为什么慢了一倍？一台服务器忙到 80%，前面排着几个请求，平均要等 0.5 秒" src="docs/images/home-light.png">
</picture>

## 为什么做这个

学系统设计，常见的材料在两头：

- **面试八股**：「加缓存」「上消息队列」「CAP 三选二」，背得出方案，说不清什么时候该用、用了要付什么代价。
- **线上事故复盘**：真实，但要先有大流量的经验才看得懂。

中间是空的：**没接触过大流量的人，怎么对「利用率 90% 时会怎样」「缓存清空以后会怎样」有手感。** Headroom 填这块：一节课、一个小模型、一条规律。拖利用率，看队伍怎么变长；仿真算出来的平均值和 p99 旁边，列着公式给的理论值。

## 每节课长什么样

- **能拖的模型**：滑块和开关改参数，流量图上的请求点、队伍长度、曲线一起变。离散事件仿真带种子，每次打开都是同一组数。
- **仿真值旁边是理论值**：公式看得见，数值是真算的；对不齐的时候说清为什么。
- **先猜再看**：结果值得猜的地方，先让你猜一个数，再揭晓。
- **讲代价和失效方式**：每个方案花什么、什么时候不灵、坏的时候是什么样子。
- **一节十分钟**，至少一个实验、两道小测；小测的错误选项来自真实的误解。
- 51 节里有 21 节开头有一分钟左右的配音动画讲解：第一阶段每节都有，后面每章挑一节最需要「看见过程」的。

手机上同样能拖：

<img src="docs/images/lesson-mobile.png" alt="手机上的一节课：一台服务器前的队伍和响应时间曲线" width="320">

四个阶段、12 章：

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/chapters-dark.png">
  <img alt="首页的目录：每章一张卡片，一张示意图加一句话，鼠标指着的那张飘出这一章的关键词" src="docs/images/chapters-light.png">
</picture>

## 更多课程

同一系列的其他交互式课程：

- **[Ohmwork](https://ohmwork.linjiejim.com)** · 电子电路：用能动手拨弄的仿真和动画学电子电路，从电压电流到传感器、射频与 PCB。
- **[Turnery](https://turnery.linjiejim.com/learn)** · 工业建模：讲概念、不绑定软件的 3D 工业建模课，每个概念配一个能亲手操作的 3D 场景，真实零件按特征树一步步重建。
- **[Descent](https://descent.linjiejim.com)** · AI 原理：从梯度下降讲到大模型和 Agent，亲手训练一个小语言模型，再把它拆开看。
- **[Whitespace](https://whitespace.linjiejim.com)** · 界面设计：把难看的界面一步步改好，间距、对齐、字号、颜色、交互和设计系统，每一步都能自己动手，读数当场量。

## 许可

- Headroom 的原创项目源代码（包括交互实验、仿真和网站代码）采用 [MIT 许可证](LICENSE)。
- 课程正文、习题、插图、动画画面、旁白稿、字幕、配音及其他音频、截图、分享卡、标志和其他非代码素材均不在 MIT 授权范围内。除非另有明确的许可标注，相应权利人保留所有权利。此范围也包括嵌在代码里的课程文字和插图。
- 第三方代码、依赖、字体、图标及其他素材继续适用各自的许可和使用条款。保留的 Ohmwork 代码沿用其上游 MIT 许可，见 [上游版权及许可声明](docs/THIRD_PARTY_NOTICES.md)。

## 运行

```bash
npm install
npm run dev        # http://localhost:5283（Ohmwork 是 5273，两个可以同时开）
```

```bash
npm run build      # 类型检查 + 打包到 dist/，每个页面一份 HTML
npm test           # 课程冒烟测试 + 滑条要起作用 + 仿真对理论 + 设计守卫 + 账号与同步测试
```

```bash
npm run audit      # 版面检查（文字重叠、出界、图上标签压线、横向溢出），开着开发服务器，桌面和手机宽度各一遍
npm run og         # 改了课程标题或摘要后重画分享卡（public/og/），npm test 会提醒
```

外壳、课程页、实验工具包、配音动画、分享卡和这些命令都来自 [jim-learn/kit](https://github.com/linjiejim/jim-learn/blob/main/docs/kit.md)，各门课共用一份。

### 登录与进度同步（可选）

默认是纯本地模式：学习进度存在浏览器里，不显示登录入口。账号是 Jim 各门课共用的一套（`https://account.jimlin.me`）。账号服务、协议和这里用的客户端核心都在 [jim-learn](https://github.com/linjiejim/jim-learn)；登录界面和进度对接在 jim-learn/kit 里，本仓库只在 `src/course.ts` 给出账号中心地址。本地联调：

```bash
npm run dev           # 纯本地，不连账号服务
npm run dev:account   # 同上，再起一个本地账号中心 http://127.0.0.1:8787 并连上它（jim-learn 带的 jim-learn-account，数据存在 .account.sqlite）
```

线上：仓库变量 `VITE_ACCOUNT_BASE = https://account.jimlin.me`，部署时构建带上它，页面上才有登录入口。账号服务按来源放行，`https://headroom.linjiejim.com` 登记在 jim-learn 的 `courses.ts` 里。删掉这个变量再部署一次，就回到纯本地模式。

### 部署

推到 `main` 就上线：`.github/workflows/deploy.yml` 跑测试和构建，把 `dist/` 发到 GitHub Pages，地址 https://headroom.linjiejim.com 。Pull request 上只跑检查，不发布。自定义域名、DNS（腾讯云 DNSPod：`CNAME headroom → linjiejim.github.io.`）和 HTTPS 在仓库的 Pages 设置里配过一次，以后不用动。

## 内容

四个阶段、12 章、51 节，目录在 `src/curriculum/curriculum.ts`：

1. **量化直觉**：一个请求的一生、排队、估算与可用性
2. **撑住更多流量和数据**：负载均衡与水平扩展、缓存、队列与异步、存储扩展
3. **出错是常态**：韧性、复制与一致性、时间与共识
4. **把零件拼成系统**：设计方法、案例推演

51 节都已写完（2026-12-02）。第一阶段每节课开头有一段配音动画，后三个阶段每章一段。另有速查页（延迟数量级、几个 9、估算常用数、公式）和术语表，⌘K 搜索全站。

## 结构

```
src/
  course.ts      这门课在 jim-learn/kit 眼里的样子：目录、正文和动画在哪、文案、颜色、加的 MDX 组件
  curriculum/    课程目录
  content/       课程正文，<章>/<课>.mdx
  widgets/       各章的交互组件，<章>/<组件>.tsx
  lab/           交互工具包：jim-learn/kit/lab，加上这门课的 FlowMap 流量图、仿真、排队论公式、Guess
  films/         课前配音动画（播放器和画面工具来自 jim-learn/kit/films）
  reference/     速查页
  site/          这门课的外壳配置（速查进侧栏和 ⌘K）、首页的话、速查页；site.config.ts 是名字、端口、存储键；seo.ts 是每页的标题和分享卡
  tests/         课程冒烟测试、滑条要起作用、仿真对理论、设计守卫、账号与同步测试
docs/
  AUTHORING.md   怎么写一节课、怎么写交互组件、配音动画和混音规则
  DESIGN.md      设计系统的用法、颜色语义和例外
  BASE.md        哪些来自 jim-learn/kit、哪些是这门课自己的
```

## 加一节课

1. `src/curriculum/curriculum.ts` 里已经登记了标题、摘要、难度和时长。
2. 写 `src/content/<章>/<课>.mdx`，交互组件放 `src/widgets/<章>/`。
3. 照 `docs/AUTHORING.md` 的规范写。
4. `npm run og` 画这节课的分享卡（要本机装着 Chrome），PNG 和 `public/og/manifest.json` 一起提交；然后跑 `npm test`（分享卡缺了或过期它会提醒）。

技术栈：Vite、React 19、TypeScript、Tailwind CSS v4、MDX、KaTeX、jim-uiux、vitest。
