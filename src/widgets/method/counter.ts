import { dist, mg1, simulateQueue } from "@/lab"

/*
 * One hot photo's like count. Every like adds 1 to a number somewhere; the question is where.
 *
 * - "row": UPDATE photos SET likes = likes + 1 on one row. The row is locked for ROW_LOCK per update
 *   (statement plus commit), so the row is a single server with fixed service: M/D/1, at most 500 a second.
 * - "sharded": k rows per photo, each like picks one at random; each row is an M/D/1 at λ/k, and reading the
 *   count sums k rows.
 * - "buffered": likes go to an in-memory counter (MEMORY_OP each, still one server) and are written to the
 *   database every `flush` seconds; a crash loses what came since the last flush, and the database's number
 *   is up to `flush` behind.
 *
 * The burst lasts BURST seconds. Below capacity the mean time per like is Pollaczek–Khinchine with cv 0;
 * past it the backlog grows at λ − μ, so a like arriving at t waits (ρ − 1)·t and the mean over the burst is
 * (ρ − 1)·BURST/2 (the fluid limit).
 */

export const ROW_LOCK = 0.002
export const MEMORY_OP = 0.00001
export const BURST = 60

export type CounterMode = "row" | "sharded" | "buffered"

export interface CounterSettings {
  /** Likes per second on the hot photo. */
  likes: number
  mode: CounterMode
  /** Rows the count is spread over ("sharded"). */
  shards: number
  /** Seconds between writes to the database ("buffered"). */
  flush: number
}

/** Arrival rate and service time of the busiest single-threaded thing a like has to pass. */
function station(s: CounterSettings) {
  if (s.mode === "sharded") return { lambda: s.likes / s.shards, service: ROW_LOCK }
  if (s.mode === "buffered") return { lambda: s.likes, service: MEMORY_OP }
  return { lambda: s.likes, service: ROW_LOCK }
}

/** Mean seconds per like at rate λ through a fixed-service station, over a burst of BURST seconds. */
export function likeTime(lambda: number, service: number) {
  const q = mg1(lambda, service, 0)
  if (q.stable) return q.W
  return service + ((lambda * service - 1) * BURST) / 2
}

export function counterTheory(s: CounterSettings) {
  const { lambda, service } = station(s)
  const buffered = s.mode === "buffered"
  return {
    rho: lambda * service,
    time: likeTime(lambda, service),
    /** Most likes the design takes a second before the queue grows without end. */
    capacity: s.mode === "row" ? 1 / ROW_LOCK : s.mode === "sharded" ? s.shards / ROW_LOCK : 1 / MEMORY_OP,
    dbWrites: buffered ? 1 / s.flush : s.likes,
    readRows: s.mode === "sharded" ? s.shards : 1,
    /** Likes lost by a crash at a random moment: on average half a flush interval's worth, at most a whole one. */
    lostMean: buffered ? (s.likes * s.flush) / 2 : 0,
    lostMax: buffered ? s.likes * s.flush : 0,
    stale: buffered ? s.flush : 0,
  }
}

const CRASHES = 400

export function simulateCounter(s: CounterSettings, seed = 5) {
  const { lambda, service } = station(s)
  const run = simulateQueue({ lambda, service: dist.fixed(service), duration: BURST, seed, warmup: 0 })
  let sum = 0
  for (let i = 0; i < run.n; i++) sum += run.end[i] - run.arrive[i]
  // Crashes at evenly spread moments of the burst: how many likes had arrived since the last flush.
  let lost = 0
  if (s.mode === "buffered") {
    for (let c = 0; c < CRASHES; c++) {
      const t = ((c + 0.5) / CRASHES) * BURST
      lost += countBefore(run.arrive, run.n, t) - countBefore(run.arrive, run.n, Math.floor(t / s.flush) * s.flush)
    }
    lost /= CRASHES
  }
  return {
    rho: run.stats.utilization[0],
    time: run.n ? sum / run.n : 0,
    lost,
    served: run.n,
  }
}

/** Number of sorted times before t. */
function countBefore(times: Float64Array, n: number, t: number) {
  let lo = 0
  let hi = n
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (times[mid] < t) lo = mid + 1
    else hi = mid
  }
  return lo
}
