import * as React from "react"
import { Route, Routes, useNavigate } from "react-router-dom"
import { Button } from "@/components/ui/button"
import { Page } from "@/components/ui/page"
import { StateView } from "@/components/ui/state"
import { ChapterPage } from "@/site/ChapterPage"
import { HomePage } from "@/site/HomePage"
import { LessonPage } from "@/site/LessonPage"
import { Shell } from "@/site/Shell"

// Reference pages load on demand: the reference page pulls in its tables and KaTeX.
const ReferencePage = React.lazy(() => import("@/site/ReferencePage").then((m) => ({ default: m.ReferencePage })))
const GlossaryPage = React.lazy(() => import("@/site/GlossaryPage").then((m) => ({ default: m.GlossaryPage })))
// development only: a contact sheet of a lesson film's frames (scripts/films/frames.mjs)
const FilmSheet = import.meta.env.DEV ? React.lazy(() => import("@/films/FilmSheet")) : () => null
const later = (el: React.ReactNode) => <React.Suspense fallback={<div className="min-h-dvh" aria-busy="true" />}>{el}</React.Suspense>

function NotFound() {
  const navigate = useNavigate()
  return (
    <Page width="narrow">
      <StateView kind="empty" title="没有这个页面" action={<Button onClick={() => navigate("/")}>回到首页</Button>} />
    </Page>
  )
}

export function App() {
  return (
    <Routes>
      {import.meta.env.DEV && <Route path="dev/film/:chapter/:slug" element={later(<FilmSheet />)} />}
      <Route element={<Shell />}>
        <Route index element={<HomePage />} />
        <Route path="learn/:chapterId" element={<ChapterPage />} />
        <Route path="learn/:chapterId/:lessonSlug" element={<LessonPage />} />
        <Route path="reference" element={later(<ReferencePage />)} />
        <Route path="glossary" element={later(<GlossaryPage />)} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  )
}
