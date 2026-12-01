import { dist, retryTheory, rng, simulateQueue, timeline, type RetryPolicy } from "@/lab"

/*
 * Two models for the retries lesson.
 *
 * 1. A dependency that fails outright for a while (RetryLoadLab). On simulateQueue: 150 requests a second, 10 servers
 *    at 50 ms (capacity 200 a second); from OUTAGE_AT for `outage` seconds every attempt fails fast (an error after 5%
 *    of the work). Clients retry failures up to `max` times with exponential backoff from `base`, optionally full
 *    jitter and a 10% budget. While everything fails, each request makes 1 + max attempts (retryTheory with p = 1),
 *    or 1 + budget with a budget: the dependency that is down sees that many times its normal traffic.
 *
 * 2. Clients that fail at the same instant (JitterLab). N clients lose their connection when a server restarts at
 *    t = 0 and all retry. The server takes CAP requests per SLOT; in a crowded slot a random CAP get through and the
 *    rest fail and back off again: the k-th retry waits BASE · 2^(k−1), as is, fully jittered (uniform in [0, d]) or
 *    half jittered (d/2 + uniform in [0, d/2]). Without jitter the whole crowd lands together every time, CAP of them
 *    get through per round, and the gaps double: ⌈N/CAP⌉ rounds, done after BASE · (2^(rounds−1) − 1) beyond the first
 *    retry, N + (N−CAP) + (N−2·CAP) + … attempts. Jitter spreads each round out (Brooker, "Exponential Backoff And
 *    Jitter", AWS Architecture Blog, 2015).
 */

export const RATE = 150
export const SERVERS = 10
export const SERVICE = 0.05
export const OUTAGE_AT = 10
export const HORIZON = 40

export interface LoadSetup {
  outage: number
  max: number
  base: number
  jitter: boolean
  budget: boolean
}

export function policyOf(s: LoadSetup): RetryPolicy | undefined {
  if (s.max <= 0) return undefined
  return { max: s.max, base: s.base, factor: 2, jitter: s.jitter ? "full" : "none", budget: s.budget ? 0.1 : undefined }
}

export function simulateLoad(s: LoadSetup, seed = 3) {
  const end = OUTAGE_AT + s.outage
  const run = simulateQueue({
    lambda: RATE,
    service: dist.exponential(SERVICE),
    servers: SERVERS,
    duration: HORIZON,
    timeout: 1,
    seed,
    errorRate: (t) => (t >= OUTAGE_AT && t < end ? 1 : 0),
    errorCost: 0.05,
    retry: policyOf(s),
  })
  const tl = timeline(run, 0, HORIZON, 160)
  // attempts per first attempt among requests that started well inside the outage (their retries also fall inside)
  let firsts = 0
  let attempts = 0
  const inner = (t: number) => t >= OUTAGE_AT + 0.5 && t < end - 0.5 - 2 * s.base * 2 ** Math.max(0, s.max - 1)
  for (let i = 0; i < run.n; i++) {
    if (run.attempt[i] === 0 && inner(run.arrive[i])) firsts++
  }
  // count every attempt of those requests
  const counted = new Set<number>()
  for (let i = 0; i < run.n; i++) if (run.attempt[i] === 0 && inner(run.arrive[i])) counted.add(run.request[i])
  for (let i = 0; i < run.n; i++) if (counted.has(run.request[i])) attempts++
  let peak = 0
  for (let b = 0; b < tl.t.length; b++) peak = Math.max(peak, tl.firsts[b] + tl.retries[b])
  return { tl, perRequest: firsts ? attempts / firsts : Number.NaN, failed: 1 - run.stats.success, peak, amplification: run.stats.amplification }
}

export function loadTheory(s: LoadSetup) {
  const th = retryTheory(1, s.max, s.budget ? 0.1 : Infinity)
  return { perRequest: th.attempts, load: RATE * th.attempts }
}

// ── synchronized clients ────────────────────────────────────────────────────

export const SLOT = 0.01
export const CAP = 10
export const BASE = 0.01
export const MAX_TRIES = 14

export type Jitter = "none" | "full" | "equal"

export interface HerdRun {
  /** When each client got through (Infinity: never). */
  done: number[]
  attempts: number
  /** The busiest slot: how many arrived in it. */
  peak: number
  finish: number
  /** Arrivals per slot, for the plot. */
  load: [number, number][]
}

export function simulateHerd(n: number, jitter: Jitter, seed = 11): HerdRun {
  const r = rng(seed)
  // every client's next attempt time and how many retries it has made
  const next = Array.from({ length: n }, () => backoff(1))
  const tries = Array.from({ length: n }, () => 1)
  const done = Array.from({ length: n }, () => Infinity)
  function backoff(k: number) {
    const d = BASE * 2 ** (k - 1)
    return jitter === "none" ? d : jitter === "full" ? d * r() : d / 2 + (d / 2) * r()
  }
  let attempts = 0
  let peak = 0
  const perSlot = new Map<number, number>()
  for (let guard = 0; guard < 100_000; guard++) {
    // the earliest slot anyone is waiting for
    let first = Infinity
    for (let i = 0; i < n; i++) if (done[i] === Infinity && tries[i] <= MAX_TRIES) first = Math.min(first, next[i])
    if (!Number.isFinite(first)) break
    const slot = Math.floor(first / SLOT + 1e-9)
    const here: number[] = []
    for (let i = 0; i < n; i++) if (done[i] === Infinity && tries[i] <= MAX_TRIES && Math.floor(next[i] / SLOT + 1e-9) === slot) here.push(i)
    attempts += here.length
    peak = Math.max(peak, here.length)
    perSlot.set(slot, here.length)
    // a random CAP of them get through
    for (let k = here.length - 1; k > 0; k--) {
      const j = Math.floor(r() * (k + 1))
      ;[here[k], here[j]] = [here[j], here[k]]
    }
    here.forEach((i, k) => {
      if (k < CAP) done[i] = (slot + 1) * SLOT
      else {
        tries[i]++
        next[i] = (slot + 1) * SLOT + backoff(tries[i])
      }
    })
  }
  const finish = Math.max(...done.map((d) => (Number.isFinite(d) ? d : 0)))
  const load = [...perSlot.entries()].sort((a, b) => a[0] - b[0]).map(([s, k]) => [s * SLOT, k / SLOT] as [number, number])
  return { done, attempts, peak, finish, load }
}

/** Without jitter, exactly: ⌈N/CAP⌉ rounds, the gaps doubling (keep N ≤ CAP · MAX_TRIES). */
export function herdTheory(n: number) {
  const rounds = Math.min(MAX_TRIES, Math.ceil(n / CAP))
  let attempts = 0
  for (let k = 0; k < rounds; k++) attempts += n - k * CAP
  // round k starts BASE·(2^k − 1) + (k − 1)·SLOT after the restart and takes one slot
  const finish = BASE * (2 ** rounds - 1) + rounds * SLOT
  return { rounds, attempts, finish }
}

/** The no-jitter completions as a staircase: CAP more clients at the end of each round. */
export function herdStairs(n: number): [number, number][] {
  const pts: [number, number][] = [[0.001, 0]]
  const rounds = Math.min(MAX_TRIES, Math.ceil(n / CAP))
  for (let k = 1; k <= rounds; k++) pts.push([BASE * (2 ** k - 1) + k * SLOT, Math.min(n, k * CAP)])
  return pts
}

/** Clients through by time t, for a step plot. */
export function completions(run: HerdRun): [number, number][] {
  const ts = run.done.filter(Number.isFinite).sort((a, b) => a - b)
  const pts: [number, number][] = [[0.001, 0]]
  ts.forEach((t, i) => pts.push([t, i + 1]))
  return pts
}
