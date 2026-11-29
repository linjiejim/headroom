import * as React from "react"
import { Link, useNavigate, useParams } from "react-router-dom"
import { MDXProvider } from "@mdx-js/react"
import { ArrowLeft, ArrowRight, Check, Clock } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Page } from "@/components/ui/page"
import { StateView } from "@/components/ui/state"
import { startLogin, useAuth } from "@/auth/store"
import { LESSONS, chapterPath, findLesson, lessonPath, type Level } from "@/curriculum/curriculum"
import { setLessonDone, useProgress } from "@/curriculum/progress"
import { TocContext, mdxComponents } from "@/mdx/components"
import { Skeleton } from "@/components/ui/skeleton"
import { useDelayedFlag } from "@/hooks/use-delayed-flag"
import { cn } from "@/lib/utils"
import { lessonFilm } from "@/films"
import { lessonComponent, preloadWhenIdle } from "./lesson-modules"

/** What the lesson body looks like while its chunk loads: paragraphs, then a widget card. Appears after 300ms. */
function LessonSkeleton() {
  const shown = useDelayedFlag(true)
  if (!shown) return <div className="min-h-64" aria-busy="true" />
  return (
    <div aria-busy="true" aria-label="正在加载这节课" className="flex flex-col gap-3">
      <Skeleton className="h-4 w-full" />
      <Skeleton className="h-4 w-11/12" />
      <Skeleton className="h-4 w-4/5" />
      <Skeleton className="mt-6 h-6 w-40" />
      <Skeleton className="h-4 w-full" />
      <Skeleton className="h-4 w-3/4" />
      <Skeleton className="mt-6 h-72 w-full rounded-lg" />
    </div>
  )
}

export const LEVEL_TONE: Record<Level, "success" | "info" | "warning"> = { 入门: "success", 基础: "info", 进阶: "warning" }

class LessonBoundary extends React.Component<{ children: React.ReactNode; resetKey: string; title?: string }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidUpdate(prev: { resetKey: string }) {
    if (prev.resetKey !== this.props.resetKey && this.state.failed) this.setState({ failed: false })
  }
  render() {
    if (this.state.failed) {
      return <StateView kind="error" title={this.props.title ?? "这节课没能加载出来"} description="检查网络后重试。" onRetry={() => window.location.reload()} />
    }
    return this.props.children
  }
}

type TocItem = { id: string; text: string }

export function LessonPage() {
  const { chapterId, lessonSlug } = useParams()
  const navigate = useNavigate()
  const progress = useProgress()
  const auth = useAuth()
  const ref = findLesson(chapterId, lessonSlug)
  const [toc, setToc] = React.useState<TocItem[]>([])
  const tocApi = React.useMemo(
    () => ({
      register: (id: string, text: string) => {
        setToc((items) => (items.some((i) => i.id === id) ? items : [...items, { id, text }]))
        return () => setToc((items) => items.filter((i) => i.id !== id))
      },
    }),
    [],
  )

  // the lessons either side are the likely next clicks: fetch them while the reader reads
  const at = ref?.index
  React.useEffect(() => {
    if (at == null) return
    return preloadWhenIdle([LESSONS[at + 1]?.key, LESSONS[at - 1]?.key].filter((k): k is string => !!k))
  }, [at])

  if (!ref) {
    return (
      <Page width="narrow">
        <StateView kind="empty" title="没有这节课" description="它可能改了名字。" action={<Button onClick={() => navigate("/")}>回到首页</Button>} />
      </Page>
    )
  }

  const { lesson, chapter, key, index } = ref
  const Content = lessonComponent(key)
  const Film = lessonFilm(key)
  const prev = LESSONS[index - 1]
  const next = LESSONS[index + 1]
  const done = progress.isDone(key)

  return (
    // the article and its contents column centre as one group, so the column stays beside the text
    <div className="flex justify-center">
      <Page width="narrow" className="mx-0 min-w-0">
        <nav aria-label="位置" className="mb-3 text-small text-muted-foreground">
          <Link to={chapterPath(chapter.id)} className="hover:text-foreground">
            {chapter.title}
          </Link>
          <span className="mx-1.5 text-faint-foreground">/</span>
          <span className="tabular">
            第 {chapter.lessons.indexOf(lesson) + 1} 课，共 {chapter.lessons.length} 课
          </span>
        </nav>
        <h1 className="text-display font-semibold">{lesson.title}</h1>
        <div className="mb-8 mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-small text-muted-foreground">
          <Badge tone={LEVEL_TONE[lesson.level]}>{lesson.level}</Badge>
          <span className="inline-flex items-center gap-1">
            <Clock className="size-3.5" />约 {lesson.minutes} 分钟
          </span>
          {done && (
            <span className="inline-flex items-center gap-1 text-success">
              <Check className="size-3.5" />
              已学完
            </span>
          )}
        </div>

        {Film && (
          <div className="mb-10">
            <LessonBoundary resetKey={key} title="动画讲解没能加载出来">
              <React.Suspense fallback={<div aria-busy="true" aria-label="正在加载动画讲解" className="aspect-video rounded-lg border bg-sunken" />}>
                <Film key={key} />
              </React.Suspense>
            </LessonBoundary>
          </div>
        )}

        {Content ? (
          <LessonBoundary resetKey={key}>
            <React.Suspense fallback={<LessonSkeleton />}>
              <TocContext.Provider value={tocApi}>
                <MDXProvider components={mdxComponents}>
                  <article key={key} className="lesson">
                    <Content />
                  </article>
                </MDXProvider>
              </TocContext.Provider>
            </React.Suspense>
          </LessonBoundary>
        ) : (
          <StateView kind="empty" title="这节课还在编写中" description={lesson.summary} />
        )}

        {/*
          Phone: two rows, each pushed to both edges, so every target sits under a thumb:
            登录后可以保存学习进度 ………… 完成本课
            ← 上一课 ………………… 下一课：… →
          From sm up the row wrappers dissolve (display: contents) into one row as before: 完成本课 on the left,
          上一课 / 下一课 on the right, the sign-in line on its own line underneath.
        */}
        <footer className="mt-12 flex max-w-[680px] flex-col gap-3 border-t pt-6 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-2 sm:gap-y-5">
          <div className="flex items-center gap-3 sm:contents">
            {/* guests only: one quiet line, nothing pops up; signing in is the reader's call */}
            {auth.status === "guest" && (
              <p className="min-w-0 text-small text-muted-foreground sm:order-last sm:basis-full">
                <button
                  type="button"
                  onClick={() => void startLogin()}
                  className="text-foreground underline decoration-input underline-offset-4 transition-colors duration-(--duration-fast) hover:decoration-foreground"
                >
                  登录
                </button>
                后可以保存学习进度
              </p>
            )}
            {done ? (
              // max-sm:-mr-3: on a phone a borderless button's text lines up with the edge, not its padding
              <Button variant="ghost" className="ml-auto max-sm:-mr-3 sm:order-1 sm:ml-0 sm:mr-auto" onClick={() => setLessonDone(key, false)}>
                标记为未学
              </Button>
            ) : (
              <Button variant="primary" className="ml-auto sm:order-1 sm:ml-0 sm:mr-auto" onClick={() => setLessonDone(key, true)}>
                <Check />
                完成本课
              </Button>
            )}
          </div>
          {(prev || next) && (
            <div className="flex items-center gap-2 sm:contents">
              {prev && (
                <Button asChild variant="ghost" className="max-sm:-ml-3 sm:order-2">
                  <Link to={lessonPath(prev.key)}>
                    <ArrowLeft />
                    上一课
                  </Link>
                </Button>
              )}
              {next && (
                // may shrink on a phone: a long title ends in "…" instead of pushing the row off screen
                <Button asChild variant={done ? "primary" : "secondary"} className="ml-auto min-w-0 shrink sm:order-3 sm:ml-0">
                  <Link to={lessonPath(next.key)}>
                    <span className="truncate">下一课：{next.lesson.title}</span>
                    <ArrowRight />
                  </Link>
                </Button>
              )}
            </div>
          )}
        </footer>
      </Page>

      {toc.length > 1 && (
        <aside className="sticky top-0 hidden h-dvh w-56 shrink-0 overflow-y-auto px-4 pt-24 xl:block">
          <div className="mb-2 text-caption font-medium text-faint-foreground">本页内容</div>
          <ul className="flex flex-col gap-0.5 border-l">
            {toc.map((item) => (
              <li key={item.id}>
                <a
                  href={`#${item.id}`}
                  onClick={(e) => {
                    e.preventDefault()
                    document.getElementById(item.id)?.scrollIntoView({ behavior: "smooth", block: "start" })
                  }}
                  className={cn("-ml-px block border-l border-transparent py-1 pl-3 text-small text-muted-foreground", "transition-colors duration-(--duration-fast) hover:border-input hover:text-foreground")}
                >
                  {item.text}
                </a>
              </li>
            ))}
          </ul>
        </aside>
      )}
    </div>
  )
}
