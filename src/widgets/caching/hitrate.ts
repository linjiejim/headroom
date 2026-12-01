import { simulateCache, zipf, type Zipf } from "@/lab"

/*
 * A cache in front of a database: KEYS distinct keys, asked for with Zipf popularity, TRAFFIC requests a
 * second. The cache is LRU. What reaches the database is TRAFFIC × (1 − hit rate).
 *
 * Theory: Che's approximation for LRU, and the share of the `size` most popular keys, the ceiling no
 * policy beats without knowing the future. The curve is drawn by sweeping Che's characteristic time T:
 * size(T) = Σ (1 − e^(−p·T)), hit(T) = Σ p·(1 − e^(−p·T)), so one pass per point instead of a bisection.
 */

export const KEYS = 10_000
export const TRAFFIC = 100_000
export const SIZES = [20, 100, 500, 2000, 5000]
/** Largest cache the lab offers: half the catalogue. Past it a run needs far more requests to settle (the rare keys). */
export const MAX_SIZE = 5000

const pops = new Map<number, Zipf>()
export function popularity(skew: number): Zipf {
  const key = Math.round(skew * 100)
  let z = pops.get(key)
  if (!z) {
    z = zipf(KEYS, key / 100)
    pops.set(key, z)
  }
  return z
}

/** Che's LRU curve as [size, hit rate] points, size increasing. */
export function lruCurve(z: Zipf, points = 48): [number, number][] {
  const p = z.probs
  const out: [number, number][] = []
  // T from a few requests to far past the whole catalogue
  for (let i = 0; i < points; i++) {
    const T = 2 * 10 ** ((i / (points - 1)) * 7)
    let size = 0
    let hit = 0
    for (let k = 0; k < p.length; k++) {
      const f = -Math.expm1(-p[k] * T)
      size += f
      hit += p[k] * f
    }
    out.push([size, hit])
  }
  return out
}

export function simHit(skew: number, size: number, count = 100_000) {
  const z = popularity(skew)
  return simulateCache({ keys: KEYS, skew: z.s, popularity: z, size, policy: "lru", count, seed: 5, warmup: 0.5 }).stats.hitRate
}

/** Simulated hit rates at a few sizes, once per skew. */
const simPoints = new Map<number, [number, number][]>()
export function simCurve(skew: number) {
  const key = Math.round(skew * 100)
  let pts = simPoints.get(key)
  if (!pts) {
    pts = SIZES.map((c) => [c, simHit(skew, c)] as [number, number])
    simPoints.set(key, pts)
  }
  return pts
}

/** The smallest LRU cache (in entries) that reaches hit rate `h`, read off Che's curve; Infinity if not even the whole catalogue does. */
export function sizeFor(curve: [number, number][], h: number) {
  for (let i = 1; i < curve.length; i++) {
    const [c0, h0] = curve[i - 1]
    const [c1, h1] = curve[i]
    if (h1 >= h && h0 < h) {
      // log-linear between the two sweep points
      const f = (h - h0) / (h1 - h0)
      return Math.exp(Math.log(c0) + f * (Math.log(c1) - Math.log(c0)))
    }
  }
  return curve[0][1] >= h ? curve[0][0] : Infinity
}
