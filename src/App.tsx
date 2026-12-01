import * as React from "react"
import { Route, Routes } from "react-router-dom"
import { ChapterPage, GlossaryPage, LessonPage, NotFoundPage } from "jim-learn/kit"
import { FilmSheet } from "jim-learn/kit/films"
import { HomePage } from "@/site/HomePage"
import { Shell } from "@/site/Shell"

// The reference page loads on demand: it pulls in its tables and KaTeX.
const ReferencePage = React.lazy(() => import("@/site/ReferencePage").then((m) => ({ default: m.ReferencePage })))
const later = (el: React.ReactNode) => <React.Suspense fallback={<div className="min-h-dvh" aria-busy="true" />}>{el}</React.Suspense>

/** The site's pages. Mounted twice: at the root in Chinese, under /en in English (English isn't published yet: dev only). */
function pages() {
  return [
    <Route key="home" index element={<HomePage />} />,
    <Route key="chapter" path="learn/:chapterId" element={<ChapterPage />} />,
    <Route key="lesson" path="learn/:chapterId/:lessonSlug" element={<LessonPage />} />,
    <Route key="reference" path="reference" element={later(<ReferencePage />)} />,
    <Route key="glossary" path="glossary" element={<GlossaryPage />} />,
    <Route key="missing" path="*" element={<NotFoundPage />} />,
  ]
}

export function App() {
  return (
    <Routes>
      {/* development only: a contact sheet of a lesson film's frames (npx jim-learn-films frames) */}
      {import.meta.env.DEV && <Route path="dev/film/:chapter/:slug" element={<FilmSheet films={import.meta.glob("/src/films/*/*/Film.tsx")} />} />}
      <Route element={<Shell />}>
        <Route path="en">{pages()}</Route>
        {pages()}
      </Route>
    </Routes>
  )
}
