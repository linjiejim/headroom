import { hash32, rng, zipf, type Zipf } from "@/lab"

/*
 * KEYS rows split over S shards, by range of the key (contiguous blocks) or by a hash of it. Requests pick a
 * row by Zipf popularity, and popularity either follows the key ("newest": keys are time-ordered IDs and the
 * newest are hottest, like orders or posts) or has nothing to do with it ("unrelated").
 *
 * Theory is exact: a shard's share of the traffic is the sum of its keys' Zipf shares. The simulation draws
 * REQUESTS requests and counts. A range query for QUERY consecutive keys touches one or two shards when
 * sharded by range and, by hash, S·(1 − (1 − 1/S)^QUERY) of them; if each shard is slow 1% of the time, the
 * query is slow with probability 1 − 0.99^(shards touched) (stage one, fan-out).
 */

export type Scheme = "range" | "hash"
export type Heat = "newest" | "unrelated"
export const KEYS = 100_000
export const REQUESTS = 100_000
export const QUERY = 100
export const SLOW = 0.01

export interface ShardSettings {
  scheme: Scheme
  heat: Heat
  shards: number
  skew: number
}

const pops = new Map<number, Zipf>()
const popularity = (skew: number) => {
  const k = Math.round(skew * 100)
  let z = pops.get(k)
  if (!z) {
    z = zipf(KEYS, k / 100)
    pops.set(k, z)
  }
  return z
}

/** The key with popularity rank r (0 = hottest). */
const keyOfRank = (r: number, heat: Heat) => (heat === "newest" ? KEYS - 1 - r : hash32(r, 7, 11) % KEYS)
const shardOf = (key: number, s: ShardSettings) => (s.scheme === "range" ? Math.floor((key * s.shards) / KEYS) : hash32(key, 0, 3) % s.shards)

export function shardTheory(s: ShardSettings) {
  const z = popularity(s.skew)
  const share = new Float64Array(s.shards)
  for (let r = 0; r < KEYS; r++) share[shardOf(keyOfRank(r, s.heat), s)] += z.probs[r]
  const touched = s.scheme === "range" ? 1 + (QUERY - 1) / (KEYS / s.shards) : s.shards * (1 - (1 - 1 / s.shards) ** QUERY)
  return {
    share: Array.from(share),
    busiest: Math.max(...share),
    hottestKey: z.probs[0],
    touched,
    slowQuery: 1 - (1 - SLOW) ** touched,
  }
}

export function simulateShards(s: ShardSettings, seed = 5) {
  const z = popularity(s.skew)
  const r = rng(seed)
  const counts = new Float64Array(s.shards)
  for (let i = 0; i < REQUESTS; i++) counts[shardOf(keyOfRank(z.sample(r) - 1, s.heat), s)]++
  const share = Array.from(counts, (c) => c / REQUESTS)
  // range queries: QUERY consecutive keys from a random start, how many shards they touch
  let touched = 0
  const QUERIES = 2000
  for (let q = 0; q < QUERIES; q++) {
    const start = Math.floor(r() * (KEYS - QUERY))
    const seen = new Set<number>()
    for (let k = start; k < start + QUERY; k++) seen.add(shardOf(k, s))
    touched += seen.size
  }
  return { share, busiest: Math.max(...share), touched: touched / QUERIES }
}
