export { rng } from "@/lab"

/** P(Binomial(n, p) ≥ ⌈share · n⌉): a window of n calls, each failing with probability p, reaching a failure share. */
export function atLeastShare(n: number, share: number, p: number) {
  const k0 = Math.ceil(share * n - 1e-9)
  let total = 0
  let c = 1
  for (let k = 0; k <= n; k++) {
    if (k > 0) c = (c * (n - k + 1)) / k
    if (k >= k0) total += c * p ** k * (1 - p) ** (n - k)
  }
  return Math.min(1, total)
}
