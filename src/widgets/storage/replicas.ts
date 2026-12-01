import { dist, rng } from "@/lab"

/*
 * Reads go to replicas, writes to the primary; replicas apply the primary's changes after a lag. Each write's
 * lag is lognormal with mean `lag` and a long tail (cv 1.5: a long transaction, a burst of writes, a slow disk).
 * After writing, the user reads what they wrote after a think time δ (lognormal, mean 1 s: they submit a
 * form and the next page loads). Three ways to route that read:
 *   "any"      any replica: stale if the lag is longer than δ
 *   "primary"  for `window` seconds after their write, the user's reads go to the primary
 *   "wait"     the read carries the write's position and the replica waits until it has caught up
 *
 * Theory: P(stale) = P(lag > δ), and with the window P(lag > δ, δ > window), integrated over both lognormals.
 * Waiting costs E[(lag − δ)⁺] of extra latency. The primary takes WRITES × P(δ ≤ window) extra reads a second.
 */

export type Route = "any" | "primary" | "wait"
export const ROUTES: { value: Route; label: string }[] = [
  { value: "any", label: "随便读从库" },
  { value: "primary", label: "写后一段时间读主库" },
  { value: "wait", label: "等从库追上" },
]

export const WRITES = 500
export const READS = 10_000
export const LAG_CV = 1.5
export const THINK = dist.lognormal(1, 1)
export const SAMPLES = 80_000

export interface ReplicaSettings {
  route: Route
  lag: number
  window: number
}

const lagOf = (mean: number) => dist.lognormal(mean, LAG_CV)

export function simulateReplicas(s: ReplicaSettings, seed = 4) {
  const r = rng(seed)
  const lag = lagOf(s.lag)
  let stale = 0
  let toPrimary = 0
  let waited = 0
  const waits: number[] = []
  for (let i = 0; i < SAMPLES; i++) {
    const l = lag.sample(r)
    const d = THINK.sample(r)
    if (s.route === "primary" && d <= s.window) {
      toPrimary++
      continue
    }
    if (s.route === "wait") {
      const w = Math.max(0, l - d)
      waited += w
      if (w > 0) waits.push(w)
      continue
    }
    if (l > d) stale++
  }
  waits.sort((a, b) => a - b)
  return {
    stale: stale / SAMPLES,
    primaryReads: (toPrimary / SAMPLES) * WRITES,
    meanWait: waited / SAMPLES,
    waitedShare: waits.length / SAMPLES,
    p99Wait: waits.length ? quantileOf(waits, 0.99 * SAMPLES - (SAMPLES - waits.length)) : 0,
  }
}

function quantileOf(sortedWaits: number[], rank: number) {
  const i = Math.max(0, Math.min(sortedWaits.length - 1, Math.floor(rank)))
  return sortedWaits[i]
}

/** Expectation over δ by its quantiles (midpoints of n equal-probability slices). */
function overThink(f: (d: number) => number, n = 400) {
  let s = 0
  for (let i = 0; i < n; i++) s += f(THINK.quantile((i + 0.5) / n))
  return s / n
}

/** P(stale) alone: cheap enough to draw a curve with. */
export function staleTheory(s: ReplicaSettings, n = 400) {
  if (s.route === "wait") return 0
  const lag = lagOf(s.lag)
  return overThink((d) => (s.route === "primary" && d <= s.window ? 0 : 1 - lag.cdf(d)), n)
}

export function replicaTheory(s: ReplicaSettings) {
  const lag = lagOf(s.lag)
  const survive = (x: number) => 1 - lag.cdf(x)
  const stale = staleTheory(s)
  const primaryReads = s.route === "primary" ? THINK.cdf(s.window) * WRITES : 0
  // E[(lag − δ)⁺] = E_δ[∫_δ^∞ P(lag > x) dx]
  const meanWait =
    s.route === "wait"
      ? overThink((d) => {
          // ∫_d^∞ S(x) dx by Simpson on a log grid up to far into the tail
          const hi = lag.quantile(0.99999)
          if (d >= hi) return 0
          const n = 200
          const a = Math.log(d + 1e-6)
          const b = Math.log(hi)
          let acc = 0
          for (let k = 0; k <= n; k++) {
            const u = a + ((b - a) * k) / n
            const x = Math.exp(u)
            const w = k === 0 || k === n ? 1 : k % 2 ? 4 : 2
            acc += w * survive(x) * x
          }
          return (acc * (b - a)) / (3 * n)
        }, 200)
      : 0
  return { stale, primaryReads, meanWait }
}
