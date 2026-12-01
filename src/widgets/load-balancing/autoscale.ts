import { dist, fluidQueue, rate, simulateQueue, timeline } from "@/lab"

/*
 * Forty minutes of traffic: 20 requests a second, doubling over two minutes from minute 10 (a push
 * notification, a TV spot), back down at minute 30. Each request takes a server 1 s. An autoscaler looks
 * every EVAL seconds at the request rate of the last WINDOW seconds and asks for
 * ceil(rate × S / target) servers; new ones start serving `startup` seconds later. Scaling in is immediate.
 * Clients give up after TIMEOUT seconds (the server doesn't find out and finishes the work).
 *
 * The run is the real queue (simulateQueue with an `online` schedule: one shared queue, servers switched
 * on as they finish starting). Theory is the fluid model with the same capacity curve, c(t)/S: the
 * backlog grows at λ(t) − c(t)/S while demand outruns the fleet. A jump by k× is absorbed without any
 * backlog only if target × k < 1.
 */

export const S = 1
/** Requests take about the same time (cv 0.3): with a 3 s timeout, only queueing makes them time out. */
export const SERVICE_CV = 0.3
export const BASE = 20
export const PEAK = 40
export const SURGE = { from: 600, ramp: 120, until: 1800 }
export const HORIZON = 2400
export const EVAL = 30
export const WINDOW = 60
export const TIMEOUT = 3
/** A new server is this many times slower for its first COLD seconds (empty caches, code not yet warmed up). */
export const COLD_FACTOR = 2
export const COLD = 120

export const traffic = rate.curve([
  [0, BASE],
  [SURGE.from, BASE],
  [SURGE.from + SURGE.ramp, PEAK],
  [SURGE.until, PEAK],
  [SURGE.until + SURGE.ramp, BASE],
  [HORIZON, BASE],
])

export interface ScaleSettings {
  target: number
  startup: number
  cold: boolean
}

/** The autoscaler's decisions as running-server steps, and when each extra server came online. */
export function schedule({ target, startup }: ScaleSettings) {
  const want = (t: number) => Math.max(1, Math.ceil((traffic.expected(Math.max(0, t - WINDOW), t) / Math.min(WINDOW, Math.max(1, t))) * S / target))
  let running = Math.ceil((BASE * S) / target)
  const steps: { at: number; count: number }[] = [{ at: 0, count: running }]
  // servers asked for and still starting: the time each will be ready
  const pending: number[] = []
  for (let t = EVAL; t <= HORIZON; t += EVAL) {
    // the ones that finished starting since the last look
    while (pending.length && pending[0] <= t) {
      const at = pending.shift()!
      running++
      steps.push({ at, count: running })
    }
    const w = want(t)
    if (w > running + pending.length) for (let i = running + pending.length; i < w; i++) pending.push(t + startup)
    else if (w < running) {
      running = w
      pending.length = 0
      steps.push({ at: t, count: running })
    }
    pending.sort((a, b) => a - b)
  }
  steps.sort((a, b) => a.at - b.at)
  // collapse steps at the same instant to the last one
  const out: { at: number; count: number }[] = []
  for (const s of steps) {
    if (out.length && out[out.length - 1].at === s.at) out[out.length - 1].count = s.count
    else out.push({ ...s })
  }
  return out
}

export const countAt = (steps: { at: number; count: number }[], t: number) => {
  let c = steps[0].count
  for (const s of steps) if (s.at <= t) c = s.count
  return c
}

/** When server k last came online at or before t (−∞ for the servers that were there from the start). */
function onlineSince(steps: { at: number; count: number }[], k: number, t: number) {
  let since = -Infinity
  let prev = 0
  for (const s of steps) {
    if (s.at > t) break
    if (s.count > k && prev <= k) since = s.at === 0 ? -Infinity : s.at
    prev = s.count
  }
  return since
}

export function autoscale(settings: ScaleSettings, seed = 4) {
  const steps = schedule(settings)
  const servers = Math.max(...steps.map((s) => s.count))
  const run = simulateQueue({
    lambda: traffic,
    service: dist.withCv(S, SERVICE_CV),
    servers,
    online: steps,
    duration: HORIZON,
    timeout: TIMEOUT,
    slowdown: settings.cold ? (t, k) => (t - onlineSince(steps, k, t) < COLD ? COLD_FACTOR : 1) : undefined,
    seed,
    warmup: 0,
  })
  const bins = 160
  const tl = timeline(run, 0, HORIZON, bins)
  const capacity = (t: number) => countAt(steps, t) / S
  const fluid = fluidQueue(traffic, capacity, 0, HORIZON, bins)
  // waiting = in the system minus the ones being served
  const queued = Array.from(tl.inSystem, (v, b) => Math.max(0, v - countAt(steps, tl.t[b] + tl.dt)))
  const serverSeconds = steps.reduce((acc, s, i) => acc + s.count * ((steps[i + 1]?.at ?? HORIZON) - s.at), 0)
  return {
    steps,
    run,
    tl,
    fluid,
    queued,
    maxQueued: Math.max(...queued),
    maxFluid: Math.max(...fluid.backlog),
    timedOut: run.stats.timedOut,
    timedOutShare: run.stats.timedOut / Math.max(1, run.stats.requests),
    /** Server-hours used, against a fleet sized for the peak all the time. */
    serverHours: serverSeconds / 3600,
    staticHours: (Math.ceil((PEAK * S) / settings.target) * HORIZON) / 3600,
  }
}

/**
 * The highest target that keeps up with this surge. The fleet the autoscaler asks for at t is sized for the
 * rate it saw over the last WINDOW (half a window behind), decided up to EVAL late and ready `startup`
 * later: capacity at t is λ(t − lag)/target with lag = WINDOW/2 + EVAL + startup. No backlog as long as
 * that is ≥ λ(t), so target ≤ min over t of λ(t − lag)/λ(t). A sudden jump by k× needs target ≤ 1/k.
 */
export function safeTarget(startup: number) {
  const lag = WINDOW / 2 + EVAL + startup
  let worst = 1
  for (let t = lag; t <= HORIZON; t += 5) worst = Math.min(worst, traffic.at(t - lag) / traffic.at(t))
  return worst
}
