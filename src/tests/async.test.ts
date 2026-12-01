/**
 * The models behind the async chapter agree with the formulas the lessons quote.
 */
import { describe, expect, it } from "vitest"
import { mm1k, simulateQueue, dist } from "@/lab"
import { bufferTheory, buffering } from "@/widgets/async/buffering"
import { deliveryTheory, simulateDelivery } from "@/widgets/async/delivery"
import { paymentsTheory, simulatePayments } from "@/widgets/async/idempotency"
import { overload, overloadTheory } from "@/widgets/async/overload"

describe("buffering", () => {
  it("the backlog, the drops and the longest wait follow the fluid model", () => {
    for (const s of [
      { burst: 30, limit: 100_000 },
      { burst: 30, limit: 10_000 },
      { burst: 2, limit: 1000 },
    ]) {
      const r = buffering(s)
      const th = bufferTheory(s)
      expect(Math.abs(r.maxWaiting - th.backlog)).toBeLessThan(0.05 * th.backlog + 50)
      expect(Math.abs(r.dropped - th.dropped)).toBeLessThan(0.05 * th.dropped + 100)
      expect(Math.abs(r.maxWait - th.longestWait)).toBeLessThan(0.05 * th.longestWait + 0.1)
    }
  })
})

describe("overload", () => {
  it("M/M/1/K matches the simulation's queue limit", () => {
    for (const [lambda, cap] of [[80, 5], [120, 20]]) {
      const run = simulateQueue({ lambda, service: dist.exponential(0.01), capacity: cap, count: 200_000, seed: 2 })
      const th = mm1k(lambda, 0.01, cap + 1)
      expect(Math.abs(run.stats.rejected / run.stats.requests - th.blocked)).toBeLessThan(0.006)
      expect(Math.abs(run.stats.meanW - th.W) / th.W).toBeLessThan(0.03)
    }
  })

  it("an ever longer queue ends with zero goodput; skipping keeps some; a short bounded queue keeps nearly all", () => {
    const s = { load: 1.2, timeout: 1, limit: 30 }
    for (const strategy of ["grow", "skip", "bound"] as const) {
      const r = overload(strategy, s)
      const th = overloadTheory(strategy, s)
      expect(Math.abs(r.stats.goodput - th.goodput)).toBeLessThan(0.06 * 100)
    }
    expect(overload("grow", s).stats.goodput).toBe(0)
    // a bound longer than μ × timeout is no bound at all
    expect(overloadTheory("bound", { load: 1.2, timeout: 0.5, limit: 100 }).goodput).toBeLessThan(5)
  })
})

describe("delivery", () => {
  it("each crash costs half a batch: lost when committing first, duplicated when committing after, deduped with ids", () => {
    for (const mode of ["first", "after", "dedupe"] as const) {
      const s = { mode, batch: 20, crash: 1e-4 }
      const r = simulateDelivery(s)
      const th = deliveryTheory(s)
      const got = mode === "first" ? r.lost : mode === "after" ? r.duplicates : r.deduped
      const want = mode === "first" ? th.lost : mode === "after" ? th.duplicates : th.deduped
      expect(Math.abs(got - want)).toBeLessThan(0.25 * want)
      if (mode !== "first") expect(r.lost).toBe(0)
      if (mode !== "after") expect(r.duplicates).toBe(0)
    }
  })
})

describe("idempotency", () => {
  it("double charges follow the retry schedule and the replay tail; a window past both leaves none", () => {
    for (const s of [
      { keyed: false, window: 0, timeout: 0.5 },
      { keyed: true, window: 5, timeout: 0.5 },
      { keyed: true, window: 60, timeout: 1 },
    ]) {
      const r = simulatePayments(s)
      const th = paymentsTheory(s)
      expect(Math.abs(r.doubled - th.doubled)).toBeLessThan(0.08 * th.doubled + 2e-4)
    }
    expect(paymentsTheory({ keyed: true, window: 7 * 86_400, timeout: 0.5 }).doubled).toBeLessThan(1e-6)
  })
})
