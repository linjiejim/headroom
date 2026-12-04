/**
 * Every slider in a lab must move something besides its own value: dragged to either end, the lab's words,
 * curves or bars change. lessons.test only checks that nothing breaks at the ends, so a slider that does nothing
 * passed it; to a learner it reads as a bug (the case labs once opened with theirs stuck on the first decision).
 * A slider that is inert for a reason right now says so by being disabled, and is skipped here. Run one chapter with
 *   npx vitest run src/tests/sliders.test.tsx -t "cases/"
 */
import type * as React from "react"
import { describe, expect, it } from "vitest"
import { act, cleanup, fireEvent } from "@testing-library/react"
import { renderLesson } from "jim-learn/kit/testing"
import { LESSONS } from "@/curriculum/curriculum"
import { course } from "@/course"

const modules = import.meta.glob<{ default: React.ComponentType }>("/src/content/*/*.mdx")

const SHAPE_ATTRS = ["d", "points", "x", "y", "x1", "x2", "y1", "y2", "cx", "cy", "r", "width", "height"]

/** The slider's own field: the nearest ancestor that also holds its label and printed value. */
function fieldOf(input: HTMLInputElement, lab: Element): Element {
  for (let el = input.parentElement; el && el !== lab; el = el.parentElement) {
    if ([...el.querySelectorAll("label")].some((l) => l.htmlFor === input.id)) return el
  }
  return input
}

/** Everything a learner could see change in the lab, leaving out the slider's own field. */
function snapshot(lab: Element, field: Element): string {
  const parts: string[] = []
  const walk = document.createTreeWalker(lab, NodeFilter.SHOW_TEXT)
  while (walk.nextNode()) if (!field.contains(walk.currentNode)) parts.push(walk.currentNode.nodeValue ?? "")
  for (const shape of lab.querySelectorAll("svg *")) {
    if (!field.contains(shape)) parts.push(SHAPE_ATTRS.map((a) => shape.getAttribute(a) ?? "").join(","))
  }
  return parts.join("¦")
}

describe("sliders", () => {
  for (const { key } of LESSONS) {
    const load = modules[`/src/content/${key}.mdx`]
    it.skipIf(!load)(`${key}: every lab slider moves something`, async () => {
      const { default: Content } = await load!()
      const { container } = renderLesson(Content, { course })
      const dead: string[] = []
      for (const lab of container.querySelectorAll("[data-lab]")) {
        for (const input of lab.querySelectorAll<HTMLInputElement>("input[type=range]")) {
          if (input.disabled) continue
          const field = fieldOf(input, lab)
          const seen = new Set([snapshot(lab, field)])
          for (const value of [input.min, input.max]) {
            act(() => {
              fireEvent.change(input, { target: { value } })
            })
            seen.add(snapshot(lab, field))
          }
          const label = [...field.querySelectorAll("label")].map((l) => l.textContent).join("") || input.id
          if (seen.size === 1) dead.push(`${lab.querySelector("header")?.textContent ?? "lab"} › ${label}`)
        }
      }
      expect(dead).toEqual([])
      cleanup()
    })
  }
})
