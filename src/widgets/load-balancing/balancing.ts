import { dist, simulateQueue, type Routing } from "@/lab"

/*
 * Ten servers behind a balancer, some of them half as fast (an older machine, a noisy neighbour, a sick
 * disk). Utilisation is quoted against the whole cluster's capacity, so "70%" means 70% of what the ten
 * can do together, slow ones counted at half.
 *
 * Theory for the two rules that ignore the servers' state:
 * - random: each server gets a Poisson stream at λ/N, an M/M/1 at its own speed; the response time of
 *   the cluster is a mixture of exponentials, P(W > t) = Σ e^(−(μₖ − λ/N)·t) / N.
 * - round-robin: each server gets every N-th arrival, so its gaps are Erlang-N, an E_N/M/1 queue. GI/M/1:
 *   σ solves σ = A*(μ(1 − σ)) with A*(s) = (λ/(λ + s))^N, and the response time is exponential at μ(1 − σ).
 * Either way a slow server gets the same share as a fast one: unstable as soon as λ/N ≥ μ_slow.
 * Least connections and two random choices look at queue lengths; they have no closed form here.
 */

export const N = 10
export const S = 0.05
export const SLOW_SPEED = 0.5

export type Strategy = Exclude<Routing, "shared">
export const STRATEGIES: { value: Strategy; label: string }[] = [
  { value: "round-robin", label: "轮询" },
  { value: "random", label: "随机" },
  { value: "least", label: "最少连接" },
  { value: "two-choices", label: "随机挑两台" },
]

/** The slow servers are the last ones: least connections breaks ties towards the first, and that must not favour them. */
export const isSlow = (k: number, slow: number) => k >= N - slow
export const speedsOf = (slow: number) => Array.from({ length: N }, (_, k) => (isSlow(k, slow) ? SLOW_SPEED : 1))
/** Requests per second the cluster can serve with `slow` slow servers. */
export const capacityOf = (slow: number) => (N - slow + slow * SLOW_SPEED) / S

export function balance(strategy: Strategy, slow: number, rho: number, count = 40_000, seed = 11) {
  return simulateQueue({ lambda: rho * capacityOf(slow), service: dist.exponential(S), servers: N, routing: strategy, speeds: speedsOf(slow), count, seed })
}

/** Response-time theory for random and round-robin: each server's exponential rate θₖ, or null for the rules without a closed form. */
export function balanceTheory(strategy: Strategy, slow: number, rho: number) {
  if (strategy !== "random" && strategy !== "round-robin") return null
  const lambda = rho * capacityOf(slow)
  const each = lambda / N
  const thetas = speedsOf(slow).map((sp) => {
    const mu = sp / S
    if (each >= mu) return 0 // unstable: the queue grows without end
    if (strategy === "random") return mu - each
    // E_N/M/1: iterate σ = (λ/(λ + μ(1 − σ)))^N from 0; it converges to the root in (0, 1)
    let sigma = 0
    for (let i = 0; i < 500; i++) sigma = (lambda / (lambda + mu * (1 - sigma))) ** N
    return mu * (1 - sigma)
  })
  const stable = thetas.every((t) => t > 0)
  const mean = stable ? thetas.reduce((s, t) => s + 1 / t, 0) / N : Infinity
  const quantile = (p: number) => {
    if (!stable) return Infinity
    // P(W > t) = mean of e^(−θₖ t): bisection
    const survive = (t: number) => thetas.reduce((s, th) => s + Math.exp(-th * t), 0) / N
    let lo = 0
    let hi = 1
    while (survive(hi) > 1 - p) hi *= 2
    for (let i = 0; i < 60; i++) {
      const mid = (lo + hi) / 2
      if (survive(mid) > 1 - p) lo = mid
      else hi = mid
    }
    return (lo + hi) / 2
  }
  return { stable, mean, p99: quantile(0.99), slowRho: slow ? each / (SLOW_SPEED / S) : each / (1 / S) }
}

export const RHOS = [0.3, 0.45, 0.6, 0.7, 0.8, 0.9]

/** p99 against utilisation for every strategy, simulated once per number of slow servers (about 150 ms). */
const curves = new Map<number, Record<Strategy, [number, number][]>>()
export function p99Curves(slow: number) {
  let c = curves.get(slow)
  if (!c) {
    c = {} as Record<Strategy, [number, number][]>
    for (const { value } of STRATEGIES) c[value] = RHOS.map((rho) => [rho, balance(value, slow, rho, 20_000, 5).stats.p99] as [number, number])
    curves.set(slow, c)
  }
  return c
}
