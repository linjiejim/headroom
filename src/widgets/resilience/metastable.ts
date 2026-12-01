import { dist, rate, retryTheory, simulateQueue, timeline, type QueueSimOptions } from "@/lab"

/*
 * A metastable failure, the model behind MetastableLab and the lesson film. On simulateQueue: 180 requests a second
 * into 10 servers that take 50 ms on average (capacity 200 a second, 90% busy). Clients give up after TIMEOUT and
 * retry at once, up to `retries` times; servers don't know a client left and finish every request they started
 * (onTimeout "serve"), so whatever they finish late is wasted. At TRIGGER_AT the servers slow down 3× for `trigger`
 * seconds (a GC storm, a noisy neighbour, a cold cache) and then are fine again.
 *
 * Fluid picture: while slow, capacity is 200/3 a second and the backlog grows at 180 − 67 = 113 a second. Once the
 * backlog is more than TIMEOUT's worth of full-speed work (200 requests), a request that joins it times out before it
 * is served, so the servers spend their time on answers nobody waits for, and every request turns into 1 + r attempts.
 * The load is then ρ·(1 + r) of capacity: 0.9 × 3 = 2.7 with two retries. Above 1 the backlog never drains and the
 * system stays down after the trigger is gone. Below 1 (no retries; a retry budget, ρ·1.1 = 0.99) it climbs out.
 * The trigger is long enough when 113·T > 200: T > μ·τ / (λ − μ/3) ≈ 1.8 s (retries start a little earlier, so in
 * the simulation it tips somewhat sooner).
 *
 * Remedies: a retry budget; backoff with jitter (spreads the retries, doesn't reduce them); servers skipping requests
 * whose client has left (onTimeout "leave": no wasted work, yet the retries still exceed capacity); shedding load at the
 * edge for SHED seconds (the backlog of already-accepted work still takes ages to drain); shedding plus skipping.
 */

export const LAMBDA = 180
export const SERVERS = 10
export const SERVICE = 0.05
export const MU = SERVERS / SERVICE
export const TIMEOUT = 1
export const TRIGGER_AT = 10
export const SLOW = 3
export const HORIZON = 50
export const SHED_FROM = 20
export const SHED_TO = 25
export const SHED_RATE = 50

export type Remedy = "none" | "budget" | "backoff" | "drop" | "shed" | "shed+drop"

export interface MetaSetup {
  retries: number
  trigger: number
  remedy: Remedy
}

export function optionsOf(s: MetaSetup, seed = 3): QueueSimOptions {
  const shed = s.remedy === "shed" || s.remedy === "shed+drop"
  const drop = s.remedy === "drop" || s.remedy === "shed+drop"
  return {
    lambda: shed ? rate.steps(LAMBDA, [{ from: SHED_FROM, to: SHED_TO, rate: SHED_RATE }], LAMBDA) : LAMBDA,
    service: dist.exponential(SERVICE),
    servers: SERVERS,
    duration: HORIZON,
    timeout: TIMEOUT,
    onTimeout: drop ? "leave" : "serve",
    seed,
    slowdown: (t) => (t >= TRIGGER_AT && t < TRIGGER_AT + s.trigger ? SLOW : 1),
    retry:
      s.retries > 0
        ? s.remedy === "budget"
          ? { max: s.retries, budget: 0.1 }
          : s.remedy === "backoff"
            ? { max: s.retries, base: 0.5, factor: 2, jitter: "full" }
            : { max: s.retries }
        : undefined,
  }
}

export function simulateMeta(s: MetaSetup, seed = 3) {
  const run = simulateQueue(optionsOf(s, seed))
  const tl = timeline(run, 0, HORIZON, 100)
  const end = TRIGGER_AT + s.trigger
  // recovered: the first moment after the trigger from which goodput stays at 90% of the offered load for 5 s
  let recovered = Number.NaN
  for (let b = 0; b < tl.t.length; b++) {
    if (tl.t[b] < end) continue
    let ok = true
    for (let k = b; k < Math.min(tl.t.length, b + 10); k++) if (tl.ok[k] < 0.9 * LAMBDA * (tl.t[k] >= SHED_FROM && tl.t[k] < SHED_TO && s.remedy.startsWith("shed") ? SHED_RATE / LAMBDA : 1)) ok = false
    if (ok && b + 10 <= tl.t.length) {
      recovered = tl.t[b] - end
      break
    }
  }
  // the last 10 seconds: what the stuck (or recovered) state looks like
  const tail = (col: Float64Array) => {
    let s2 = 0
    let n = 0
    for (let b = 0; b < tl.t.length; b++)
      if (tl.t[b] >= HORIZON - 10) {
        s2 += col[b]
        n++
      }
    return s2 / n
  }
  const attempts = tail(tl.firsts) + tail(tl.retries)
  return { tl, recovered, goodput: tail(tl.ok), load: (attempts * SERVICE) / SERVERS, wasted: tail(tl.wasted) }
}

/** Theory: the load once every request times out, and the shortest trigger that tips it (fluid). */
export function metaTheory(s: MetaSetup) {
  const rho = LAMBDA / MU
  const per = retryTheory(1, s.retries, s.remedy === "budget" ? 0.1 : Infinity).attempts
  const stuckLoad = rho * per
  const tip = (MU * TIMEOUT) / (LAMBDA - MU / SLOW)
  return { rho, perRequest: per, stuckLoad, tip, sticks: stuckLoad > 1 }
}
