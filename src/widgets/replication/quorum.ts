import { choose, dist, orderStatMean, rng, binomialPmf, type Dist, type Rand } from "@/lab"

/*
 * Quorum reads and writes (Dynamo, Cassandra, Riak), the model behind QuorumLab. N replicas, `down` of them out.
 * A write goes to every live replica; each one has it after a one-way delay Dⱼ and acknowledges over the same
 * path, so its ack is back after 2Dⱼ. The write is done at the W-th ack, T = 2·D₍W₎. A read Δ after that asks R
 * live replicas picked at random and keeps the newest value it sees. (The read's own trip is left out: counting
 * it would only make replicas a little fresher.) The read is stale if none of the R has the write yet, i.e. every
 * one of them has Dⱼ > T + Δ.
 *
 * Exact theory: given D₍W₎ = x, the a − W replicas that had not acked are independent draws from D above x, and
 * each still lacks the write with probability q(x) = S(2x + Δ) / S(x). With m of them lacking it, a read misses
 * all fresh replicas with probability C(m, R) / C(a, R). Integrate over the W-th order statistic (Beta in
 * probability space). R + W > a makes m < R always, so the probability is exactly 0.
 *
 * The same delays drive the costs: a write waits for the W-th fastest round trip, a read for the R-th.
 */

/** One-way delay to a replica: mostly a millisecond or two, sometimes much more (a busy or collecting replica). */
export const DELAY: Dist = dist.lognormal(0.002, 1.5)

export interface QuorumSetup {
  n: number
  w: number
  r: number
  down: number
}

const alive = (q: QuorumSetup) => q.n - q.down
export const canWrite = (q: QuorumSetup) => q.w <= alive(q)
export const canRead = (q: QuorumSetup) => q.r <= alive(q)
/** Every read set meets every write set: the newest acknowledged value is always among those read. */
export const overlaps = (q: QuorumSetup) => q.r + q.w > q.n

/** P(a read Δ seconds after the write completes returns the old value). NaN if it can't write or read. */
export function staleTheory(q: QuorumSetup, delta: number, steps = 600): number {
  const a = alive(q)
  if (!canWrite(q) || !canRead(q)) return Number.NaN
  if (q.r + q.w > a) return 0
  const rest = a - q.w
  const total = choose(a, q.r)
  const c = a * choose(a - 1, q.w - 1)
  let s = 0
  for (let i = 0; i < steps; i++) {
    const u = (i + 0.5) / steps
    const x = DELAY.quantile(u)
    const sx = 1 - u
    const qx = sx > 0 ? (1 - DELAY.cdf(2 * x + delta)) / sx : 0
    let miss = 0
    for (let m = q.r; m <= rest; m++) miss += binomialPmf(rest, m, qx) * (choose(m, q.r) / total)
    s += miss * c * u ** (q.w - 1) * (1 - u) ** (a - q.w)
  }
  return Math.min(1, Math.max(0, s / steps))
}

/** Mean wait for a write (the W-th fastest round trip of the live replicas) and for a read (the R-th). */
export function latencyTheory(q: QuorumSetup) {
  const a = alive(q)
  return {
    write: canWrite(q) ? 2 * orderStatMean(DELAY, q.w, a) : Infinity,
    read: canRead(q) ? 2 * orderStatMean(DELAY, q.r, a) : Infinity,
  }
}

export interface Trial {
  /** Per live replica: its one-way delay, whether it acked the write in time to count, whether it has the write at read time, whether the read asked it. */
  replicas: { delay: number; acked: boolean; has: boolean; read: boolean }[]
  done: number
  stale: boolean
}

function pick(r: Rand, a: number, k: number) {
  const idx = Array.from({ length: a }, (_, i) => i)
  for (let i = 0; i < k; i++) {
    const j = i + Math.floor(r() * (a - i))
    ;[idx[i], idx[j]] = [idx[j], idx[i]]
  }
  return new Set(idx.slice(0, k))
}

/** One write and one read Δ after it, drawn from the model. */
export function trial(q: QuorumSetup, delta: number, r: Rand): Trial | null {
  const a = alive(q)
  if (!canWrite(q) || !canRead(q)) return null
  const ds = Array.from({ length: a }, () => DELAY.sample(r))
  const order = [...ds].sort((x, y) => x - y)
  const done = 2 * order[q.w - 1]
  const picked = pick(r, a, q.r)
  const replicas = ds.map((d, i) => ({ delay: d, acked: 2 * d <= done, has: d <= done + delta, read: picked.has(i) }))
  return { replicas, done, stale: !replicas.some((x) => x.read && x.has) }
}

/** Monte Carlo of the same model: the share of stale reads at Δ, and the mean write and read waits. */
export function simulateQuorum(q: QuorumSetup, delta: number, trials = 4000, seed = 9) {
  const r = rng(seed)
  let stale = 0
  let write = 0
  let read = 0
  let n = 0
  for (let k = 0; k < trials; k++) {
    const t = trial(q, delta, r)
    if (!t) break
    n++
    if (t.stale) stale++
    write += t.done
    const sorted = t.replicas.map((x) => x.delay).sort((x, y) => x - y)
    read += 2 * sorted[q.r - 1]
  }
  return n ? { stale: stale / n, write: write / n, read: read / n } : { stale: Number.NaN, write: Infinity, read: Infinity }
}
