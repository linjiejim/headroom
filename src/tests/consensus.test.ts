/**
 * The models of the「时间与共识」chapter, all on the replicas kernel: each simulation against the theory its lesson
 * quotes, and the safety properties the lessons rely on.
 */
import { describe, expect, it } from "vitest"
import { clockTheory, simulateClocks } from "@/widgets/consensus/clocks"
import { leaseOdds, leaseTheory, simulateLease } from "@/widgets/consensus/lease"
import { commitsOver, electionTheory, electionTime, firstLeader, simulateRaft, timelines } from "@/widgets/consensus/raft"
import { simulateTxn, txnTheory } from "@/widgets/consensus/txn"

describe("clocks", () => {
  it("last-write-wins on skewed clocks loses ½(1 − e^(−λs/2)) of the writes", () => {
    for (const [skew, lambda] of [
      [0.02, 10],
      [0.2, 10],
    ]) {
      const run = simulateClocks("physical", skew, lambda)
      expect(Math.abs(run.lostShare - clockTheory("physical", skew, lambda))).toBeLessThan(0.012)
    }
  })

  it("Lamport stamps lose only truly simultaneous writes, whatever the skew", () => {
    const run = simulateClocks("lamport", 1, 10)
    expect(run.lostShare).toBeLessThan(0.006)
    // stamps follow real order except for overlapping read-then-write trips
    const kept = run.writes.filter((w) => w.kept)
    let backwards = 0
    for (let i = 1; i < kept.length; i++) if (kept[i].ts < kept[i - 1].ts) backwards++
    expect(backwards).toBe(0)
  })
})

describe("leases", () => {
  it("matches the theory for each guard", () => {
    for (const guard of ["none", "lease", "fencing"] as const) {
      for (const [lease, pause] of [
        [10, 9.5],
        [10, 15],
      ]) {
        const sim = leaseOdds(guard, lease, pause).share
        expect(Math.abs(sim - leaseTheory(guard, lease, pause))).toBeLessThan(0.06)
      }
    }
  })

  it("a pause shorter than ⅔ of the lease never lets B in; fencing refuses A's late write", () => {
    expect(leaseOdds("none", 10, 6).share).toBe(0)
    const run = simulateLease("fencing", 10, 20, 5.05)
    expect(run.stale).toBe(0)
    expect(run.refused).toBeGreaterThan(0)
    const open = simulateLease("none", 10, 20, 5.05)
    expect(open.stale).toBeGreaterThan(0)
  })
})

describe("raft", () => {
  it("elects one leader and commits nearly every command", () => {
    const run = simulateRaft({ until: 2, rate: 100, seed: 3 })
    const lead = firstLeader(run)!
    expect(lead.t).toBeLessThan(0.5)
    const lines = timelines(run)
    const leaders = [0, 1, 2, 3, 4].filter((i) => lines.role(i, 1.9).role === "leader")
    expect(leaders).toEqual([lead.node])
    const committed = commitsOver(run).at(-1)![1]
    expect(committed).toBeGreaterThan(170)
  })

  it("keeps going with 3 of 5, stops with 2, and never commits on the minority side", () => {
    const calm = simulateRaft({ until: 2.3, rate: 100, seed: 3 })
    const L = firstLeader(calm)!.node
    const others = [0, 1, 2, 3, 4].filter((i) => i !== L)
    const crash = (nodes: number[]) => nodes.map((node) => ({ kind: "crash" as const, node, from: 0.7, to: 1.5 }))
    const at = (st: [number, number][], x: number) => st.filter(([t]) => t <= x).pop()![1]
    const two = commitsOver(simulateRaft({ until: 2.3, rate: 100, seed: 3, faults: crash([L, others[0]]) }))
    expect(at(two, 1.5) - at(two, 0.7)).toBeGreaterThan(20)
    const three = commitsOver(simulateRaft({ until: 2.3, rate: 100, seed: 3, faults: crash([L, others[0], others[1]]) }))
    expect(at(three, 1.5) - at(three, 0.72)).toBe(0)
    // the old leader cut off with one follower: its log grows, its commit index doesn't
    const split = simulateRaft({ until: 2.3, rate: 100, seed: 3, faults: [{ kind: "partition", groups: [[L, others[0]], others.slice(1)], from: 0.7, to: 1.5 }] })
    const lines = timelines(split)
    expect(lines.commit(L, 1.49)).toBe(lines.commit(L, 0.72))
    // after the heal every log agrees on what was committed
    const logs = split.states.map((s) => s.log.slice(0, Math.min(...split.states.map((x) => x.commit))).map((e) => e.id).join(","))
    expect(new Set(logs).size).toBe(1)
  })

  it("elections take about the no-split theory with enough randomness, far longer without", () => {
    const wide = electionTime(0.15, 40)
    expect(wide.mean / electionTheory(0.15)).toBeGreaterThan(0.85)
    expect(wide.mean / electionTheory(0.15)).toBeLessThan(1.3)
    expect(electionTime(0, 20).mean).toBeGreaterThan(1)
  })
})

describe("distributed transactions", () => {
  it("2PC holds the lock for about a round trip and three disk writes, or until the coordinator is back", () => {
    for (const crash of ["none", "voted", "half"] as const) {
      const run = simulateTxn("2pc", crash, 10, false, 0.002)
      const lock = run.locks.find((l) => l.node === 2)!
      const held = lock.to - lock.from
      const th = txnTheory("2pc", crash, 10, false, 0.002)
      expect(Math.abs(held - th)).toBeLessThan(0.002)
    }
    expect(simulateTxn("2pc", "none", 10, true, 0.002).outcome).toBe("abort")
    expect(simulateTxn("2pc", "voted", 10, false, 0.002).outcome).toBe("abort")
    expect(simulateTxn("2pc", "half", 10, false, 0.002).outcome).toBe("commit")
  })

  it("a saga never holds a lock longer than a local step, and compensates on failure", () => {
    const ok = simulateTxn("saga", "voted", 10, false, 0.002)
    expect(Math.max(...ok.locks.map((l) => l.to - l.from))).toBeLessThan(0.0011)
    expect(ok.outcome).toBe("commit")
    const failed = simulateTxn("saga", "none", 10, true, 0.002)
    expect(failed.outcome).toBe("abort")
    const shown = failed.shown.find((s) => s.node === 2)!
    expect(Math.abs(shown.to - shown.from - txnTheory("saga", "none", 10, true, 0.002))).toBeLessThan(0.002)
  })
})
