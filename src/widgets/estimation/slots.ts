import { formatDuration, rng } from "@/lab"

/*
 * Availability simulations for this chapter: a year cut into one-minute slots, and in each slot every
 * replica is up or down by a coin with a fixed probability. Rather than toss 525 600 coins per replica,
 * jump straight from one "down" slot to the next with a geometric gap: one random number per failure.
 * Same seed → same failures; as the probability rises the gaps shrink smoothly, so dragging a slider
 * moves the picture instead of reshuffling it.
 */

/** Minutes in a 365-day year: the slots every simulation here steps through. */
export const YEAR_MINUTES = 365 * 24 * 60

/** Seconds in a 365-day year. */
export const YEAR_SECONDS = YEAR_MINUTES * 60

/**
 * The slots in [0, slots) where an event of probability `p` per slot happens, each slot independently,
 * in increasing order.
 */
export function eventSlots(p: number, slots: number, seed: number): Int32Array {
  if (!(p > 0)) return new Int32Array(0)
  if (p >= 1) return Int32Array.from({ length: slots }, (_, i) => i)
  const r = rng(seed)
  const logq = Math.log(1 - p)
  const out = new Int32Array(Math.min(slots, Math.ceil(p * slots * 1.2 + 6 * Math.sqrt(p * slots) + 16)))
  let n = 0
  let at = -1
  let buf = out
  for (;;) {
    // gap ≥ 1 with P(gap = g) = (1 − p)^(g − 1) · p; 1 − r() is in (0, 1], safe for the log
    at += 1 + Math.floor(Math.log(1 - r()) / logq)
    if (at >= slots) break
    if (n === buf.length) {
      const bigger = new Int32Array(Math.min(slots, buf.length * 2))
      bigger.set(buf)
      buf = bigger
    }
    buf[n++] = at
  }
  return buf.subarray(0, n)
}

/** A seed for replica `i` of layer `j`, far enough apart that the streams don't overlap. */
export const replicaSeed = (base: number, j: number, i: number) => (base * 7919 + j * 104_729 + i * 1_299_709 + 17) >>> 0

/** Day and clock time of a minute slot: "第 37 天 14:05". */
export function slotTime(slot: number): string {
  const day = Math.floor(slot / 1440) + 1
  const m = slot % 1440
  const hh = String(Math.floor(m / 60)).padStart(2, "0")
  const mm = String(m % 60).padStart(2, "0")
  return `第 ${day} 天 ${hh}:${mm}`
}

/**
 * Availability as people write it: enough decimals to show the last nine that matters.
 * 0.99 → "99%", 0.9995 → "99.95%", 0.99999937 → "99.99994%"; closer to 1 than 99.99999% → "> 99.99999%".
 */
export function availability(a: number): string {
  return availabilityOf(1 - a)
}

/** The same, from the unavailability 1 − a, which keeps its digits when a is within 1e-16 of 1. */
export function availabilityOf(u: number): string {
  if (!Number.isFinite(u)) return "—"
  if (u <= 0) return "100%"
  if (u >= 1) return "0%"
  if (u < 5e-8) return "> 99.99999%"
  // two significant digits of the shortfall
  const decimals = Math.min(7, Math.max(0, Math.ceil(-Math.log10(u * 100)) + 1))
  return `${Number((100 - u * 100).toFixed(decimals))}%`
}

const SUPER: Record<string, string> = { "-": "⁻", "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹" }

/**
 * A small share as a percentage: 0.001 → "0.1%", 4.99e-3 → "0.499%"; below 0.0001% in powers of ten,
 * 1e-16 → "10⁻¹⁴%", so the text never shows "1e-14".
 */
export function share(x: number): string {
  if (!Number.isFinite(x)) return "—"
  const pct = x * 100
  if (pct === 0) return "0%"
  if (pct >= 1e-4) return `${Number(pct.toPrecision(3))}%`
  const e = Math.floor(Math.log10(pct))
  const m = Number((pct / 10 ** e).toPrecision(2))
  const pow = `10${String(e).replace(/./g, (c) => SUPER[c] ?? c)}`
  return `${m === 1 ? "" : `${m} × `}${pow}%`
}

/** Downtime in seconds as text; below a millisecond it is just「不到 1 毫秒」. */
export function downtime(seconds: number): string {
  if (!Number.isFinite(seconds)) return "—"
  if (seconds <= 0) return "0 秒"
  if (seconds < 1e-3) return "不到 1 毫秒"
  return formatDuration(seconds)
}
