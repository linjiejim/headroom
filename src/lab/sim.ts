import { dist as D, rng, quantileSorted, type Dist } from "./random"

/*
 * A small discrete-event simulator for queues: Poisson arrivals, any service-time distribution, c servers,
 * one shared queue or a queue per server with a routing rule, an optional queue limit. It runs every
 * request once, in arrival order, and records when each one arrived, started and finished, so a widget can
 * both quote statistics and animate the same run as a pure function of time (see `snapshot`).
 *
 * Seeded and stable: arrivals, service times and routing draw from separate streams, and arrivals are unit
 * gaps scaled by 1/λ. Dragging λ stretches the same arrival pattern instead of drawing a new one, so the
 * picture changes smoothly and two runs that differ in one setting differ only by that setting.
 */

export type Routing =
  /** One FIFO queue in front of all servers: the next free server takes the oldest request. */
  | "shared"
  /** Each server has its own queue; an arrival picks a server uniformly at random. */
  | "random"
  | "round-robin"
  /** The server with the fewest requests (waiting + in service). */
  | "least"
  /** Two servers at random, the less busy of the two ("power of two choices"). */
  | "two-choices"

export interface QueueSimOptions {
  /** Arrivals per second. */
  lambda: number
  /** Service time of one request, in seconds. */
  service: Dist
  servers?: number
  routing?: Routing
  /** Speed of each server, 1 = nominal; service times are divided by it. Defaults to all 1. */
  speeds?: number[]
  /** Most requests allowed to wait in one queue; arrivals beyond it are rejected. Default: no limit. */
  capacity?: number
  /** Number of arrivals to simulate. */
  count?: number
  seed?: number
  /** Share of the first requests left out of the statistics, while the system fills from empty. */
  warmup?: number
}

/** One run, struct-of-arrays. A rejected request has start = end = NaN and server = −1. */
export interface QueueRun {
  n: number
  arrive: Float64Array
  start: Float64Array
  end: Float64Array
  server: Int32Array
  servers: number
  /** Last arrival time. */
  horizon: number
  stats: QueueStats
}

export interface QueueStats {
  served: number
  rejected: number
  /** Mean time waiting in the queue and in the system, seconds. */
  meanWq: number
  meanW: number
  /** Response-time quantiles of served requests, seconds. */
  p50: number
  p90: number
  p99: number
  p999: number
  /** Share of time each server was busy. */
  utilization: number[]
  /** Completed requests per second. */
  throughput: number
  /** Share of requests that waited at all. */
  waitedShare: number
}

export function simulateQueue(opts: QueueSimOptions): QueueRun {
  const c = Math.max(1, Math.floor(opts.servers ?? 1))
  const routing = opts.routing ?? "shared"
  const n = Math.max(1, Math.floor(opts.count ?? 60_000))
  const seed = opts.seed ?? 7
  const ra = rng(seed)
  const rs = rng(seed * 7919 + 1)
  const rr = rng(seed * 104_729 + 2)
  const speeds = Array.from({ length: c }, (_, k) => opts.speeds?.[k] ?? 1)
  const cap = opts.capacity ?? Infinity
  const lambda = Math.max(1e-9, opts.lambda)

  const arrive = new Float64Array(n)
  const start = new Float64Array(n)
  const end = new Float64Array(n)
  const server = new Int32Array(n)

  // per server: when it is next free, and the end times of requests assigned to it, oldest first
  const free = new Float64Array(c)
  const ends: number[][] = Array.from({ length: c }, () => [])
  const head = new Int32Array(c)
  const inSystem = (k: number, t: number) => {
    const q = ends[k]
    while (head[k] < q.length && q[head[k]] <= t) head[k]++
    return q.length - head[k]
  }
  // shared queue: start times of requests not yet started (non-decreasing under FIFO)
  const starts: number[] = []
  let startHead = 0

  let t = 0
  for (let i = 0; i < n; i++) {
    t += -Math.log(1 - ra()) / lambda
    arrive[i] = t
    const work = opts.service.sample(rs)
    let k: number
    if (routing === "shared") {
      while (startHead < starts.length && starts[startHead] <= t) startHead++
      if (starts.length - startHead >= cap) {
        reject(i)
        continue
      }
      k = 0
      for (let j = 1; j < c; j++) if (free[j] < free[k]) k = j
    } else {
      if (routing === "random") k = Math.floor(rr() * c)
      else if (routing === "round-robin") k = i % c
      else if (routing === "least") {
        k = 0
        let best = inSystem(0, t)
        for (let j = 1; j < c; j++) {
          const v = inSystem(j, t)
          if (v < best) {
            best = v
            k = j
          }
        }
      } else {
        const a = Math.floor(rr() * c)
        const b = c > 1 ? (a + 1 + Math.floor(rr() * (c - 1))) % c : a
        k = inSystem(b, t) < inSystem(a, t) ? b : a
      }
      if (Math.max(0, inSystem(k, t) - 1) >= cap) {
        reject(i)
        continue
      }
    }
    const s0 = Math.max(t, free[k])
    const e0 = s0 + work / speeds[k]
    start[i] = s0
    end[i] = e0
    server[i] = k
    free[k] = e0
    ends[k].push(e0)
    if (routing === "shared") starts.push(s0)
  }

  function reject(i: number) {
    start[i] = Number.NaN
    end[i] = Number.NaN
    server[i] = -1
  }

  const run: QueueRun = { n, arrive, start, end, server, servers: c, horizon: t, stats: undefined as unknown as QueueStats }
  run.stats = summarize(run, opts.warmup ?? 0.1)
  return run
}

/** Statistics over the requests after the warm-up share. */
export function summarize(run: QueueRun, warmup = 0.1): QueueStats {
  const from = Math.floor(run.n * warmup)
  const w: number[] = []
  let wq = 0
  let rejected = 0
  let waited = 0
  const busy = new Float64Array(run.servers)
  for (let i = from; i < run.n; i++) {
    const k = run.server[i]
    if (k < 0) {
      rejected++
      continue
    }
    const q = run.start[i] - run.arrive[i]
    wq += q
    if (q > 1e-12) waited++
    w.push(run.end[i] - run.arrive[i])
    busy[k] += run.end[i] - run.start[i]
  }
  const sortedW = Float64Array.from(w).sort()
  const span = Math.max(1e-9, run.horizon - run.arrive[from])
  const served = w.length
  return {
    served,
    rejected,
    meanWq: served ? wq / served : Number.NaN,
    meanW: served ? w.reduce((a, b) => a + b, 0) / served : Number.NaN,
    p50: quantileSorted(sortedW, 0.5),
    p90: quantileSorted(sortedW, 0.9),
    p99: quantileSorted(sortedW, 0.99),
    p999: quantileSorted(sortedW, 0.999),
    utilization: Array.from(busy, (b) => Math.min(1, b / span)),
    throughput: served / span,
    waitedShare: served ? waited / served : Number.NaN,
  }
}

/** Requests in the system at time t, counted at `samples` evenly spaced instants of [from, to]: an independent check of Little's law. */
export function meanInSystem(run: QueueRun, from: number, to: number, samples = 400): number {
  let total = 0
  for (let s = 0; s < samples; s++) {
    const t = from + ((to - from) * (s + 0.5)) / samples
    total += snapshot(run, t).inSystem
  }
  return total / samples
}

export interface Snapshot {
  /** Indices of requests waiting at t, per server (for a shared queue, all under server 0), oldest first. */
  waiting: number[][]
  /** Index of the request each server is working on at t, or −1. */
  serving: number[]
  inSystem: number
}

/**
 * What the system looks like at time t: who waits in which queue, who is being served. Pure, so an
 * animation can call it every frame with the clock from useTime() and scrubbing always shows the truth.
 * Looks back over at most `lookback` arrivals (plenty for any queue a widget can show).
 */
export function snapshot(run: QueueRun, t: number, shared = false, lookback = 4000): Snapshot {
  const waiting: number[][] = Array.from({ length: shared ? 1 : run.servers }, () => [])
  const serving = new Array<number>(run.servers).fill(-1)
  // last arrival at or before t
  let lo = 0
  let hi = run.n - 1
  if (run.n === 0 || run.arrive[0] > t) return { waiting, serving, inSystem: 0 }
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (run.arrive[mid] <= t) lo = mid
    else hi = mid - 1
  }
  let inSystem = 0
  for (let i = Math.max(0, lo - lookback); i <= lo; i++) {
    const k = run.server[i]
    if (k < 0 || run.end[i] <= t) continue
    inSystem++
    if (run.start[i] <= t) serving[k] = i
    else waiting[shared ? 0 : k].push(i)
  }
  return { waiting, serving, inSystem }
}

/** Convenience for the common case: an M/M/c (or M/M/1) run at utilisation rho with mean service time s. */
export function mmcRun(rho: number, s: number, c = 1, extra: Partial<QueueSimOptions> = {}) {
  return simulateQueue({ lambda: (rho * c) / s, service: D.exponential(s), servers: c, ...extra })
}
