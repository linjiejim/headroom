import { normal, rng } from "@/lab"
import { APP, dayProfile } from "./app"

/*
 * A month of 拾光's error rate, minute by minute, and two ways to page someone about it.
 *
 * Requests per minute follow the daily curve at 拾光's average; errors per minute are Poisson around
 * requests × the error rate of the moment: a baseline of 0.02 %, short blips (a restart, a GC pause: a few
 * minutes at a few per cent), and two incidents. A: a bad deploy, 20 % of requests fail for 15 minutes.
 * B: one replica returns errors for some users, 0.8 % for two days.
 *
 * Rules, evaluated every minute on error rates over a trailing window (errors ÷ requests in the window); a
 * page is one rising edge of a rule:
 * - threshold: the last 5 minutes above θ.
 * - burn rate (SLO 99.9 %, budget 0.1 %): fast, 1 hour and 5 minutes both above 14.4 × budget; slow, 6 hours
 *   and 30 minutes both above 6 × budget (the multiwindow rules of Google's SRE workbook).
 *
 * Theory: from a clean baseline, an error rate e fills a w-minute window linearly, so a window average
 * reaches θ after w·θ/e minutes (never if e ≤ θ). A rule with two windows fires when the slower one does.
 */

export const MINUTES = 30 * 1440
export const SLO = 0.999
export const BUDGET = 1 - SLO
export const BASELINE = 0.0002
export const INCIDENTS = [
  { id: "A", start: 9 * 1440 + 14 * 60, minutes: 15, rate: 0.2 },
  { id: "B", start: 20 * 1440 + 3 * 60, minutes: 2 * 1440, rate: 0.008 },
] as const
export const BURN_RULES = [
  { id: "fast", long: 60, short: 5, factor: 14.4 },
  { id: "slow", long: 360, short: 30, factor: 6 },
] as const
export const THRESHOLD_WINDOW = 5

export type AlertMode = "threshold" | "burn"

export interface AlertSettings {
  mode: AlertMode
  /** Error rate over the last 5 minutes that pages ("threshold"). */
  threshold: number
}

/** The blips: a fixed schedule (seeded), the same every run. */
export const BLIPS = (() => {
  const r = rng(41)
  const out: { start: number; minutes: number; rate: number }[] = []
  for (let k = 0; k < 40; k++) {
    const start = Math.floor(r() * (MINUTES - 10))
    if (INCIDENTS.some((i) => start > i.start - 120 && start < i.start + i.minutes + 120)) continue
    out.push({ start, minutes: 1 + Math.floor(r() * 4), rate: 0.02 + r() * 0.08 })
  }
  return out
})()

/** Error rate the system is meant to have at minute m (no noise). */
export function errorRateAt(m: number) {
  for (const i of INCIDENTS) if (m >= i.start && m < i.start + i.minutes) return i.rate
  for (const b of BLIPS) if (m >= b.start && m < b.start + b.minutes) return b.rate
  return BASELINE
}

const perSecond = (APP.dau * APP.viewsPerUser) / 86_400
const profile = dayProfile(perSecond)
/** Requests in minute m. */
export const requestsAt = (m: number) => profile.at(((m % 1440) + 0.5) * 60) * 60

function poisson(lambda: number, r: () => number) {
  if (lambda > 30) return Math.max(0, Math.round(lambda + Math.sqrt(lambda) * normal(r)))
  const L = Math.exp(-lambda)
  let k = 0
  let p = 1
  do {
    k++
    p *= r()
  } while (p > L)
  return k - 1
}

export interface Month {
  /** Prefix sums: requests and errors before minute m. */
  reqs: Float64Array
  errs: Float64Array
}

export function simulateMonth(seed = 11): Month {
  const r = rng(seed)
  const reqs = new Float64Array(MINUTES + 1)
  const errs = new Float64Array(MINUTES + 1)
  for (let m = 0; m < MINUTES; m++) {
    const n = requestsAt(m)
    reqs[m + 1] = reqs[m] + n
    errs[m + 1] = errs[m] + poisson(n * errorRateAt(m), r)
  }
  return { reqs, errs }
}

/** Error rate over the w minutes ending with minute m (inclusive). */
export function windowRate(month: Month, m: number, w: number) {
  const a = Math.max(0, m + 1 - w)
  const n = month.reqs[m + 1] - month.reqs[a]
  return n > 0 ? (month.errs[m + 1] - month.errs[a]) / n : 0
}

function firing(month: Month, s: AlertSettings, m: number) {
  if (s.mode === "threshold") return windowRate(month, m, THRESHOLD_WINDOW) > s.threshold
  return BURN_RULES.some((rule) => windowRate(month, m, rule.long) > rule.factor * BUDGET && windowRate(month, m, rule.short) > rule.factor * BUDGET)
}

/** Every page in the month: minute it fired, and the incident it belongs to (null = a false alarm). */
export function pages(month: Month, s: AlertSettings) {
  const out: { at: number; incident: string | null }[] = []
  let was = false
  for (let m = 0; m < MINUTES; m++) {
    const now = firing(month, s, m)
    if (now && !was) {
      const inc = INCIDENTS.find((i) => m >= i.start && m < i.start + i.minutes + 60)
      out.push({ at: m, incident: inc ? inc.id : null })
    }
    was = now
  }
  return out
}

/** Minutes from an incident's start to its first page, or Infinity. */
export function detection(list: { at: number; incident: string | null }[], id: string) {
  const inc = INCIDENTS.find((i) => i.id === id)!
  const first = list.find((p) => p.incident === id)
  return first ? first.at - inc.start : Infinity
}

/** Minutes until a w-minute window average of rate e reaches θ, inside an incident of `minutes`. */
function fill(e: number, w: number, theta: number, minutes: number) {
  if (e <= theta) return Infinity
  const t = (w * theta) / e
  // a window longer than the incident only ever sees `minutes` of it
  if (t > minutes && (e * minutes) / w <= theta) return Infinity
  return t
}

export function detectionTheory(s: AlertSettings, id: string) {
  const inc = INCIDENTS.find((i) => i.id === id)!
  if (s.mode === "threshold") return fill(inc.rate, THRESHOLD_WINDOW, s.threshold, inc.minutes)
  return Math.min(...BURN_RULES.map((rule) => Math.max(fill(inc.rate, rule.long, rule.factor * BUDGET, inc.minutes), fill(inc.rate, rule.short, rule.factor * BUDGET, inc.minutes))))
}

/** False alarms with the noise left out: blips whose window averages cross the rule. */
export function falseAlarmsTheory(s: AlertSettings) {
  const avg = (b: (typeof BLIPS)[number], w: number) => (b.rate * Math.min(b.minutes, w) + BASELINE * Math.max(0, w - b.minutes)) / w
  if (s.mode === "threshold") return BLIPS.filter((b) => avg(b, THRESHOLD_WINDOW) > s.threshold).length
  return BLIPS.filter((b) => BURN_RULES.some((rule) => avg(b, rule.long) > rule.factor * BUDGET && avg(b, rule.short) > rule.factor * BUDGET)).length
}

/** Share of the month's error budget each part of the month uses (expected, no noise). */
export function budgetTheory() {
  let total = 0
  let bad = 0
  const parts: Record<string, number> = { A: 0, B: 0, blips: 0, baseline: 0 }
  for (let m = 0; m < MINUTES; m++) {
    const n = requestsAt(m)
    const e = errorRateAt(m)
    total += n
    bad += n * e
    const inc = INCIDENTS.find((i) => m >= i.start && m < i.start + i.minutes)
    if (inc) parts[inc.id] += n * e
    else if (e > BASELINE) parts.blips += n * e
    else parts.baseline += n * e
  }
  const budget = total * BUDGET
  return { used: bad / budget, A: parts.A / budget, B: parts.B / budget, blips: parts.blips / budget, baseline: parts.baseline / budget }
}

export function budgetUsed(month: Month) {
  return month.errs[MINUTES] / month.reqs[MINUTES] / BUDGET
}
