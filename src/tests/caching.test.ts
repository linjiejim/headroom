/**
 * The models behind the caching chapter agree with the formulas the lessons quote, and show the failure
 * modes the lessons describe.
 */
import { describe, expect, it } from "vitest"
import { cacheTheory } from "@/lab"
import { PHASES, hitBetween, runPolicy, theoryOf } from "@/widgets/caching/eviction"
import { lruCurve, popularity, simHit, sizeFor } from "@/widgets/caching/hitrate"
import { invalidationTheory, simulateInvalidation } from "@/widgets/caching/invalidation"
import { LAMBDA, STEADY_HIT, minHit, stampede } from "@/widgets/caching/stampede"

describe("hit rate", () => {
  it("the swept Che curve and the simulated LRU agree", () => {
    const z = popularity(1)
    const curve = lruCurve(z)
    for (const size of [100, 1000, 4000]) {
      const th = cacheTheory.lru(z, size).hitRate
      expect(Math.abs(simHit(1, size) - th)).toBeLessThan(0.006)
      // the curve passes through the same point
      const i = curve.findIndex(([c]) => c >= size)
      expect(Math.abs(curve[i][1] - th)).toBeLessThan(0.03)
    }
    expect(sizeFor(curve, 0.5)).toBeLessThan(sizeFor(curve, 0.9))
  })
})

describe("eviction", () => {
  it("in the calm minute every policy sits on its theory; the scan hurts LRU, the shift hurts LFU", () => {
    const s = { size: 300, ttl: 10, decay: false }
    const lru = runPolicy("lru", s)
    const lfu = runPolicy("lfu", s)
    const ttl = runPolicy("ttl", s)
    for (const [run, p] of [[lru, "lru"], [lfu, "lfu"], [ttl, "ttl"]] as const) expect(Math.abs(hitBetween(run, PHASES[0].a, PHASES[0].b) - theoryOf(p, s))).toBeLessThan(0.02)
    expect(hitBetween(lru, 60, 62)).toBeLessThan(0.7 * hitBetween(lru, 20, 60))
    expect(hitBetween(lfu, 60, 62)).toBeGreaterThan(hitBetween(lfu, 20, 60) - 0.03)
    expect(hitBetween(lfu, 120, 140)).toBeLessThan(0.6 * hitBetween(lfu, 20, 60))
    const fading = runPolicy("lfu", { ...s, decay: true })
    expect(hitBetween(fading, 120, 140)).toBeGreaterThan(hitBetween(lfu, 120, 140) + 0.1)
  })
})

describe("invalidation", () => {
  it("delete-then-write leaves stale values often, write-then-delete rarely, the second delete caps their life", () => {
    const s = { reads: 500, ttl: 60 }
    const delWrite = simulateInvalidation("del-write", s)
    const writeDel = simulateInvalidation("write-del", s)
    const double = simulateInvalidation("double", s)
    expect(delWrite.stuck).toBeGreaterThan(0.15)
    expect(delWrite.stuck).toBeLessThan(invalidationTheory("del-write", s).raceBound)
    expect(writeDel.stuck).toBeLessThan(0.01)
    expect(double.longest).toBeLessThan(1)
    // a stuck value lives until the next write or the expiry
    expect(Math.abs(delWrite.stuckLife - invalidationTheory("del-write", s).stuckLife) / invalidationTheory("del-write", s).stuckLife).toBeLessThan(0.1)
    // a short TTL caps it
    expect(simulateInvalidation("del-write", { reads: 500, ttl: 3 }).longest).toBeLessThan(3.5)
  })
})

describe("stampede", () => {
  it("a small database never recovers from an empty cache without coalescing; with it, or with room, it does", () => {
    expect(minHit(400)).toBeCloseTo(0.8, 12)
    const stuck = stampede({ flush: true, coalesce: false, capacity: 400 })
    expect(Math.abs(stuck.hitBefore - STEADY_HIT)).toBeLessThan(0.02)
    expect(Math.abs(stuck.queriesBefore - LAMBDA * (1 - STEADY_HIT)) / (LAMBDA * (1 - STEADY_HIT))).toBeLessThan(0.15)
    expect(stuck.recovery).toBe(Infinity)
    expect(stuck.wasted).toBeGreaterThan(0.8)
    expect(stampede({ flush: true, coalesce: true, capacity: 400 }).recovery).toBeLessThan(15)
    expect(stampede({ flush: true, coalesce: false, capacity: 1200 }).recovery).toBeLessThan(15)
  })
})
