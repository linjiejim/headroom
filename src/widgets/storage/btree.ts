import { rng } from "@/lab"

/*
 * A real B+ tree, built by inserting keys one by one, so its shape (levels, how full the pages are) is measured
 * rather than assumed. A page holds at most `fanout` keys; an overflowing page splits in half, except when the
 * new key went to the very end of the rightmost page (an ever-growing key such as an auto-increment ID): then
 * the full page is kept and a new empty one is started, as most databases do.
 *
 * Theory (Yao, 1978): random inserts leave pages about ln 2 ≈ 69% full; increasing keys fill them almost
 * completely. A tree over N keys with fill φ has ⌈log_(f·φ) N⌉ levels: a lookup reads that many pages.
 */

export type InsertOrder = "random" | "increasing"

interface Node {
  keys: number[]
  /** Children of an inner node (keys[i] separates children[i] and children[i + 1]); none for a leaf. */
  children: Node[] | null
}

export interface TreeShape {
  /** Pages per level, root first. */
  levels: number[]
  height: number
  /** Average share of a leaf page in use. */
  fill: number
  keys: number
}

export function buildTree(n: number, fanout: number, order: InsertOrder, seed = 3): TreeShape {
  const f = Math.max(4, Math.floor(fanout))
  const r = rng(seed)
  let root: Node = { keys: [], children: null }
  // a random permutation would cost memory; random 32-bit keys are distinct enough for the shape
  const keyAt = (i: number) => (order === "increasing" ? i : Math.floor(r() * 2 ** 31))
  for (let i = 0; i < n; i++) {
    const k = keyAt(i)
    const split = insert(root, k, f, true)
    if (split) root = { keys: [split.sep], children: [root, split.right] }
  }
  // walk the tree by levels
  const levels: number[] = []
  let level: Node[] = [root]
  let leafKeys = 0
  let leaves = 0
  while (level.length) {
    levels.push(level.length)
    if (!level[0].children) {
      leaves = level.length
      for (const nd of level) leafKeys += nd.keys.length
      break
    }
    level = level.flatMap((nd) => nd.children!)
  }
  return { levels, height: levels.length, fill: leaves ? leafKeys / (leaves * f) : 0, keys: n }
}

/** Insert k under node; if the node splits, return the separator and the new right sibling. `rightmost`: no page to its right. */
function insert(node: Node, k: number, f: number, rightmost: boolean): { sep: number; right: Node } | null {
  if (!node.children) {
    const at = lowerBound(node.keys, k)
    node.keys.splice(at, 0, k)
    if (node.keys.length <= f) return null
    // the key went to the very end: keep this page full, start a new one (rightmost split)
    const cut = rightmost && at === node.keys.length - 1 ? f : Math.ceil(node.keys.length / 2)
    const right: Node = { keys: node.keys.splice(cut), children: null }
    return { sep: right.keys[0], right }
  }
  const at = upperBound(node.keys, k)
  const split = insert(node.children[at], k, f, rightmost && at === node.children.length - 1)
  if (!split) return null
  node.keys.splice(at, 0, split.sep)
  node.children.splice(at + 1, 0, split.right)
  if (node.keys.length <= f) return null
  const last = rightmost && at === node.keys.length - 1
  const cut = last ? f : Math.floor(node.keys.length / 2)
  const sep = node.keys[cut]
  const right: Node = { keys: node.keys.splice(cut + 1), children: node.children.splice(cut + 1) }
  node.keys.length = cut
  return { sep, right }
}

function lowerBound(a: number[], x: number) {
  let lo = 0
  let hi = a.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (a[mid] < x) lo = mid + 1
    else hi = mid
  }
  return lo
}
function upperBound(a: number[], x: number) {
  let lo = 0
  let hi = a.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (a[mid] <= x) lo = mid + 1
    else hi = mid
  }
  return lo
}

export const fillTheory = (order: InsertOrder) => (order === "random" ? Math.LN2 : 1)
export const heightTheory = (n: number, fanout: number, fill: number) => Math.max(1, Math.ceil(Math.log(Math.max(2, n)) / Math.log(fanout * fill) - 1e-9))

// ── the table at full scale ─────────────────────────────────────────────────
export const ROW_BYTES = 200
export const PAGE_BYTES = 16_384
/** 16 KB / 200 B, less a little page overhead. */
export const ROWS_PER_PAGE = 80
/** Index entry: an 8-byte key and an 8-byte pointer. */
export const ENTRY_BYTES = 16
/** From the reference page: an SSD random 4 KB read 100 μs, a sequential read 1 MB per 200 μs. */
export const SSD_RANDOM = 100e-6
export const SSD_SEQ_PER_BYTE = 200e-6 / 1e6

export function costs(n: number, fanout: number, fill: number, indexes: number) {
  const height = heightTheory(n, fanout, fill)
  const scanPages = Math.ceil(n / ROWS_PER_PAGE)
  return {
    height,
    // the upper levels are small and stay in memory: a lookup pays one random read for the leaf and one for the row
    lookupTime: 2 * SSD_RANDOM,
    scanPages,
    scanTime: n * ROW_BYTES * SSD_SEQ_PER_BYTE,
    // every insert updates the table and each index
    treesPerWrite: 1 + indexes,
    indexBytes: (indexes * n * ENTRY_BYTES) / fill,
  }
}
