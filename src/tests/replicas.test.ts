/**
 * The replicas kernel (src/lab/replicas.ts) and the models the replication and consensus lessons build on it.
 * Each model's simulation is checked against the theory its lesson quotes.
 */
import { describe, expect, it } from "vitest"
import { atLeast, choose, clockAt, dist, linkUp, majority, messagesAt, orderStatMean, pauseAt, rng, simulateNet, upAt, type Protocol } from "@/lab"
import { replicationTheory, simulateReplication } from "@/widgets/replication/leader"
import { simulateQuorum, staleTheory, latencyTheory } from "@/widgets/replication/quorum"
import { consistencyTheory, measure, simulateHistory, violates } from "@/widgets/replication/consistency"
import { capTheory, simulateCap } from "@/widgets/replication/cap"

/** Every node pings every other once at start; records what arrived and when. */
const ping: Protocol<{ got: [number, number][] }, string> = {
  init: (ctx) => {
    ctx.broadcast("hi")
    return { got: [] }
  },
  receive: (s, from, _m, ctx) => {
    s.got.push([from, ctx.now])
  },
}

describe("network kernel", () => {
  it("delivers after the delay, in time order, deterministically", () => {
    const a = simulateNet(ping, { n: 3, delay: dist.exponential(0.01), until: 1, seed: 4 })
    const b = simulateNet(ping, { n: 3, delay: dist.exponential(0.01), until: 1, seed: 4 })
    expect(a.messages.length).toBe(6)
    expect(a.messages.map((m) => m.arrive)).toEqual(b.messages.map((m) => m.arrive))
    for (const s of a.states) expect(s.got.length).toBe(2)
    for (const m of a.messages) expect(m.arrive).toBeGreaterThan(m.sent)
  })

  it("drops messages across a cut link and a partition, and keeps them inside a group", () => {
    const cut = simulateNet(ping, { n: 3, delay: 0.01, until: 1, faults: [{ kind: "cut", a: 0, b: 1, from: 0 }] })
    expect(cut.states[0].got.map(([f]) => f)).toEqual([2])
    expect(cut.messages.filter((m) => m.lost).length).toBe(2)
    const part = simulateNet(ping, { n: 5, delay: 0.01, until: 1, faults: [{ kind: "partition", groups: [[0, 1, 2], [3, 4]], from: 0 }] })
    expect(part.states[0].got.map(([f]) => f).sort()).toEqual([1, 2])
    expect(part.states[3].got.map(([f]) => f)).toEqual([4])
    expect(linkUp(part.faults, 0, 3, 0.5)).toBe(false)
    expect(linkUp(part.faults, 0, 2, 0.5)).toBe(true)
  })

  it("loses a message whose link is cut while it is on the way", () => {
    const run = simulateNet(ping, { n: 2, delay: 0.1, until: 1, faults: [{ kind: "cut", a: 0, b: 1, from: 0.05, to: 0.5 }] })
    expect(run.messages.every((m) => m.lost)).toBe(true)
    expect(run.states[1].got).toEqual([])
  })

  it("a crashed node receives nothing, its timers die, and it restarts from `restart`", () => {
    const ticker: Protocol<{ ticks: number; boots: number }, never> = {
      init: (ctx) => {
        ctx.after(0.1, "tick")
        return { ticks: 0, boots: 1 }
      },
      timer: (s, _n, ctx) => {
        s.ticks++
        ctx.after(0.1, "tick")
      },
      restart: (s, ctx) => {
        ctx.after(0.1, "tick")
        return { ticks: s.ticks, boots: s.boots + 1 }
      },
    }
    const run = simulateNet(ticker, { n: 1, delay: 0, until: 1.001, faults: [{ kind: "crash", node: 0, from: 0.35, to: 0.75 }] })
    // ticks at 0.1, 0.2, 0.3, then down; back at 0.75 → 0.85, 0.95
    expect(run.states[0].ticks).toBe(5)
    expect(run.states[0].boots).toBe(2)
    expect(upAt(run.faults, 0, 0.5)).toBe(false)
    expect(run.notes.map((x) => x.kind)).toEqual(["crash", "restart"])
  })

  it("a paused node handles everything late, in order, and its clock kept going", () => {
    const log: Protocol<{ seen: [string, number, number][] }, string> = {
      init: (ctx) => {
        if (ctx.id === 0) {
          ctx.send(1, "a")
          ctx.send(1, "b")
        }
        return { seen: [] }
      },
      receive: (s, _f, m, ctx) => {
        s.seen.push([m, ctx.now, ctx.clock])
      },
    }
    const run = simulateNet(log, { n: 2, delay: 0.01, until: 2, faults: [{ kind: "pause", node: 1, from: 0, to: 1 }], clocks: [{}, { offset: 5 }] })
    expect(run.states[1].seen.map(([m]) => m)).toEqual(["a", "b"])
    expect(run.states[1].seen[0][1]).toBe(1)
    expect(run.states[1].seen[0][2]).toBe(6)
    expect(pauseAt(run.faults, 1, 0.5)).toBeTruthy()
  })

  it("timers run on the node's own clock: a fast clock fires early", () => {
    const once: Protocol<{ at: number }, never> = {
      init: (ctx) => {
        ctx.after(1, "t")
        return { at: Number.NaN }
      },
      timer: (s, _n, ctx) => {
        s.at = ctx.now
      },
    }
    const run = simulateNet(once, { n: 2, delay: 0, until: 2, clocks: [{}, { drift: 0.25 }] })
    expect(run.states[0].at).toBeCloseTo(1, 9)
    expect(run.states[1].at).toBeCloseTo(0.8, 9)
    expect(clockAt(run.clocks, 1, 0.8)).toBeCloseTo(1, 9)
  })

  it("reads back the messages in flight at any moment", () => {
    const run = simulateNet(ping, { n: 3, delay: 0.1, until: 1 })
    expect(messagesAt(run, 0.05).length).toBe(6)
    expect(messagesAt(run, 0.05)[0].p).toBeCloseTo(0.5, 9)
    expect(messagesAt(run, 0.15).length).toBe(0)
  })
})

describe("shared theory", () => {
  it("order statistics match Monte Carlo", () => {
    const d = dist.lognormal(1, 0.8)
    const r = rng(2)
    const k = 2
    const n = 5
    let s = 0
    const N = 100_000
    for (let i = 0; i < N; i++) {
      const xs = Array.from({ length: n }, () => d.sample(r)).sort((a, b) => a - b)
      s += xs[k - 1]
    }
    expect(orderStatMean(d, k, n)).toBeCloseTo(s / N, 2)
  })

  it("counts", () => {
    expect(choose(5, 2)).toBe(10)
    expect(majority(5)).toBe(3)
    expect(majority(4)).toBe(3)
    expect(atLeast(3, 2, 0.5)).toBeCloseTo(0.5, 12)
  })
})

describe("leader-follower replication", () => {
  it("async loses about λ · E[fastest follower's delay] acknowledged writes", () => {
    const run = simulateReplication("async", 100, 0.05, false, 1)
    const th = replicationTheory("async", 100, 0.05)
    expect(th.lost).toBeCloseTo(3.69, 1)
    expect(run.meanLost).toBeGreaterThan(th.lost * 0.9)
    expect(run.meanLost).toBeLessThan(th.lost * 1.1)
    expect(run.meanAck).toBe(0)
  })

  it("semi-sync and sync never lose an acknowledged write; they wait for the fastest / slowest follower", () => {
    for (const mode of ["semi", "sync"] as const) {
      const run = simulateReplication(mode, 100, 0.05, false, 1)
      const th = replicationTheory(mode, 100, 0.05)
      expect(run.meanLost).toBe(0)
      expect(run.meanAck / th.wait).toBeGreaterThan(0.97)
      expect(run.meanAck / th.wait).toBeLessThan(1.03)
    }
  })

  it("sync with a follower down acknowledges nothing", () => {
    const run = simulateReplication("sync", 100, 0.05, true, 1)
    expect(run.ackedShare).toBe(0)
    expect(replicationTheory("sync", 100, 0.05, true).writable).toBe(false)
  })
})

describe("quorums", () => {
  it("R + W > N never reads stale; below it the Monte Carlo matches the exact formula", () => {
    expect(staleTheory({ n: 3, w: 2, r: 2, down: 0 }, 0)).toBe(0)
    expect(simulateQuorum({ n: 3, w: 2, r: 2, down: 0 }, 0).stale).toBe(0)
    for (const q of [
      { n: 3, w: 1, r: 1, down: 0 },
      { n: 5, w: 2, r: 2, down: 0 },
      { n: 5, w: 3, r: 1, down: 1 },
    ]) {
      for (const d of [0, 0.002]) {
        const sim = simulateQuorum(q, d, 20_000, 4).stale
        expect(Math.abs(sim - staleTheory(q, d))).toBeLessThan(0.015)
      }
    }
  })

  it("with fewer live replicas than W, writes are impossible", () => {
    const q = { n: 3, w: 2, r: 2, down: 2 }
    expect(Number.isNaN(staleTheory(q, 0))).toBe(true)
    expect(latencyTheory(q).write).toBe(Infinity)
  })

  it("waiting for more acknowledgements is slower", () => {
    const a = latencyTheory({ n: 5, w: 1, r: 1, down: 0 }).write
    const b = latencyTheory({ n: 5, w: 3, r: 1, down: 0 }).write
    const c = latencyTheory({ n: 5, w: 5, r: 1, down: 0 }).write
    expect(a).toBeLessThan(b)
    expect(b).toBeLessThan(c)
  })
})

describe("consistency models", () => {
  it("violation shares and enforced latencies match the closed forms", () => {
    for (const lag of [0.03, 0.1]) {
      for (const model of ["linear", "ryw", "monotonic"] as const) {
        const free = measure(simulateHistory(lag, model, false, 2000), model)
        const paid = measure(simulateHistory(lag, model, true, 2000), model)
        const th = consistencyTheory(model, lag)
        expect(Math.abs(free.share - th.share)).toBeLessThan(model === "monotonic" ? 0.004 : 0.015)
        expect(paid.share).toBeLessThan(0.003)
        expect(Math.abs(paid.latency - th.latency) / th.latency).toBeLessThan(0.05)
      }
    }
  })

  it("read-your-writes says nothing about B; linearizability does", () => {
    const h = simulateHistory(0.1, "ryw", true, 500)
    expect(h.reads.filter((r) => r.who === "A").every((r) => !violates(r, "ryw"))).toBe(true)
    expect(h.reads.some((r) => r.who === "B" && violates(r, "linear"))).toBe(true)
  })
})

describe("CAP", () => {
  it("refusing: the minority room's writes fail for the whole cut; answering: none fail but keys diverge", () => {
    const cp = simulateCap("cp", 30, 0.03, 1000)
    const ap = simulateCap("ap", 30, 0.03, 1000)
    const th = capTheory("cp", 30, 0.03, 1000)
    expect(Math.abs(cp.errors - th.errors) / th.errors).toBeLessThan(0.1)
    expect(cp.conflicts).toBe(0)
    expect(ap.errors).toBe(0)
    const tha = capTheory("ap", 30, 0.03, 1000)
    expect(Math.abs(ap.conflicts - tha.conflicts) / tha.conflicts).toBeLessThan(0.15)
  })

  it("in normal times the minority room pays a cross-room round trip per write", () => {
    const cp = simulateCap("cp", 5, 0.03, 1000)
    expect(cp.latencyB).toBeCloseTo(0.03, 4)
    expect(cp.latencyA).toBeCloseTo(0.001, 4)
  })
})
