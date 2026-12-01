import { dist, fluidQueue, rate, simulateQueue, timeline } from "@/lab"

/*
 * A queue in front of a pool of workers: WORKERS of them, 10 ms a message, so MU = 1000 messages a second.
 * Traffic is BASE a second, with a burst to PEAK lasting `burst` seconds from BURST_AT. The queue holds at
 * most `limit` messages; past that new ones are dropped (rejected).
 *
 * Theory is the fluid model with the same limit: during the burst the backlog grows at PEAK − MU, it stops
 * growing at the limit (the excess is dropped), and after the burst it drains at MU − BASE. The simulation
 * is the real queue (simulateQueue, shared queue, capacity = limit), so short bursts show the randomness the
 * fluid picture leaves out.
 */

export const WORKERS = 10
export const SERVICE = 0.01
export const MU = WORKERS / SERVICE
export const BASE = 600
export const PEAK = 1800
export const BURST_AT = 20

export interface BufferSettings {
  burst: number
  limit: number
}

export const profileOf = (burst: number) => rate.burst(BASE, PEAK, BURST_AT, BURST_AT + burst, PEAK)
export const horizonOf = (burst: number) => BURST_AT + burst + Math.max(20, ((PEAK - MU) * burst) / (MU - BASE)) + 15

export function buffering(s: BufferSettings, seed = 3) {
  const profile = profileOf(s.burst)
  const horizon = horizonOf(s.burst)
  const run = simulateQueue({ lambda: profile, service: dist.exponential(SERVICE), servers: WORKERS, capacity: Math.round(s.limit), duration: horizon, seed, warmup: 0 })
  const bins = 160
  const tl = timeline(run, 0, horizon, bins)
  const fluid = fluidQueue(profile, MU, 0, horizon, bins * 4, s.limit)
  // waiting = in the system minus the ones at a worker
  const waiting = Array.from(tl.inSystem, (v) => Math.max(0, v - WORKERS))
  const dropped = run.stats.rejected
  return {
    horizon,
    tl,
    fluid,
    waiting,
    maxWaiting: waiting.reduce((a, b) => Math.max(a, b), 0),
    dropped,
    droppedShare: dropped / Math.max(1, run.stats.requests),
    p99: run.stats.p99,
    maxWait: longestWait(run),
  }
}

function longestWait(run: { n: number; server: Int32Array; start: Float64Array; arrive: Float64Array }) {
  let m = 0
  for (let i = 0; i < run.n; i++) if (run.server[i] >= 0) m = Math.max(m, run.start[i] - run.arrive[i])
  return m
}

/** The fluid numbers: largest backlog, messages dropped, the longest wait, how long the backlog takes to clear. */
export function bufferTheory(s: BufferSettings) {
  const grown = (PEAK - MU) * s.burst
  const backlog = Math.min(s.limit, grown)
  return { backlog, dropped: Math.max(0, grown - s.limit), longestWait: backlog / MU, drain: backlog / (MU - BASE) }
}
