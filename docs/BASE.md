# 公共底座

Headroom 是系列课的第二门，底座从 Ohmwork **复制**过来，没有抽成公共包：两个线上仓库同时改风险大，先让第二门课跑通，再看哪些真的能共用。这份文件为以后抽包准备，写清三件事：哪些是复制来的、在这里改了什么、哪些是这门课自己的。

- 来源：`linjiejim/ohmwork` 的 `aea0a01`（feat(auth): 可选登录与学习进度云同步，2026-11）。
- 本仓库的提交 `ffa9fd7` 是原样复制、一个字没改的快照；之后的提交才是改动。看公共部分改了什么：

  ```bash
  git diff ffa9fd7 HEAD -- src/site src/lab src/auth src/films scripts vite.config.ts
  ```

- 原则：公共部分的改动写成能原样搬回 Ohmwork 的样子。课程相关的东西（名字、端口、存储键、颜色含义）不写死在公共文件里，改从 `src/site/site.config.ts` 和 `src/lab/colors.ts` 读。

## 一、从 Ohmwork 复制的公共底座

| 位置 | 内容 | 在这里的改动 |
| --- | --- | --- |
| `src/components/ui/` | jim-uiux 设计组件 | 无 |
| `src/styles/jim-theme.css`、`src/index.css` | 主题和课程排版 | 只改了注释 |
| `src/lib/`、`src/hooks/` | 工具函数、外观切换 | 无 |
| `src/lab/Lab.tsx`、`Plot.tsx`、`Tex.tsx`、`hooks.ts`、`math.ts` | 实验外框、曲线图、公式、动画时钟 | 无 |
| `src/lab/Quiz.tsx` | 小测 | 外框加 `data-quiz`，测试按它数小测 |
| `src/lab/Timing.tsx` | 时序图 | 默认颜色改读 `colors.ts` 的 `DEFAULT_SIGNAL`（Ohmwork 里应设为 `trace.voltage`） |
| `src/lab/format.ts` | 数字格式 | 追加 `formatCount`（万、亿）、`formatBytes`、`formatDuration`，原有函数不变 |
| `src/lab/index.ts` | 工具包出口 | 去掉电路图，加上这门课自己的模块（见第三节） |
| `src/lab/colors.ts` | 颜色语义 | **形状共用、内容各课自定**：都导出 `trace`、`SERIES_COLORS`、`DEFAULT_SIGNAL`，键名各课不同 |
| `src/mdx/components.tsx` | MDX 里能用的组件 | 注册 `Guess`、`Predict`；新增 `HeadingIdContext`，让速查页这类页面给小节固定锚点 |
| `src/site/Shell.tsx` | 侧栏、⌘K、外观、账号入口 | 品牌和仓库链接读 `site.config.ts`；导航换成速查、术语表；没写的课显示「编写中」；⌘K 增加速查各节 |
| `src/site/LessonPage.tsx`、`ChapterPage.tsx`、`HomePage.tsx`、`GlossaryPage.tsx` | 页面 | 目录抽到 `toc.tsx`；没写的课不显示「完成本课」、在章节页标「编写中」；首页文案、演示实验、已上线课数 |
| `src/site/toc.tsx` | 「本页内容」目录 | 从 `LessonPage.tsx` 抽出来，课程页和速查页共用 |
| `src/site/seo.ts`、`vite.config.ts` | 每页标题、分享卡片、预渲染、sitemap | 品牌读 `site.config.ts`；页面清单换成速查、术语表；**没写正文的课页面照常生成，但加 `noindex`、不进 sitemap**；开发端口读 `SITE.devPort` 且 `strictPort` |
| `src/site/lesson-modules.ts` | 课程按需加载 | 无 |
| `src/curriculum/progress.ts` | 本地学习进度 | 存储键前缀读 `SITE.storageKey`；「继续学习」跳过没写的课，多返回 `written` |
| `src/curriculum/written.ts` | 哪些课已经写了 | 新增（公共）：按 `src/content/*/*.mdx` 是否存在判断 |
| `src/auth/` | 可选登录与进度同步客户端 | app id 读 `SITE.accountApp`，存储键读 `SITE.storageKey`；**开发环境不再自动连本地账号服务**：没配 `VITE_ACCOUNT_BASE` 就是纯本地 |
| `src/films/FilmPlayer.tsx`、`FilmSheet.tsx`、`kit.tsx`、`index.ts` | 课前配音动画的播放器和画面工具 | 字幕开关的存储键读 `SITE.storageKey`；`kit.tsx` 末尾追加 `spring`、`pulse`、`camera`、`World`（只加不改，原有函数不动） |
| `scripts/films/build.py`、`sfx.py`、`minimax.py`、`frames.mjs` | 配音动画管线 | **混音重做**（见下）；新增 `loudness.py`；`frames.mjs` 端口读 `site.config.ts` |
| `scripts/audit-layout.js` | 版面检查 | 无 |
| `scripts/og-image.mjs` | 分享图、图标 | 品牌名和标志读 `site.config.ts` |
| `src/tests/design/`、`setup.ts`、`shell.test.tsx`、`seo.test.ts`、`films.test.tsx`、`lessons.test.tsx`、`auth.test.tsx` | 设计守卫和测试 | 课名、存储键、app id 换成本课；课程冒烟测试要求至少 2 道小测、以「小结」结尾、第一阶段写全 |
| ~~`worker/`~~ | 共用账号服务的代码副本 | 已删掉：账号服务、客户端核心和测试工具改由 [jim-learn](https://github.com/linjiejim/jim-learn) 提供（`npm run dev:account` 用它的 `jim-learn-account` 起本地账号中心再跑 vite，`auth.test.tsx` 用 `jim-learn/testing`），`src/auth/` 只剩界面、文案和进度的对接 |
| `.github/workflows-disabled/deploy.yml` | GitHub Pages 部署 | 放在不生效的目录里，仓库私有期间不启用 |
| `design-guard.config.json`、`components.json`、`tsconfig.json`、`index.html`、`public/` | 配置和静态文件 | 品牌、标志、域名 |

没有复制的：电路图 `src/lab/schematic.tsx`、工具箱和符号速查页面、`scripts/pr-assets.mjs` 及其工作流、`worker/wrangler.toml` 和 `worker/package.json`、`src/tests/worker.test.ts`、`src/tests/tools.test.tsx`。

### 可以原样搬回 Ohmwork 的改动

按价值排序：

1. **混音**（`scripts/films/build.py`、`sfx.py`、新增 `loudness.py`）：音效按响度定在人声以下 18 dB、侧链闪避 6 dB、15 ms 软起音、6 kHz 低通、去掉 tanh、限幅后迭代到 −16 LUFS、构建结束用 ebur128 自检。搬回去以后 Ohmwork 的 `film.json` 要删掉每个音效的 `gain`（构建会报错提示），并且音效要减少到每分钟 5–8 个，否则自检会报重叠。实测对比见 `docs/AUTHORING.md` → 音效和混音。
2. `src/site/site.config.ts` 这套做法：Ohmwork 里新建同名文件，`seo.ts` 的 `SITE`、`Shell.tsx` 的仓库链接、`progress.ts` / `auth/store.ts` / `FilmPlayer.tsx` 的存储键、`auth/api.ts` 的 app id、`vite.config.ts` 的端口都改读它。存储键前缀填 `ohmwork` 即与线上现有数据一致。
3. `curriculum/written.ts` 和「编写中」的处理：Ohmwork 目前没有未写的课，搬回去无行为变化，但以后加章节可以先登记目录。
4. `toc.tsx`、`HeadingIdContext`、`Quiz` 的 `data-quiz`、`format.ts` 的三个新函数、`Timing` 的 `DEFAULT_SIGNAL`。
5. 开发环境不自动连本地账号服务：这一条是两门课的取舍不同，搬不搬由 Ohmwork 决定。

## 二、这门课的配置

`src/site/site.config.ts`：名字、线上地址（预计 `https://headroom.linjiejim.com`）、标题和描述、存储键前缀 `headroom`、账号 app id `headroom`、仓库、作者、标志的路径、开发端口 5283（Ohmwork 是 5273）。本地账号中心和另外两门课共用 8787：两门课同时 `npm run dev:account` 时，后起的直接用先起的那个。

## 三、这门课自己的

| 位置 | 内容 |
| --- | --- |
| `src/curriculum/curriculum.ts` | 四个阶段、12 章、51 节的目录 |
| `src/content/`、`src/widgets/` | 课程正文和各章的交互组件 |
| `src/films/<章>/<课>/` | 各课的配音动画 |
| `src/lab/flow.tsx` | 流量图：客户端、负载均衡、服务器、缓存、队列、数据库节点，管道和请求点（相当于 Ohmwork 的 `schematic.tsx`） |
| `src/lab/random.ts` | 种子随机数和分布（指数、对数正态、混合、Zipf），统计小工具 |
| `src/lab/sim.ts` | 离散事件仿真：泊松到达、c 台服务器、共享队列或各自排队、队列上限、任一时刻的快照 |
| `src/lab/queueing.ts` | 排队论公式：M/M/1、M/G/1、Erlang C、M/M/c |
| `src/lab/compare.tsx` | `VsReadout`：仿真值和理论值并排 |
| `src/lab/Guess.tsx` | `Guess`、`Predict`：先猜再揭晓 |
| `src/lab/colors.ts` 的内容 | 请求蓝、延迟橙、错误红、达标绿、容量紫 |
| `src/reference/`、`src/site/ReferencePage.tsx`、`src/site/reference.ts` | 速查页（代替 Ohmwork 的工具箱和符号速查） |
| `src/site/glossary-data.ts` | 术语 |
| `docs/AUTHORING.md`、`docs/DESIGN.md` | 写课规范和设计例外（结构照 Ohmwork，内容改写） |

### 以后抽包时的候选

- **一定共用**：`src/components/ui`、`src/styles`、`src/lib`、`src/hooks`、`src/lab` 的 `Lab` / `Plot` / `Timing` / `Tex` / `Quiz` / `Guess` / `hooks` / `format`、`src/mdx`、`src/site` 全部（读 `site.config.ts`）、`src/auth`、`src/films` 的播放器和画面工具、`scripts/films`、`scripts/audit-layout.js`、`scripts/og-image.mjs`、测试和设计守卫。
- **看情况**：`random.ts`、`compare.tsx`（AI 基础课大概也要仿真和理论并排）；`math.ts` 里有电路专用的函数（二极管、E 系列），抽包时该拆开。
- **各课自己**：舞台（电路图、流量图）、颜色语义的内容、课程目录、速查或工具箱。
