/**
 * The models of the「韧性」chapter: each simulation against the theory its lesson quotes.
 */
import { describe, expect, it } from "vitest"
import { simulateTimeout, timeoutTheory } from "@/widgets/resilience/timeout"
import { completions, herdTheory, loadTheory, simulateHerd, simulateLoad } from "@/widgets/resilience/retry"
import { LIMIT, limitBound, simulateLimit } from "@/widgets/resilience/limit"
import { breakerMeans, breakerTheory } from "@/widgets/resilience/breaker"
import { metaTheory, simulateMeta } from "@/widgets/resilience/metastable"
import { atLeastShare } from "@/widgets/resilience/stats"

describe("timeouts", () => {
  it("threads held follow Little's law, and timeouts cut off the tail", () => {
    for (const tau of [0.1, 1, 5]) {
      const sim = simulateTimeout(tau)
      const th = timeoutTheory(tau)
      expect(Math.abs(sim.held - th.held) / th.held).toBeLessThan(0.05)
      expect(Math.abs(sim.killed - th.killed)).toBeLessThan(0.005)
    }
  })

  it("a long timeout with stuck calls exhausts the pool", () => {
    const th = timeoutTheory(30)
    expect(th.load).toBeGreaterThan(1)
    expect(simulateTimeout(30).p99).toBeGreaterThan(5)
  })
})

describe("retries", () => {
  it("during an outage every request makes 1 + r attempts, or 1 + budget", () => {
    const plain = { outage: 8, max: 3, base: 0.2, jitter: false, budget: false }
    expect(simulateLoad(plain).perRequest).toBeCloseTo(loadTheory(plain).perRequest, 1)
    const budget = { ...plain, budget: true }
    expect(Math.abs(simulateLoad(budget).perRequest - loadTheory(budget).perRequest)).toBeLessThan(0.1)
  })

  it("synchronized clients without jitter go exactly as the staircase says; jitter is faster and cheaper", () => {
    const none = simulateHerd(100, "none")
    const th = herdTheory(100)
    expect(none.attempts).toBe(th.attempts)
    expect(none.finish).toBeCloseTo(th.finish, 6)
    const full = simulateHerd(100, "full")
    expect(full.finish).toBeLessThan(none.finish / 10)
    expect(full.attempts).toBeLessThan(none.attempts)
    expect(completions(full).at(-1)![1]).toBe(100)
  })
})

describe("rate limiting", () => {
  it("each limiter stays within its bound; the fixed window lets nearly twice the limit through across a boundary", () => {
    for (const kind of ["fixed", "sliding", "token", "leaky"] as const) {
      const run = simulateLimit(kind, 200, 50)
      expect(run.maxPerSecond).toBeLessThanOrEqual(limitBound(kind, 50).perSecond)
    }
    expect(simulateLimit("fixed", 200, 50).maxPerSecond).toBeGreaterThan(1.6 * LIMIT)
    expect(simulateLimit("sliding", 200, 50).maxPerSecond).toBeLessThanOrEqual(LIMIT)
    expect(simulateLimit("leaky", 200, 50).maxDelay).toBeLessThanOrEqual(limitBound("leaky", 50).delay + 1e-9)
  })
})

describe("circuit breakers", () => {
  it("cuts the calls into a dead dependency to about the theory, and lags the recovery by about half a cooldown", () => {
    const s = { enabled: true, threshold: 0.5, cooldown: 5, noise: 0.02 }
    const m = breakerMeans(s)
    const th = breakerTheory(s)
    expect(Math.abs(m.reached - th.reached) / th.reached).toBeLessThan(0.15)
    expect(Math.abs(m.lag - th.lag)).toBeLessThan(0.8)
    expect(breakerMeans({ ...s, enabled: false }).reached).toBeGreaterThan(1800)
  })

  it("trips on noise when the threshold sits near the background error rate", () => {
    expect(breakerMeans({ enabled: true, threshold: 0.15, cooldown: 2, noise: 0.1 }).falseTrips).toBeGreaterThan(1)
    expect(atLeastShare(20, 0.1, 0.03)).toBeCloseTo(0.1198, 3)
  })
})

describe("metastability", () => {
  it("with retries a long enough slowdown locks the service at ρ(1 + r) of capacity, with no goodput", () => {
    const s = { retries: 2, trigger: 2.5, remedy: "none" as const }
    const run = simulateMeta(s)
    expect(Number.isNaN(run.recovered)).toBe(true)
    expect(run.goodput).toBeLessThan(10)
    expect(Math.abs(run.load - metaTheory(s).stuckLoad)).toBeLessThan(0.1)
  })

  it("recovers without retries, after a short trigger, or when load is shed and expired work dropped", () => {
    expect(simulateMeta({ retries: 0, trigger: 2.5, remedy: "none" }).recovered).toBeGreaterThan(0)
    expect(simulateMeta({ retries: 2, trigger: 1, remedy: "none" }).recovered).toBeGreaterThanOrEqual(0)
    expect(simulateMeta({ retries: 2, trigger: 2.5, remedy: "shed+drop" }).recovered).toBeGreaterThan(0)
    expect(Number.isNaN(simulateMeta({ retries: 2, trigger: 2.5, remedy: "backoff" }).recovered)).toBe(true)
  })
})
