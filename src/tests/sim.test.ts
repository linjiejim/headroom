/**
 * The simulator agrees with queueing theory, and the theory agrees with known values. Widgets print
 * the two side by side, so either one being wrong would show up in a lesson as a mismatch.
 */
import { describe, expect, it } from "vitest"
import { Outcome, answeredAt, dist, erlangC, fluidQueue, meanCapped, meanInSystem, mg1, mm1, mm1Deadline, mmc, networkStats, normalQuantile, rate, retryDelay, retryTheory, rng, separateQueues, simulateNetwork, simulateQueue, snapshot, timeline, zipf } from "@/lab"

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

describe("traffic that changes over time", () => {
  it("a constant profile is the same run as a constant rate", () => {
    const a = simulateQueue({ lambda: 7, service: dist.exponential(0.1), count: 5000, seed: 4 })
    const b = simulateQueue({ lambda: rate.constant(7), service: dist.exponential(0.1), count: 5000, seed: 4 })
    expect(Array.from(b.arrive)).toEqual(Array.from(a.arrive))
    expect(Array.from(b.end)).toEqual(Array.from(a.end))
  })

  it("thinning follows the curve: arrivals per window match the integral of the rate", () => {
    const p = rate.steps(200, [{ from: 20, to: 30, rate: 900 }, { from: 40, to: 45, rate: 0 }])
    const run = simulateQueue({ lambda: p, service: dist.exponential(0.001), servers: 4, duration: 60, seed: 3 })
    // Poisson: within 4 standard deviations of the expected count, overall and per window
    const within = (got: number, want: number) => expect(Math.abs(got - want), `${got} vs ${want}`).toBeLessThan(4 * Math.sqrt(want) + 1)
    within(run.requests, p.expected(0, 60))
    const tl = timeline(run, 0, 60, 60)
    const count = (a: number, b: number) => tl.firsts.slice(a, b).reduce((x, y) => x + y, 0) * tl.dt
    within(count(20, 30), 9000)
    within(count(0, 20), 4000)
    expect(count(40, 45)).toBe(0)
    expect(run.arrive[run.n - 1]).toBeLessThanOrEqual(60)
    // the exact integral of a piecewise-linear curve
    expect(rate.curve([[0, 0], [10, 100], [20, 100]]).expected(0, 20)).toBeCloseTo(1500, 9)
    expect(rate.of((t) => 2 * t, 20).expected(0, 10)).toBeCloseTo(100, 6)
  })

  it("with max held fixed, raising a burst only adds arrivals", () => {
    const base = { service: dist.exponential(0.01), duration: 30, seed: 8 } as const
    const low = simulateQueue({ ...base, lambda: rate.burst(100, 300, 10, 20, 1000) })
    const high = simulateQueue({ ...base, lambda: rate.burst(100, 600, 10, 20, 1000) })
    const times = new Set(high.arrive)
    expect(high.n).toBeGreaterThan(low.n)
    expect(Array.from(low.arrive).every((t) => times.has(t))).toBe(true)
  })

  it("a long burst builds the backlog the fluid model predicts, then drains it", () => {
    // 8 servers of 10 ms: μ = 800/s. Rates ×10 so the randomness (√((λ+μ)·t) ≈ 450) is about 1% of the backlog.
    const p = rate.burst(6000, 12_000, 20, 30)
    const run = simulateQueue({ lambda: p, service: dist.exponential(0.001), servers: 8, duration: 60, seed: 3 })
    const tl = timeline(run, 0, 60, 60)
    const fluid = fluidQueue(p, 8000, 0, 60, 600)
    // arrivals and departures are each Poisson-ish: the backlog wanders by √(arrivals + departures)
    const sd = (arrivals: number, departures: number) => Math.sqrt(arrivals + departures)
    expect(Math.abs(tl.inSystem[29] - fluid.backlog[300])).toBeLessThan(4 * sd(120_000, 80_000)) // end of the burst: 4000/s × 10 s = 40 000
    expect(Math.abs(tl.inSystem[39] - fluid.backlog[400])).toBeLessThan(4 * sd(180_000, 160_000)) // draining at 2000/s
    expect(fluid.backlog[600]).toBe(0)
    expect(tl.inSystem[59]).toBeLessThan(50)
    // with a limit the fluid model drops the excess instead
    const capped = fluidQueue(p, 8000, 0, 60, 600, 10_000)
    expect(Math.max(...capped.backlog)).toBeCloseTo(10_000, 6)
    expect(capped.dropped[600]).toBeCloseTo(30_000, 3)
  })
})

describe("timeouts", () => {
  it("clients who leave at their deadline: M/M/1 with impatience matches level-crossing theory, also past ρ = 1", () => {
    for (const [lambda, tau] of [[8, 0.5], [8, 0.2], [15, 0.5]]) {
      const run = simulateQueue({ lambda, service: dist.exponential(0.1), timeout: tau, onTimeout: "leave", count: 200_000, seed: 3 })
      const th = mm1Deadline(lambda, 0.1, tau)
      const s = run.stats
      expect(Math.abs(s.abandoned / s.requests - th.abandoned)).toBeLessThan(0.006)
      expect(Math.abs(s.late / s.requests - th.late)).toBeLessThan(0.006)
      expect(Math.abs(s.ok / s.requests - th.ok)).toBeLessThan(0.006)
      expect(Math.abs(s.wasted - th.wasted)).toBeLessThan(0.01)
      close(s.goodput, th.goodput, 0.02)
    }
    // the limits: no deadline is plain M/M/1, a zero deadline turns away anyone who would wait (M/M/1/1)
    expect(mm1Deadline(8, 0.1, 1e6).ok).toBeCloseTo(1, 9)
    expect(mm1Deadline(8, 0.1, 0).abandoned).toBeCloseTo(0.8 / 1.8, 9)
    // far past ρ = 1 the excess leaves (1 − 1/ρ) and half of what is served is late: no overflow on the way
    const over = mm1Deadline(20, 0.1, 30)
    expect(over.abandoned).toBeCloseTo(0.5, 6)
    expect(over.goodput).toBeCloseTo(5, 4)
  })

  it("a server that never finds out: below ρ = 1 the timeouts are the response-time tail", () => {
    const run = simulateQueue({ lambda: 8, service: dist.exponential(0.1), timeout: 0.5, count: 200_000, seed: 3 })
    expect(run.stats.abandoned).toBe(0)
    // M/M/1 response time is exponential at μ − λ: P(W > τ) = e^(−(μ − λ)τ)
    const tail = Math.exp(-(10 - 8) * 0.5)
    expect(mm1(8, 0.1).quantileW!(1 - tail)).toBeCloseTo(0.5, 9)
    expect(Math.abs(run.stats.timedOut / run.stats.requests - tail)).toBeLessThan(0.01)
  })

  it("past ρ = 1 a server that keeps serving does nothing but wasted work", () => {
    const run = simulateQueue({ lambda: 12, service: dist.exponential(0.1), timeout: 1, count: 20_000, seed: 3 })
    expect(run.stats.ok).toBe(0)
    expect(run.stats.goodput).toBe(0)
    expect(run.stats.wasted).toBe(1)
    expect(run.stats.utilization[0]).toBeCloseTo(1, 2)
  })

  it("every attempt has one outcome, and the timeline adds up", () => {
    const run = simulateQueue({ lambda: rate.burst(30, 80, 100, 160), service: dist.exponential(0.02), servers: 2, routing: "least", capacity: 40, timeout: 0.3, onTimeout: "leave", duration: 300, seed: 5 })
    const s = summaryOver(run)
    expect(s.ok + s.rejected + s.abandoned + s.late + s.error).toBe(run.n)
    for (let i = 0; i < run.n; i++) {
      const o = run.outcome[i]
      if (o === Outcome.ok) expect(run.end[i] - run.arrive[i]).toBeLessThanOrEqual(0.3)
      if (o === Outcome.abandoned) {
        expect(run.end[i]).toBeCloseTo(run.arrive[i] + 0.3, 12)
        expect(answeredAt(run, i)).toBe(run.end[i])
      }
    }
    const tl = timeline(run, 0, 400, 400)
    const sum = (col: Float64Array) => col.reduce((a, b) => a + b, 0) * tl.dt
    expect(sum(tl.firsts)).toBeCloseTo(run.n, 6)
    expect(sum(tl.ok) + sum(tl.timedOut) + sum(tl.rejected) + sum(tl.errors)).toBeCloseTo(run.n, 6)
    // in-system from the timeline agrees with an independent count
    for (const b of [99, 130, 159, 200]) expect(tl.inSystem[b]).toBe(snapshot(run, tl.t[b] + tl.dt - 1e-9, false, run.n).inSystem)
  })

  it("threads held with a timeout: E[min(X, τ)]", () => {
    close(meanCapped(dist.exponential(0.1), 0.2), 0.1 * (1 - Math.exp(-2)), 1e-6)
    expect(meanCapped(dist.fixed(0.1), 0.05)).toBeCloseTo(0.05, 6)
    expect(meanCapped(dist.lognormal(0.1, 1), Infinity)).toBe(0.1)
  })
})

function summaryOver(run: ReturnType<typeof simulateQueue>) {
  const c = { ok: 0, rejected: 0, abandoned: 0, late: 0, error: 0 }
  for (let i = 0; i < run.n; i++) {
    const o = run.outcome[i]
    if (o === Outcome.ok) c.ok++
    else if (o === Outcome.rejected) c.rejected++
    else if (o === Outcome.abandoned) c.abandoned++
    else if (o === Outcome.late) c.late++
    else c.error++
  }
  return c
}

describe("retries", () => {
  it("independent failures: attempts per request are 1 + p + … + p^r, and p^(r+1) still fail", () => {
    for (const [p, r] of [[0.3, 3], [0.5, 1]]) {
      const run = simulateQueue({ lambda: 100, service: dist.exponential(0.001), errorRate: () => p, retry: { max: r, base: 0.01 }, count: 100_000, seed: 3 })
      const th = retryTheory(p, r)
      close(run.stats.amplification, th.attempts, 0.01)
      expect(Math.abs(1 - run.stats.success - th.failure)).toBeLessThan(0.004)
    }
    expect(retryTheory(1, 3).attempts).toBe(4)
    expect(retryTheory(0, 3).attempts).toBe(1)
  })

  it("a retry budget caps the extra load at its share of first attempts", () => {
    const run = simulateQueue({ lambda: 100, service: dist.exponential(0.001), errorRate: () => 0.6, retry: { max: 3, base: 0.01, budget: 0.1 }, count: 100_000, seed: 3 })
    expect(run.stats.amplification).toBeLessThanOrEqual(1.1 + 10 / run.stats.requests)
    close(run.stats.amplification, retryTheory(0.6, 3, 0.1).attempts, 0.005)
    expect(run.denied).toBeGreaterThan(0)
  })

  it("each retry waits its backoff after the client found out, and jitter spreads it", () => {
    const policy = { max: 4, base: 0.1, factor: 2, cap: 0.5 }
    expect([1, 2, 3, 4].map((k) => retryDelay(policy, k))).toEqual([0.1, 0.2, 0.4, 0.5])
    for (const jitter of ["none", "full", "equal"] as const) {
      const run = simulateQueue({ lambda: 50, service: dist.fixed(0.001), errorCost: 0.5, errorRate: () => 0.5, retry: { ...policy, jitter }, servers: 50, routing: "random", count: 20_000, seed: 2 })
      // find each attempt's predecessor and measure the gap
      const last = new Map<number, number>()
      const gaps: number[][] = [[], [], [], [], []]
      for (let i = 0; i < run.n; i++) {
        const r = run.request[i]
        const prev = last.get(r)
        if (prev !== undefined) {
          expect(run.attempt[i]).toBe(run.attempt[prev] + 1)
          expect(run.outcome[prev]).not.toBe(Outcome.ok)
          gaps[run.attempt[i]].push(run.arrive[i] - answeredAt(run, prev))
        } else expect(run.attempt[i]).toBe(0)
        last.set(r, i)
        expect(run.attempt[i]).toBeLessThanOrEqual(4)
      }
      for (let k = 1; k <= 4; k++) {
        const d = retryDelay(policy, k)
        const m = gaps[k].reduce((a, b) => a + b, 0) / gaps[k].length
        const want = jitter === "none" ? d : jitter === "full" ? d / 2 : (3 * d) / 4
        close(m, want, jitter === "none" ? 1e-9 : 0.08)
        for (const g of gaps[k]) expect(g).toBeLessThanOrEqual(d + 1e-12)
      }
    }
  })

  it("timeouts feed retries: a server that keeps serving after the client left gets more than 1 + r times the load", () => {
    // ρ = 0.95 with a timeout near the p90 of response time: retries push it over 1 and it stays there
    const calm = simulateQueue({ lambda: 9.5, service: dist.exponential(0.1), timeout: 1, count: 30_000, seed: 6 })
    const storm = simulateQueue({ lambda: 9.5, service: dist.exponential(0.1), timeout: 1, retry: { max: 2 }, count: 30_000, seed: 6 })
    expect(storm.stats.amplification).toBeGreaterThan(2)
    expect(storm.stats.success).toBeLessThan(calm.stats.ok / calm.stats.requests)
    expect(storm.stats.wasted).toBeGreaterThan(0.9)
  })
})

describe("servers coming and going", () => {
  it("a server that is off starts nothing, and a schedule that keeps all of them on changes nothing", () => {
    const steps = [
      { at: 0, count: 2 },
      { at: 50, count: 6 },
      { at: 120, count: 3 },
    ]
    const run = simulateQueue({ lambda: 30, service: dist.exponential(0.1), servers: 6, online: steps, count: 6000, seed: 3 })
    const countAt = (t: number) => steps.filter((s) => s.at <= t).pop()!.count
    for (let i = 0; i < run.n; i++) if (run.server[i] >= 0) expect(run.server[i]).toBeLessThan(countAt(run.start[i]))
    const plain = simulateQueue({ lambda: 30, service: dist.exponential(0.1), servers: 4, count: 3000, seed: 3 })
    const allOn = simulateQueue({ lambda: 30, service: dist.exponential(0.1), servers: 4, online: [{ at: 0, count: 4 }], count: 3000, seed: 3 })
    expect(Array.from(allOn.end)).toEqual(Array.from(plain.end))
  })

  it("too few servers for a while builds the backlog the fluid model predicts with the same capacity curve", () => {
    // 6000 a second on servers of 1 ms: 8 servers keep up, 4 for ten seconds fall behind by 2000 a second
    const steps = [
      { at: 0, count: 8 },
      { at: 20, count: 4 },
      { at: 30, count: 8 },
    ]
    const run = simulateQueue({ lambda: rate.constant(6000), service: dist.exponential(0.001), servers: 8, online: steps, duration: 45, seed: 2 })
    const tl = timeline(run, 0, 45, 45)
    const mu = (t: number) => steps.filter((s) => s.at <= t).pop()!.count * 1000
    const fluid = fluidQueue(rate.constant(6000), mu, 0, 45, 450)
    expect(fluid.backlog[300]).toBeCloseTo(20_000, 3)
    expect(Math.abs(tl.inSystem[29] - 4 - fluid.backlog[300])).toBeLessThan(4 * Math.sqrt(60_000 + 40_000))
    expect(tl.inSystem[44]).toBeLessThan(30)
  })
})

describe("network", () => {
  it("a feed-forward network of M/M/c stations with random routing has the Jackson mean: the stations' means added up", () => {
    // app servers, then a cache for every request, then one of two databases for 30 % of them
    const lambda = 400
    const run = simulateNetwork({
      lambda,
      stations: [
        { servers: 4, service: dist.exponential(0.008) },
        { servers: 1, service: dist.exponential(0.001) },
        { servers: 2, service: dist.exponential(0.01) },
        { servers: 2, service: dist.exponential(0.01) },
      ],
      route: (r) => (r() < 0.3 ? { path: [0, 1, r() < 0.5 ? 2 : 3] } : { path: [0, 1] }),
      count: 80_000,
      seed: 3,
    })
    const W = mmc(lambda, 0.008, 4).W + mm1(lambda, 0.001).W + 0.3 * mmc(lambda * 0.15, 0.01, 2).W
    close(networkStats(run).meanW, W, 0.04)
    close(run.stations[0].utilization, (lambda * 0.008) / 4, 0.03)
    close(run.stations[2].visits / run.n, 0.15, 0.05)
  })
})
