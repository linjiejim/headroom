import * as React from "react"
import { cn } from "@/lib/utils"
import type { TocContext } from "@/mdx/components"

/*
 * "本页内容": the ## sections of a long page, beside it on wide screens. A page provides `api` through
 * TocContext; every ## heading in its MDX registers itself (src/mdx/components.tsx H2).
 */
export type TocItem = { id: string; text: string }

export function useToc() {
  const [toc, setToc] = React.useState<TocItem[]>([])
  const api = React.useMemo<React.ContextType<typeof TocContext>>(
    () => ({
      register: (id: string, text: string) => {
        setToc((items) => (items.some((i) => i.id === id) ? items : [...items, { id, text }]))
        return () => setToc((items) => items.filter((i) => i.id !== id))
      },
    }),
    [],
  )
  return { toc, api }
}

export function TocAside({ toc }: { toc: TocItem[] }) {
  if (toc.length <= 1) return null
  return (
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
  )
}
