import { cacheTheory, simulateCache, zipf, type CachePolicy, type CacheRun } from "@/lab"

/*
 * One stream of requests, three ways to decide what to throw out. 5000 keys with Zipf popularity (s 0.9),
 * 1000 requests a second for three minutes. Two things happen on the way:
 *   SCAN: at 60 s a report reads 6000 keys nobody else wants, 3000 a second for 2 s, alongside the traffic.
 *   SHIFT: at 120 s popularity moves: yesterday's hot keys go cold, a new set gets hot.
 * The normal requests are the same in every run (simulateCache keeps them in place), so the three hit-rate
 * lines differ only by policy. Hit rates count the normal requests only, not the scan's.
 *
 * Theory, for the calm first minute: LRU by Che's approximation, LFU converges to the most popular keys,
 * TTL by λp·ttl/(1 + λp·ttl), or its FIFO version when the cache fills before entries expire.
 */

export const KEYS = 5000
export const SKEW = 0.9
export const RATE = 1000
export const HORIZON = 180
export const SCAN = { at: 60, length: 6000, rate: 3000 }
export const SHIFT = { at: 120, by: 2500 }
export const POLICIES: { value: CachePolicy; label: string }[] = [
  { value: "lru", label: "LRU" },
  { value: "lfu", label: "LFU" },
  { value: "ttl", label: "TTL" },
]

export const Z = zipf(KEYS, SKEW)

export interface EvictionSettings {
  size: number
  ttl: number
  decay: boolean
}

export function runPolicy(policy: CachePolicy, s: EvictionSettings) {
  return simulateCache({
    keys: KEYS,
    skew: SKEW,
    popularity: Z,
    size: Math.round(s.size),
    policy,
    ttl: policy === "ttl" ? s.ttl : undefined,
    halfLife: policy === "lfu" && s.decay ? 10 : undefined,
    rate: RATE,
    count: RATE * HORIZON,
    scan: SCAN,
    shift: SHIFT,
    seed: 4,
  })
}

/** Hit rate of the normal requests (the scan's own keys left out) in bins of `dt` seconds. */
export function normalTimeline(run: CacheRun, dt = 2) {
  const bins = Math.ceil(HORIZON / dt)
  const hits = new Float64Array(bins)
  const reqs = new Float64Array(bins)
  for (let i = 0; i < run.n; i++) {
    if (run.key[i] >= run.keys) continue
    const b = Math.floor(run.time[i] / dt)
    if (b >= bins) break
    reqs[b]++
    hits[b] += run.hit[i]
  }
  return Array.from(reqs, (r, b) => [b * dt + dt / 2, r ? hits[b] / r : Number.NaN] as [number, number])
}

/** Hit rate of the normal requests arriving in [a, b). */
export function hitBetween(run: CacheRun, a: number, b: number) {
  let hits = 0
  let n = 0
  for (let i = 0; i < run.n; i++) {
    const t = run.time[i]
    if (t < a || run.key[i] >= run.keys) continue
    if (t >= b) break
    hits += run.hit[i]
    n++
  }
  return n ? hits / n : Number.NaN
}

/** Steady-state theory for the calm first minute. */
export function theoryOf(policy: CachePolicy, s: EvictionSettings) {
  if (policy === "lru") return cacheTheory.lru(Z, s.size).hitRate
  if (policy === "lfu") return cacheTheory.lfu(Z, s.size)
  return cacheTheory.ttl(Z, RATE, s.ttl, s.size).hitRate
}

/** The phases the readouts quote: calm, during the scan, the twenty seconds after popularity moved, the end. */
export const PHASES = [
  { label: "平时", a: 20, b: 60 },
  { label: "扫描那 2 秒", a: 60, b: 62 },
  { label: "热度变后 20 秒", a: 120, b: 140 },
  { label: "最后 20 秒", a: 160, b: 180 },
]
