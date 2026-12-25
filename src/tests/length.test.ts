/** A lesson's text stays short (docs/AUTHORING.md「一节课的合同」): Han characters outside the quizzes and guesses. */
import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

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
