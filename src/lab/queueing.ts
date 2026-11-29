/*
 * Queueing theory, the closed forms the simulations are checked against. Times are in seconds, rates in
 * requests per second. `s` is the mean service time (1/μ), `lambda` the arrival rate, ρ = λ·s / c the
 * utilisation. Every model is FIFO with Poisson arrivals. Past ρ = 1 nothing is stable and the waits are
 * Infinity: the queue grows without end.
 */

export interface QueueTheory {
  /** Utilisation per server, λ·s / c. */
  rho: number
  stable: boolean
  /** Mean time in the queue, before service starts. */
  Wq: number
  /** Mean time in the system: queue + service. */
  W: number
  /** Mean number waiting, and in the system (Little: L = λ·W). */
  Lq: number
  L: number
  /** Probability an arrival has to wait at all. */
  pWait: number
  /** The p-quantile of the time in the system (response time), when theory has it. */
  quantileW?: (p: number) => number
  /** The p-quantile of the time in the queue. */
  quantileWq?: (p: number) => number
}

const unstable = (rho: number): QueueTheory => ({
  rho,
  stable: false,
  Wq: Infinity,
  W: Infinity,
  Lq: Infinity,
  L: Infinity,
  pWait: 1,
  quantileW: () => Infinity,
  quantileWq: () => Infinity,
})

/** Bisection on a decreasing survival function P(X > t): the t where it falls to 1 − p. */
function quantileFromSurvival(survival: (t: number) => number, p: number, scale: number): number {
  const target = 1 - p
  if (survival(0) <= target) return 0
  let lo = 0
  let hi = Math.max(scale, 1e-12)
  while (survival(hi) > target && hi < 1e12) hi *= 2
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2
    if (survival(mid) > target) lo = mid
    else hi = mid
  }
  return (lo + hi) / 2
}

/** M/M/1: one server, exponential service. W = s / (1 − ρ), and the response time is itself exponential. */
export function mm1(lambda: number, s: number): QueueTheory {
  const rho = lambda * s
  if (!(rho < 1)) return unstable(rho)
  const mu = 1 / s
  const theta = mu - lambda
  return {
    rho,
    stable: true,
    Wq: (rho * s) / (1 - rho),
    W: s / (1 - rho),
    Lq: (rho * rho) / (1 - rho),
    L: rho / (1 - rho),
    pWait: rho,
    quantileW: (p) => -Math.log(1 - p) / theta,
    // P(Wq > t) = ρ·e^(−θt): an atom of (1 − ρ) at zero, then exponential
    quantileWq: (p) => (p <= 1 - rho ? 0 : Math.log(rho / (1 - p)) / theta),
  }
}

/**
 * M/G/1, Pollaczek–Khinchine: any service-time distribution with mean s and coefficient of variation cv.
 * Wq = ρ·s/(1 − ρ) · (1 + cv²)/2. Only the mean wait has a closed form.
 */
export function mg1(lambda: number, s: number, cv: number): QueueTheory {
  const rho = lambda * s
  if (!(rho < 1)) return unstable(rho)
  const Wq = ((rho * s) / (1 - rho)) * ((1 + cv * cv) / 2)
  return { rho, stable: true, Wq, W: Wq + s, Lq: lambda * Wq, L: lambda * (Wq + s), pWait: rho }
}

/** Erlang C: the probability an arrival waits, with c servers and offered load a = λ·s (in Erlangs). */
export function erlangC(c: number, a: number): number {
  if (a >= c) return 1
  // Erlang B by its recurrence (stable for large c), then C from B
  let b = 1
  for (let k = 1; k <= c; k++) b = (a * b) / (k + a * b)
  return (c * b) / (c - a * (1 - b))
}

/** M/M/c: c servers sharing one FIFO queue. */
export function mmc(lambda: number, s: number, c: number): QueueTheory {
  const a = lambda * s
  const rho = a / c
  if (!(rho < 1)) return unstable(rho)
  const C = erlangC(c, a)
  const mu = 1 / s
  const theta = c * mu - lambda
  const Wq = C / theta
  // the wait (an atom at 0, else exponential at θ) plus the arrival's own exponential service
  const survival = (t: number) => {
    if (t <= 0) return 1
    const tail = Math.abs(theta - mu) < 1e-12 * mu ? Math.exp(-mu * t) * (1 + mu * t) : (mu * Math.exp(-theta * t) - theta * Math.exp(-mu * t)) / (mu - theta)
    return (1 - C) * Math.exp(-mu * t) + C * tail
  }
  return {
    rho,
    stable: true,
    Wq,
    W: Wq + s,
    Lq: lambda * Wq,
    L: lambda * (Wq + s),
    pWait: C,
    quantileW: (p) => quantileFromSurvival(survival, p, s),
    quantileWq: (p) => (p <= 1 - C ? 0 : Math.log(C / (1 - p)) / theta),
  }
}

/** c servers, each with its own queue, arrivals spread evenly at random: c independent M/M/1 at λ/c each. */
export function separateQueues(lambda: number, s: number, c: number): QueueTheory {
  const one = mm1(lambda / c, s)
  return { ...one, Lq: one.Lq * c, L: one.L * c }
}

/** How many times longer than the bare service time a request spends in an M/M/1 system: 1 / (1 − ρ). */
export const slowdown = (rho: number) => (rho < 1 ? 1 / (1 - rho) : Infinity)
