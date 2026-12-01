import * as React from "react"
import { Route, Routes } from "react-router"
import { ChapterPage, GlossaryPage, LessonPage, NotFoundPage } from "jim-learn/kit"
import { FilmSheet } from "jim-learn/kit/films"
import { HomePage } from "@/site/HomePage"
import { SITE } from "@/site/site.config"
import { Shell } from "@/site/Shell"

// The reference page loads on demand: it pulls in its tables and KaTeX.
const ReferencePage = React.lazy(() => import("@/site/ReferencePage").then((m) => ({ default: m.ReferencePage })))
const later = (el: React.ReactNode) => <React.Suspense fallback={<div className="min-h-dvh" aria-busy="true" />}>{el}</React.Suspense>

/** The site's pages: at the root in Chinese, and under /en in English once English is published (in development already). */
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
        {/* not published yet: on the live site /en/… falls through to the Chinese 404 instead of a half-English page */}
        {(import.meta.env.DEV || SITE.published.en) && <Route path="en">{pages()}</Route>}
        {pages()}
      </Route>
    </Routes>
  )
}
