import { hashRing, keyPosition, modNode, movedShare, normalQuantile, ringSpread, ringTheory } from "@/lab"

/** Expected maximum of n standard normals (Blom's approximation): for the busiest of n nodes. */
const expectedMax = (n: number) => (n <= 1 ? 0 : normalQuantile((n - 0.375) / (n + 0.25)))

/*
 * Keys placed on nodes by hash-mod-N or on a consistent-hashing ring with v virtual nodes each, then one node
 * added or one removed. Measured on KEYS keys: the share that changes node, and how unevenly the nodes are
 * loaded (the ring's exact arc lengths). Theory from ring.ts: mod-N moves N/(N + 1) when a node is added (and
 * (N − 1)/N … about the same when one is removed), the ring moves 1/(N + 1) (or 1/N); the shares' coefficient of
 * variation is √((N − 1)/(N·v + 1)), and the busiest node is about 1 + cv · E[max of N normals] over the mean.
 */

export type Placement = "mod" | "ring"
export type Change = "add" | "remove"
export const KEYS = 100_000
export const SAMPLE_KEYS = 360

export interface HashSettings {
  placement: Placement
  change: Change
  nodes: number
  vnodes: number
}

/** Node ids before and after the change: a new id at the end, or a node from the middle taken out. */
export function idsOf(s: HashSettings) {
  const before = Array.from({ length: s.nodes }, (_, i) => i)
  const after = s.change === "add" ? [...before, s.nodes] : before.filter((i) => i !== Math.floor(s.nodes / 2))
  return { before, after }
}

export function hashing(s: HashSettings) {
  const { before, after } = idsOf(s)
  if (s.placement === "mod") {
    // hash-mod-N picks an index into the list of nodes
    const a = (k: number) => before[modNode(k, before.length)]
    const b = (k: number) => after[modNode(k, after.length)]
    const share = new Array<number>(after.length).fill(0)
    for (let k = 0; k < KEYS; k++) share[modNode(k, after.length)]++
    const spread = ringSpread(share.map((c) => c / KEYS))
    return { moved: movedShare(a, b, KEYS), spread, owner: { before: a, after: b }, rings: null }
  }
  const ra = hashRing(before, s.vnodes)
  const rb = hashRing(after, s.vnodes)
  return { moved: movedShare(ra.node, rb.node, KEYS), spread: ringSpread(rb.shares), owner: { before: ra.node, after: rb.node }, rings: { before: ra, after: rb } }
}

export function hashingTheory(s: HashSettings) {
  const n = s.change === "add" ? s.nodes + 1 : s.nodes - 1
  const moved = s.placement === "mod" ? (s.change === "add" ? s.nodes / (s.nodes + 1) : (s.nodes - 1) / s.nodes) : s.change === "add" ? 1 / (s.nodes + 1) : 1 / s.nodes
  const cv = s.placement === "mod" ? Math.sqrt(n / KEYS) : ringTheory.shareCv(n, s.vnodes)
  return { moved, cv, busiest: 1 + cv * expectedMax(n) }
}

export { keyPosition }
