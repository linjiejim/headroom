import { rng } from "@/lab"

/*
 * A consumer reads a log of messages in batches of N. Its "position" (offset) is committed once per batch,
 * and it can crash before any step with probability `crash`; after a crash it starts again from the last
 * committed offset. Applying a message is the side effect (charge a card, send an email).
 *
 *   "first"   commit the batch's end before applying it (at most once): a crash mid-batch skips the rest
 *   "after"   apply the batch, then commit (at least once): a crash mid-batch applies the done part again
 *   "dedupe"  as "after", but the consumer remembers the message ids it applied and skips them: the effect
 *             happens exactly once, at the cost of storing ids
 *
 * A batch is N apply steps and one commit step, and a crash is equally likely before any of them, so a crash
 * costs N/2 messages on average: lost with "first", applied twice with "after". Theory per million messages:
 * crashes ≈ M·crash·(N + 1)/N, each costing N/2.
 */

export type Mode = "first" | "after" | "dedupe"
export const MODES: { value: Mode; label: string }[] = [
  { value: "first", label: "先确认再处理" },
  { value: "after", label: "先处理再确认" },
  { value: "dedupe", label: "先处理再确认 + 去重" },
]
export const MESSAGES = 1_000_000

export interface DeliverySettings {
  mode: Mode
  batch: number
  /** Probability of a crash before any one step. */
  crash: number
}

export function simulateDelivery(s: DeliverySettings, seed = 5) {
  const r = rng(seed)
  const N = Math.max(1, Math.round(s.batch))
  const applied = new Uint8Array(MESSAGES)
  let committed = 0
  let crashes = 0
  let duplicates = 0
  let deduped = 0
  const crashed = () => {
    if (r() < s.crash) {
      crashes++
      return true
    }
    return false
  }
  outer: while (committed < MESSAGES) {
    const end = Math.min(MESSAGES, committed + N)
    if (s.mode === "first") {
      if (crashed()) continue
      const from = committed
      committed = end
      for (let i = from; i < end; i++) {
        if (crashed()) continue outer // the rest of this batch is never applied
        applied[i]++
      }
    } else {
      for (let i = committed; i < end; i++) {
        if (crashed()) continue outer // start again from the last commit
        if (s.mode === "dedupe" && applied[i]) {
          deduped++
          continue
        }
        if (applied[i]) duplicates++
        applied[i]++
      }
      if (crashed()) continue
      committed = end
    }
  }
  let lost = 0
  for (let i = 0; i < MESSAGES; i++) if (!applied[i]) lost++
  return { crashes, lost, duplicates, deduped }
}

export function deliveryTheory(s: DeliverySettings) {
  const N = Math.max(1, Math.round(s.batch))
  // steps per message ≈ (N + 1)/N, each with the crash chance; a crash costs N/2 messages on average
  const crashes = MESSAGES * s.crash * ((N + 1) / N)
  const perCrash = N / 2
  return {
    crashes,
    lost: s.mode === "first" ? crashes * perCrash : 0,
    duplicates: s.mode === "after" ? crashes * perCrash : 0,
    deduped: s.mode === "dedupe" ? crashes * perCrash : 0,
  }
}

/** One crash, drawn: STRIP messages, a crash before applying message CRASH_AT. How each message ended up. */
export const STRIP = 24
export const CRASH_AT = 17
export type Fate = "once" | "twice" | "lost" | "skipped"
export function stripFates(mode: Mode, batch: number): { fates: Fate[]; batchStart: number; batchEnd: number } {
  const N = Math.max(1, Math.round(batch))
  const batchStart = Math.floor(CRASH_AT / N) * N
  const batchEnd = Math.min(STRIP, batchStart + N)
  const fates: Fate[] = Array.from({ length: STRIP }, (_, i) => {
    if (i < batchStart || i >= batchEnd) return "once"
    if (mode === "first") return i < CRASH_AT ? "once" : "lost"
    if (i >= CRASH_AT) return "once"
    return mode === "after" ? "twice" : "skipped"
  })
  return { fates, batchStart, batchEnd }
}
