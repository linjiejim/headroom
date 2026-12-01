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

// ── impatient clients, retries, changing load ────────────────────────────────

export interface DeadlineTheory {
  rho: number
  /** Share of time the server is idle. */
  idle: number
  /** Share of arrivals that leave the queue unserved at their deadline. */
  abandoned: number
  /** Share of arrivals that are served but finish after the deadline (started in time, finished too late). */
  late: number
  /** abandoned + late: what the clients see as timeouts. */
  timedOut: number
  /** Share answered within the deadline, and those answers per second. */
  ok: number
  goodput: number
  /** Share of the server's busy time spent on late answers. */
  wasted: number
}

/**
 * M/M/1 whose clients give up at a fixed deadline τ after arriving, and the server skips requests whose
 * deadline has passed (simulateQueue with timeout τ and onTimeout "leave"). Works past ρ = 1: the queue
 * stays finite because the excess leaves.
 *
 * An arrival is served if the work ahead of it, V, is under τ. Level crossing gives V's density: an atom
 * P₀ at 0, λP₀·e^(−θx) up to τ and f(τ)·e^(−μ(x−τ)) above, with θ = μ − λ. Then P(V > τ) = ρP₀e^(−θτ) leave
 * unserved and, remarkably, P(V ≤ τ < V + S) = P₀e^(−θτ) are served late.
 */
export function mm1Deadline(lambda: number, s: number, tau: number): DeadlineTheory {
  const mu = 1 / s
  const rho = lambda * s
  const theta = mu - lambda
  // idle = P₀ and idleTail = P₀·e^(−θτ), computed without overflow: past ρ = 1, e^(−θτ) is huge and P₀ tiny
  let idle: number
  let idleTail: number
  if (theta >= 0) {
    const tail = Math.exp(-theta * tau)
    const body = theta * tau < 1e-9 ? tau : -Math.expm1(-theta * tau) / theta // ∫₀^τ e^(−θx) dx
    idle = 1 / (1 + lambda * body + rho * tail)
    idleTail = idle * tail
  } else {
    const u = Math.exp(theta * tau) // 1 / e^(−θτ)
    idleTail = 1 / (u + (lambda * (1 - u)) / -theta + rho)
    idle = idleTail * u
  }
  const abandoned = rho * idleTail
  const late = idleTail
  const timedOut = abandoned + late
  const ok = Math.max(0, 1 - timedOut)
  // work spent on late answers, E[S; late] = P₀·(e^(−μτ)(e^(λτ) − 1)/λ + s·e^(−θτ)): late ones tend to be the long ones
  const head = idle * Math.exp(-mu * tau)
  const lateWork = (lambda * tau < 1e-9 ? head * tau : (idleTail - head) / lambda) + s * idleTail
  const servedWork = (1 - abandoned) * s
  return { rho, idle, abandoned, late, timedOut, ok, goodput: lambda * ok, wasted: servedWork > 0 ? Math.min(1, lateWork / servedWork) : 0 }
}

/**
 * Each attempt fails independently with probability p and a failed one is retried up to r times:
 * attempts per request 1 + p + … + p^r, and the request still fails with probability p^(r+1).
 * A retry budget b (retries per first attempt) caps the extra attempts at b.
 */
export function retryTheory(p: number, r: number, budget = Infinity) {
  const q = Math.min(1, Math.max(0, p))
  const retries = q === 1 ? r : (q * (1 - q ** r)) / (1 - q)
  const capped = Math.min(retries, budget)
  return { attempts: 1 + capped, retries: capped, failure: retries <= budget ? q ** (r + 1) : Number.NaN }
}

export interface FluidQueue {
  t: Float64Array
  /** Requests waiting or in service at each t. */
  backlog: Float64Array
  /** Requests dropped by t because the backlog was at its limit (cumulative). */
  dropped: Float64Array
}

/**
 * The fluid picture of a queue under changing load: the backlog grows at λ(t) − μ while arrivals outpace
 * the servers and drains at μ when they don't; at `limit` the excess is dropped. Exact when counts are large
 * (a burst of thousands); with a handful of requests the randomness of a real queue adds to it.
 * `rate` is anything with expected(a, b), such as a RateProfile from sim.ts; `mu` may change over time
 * (servers coming and going), then it is taken at the middle of each step.
 */
export function fluidQueue(rate: { expected(a: number, b: number): number }, mu: number | ((t: number) => number), from: number, to: number, steps = 400, limit = Infinity): FluidQueue {
  const n = Math.max(1, Math.floor(steps))
  const h = (to - from) / n
  const t = new Float64Array(n + 1)
  const backlog = new Float64Array(n + 1)
  const dropped = new Float64Array(n + 1)
  t[0] = from
  let q = 0
  let lost = 0
  for (let i = 1; i <= n; i++) {
    const a = from + (i - 1) * h
    q += rate.expected(a, a + h) - (typeof mu === "number" ? mu : mu(a + h / 2)) * h
    if (q < 0) q = 0
    if (q > limit) {
      lost += q - limit
      q = limit
    }
    t[i] = a + h
    backlog[i] = q
    dropped[i] = lost
  }
  return { t, backlog, dropped }
}

export interface BoundedTheory {
  rho: number
  /** Share of arrivals turned away because the system was full. */
  blocked: number
  /** Accepted arrivals per second. */
  throughput: number
  /** Mean time in the system of the accepted ones. */
  W: number
  /** Share of accepted arrivals answered within tau (1 without a tau). */
  withinTau: number
  /** Answers within tau per second. */
  goodput: number
}

/**
 * M/M/1/K: one server and room for K requests in the system (K − 1 waiting); an arrival that finds it full is
 * turned away (simulateQueue with servers 1 and capacity K − 1). π_n ∝ ρⁿ for n = 0 … K, which holds past
 * ρ = 1 too. An accepted arrival that finds n ahead waits for n + 1 exponential services, an Erlang(n + 1, μ).
 */
export function mm1k(lambda: number, s: number, K: number, tau = Infinity): BoundedTheory {
  const mu = 1 / s
  const rho = lambda * s
  const k = Math.max(1, Math.floor(K))
  // π_n relative to π_0, computed without overflow: scale by the largest term
  const w = Array.from({ length: k + 1 }, (_, n) => n * Math.log(Math.max(rho, 1e-300)))
  const top = Math.max(...w)
  const p = w.map((x) => Math.exp(x - top))
  const total = p.reduce((a, b) => a + b, 0)
  const pi = p.map((x) => x / total)
  const blocked = pi[k]
  const accepted = 1 - blocked
  const L = pi.reduce((a, x, n) => a + n * x, 0)
  const throughput = lambda * accepted
  // P(Erlang(n + 1, μ) ≤ τ) = 1 − Σ_{j=0}^{n} e^{−μτ}(μτ)^j / j!
  let withinTau = 1
  if (Number.isFinite(tau)) {
    const x = mu * tau
    let term = Math.exp(-x) // j = 0
    let tail = term // Σ_{j ≤ n}
    let acc = 0
    for (let n = 0; n < k; n++) {
      if (n > 0) {
        term *= x / n
        tail += term
      }
      acc += (pi[n] / accepted) * (1 - Math.min(1, tail))
    }
    withinTau = acc
  }
  return { rho, blocked, throughput, W: throughput > 0 ? L / throughput : Infinity, withinTau, goodput: throughput * withinTau }
}
