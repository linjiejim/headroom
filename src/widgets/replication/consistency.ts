import { rng, type Rand } from "@/lab"

/*
 * Consistency models on one replicated value, the model behind ConsistencyLab.
 *
 * A leader in another region and two followers next to the clients. Client A writes (through the leader) and
 * reads back what it wrote a moment later; client B only reads. Writes are a Poisson stream of rate λ, versions
 * 1, 2, 3… Replication is in order with a fixed lag: follower 1 shows the leader's value as of `lag` ago, follower 2
 * as of 2·lag ago (it is busier, or further). Under "最终一致" every read goes to one of the two nearby followers at
 * random, one local round trip.
 *
 * What each guarantee forbids, checked read by read:
 *   - 线性一致 (linearizable): reading anything older than the newest write already acknowledged. Checked on B.
 *   - 读己之写 (read-your-writes): A reading anything older than A's own last write. Checked on A.
 *   - 单调读 (monotonic reads): a client reading something older than what it read before. Checked on B.
 *   - 最终一致 (eventual): nothing per read; only that replicas agree once writes stop.
 *
 * And how a system can promise each, with what it costs:
 *   - 单调读: pin each session to one follower. Same 1 ms, but the session loses the choice of replica.
 *   - 读己之写: A sends the version of its last write; a follower that is behind waits until it has it.
 *   - 线性一致: read at the leader, which first confirms with a majority that it still is the leader: two
 *     cross-region round trips.
 *
 * Exact theory for this model (Poisson writes, Poisson reads by B, A reading Exp(G) after each of its writes):
 *   stale (B):          ½ Σⱼ (1 − e^{−λLⱼ})                      L = lag, 2·lag
 *   read-your-writes:   ½ Σⱼ (1 − e^{−κLⱼ}),  κ = 1/G + λ       (the age of A's newest write at its read is Exp(κ))
 *   monotonic (B):      ½ ∫₀^lag νe^{−νx} (1 − e^{−λ(lag − x)}) dx,  ν = μ/2
 *                       (only a read at follower 2 can go back, below the last read B made at follower 1, x ago)
 *   wait for RYW:       ½ Σⱼ E[(Lⱼ − a)⁺] = ½ Σⱼ (Lⱼ − (1 − e^{−κLⱼ})/κ)
 */

export type Model = "eventual" | "monotonic" | "ryw" | "linear"

/** Writes per second (all by A). */
export const WRITE_RATE = 2.5
/** A reads back this long after a write, on average. */
export const THINK = 0.15
/** B reads this often, per second. */
export const READ_RATE = 4
/** A round trip to a nearby follower. */
export const RTT_LOCAL = 0.001
/** A round trip to the leader's region (Beijing–Shanghai is about 30 ms). */
export const RTT_LEADER = 0.03

export interface Read {
  who: "A" | "B"
  t: number
  /** 1 or 2: the follower asked; 0: the leader. */
  replica: number
  version: number
  /** What the read was required to see at least, per model. */
  newest: number
  own: number
  seen: number
  /** Extra time spent waiting for a follower to catch up (RYW enforced). */
  wait: number
  latency: number
}

export interface History {
  lag: number
  model: Model
  enforced: boolean
  writes: number[]
  reads: Read[]
}

/** The newest version written at or before t (0 before the first write). */
function versionAt(writes: number[], t: number) {
  let lo = 0
  let hi = writes.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (writes[mid] <= t) lo = mid + 1
    else hi = mid
  }
  return lo
}

const expo = (r: Rand, mean: number) => -mean * Math.log(1 - r())

/**
 * One stretch of history: A's writes and read-backs, B's reads, each read with the replica it hit and the version it
 * got. `model` + `enforced`: the system actually provides that guarantee (reads are rerouted, wait or pinned);
 * otherwise everything is read at a random nearby follower.
 */
export function simulateHistory(lag: number, model: Model, enforced: boolean, duration: number, seed = 3): History {
  const r = rng(seed)
  const pick = rng(seed + 50)
  const writes: number[] = []
  for (let t = expo(r, 1 / WRITE_RATE); t < duration; t += expo(r, 1 / WRITE_RATE)) writes.push(t)
  const lags = [0, lag, 2 * lag]
  const reads: Read[] = []
  const at = (replica: number, t: number) => versionAt(writes, t - lags[replica])

  // A: one read-back after each of its writes
  for (let k = 0; k < writes.length; k++) {
    const t = writes[k] + expo(r, THINK)
    if (t >= duration) continue
    // all writes are A's: its newest write is the newest write there is
    const newest = versionAt(writes, t)
    const own = newest
    let replica = 1 + Math.floor(pick() * 2)
    let wait = 0
    let latency = RTT_LOCAL
    if (enforced && model === "linear") {
      replica = 0
      latency = 2 * RTT_LEADER
    } else if (enforced && model === "ryw") {
      // the follower holds the read until it has applied A's newest write
      wait = Math.max(0, writes[own - 1] + lags[replica] - t + 1e-9)
    }
    const version = replica === 0 ? newest : at(replica, t + wait)
    reads.push({ who: "A", t, replica, version, newest, own, seen: 0, wait, latency: latency + wait })
  }

  // B: Poisson reads, remembering the newest it has seen
  let seen = 0
  const pinned = 1 + Math.floor(pick() * 2)
  for (let t = expo(r, 1 / READ_RATE); t < duration; t += expo(r, 1 / READ_RATE)) {
    let replica = 1 + Math.floor(pick() * 2)
    let latency = RTT_LOCAL
    if (enforced && model === "linear") {
      replica = 0
      latency = 2 * RTT_LEADER
    } else if (enforced && model === "monotonic") replica = pinned
    const newest = versionAt(writes, t)
    const version = at(replica, t)
    reads.push({ who: "B", t, replica, version, newest, own: 0, seen, wait: 0, latency })
    seen = Math.max(seen, version)
  }
  reads.sort((a, b) => a.t - b.t)
  return { lag, model, enforced, writes, reads }
}

/** Whether a read breaks a model's rule. */
export function violates(read: Read, model: Model) {
  if (model === "linear") return read.version < read.newest
  if (model === "ryw") return read.who === "A" && read.version < read.own
  if (model === "monotonic") return read.who === "B" && read.version < read.seen
  return false
}

/** Which reads a model's rule applies to, for the shares below. */
export const checked = (read: Read, model: Model) => (model === "ryw" ? read.who === "A" : model === "eventual" ? true : read.who === "B")

/** Over a long history: the share of reads breaking the model's rule, and the mean read latency of the reads the rule applies to. */
export function measure(h: History, model: Model) {
  const rs = h.reads.filter((x) => checked(x, model))
  const bad = rs.filter((x) => violates(x, model)).length
  const lat = rs.reduce((s, x) => s + x.latency, 0)
  return { share: rs.length ? bad / rs.length : 0, latency: rs.length ? lat / rs.length : Number.NaN, reads: rs.length }
}

/** Theory for the same model: the share of reads that break the rule when nothing enforces it, and the mean latency once it is enforced. */
export function consistencyTheory(model: Model, lag: number) {
  const lam = WRITE_RATE
  const L = [lag, 2 * lag]
  const kappa = 1 / THINK + lam
  const mu = READ_RATE
  if (model === "eventual") return { share: 0, latency: RTT_LOCAL }
  if (model === "linear") return { share: L.reduce((s, x) => s + (1 - Math.exp(-lam * x)), 0) / 2, latency: 2 * RTT_LEADER }
  if (model === "ryw") {
    const share = L.reduce((s, x) => s + (1 - Math.exp(-kappa * x)), 0) / 2
    const wait = L.reduce((s, x) => s + (x - (1 - Math.exp(-kappa * x)) / kappa), 0) / 2
    return { share, latency: RTT_LOCAL + wait }
  }
  // monotonic: ½ ∫₀^lag νe^{−νx}(1 − e^{−λ(lag−x)}) dx = ½ [(1 − e^{−ν·lag}) − νe^{−λ·lag}(1 − e^{−(ν−λ)lag})/(ν − λ)]
  const d = lag
  const nu = mu / 2
  const tail = Math.abs(nu - lam) < 1e-9 ? nu * Math.exp(-lam * d) * d : (nu * Math.exp(-lam * d) * (1 - Math.exp(-(nu - lam) * d))) / (nu - lam)
  return { share: ((1 - Math.exp(-nu * d)) - tail) / 2, latency: RTT_LOCAL }
}
