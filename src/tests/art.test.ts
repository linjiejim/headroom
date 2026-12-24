/** The drawings on the chapter pages' cards: one for every lesson and none left over, each of them sound (jim-learn/kit/testing). */
import { expect, it } from "vitest"
import { checkArt } from "jim-learn/kit/testing"
import { course } from "@/course"

it("every lesson has its drawing", async () => {
  expect(await checkArt(course)).toEqual([])
})
