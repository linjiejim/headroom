import { hash01, hash32 } from "./random"

/*
 * Where keys live when data is spread over several nodes: hash-mod-N, and a consistent-hashing ring with
 * virtual nodes. Everything is a pure function of the node ids and a seed, so the same nodes always sit at
 * the same points and adding a node only adds its own points: no other node moves.
 */

export interface Ring {
  /** Node ids on the ring. */
  nodes: number[]
  /** Virtual nodes (points on the ring) per node. */
  vnodes: number
  /** The points, sorted: position in [0, 1) and the node it belongs to. */
  pos: Float64Array
  owner: Int32Array
  /** Share of the ring each node owns (exact arc lengths), in the order of `nodes`. */
  shares: number[]
  /** The node that owns position h in [0, 1): the first point at or after it, clockwise. */
  locate(h: number): number
  /** The node that holds key k. */
  node(k: number): number
}

/** Where key k sits on the ring, in [0, 1). */
export const keyPosition = (k: number, seed = 1) => hash01(k, 0x5bd1e995, seed)

/**
 * A consistent-hashing ring: every node is placed at `vnodes` pseudo-random points, and a key belongs to
 * the first point clockwise from its own position. Pass the ids (not a count) to remove a node from the
 * middle: `hashRing([0, 1, 3], 100)` is the ring without node 2.
 */
export function hashRing(nodes: number[] | number, vnodes: number, seed = 1): Ring {
  const ids = typeof nodes === "number" ? Array.from({ length: Math.max(1, Math.floor(nodes)) }, (_, i) => i) : nodes
  const v = Math.max(1, Math.floor(vnodes))
  const m = ids.length * v
  const points: { p: number; node: number }[] = []
  for (const id of ids) for (let j = 0; j < v; j++) points.push({ p: hash01(id, j, seed), node: id })
  points.sort((a, b) => a.p - b.p || a.node - b.node)
  const pos = Float64Array.from(points, (x) => x.p)
  const owner = Int32Array.from(points, (x) => x.node)
  const index = new Map(ids.map((id, i) => [id, i]))
  const shares = new Array<number>(ids.length).fill(0)
  // the arc ending at point i (from the previous point) belongs to point i's node
  for (let i = 0; i < m; i++) {
    const before = i === 0 ? pos[m - 1] - 1 : pos[i - 1]
    shares[index.get(owner[i])!] += pos[i] - before
  }
  const locate = (h: number) => {
    if (!m) return -1
    let lo = 0
    let hi = m
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (pos[mid] < h) lo = mid + 1
      else hi = mid
    }
    return owner[lo === m ? 0 : lo]
  }
  return { nodes: ids, vnodes: v, pos, owner, shares, locate, node: (k) => locate(keyPosition(k, seed)) }
}

/** Hash-mod-N: key k goes to node hash(k) mod n. */
export const modNode = (k: number, n: number, seed = 1) => hash32(k, 0x5bd1e995, seed) % Math.max(1, Math.floor(n))

/** Share of keys 0 … keys − 1 whose node differs between two placements. */
export function movedShare(a: (k: number) => number, b: (k: number) => number, keys: number): number {
  let moved = 0
  for (let k = 0; k < keys; k++) if (a(k) !== b(k)) moved++
  return keys ? moved / keys : 0
}

/** How unevenly the ring spreads load: the coefficient of variation of the shares, and the biggest share over the fair 1/N. */
export function ringSpread(shares: number[]): { cv: number; maxOverMean: number } {
  const n = shares.length
  if (!n) return { cv: 0, maxOverMean: 1 }
  const mean = 1 / n
  const sd = Math.sqrt(shares.reduce((s, x) => s + (x - mean) ** 2, 0) / n)
  return { cv: sd / mean, maxOverMean: Math.max(...shares) / mean }
}

export const ringTheory = {
  /** Going from n to n + 1 nodes with hash-mod-N, a key stays put only if hash mod n = hash mod (n + 1): n/(n + 1) of keys move. */
  modMoved: (n: number) => n / (n + 1),
  /** On a ring, only the keys the new node takes over move: 1/(n + 1) of them on average. */
  ringMoved: (n: number) => 1 / (n + 1),
  /**
   * Spread of the shares with v virtual nodes each: n·v points thrown uniformly on a circle, a node's share
   * is the sum of v gaps (Beta(v, (n − 1)v)), so its coefficient of variation is √((n − 1)/(n·v + 1)),
   * about 1/√v.
   */
  shareCv: (n: number, v: number) => Math.sqrt(Math.max(0, n - 1) / (n * v + 1)),
}
