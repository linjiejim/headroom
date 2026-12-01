import { rng } from "@/lab"

/*
 * Four rate limiters on the same traffic, the model behind LimitLab. The limit is LIMIT requests per second. Traffic
 * over HORIZON seconds: a steady Poisson stream of BASE a second, plus a burst of B requests spread evenly over
 * BURST_W seconds centred on t = 1, right across the boundary of two one-second windows.
 *
 *   固定窗口: a counter per calendar second [k, k + 1), reset at the boundary; allow while it is below LIMIT.
 *   滑动窗口: remember what was allowed; allow if fewer than LIMIT were allowed in the last second (a sliding log).
 *   令牌桶:   tokens drip in at LIMIT a second up to `bucket`; a request takes one or is refused.
 *   漏桶:     requests join a queue of at most `bucket` and leave it at LIMIT a second, evenly; a full queue refuses.
 *
 * The bound on what any one-second stretch lets through: 2·LIMIT for the fixed window (LIMIT just before the
 * boundary, LIMIT just after), LIMIT for the sliding window, LIMIT + bucket for the token bucket (a full bucket plus a
 * second's drip), LIMIT (+1) for the leaky bucket, whose output is a steady drip, paid for with waiting: up to
 * bucket / LIMIT seconds.
 */

export type Limiter = "fixed" | "sliding" | "token" | "leaky"

export const LIMIT = 100
export const BASE = 40
export const BURST_W = 0.2
export const HORIZON = 3

export interface LimitRun {
  arrivals: number[]
  /** For each arrival: allowed, and when it was passed on (the leaky bucket delays). */
  allowed: boolean[]
  out: number[]
  /** Most requests passed on within any one-second stretch. */
  maxPerSecond: number
  allowedCount: number
  rejectedCount: number
  /** Longest wait in the leaky bucket. */
  maxDelay: number
}

export function traffic(burst: number, seed = 4) {
  const r = rng(seed)
  const ts: number[] = []
  for (let t = -Math.log(1 - r()) / BASE; t < HORIZON; t += -Math.log(1 - r()) / BASE) ts.push(t)
  for (let i = 0; i < burst; i++) ts.push(1 - BURST_W / 2 + ((i + 0.5) / burst) * BURST_W)
  return ts.sort((a, b) => a - b)
}

export function simulateLimit(kind: Limiter, burst: number, bucket: number, seed = 4): LimitRun {
  const arrivals = traffic(burst, seed)
  const allowed: boolean[] = []
  const out: number[] = []
  let maxDelay = 0
  if (kind === "fixed") {
    let win = -1
    let count = 0
    for (const t of arrivals) {
      const w = Math.floor(t)
      if (w !== win) {
        win = w
        count = 0
      }
      const ok = count < LIMIT
      if (ok) count++
      allowed.push(ok)
      out.push(ok ? t : Number.NaN)
    }
  } else if (kind === "sliding") {
    const log: number[] = []
    let head = 0
    for (const t of arrivals) {
      while (head < log.length && log[head] <= t - 1) head++
      const ok = log.length - head < LIMIT
      if (ok) log.push(t)
      allowed.push(ok)
      out.push(ok ? t : Number.NaN)
    }
  } else if (kind === "token") {
    let tokens = bucket
    let last = 0
    for (const t of arrivals) {
      tokens = Math.min(bucket, tokens + (t - last) * LIMIT)
      last = t
      const ok = tokens >= 1
      if (ok) tokens -= 1
      allowed.push(ok)
      out.push(ok ? t : Number.NaN)
    }
  } else {
    // the queue drains one request every 1/LIMIT seconds; `free` is when the next slot opens
    const gap = 1 / LIMIT
    let free = 0
    const leaving: number[] = []
    let head = 0
    for (const t of arrivals) {
      while (head < leaving.length && leaving[head] <= t) head++
      const waiting = leaving.length - head
      const ok = waiting < bucket
      if (ok) {
        const leave = Math.max(t, free)
        free = leave + gap
        leaving.push(leave)
        maxDelay = Math.max(maxDelay, leave - t)
        out.push(leave)
      } else out.push(Number.NaN)
      allowed.push(ok)
    }
  }
  const passed = out.filter((x) => !Number.isNaN(x)).sort((a, b) => a - b)
  let maxPerSecond = 0
  for (let i = 0, j = 0; i < passed.length; i++) {
    while (passed[i] - passed[j] >= 1) j++
    maxPerSecond = Math.max(maxPerSecond, i - j + 1)
  }
  const allowedCount = allowed.filter(Boolean).length
  return { arrivals, allowed, out, maxPerSecond, allowedCount, rejectedCount: arrivals.length - allowedCount, maxDelay }
}

/** What any one-second stretch can let through at most, and the longest wait. */
export function limitBound(kind: Limiter, bucket: number) {
  if (kind === "fixed") return { perSecond: 2 * LIMIT, delay: 0 }
  if (kind === "sliding") return { perSecond: LIMIT, delay: 0 }
  if (kind === "token") return { perSecond: LIMIT + bucket, delay: 0 }
  return { perSecond: LIMIT + 1, delay: bucket / LIMIT }
}

/** Requests passed on in the second before each moment, for the plot. */
export function rollingCount(run: LimitRun, step = 0.01): [number, number][] {
  const passed = run.out.filter((x) => !Number.isNaN(x)).sort((a, b) => a - b)
  const pts: [number, number][] = []
  let lo = 0
  let hi = 0
  for (let t = 0; t <= HORIZON + 1e-9; t += step) {
    while (hi < passed.length && passed[hi] <= t) hi++
    while (lo < hi && passed[lo] <= t - 1) lo++
    pts.push([t, hi - lo])
  }
  return pts
}
