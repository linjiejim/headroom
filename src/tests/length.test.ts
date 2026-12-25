/**
 * What docs/AUTHORING.md says of a lesson's text and holds for every file: it stays short (「一节课的合同」, Han characters
 * outside the quizzes and guesses), the catalogue's minutes are the ones worked out from it (「时长怎么算」), and the
 * words handed to a question as a plain string hold no Markdown, which would show as source.
 */
import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { allMinutes, experiments, measure } from "../../scripts/minutes"

const MAX = 960
// only the paths: ?raw would hand back what the MDX plugin compiled, not the text
const lessons = Object.keys(import.meta.glob("/src/content/*/*.mdx"))

function hanzi(mdx: string): number {
  const text = mdx
    .replace(/^import .*$/gm, "")
    .replace(/<(Quiz|Guess|Predict)\b[\s\S]*?\n?\/>/g, "")
    .replace(/<Deeper\b[\s\S]*?<\/Deeper>/g, "")
  return text.match(/[\u4e00-\u9fff]/g)?.length ?? 0
}

describe("lesson length", () => {
  it.each(lessons)("%s", (path) => {
    const n = hanzi(readFileSync(`.${path}`, "utf8"))
    expect(n).toBeGreaterThan(300)
    expect(n).toBeLessThanOrEqual(MAX)
  })
})

describe("how long a lesson takes", () => {
  it("is what its film, text and experiments add up to: after changing them, run npm run minutes -- --write", () => {
    expect(allMinutes().filter((r) => r.minutes !== r.listed).map((r) => `${r.key}: ${r.listed} → ${r.minutes}`)).toEqual([])
  })

  it("counts text and questions, not headings or what is folded away, and only components that draw a <Lab>", () => {
    const mdx = [
      'import { UtilizationLab } from "@/widgets/queueing/UtilizationLab"\nimport { formatCount } from "@/lab"',
      "## 小标题",
      "正文四字",
      "| 表格 | 也算 |",
      '<Quiz\n  question="问题"\n  options={["甲", "乙"]}\n  answer={0}\n  explain="解释"\n/>',
      '<Deeper title="细究">\n\n折起来的\n\n</Deeper>',
      "<UtilizationLab />",
    ].join("\n\n")
    expect(measure(mdx)).toEqual({ text: 8, questions: 6 })
    expect(experiments(mdx)).toBe(1)
  })
})

describe("the words of a question", () => {
  it("hold no formulas or links: they are plain strings, and the reader would see the source", () => {
    const bad = lessons.flatMap((path) =>
      readFileSync(`.${path}`, "utf8")
        .split("\n")
        .filter((line) => /^\s*(question|options|explain)=/.test(line) && /\$[^$]+\$|\]\((\/|https?:)|\*\*/.test(line))
        .map((line) => `${path}: ${line.trim().slice(0, 60)}`),
    )
    expect(bad).toEqual([])
  })
})
