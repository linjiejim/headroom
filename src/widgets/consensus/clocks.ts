import { rng, simulateNet, type Protocol } from "@/lab"

/*
 * Last-write-wins on timestamps, the model behind ClockLab. On the replicas kernel: node 0 is the store, nodes 1
 * and 2 are two app servers (A and B) that take a user's writes in turn as a load balancer sends them, a Poisson
 * stream of rate λ split evenly. B's clock is `skew` seconds behind A's. Every hop is HOP (half a millisecond).
 *
 *   物理时间戳: a server stamps the write with its own clock and sends it; the store keeps whichever has the larger
 *   stamp (ties to the higher node id). A later write from B is thrown away whenever A wrote in the `skew` before it:
 *   B's stamp is still smaller. Fraction of all writes silently lost:  ½ · (1 − e^{−λ·skew/2}).
 *
 *   Lamport 时钟: a server first asks the store for the newest stamp, then writes counter = max(own, newest) + 1.
 *   Anything that happened before the read gets a smaller number, whatever the clocks say. What is left are writes
 *   that really were at the same moment: two read-then-write round trips overlapping (reads less than 2·HOP apart),
 *   ordered by node id. Fraction lost ≈ ¼ · (1 − e^{−λ·2·HOP}) (a different server, and the "wrong" one, half each).
 */

export type Stamp = "physical" | "lamport"

export const HOP = 0.0005

type Msg = { t: "read" } | { t: "newest"; ts: number } | { t: "write"; id: number; ts: number }

interface Node {
  /** Store: the stamp of the value it keeps, and who wrote it. */
  ts: number
  by: number
  /** Server: its Lamport counter, and writes waiting for the store's answer. */
  counter: number
  waiting: number[]
}

export interface ClockWrite {
  id: number
  at: number
  /** 1 = A, 2 = B. */
  server: 1 | 2
  /** The stamp it was given (seconds on the server's clock, or a Lamport number). */
  ts: number
  /** Kept by the store (false: an earlier write had a larger stamp, so this one was thrown away). */
  kept: boolean
}

export interface ClockRun {
  stamp: Stamp
  skew: number
  writes: ClockWrite[]
  lostShare: number
}

function protocol(stamp: Stamp, writes: ClockWrite[]): Protocol<Node, Msg, number> {
  const beats = (ts: number, by: number, s: Node) => ts > s.ts || (ts === s.ts && by > s.by)
  return {
    init: () => ({ ts: -Infinity, by: -1, counter: 0, waiting: [] }),
    input(s, id, ctx) {
      if (stamp === "physical") {
        writes[id].ts = ctx.clock
        ctx.send(0, { t: "write", id, ts: ctx.clock })
      } else {
        s.waiting.push(id)
        ctx.send(0, { t: "read" })
      }
    },
    receive(s, from, m, ctx) {
      if (m.t === "read") ctx.send(from, { t: "newest", ts: Number.isFinite(s.ts) ? s.ts : 0 })
      else if (m.t === "newest") {
        const id = s.waiting.shift()!
        s.counter = Math.max(s.counter, m.ts) + 1
        writes[id].ts = s.counter
        ctx.send(0, { t: "write", id, ts: s.counter })
      } else if (m.t === "write") {
        if (beats(m.ts, from, s)) {
          s.ts = m.ts
          s.by = from
          writes[m.id].kept = true
        } else {
          writes[m.id].kept = false
          ctx.note("lost", m.id)
        }
      }
    },
  }
}

export function simulateClocks(stamp: Stamp, skew: number, lambda: number, count = 4000, seed = 8): ClockRun {
  const r = rng(seed)
  const writes: ClockWrite[] = []
  for (let i = 0, t = 1; i < count; i++) {
    t += -Math.log(1 - r()) / lambda
    writes.push({ id: i, at: t, server: r() < 0.5 ? 1 : 2, ts: Number.NaN, kept: false })
  }
  simulateNet(protocol(stamp, writes), {
    n: 3,
    delay: HOP,
    until: writes[writes.length - 1].at + 1,
    seed,
    // A's clock is right; B's is behind by `skew` (an offset, no drift, so it is the same all run)
    clocks: [{}, {}, { offset: -skew }],
    inputs: writes.map((w) => ({ at: w.at, node: w.server, input: w.id })),
  })
  const lost = writes.filter((w) => !w.kept).length
  return { stamp, skew, writes, lostShare: lost / writes.length }
}

export function clockTheory(stamp: Stamp, skew: number, lambda: number) {
  if (stamp === "physical") return 0.5 * (1 - Math.exp((-lambda * skew) / 2))
  return 0.25 * (1 - Math.exp(-lambda * 2 * HOP))
}
