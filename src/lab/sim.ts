import { dist as D, rng, quantileSorted, type Dist, type Rand } from "./random"

/*
 * A small discrete-event simulator for queues: Poisson arrivals (steady or changing over time), any
 * service-time distribution, c servers, one shared queue or a queue per server with a routing rule, an
 * optional queue limit, impatient clients, slow or failing servers and clients that retry. It runs every
 * attempt once, in arrival order, and records when each one arrived, started and finished and what became
 * of it, so a widget can both quote statistics and animate the same run as a pure function of time (see
 * `snapshot` and `timeline`).
 *
 * Seeded and stable: arrivals, service times, routing, thinning, errors and jitter draw from separate
 * streams, and arrivals are unit gaps scaled by 1/λ. Dragging λ stretches the same arrival pattern instead
 * of drawing a new one, so the picture changes smoothly and two runs that differ in one setting differ
 * only by that setting. A run that uses none of the newer options (rate profiles, timeouts, faults,
 * retries) is exactly what it was before they existed.
 *
 * FIFO makes it simple: an attempt's fate depends only on the attempts that arrived before it, so each one
 * is settled the moment it arrives. Retries are new arrivals scheduled into the future (a min-heap merged
 * with the stream of first attempts), which keeps that order.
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

// ── traffic that changes over time ──────────────────────────────────────────

/**
 * Arrivals per second as a function of time, with an upper bound of it. The simulator draws candidate
 * arrivals at `max` per second and keeps each one with probability at(t) / max (thinning, Lewis–Shedler):
 * an exact Poisson process whose rate follows the curve.
 *
 * Keep `max` fixed while a slider moves (give it the most the slider can reach): the candidates then stay
 * where they are and raising the rate only adds arrivals, so the picture changes smoothly.
 */
export interface RateProfile {
  /** Arrivals per second at time t (seconds). Must stay within [0, max]. */
  at(t: number): number
  max: number
  /** Expected arrivals in [a, b]: the integral of at(t). */
  expected(a: number, b: number): number
}

/** Numerical ∫ f over [a, b] by Simpson's rule on `steps` (even) intervals. */
function integrate(f: (t: number) => number, a: number, b: number, steps = 512): number {
  if (!(b > a)) return 0
  const h = (b - a) / steps
  let s = f(a) + f(b)
  for (let i = 1; i < steps; i++) s += f(a + i * h) * (i % 2 ? 4 : 2)
  return (s * h) / 3
}

export const rate = {
  /** The same rate all the time. */
  constant(r: number): RateProfile {
    return { at: () => r, max: r, expected: (a, b) => r * Math.max(0, b - a) }
  },

  /** `base` per second, except inside the windows (the last window that covers t wins): bursts, outages, a sale. */
  steps(base: number, windows: { from: number; to: number; rate: number }[], max?: number): RateProfile {
    const at = (t: number) => {
      for (let i = windows.length - 1; i >= 0; i--) if (t >= windows[i].from && t < windows[i].to) return windows[i].rate
      return base
    }
    // exact: cut [a, b] at every window edge, the rate is constant in between
    const expected = (a: number, b: number) => {
      if (!(b > a)) return 0
      const cuts = [a, b, ...windows.flatMap((w) => [w.from, w.to])].filter((x) => x >= a && x <= b).sort((x, y) => x - y)
      let s = 0
      for (let i = 0; i + 1 < cuts.length; i++) s += at((cuts[i] + cuts[i + 1]) / 2) * (cuts[i + 1] - cuts[i])
      return s
    }
    return { at, max: max ?? Math.max(base, ...windows.map((w) => w.rate)), expected }
  },

  /** `base`, with `peak` between `from` and `to`. */
  burst(base: number, peak: number, from: number, to: number, max?: number): RateProfile {
    return rate.steps(base, [{ from, to, rate: peak }], max)
  },

  /** Straight lines through the points ([t, rate], t increasing), flat before the first and after the last: a daily curve, a ramp. */
  curve(points: [number, number][], max?: number): RateProfile {
    const pts = points.length ? points : [[0, 0] as [number, number]]
    const at = (t: number) => {
      if (t <= pts[0][0]) return pts[0][1]
      for (let i = 1; i < pts.length; i++) {
        const [t1, r1] = pts[i]
        if (t <= t1) {
          const [t0, r0] = pts[i - 1]
          return t1 > t0 ? r0 + ((r1 - r0) * (t - t0)) / (t1 - t0) : r1
        }
      }
      return pts[pts.length - 1][1]
    }
    // exact: trapezoids between the corners that fall inside [a, b]
    const expected = (a: number, b: number) => {
      if (!(b > a)) return 0
      const cuts = [a, b, ...pts.map((p) => p[0])].filter((x) => x >= a && x <= b).sort((x, y) => x - y)
      let s = 0
      for (let i = 0; i + 1 < cuts.length; i++) s += ((at(cuts[i]) + at(cuts[i + 1])) / 2) * (cuts[i + 1] - cuts[i])
      return s
    }
    return { at, max: max ?? Math.max(...pts.map((p) => p[1])), expected }
  },

  /** Any curve; `max` must bound it. The expected count is integrated numerically. */
  of(at: (t: number) => number, max: number): RateProfile {
    return { at, max, expected: (a, b) => integrate(at, a, b) }
  },
}

// ── retries ─────────────────────────────────────────────────────────────────

/** Why an attempt failed, as a client sees it. */
export type Failure = "rejected" | "timeout" | "error"

/**
 * How a client retries a failed attempt. The k-th retry (k = 1, 2, …) waits min(cap, base · factor^(k−1))
 * after the client found out about the failure, then jitter spreads it out. A budget caps retries at a share
 * of first attempts, the way gRPC retry throttling and Finagle's RetryBudget do.
 */
export interface RetryPolicy {
  /** Most retries per request after the first attempt (0 = never retry). */
  max: number
  /** Wait before the first retry, seconds. Default 0. */
  base?: number
  /** Each further retry waits this many times longer: 2 = exponential backoff, 1 = the same wait every time. Default 2. */
  factor?: number
  /** Longest wait, seconds. Default: no cap. */
  cap?: number
  /** "none": exactly the backoff; "full": uniform in [0, backoff]; "equal": half of it fixed, the other half uniform. Default "none". */
  jitter?: "none" | "full" | "equal"
  /** Retries allowed per first attempt (0.1 = at most 10% extra load): a token bucket that gains this much per first attempt and spends 1 per retry. Default: no budget. */
  budget?: number
  /** Size of the budget's bucket in tokens, and what it starts with. Default 10. */
  budgetBurst?: number
  /** Which failures are retried. Default all three. */
  on?: Failure[]
}

/** The wait before retry number k (1-based), jitter drawn from r. Without r, the backoff before jitter. */
export function retryDelay(policy: RetryPolicy, k: number, r?: Rand): number {
  const d = Math.min(policy.cap ?? Infinity, (policy.base ?? 0) * (policy.factor ?? 2) ** Math.max(0, k - 1))
  const j = policy.jitter ?? "none"
  if (!r || j === "none") return d
  return j === "full" ? d * r() : d / 2 + (d / 2) * r()
}

// ── options and results ─────────────────────────────────────────────────────

export interface QueueSimOptions {
  /** Arrivals per second: a number, or a profile that changes over time (see `rate`). */
  lambda: number | RateProfile
  /** Service time of one request, in seconds. */
  service: Dist
  servers?: number
  routing?: Routing
  /** Speed of each server, 1 = nominal; service times are divided by it. Defaults to all 1. */
  speeds?: number[]
  /** Most requests allowed to wait in one queue; arrivals beyond it are rejected. Default: no limit. */
  capacity?: number
  /** Number of requests (first attempts) to simulate. Default 60 000, or no limit when `duration` is given. */
  count?: number
  /** No new requests after this time, seconds. Retries already on their way still arrive. */
  duration?: number
  seed?: number
  /** Share of the first attempts left out of the statistics, while the system fills from empty. */
  warmup?: number
  /**
   * The client's patience, seconds from arrival: an attempt not answered by then has timed out, and the
   * client stops waiting for it (and may retry).
   */
  timeout?: number
  /**
   * What the server does about a client that gave up. "serve" (default): it never finds out and finishes
   * every request, so whatever it finishes after the deadline is wasted work. "leave": a request still
   * waiting when its deadline passes leaves the queue without using the server (the server checks the
   * deadline before starting); one already in service is still finished, late.
   */
  onTimeout?: "leave" | "serve"
  /** Service-time multiplier for an attempt that starts at time t on server k: 3 = three times slower (a GC pause, a cold cache, a sick disk). */
  slowdown?: (t: number, server: number) => number
  /** Probability that an attempt starting at time t on server k fails: it is served, then answers with an error. */
  errorRate?: (t: number, server: number) => number
  /** Share of the service time an attempt that fails takes: 0.05 = fails fast. Default 1. */
  errorCost?: number
  /** Clients retry failed attempts (rejected, timed out, error) as new arrivals. */
  retry?: RetryPolicy
  /**
   * How many servers are running, as steps sorted by time: from `at` on, servers 0 … count − 1 take new
   * work (autoscaling, a deploy, a failure). A server switched off finishes what it already started.
   * Before the first step all `servers` run, so give a step at 0 to start smaller. Default: all, always.
   */
  online?: { at: number; count: number }[]
}

/** What became of one attempt. */
export const Outcome = {
  /** Answered within the client's patience, no error. */
  ok: 0,
  /** Turned away: its queue was full. */
  rejected: 1,
  /** Left the queue unserved when its deadline passed (onTimeout "leave"). */
  abandoned: 2,
  /** Served, but finished after the client had given up: wasted work. */
  late: 3,
  /** Served, and answered with an error. */
  error: 4,
} as const
export type Outcome = (typeof Outcome)[keyof typeof Outcome]

/**
 * One run, struct-of-arrays, one row per attempt in arrival order. A rejected attempt has start = end = NaN
 * and server = −1; an abandoned one has start = NaN, end = the time it left, and the server whose queue it
 * waited in.
 */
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
  /** What became of each attempt (see `Outcome`). A run built by hand may leave it out: then server −1 means rejected and anything else ok. */
  outcome?: Uint8Array
  /** The request each attempt belongs to (0, 1, 2, … in order of first arrival). */
  request?: Int32Array
  /** Which try this is: 0 = the first attempt, 1 = the first retry, … */
  attempt?: Uint8Array
}

/** What `simulateQueue` returns: a QueueRun with every optional column filled in. */
export interface SimRun extends QueueRun {
  outcome: Uint8Array
  request: Int32Array
  attempt: Uint8Array
  /** Number of requests (first attempts). */
  requests: number
  /** The client's patience (Infinity without one). */
  timeout: number
  /** Retries the budget refused to send. */
  denied: number
}

export interface QueueStats {
  /** Attempts that got service (answered in time, late or with an error). */
  served: number
  rejected: number
  /** Mean time waiting in the queue and in the system, seconds, over the attempts that got service. */
  meanWq: number
  meanW: number
  /** Response-time quantiles of the attempts that got service, seconds. */
  p50: number
  p90: number
  p99: number
  p999: number
  /** Share of time each server was busy. */
  utilization: number[]
  /** Attempts served per second. */
  throughput: number
  /** Share of served attempts that waited at all. */
  waitedShare: number
  /** Answered in time and without error. */
  ok: number
  /** Served after the client had given up. */
  late: number
  /** Left the queue unserved at their deadline. */
  abandoned: number
  errors: number
  /** late + abandoned. */
  timedOut: number
  /** ok answers per second: the useful part of the throughput. */
  goodput: number
  /** Share of the servers' busy time spent on late answers nobody was waiting for. */
  wasted: number
  /** Requests counted (first attempts after the warm-up). */
  requests: number
  /** Retries among the attempts counted. */
  retries: number
  /** Attempts per request: 1 without retries, 1 + r with them. */
  amplification: number
  /** Share of requests that ended with an ok answer, retries included. */
  success: number
}

// ── the simulator ───────────────────────────────────────────────────────────

/** A min-heap of scheduled retries: time, request, attempt number. */
class RetryHeap {
  t: number[] = []
  req: number[] = []
  att: number[] = []
  get size() {
    return this.t.length
  }
  peek() {
    return this.t.length ? this.t[0] : Infinity
  }
  push(t: number, req: number, att: number) {
    const { t: T, req: R, att: A } = this
    let i = T.length
    T.push(t)
    R.push(req)
    A.push(att)
    while (i > 0) {
      const p = (i - 1) >> 1
      if (T[p] <= T[i]) break
      this.swap(i, p)
      i = p
    }
  }
  pop(): [number, number, number] {
    const { t: T, req: R, att: A } = this
    const top: [number, number, number] = [T[0], R[0], A[0]]
    const last = T.length - 1
    this.swap(0, last)
    T.pop()
    R.pop()
    A.pop()
    let i = 0
    for (;;) {
      const l = 2 * i + 1
      const r = l + 1
      let m = i
      if (l < T.length && T[l] < T[m]) m = l
      if (r < T.length && T[r] < T[m]) m = r
      if (m === i) break
      this.swap(i, m)
      i = m
    }
    return top
  }
  private swap(i: number, j: number) {
    const { t: T, req: R, att: A } = this
    ;[T[i], T[j]] = [T[j], T[i]]
    ;[R[i], R[j]] = [R[j], R[i]]
    ;[A[i], A[j]] = [A[j], A[i]]
  }
}

type Col = Float64Array | Int32Array | Uint8Array
function resized<T extends Col>(a: T, n: number): T {
  const b = new (a.constructor as new (n: number) => T)(n)
  b.set(a.subarray(0, Math.min(a.length, n)) as never)
  return b
}

const FAILURE_OF: Record<number, Failure> = { [Outcome.rejected]: "rejected", [Outcome.abandoned]: "timeout", [Outcome.late]: "timeout", [Outcome.error]: "error" }

export function simulateQueue(opts: QueueSimOptions): SimRun {
  const c = Math.max(1, Math.floor(opts.servers ?? 1))
  const routing = opts.routing ?? "shared"
  const seed = opts.seed ?? 7
  const ra = rng(seed)
  const rs = rng(seed * 7919 + 1)
  const rr = rng(seed * 104_729 + 2)
  const rt = rng(seed * 15_485_863 + 3)
  const re = rng(seed * 32_452_843 + 4)
  const rj = rng(seed * 49_979_687 + 5)
  const speeds = Array.from({ length: c }, (_, k) => opts.speeds?.[k] ?? 1)
  const cap = opts.capacity ?? Infinity
  const duration = opts.duration ?? Infinity
  const count = Math.max(1, Math.floor(opts.count ?? (Number.isFinite(duration) ? Infinity : 60_000)))
  const profile = typeof opts.lambda === "number" ? null : opts.lambda
  const lambda = Math.max(1e-9, typeof opts.lambda === "number" ? opts.lambda : opts.lambda.max)
  const timeout = opts.timeout ?? Infinity
  const leave = opts.onTimeout === "leave" && Number.isFinite(timeout)
  const retry = opts.retry && opts.retry.max > 0 ? opts.retry : null
  const retryOn = new Set<Failure>(retry?.on ?? ["rejected", "timeout", "error"])
  const errorCost = opts.errorCost ?? 1
  const errorRate = opts.errorRate
  const slowdown = opts.slowdown
  const service = opts.service
  const shared = routing === "shared"
  const steps = opts.online?.length ? opts.online.map((o) => ({ at: o.at, count: Math.max(1, Math.min(c, Math.floor(o.count))) })) : null
  /** Servers running at time t. */
  const runningAt = (t: number) => {
    const i = stepAt(t)
    return i < 0 || !steps ? c : steps[i].count
  }
  // the most servers running at any step from i on: a server above it never comes back
  const later = steps ? Int32Array.from(steps, (o) => o.count) : null
  if (steps && later) for (let i = steps.length - 2; i >= 0; i--) later[i] = Math.max(later[i], later[i + 1])
  /** Index of the last step at or before t, or −1. */
  const stepAt = (t: number) => {
    if (!steps || t < steps[0].at) return -1
    let lo = 0
    let hi = steps.length - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (steps[mid].at <= t) lo = mid
      else hi = mid - 1
    }
    return lo
  }
  /** The first time from s on that server k is running; i is stepAt(s) when the caller already has it. */
  const runningFrom = (k: number, s: number, i = stepAt(s)) => {
    if (!steps || !later) return s
    if ((i < 0 ? c : steps[i].count) > k) return s
    if (i + 1 >= steps.length || later[i + 1] <= k) return Infinity
    for (let j = i + 1; j < steps.length; j++) if (steps[j].count > k) return steps[j].at
    return Infinity
  }
  const burst = retry?.budgetBurst ?? 10
  let tokens = burst

  // first attempts: unit gaps at λ, or at the profile's max and thinned. Pure (no captured counters) so the
  // main loop keeps its variables in registers.
  const after = (from: number): number => {
    let tp = from
    if (!profile) tp += -Math.log(1 - ra()) / lambda
    else {
      // a profile that stays at zero must not spin for ever
      for (let spins = 0; ; spins++) {
        tp += -Math.log(1 - ra()) / lambda
        if (tp > duration || spins > 10_000_000) return Infinity
        if (rt() * lambda < profile.at(tp)) break
      }
    }
    return tp > duration ? Infinity : tp
  }
  let firsts = 0

  // columns, grown by doubling when retries or an open-ended duration make the length unknown
  let size = Number.isFinite(count) && !retry ? count : Math.ceil(Math.min(count, (profile ? profile.expected(0, Math.min(duration, 1e7)) : lambda * Math.min(duration, 1e7)) * 1.1 + 64) * (retry ? 1.5 : 1))
  size = Math.max(16, size)
  let arrive = new Float64Array(size)
  let start = new Float64Array(size)
  let end = new Float64Array(size)
  let server = new Int32Array(size)
  let outcome = new Uint8Array(size)
  let request = new Int32Array(size)
  let attempt = new Uint8Array(size)

  // per server: when it is next free, and the end times of requests assigned to it, oldest first
  const free = new Float64Array(c)
  const ends: number[][] = Array.from({ length: c }, () => [])
  const head = new Int32Array(c)
  // per server: when the abandoned requests waiting in its queue leave (increasing, the patience is fixed)
  const leaves: number[][] = Array.from({ length: c }, () => [])
  const leaveHead = new Int32Array(c)
  const inSystem = (k: number, t: number) => {
    const q = ends[k]
    while (head[k] < q.length && q[head[k]] <= t) head[k]++
    if (!leave) return q.length - head[k]
    const l = leaves[k]
    while (leaveHead[k] < l.length && l[leaveHead[k]] <= t) leaveHead[k]++
    return q.length - head[k] + l.length - leaveHead[k]
  }
  // shared queue: start times of requests not yet started (non-decreasing under FIFO), and leave times of abandoned ones
  const starts: number[] = []
  let startHead = 0
  const sharedLeaves: number[] = []
  let sharedLeaveHead = 0

  const heap = new RetryHeap()
  let denied = 0
  let n = 0
  let t = 0
  let tNext = count > 0 ? after(0) : Infinity
  for (;;) {
    const tRetry = retry ? heap.peek() : Infinity
    if (tNext === Infinity && tRetry === Infinity) break
    let req: number
    let att: number
    if (tRetry < tNext) {
      ;[t, req, att] = heap.pop()
      if (retry!.budget !== undefined) {
        if (tokens < 1) {
          denied++
          continue
        }
        tokens -= 1
      }
    } else {
      t = tNext
      req = firsts++
      att = 0
      tNext = firsts < count ? after(t) : Infinity
      if (retry?.budget !== undefined) tokens = Math.min(burst, tokens + retry.budget)
    }

    if (n === size) {
      // inline rather than a closure: a closure over the columns would keep them out of registers
      size *= 2
      arrive = resized(arrive, size)
      start = resized(start, size)
      end = resized(end, size)
      server = resized(server, size)
      outcome = resized(outcome, size)
      request = resized(request, size)
      attempt = resized(attempt, size)
    }
    const i = n++
    arrive[i] = t
    request[i] = req
    attempt[i] = Math.min(255, att)
    const work = service.sample(rs)
    let k: number
    let o: Outcome = Outcome.ok
    if (shared) {
      while (startHead < starts.length && starts[startHead] <= t) startHead++
      while (sharedLeaveHead < sharedLeaves.length && sharedLeaves[sharedLeaveHead] <= t) sharedLeaveHead++
      k = 0
      if (starts.length - startHead + sharedLeaves.length - sharedLeaveHead >= cap) o = Outcome.rejected
      else if (!steps) {
        for (let j = 1; j < c; j++) if (free[j] < free[k]) k = j
      } else {
        // the server that can start it first, counting the ones that are off until they come back;
        // servers above the most that will ever run again are skipped
        const now = stepAt(t)
        const nowCount = now < 0 ? c : steps[now].count
        const nextAt = now + 1 < steps.length ? steps[now + 1].at : Infinity
        const top = now < 0 ? c : Math.max(nowCount, now + 1 < steps.length ? later![now + 1] : 0)
        let best = Infinity
        for (let j = 0; j < top; j++) {
          // running now: idle means now, busy means when it frees up (unless the schedule changes first)
          const at = j < nowCount ? (free[j] <= t ? t : free[j] < nextAt ? free[j] : runningFrom(j, free[j])) : runningFrom(j, Math.max(t, free[j]))
          if (at < best) {
            best = at
            k = j
            if (at === t) break
          }
        }
        if (best === Infinity) o = Outcome.rejected
      }
    } else {
      // the balancer only sends to servers that are running
      const m = steps ? runningAt(t) : c
      if (routing === "random") k = Math.floor(rr() * m)
      else if (routing === "round-robin") k = i % m
      else if (routing === "least") {
        k = 0
        let best = inSystem(0, t)
        for (let j = 1; j < m; j++) {
          const v = inSystem(j, t)
          if (v < best) {
            best = v
            k = j
          }
        }
      } else {
        const a = Math.floor(rr() * m)
        const b = m > 1 ? (a + 1 + Math.floor(rr() * (m - 1))) % m : a
        k = inSystem(b, t) < inSystem(a, t) ? b : a
      }
      if (Math.max(0, inSystem(k, t) - 1) >= cap) o = Outcome.rejected
    }

    let learn = t
    if (o === Outcome.rejected) {
      start[i] = Number.NaN
      end[i] = Number.NaN
      server[i] = -1
    } else {
      const s0 = steps && shared ? runningFrom(k, Math.max(t, free[k])) : Math.max(t, free[k])
      if (leave && s0 - t > timeout) {
        // its turn would come after the client left: it leaves the queue at its deadline, unserved
        o = Outcome.abandoned
        learn = t + timeout
        start[i] = Number.NaN
        end[i] = learn
        server[i] = k
        if (shared) sharedLeaves.push(learn)
        else leaves[k].push(learn)
      } else {
        const fails = errorRate ? re() < errorRate(s0, k) : false
        let e0 = s0 + (slowdown ? work * Math.max(0, slowdown(s0, k)) : work) / speeds[k]
        if (fails) e0 = s0 + (e0 - s0) * errorCost
        start[i] = s0
        end[i] = e0
        server[i] = k
        free[k] = e0
        ends[k].push(e0)
        if (shared) starts.push(s0)
        if (e0 - t > timeout) {
          o = Outcome.late
          learn = t + timeout
        } else if (fails) {
          o = Outcome.error
          learn = e0
        }
      }
    }
    outcome[i] = o
    if (o !== Outcome.ok && retry && att < retry.max && retryOn.has(FAILURE_OF[o])) heap.push(learn + retryDelay(retry, att + 1, rj), req, att + 1)
  }

  if (size > n) {
    arrive = arrive.slice(0, n)
    start = start.slice(0, n)
    end = end.slice(0, n)
    server = server.slice(0, n)
    outcome = outcome.slice(0, n)
    request = request.slice(0, n)
    attempt = attempt.slice(0, n)
  }
  const run: SimRun = {
    n,
    arrive,
    start,
    end,
    server,
    servers: c,
    horizon: n ? arrive[n - 1] : 0,
    stats: undefined as unknown as QueueStats,
    outcome,
    request,
    attempt,
    requests: firsts,
    timeout,
    denied,
  }
  run.stats = summarize(run, opts.warmup ?? 0.1)
  return run
}

/** Outcome of attempt i, also for runs built by hand without an outcome column. */
const outcomeOf = (run: QueueRun, i: number): Outcome => (run.outcome ? (run.outcome[i] as Outcome) : run.server[i] < 0 ? Outcome.rejected : Outcome.ok)

/** Statistics over the attempts after the warm-up share. */
export function summarize(run: QueueRun, warmup = 0.1): QueueStats {
  const from = run.n ? Math.min(run.n - 1, Math.floor(run.n * warmup)) : 0
  const w: number[] = []
  let wq = 0
  let rejected = 0
  let waited = 0
  let ok = 0
  let late = 0
  let abandoned = 0
  let errors = 0
  let wasted = 0
  let busyAll = 0
  let firsts = 0
  let retries = 0
  const busy = new Float64Array(run.servers)
  const att = run.attempt
  const out = run.outcome
  for (let i = from; i < run.n; i++) {
    if (att && att[i] > 0) retries++
    else firsts++
    const o = out ? out[i] : run.server[i] < 0 ? Outcome.rejected : Outcome.ok
    if (o === Outcome.rejected) {
      rejected++
      continue
    }
    if (o === Outcome.abandoned) {
      abandoned++
      continue
    }
    const k = run.server[i]
    const q = run.start[i] - run.arrive[i]
    wq += q
    if (q > 1e-12) waited++
    w.push(run.end[i] - run.arrive[i])
    const b = run.end[i] - run.start[i]
    busy[k] += b
    busyAll += b
    if (o === Outcome.late) {
      late++
      wasted += b
    } else if (o === Outcome.error) errors++
    else ok++
  }
  // requests whose first attempt is counted, and whether any of their attempts got an ok answer. Requests are
  // numbered in order of first arrival, so the counted ones are those numbered from the first first attempt on.
  let succeeded = 0
  if (run.request && run.n && retries > 0) {
    let r0 = -1
    let r1 = -1
    for (let i = from; i < run.n; i++) {
      if (run.attempt && run.attempt[i] > 0) continue
      if (r0 < 0) r0 = run.request[i]
      r1 = run.request[i]
    }
    const done = new Uint8Array(Math.max(0, r1 - r0 + 1))
    for (let i = from; r0 >= 0 && i < run.n; i++) {
      const r = run.request[i] - r0
      if (r >= 0 && r < done.length && !done[r] && outcomeOf(run, i) === Outcome.ok) {
        done[r] = 1
        succeeded++
      }
    }
  } else succeeded = ok // one attempt per request: a request succeeded if its attempt did
  const sortedW = Float64Array.from(w).sort()
  const span = run.n ? Math.max(1e-9, run.horizon - run.arrive[from]) : 1e-9
  const served = w.length
  const counted = run.n - from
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
    ok,
    late,
    abandoned,
    errors,
    timedOut: late + abandoned,
    goodput: ok / span,
    wasted: busyAll > 0 ? wasted / busyAll : 0,
    requests: firsts,
    retries,
    amplification: firsts ? counted / firsts : Number.NaN,
    success: firsts ? succeeded / firsts : Number.NaN,
  }
}

/** When the client found out how attempt i went: at the answer, at its deadline, or straight away when rejected. */
export function answeredAt(run: SimRun, i: number): number {
  const o = run.outcome[i]
  if (o === Outcome.rejected) return run.arrive[i]
  if (o === Outcome.abandoned || o === Outcome.late) return run.arrive[i] + run.timeout
  return run.end[i]
}

/** A run cut into equal time bins: what came in, what went out and what was left inside, for plotting over time. */
export interface Timeline {
  /** Start of each bin, seconds. */
  t: Float64Array
  /** Bin width, seconds. */
  dt: number
  /** Per second, by arrival time: first attempts and retries. */
  firsts: Float64Array
  retries: Float64Array
  /** Per second, by the time the client found out: answered in time, timed out (late or abandoned), rejected, answered with an error. */
  ok: Float64Array
  timedOut: Float64Array
  rejected: Float64Array
  errors: Float64Array
  /** Attempts in the system (waiting or in service) at the end of each bin. */
  inSystem: Float64Array
  /** Mean response time of the ok answers in each bin, seconds (NaN when there were none). */
  latency: Float64Array
  /** Share of the servers' capacity in use during each bin, and the part of it spent on late answers. */
  busy: Float64Array
  wasted: Float64Array
}

export function timeline(run: SimRun, from: number, to: number, bins = 200): Timeline {
  const nb = Math.max(1, Math.floor(bins))
  const dt = (to - from) / nb
  const z = () => new Float64Array(nb)
  const out: Timeline = { t: Float64Array.from({ length: nb }, (_, b) => from + b * dt), dt, firsts: z(), retries: z(), ok: z(), timedOut: z(), rejected: z(), errors: z(), inSystem: z(), latency: z(), busy: z(), wasted: z() }
  if (!(dt > 0)) return out
  const latN = z()
  const delta = z()
  let before = 0
  const binOf = (x: number) => Math.floor((x - from) / dt)
  const add = (col: Float64Array, x: number, v = 1) => {
    const b = binOf(x)
    if (b >= 0 && b < nb) col[b] += v
  }
  // spread an interval of busy time over the bins it overlaps
  const spread = (col: Float64Array, a: number, b: number) => {
    const lo = Math.max(0, binOf(a))
    const hi = Math.min(nb - 1, binOf(b))
    for (let k = lo; k <= hi; k++) {
      const s = Math.max(a, from + k * dt)
      const e = Math.min(b, from + (k + 1) * dt)
      if (e > s) col[k] += e - s
    }
  }
  for (let i = 0; i < run.n; i++) {
    const a = run.arrive[i]
    if (a >= to) break
    add(run.attempt[i] > 0 ? out.retries : out.firsts, a)
    const o = run.outcome[i]
    if (o === Outcome.rejected) {
      add(out.rejected, a)
      continue
    }
    // in the system from arrival until it leaves (served or abandoned)
    if (a < from) before++
    else add(delta, a)
    const dep = run.end[i]
    if (dep < from) before--
    else add(delta, dep, -1)
    if (o === Outcome.abandoned || o === Outcome.late) add(out.timedOut, a + run.timeout)
    else if (o === Outcome.error) add(out.errors, dep)
    else {
      add(out.ok, dep)
      add(out.latency, dep, dep - a)
      add(latN, dep)
    }
    if (o !== Outcome.abandoned) {
      spread(out.busy, run.start[i], dep)
      if (o === Outcome.late) spread(out.wasted, run.start[i], dep)
    }
  }
  let acc = before
  for (let b = 0; b < nb; b++) {
    acc += delta[b]
    out.inSystem[b] = acc
    out.latency[b] = latN[b] ? out.latency[b] / latN[b] : Number.NaN
    for (const col of [out.firsts, out.retries, out.ok, out.timedOut, out.rejected, out.errors]) col[b] /= dt
    out.busy[b] /= dt * run.servers
    out.wasted[b] /= dt * run.servers
  }
  return out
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
 * Looks back over at most `lookback` arrivals (plenty for any queue a widget can show; an overloaded
 * system with a longer queue needs a larger one). Abandoned attempts wait until they leave.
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

/*
 * A feed-forward network of FIFO stations: each request visits a few stations in increasing index order (a
 * request path through app servers, a cache, a database primary or one of its replicas). Station k has
 * `servers` servers sharing one queue. Because no request ever goes back to an earlier station, the stations
 * can be settled one after another: station k sees the requests that finished their earlier visits, in the
 * order they got there.
 *
 * With Poisson arrivals, exponential service and random routing this is a Jackson network: every station
 * behaves like an M/M/c of its own (departures of an M/M/c are Poisson again, Burke), so the mean time
 * through is the sum of the stations' mean times (`mmc`), weighted by how often a request visits each.
 */

export interface NetworkStation {
  servers: number
  service: Dist
}

export interface NetworkOptions {
  /** Requests per second entering the network. */
  lambda: number
  stations: NetworkStation[]
  /** The stations one request visits, in increasing order; `kind` tags it for `networkStats` (default 0). */
  route: (r: Rand) => { path: number[]; kind?: number }
  /** Requests to simulate. Default 60 000. */
  count?: number
  seed?: number
  /** Share of the first requests left out of the statistics. Default 0.1. */
  warmup?: number
}

export interface NetworkRun {
  n: number
  arrive: Float64Array
  /** When each request left its last station. */
  done: Float64Array
  kind: Uint8Array
  warmup: number
  /** Per station: requests served, share of time its servers were busy, mean wait in its queue. */
  stations: { visits: number; utilization: number; meanWq: number }[]
}

/** Earliest-free-server bookkeeping for one station: a binary min-heap of the times its servers come free. */
function freeHeap(c: number) {
  const h = new Float64Array(c)
  return {
    min: () => h[0],
    /** The earliest-free server takes a job that ends at t. */
    replaceMin(t: number) {
      h[0] = t
      let i = 0
      for (;;) {
        const l = 2 * i + 1
        const r = l + 1
        let m = i
        if (l < c && h[l] < h[m]) m = l
        if (r < c && h[r] < h[m]) m = r
        if (m === i) return
        const x = h[i]
        h[i] = h[m]
        h[m] = x
        i = m
      }
    },
  }
}

export function simulateNetwork(opts: NetworkOptions): NetworkRun {
  const n = opts.count ?? 60_000
  const seed = opts.seed ?? 1
  const ra = rng(seed)
  const rr = rng(seed + 101)
  const rs = rng(seed + 202)
  const arrive = new Float64Array(n)
  const ready = new Float64Array(n)
  const kind = new Uint8Array(n)
  const paths: number[][] = new Array(n)
  const pos = new Uint16Array(n)
  let t = 0
  for (let i = 0; i < n; i++) {
    t += -Math.log(1 - ra()) / opts.lambda
    arrive[i] = t
    ready[i] = t
    const r = opts.route(rr)
    paths[i] = r.path
    kind[i] = r.kind ?? 0
  }
  const stations = opts.stations.map((st, k) => {
    const visitors: number[] = []
    for (let i = 0; i < n; i++) if (paths[i][pos[i]] === k) visitors.push(i)
    visitors.sort((a, b) => ready[a] - ready[b])
    const free = freeHeap(st.servers)
    let busy = 0
    let wq = 0
    let last = 0
    for (const i of visitors) {
      const start = Math.max(ready[i], free.min())
      const end = start + st.service.sample(rs)
      free.replaceMin(end)
      wq += start - ready[i]
      busy += end - start
      ready[i] = end
      pos[i]++
      if (end > last) last = end
    }
    const first = visitors.length ? arrive[visitors[0]] : 0
    return { visits: visitors.length, utilization: last > first ? busy / (st.servers * (last - first)) : 0, meanWq: visitors.length ? wq / visitors.length : 0 }
  })
  return { n, arrive, done: ready, kind, warmup: opts.warmup ?? 0.1, stations }
}

/** Response times through the network (all requests, or one kind): mean and quantiles, seconds. */
export function networkStats(run: NetworkRun, kind?: number) {
  const from = Math.floor(run.n * run.warmup)
  const w: number[] = []
  for (let i = from; i < run.n; i++) if (kind == null || run.kind[i] === kind) w.push(run.done[i] - run.arrive[i])
  const s = Float64Array.from(w).sort()
  let sum = 0
  for (let i = 0; i < s.length; i++) sum += s[i]
  return { count: s.length, meanW: s.length ? sum / s.length : 0, p50: quantileSorted(s, 0.5), p99: quantileSorted(s, 0.99) }
}
