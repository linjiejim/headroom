/**
 * The case chapter: every case can be grown to its end with the options that work, every decision has a
 * wrong option, and the models behind the readouts agree with their theory.
 */
import { describe, expect, it } from "vitest"
import type { CaseDef, Choices } from "@/widgets/cases/CaseLab"
import { CHAT, offlineTheory, phoneAboveTheory, simulateGroup, simulateOffline } from "@/widgets/cases/chat"
import { FEED, pipelineTheory, pipelineWaitSim, rates, slowestSim, slowestTheory } from "@/widgets/cases/feed"
import { FLASH_SALE, oversellTheory, simulateOversell } from "@/widgets/cases/flashsale"
import { ANSWER, LLM_FEATURE, capacity, hammering, inFlightTheory, limiterTheory, monthly, simulateInFlight, simulateLimiter } from "@/widgets/cases/llm"
import { CLAIMS } from "@/widgets/cases/review"
import { ACTIVE, SHORTENER, duplicates, hitSim, hitTheory, linksAfter3y, movedTheory, movedTraffic } from "@/widgets/cases/shortener"

const close = (a: number, b: number, rel: number) => expect(Math.abs(a - b) / Math.abs(b), `${a} vs ${b}`).toBeLessThan(rel)

describe("growing a case", () => {
  for (const def of [SHORTENER, FEED, CHAT, FLASH_SALE, LLM_FEATURE] as CaseDef[]) {
    it(`${def.title}: every decision has a right and a wrong option, and the right ones reach the end`, () => {
      const choices: Choices = []
      def.milestones.forEach((m, k) => {
        expect(m.at).toBeGreaterThanOrEqual(def.traffic.min)
        if (k > 0) expect(m.at).toBeGreaterThan(def.milestones[k - 1].at)
        const right = m.options.filter((o) => def.works(k, o.id, choices))
        const wrong = m.options.filter((o) => !def.works(k, o.id, choices))
        expect(right.length).toBeGreaterThan(0)
        expect(wrong.length).toBeGreaterThan(0)
        for (const o of wrong) expect(def.evaluate(m.at, [...choices, o.id], k).tone).toBe("bad")
        choices.push(right[0].id)
        expect(def.evaluate(m.at, choices, k).tone).not.toBe("bad")
      })
      expect(def.evaluate(def.traffic.max, choices, null).tone).not.toBe("bad")
    })
  }
})

describe("url shortener", () => {
  it("duplicate codes follow the birthday problem; cache hit rates and moved keys match their theory", () => {
    const n = linksAfter3y(100)
    close(duplicates(n, 62 ** 6), (n * n) / (2 * 62 ** 6), 0.01)
    close(duplicates(1e6, 1e6), 1e6 / Math.E, 0.01)
    close(hitSim(2000), hitTheory(2000), 0.02)
    close(hitSim(ACTIVE), hitTheory(ACTIVE), 0.02)
    expect(Math.abs(movedTraffic("mod") - movedTheory.mod)).toBeLessThan(0.03)
    expect(Math.abs(movedTraffic("ring") - movedTheory.ring)).toBeLessThan(0.05)
  })
})

describe("news feed", () => {
  it("push costs reads/posts times less than pull; a celebrity in the pipeline is an M/G/1; a fan-out waits for its slowest node", () => {
    const r = rates(1e6)
    close((r.reads * 200) / (r.posts * 200 + r.reads), 200 / (200 / 20 + 1), 1e-9)
    for (const celeb of [true, false]) close(pipelineWaitSim(1e7, celeb), pipelineTheory(1e7, celeb).wait, 0.12)
    close(pipelineTheory(1e7, true).celeb, 15, 1e-9)
    for (const k of [1, 6, 14]) close(slowestSim(k), slowestTheory(k), 0.03)
  })
})

describe("chat", () => {
  it("phone clocks put replies above their cause as the offsets predict; sequence numbers never do; offline spells are memoryless", () => {
    const g = simulateGroup()
    expect(Math.abs(g.phoneAbove - phoneAboveTheory())).toBeLessThan(0.03)
    expect(g.seqAbove).toBe(0)
    expect(g.recvSwapped).toBeGreaterThan(0)
    const o = simulateOffline()
    expect(Math.abs(o.pushLost - offlineTheory.pushLost)).toBeLessThan(0.01)
    expect(Math.abs(o.retryLost - offlineTheory.retryLost)).toBeLessThan(0.01)
    close(o.storeDelay, offlineTheory.storeDelay, 0.05)
  })
})

describe("flash sale", () => {
  it("read-then-write sells each unit to 1 + λ·gap buyers", () => {
    for (const lambda of [10, 100, 300, 1000]) close(simulateOversell(lambda), oversellTheory(lambda), 0.05)
  })
})

describe("review", () => {
  it("two of the nine claims hold, and every check computes", () => {
    expect(CLAIMS.filter((c) => c.holds)).toHaveLength(2)
    for (const c of CLAIMS) {
      const k = c.check()
      expect(k.line.length).toBeGreaterThan(20)
      expect(k.line).not.toMatch(/NaN|Infinity|undefined/)
    }
  })
})

describe("llm feature", () => {
  it("answers in flight are λT; the limiter answers capacity ÷ λ; retries can't make capacity; the bill matches the lesson", () => {
    expect(ANSWER).toBe(21)
    for (const x of [0.5, 5, 10]) close(simulateInFlight(x), inFlightTheory(x), 0.06)
    close(simulateLimiter(10), limiterTheory(10), 0.03)
    close(simulateLimiter(4), 1, 0.02)
    close(capacity(), 6.67, 0.001)
    const h = hammering(10)
    close(h.fail, 1 / 3, 0.001)
    // the tries that get through are the capacity, whatever is thrown at it
    close(h.tries * (1 - h.fail ** 0.25), capacity(), 1e-9)
    close(monthly(30, "big"), 498_000, 0.01)
    close(monthly(30, "route"), 84_000, 0.01)
  })
})
