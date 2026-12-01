import { rng, simulateNet, type Protocol } from "@/lab"

/*
 * A leader that stops for a while and comes back, the model behind LeaseLab. On the replicas kernel:
 *   node 0  the lock service (think etcd or ZooKeeper: itself a majority-backed cluster, drawn as one box);
 *   node 1  A, the leader at the start;
 *   node 2  B, a standby that asks for the lease once a second;
 *   node 3  the storage both of them write to.
 * The lock service grants a lease of length L to whoever asks while nobody holds an unexpired one, with a token that
 * goes up by one each time the holder changes. A renews every L/3. Every second A does a piece of work: it checks it
 * is still the leader, works for WORK seconds, then writes. Then A stops for G seconds (a stop-the-world GC, a frozen
 * VM): nothing runs, its clock keeps going.
 *
 *   心跳（不查租约）: A never asks itself whether it is still the leader. When it wakes up it carries on writing.
 *   租约: A checks its lease (by its own clock) before each piece of work. A pause that lands between the check and the
 *        write still lets one write through: A checked, slept, and writes without looking again.
 *   租约 + 防护令牌: every write carries the token; the storage refuses a token lower than one it has seen.
 *
 * A write from A that the storage accepts after it has taken one from B is a split-brain write: two leaders writing
 * in turn. Theory, with the pause starting at a uniform moment: the lock service last granted u ~ U(0, L/3) before the
 * pause, so the lease runs out L − u into it; B, asking once a second, gets it v ~ U(0, 1) after that and writes WORK
 * later. Without a lease A goes on writing once it wakes, so that happens iff G > L − u + v. With a lease only the
 * write A had already decided on goes out: it must land after B's first, G > L − u + v + WORK, and the pause must have
 * fallen between a check and its write (WORK of every second). With fencing tokens the storage has seen B's higher
 * token by then: never.
 */

export type Guard = "none" | "lease" | "fencing"

export const WORK = 0.3
const HOP = 0.0005
const POLL = 1

type Msg = { t: "acquire" } | { t: "grant"; token: number; ok: boolean; sent: number } | { t: "write"; token: number }

interface Node {
  // lock service
  holder: number
  expires: number
  token: number
  // A and B
  leader: boolean
  myToken: number
  validUntil: number
  asked: number
  // storage
  highest: number
}

export interface LeaseWrite {
  at: number
  by: 1 | 2
  token: number
  accepted: boolean
}

export interface LeaseRun {
  guard: Guard
  lease: number
  pause: number
  pauseAt: number
  /** When B was granted the lease (NaN: never, within the run). */
  bGranted: number
  /** A's lease as A sees it: [granted, valid until] spans. */
  aLease: [number, number][]
  writes: LeaseWrite[]
  /** A's writes the storage took after it had already taken one from B: two leaders writing in turn. */
  stale: number
  /** A's writes the storage turned away. */
  refused: number
  until: number
}

function protocol(guard: Guard, lease: number, log: { writes: LeaseWrite[]; grants: { t: number; to: number; token: number }[] }): Protocol<Node, Msg> {
  return {
    init(ctx) {
      const s: Node = { holder: -1, expires: -Infinity, token: 0, leader: false, myToken: 0, validUntil: -Infinity, asked: 0, highest: 0 }
      if (ctx.id === 1) {
        ctx.send(0, { t: "acquire" })
        s.asked = ctx.clock
        ctx.after(1, "work")
      }
      // B asks once a second, starting at a random point of the second
      if (ctx.id === 2) ctx.after(POLL * ctx.rand(), "poll")
      return s
    },
    receive(s, from, m, ctx) {
      if (ctx.id === 0 && m.t === "acquire") {
        const free = s.holder === from || ctx.now >= s.expires
        if (free) {
          if (s.holder !== from) {
            s.token++
            log.grants.push({ t: ctx.now, to: from, token: s.token })
          }
          s.holder = from
          s.expires = ctx.now + lease
        }
        ctx.send(from, { t: "grant", token: s.token, ok: free, sent: 0 })
      } else if (m.t === "grant") {
        if (m.ok) {
          const fresh = !s.leader
          s.leader = true
          s.myToken = m.token
          // the lease is counted from when it was asked for, on this node's clock: it can only end early, never late
          s.validUntil = s.asked + lease
          if (ctx.id === 1) ctx.note("lease", [ctx.now, s.validUntil])
          ctx.after(lease / 3, "renew")
          // B, just promoted, starts working at once: its first write lands WORK later
          if (ctx.id === 2 && fresh) ctx.after(0, "work")
        } else if (guard !== "none") s.leader = false
      } else if (ctx.id === 3 && m.t === "write") {
        const accepted = guard !== "fencing" || m.token >= s.highest
        if (accepted) s.highest = Math.max(s.highest, m.token)
        log.writes.push({ at: ctx.now, by: from as 1 | 2, token: m.token, accepted })
      }
    },
    timer(s, name, ctx) {
      if (name === "poll") {
        if (!s.leader) {
          s.asked = ctx.clock
          ctx.send(0, { t: "acquire" })
          ctx.after(POLL, "poll")
        }
      } else if (name === "renew") {
        if (!s.leader) return
        s.asked = ctx.clock
        ctx.send(0, { t: "acquire" })
      } else if (name === "work") {
        ctx.after(1, "work")
        if (!s.leader) return
        if (guard !== "none" && ctx.clock >= s.validUntil) {
          s.leader = false
          return
        }
        ctx.after(WORK, "write")
      } else if (name === "write") {
        if (s.leader) ctx.send(3, { t: "write", token: s.myToken })
      }
    },
  }
}

/** One pause of A for `pause` seconds starting at `pauseAt`. */
export function simulateLease(guard: Guard, lease: number, pause: number, pauseAt: number, seed = 1): LeaseRun {
  const until = pauseAt + pause + 3
  const log = { writes: [] as LeaseWrite[], grants: [] as { t: number; to: number; token: number }[] }
  const run = simulateNet(protocol(guard, lease, log), {
    n: 4,
    delay: HOP,
    until,
    seed,
    faults: [{ kind: "pause", node: 1, from: pauseAt, to: pauseAt + pause }],
  })
  const bGrant = log.grants.find((g) => g.to === 2)
  const bGranted = bGrant ? bGrant.t : Number.NaN
  const aLease = run.notes.filter((x) => x.node === 1 && x.kind === "lease").map((x) => x.data as [number, number])
  const fromA = log.writes.filter((w) => w.by === 1)
  const bFirst = log.writes.find((w) => w.by === 2 && w.accepted)?.at ?? Infinity
  const stale = fromA.filter((w) => w.accepted && w.at > bFirst).length
  const refused = fromA.filter((w) => !w.accepted).length
  return { guard, lease, pause, pauseAt, bGranted, aLease, writes: log.writes, stale, refused, until }
}

/** Many pauses at uniform moments: the share after which A got a write in behind B's back, and how many were refused. */
export function leaseOdds(guard: Guard, lease: number, pause: number, trials = 300, seed = 13) {
  const r = rng(seed)
  let bad = 0
  let refused = 0
  for (let k = 0; k < trials; k++) {
    // a uniform moment within a few renew periods and work cycles, after A has settled in
    const at = 3 + r() * Math.max(3, lease)
    const run = simulateLease(guard, lease, pause, at, seed + k)
    if (run.stale > 0) bad++
    if (run.refused > 0) refused++
  }
  return { share: bad / trials, refusedShare: refused / trials }
}

export function leaseTheory(guard: Guard, lease: number, pause: number) {
  if (guard === "fencing") return 0
  // without a lease A keeps writing once it wakes, so B merely having taken over is enough: P(G > L − u + v);
  // with one, only the write A had already decided on goes out, and it must land after B's first: P(G > L − u + v + WORK)
  const extra = guard === "lease" ? WORK : 0
  const n = 120
  let hit = 0
  for (let i = 0; i < n; i++) {
    const u = ((i + 0.5) / n) * (lease / 3)
    for (let j = 0; j < n; j++) {
      const v = ((j + 0.5) / n) * POLL
      if (pause > lease - u + v + extra) hit++
    }
  }
  const p = hit / (n * n)
  return guard === "lease" ? p * WORK : p
}
