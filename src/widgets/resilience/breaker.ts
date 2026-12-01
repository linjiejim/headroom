import { atLeastShare, rng } from "./stats"

/*
 * A circuit breaker in front of a flaky dependency, the model behind BreakerLab.
 *
 * Calls arrive as a Poisson stream of RATE a second for HORIZON seconds. The dependency fails each call with a
 * background probability `noise`; from OUTAGE_FROM to OUTAGE_TO it is down and every call fails, slowly: the caller
 * finds out only at its TIMEOUT. A failed call shows the user an error.
 *
 * The breaker (as in Hystrix and resilience4j) keeps the last WINDOW results. Closed: calls go through; once it has
 * at least MIN_CALLS results and the share of failures reaches `threshold`, it opens. Open: every call gets the
 * fallback at once (a cached or reduced answer: 降级), nothing reaches the dependency, for `cooldown` seconds. Then
 * half-open: one probe call goes through; success closes the breaker (its window starts empty), failure opens it
 * again for another cooldown.
 *
 * Theory, for an outage of D seconds: failures are slow, so for the first TIMEOUT every call still goes out (RATE·TIMEOUT
 * of them); then failures land and threshold·WINDOW of them open the breaker; after that one probe goes out per
 * cooldown + TIMEOUT (it fails slowly too): RATE·TIMEOUT + threshold·WINDOW + D/(cooldown + TIMEOUT), against RATE·D
 * without a breaker. After the dependency recovers, the breaker stays open until its next probe, about cooldown/2 on
 * average (a little more: a probe already out when it recovers still fails): healthy calls turned away meanwhile.
 * A window of WINDOW calls under background noise p trips by mistake with probability P(Bin(WINDOW, p) ≥ threshold·WINDOW).
 */

export const RATE = 100
export const HORIZON = 60
export const OUTAGE_FROM = 15
export const OUTAGE_TO = 35
export const TIMEOUT = 1
export const WINDOW = 50
export const MIN_CALLS = 20
/** How long a successful call takes. */
const OK_TIME = 0.05

export type State = "closed" | "open" | "half"

export interface BreakerSetup {
  enabled: boolean
  threshold: number
  cooldown: number
  noise: number
}

export interface BreakerRun {
  /** When each call was answered and how: ok, error (the dependency failed), fallback (the breaker answered). */
  answers: { t: number; kind: "ok" | "error" | "fallback"; reached: boolean; at: number }[]
  /** The breaker's state changes. */
  states: { t: number; s: State }[]
  /** Calls that reached the dependency while it was down. */
  reachedInOutage: number
  /** Seconds after the dependency recovered until the breaker let traffic through again. */
  lag: number
  /** Times the breaker opened while the dependency was healthy. */
  falseTrips: number
}

/** `endShift` moves the recovery later, so averages over runs see it land at every point of the breaker's cycle. */
export function simulateBreaker(s: BreakerSetup, seed = 6, endShift = 0): BreakerRun {
  const r = rng(seed)
  const recovered = OUTAGE_TO + endShift
  const down = (t: number) => t >= OUTAGE_FROM && t < recovered
  const answers: BreakerRun["answers"] = []
  const states: BreakerRun["states"] = [{ t: 0, s: "closed" }]
  let state = "closed" as State
  let openUntil = 0
  let probeOut = false
  const window: boolean[] = []
  // results land later than calls start (slow failures land a timeout later): process them in time order
  const pending: { t: number; ok: boolean; probe: boolean }[] = []
  let reachedInOutage = 0
  let falseTrips = 0
  const setState = (t: number, next: State) => {
    if (next === state) return
    state = next
    states.push({ t, s: next })
  }
  const record = (t: number, ok: boolean, probe: boolean) => {
    if (!s.enabled) return
    if (probe) {
      probeOut = false
      if (ok) {
        window.length = 0
        setState(t, "closed")
      } else {
        openUntil = t + s.cooldown
        setState(t, "open")
      }
      return
    }
    if (state !== "closed") return
    window.push(ok)
    if (window.length > WINDOW) window.shift()
    const fails = window.filter((x) => !x).length
    if (window.length >= MIN_CALLS && fails / window.length >= s.threshold) {
      openUntil = t + s.cooldown
      if (!down(t)) falseTrips++
      setState(t, "open")
    }
  }
  const settle = (upTo: number) => {
    pending.sort((a, b) => a.t - b.t)
    while (pending.length && pending[0].t <= upTo) {
      const p = pending.shift()!
      record(p.t, p.ok, p.probe)
    }
  }
  for (let t = -Math.log(1 - r()) / RATE; t < HORIZON; t += -Math.log(1 - r()) / RATE) {
    settle(t)
    if (s.enabled && state === "open" && t >= openUntil) setState(openUntil, "half")
    const through = !s.enabled || state === "closed" || (state === "half" && !probeOut)
    if (!through) {
      answers.push({ t, kind: "fallback", reached: false, at: t })
      continue
    }
    const probe = s.enabled && state === "half"
    if (probe) probeOut = true
    const fails = down(t) || r() < s.noise
    const at = fails && down(t) ? t + TIMEOUT : t + OK_TIME
    if (down(t)) reachedInOutage++
    answers.push({ t, kind: fails ? "error" : "ok", reached: true, at })
    pending.push({ t: at, ok: !fails, probe })
  }
  // when traffic flowed again after the recovery
  const closedAfter = states.find((x) => x.t >= recovered && x.s === "closed")
  const openAtEnd = states.filter((x) => x.t <= recovered).pop()?.s !== "closed"
  const lag = !s.enabled ? 0 : openAtEnd ? (closedAfter ? closedAfter.t - recovered : HORIZON - recovered) : 0
  return { answers, states, reachedInOutage, lag, falseTrips }
}

export function breakerTheory(s: BreakerSetup) {
  const D = OUTAGE_TO - OUTAGE_FROM
  return {
    reached: s.enabled ? RATE * TIMEOUT + s.threshold * WINDOW + D / (s.cooldown + TIMEOUT) : RATE * D,
    // the recovery lands in an open stretch (wait for the probe: T/2 on average) or during a probe that was sent while
    // the dependency was still down (it fails, a timeout later: τ/2, then a whole cooldown more)
    lag: s.enabled ? (s.cooldown * (s.cooldown / 2) + TIMEOUT * (TIMEOUT / 2 + s.cooldown)) / (s.cooldown + TIMEOUT) : 0,
    falseTrip: atLeastShare(WINDOW, s.threshold, s.noise),
  }
}

/** The breaker's state at time t. */
export function stateAt(run: BreakerRun, t: number): State {
  let s: State = "closed"
  for (const x of run.states) {
    if (x.t > t) break
    s = x.s
  }
  return s
}

/** The same outage with the calls drawn afresh `runs` times: means of what one run shows. */
export function breakerMeans(s: BreakerSetup, runs = 12) {
  let reached = 0
  let lag = 0
  let falseTrips = 0
  for (let k = 0; k < runs; k++) {
    const r = simulateBreaker(s, 100 + k, s.enabled ? ((k + 0.5) / runs) * (s.cooldown + TIMEOUT) : 0)
    reached += r.reachedInOutage
    lag += r.lag
    falseTrips += r.falseTrips
  }
  return { reached: reached / runs, lag: lag / runs, falseTrips: falseTrips / runs }
}
