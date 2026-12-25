/**
 * The models behind the storage chapter agree with the formulas the lessons quote.
 */
import { describe, expect, it } from "vitest"
import { buildTree, fillTheory, heightTheory } from "@/widgets/storage/btree"
import { hotTheory, runScene, simulateHotRow, type Level, type SceneId } from "@/widgets/storage/isolation"
import { hashing, hashingTheory } from "@/widgets/storage/hashing"
import { replicaTheory, simulateReplicas } from "@/widgets/storage/replicas"
import { shardTheory, simulateShards } from "@/widgets/storage/sharding"

describe("indexes", () => {
  it("random inserts leave B+ tree pages about ln 2 full, increasing keys fill them; height is about log_(f·fill) N", () => {
    const random = buildTree(100_000, 64, "random")
    const increasing = buildTree(100_000, 64, "increasing")
    expect(Math.abs(random.fill - Math.LN2)).toBeLessThan(0.03)
    expect(increasing.fill).toBeGreaterThan(0.98)
    for (const t of [random, increasing]) {
      const order = t === random ? "random" : "increasing"
      expect(Math.abs(t.height - heightTheory(t.keys, 64, fillTheory(order)))).toBeLessThanOrEqual(1)
      // every level is about f·fill times the one above
      expect(t.levels[t.levels.length - 1]).toBeGreaterThan(t.keys / 64)
    }
  })
})

describe("read replicas", () => {
  it("stale reads are P(lag > δ); a read-primary window and waiting trade them for load and latency", () => {
    for (const route of ["any", "primary", "wait"] as const) {
      const s = { route, lag: 0.5, window: 1 }
      const sim = simulateReplicas(s)
      const th = replicaTheory(s)
      expect(Math.abs(sim.stale - th.stale)).toBeLessThan(0.01)
      expect(Math.abs(sim.primaryReads - th.primaryReads)).toBeLessThan(10)
      expect(Math.abs(sim.meanWait - th.meanWait)).toBeLessThan(0.1 * th.meanWait + 0.005)
    }
  })
})

describe("sharding", () => {
  it("each shard's share is the sum of its keys' Zipf shares; range sharding with time-ordered keys puts the hot end on one shard", () => {
    for (const s of [
      { scheme: "range" as const, heat: "newest" as const, shards: 10, skew: 1 },
      { scheme: "hash" as const, heat: "newest" as const, shards: 32, skew: 1 },
    ]) {
      const sim = simulateShards(s)
      const th = shardTheory(s)
      expect(Math.abs(sim.busiest - th.busiest)).toBeLessThan(0.01)
      expect(Math.abs(sim.touched - th.touched) / th.touched).toBeLessThan(0.05)
    }
    expect(shardTheory({ scheme: "range", heat: "newest", shards: 10, skew: 1 }).busiest).toBeGreaterThan(0.75)
    // one key can't be split: hashing over many shards still leaves its shard above the fair share
    const many = shardTheory({ scheme: "hash", heat: "unrelated", shards: 64, skew: 1 })
    expect(many.busiest).toBeGreaterThan(many.hottestKey)
  })
})

describe("consistent hashing", () => {
  it("mod-N moves N/(N+1); a ring with many virtual nodes moves about 1/(N+1) and spreads load like 1/√v", () => {
    const mod = hashing({ placement: "mod", change: "add", nodes: 10, vnodes: 1 })
    expect(Math.abs(mod.moved - 10 / 11)).toBeLessThan(0.01)
    const ring = hashing({ placement: "ring", change: "add", nodes: 10, vnodes: 200 })
    const th = hashingTheory({ placement: "ring", change: "add", nodes: 10, vnodes: 200 })
    expect(Math.abs(ring.moved - th.moved)).toBeLessThan(0.03)
    expect(ring.spread.cv).toBeLessThan(0.15)
    const one = hashing({ placement: "ring", change: "add", nodes: 10, vnodes: 1 })
    expect(one.spread.cv).toBeGreaterThan(3 * ring.spread.cv)
  })
})

describe("isolation", () => {
  const delays = Array.from({ length: 21 }, (_, i) => i * 5)
  const wrong = (id: SceneId, level: Level) => delays.filter((d) => !runScene(id, level, d).right)

  it("each level lets through exactly what the lesson's table says, and nothing goes wrong once the two don't overlap", () => {
    for (const id of ["report", "lost", "skew"] as const) {
      expect(wrong(id, "rc").length, id).toBeGreaterThan(5)
      expect(wrong(id, "ser"), id).toEqual([])
      for (const level of ["rc", "si", "ser"] as const) expect(wrong(id, level).filter((d) => d > 60)).toEqual([])
    }
    expect(wrong("report", "si")).toEqual([])
    expect(wrong("lost", "si")).toEqual([])
    expect(wrong("skew", "si").length).toBeGreaterThan(5)
  })

  it("a transaction that only reads is never refused; a refused one ends right after one more run", () => {
    for (const level of ["si", "ser"] as const) for (const d of delays) expect(runScene("report", level, d).attempts.filter((a) => a.txn === 0)).toHaveLength(1)
    expect(runScene("lost", "si", 20)).toMatchObject({ right: true, retries: 1, rows: { a: 180 } })
    expect(runScene("skew", "ser", 20)).toMatchObject({ right: true, retries: 1 })
    expect(runScene("lost", "rc", 20).rows.a).toBe(130)
    // the second write waits for the first one's lock, then goes over it all the same
    expect(runScene("lost", "rc", 5).attempts[1].wait).toBeTruthy()
  })

  it("on one hot row, updates are lost at 1 − e^(−λg), retried 1/(1 − λg) times, or wait as an M/D/1", () => {
    for (const [lambda, g] of [[20, 0.02], [36, 0.02], [36, 0.025], [10, 0.01]]) {
      expect(Math.abs(simulateHotRow("rc", lambda, g).lost - hotTheory("rc", lambda, g).lost)).toBeLessThan(0.015)
      const runs = hotTheory("si", lambda, g).runs
      expect(Math.abs(simulateHotRow("si", lambda, g).runs - runs) / runs, `${lambda} × ${g}`).toBeLessThan(0.08)
      const wait = hotTheory("lock", lambda, g).wait
      expect(Math.abs(simulateHotRow("lock", lambda, g).wait - wait) / wait).toBeLessThan(0.12)
    }
  })
})
