import { cacheTheory, rng, zipf } from "@/lab"

/*
 * A cache that is part of the capacity. LAMBDA requests a second for KEYS keys (Zipf), an LRU cache of SIZE
 * entries, and behind it a database of DB_SERVERS servers (FIFO, exponential service) that together do
 * `capacity` queries a second. A miss queries the database; if the answer comes back within TIMEOUT the app
 * puts it in the cache and the request succeeds, otherwise the request fails and the late answer is thrown
 * away (the database did the work anyway). At FLUSH_AT the cache is emptied (a restart, a deploy, many keys
 * expiring at once).
 *
 * With request coalescing ("singleflight") a miss for a key that is already being fetched waits for that
 * fetch instead of sending another; the fetch fills the cache whenever it completes, since someone is
 * always waiting for a hot key.
 *
 * Theory (Brooker, brooker.co.za 2021-08-27): in steady state the database sees λ(1 − h), h from Che's
 * approximation. It can serve the misses only while h ≥ 1 − μ/λ. With an empty cache h = 0: if λ > μ the
 * queue grows, answers come back too late to fill the cache, h stays at 0 and the system stays down after
 * whatever emptied the cache is long gone. Coalescing caps the queries at one per key in flight.
 */

export const LAMBDA = 2000
export const KEYS = 5000
export const SKEW = 1
export const SIZE = 3000
export const DB_SERVERS = 40
export const TIMEOUT = 0.5
export const FLUSH_AT = 15
export const HORIZON = 45
export const Z = zipf(KEYS, SKEW)
export const STEADY_HIT = cacheTheory.lru(Z, SIZE).hitRate

export interface StampedeSettings {
  flush: boolean
  coalesce: boolean
  /** Database queries per second, all servers together. */
  capacity: number
}

export interface StampedeRun {
  t: number[]
  hit: number[]
  ok: number[]
  queries: number[]
  /** Time a query waited in the database queue, by when it was issued (seconds; NaN if none). */
  dbWait: number[]
  /** Seconds after the flush until the hit rate is back within 5 points of before, or Infinity. */
  recovery: number
  hitBefore: number
  queriesBefore: number
  /** Share of database work spent on answers nobody waited for. */
  wasted: number
}

export const BIN = 0.5

/** Min-heap of fill events: [time, key]. */
class Fills {
  t: number[] = []
  k: number[] = []
  push(t: number, k: number) {
    const { t: T, k: K } = this
    let i = T.length
    T.push(t)
    K.push(k)
    while (i > 0) {
      const p = (i - 1) >> 1
      if (T[p] <= T[i]) break
      ;[T[p], T[i]] = [T[i], T[p]]
      ;[K[p], K[i]] = [K[i], K[p]]
      i = p
    }
  }
  peek() {
    return this.t.length ? this.t[0] : Infinity
  }
  pop(): number {
    const { t: T, k: K } = this
    const key = K[0]
    const last = T.length - 1
    T[0] = T[last]
    K[0] = K[last]
    T.pop()
    K.pop()
    for (let i = 0; ; ) {
      const l = 2 * i + 1
      const r = l + 1
      let m = i
      if (l < T.length && T[l] < T[m]) m = l
      if (r < T.length && T[r] < T[m]) m = r
      if (m === i) break
      ;[T[m], T[i]] = [T[i], T[m]]
      ;[K[m], K[i]] = [K[i], K[m]]
      i = m
    }
    return key
  }
}

export function stampede(s: StampedeSettings, seed = 6): StampedeRun {
  const ra = rng(seed)
  const rk = rng(seed * 7919 + 1)
  const rs = rng(seed * 104_729 + 2)
  const service = DB_SERVERS / s.capacity
  const bins = Math.ceil(HORIZON / BIN)
  const reqs = new Float64Array(bins)
  const hits = new Float64Array(bins)
  const oks = new Float64Array(bins)
  const queries = new Float64Array(bins)
  const waitSum = new Float64Array(bins)
  // the cache: a Map keeps insertion order, so the first key is the least recently used
  const cache = new Map<number, true>()
  const put = (k: number) => {
    cache.delete(k)
    cache.set(k, true)
    if (cache.size > SIZE) cache.delete(cache.keys().next().value!)
  }
  // warm start: the LRU's steady contents are close to the most popular keys
  for (let k = SIZE - 1; k >= 0; k--) put(k)
  const fills = new Fills()
  const inflight = new Float64Array(KEYS).fill(-1) // when the fetch for a key completes, −1 if none
  const free = new Float64Array(DB_SERVERS)
  let work = 0
  let wasted = 0
  let flushed = !s.flush
  let t = 0
  for (;;) {
    t += -Math.log(1 - ra()) / LAMBDA
    if (t >= HORIZON) break
    while (fills.peek() <= t) {
      const k = fills.pop()
      put(k)
      if (inflight[k] >= 0 && inflight[k] <= t) inflight[k] = -1
    }
    if (!flushed && t >= FLUSH_AT) {
      cache.clear()
      flushed = true
    }
    const b = Math.floor(t / BIN)
    const k = Z.sample(rk) - 1
    reqs[b]++
    if (cache.has(k)) {
      put(k)
      hits[b]++
      oks[b]++
      continue
    }
    if (s.coalesce && inflight[k] > t) {
      // someone is already fetching it: wait for that answer
      if (inflight[k] - t <= TIMEOUT) oks[b]++
      continue
    }
    // query the database: the server that frees up first takes it (one FIFO queue)
    let j = 0
    for (let i = 1; i < DB_SERVERS; i++) if (free[i] < free[j]) j = i
    const start = Math.max(t, free[j])
    const dur = -service * Math.log(1 - rs())
    const end = start + dur
    free[j] = end
    work += dur
    queries[b]++
    waitSum[b] += start - t
    const inTime = end - t <= TIMEOUT
    if (inTime) oks[b]++
    else if (!s.coalesce) wasted += dur
    if (s.coalesce) {
      inflight[k] = end
      fills.push(end, k)
    } else if (inTime) fills.push(end, k)
  }
  const tAxis = Array.from({ length: bins }, (_, i) => (i + 0.5) * BIN)
  const hit = Array.from(reqs, (r, i) => (r ? hits[i] / r : Number.NaN))
  // before the flush, once the warm start has settled into LRU's own mix
  const pre = Array.from({ length: Math.floor(FLUSH_AT / BIN) }, (_, i) => i).filter((i) => i * BIN >= FLUSH_AT - 7)
  const hitBefore = pre.reduce((a, i) => a + hit[i], 0) / pre.length
  const queriesBefore = pre.reduce((a, i) => a + queries[i], 0) / pre.length / BIN
  let recovery = Infinity
  if (s.flush) {
    for (let i = Math.floor(FLUSH_AT / BIN); i < bins; i++) {
      if (hit[i] >= hitBefore - 0.05) {
        recovery = (i + 1) * BIN - FLUSH_AT
        break
      }
    }
  } else recovery = 0
  return {
    t: tAxis,
    hit,
    ok: Array.from(reqs, (r, i) => (r ? oks[i] / r : Number.NaN)),
    queries: Array.from(queries, (q) => q / BIN),
    dbWait: Array.from(queries, (q, i) => (q ? waitSum[i] / q : Number.NaN)),
    recovery,
    hitBefore,
    queriesBefore,
    wasted: work > 0 ? wasted / work : 0,
  }
}

/** The lowest hit rate the database can live with: λ(1 − h) ≤ μ. */
export const minHit = (capacity: number) => Math.max(0, 1 - capacity / LAMBDA)
