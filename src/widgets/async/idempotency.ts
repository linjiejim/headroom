import { dist, rng } from "@/lab"

/*
 * A payment API and the ways the same payment arrives twice. The provider takes LATENCY to answer (lognormal,
 * mean 300 ms, a long tail). The client gives up after `timeout` and retries up to MAX_RETRIES times, waiting
 * a fully jittered backoff of 1, 3, 9, 27 s (uniform in [0, base·3^(k−1)]) after each timeout. Separately, with
 * probability REPLAY the client crashes before it hears back and, once restarted, sends the payment again
 * after a delay of minutes to hours (lognormal, mean 10 minutes).
 *
 * Every request that reaches the provider is carried out, even if the client already gave up. With an
 * idempotency key, the provider remembers the key for `window` seconds from when it first carried the payment
 * out, and answers a repeat within that window from memory instead of charging again.
 *
 * Theory: an attempt times out with probability q = P(latency > timeout). Retry k happens after k timeouts,
 * at a_k = k·timeout + d_1 + … + d_k; the payment is charged twice if the first retry to arrive after the
 * window exists: Σ_k q^k·[P(a_k > W) − P(a_(k−1) > W)]. A replay adds REPLAY·P(R > W). Without a key every
 * repeat is a second charge: q + REPLAY − q·REPLAY.
 */

export const LATENCY = dist.lognormal(0.3, 1.2)
export const MAX_RETRIES = 4
export const BACKOFF = [1, 3, 9, 27]
export const REPLAY = 0.002
export const REPLAY_DELAY = dist.lognormal(600, 1.5)
export const PAYMENTS = 300_000
/** Payments a second, for how many keys the provider has to keep. */
export const RATE = 50

export interface IdemSettings {
  keyed: boolean
  window: number
  timeout: number
}

export function simulatePayments(s: IdemSettings, seed = 7) {
  const r = rng(seed)
  let doubled = 0
  let deduped = 0
  let repeats = 0
  for (let p = 0; p < PAYMENTS; p++) {
    // attempt times relative to the first, and whether each was carried out
    let keyAt = 0 // the first attempt is always carried out and stores the key
    let charges = 1
    let t = 0
    const repeat = (at: number) => {
      repeats++
      if (s.keyed && at < keyAt + s.window) deduped++
      else {
        charges++
        keyAt = at
      }
    }
    let late = LATENCY.sample(r) > s.timeout
    for (let k = 0; k < MAX_RETRIES && late; k++) {
      t += s.timeout + BACKOFF[k] * r()
      repeat(t)
      late = LATENCY.sample(r) > s.timeout
    }
    if (r() < REPLAY) repeat(REPLAY_DELAY.sample(r))
    if (charges > 1) doubled++
  }
  return { doubled: doubled / PAYMENTS, deduped: deduped / PAYMENTS, repeats: repeats / PAYMENTS }
}

// the distribution of a_k = k·timeout + d_1 + … + d_k, on a grid, for the theory (built once; d_k doesn't depend on the settings)
const STEP = 0.02
const sums = (() => {
  // density of d_1 + … + d_k as arrays on the grid, k = 0 … MAX_RETRIES
  const out: Float64Array[] = [Float64Array.of(1 / STEP)]
  for (let k = 0; k < MAX_RETRIES; k++) {
    const prev = out[k]
    const w = Math.round(BACKOFF[k] / STEP)
    const next = new Float64Array(prev.length + w)
    // convolve with the uniform on [0, BACKOFF[k]]: a running sum over a window of w cells
    let acc = 0
    for (let i = 0; i < next.length; i++) {
      if (i < prev.length) acc += prev[i]
      if (i - w >= 0 && i - w < prev.length) acc -= prev[i - w]
      next[i] = (acc * STEP) / BACKOFF[k]
    }
    out.push(next)
  }
  return out
})()

/** P(d_1 + … + d_k > x). */
function jitterTail(k: number, x: number) {
  if (x < 0) return 1
  const dens = sums[k]
  const cut = Math.floor(x / STEP)
  let s = 0
  for (let i = cut + 1; i < dens.length; i++) s += dens[i] * STEP
  return k === 0 ? (x < 0 ? 1 : 0) : Math.min(1, s)
}

export function paymentsTheory(s: IdemSettings) {
  const q = 1 - LATENCY.cdf(s.timeout)
  const replay = REPLAY
  if (!s.keyed) return { doubled: q + replay - q * replay, q }
  // P(a_k > W) with a_0 = 0
  const beyond = (k: number) => (k === 0 ? 0 : jitterTail(k, s.window - k * s.timeout))
  let fromRetries = 0
  for (let k = 1; k <= MAX_RETRIES; k++) fromRetries += q ** k * (beyond(k) - beyond(k - 1))
  const fromReplay = replay * (1 - REPLAY_DELAY.cdf(s.window))
  return { doubled: fromRetries + fromReplay - fromRetries * fromReplay, q }
}
