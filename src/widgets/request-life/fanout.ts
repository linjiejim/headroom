import { dist, normalCdf, normalQuantile, type Rand } from "@/lab"

/*
 * The fan-out model behind FanOutLab: a page calls N backends in parallel and waits for the slowest.
 * One call is fast (lognormal, mean 10 ms) with probability 1 − p and slow (lognormal, mean 300 ms: a GC
 * pause, a cold cache, a busy disk) with probability p. A page slower than 100 ms counts as slow; no fast
 * call gets there (the chance is about 1 in 10 million), and nearly every slow call does.
 *
 * Hedging (Dean & Barroso, "The Tail at Scale"): when a call is still out after d, the call's own p95,
 * send a copy to another replica and take whichever answers first, so a hedged call takes
 * min(X₁, d + X₂). Independent replicas: the copy is fast or slow afresh. Correlated: whatever made the
 * first one slow (an overloaded tier, a heavy request) makes the copy slow too.
 *
 * Theory is exact for this model. The Monte Carlo samples pages from the same model without drawing
 * every call: the number of slow calls is binomial, and the slowest of n identical calls is drawn
 * directly from its order statistic (the max of n draws has CDF Fⁿ). Only calls still out at d, about
 * 5% of them, are drawn one by one with their copies. That keeps 20 000 pages of up to 200 calls fast.
 */

export const FAST_MEAN = 0.01
export const FAST_CV = 0.5
export const SLOW_MEAN = 0.3
export const SLOW_CV = 0.3
/** A page slower than this counts as slow. */
export const SLOW_PAGE = 0.1
/** Copies go out after the call has been out this long: the call's p95. */
export const HEDGE_AT = 0.95

export type Hedge = "off" | "independent" | "correlated"

interface Logn {
  mu: number
  s: number
}
const logn = (mean: number, cv: number): Logn => {
  const s2 = Math.log(1 + cv * cv)
  return { mu: Math.log(mean) - s2 / 2, s: Math.sqrt(s2) }
}
const FAST = logn(FAST_MEAN, FAST_CV)
const SLOW = logn(SLOW_MEAN, SLOW_CV)
const cdf = (c: Logn, x: number) => (x <= 0 ? 0 : normalCdf((Math.log(x) - c.mu) / c.s))
const sf = (c: Logn, x: number) => 1 - cdf(c, x)
const inv = (c: Logn, u: number) => Math.exp(c.mu + c.s * normalQuantile(u))
/** A uniform kept off 0 and 1, so a quantile never comes back infinite. */
const open = (r: Rand) => Math.min(1 - 1e-12, Math.max(1e-12, r()))

/** One call before hedging: the mixture of fast and slow. */
export function callDist(p: number) {
  return dist.mixture([
    { weight: 1 - p, dist: dist.lognormal(FAST_MEAN, FAST_CV) },
    { weight: p, dist: dist.lognormal(SLOW_MEAN, SLOW_CV) },
  ])
}

/** When the copy goes out: the call's p95. */
export function hedgeDelay(p: number) {
  return callDist(p).quantile(HEDGE_AT)
}

/** P(one call takes longer than x), with hedging as chosen. */
export function callSurvival(x: number, p: number, hedge: Hedge, d: number): number {
  const s = (t: number) => (1 - p) * sf(FAST, t) + p * sf(SLOW, t)
  if (hedge === "off" || x <= d) return s(x)
  if (hedge === "independent") return s(x) * s(x - d)
  return (1 - p) * sf(FAST, x) * sf(FAST, x - d) + p * sf(SLOW, x) * sf(SLOW, x - d)
}

/** 1 − (1 − q)ᴺ without losing a small q to rounding. */
export const anyOf = (q: number, n: number) => -Math.expm1(n * Math.log1p(-Math.min(q, 1 - 1e-15)))

/** P(a page of N calls is slower than x). */
export function pageSlow(x: number, n: number, p: number, hedge: Hedge, d: number) {
  return anyOf(callSurvival(x, p, hedge, d), n)
}

/** The x where a decreasing survival function falls to `target`, by bisection. */
function solve(survival: (x: number) => number, target: number) {
  let lo = 0
  let hi = 60
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2
    if (survival(mid) > target) lo = mid
    else hi = mid
  }
  return (lo + hi) / 2
}

/** The q-quantile of one call's latency (hedged as chosen). */
export function callQuantile(q: number, p: number, hedge: Hedge, d: number) {
  return solve((x) => callSurvival(x, p, hedge, d), 1 - q)
}

/** The q-quantile of a page's latency: the slowest of N calls is below x with probability (1 − S(x))ᴺ. */
export function pageQuantile(q: number, n: number, p: number, hedge: Hedge, d: number) {
  return solve((x) => pageSlow(x, n, p, hedge, d), 1 - q)
}

// ── sampling ────────────────────────────────────────────────────────────────

/** Binomial(n, p) by inversion; fine for n up to a few hundred. */
export function binomial(r: Rand, n: number, p: number): number {
  if (n <= 0 || p <= 0) return 0
  if (p >= 1) return n
  if (p > 0.5) return n - binomial(r, n, 1 - p)
  const u = r()
  const ratio = p / (1 - p)
  let k = 0
  let pmf = (1 - p) ** n
  let acc = pmf
  while (u > acc && k < n) {
    pmf *= ((n - k) / (k + 1)) * ratio
    k++
    acc += pmf
  }
  return k
}

/** The slowest of n calls from population c, all known to be at most d (F(d) = below). */
function slowestBelow(r: Rand, c: Logn, n: number, below: number, d: number) {
  return Math.min(d, inv(c, below * open(r) ** (1 / n)))
}

export interface PageRun {
  /** Share of pages slower than SLOW_PAGE. */
  slowShare: number
  /** Median page latency, seconds. */
  median: number
  /** Copies sent per call. */
  extra: number
}

/** M pages of N calls each, seeded. */
export function simulatePages(r: Rand, pages: number, n: number, p: number, hedge: Hedge, d: number): PageRun {
  const lat = new Float64Array(pages)
  let slow = 0
  let copies = 0
  const pops = [FAST, SLOW]
  // share of each population already back by the time a copy would go out
  const belows = pops.map((pop) => (hedge === "off" ? 1 : cdf(pop, d)))
  for (let k = 0; k < pages; k++) {
    const nSlow = binomial(r, n, p)
    const count = [n - nSlow, nSlow]
    let worst = 0
    for (let c = 0; c < 2; c++) {
      const m = count[c]
      if (m === 0) continue
      const pop = pops[c]
      if (hedge === "off") {
        worst = Math.max(worst, slowestBelow(r, pop, m, 1, Infinity))
        continue
      }
      const below = belows[c]
      const out = binomial(r, m, 1 - below)
      if (m - out > 0) worst = Math.max(worst, slowestBelow(r, pop, m - out, below, d))
      for (let j = 0; j < out; j++) {
        const first = Math.max(d, inv(pop, below + (1 - below) * r()))
        const copyPop = hedge === "correlated" ? pop : r() < p ? SLOW : FAST
        const copy = d + inv(copyPop, open(r))
        worst = Math.max(worst, Math.min(first, copy))
      }
      copies += out
    }
    lat[k] = worst
    if (worst > SLOW_PAGE) slow++
  }
  lat.sort()
  return { slowShare: slow / pages, median: lat[Math.floor(pages / 2)], extra: copies / (pages * n) }
}

export type CallState = "ok" | "slow" | "rescued"

/** One page drawn call by call, for the picture: how each call ended, and the page's latency. */
export function drawPage(r: Rand, n: number, p: number, hedge: Hedge, d: number): { calls: CallState[]; latency: number } {
  const calls: CallState[] = []
  let worst = 0
  for (let i = 0; i < n; i++) {
    const pop = r() < p ? SLOW : FAST
    const first = inv(pop, open(r))
    let y = first
    if (hedge !== "off" && first > d) {
      const copyPop = hedge === "correlated" ? pop : r() < p ? SLOW : FAST
      y = Math.min(first, d + inv(copyPop, open(r)))
    }
    worst = Math.max(worst, y)
    calls.push(y > SLOW_PAGE ? "slow" : first > SLOW_PAGE ? "rescued" : "ok")
  }
  return { calls, latency: worst }
}
