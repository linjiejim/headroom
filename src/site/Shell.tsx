import { Hash, TableProperties } from "lucide-react"
import { Shell as CourseShell, type NavPage, type SearchGroup } from "jim-learn/kit"
import { REFERENCE_SECTIONS, referencePath } from "@/site/reference"

/*
 * The kit's shell with this course's own page (速查) in the sidebar and ⌘K, and the reference sections as a
 * ⌘K group. 首页 and 术语表 are the kit's.
 */
const pages = (): NavPage[] => [{ path: "/reference", label: "速查", icon: TableProperties, keywords: ["reference", "cheat sheet", "速查表", "延迟数字", "几个 9", "公式"] }]

const search = (): SearchGroup[] => [
  {
    heading: "速查",
    items: REFERENCE_SECTIONS.map((r) => ({ value: `reference ${r.title}`, label: r.title, to: referencePath(r.id), icon: <Hash />, hint: "速查", keywords: r.keywords })),
  },
]

/** The home page takes the whole width, with the sidebar folded away and a top bar of its own (jim-learn/kit's HomePage). */
const wide = (path: string) => (path === "/" ? { topBar: false } : false)

export function Shell() {
  return <CourseShell pages={pages} search={search} wide={wide} />
}
