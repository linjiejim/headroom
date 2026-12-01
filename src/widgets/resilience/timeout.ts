import { dist, meanCapped, rng, simulateQueue, type Dist } from "@/lab"

/*
 * A caller with a pool of POOL threads makes RATE calls a second to a dependency, the model behind TimeoutLab. The
 * dependency answers like the first stage's mixture, plus a share that hangs:
 *   most    normal   lognormal, mean 40 ms (cv 0.6)
 *   2%      slow     lognormal, mean 400 ms (cv 0.5): a cold cache, a GC pause
 *   1%      stuck    lognormal, mean 30 s (cv 0.2): a dead connection nobody closed (the share is a slider)
 * A call holds a thread until the answer or the timeout τ, whichever comes first: min(X, τ). Threads in use follow
 * Little's law, L = λ · E[min(X, τ)] (meanCapped). Past the pool size calls wait for a thread; the caller's own
 * latency then grows without bound. The caller is simulated as an M/G/POOL queue (simulateQueue) whose service time
 * is min(X, τ).
 *
 * A timeout "kills" a call that would have answered: P(X > τ) over the normal and slow parts (stuck calls never answer
 * in time anyway).
 */

export const RATE = 200
export const POOL = 40
export const NORMAL = dist.lognormal(0.04, 0.6)
export const SLOW = dist.lognormal(0.4, 0.5)
export const STUCK = dist.lognormal(30, 0.2)
export const SLOW_SHARE = 0.02

/** The dependency's latency when a share `stuck` of calls hang (normal calls make up the rest). */
export function downstream(stuck: number) {
  return dist.mixture([
    { weight: 1 - SLOW_SHARE - stuck, dist: NORMAL },
    { weight: SLOW_SHARE, dist: SLOW },
    { weight: Math.max(1e-9, stuck), dist: STUCK },
  ])
}

/** min(X, τ) as a distribution, for the simulator. */
function capped(d: Dist, tau: number): Dist {
  return {
    name: "capped",
    mean: meanCapped(d, tau),
    cv: 1,
    sample: (r) => Math.min(d.sample(r), tau),
    cdf: (x) => (x >= tau ? 1 : d.cdf(x)),
    quantile: (p) => Math.min(d.quantile(p), tau),
  }
}

/** Theory: threads held, calls cut off that would have answered, and the pool's load. */
export function timeoutTheory(tau: number, stuck = 0.01, steps = 2000) {
  const held = RATE * meanCapped(downstream(stuck), tau, steps)
  const killed = (1 - SLOW_SHARE - stuck) * (1 - NORMAL.cdf(tau)) + SLOW_SHARE * (1 - SLOW.cdf(tau))
  return { held, killed, load: held / POOL }
}

export function simulateTimeout(tau: number, stuck = 0.01, seed = 5) {
  const normal = 1 - SLOW_SHARE - stuck
  const run = simulateQueue({ lambda: RATE, service: capped(downstream(stuck), tau), servers: POOL, duration: 60, seed })
  const util = run.stats.utilization.reduce((s, u) => s + u, 0)
  // which calls the timeout cut off, from the same mixture
  const r = rng(seed + 77)
  let healthy = 0
  let cut = 0
  for (let i = 0; i < 10_000; i++) {
    const u = r()
    const x = u < normal ? NORMAL.sample(r) : u < normal + SLOW_SHARE ? SLOW.sample(r) : Infinity
    if (!Number.isFinite(x)) continue
    healthy++
    if (x > tau) cut++
  }
  return { held: util, killed: (cut / healthy) * (normal + SLOW_SHARE), p99: run.stats.p99, meanW: run.stats.meanW, waited: run.stats.waitedShare }
}
