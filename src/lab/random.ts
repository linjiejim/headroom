/*
 * Seeded randomness and the distributions the course simulates with. Same seed → same numbers on every
 * machine and every reload, so a widget, its test and the lesson text can all quote the same run.
 * Nothing here reads Math.random().
 */

export type Rand = () => number

/** mulberry32: a small, fast 32-bit generator; plenty for simulations. Returns numbers in [0, 1). */
export function rng(seed = 1): Rand {
  let a = seed >>> 0 || 0x9e3779b9
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** A uniform number in (0, 1]: safe to take the log of. */
const open = (r: Rand) => 1 - r()

/** Standard normal by Box–Muller. */
export function normal(r: Rand): number {
  return Math.sqrt(-2 * Math.log(open(r))) * Math.cos(2 * Math.PI * r())
}

/** Φ(x), the standard normal CDF (Abramowitz–Stegun 7.1.26 erf, error below 1.5e−7). */
export function normalCdf(x: number): number {
  const z = Math.abs(x) / Math.SQRT2
  const t = 1 / (1 + 0.3275911 * z)
  const erf = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-z * z)
  return x >= 0 ? (1 + erf) / 2 : (1 - erf) / 2
}

/** Φ⁻¹(p), the standard normal quantile (Acklam's rational approximation, relative error below 1.2e−9). */
export function normalQuantile(p: number): number {
  if (p <= 0) return -Infinity
  if (p >= 1) return Infinity
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239]
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572]
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783]
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416]
  const lo = 0.02425
  if (p < lo) {
    const q = Math.sqrt(-2 * Math.log(p))
    return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
  }
  if (p > 1 - lo) return -normalQuantile(1 - p)
  const q = p - 0.5
  const s = q * q
  return ((((((a[0] * s + a[1]) * s + a[2]) * s + a[3]) * s + a[4]) * s + a[5]) * q) / (((((b[0] * s + b[1]) * s + b[2]) * s + b[3]) * s + b[4]) * s + 1)
}

/**
 * A distribution of times (or sizes): how to draw one, and what theory knows about it.
 * `cv` is the coefficient of variation, standard deviation ÷ mean: 0 for a fixed time, 1 for exponential.
 */
export interface Dist {
  name: string
  mean: number
  cv: number
  sample(r: Rand): number
  /** P(X ≤ x). */
  cdf(x: number): number
  /** The p-quantile (p in (0, 1)): quantile(0.99) is the p99. */
  quantile(p: number): number
}

/** The quantile of a CDF by bisection, for distributions without a closed form (mixtures). */
function invert(cdf: (x: number) => number, p: number, hi: number): number {
  let lo = 0
  while (cdf(hi) < p && hi < 1e15) hi *= 2
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2
    if (cdf(mid) < p) lo = mid
    else hi = mid
  }
  return (lo + hi) / 2
}

export const dist = {
  /** Always exactly `mean`. */
  fixed(mean: number): Dist {
    return { name: "fixed", mean, cv: 0, sample: () => mean, cdf: (x) => (x >= mean ? 1 : 0), quantile: () => mean }
  },

  /** Memoryless: Poisson gaps between arrivals, the M in M/M/1. */
  exponential(mean: number): Dist {
    return {
      name: "exponential",
      mean,
      cv: 1,
      sample: (r) => -mean * Math.log(open(r)),
      cdf: (x) => (x <= 0 ? 0 : 1 - Math.exp(-x / mean)),
      quantile: (p) => -mean * Math.log(1 - p),
    }
  },

  /** Right-skewed with a long tail, the usual shape of real latencies. Parametrised by mean and cv. */
  lognormal(mean: number, cv: number): Dist {
    if (cv <= 0) return dist.fixed(mean)
    const s2 = Math.log(1 + cv * cv)
    const s = Math.sqrt(s2)
    const mu = Math.log(mean) - s2 / 2
    return {
      name: "lognormal",
      mean,
      cv,
      sample: (r) => Math.exp(mu + s * normal(r)),
      cdf: (x) => (x <= 0 ? 0 : normalCdf((Math.log(x) - mu) / s)),
      quantile: (p) => Math.exp(mu + s * normalQuantile(p)),
    }
  },

  /** A mean and a spread: fixed at cv 0, exponential at cv 1, lognormal otherwise. */
  withCv(mean: number, cv: number): Dist {
    if (cv <= 1e-9) return dist.fixed(mean)
    if (Math.abs(cv - 1) < 1e-9) return dist.exponential(mean)
    return dist.lognormal(mean, cv)
  },

  /** Several populations at once: 99% fast requests and 1% that hit a slow path. Weights sum to 1. */
  mixture(parts: { weight: number; dist: Dist }[]): Dist {
    const total = parts.reduce((s, p) => s + p.weight, 0) || 1
    const ws = parts.map((p) => p.weight / total)
    const mean = parts.reduce((s, p, i) => s + ws[i] * p.dist.mean, 0)
    // E[X²] = Σ w (σ² + m²) = Σ w m² (1 + cv²)
    const m2 = parts.reduce((s, p, i) => s + ws[i] * p.dist.mean ** 2 * (1 + p.dist.cv ** 2), 0)
    const cv = mean > 0 ? Math.sqrt(Math.max(0, m2 / mean ** 2 - 1)) : 0
    const cdf = (x: number) => parts.reduce((s, p, i) => s + ws[i] * p.dist.cdf(x), 0)
    return {
      name: "mixture",
      mean,
      cv,
      sample: (r) => {
        let u = r()
        for (let i = 0; i < parts.length - 1; i++) {
          if (u < ws[i]) return parts[i].dist.sample(r)
          u -= ws[i]
        }
        return parts[parts.length - 1].dist.sample(r)
      },
      cdf,
      quantile: (p) => invert(cdf, p, Math.max(mean, 1e-12) * 4),
    }
  },
}

export interface Zipf {
  n: number
  s: number
  /** probs[k − 1] is the share of requests for item k. */
  probs: Float64Array
  share(k: number): number
  topShare(top: number): number
  /** An item number 1..n, drawn by popularity. */
  sample(r: Rand): number
}

/**
 * Zipf popularity over n items: item k (1-based) is asked for in proportion to 1 / k^s.
 * s ≈ 0.8–1.2 fits web caches; s = 0 is uniform. Returns a sampler of item numbers 1..n and the shares.
 */
export function zipf(n: number, s: number): Zipf {
  const probs = new Float64Array(n)
  let total = 0
  for (let k = 0; k < n; k++) total += probs[k] = 1 / (k + 1) ** s
  const cum = new Float64Array(n)
  let acc = 0
  for (let k = 0; k < n; k++) {
    probs[k] /= total
    acc += probs[k]
    cum[k] = acc
  }
  return {
    n,
    s,
    probs,
    /** Share of all requests that go to item k (1-based). */
    share: (k: number) => (k >= 1 && k <= n ? probs[Math.floor(k) - 1] : 0),
    /** Share of all requests that go to the `top` most popular items. */
    topShare: (top: number) => (top <= 0 ? 0 : cum[Math.min(n, Math.floor(top)) - 1]),
    sample(r: Rand): number {
      const u = r()
      let lo = 0
      let hi = n - 1
      while (lo < hi) {
        const mid = (lo + hi) >> 1
        if (cum[mid] < u) lo = mid + 1
        else hi = mid
      }
      return lo + 1
    },
  }
}

/**
 * E[min(X, cap)]: how long a caller waits on average when it gives up at `cap`, i.e. ∫₀^cap P(X > x) dx.
 * With a timeout, threads held = λ · meanCapped(latency, timeout) by Little's law.
 */
export function meanCapped(d: Dist, cap: number, steps = 2000): number {
  if (!(cap > 0)) return 0
  if (!Number.isFinite(cap)) return d.mean
  // Simpson on the survival function; it jumps for fixed times and mixtures, so use plenty of steps
  const h = cap / steps
  let s = 1 - d.cdf(0) + (1 - d.cdf(cap))
  for (let i = 1; i < steps; i++) s += (1 - d.cdf(i * h)) * (i % 2 ? 4 : 2)
  return Math.min(d.mean, (s * h) / 3)
}

// ── hashing ──────────────────────────────────────────────────────────────────

/** murmur3's 32-bit finaliser: every input bit flips about half the output bits. */
function fmix32(h: number): number {
  h ^= h >>> 16
  h = Math.imul(h, 0x85ebca6b)
  h ^= h >>> 13
  h = Math.imul(h, 0xc2b2ae35)
  h ^= h >>> 16
  return h >>> 0
}

/** A well-mixed unsigned 32-bit hash of one or two integers (a key; a node and its replica number). */
export function hash32(a: number, b = 0, seed = 0): number {
  let h = fmix32((seed ^ 0x811c9dc5) >>> 0)
  h = fmix32((h ^ Math.imul(a | 0, 0xcc9e2d51)) >>> 0)
  h = fmix32((h ^ Math.imul((b | 0) + 0x27d4eb2f, 0x1b873593)) >>> 0)
  return h
}

/** The same hash as a position in [0, 1): where a key or a virtual node sits on a hash ring. */
export const hash01 = (a: number, b = 0, seed = 0) => hash32(a, b, seed) / 4294967296

// ── summaries ────────────────────────────────────────────────────────────────

export function mean(xs: ArrayLike<number>): number {
  let s = 0
  for (let i = 0; i < xs.length; i++) s += xs[i]
  return xs.length ? s / xs.length : Number.NaN
}

/** The p-quantile of values already sorted ascending (linear between ranks). */
export function quantileSorted(sorted: ArrayLike<number>, p: number): number {
  const n = sorted.length
  if (!n) return Number.NaN
  const pos = Math.min(n - 1, Math.max(0, p * (n - 1)))
  const i = Math.floor(pos)
  const f = pos - i
  return i + 1 < n ? sorted[i] * (1 - f) + sorted[i + 1] * f : sorted[i]
}

/** Sorted copy as a Float64Array (fast numeric sort). */
export function sorted(xs: ArrayLike<number>): Float64Array {
  return Float64Array.from(xs as ArrayLike<number>).sort()
}

/** Counts in `bins` equal-width bins over [lo, hi); values outside land in the end bins. */
export function histogram(xs: ArrayLike<number>, lo: number, hi: number, bins: number): number[] {
  const out = new Array<number>(bins).fill(0)
  const w = (hi - lo) / bins
  for (let i = 0; i < xs.length; i++) {
    const k = Math.min(bins - 1, Math.max(0, Math.floor((xs[i] - lo) / w)))
    out[k]++
  }
  return out
}
