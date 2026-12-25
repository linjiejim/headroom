# 公共底座

Headroom 的底座最早从 Ohmwork 的 `aea0a01` 原样复制（本仓库 `ffa9fd7`），之后两边各改各的。2026-12 起，真正共用的部分抽成了 [jim-learn](https://github.com/linjiejim/jim-learn) 里的 `jim-learn/kit`，Headroom 是第一个换上去的：复制来的文件删掉，改为引用 kit。kit 有什么、怎么接、什么不在里面，见 jim-learn 的 [docs/kit.md](https://github.com/linjiejim/jim-learn/blob/main/docs/kit.md)。

原则：外观和交互改 kit，各门课升级版本就一起变；本仓库只留这门课自己的东西和一层薄薄的配置。不要在这里改 kit 的副本或者包一层覆盖样式。

## 一、来自 kit 的

| 以前在这里的 | 现在 |
| --- | --- |
| `src/components/ui/`（jim-uiux 组件）、`src/styles/jim-theme.css`、`src/index.css` 的课程排版 | `jim-learn/kit/ui`、`jim-learn/kit/styles.css`；`src/index.css` 只剩两行 import |
| `src/lib/`（外观切换、分类色、组件文案）、`src/hooks/` | `jim-learn/kit/lib`；`src/lib/utils.ts` 留一行转出 `cn` |
| `src/lab/` 的 `Lab`、`Plot`、`Timing`、`Tex`、`Quiz`、`hooks`、`format`、`math` | `jim-learn/kit/lab`；`src/lab/index.ts` 先转出它，再加这门课自己的 |
| `src/mdx/components.tsx`、`src/site/toc.tsx` | kit 的 MDX 组件和本页目录；`Guess`、`Predict` 由 `src/course.ts` 加进去 |
| `src/site/Shell.tsx`、`LessonPage`、`ChapterPage`、`GlossaryPage`、`lesson-modules.ts` | kit 的 `Shell` 和页面；`src/site/Shell.tsx`、`HomePage.tsx` 只剩这门课的页面和话 |
| `src/site/seo.ts` 的页面清单和 HTML 改写、`vite.config.ts` 的预渲染插件 | kit 的 `createSeo` 和 `jim-learn/kit/vite`；`src/site/seo.ts` 只列速查、术语表 |
| `src/curriculum/progress.ts`、`written.ts`，`curriculum.ts` 的类型和查找函数 | kit 的 `defineCourse`（进度、已写的课）和 `defineCurriculum` |
| `src/auth/` | kit 的账号界面和 store；`src/course.ts` 只给出 `VITE_ACCOUNT_BASE` |
| `src/films/FilmPlayer.tsx`、`kit.tsx`、`FilmSheet.tsx`、`index.ts` | `jim-learn/kit/films`（#3 在 `kit.tsx` 末尾加的 `spring`、`pulse`、`camera`、`World` 也已并进去）；`FilmPlayer.tsx`、`kit.tsx` 留成一行转出，因为各片子按相对路径 import 它们 |
| `scripts/films/`、`scripts/audit-layout.js`、`scripts/og-image.mjs` | 命令 `jim-learn-films`、`jim-learn-audit`（`npm run audit`）、`jim-learn-og`（`npm run og`） |
| `src/tests/setup.ts`、课程冒烟测试的检查逻辑 | `jim-learn/kit/testing` |

换上 kit 顺带拿到的（Ohmwork 后来加、这里以前没跟上的）：

- 每页一张模板分享卡（`public/og/`，`npm run og` 重画，`npm test` 检查是否过期）。还没写的课不画，分享时用站点的卡。
- 课尾两行栏：「登录 · 分享 …… 完成本课」和「上一课 …… 下一课」；「完成本课」是一个开关，点了变「已学完」，再点撤回。
- 手机上实验的控件停靠在屏幕底部，图和滑块同屏；横向滚动的表格和公式边缘渐隐（速查页也有）；课程页在窄屏也能打开「本页内容」（速查页还只有宽屏的侧栏目录）。
- 多语言基建：kit 自带中英文，页面挂在根和 `/en` 两处。英文没发布（`site.config.ts` 的 `published.en`），`/en` 只在开发环境挂上，线上的 `/en/…` 落到 404；英文正文写在 `<课>.en.mdx`，英文目录写进 `defineCurriculum` 的第二个参数，组件的话用 `useCopy({ zh, en })`。
- 配音管线用的是这门课之前的新混音，现在归 kit，Ohmwork 以后也用同一套。

## 二、这门课的配置

| 文件 | 内容 |
| --- | --- |
| `src/site/site.config.ts` | 名字、线上地址（`https://headroom.linjiejim.com`）、标题和描述、存储键前缀 `headroom`、账号 app id `headroom`、仓库、作者、标志、开发端口 5283（Ohmwork 是 5273）、英文是否发布 |
| `src/site/text.ts` | 和 kit 文案不同的地方：搜索框、术语表的例子、页面描述 |
| `src/site/seo.ts` | kit 的 `createSeo` 加上速查、术语表两页，和它们分享卡上的图 |
| `src/course.ts` | `defineCourse`：上面这些、术语表、正文和动画的 glob、账号中心地址、颜色、`Guess` / `Predict` |
| `src/site/Shell.tsx`、`HomePage.tsx` | 速查进侧栏和 ⌘K；首页的话。首屏那个实验在 `Opening.tsx` |
| `design-guard.config.json` | 设计守卫扫 `src`，对比度检查的主题是 kit 的 `theme.css` |

本地账号中心和另外两门课共用 8787：两门课同时 `npm run dev:account` 时，后起的直接用先起的那个。

## 三、这门课自己的

| 位置 | 内容 |
| --- | --- |
| `src/curriculum/curriculum.ts` | 四个阶段、12 章、53 节的目录 |
| `src/content/`、`src/widgets/` | 课程正文和各章的交互组件 |
| `src/films/<章>/<课>/` | 各课的课前动画 |
| `src/films/parts.tsx`、`FilmPlayer.tsx` | 片子里反复画的零件（服务器、数据库、队列、请求流）；播放器外面包一层，还没配音的片子写明「看字幕就行」 |
| `scripts/films/draft.ts`（`npm run films:draft`） | 静音草稿：按字数估出时间轴，画面先做，以后再配音 |
| `scripts/minutes.ts`（`npm run minutes`） | 课时：按片长、字数和实验算出来，写回目录 |
| `src/lab/flow.tsx` | 流量图：客户端、负载均衡、服务器、缓存、队列、数据库节点，管道和请求点（相当于 Ohmwork 的电路图） |
| `src/lab/random.ts` | 种子随机数和分布（指数、对数正态、混合、Zipf），统计小工具 |
| `src/lab/sim.ts` | 离散事件仿真：泊松到达、c 台服务器、共享队列或各自排队、队列上限、任一时刻的快照 |
| `src/lab/queueing.ts` | 排队论公式：M/M/1、M/G/1、Erlang C、M/M/c |
| `src/lab/compare.tsx` | `VsReadout`：仿真值和理论值并排 |
| `src/lab/Guess.tsx` | `Guess`、`Predict`：先猜再揭晓 |
| `src/lab/colors.ts` | 颜色含义：请求蓝、延迟橙、错误红、达标绿、容量紫（形状是 kit 约定的） |
| `src/reference/`、`src/site/ReferencePage.tsx`、`src/site/reference.ts` | 速查页（代替 Ohmwork 的工具箱和符号速查） |
| `src/site/glossary-data.ts` | 术语 |
| `docs/AUTHORING.md`、`docs/DESIGN.md` | 写课规范和设计例外 |

`Guess`、`compare.tsx`、`random.ts` 目前只有这门课用，所以没放进 kit；等第二门课（比如 AI 基础）也要用时再搬过去。
