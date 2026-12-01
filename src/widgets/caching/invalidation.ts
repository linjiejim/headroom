import { dist, rng, type Rand } from "@/lab"

/*
 * One hot key behind a cache (cache-aside: a reader that misses reads the database and puts what it read
 * into the cache). Reads arrive at λr a second, writes every WRITE_GAP seconds on average. Every step takes
 * time: cache operations about 0.5 ms, a database read 2 ms, a database write 5 ms (lognormal), and 1% of
 * the steps between talking to the database and touching the cache stall for ~100 ms (a GC pause, a slow
 * network). The writer updates the cache in one of four orders:
 *
 *   "del-write"   delete the cache entry, then write the database
 *   "write-del"   write the database, then delete the cache entry          (the usual cache-aside)
 *   "write-set"   write the database, then put the new value in the cache
 *   "double"      delete, write, and delete again DOUBLE_DELAY later         (delayed double delete)
 *
 * A read is stale if the cache hands it a value the database has already replaced. The simulation is
 * event-driven, but while the cache holds a valid entry nothing can change except through scheduled events,
 * so the reads in between are counted in bulk (Poisson arrivals are memoryless); only misses are simulated
 * one by one, since each starts its own database read and cache fill.
 *
 * Theory:
 * - "del-write": every read that arrives after the delete and reads the database before the commit refills
 *   the cache with the old value. Expected such reads λr·E[(D_w − D_r)⁺], so a write leaves a stale entry with
 *   probability 1 − E_{D_w}[exp(−λr·E_{D_r}[(D_w − D_r)⁺])].
 * - Once there, a stale entry lives until the next write invalidates it or it expires: E[min(TTL, X)] with
 *   X exponential at the write rate (and at most DOUBLE_DELAY with the second delete).
 * The other orders only go wrong in rarer interleavings (a miss in flight across a write, two writers
 * crossing); for those the simulation is the number.
 */

export type Order = "del-write" | "write-del" | "write-set" | "double"
export const ORDERS: { value: Order; label: string }[] = [
  { value: "del-write", label: "先删缓存再写库" },
  { value: "write-del", label: "先写库再删缓存" },
  { value: "write-set", label: "先写库再更新缓存" },
  { value: "double", label: "延迟双删" },
]

export const WRITE_GAP = 10
export const DOUBLE_DELAY = 0.5
export const HORIZON = 20_000
const CACHE_OP = dist.lognormal(0.0005, 0.5)
const DB_READ = dist.lognormal(0.002, 1)
const DB_WRITE = dist.lognormal(0.005, 1)
const STALL = { p: 0.01, mean: 0.1 }

export interface InvalSettings {
  reads: number
  ttl: number
}

export interface InvalResult {
  /** Share of reads handed a value the database had already replaced. */
  staleReads: number
  /** Stale spells that lasted more than STUCK seconds, per write. */
  stuck: number
  /** How long those lasted on average, seconds. */
  stuckLife: number
  /** The longest stale spell, seconds. */
  longest: number
  writes: number
}

/** A stale value counts as stuck once it has outlived this: longer than any write's own window plus a stall. */
export const STUCK = 1

const stall = (r: Rand) => (r() < STALL.p ? -STALL.mean * Math.log(1 - r()) : 0)

/** A small binary heap of [time, kind, value] events. */
class Events {
  t: number[] = []
  k: number[] = []
  v: number[] = []
  push(t: number, k: number, v = 0) {
    const { t: T, k: K, v: V } = this
    let i = T.length
    T.push(t)
    K.push(k)
    V.push(v)
    while (i > 0) {
      const p = (i - 1) >> 1
      if (T[p] <= T[i]) break
      ;[T[p], T[i]] = [T[i], T[p]]
      ;[K[p], K[i]] = [K[i], K[p]]
      ;[V[p], V[i]] = [V[i], V[p]]
      i = p
    }
  }
  peek() {
    return this.t.length ? this.t[0] : Infinity
  }
  pop(): [number, number, number] {
    const { t: T, k: K, v: V } = this
    const out: [number, number, number] = [T[0], K[0], V[0]]
    const last = T.length - 1
    T[0] = T[last]
    K[0] = K[last]
    V[0] = V[last]
    T.pop()
    K.pop()
    V.pop()
    for (let i = 0; ; ) {
      const l = 2 * i + 1
      const r = l + 1
      let m = i
      if (l < T.length && T[l] < T[m]) m = l
      if (r < T.length && T[r] < T[m]) m = r
      if (m === i) break
      ;[T[m], T[i]] = [T[i], T[m]]
      ;[K[m], K[i]] = [K[i], K[m]]
      ;[V[m], V[i]] = [V[i], V[m]]
      i = m
    }
    return out
  }
}

// event kinds
const WRITE = 0
const COMMIT = 1
const DEL = 2
const SET = 3
const DBREAD = 4
const GET = 5

export function simulateInvalidation(order: Order, s: InvalSettings, seed = 9): InvalResult {
  const r = rng(seed)
  const ev = new Events()
  // the cache entry: the commit number of its value and when it was put there; −1 when empty
  let entry = 0
  let setAt = 0
  let db = 0 // commit number of the value in the database
  let commits = 0
  let t = 0
  let reads = 0
  let stale = 0
  let writes = 0
  // stale spells: while the cache holds a valid entry older than the database
  let staleSince = -1
  const spells: number[] = []
  const isStale = (now: number) => entry >= 0 && now < setAt + s.ttl && entry < db
  const check = (now: number) => {
    const st = isStale(now)
    if (st && staleSince < 0) staleSince = now
    if (!st && staleSince >= 0) {
      spells.push(now - staleSince)
      staleSince = -1
    }
  }
  const gap = () => -Math.log(1 - r()) / s.reads
  const handle = () => {
    const [at, kind, value] = ev.pop()
    t = at
    switch (kind) {
      case WRITE: {
        writes++
        ev.push(t - WRITE_GAP * Math.log(1 - r()), WRITE)
        if (order === "del-write" || order === "double") {
          const del = t + CACHE_OP.sample(r)
          ev.push(del, DEL)
          ev.push(del + DB_WRITE.sample(r), COMMIT, order === "double" ? 1 : 0)
        } else ev.push(t + DB_WRITE.sample(r), COMMIT)
        break
      }
      case COMMIT: {
        db = ++commits
        if (order === "write-del") ev.push(t + stall(r) + CACHE_OP.sample(r), DEL)
        if (order === "write-set") ev.push(t + stall(r) + CACHE_OP.sample(r), SET, db)
        if (value === 1) ev.push(t + DOUBLE_DELAY, DEL)
        break
      }
      case DEL:
        entry = -1
        break
      case SET:
        entry = value
        setAt = t
        break
      case GET:
        // the miss reads the database; the cache may have been filled meanwhile, but this reader doesn't know
        ev.push(t + DB_READ.sample(r), DBREAD)
        break
      case DBREAD:
        // it read the database's value now, and puts it in the cache a moment later (sometimes a long one)
        ev.push(t + stall(r) + CACHE_OP.sample(r), SET, db)
        break
    }
    check(t)
  }
  ev.push(-WRITE_GAP * Math.log(1 - r()), WRITE)
  let nextRead = gap()
  while (t < HORIZON) {
    const tEv = ev.peek()
    if (entry >= 0 && t < setAt + s.ttl) {
      // a valid entry: every read until the next event or the expiry is a hit, counted in bulk
      const until = Math.min(tEv, setAt + s.ttl, HORIZON)
      const n = s.reads * (until - t)
      reads += n
      if (entry < db) stale += n
      t = until
      if (t >= HORIZON) break
      if (t >= setAt + s.ttl) {
        entry = -1
        check(t)
      } else handle()
      nextRead = t + gap()
      continue
    }
    if (entry >= 0) {
      entry = -1
      check(t)
    }
    if (nextRead < tEv) {
      // a read while the cache is empty: it misses and goes to the database
      t = nextRead
      reads++
      ev.push(t + CACHE_OP.sample(r), GET)
      nextRead = t + gap()
    } else handle()
  }
  if (staleSince >= 0) spells.push(t - staleSince)
  const stuck = spells.filter((d) => d > STUCK)
  return {
    staleReads: reads ? stale / reads : 0,
    stuck: writes ? stuck.length / writes : 0,
    stuckLife: stuck.length ? stuck.reduce((a, b) => a + b, 0) / stuck.length : Number.NaN,
    longest: spells.length ? Math.max(...spells) : 0,
    writes,
  }
}

/** E over a lognormal by its quantiles (midpoints of `n` equal-probability slices). */
function overQuantiles(d: { quantile: (p: number) => number }, n: number, f: (x: number) => number) {
  let s = 0
  for (let i = 0; i < n; i++) s += f(d.quantile((i + 0.5) / n))
  return s / n
}

export function invalidationTheory(order: Order, s: InvalSettings) {
  // del-write: at most this share of writes put the old value back, 1 − E[exp(−λr·E[(Dw − Dr)⁺])]. An upper
  // bound: a later miss that reads the database after the commit can overwrite the old value with the new one.
  const raceBound =
    order === "del-write" || order === "double"
      ? 1 - overQuantiles(DB_WRITE, 200, (dw) => Math.exp(-s.reads * overQuantiles(DB_READ, 200, (dr) => Math.max(0, dw - dr))))
      : Number.NaN
  // a stale entry lives until the next write, the expiry, or the second delete. Given it has lasted STUCK
  // seconds (memoryless writes): STUCK + E[min(cap − STUCK, X)], X exponential at the write rate.
  const cap = Math.min(s.ttl, order === "double" ? DOUBLE_DELAY : Infinity)
  const rate = 1 / WRITE_GAP
  const stuckLife = cap > STUCK ? STUCK + (1 - Math.exp(-rate * (cap - STUCK))) / rate : Number.NaN
  return { raceBound, stuckLife, canStick: cap > STUCK }
}

/** How often a stall happens and how long it is: for the text. */
export const STALL_INFO = STALL
export const LATENCY = { cache: CACHE_OP.mean, dbRead: DB_READ.mean, dbWrite: DB_WRITE.mean }
