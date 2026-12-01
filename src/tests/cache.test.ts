/**
 * The cache simulator agrees with what theory knows about each policy when popularity holds still, keeps
 * its own books (never more entries than it has room for), and shows the failure modes the lessons are about.
 */
import { describe, expect, it } from "vitest"
import { cacheTheory, cacheTimeline, simulateCache, zipf } from "@/lab"

const KEYS = 5000
const SKEW = 0.9
const z = zipf(KEYS, SKEW)
const base = { keys: KEYS, skew: SKEW, popularity: z, count: 300_000, seed: 3 } as const

/** Hit rate of the normal requests (not the scan's) arriving in [a, b). */
function normalHitRate(run: ReturnType<typeof simulateCache>, a: number, b: number) {
  let hits = 0
  let n = 0
  for (let i = 0; i < run.n; i++) {
    if (run.time[i] < a || run.time[i] >= b || run.key[i] >= run.keys) continue
    hits += run.hit[i]
    n++
  }
  return hits / n
}

describe("cache policies against theory", () => {
  it("LFU converges to the most popular keys: hit rate = their share of requests", () => {
    for (const size of [50, 500]) {
      const run = simulateCache({ ...base, size, policy: "lfu", warmup: 0.3 })
      expect(Math.abs(run.stats.hitRate - cacheTheory.lfu(z, size))).toBeLessThan(0.005)
    }
  })

  it("LRU follows Che's approximation", () => {
    for (const size of [50, 500]) {
      const run = simulateCache({ ...base, size, policy: "lru" })
      expect(Math.abs(run.stats.hitRate - cacheTheory.lru(z, size).hitRate)).toBeLessThan(0.005)
    }
    // and LRU never beats keeping the top keys
    expect(cacheTheory.lru(z, 200).hitRate).toBeLessThan(cacheTheory.lfu(z, 200))
    expect(cacheTheory.lru(z, KEYS).hitRate).toBe(1)
  })

  it("TTL: each key hits λp·ttl / (1 + λp·ttl) of the time, and the cache holds what theory says", () => {
    for (const ttl of [0.1, 1]) {
      const run = simulateCache({ ...base, size: KEYS, policy: "ttl", ttl, rate: 1000 })
      const th = cacheTheory.ttl(z, 1000, ttl)
      expect(Math.abs(run.stats.hitRate - th.hitRate)).toBeLessThan(0.006)
      expect(Math.abs(run.stats.meanHeld - th.held) / th.held).toBeLessThan(0.02)
    }
  })

  it("hit rate grows with diminishing returns as the cache grows", () => {
    // each extra 100 entries buys less than the 100 before
    const h = [100, 200, 300, 400].map((size) => cacheTheory.lru(z, size).hitRate)
    for (let i = 2; i < h.length; i++) expect(h[i] - h[i - 1]).toBeLessThan(h[i - 1] - h[i - 2])
  })
})

describe("cache books and failure modes", () => {
  it("never holds more than it has room for; hits + misses = requests", () => {
    for (const policy of ["lru", "lfu", "ttl"] as const) {
      const run = simulateCache({ ...base, count: 50_000, size: 100, policy, ttl: policy === "ttl" ? 0.5 : undefined, scan: { at: 20, length: 300 }, flush: [35] })
      expect(Math.max(...run.held)).toBeLessThanOrEqual(100)
      expect(run.stats.hits + run.stats.misses).toBe(run.stats.requests)
      // a key asked for for the first time is always a miss
      const seen = new Set<number>()
      for (let i = 0; i < run.n; i++) {
        if (!seen.has(run.key[i])) expect(run.hit[i]).toBe(0)
        seen.add(run.key[i])
      }
    }
  })

  it("the same requests whatever the policy, so runs can be compared one by one", () => {
    const a = simulateCache({ ...base, count: 10_000, size: 100, policy: "lru" })
    const b = simulateCache({ ...base, count: 10_000, size: 100, policy: "lfu", flush: [3] })
    expect(Array.from(a.key)).toEqual(Array.from(b.key))
    expect(Array.from(a.time)).toEqual(Array.from(b.time))
  })

  it("a scan pushes LRU's hot keys out; LFU does not let it in", () => {
    // 6000 one-off keys at 3000 a second for 2 s, alongside the normal 1000 a second
    const opts = { ...base, count: 120_000, size: 300, scan: { at: 60, length: 6000, rate: 3000 } } as const
    const lru = simulateCache({ ...opts, policy: "lru" })
    const lfu = simulateCache({ ...opts, policy: "lfu" })
    expect(lru.n).toBe(126_000)
    expect(normalHitRate(lru, 60, 62)).toBeLessThan(0.75 * normalHitRate(lru, 50, 60))
    expect(Math.abs(normalHitRate(lfu, 60, 62) - normalHitRate(lfu, 50, 60))).toBeLessThan(0.03)
    // and the normal requests are the same ones with or without the scan
    const plain = simulateCache({ ...base, count: 120_000, size: 300, policy: "lru" })
    const normal = Array.from(lru.time).filter((_, i) => lru.key[i] < KEYS)
    expect(normal).toEqual(Array.from(plain.time))
  })

  it("when popularity moves, LRU adapts at once and LFU clings to yesterday's keys unless its counts fade", () => {
    const opts = { ...base, count: 200_000, size: 200, shift: { at: 100, by: 2500 } } as const
    const lru = simulateCache({ ...opts, policy: "lru" })
    const lfu = simulateCache({ ...opts, policy: "lfu" })
    const fading = simulateCache({ ...opts, policy: "lfu", halfLife: 5 })
    const rate = (run: ReturnType<typeof simulateCache>, a: number, b: number) => cacheTimeline(run, a, b, 1).hitRate[0]
    expect(Math.abs(rate(lru, 100, 110) - rate(lru, 80, 100))).toBeLessThan(0.03)
    expect(rate(lfu, 100, 110)).toBeLessThan(0.6 * rate(lru, 100, 110))
    expect(rate(lfu, 190, 200)).toBeLessThan(rate(lfu, 80, 100) - 0.05)
    expect(rate(fading, 100, 110)).toBeGreaterThan(rate(lfu, 100, 110) + 0.15)
  })

  it("after a flush the backend takes every request until the hot keys are back", () => {
    const run = simulateCache({ ...base, count: 100_000, size: 500, policy: "lru", flush: [50] })
    const tl = cacheTimeline(run, 49.8, 50.6, 8)
    expect(tl.hitRate[2]).toBeLessThan(tl.hitRate[0] / 2)
    expect(tl.misses[2]).toBeGreaterThan(2 * tl.misses[0])
    expect(cacheTimeline(run, 60, 100, 1).hitRate[0]).toBeGreaterThan(cacheTimeline(run, 10, 50, 1).hitRate[0] - 0.01)
  })
})

describe("a TTL cache that fills up", () => {
  it("behaves like FIFO: the TTL formula with the shorter time that fills exactly `size` entries", () => {
    for (const size of [100, 500]) {
      const run = simulateCache({ ...base, size, policy: "ttl", ttl: 60, rate: 1000 })
      const th = cacheTheory.ttl(z, 1000, 60, size)
      expect(th.T).toBeLessThan(60)
      expect(Math.abs(run.stats.hitRate - th.hitRate)).toBeLessThan(0.006)
    }
    // with room to spare the size changes nothing
    expect(cacheTheory.ttl(z, 1000, 0.1, KEYS).hitRate).toBeCloseTo(cacheTheory.ttl(z, 1000, 0.1).hitRate, 12)
  })
})
