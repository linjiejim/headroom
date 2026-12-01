import * as React from "react"
import { useLocation } from "react-router-dom"
import { MDXProvider } from "@mdx-js/react"
import { Page, PageHeader } from "jim-learn/kit/ui"
import { HeadingIdContext, TocAside, TocContext, useMdxComponents, useToc } from "jim-learn/kit"
import Reference from "@/reference/reference.mdx"
import { REFERENCE_SECTIONS } from "./reference"

const idFor = (text: string) => REFERENCE_SECTIONS.find((s) => s.title === text)?.id

/** Numbers and formulas to keep at hand while estimating: one long page, each section linkable (/reference#nines). */
export function ReferencePage() {
  const { toc, api } = useToc()
  const mdxComponents = useMdxComponents()
  const { hash } = useLocation()
  // ⌘K and shared links point at a section: go there once the page has rendered
  React.useEffect(() => {
    if (!hash) return
    const id = decodeURIComponent(hash.slice(1))
    const t = setTimeout(() => document.getElementById(id)?.scrollIntoView({ block: "start" }), 0)
    return () => clearTimeout(t)
  }, [hash])
  return (
    <div className="flex justify-center">
      <Page width="narrow" className="mx-0 min-w-0">
        <PageHeader title="速查" info="延迟数量级、可用性、估算常用数和公式。点课程里的链接或按 ⌘K 都能跳到这里的某一节。" />
        <TocContext.Provider value={api}>
          <HeadingIdContext.Provider value={idFor}>
            <MDXProvider components={mdxComponents}>
              <article className="lesson">
                <Reference />
              </article>
            </MDXProvider>
          </HeadingIdContext.Provider>
        </TocContext.Provider>
      </Page>
      <TocAside toc={toc} />
    </div>
  )
}
