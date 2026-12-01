import { normal, rng } from "@/lab"
import { APP, DAY, DAY_SHAPE, PEAK_FACTOR, dayProfile } from "./app"

/*
 * Turning "5 million daily users" into requests per second. A day is simulated second by second: the rate
 * follows the app's daily shape, and an optional push notification at 20:00 makes `push` of the day's users
 * open the app within PUSH_WINDOW seconds, each looking at SESSION_VIEWS photos in that time. Counts per second
 * are Poisson (normal for large means).
 *
 * Theory: average = DAU × views / 86 400; the peak is the busiest point of the daily curve, average × peak
 * factor, or the push spike on top of the 20:00 rate, whichever is higher.
 */

export const PUSH_AT = 20 * 3600
export const PUSH_WINDOW = 120
export const SESSION_VIEWS = 6

export interface ReqSettings {
  dau: number
  views: number
  /** Share of the day's users who open the app within two minutes of the push; 0 = no push. */
  push: number
}

const pushRate = (s: ReqSettings) => (s.push * s.dau * SESSION_VIEWS) / PUSH_WINDOW

export function requirementsTheory(s: ReqSettings) {
  const avg = (s.dau * s.views) / DAY
  const atPush = dayProfile(avg).at(PUSH_AT + 60) + pushRate(s)
  const peak = Math.max(avg * PEAK_FACTOR, s.push > 0 ? atPush : 0)
  const uploads = (s.dau * APP.uploadsPerUser) / DAY
  return {
    avg,
    /** The day's average including the push's extra views. */
    avgAll: avg + (pushRate(s) * PUSH_WINDOW) / DAY,
    peak,
    factor: peak / avg,
    uploadsAvg: uploads,
    uploadsPeak: uploads * PEAK_FACTOR,
    storagePerYear: s.dau * APP.uploadsPerUser * 365 * APP.uploadBytes * APP.copies,
    egressPeakBits: peak * APP.viewBytes * 8,
  }
}

/** Poisson draw: normal approximation past 50, Knuth's product method below. */
function poisson(lambda: number, r: () => number) {
  if (lambda > 50) return Math.max(0, Math.round(lambda + Math.sqrt(lambda) * normal(r)))
  const L = Math.exp(-lambda)
  let k = 0
  let p = 1
  do {
    k++
    p *= r()
  } while (p > L)
  return k - 1
}

export function simulateDay(s: ReqSettings, seed = 3) {
  const r = rng(seed)
  const avg = (s.dau * s.views) / DAY
  const profile = dayProfile(avg)
  const spike = pushRate(s)
  const perMinute = new Float64Array(DAY / 60)
  let total = 0
  let peakSecond = 0
  for (let t = 0; t < DAY; t++) {
    const lambda = profile.at(t + 0.5) + (s.push > 0 && t >= PUSH_AT && t < PUSH_AT + PUSH_WINDOW ? spike : 0)
    const n = poisson(lambda, r)
    total += n
    perMinute[Math.floor(t / 60)] += n
    if (n > peakSecond) peakSecond = n
  }
  for (let m = 0; m < perMinute.length; m++) perMinute[m] /= 60
  let peakMinute = 0
  for (let m = 0; m < perMinute.length; m++) peakMinute = Math.max(peakMinute, perMinute[m])
  return { perMinute, avg: total / DAY, peakMinute, peakSecond }
}

export { DAY_SHAPE }
