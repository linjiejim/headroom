import { dist, mm1Deadline, mm1k, simulateQueue, timeline } from "@/lab"

/*
 * One server that does MU requests a second, and a little more than that arriving. Clients give up after
 * `timeout` seconds. Three ways to queue:
 *   "grow"   an ever longer queue, and the server never finds out who gave up (it serves everyone)
 *   "skip"   the server checks the deadline before starting and skips the ones already given up on
 *   "bound"  the queue holds at most `limit` requests; arrivals beyond it are turned away at once
 * Goodput is the answers that came back in time, per second.
 *
 * Theory:
 * - grow: below ρ = 1 plain M/M/1 (e^(−(μ − λ)τ) of the answers are late). Past it, fluid: the wait grows
 *   at (λ − μ)/μ per second; once it passes the timeout (at τμ/(λ − μ)) every answer is late and goodput
 *   falls to zero while the server stays 100% busy.
 * - skip: M/M/1 with a deadline (mm1Deadline): the excess leaves, but answers still come late.
 * - bound: M/M/1/K with K = limit + 1 in the system (mm1k), and the share answered within the timeout.
 */

export const MU = 100
export const S = 1 / MU
export const HORIZON = 120

export type Strategy = "grow" | "skip" | "bound"
export const STRATEGIES: { value: Strategy; label: string }[] = [
  { value: "grow", label: "只加长队列" },
  { value: "skip", label: "过期就跳过" },
  { value: "bound", label: "限制队列长度" },
]

export interface OverloadSettings {
  load: number
  timeout: number
  limit: number
}

export function overload(strategy: Strategy, s: OverloadSettings, seed = 4) {
  const lambda = s.load * MU
  const run = simulateQueue({
    lambda,
    service: dist.exponential(S),
    duration: HORIZON,
    timeout: s.timeout,
    onTimeout: strategy === "skip" ? "leave" : "serve",
    capacity: strategy === "bound" ? Math.round(s.limit) : undefined,
    seed,
    warmup: 0.5,
  })
  const tl = timeline(run, 0, HORIZON, 60)
  return { run, tl, stats: run.stats }
}

export function overloadTheory(strategy: Strategy, s: OverloadSettings) {
  const lambda = s.load * MU
  if (strategy === "skip") {
    const th = mm1Deadline(lambda, S, s.timeout)
    return { goodput: th.goodput, wasted: th.wasted, lost: th.abandoned, collapseAt: Infinity }
  }
  if (strategy === "bound") {
    const th = mm1k(lambda, S, Math.round(s.limit) + 1, s.timeout)
    return { goodput: th.goodput, wasted: th.throughput > 0 ? Math.max(0, 1 - th.withinTau) : 0, lost: th.blocked, collapseAt: Infinity }
  }
  // grow: past ρ = 1 the wait passes the timeout at τμ/(λ − μ) seconds and goodput is zero after that
  if (lambda < MU) {
    // plain M/M/1: the response time is exponential at μ − λ, so e^(−(μ − λ)τ) of the answers come too late
    const late = Math.exp(-(MU - lambda) * s.timeout)
    return { goodput: lambda * (1 - late), wasted: late, lost: 0, collapseAt: Infinity }
  }
  return { goodput: 0, wasted: 1, lost: 0, collapseAt: (s.timeout * MU) / (lambda - MU) }
}
