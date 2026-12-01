import { rng } from "@/lab"

/*
 * Active health checks. A balancer probes each of N servers every `interval` seconds; a server is taken
 * out after `fails` probes in a row fail and put back after RISE probes in a row pass. One server is
 * flaky: down for DOWN seconds somewhere in every CYCLE. A healthy server's probe also fails now and then
 * (a GC pause, a dropped packet) with probability q.
 *
 * Theory:
 * - Detection: the first probe after the crash comes U·I later (U uniform), then F − 1 more are needed:
 *   (F − ½)·I on average, if the server stays down that long.
 * - Requests sent to the flaky server while it is down and still in rotation: per down spell
 *   λₛ·E[min(D, X)], X uniform on [(F − 1)I, F·I].
 * - False removals of a healthy server: a run of F failures that starts after a pass, (1 − q)·q^F per
 *   probe, so (1 − q)·q^F / I per second per server.
 */

export const SERVERS = 20
/** Requests per second each server gets. */
export const PER_SERVER = 100
export const DOWN = 30
export const CYCLE = 120
export const RISE = 2
const HOUR = 3600
const DAY = 86_400

export interface HealthSettings {
  interval: number
  fails: number
  q: number
}

function expectedMin(d: number, a: number, b: number) {
  if (d <= a) return d
  if (d >= b) return (a + b) / 2
  return ((d * d - a * a) / 2 + d * (b - d)) / (b - a)
}

export function healthTheory({ interval: I, fails: F, q }: HealthSettings) {
  const detect = (F - 0.5) * I
  const exposed = expectedMin(DOWN, (F - 1) * I, F * I)
  return {
    detect,
    /** Requests sent to the flaky server while it was down, per hour. */
    errorsPerHour: (HOUR / CYCLE) * PER_SERVER * exposed,
    /** Healthy servers taken out by mistake, per day, across the cluster. */
    falsePerDay: (SERVERS - 1) * (DAY / I) * (1 - q) * q ** F,
    /** Can a down spell be caught at all before it ends? */
    caught: (F - 1) * I < DOWN,
  }
}

/** One probe: when it ran, whether it passed, whether the server was really up, whether the balancer kept it in. */
export interface Probe {
  t: number
  pass: boolean
  up: boolean
  inRotation: boolean
}

/**
 * The flaky server: one down spell of DOWN seconds somewhere in every CYCLE (where is random, so the
 * spells don't line up with the probes). Returns whether it is up at t, and when the current spell began.
 */
function flakyServer(r: () => number, cycles: number) {
  const starts = Float64Array.from({ length: cycles + 1 }, (_, k) => k * CYCLE + r() * (CYCLE - DOWN))
  const spell = (t: number) => {
    const k = Math.floor(t / CYCLE)
    return k >= 0 && k < starts.length && t >= starts[k] && t < starts[k] + DOWN ? starts[k] : -1
  }
  /** Seconds of [a, b) the server spends down. */
  const downTime = (a: number, b: number) => {
    let e = 0
    for (let k = Math.max(0, Math.floor(a / CYCLE)); k <= Math.floor(b / CYCLE) && k < starts.length; k++) e += Math.max(0, Math.min(b, starts[k] + DOWN) - Math.max(a, starts[k]))
    return e
  }
  return { up: (t: number) => spell(t) < 0, spell, downTime, first: starts[0] }
}

/** Probes of one server over [0, horizon): its state machine, and how long it spent down but in rotation. */
function probeServer(s: HealthSettings, server: { up: (t: number) => boolean; spell?: (t: number) => number; downTime?: (a: number, b: number) => number }, horizon: number, r: () => number, keep?: Probe[]) {
  const { up, spell, downTime } = server
  const { interval: I, fails: F, q } = s
  let inRotation = true
  let failRun = 0
  let passRun = 0
  let removals = 0
  let exposed = 0
  const detections: number[] = []
  const phase = r() * I
  let last = 0
  // time spent down while still in rotation, between one probe and the next
  const exposure = (a: number, b: number) => (downTime ? downTime(a, b) : 0)
  for (let t = phase; t < horizon; t += I) {
    if (inRotation) exposed += exposure(last, t)
    last = t
    const isUp = up(t)
    const pass = isUp && r() >= q
    if (pass) {
      passRun++
      failRun = 0
      if (!inRotation && passRun >= RISE) inRotation = true
    } else {
      failRun++
      passRun = 0
      if (inRotation && failRun >= F) {
        inRotation = false
        removals++
        const since = spell ? spell(t) : -1
        if (!isUp && since >= 0) detections.push(t - since)
      }
    }
    keep?.push({ t, pass, up: isUp, inRotation })
  }
  if (inRotation) exposed += exposure(last, horizon)
  return { removals, exposed, detections }
}

/** The flaky server over an hour, and the healthy ones over a day: what the theory above predicts, simulated probe by probe. */
export function simulateHealth(s: HealthSettings, seed = 3) {
  const r = rng(seed)
  // the flaky server, several hours so the averages settle
  const hours = 6
  const server = flakyServer(r, (hours * HOUR) / CYCLE)
  const flaky = probeServer(s, server, hours * HOUR, r)
  let falseRemovals = 0
  for (let k = 0; k < SERVERS - 1; k++) falseRemovals += probeServer(s, { up: () => true }, DAY, r).removals
  const det = flaky.detections
  return {
    detect: det.length ? det.reduce((a, b) => a + b, 0) / det.length : Number.NaN,
    errorsPerHour: (flaky.exposed * PER_SERVER) / hours,
    falsePerDay: falseRemovals,
  }
}

/** A few minutes of the flaky server, probe by probe, for the timing diagram. */
export function flakyTimeline(s: HealthSettings, slots: number, seed = 8) {
  const r = rng(seed)
  const server = flakyServer(r, Math.ceil((slots * s.interval) / CYCLE) + 2)
  // start a little before the first down spell so the picture opens on a failure
  const from = Math.max(0, server.first - 2 * s.interval)
  const keep: Probe[] = []
  probeServer(s, { up: (t) => server.up(t + from) }, slots * s.interval, r, keep)
  return { probes: keep.slice(0, slots), from }
}
