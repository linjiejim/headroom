/** The home page's cards: every chapter's sentence fits two lines, and has its drifting words (jim-learn/kit/testing). */
import { expect, it } from "vitest"
import { checkChapters } from "jim-learn/kit/testing"
import { curriculum } from "@/curriculum/curriculum"

it("words that fit the chapter cards", () => {
  expect(checkChapters(curriculum)).toEqual([])
})
