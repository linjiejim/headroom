import { rng, zipf, type Zipf } from "./random"

/*
 * A cache in front of a backend, fed by a Zipf request stream: which requests hit, which miss and go to the
 * backend, and how many entries the cache holds, request by request. Three policies decide what to throw
 * out when it is full:
 *
 * - "lru": the entry used longest ago.
 * - "lfu": the entry asked for least often. Counts are kept for every key, also after eviction, and a new
 *   key only gets in if it has been asked for more often than the least popular entry (frequency-based
 *   admission, as in TinyLFU), so a one-off scan cannot push the hot keys out. `halfLife` makes it forget.
 * - "ttl": every entry expires `ttl` seconds after it was fetched and is dropped then; when full, the one
 *   closest to expiring goes first (with one ttl for all, that is the oldest: FIFO).
 *
 * A ttl can also be given with "lru" or "lfu": entries then also go stale `ttl` after they were fetched (a
 * stale entry is a miss and is fetched again; it takes space until then, like a lazily expiring cache).
 *
 * Requests arrive as a Poisson stream at `rate` per second, so the timeline is in seconds and a ttl is a
 * time. Seeded: the same options give the same requests, and a scan, a flush or a change of policy leaves
 * every other request where it was, so two runs can be compared request by request.
 */

export type CachePolicy = "lru" | "lfu" | "ttl"

export interface CacheSimOptions {
  /** Distinct keys. Key 0 is the most popular, then 1, … (Zipf). */
  keys: number
  /** Zipf exponent: 0 = every key equally popular, about 0.6–1.2 for real web and storage traffic. */
  skew: number
  /** Entries the cache holds. */
  size: number
  policy: CachePolicy
  /** Seconds an entry stays valid after it was fetched. Required for "ttl" (without it "ttl" is FIFO); optional for the others. */
  ttl?: number
  /** Requests per second. Default 1000. */
  rate?: number
  /** Number of normal requests (a scan adds its own). Default 100 000. */
  count?: number
  seed?: number
  /** Share of the first requests left out of the statistics, while the cache fills. Default 0.1. */
  warmup?: number
  /**
   * A one-off scan (a report, a backup, a crawler) running alongside the normal traffic: from `at` seconds on,
   * `length` requests at a steady `rate` per second (default: the normal rate), each for a different key
   * nobody asks for again. The normal requests stay exactly where they were without it.
   */
  scan?: { at: number; length: number; rate?: number }
  /** Popularity moves at `at` seconds: what was asked for as rank r is now key (r + by) mod keys. Yesterday's hot keys go cold. */
  shift?: { at: number; by: number }
  /** Times (seconds) at which the cache is emptied: a restart, a flush, a new cluster. */
  flush?: number[]
  /** For "lfu": counts halve every `halfLife` seconds, so old popularity fades. Default: never. */
  halfLife?: number
  /** The popularity to draw from, when the widget already has zipf(keys, skew) (it costs O(keys) to build). */
  popularity?: Zipf
}

export interface CacheStats {
  requests: number
  hits: number
  misses: number
  hitRate: number
  /** Misses per second: the load the backend sees. */
  backendRate: number
  /** Mean entries held. */
  meanHeld: number
}

export interface CacheRun {
  n: number
  keys: number
  size: number
  time: Float64Array
  /** Key asked for: 0 … keys − 1; the scan's keys are keys, keys + 1, … */
  key: Int32Array
  hit: Uint8Array
  /** Entries in the cache right after each request. */
  held: Int32Array
  stats: CacheStats
}

export function simulateCache(opts: CacheSimOptions): CacheRun {
  const keys = Math.max(1, Math.floor(opts.keys))
  const size = Math.max(1, Math.floor(opts.size))
  const normal = Math.max(1, Math.floor(opts.count ?? 100_000))
  const reqRate = Math.max(1e-9, opts.rate ?? 1000)
  const seed = opts.seed ?? 7
  const ttl = opts.ttl ?? Infinity
  const pop = opts.popularity && opts.popularity.n === keys && opts.popularity.s === opts.skew ? opts.popularity : zipf(keys, opts.skew)
  const rt = rng(seed)
  const rk = rng(seed * 7919 + 1)
  const scanLen = Math.max(0, Math.floor(opts.scan?.length ?? 0))
  const scanAt = opts.scan?.at ?? Infinity
  const scanGap = 1 / Math.max(1e-9, opts.scan?.rate ?? reqRate)
  const total = keys + scanLen
  const flushes = [...(opts.flush ?? [])].sort((a, b) => a - b)

  // the scan's requests that fall before the last normal one are merged in, so the row count is known only at the end
  const cap = normal + scanLen
  const time = new Float64Array(cap)
  const key = new Int32Array(cap)
  const hit = new Uint8Array(cap)
  const held = new Int32Array(cap)

  const inCache = new Uint8Array(total)
  const expiry = new Float64Array(total)
  let count = 0

  // lru: a doubly linked list, most recent at the head
  const prev = new Int32Array(total).fill(-1)
  const next = new Int32Array(total).fill(-1)
  let headK = -1
  let tailK = -1
  const unlink = (k: number) => {
    const p = prev[k]
    const q = next[k]
    if (p >= 0) next[p] = q
    else headK = q
    if (q >= 0) prev[q] = p
    else tailK = p
    prev[k] = next[k] = -1
  }
  const pushFront = (k: number) => {
    prev[k] = -1
    next[k] = headK
    if (headK >= 0) prev[headK] = k
    headK = k
    if (tailK < 0) tailK = k
  }

  // lfu: decayed counts for every key, and a min-heap of the cached keys by count
  const score = new Float64Array(total)
  const heap = new Int32Array(size)
  const pos = new Int32Array(total).fill(-1)
  let heapN = 0
  const less = (a: number, b: number) => score[a] < score[b] || (score[a] === score[b] && a > b)
  const place = (i: number, k: number) => {
    heap[i] = k
    pos[k] = i
  }
  const siftUp = (i: number) => {
    const k = heap[i]
    while (i > 0) {
      const p = (i - 1) >> 1
      if (!less(k, heap[p])) break
      place(i, heap[p])
      i = p
    }
    place(i, k)
  }
  const siftDown = (i: number) => {
    const k = heap[i]
    for (;;) {
      const l = 2 * i + 1
      if (l >= heapN) break
      const r = l + 1
      const m = r < heapN && less(heap[r], heap[l]) ? r : l
      if (!less(heap[m], k)) break
      place(i, heap[m])
      i = m
    }
    place(i, k)
  }
  const ln2 = Math.LN2
  let weight = 1
  let weightAt = 0

  // ttl: a ring of cached keys in the order they were fetched, which is the order they expire
  const ring = new Int32Array(size)
  let ringHead = 0
  let ringLen = 0

  const clear = () => {
    inCache.fill(0)
    count = 0
    if (opts.policy === "lru") {
      prev.fill(-1)
      next.fill(-1)
      headK = tailK = -1
    } else if (opts.policy === "lfu") {
      pos.fill(-1)
      heapN = 0
      score.fill(0)
    } else {
      ringHead = 0
      ringLen = 0
    }
  }

  let flushAt = 0
  const shiftAt = opts.shift?.at ?? Infinity
  const shiftBy = Math.floor(opts.shift?.by ?? 0)
  // the next normal request, drawn ahead so the scan can be merged in time order
  let tNormal = -Math.log(1 - rt()) / reqRate
  let drawn = 0
  let scanned = 0
  let n = 0
  while (drawn < normal) {
    const tScan = scanned < scanLen ? scanAt + scanned * scanGap : Infinity
    let t: number
    let k: number
    if (tScan < tNormal) {
      t = tScan
      k = keys + scanned++
    } else {
      t = tNormal
      const rank = pop.sample(rk) - 1
      k = t >= shiftAt ? (((rank + shiftBy) % keys) + keys) % keys : rank
      drawn++
      tNormal += -Math.log(1 - rt()) / reqRate
    }
    const i = n++
    time[i] = t
    key[i] = k
    while (flushAt < flushes.length && flushes[flushAt] <= t) {
      clear()
      flushAt++
    }

    let isHit = false
    if (opts.policy === "lru") {
      if (inCache[k]) {
        isHit = expiry[k] > t
        unlink(k)
        pushFront(k)
        if (!isHit) expiry[k] = t + ttl
      } else {
        if (count >= size) {
          const v = tailK
          unlink(v)
          inCache[v] = 0
          count--
        }
        pushFront(k)
        inCache[k] = 1
        expiry[k] = t + ttl
        count++
      }
    } else if (opts.policy === "lfu") {
      if (opts.halfLife) {
        weight = Math.exp((ln2 * (t - weightAt)) / opts.halfLife)
        if (weight > 1e200) {
          // renormalise: scaling every count by the same factor keeps the heap in order
          for (let j = 0; j < total; j++) score[j] /= weight
          weightAt = t
          weight = 1
        }
      }
      score[k] += weight
      if (inCache[k]) {
        isHit = expiry[k] > t
        if (!isHit) expiry[k] = t + ttl
        siftDown(pos[k])
      } else if (heapN < size) {
        place(heapN, k)
        siftUp(heapN++)
        inCache[k] = 1
        expiry[k] = t + ttl
        count++
      } else if (score[k] > score[heap[0]]) {
        const v = heap[0]
        pos[v] = -1
        inCache[v] = 0
        place(0, k)
        siftDown(0)
        inCache[k] = 1
        expiry[k] = t + ttl
      }
    } else {
      // drop what has expired; it sits at the front of the ring
      while (ringLen > 0 && expiry[ring[ringHead]] <= t) {
        inCache[ring[ringHead]] = 0
        ringHead = (ringHead + 1) % size
        ringLen--
      }
      if (inCache[k]) isHit = true
      else {
        if (ringLen >= size) {
          inCache[ring[ringHead]] = 0
          ringHead = (ringHead + 1) % size
          ringLen--
        }
        ring[(ringHead + ringLen) % size] = k
        ringLen++
        inCache[k] = 1
        expiry[k] = t + ttl
      }
      count = ringLen
    }
    hit[i] = isHit ? 1 : 0
    held[i] = count
  }

  const run: CacheRun = { n, keys, size, time: time.slice(0, n), key: key.slice(0, n), hit: hit.slice(0, n), held: held.slice(0, n), stats: undefined as unknown as CacheStats }
  run.stats = cacheStats(run, opts.warmup ?? 0.1)
  return run
}

/** Statistics over the requests after the warm-up share. */
export function cacheStats(run: CacheRun, warmup = 0.1): CacheStats {
  const from = Math.min(run.n - 1, Math.floor(run.n * warmup))
  let hits = 0
  let heldSum = 0
  for (let i = from; i < run.n; i++) {
    hits += run.hit[i]
    heldSum += run.held[i]
  }
  const requests = run.n - from
  const span = Math.max(1e-9, run.time[run.n - 1] - run.time[from])
  return { requests, hits, misses: requests - hits, hitRate: hits / requests, backendRate: (requests - hits) / span, meanHeld: heldSum / requests }
}

export interface CacheTimeline {
  /** Start of each bin, seconds. */
  t: Float64Array
  dt: number
  /** Share of the bin's requests that hit (NaN when there were none). */
  hitRate: Float64Array
  /** Requests and misses per second: what reaches the cache, what reaches the backend. */
  requests: Float64Array
  misses: Float64Array
  /** Mean entries held during the bin. */
  held: Float64Array
}

export function cacheTimeline(run: CacheRun, from: number, to: number, bins = 200): CacheTimeline {
  const nb = Math.max(1, Math.floor(bins))
  const dt = (to - from) / nb
  const z = () => new Float64Array(nb)
  const out: CacheTimeline = { t: Float64Array.from({ length: nb }, (_, b) => from + b * dt), dt, hitRate: z(), requests: z(), misses: z(), held: z() }
  if (!(dt > 0)) return out
  const hits = z()
  for (let i = 0; i < run.n; i++) {
    const b = Math.floor((run.time[i] - from) / dt)
    if (b < 0) continue
    if (b >= nb) break
    out.requests[b]++
    hits[b] += run.hit[i]
    out.held[b] += run.held[i]
  }
  for (let b = 0; b < nb; b++) {
    const r = out.requests[b]
    out.hitRate[b] = r ? hits[b] / r : Number.NaN
    out.held[b] = r ? out.held[b] / r : Number.NaN
    out.misses[b] = (r - hits[b]) / dt
    out.requests[b] = r / dt
  }
  return out
}

/**
 * What theory says about each policy when popularity holds still (each request independent of the last:
 * the "independent reference model"). Use the same `zipf(keys, skew)` the simulation draws from.
 */
export const cacheTheory = {
  /**
   * Keep the `size` most popular keys: what LFU converges to, and the best any policy can do without
   * knowing the future.
   */
  lfu(z: Zipf, size: number): number {
    return z.topShare(size)
  },

  /**
   * Che's approximation for LRU: a key stays cached as long as it is asked for again within the cache's
   * "characteristic time" T, the time it takes `size` distinct other keys to be asked for. T solves
   * Σ (1 − e^(−p·T)) = size, and the hit rate is Σ p · (1 − e^(−p·T)). Accurate to a fraction of a percent
   * for Zipf. T is in requests.
   */
  lru(z: Zipf, size: number): { hitRate: number; T: number } {
    const p = z.probs
    if (size >= z.n) return { hitRate: 1, T: Infinity }
    const filled = (T: number) => {
      let s = 0
      for (let i = 0; i < p.length; i++) s -= Math.expm1(-p[i] * T)
      return s
    }
    let lo = 0
    let hi = Math.max(1, size)
    while (filled(hi) < size && hi < 1e15) hi *= 2
    for (let it = 0; it < 60; it++) {
      const mid = (lo + hi) / 2
      if (filled(mid) < size) lo = mid
      else hi = mid
    }
    const T = (lo + hi) / 2
    let h = 0
    for (let i = 0; i < p.length; i++) h -= p[i] * Math.expm1(-p[i] * T)
    return { hitRate: h, T }
  },

  /**
   * Entries that expire `ttl` seconds after they were fetched, Poisson requests at `rate`. A key asked for
   * λ·p times a second is fetched, then hit for the next ttl seconds: its hit rate is λp·ttl / (1 + λp·ttl),
   * and it is held for that same share of the time. With a `size` the cache may fill before entries expire;
   * then it throws out the oldest (FIFO), which behaves like the same formula with a shorter time T that
   * fills exactly `size` entries (the FIFO analogue of Che's approximation).
   */
  ttl(z: Zipf, rate: number, ttl: number, size = Infinity): { hitRate: number; held: number; T: number } {
    const p = z.probs
    const at = (T: number) => {
      let h = 0
      let held = 0
      for (let i = 0; i < p.length; i++) {
        const x = rate * p[i] * T
        const f = Number.isFinite(x) ? x / (1 + x) : 1
        h += p[i] * f
        held += f
      }
      return { hitRate: h, held }
    }
    const free = at(ttl)
    if (free.held <= size) return { ...free, T: ttl }
    let lo = 0
    let hi = ttl
    for (let it = 0; it < 60; it++) {
      const mid = (lo + hi) / 2
      if (at(mid).held < size) lo = mid
      else hi = mid
    }
    const T = (lo + hi) / 2
    return { ...at(T), T }
  },
}
