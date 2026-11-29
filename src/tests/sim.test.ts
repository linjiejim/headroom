/**
 * The simulator agrees with queueing theory, and the theory agrees with known values. Widgets print
 * the two side by side, so either one being wrong would show up in a lesson as a mismatch.
 */
import { describe, expect, it } from "vitest"
import { dist, erlangC, meanInSystem, mg1, mm1, mmc, normalQuantile, rng, separateQueues, simulateQueue, snapshot, zipf } from "@/lab"

const close = (a: number, b: number, rel: number) => expect(Math.abs(a - b) / Math.abs(b), `${a} vs ${b}`).toBeLessThan(rel)

describe("random", () => {
  it("is reproducible from its seed", () => {
    const a = rng(42)
    const b = rng(42)
    const xs = Array.from({ length: 5 }, () => a())
    expect(Array.from({ length: 5 }, () => b())).toEqual(xs)
    expect(xs.every((x) => x >= 0 && x < 1)).toBe(true)
    expect(rng(43)()).not.toBe(xs[0])
  })

  it("draws distributions with the mean and spread they claim", () => {
    for (const d of [dist.exponential(2), dist.lognormal(2, 0.5), dist.lognormal(2, 2), dist.mixture([{ weight: 0.99, dist: dist.fixed(1) }, { weight: 0.01, dist: dist.fixed(51) }])]) {
      const r = rng(3)
      const xs = Array.from({ length: 200_000 }, () => d.sample(r))
      const m = xs.reduce((a, b) => a + b, 0) / xs.length
      const sd = Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / xs.length)
      close(m, d.mean, 0.03)
      close(sd / m, d.cv, d.cv > 1 ? 0.15 : 0.04)
      // quantile and cdf are inverses (where the distribution is continuous)
      if (d.name !== "mixture") for (const p of [0.5, 0.9, 0.99]) close(d.cdf(d.quantile(p)), p, 1e-6)
    }
  })

  it("knows the normal quantiles", () => {
    close(normalQuantile(0.975), 1.959964, 1e-6)
    close(normalQuantile(0.99), 2.326348, 1e-6)
    expect(normalQuantile(0.5)).toBeCloseTo(0, 9)
  })

  it("samples Zipf popularity", () => {
    const z = zipf(1000, 1)
    expect(z.topShare(1000)).toBeCloseTo(1, 9)
    // harmonic numbers: H(10) / H(1000) ≈ 2.929 / 7.485
    close(z.topShare(10), 2.928968 / 7.485471, 1e-5)
    const r = rng(1)
    let top10 = 0
    for (let i = 0; i < 50_000; i++) if (z.sample(r) <= 10) top10++
    close(top10 / 50_000, z.topShare(10), 0.03)
  })
})

describe("queueing theory", () => {
  it("M/M/1 matches the textbook", () => {
    const q = mm1(8, 0.1) // ρ = 0.8
    expect(q.rho).toBeCloseTo(0.8, 12)
    expect(q.W).toBeCloseTo(0.5, 12)
    expect(q.Wq).toBeCloseTo(0.4, 12)
    expect(q.L).toBeCloseTo(4, 12)
    expect(q.quantileW!(0.99)).toBeCloseTo(Math.log(100) / 2, 9)
    expect(mm1(10, 0.1).stable).toBe(false)
    expect(mm1(10, 0.1).W).toBe(Infinity)
  })

  it("Erlang C and M/M/c reduce to M/M/1 with one server", () => {
    expect(erlangC(1, 0.7)).toBeCloseTo(0.7, 12)
    const one = mmc(7, 0.1, 1)
    expect(one.W).toBeCloseTo(mm1(7, 0.1).W, 9)
    expect(one.quantileW!(0.99)).toBeCloseTo(mm1(7, 0.1).quantileW!(0.99), 6)
    // a known value: c = 2, a = 1 → C = 1/3
    expect(erlangC(2, 1)).toBeCloseTo(1 / 3, 12)
  })

  it("Pollaczek–Khinchine: deterministic service waits half as long as exponential", () => {
    expect(mg1(8, 0.1, 0).Wq).toBeCloseTo(mm1(8, 0.1).Wq / 2, 12)
    expect(mg1(8, 0.1, 1).Wq).toBeCloseTo(mm1(8, 0.1).Wq, 12)
  })

  it("pooling beats separate queues", () => {
    expect(mmc(32, 0.1, 4).Wq).toBeLessThan(separateQueues(32, 0.1, 4).Wq / 2)
  })
})

describe("simulator", () => {
  it("M/M/1 at ρ = 0.5 and 0.8 lands on W = s / (1 − ρ)", () => {
    // near ρ = 1 a run needs many requests to settle (busy periods are long): 300 000 is within a few percent
    for (const rho of [0.5, 0.8]) {
      const run = simulateQueue({ lambda: rho / 0.1, service: dist.exponential(0.1), count: 300_000, seed: 2 })
      close(run.stats.meanW, mm1(rho / 0.1, 0.1).W, 0.04)
      close(run.stats.p99, mm1(rho / 0.1, 0.1).quantileW!(0.99), 0.06)
      close(run.stats.utilization[0], rho, 0.02)
    }
  })

  it("M/G/1 follows Pollaczek–Khinchine for fixed and high-variance service", () => {
    for (const cv of [0, 2]) {
      const run = simulateQueue({ lambda: 7, service: dist.withCv(0.1, cv), count: 400_000, seed: 5 })
      close(run.stats.meanWq, mg1(7, 0.1, cv).Wq, 0.08)
    }
  })

  it("M/M/c with a shared queue matches Erlang C; random routing matches separate M/M/1", () => {
    const shared = simulateQueue({ lambda: 32, service: dist.exponential(0.1), servers: 4, routing: "shared", count: 300_000, seed: 2 })
    close(shared.stats.meanW, mmc(32, 0.1, 4).W, 0.04)
    close(shared.stats.waitedShare, mmc(32, 0.1, 4).pWait, 0.05)
    const random = simulateQueue({ lambda: 32, service: dist.exponential(0.1), servers: 4, routing: "random", count: 300_000, seed: 2 })
    close(random.stats.meanW, separateQueues(32, 0.1, 4).W, 0.05)
  })

  it("Little's law holds when L is counted independently", () => {
    const run = simulateQueue({ lambda: 6, service: dist.exponential(0.1), count: 100_000, seed: 9 })
    const L = meanInSystem(run, run.arrive[10_000], run.horizon, 4000)
    close(L, 6 * run.stats.meanW, 0.06)
  })

  it("rejects arrivals past the queue limit and never queues more", () => {
    const run = simulateQueue({ lambda: 15, service: dist.exponential(0.1), capacity: 5, count: 50_000, seed: 1 })
    expect(run.stats.rejected).toBeGreaterThan(0)
    for (let t = 100; t < 2000; t += 37) expect(snapshot(run, t).waiting[0].length).toBeLessThanOrEqual(5)
  })

  it("is reproducible and stable under a change of rate", () => {
    const a = simulateQueue({ lambda: 5, service: dist.exponential(0.1), count: 1000, seed: 4 })
    const b = simulateQueue({ lambda: 5, service: dist.exponential(0.1), count: 1000, seed: 4 })
    expect(Array.from(a.end)).toEqual(Array.from(b.end))
    // doubling λ halves every arrival time: the same pattern, compressed
    const c = simulateQueue({ lambda: 10, service: dist.exponential(0.1), count: 1000, seed: 4 })
    expect(c.arrive[500]).toBeCloseTo(a.arrive[500] / 2, 9)
  })

  it("power of two choices beats random routing", () => {
    const opts = { lambda: 90, service: dist.exponential(0.1), servers: 10, count: 200_000, seed: 3 } as const
    const random = simulateQueue({ ...opts, routing: "random" })
    const two = simulateQueue({ ...opts, routing: "two-choices" })
    expect(two.stats.p99).toBeLessThan(random.stats.p99 / 2)
  })
})
