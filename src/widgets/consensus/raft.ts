import { dist, majority, rng, simulateNet, type Fault, type NetRun, type Protocol } from "@/lab"

/*
 * Raft, small: the model behind RaftLab, ElectionLab and the lesson film. On the replicas kernel, n nodes run
 * leader election and log replication as in the Raft paper (Ongaro & Ousterhout, 2014), without membership changes,
 * snapshots or client sessions:
 *
 *   - every node is a follower, a candidate or the leader of a numbered term;
 *   - a follower that hears nothing from a leader for its election timeout (Tmin plus a random part up to `spread`)
 *     starts an election: term + 1, votes for itself, asks everyone;
 *   - a node votes at most once per term, and only for a candidate whose log is at least as up to date as its own;
 *   - a candidate with a majority of votes leads; it sends heartbeats every HEARTBEAT and new entries at once;
 *   - an entry is committed once a majority holds it (and it is from the leader's own term).
 * Term, vote and log survive a crash (they are on disk); role and commit index don't.
 *
 * Client commands arrive at a steady rate at random nodes; a follower that knows the leader forwards them, otherwise
 * the command is dropped. One-way delay is lognormal, mean 10 ms.
 */

export const HEARTBEAT = 0.05
export const T_MIN = 0.15
export const DELAY = dist.lognormal(0.01, 0.3)

export type Role = "follower" | "candidate" | "leader"

type Entry = { term: number; id: number }
type Msg =
  | { t: "vote"; term: number; last: number; lastTerm: number }
  | { t: "voted"; term: number; ok: boolean }
  | { t: "append"; term: number; prev: number; prevTerm: number; entries: Entry[]; commit: number }
  | { t: "appended"; term: number; ok: boolean; match: number }
  | { t: "cmd"; id: number }

export interface RaftNode {
  term: number
  votedFor: number
  role: Role
  log: Entry[]
  commit: number
  votes: number
  leaderId: number
  next: number[]
  match: number[]
}

const lastTerm = (s: RaftNode) => (s.log.length ? s.log[s.log.length - 1].term : 0)

function raft(spread: number): Protocol<RaftNode, Msg, number> {
  const timeout = (r: () => number) => T_MIN + r() * spread
  // (re)start the election countdown, and note when it will run out: the film draws it
  const arm = (ctx: { now: number; rand(): number; after(s: number, n: string): void; note(k: string, d?: unknown): void }) => {
    const d = timeout(ctx.rand)
    ctx.after(d, "elect")
    ctx.note("deadline", ctx.now + d)
  }
  const step = (s: RaftNode, term: number, ctx: { note(k: string, d?: unknown): void }) => {
    if (term > s.term) {
      s.term = term
      s.votedFor = -1
      s.role = "follower"
      ctx.note("role", { role: "follower", term })
    }
  }
  const sendAppend = (s: RaftNode, to: number, ctx: Parameters<NonNullable<Protocol<RaftNode, Msg, number>["timer"]>>[2]) => {
    const prev = s.next[to] - 1
    ctx.send(to, { t: "append", term: s.term, prev, prevTerm: prev > 0 ? s.log[prev - 1].term : 0, entries: s.log.slice(prev, prev + 30), commit: s.commit })
  }
  return {
    init(ctx) {
      arm(ctx)
      return { term: 0, votedFor: -1, role: "follower", log: [], commit: 0, votes: 0, leaderId: -1, next: [], match: [] }
    },
    restart(s, ctx) {
      arm(ctx)
      ctx.note("role", { role: "follower", term: s.term })
      return { term: s.term, votedFor: s.votedFor, role: "follower", log: s.log, commit: 0, votes: 0, leaderId: -1, next: [], match: [] }
    },
    timer(s, name, ctx) {
      if (name === "elect" && s.role !== "leader") {
        s.term++
        s.role = "candidate"
        s.votedFor = ctx.id
        s.votes = 1
        s.leaderId = -1
        ctx.note("role", { role: "candidate", term: s.term })
        ctx.broadcast({ t: "vote", term: s.term, last: s.log.length, lastTerm: lastTerm(s) })
        arm(ctx)
      } else if (name === "beat" && s.role === "leader") {
        for (let to = 0; to < ctx.n; to++) if (to !== ctx.id) sendAppend(s, to, ctx)
        ctx.after(HEARTBEAT, "beat")
      }
    },
    input(s, id, ctx) {
      if (s.role === "leader") {
        s.log.push({ term: s.term, id })
        ctx.note("len", s.log.length)
        s.match[ctx.id] = s.log.length
        for (let to = 0; to < ctx.n; to++) if (to !== ctx.id) sendAppend(s, to, ctx)
      } else if (s.leaderId >= 0) ctx.send(s.leaderId, { t: "cmd", id })
      else ctx.note("dropped", id)
    },
    receive(s, from, m, ctx) {
      if (m.t === "cmd") {
        if (s.role === "leader") {
          s.log.push({ term: s.term, id: m.id })
          ctx.note("len", s.log.length)
          s.match[ctx.id] = s.log.length
          for (let to = 0; to < ctx.n; to++) if (to !== ctx.id) sendAppend(s, to, ctx)
        } else ctx.note("dropped", m.id)
        return
      }
      step(s, m.term, ctx)
      if (m.t === "vote") {
        const upToDate = m.lastTerm > lastTerm(s) || (m.lastTerm === lastTerm(s) && m.last >= s.log.length)
        const ok = m.term === s.term && (s.votedFor === -1 || s.votedFor === from) && upToDate
        if (ok) {
          s.votedFor = from
          arm(ctx)
        }
        ctx.send(from, { t: "voted", term: s.term, ok })
      } else if (m.t === "voted") {
        if (s.role !== "candidate" || m.term !== s.term || !m.ok) return
        s.votes++
        if (s.votes >= majority(ctx.n)) {
          s.role = "leader"
          s.leaderId = ctx.id
          s.next = Array.from({ length: ctx.n }, () => s.log.length + 1)
          s.match = Array.from({ length: ctx.n }, (_, i) => (i === ctx.id ? s.log.length : 0))
          ctx.cancel("elect")
          ctx.note("role", { role: "leader", term: s.term })
          for (let to = 0; to < ctx.n; to++) if (to !== ctx.id) sendAppend(s, to, ctx)
          ctx.after(HEARTBEAT, "beat")
        }
      } else if (m.t === "append") {
        if (m.term < s.term) {
          ctx.send(from, { t: "appended", term: s.term, ok: false, match: 0 })
          return
        }
        if (s.role !== "follower") ctx.note("role", { role: "follower", term: s.term })
        s.role = "follower"
        s.leaderId = from
        arm(ctx)
        if (m.prev > s.log.length || (m.prev > 0 && s.log[m.prev - 1].term !== m.prevTerm)) {
          ctx.send(from, { t: "appended", term: s.term, ok: false, match: 0 })
          return
        }
        // keep what matches, drop a conflicting tail, append the rest
        const before = s.log.length
        for (let i = 0; i < m.entries.length; i++) {
          const at = m.prev + i
          if (at < s.log.length && s.log[at].term !== m.entries[i].term) s.log.length = at
          if (at >= s.log.length) s.log.push(m.entries[i])
        }
        if (s.log.length !== before || m.entries.length) ctx.note("len", s.log.length)
        const match = m.prev + m.entries.length
        if (m.commit > s.commit && Math.min(m.commit, match) > s.commit) {
          s.commit = Math.min(m.commit, match)
          ctx.note("commit", s.commit)
        }
        ctx.send(from, { t: "appended", term: s.term, ok: true, match })
      } else if (m.t === "appended") {
        if (s.role !== "leader" || m.term !== s.term) return
        if (!m.ok) {
          s.next[from] = Math.max(1, s.next[from] - 1)
          sendAppend(s, from, ctx)
          return
        }
        s.match[from] = Math.max(s.match[from], m.match)
        s.next[from] = s.match[from] + 1
        // the highest index a majority holds, if it is from this term
        const sorted = [...s.match].sort((a, b) => b - a)
        const n = sorted[majority(ctx.n) - 1]
        if (n > s.commit && s.log[n - 1]?.term === s.term) {
          s.commit = n
          ctx.note("commit", n)
        }
      }
    },
  }
}

export interface RaftOptions {
  n?: number
  spread?: number
  until: number
  faults?: Fault[]
  /** Client commands per second. */
  rate?: number
  seed?: number
}

export type RaftRun = NetRun<RaftNode, Msg> & { commands: { at: number; node: number }[] }

export function simulateRaft({ n = 5, spread = 0.15, until, faults = [], rate = 0, seed = 1 }: RaftOptions): RaftRun {
  const r = rng(seed * 31 + 7)
  const inputs: { at: number; node: number; input: number }[] = []
  if (rate > 0) for (let t = 0.02, id = 0; t < until; t += 1 / rate, id++) inputs.push({ at: t, node: Math.floor(r() * n), input: id })
  const run = simulateNet(raft(spread), { n, delay: DELAY, until, seed, faults, inputs })
  return { ...run, commands: inputs.map((x) => ({ at: x.at, node: x.node })) }
}

/** Who is leader (and of which term) at time t, by the notes: the latest leader of the highest term still up. */
export function roleAt(run: RaftRun, node: number, t: number): { role: Role; term: number } {
  let role: Role = "follower"
  let term = 0
  for (const x of run.notes) {
    if (x.t > t) break
    if (x.node !== node) continue
    if (x.kind === "role") {
      const d = x.data as { role: Role; term: number }
      role = d.role
      term = d.term
    } else if (x.kind === "crash") role = "follower"
  }
  return { role, term }
}

/** Per node, as functions of time: role and term, how many entries it knows are committed. Built once per run. */
export function timelines(run: RaftRun) {
  const roles: { t: number; role: Role; term: number }[][] = Array.from({ length: run.n }, () => [{ t: 0, role: "follower", term: 0 }])
  const commits: { t: number; k: number }[][] = Array.from({ length: run.n }, () => [{ t: 0, k: 0 }])
  const lens: { t: number; k: number }[][] = Array.from({ length: run.n }, () => [{ t: 0, k: 0 }])
  const deadlines: { t: number; k: number }[][] = Array.from({ length: run.n }, () => [{ t: 0, k: Infinity }])
  for (const x of run.notes) {
    if (x.kind === "role") roles[x.node].push({ t: x.t, ...(x.data as { role: Role; term: number }) })
    else if (x.kind === "crash") roles[x.node].push({ t: x.t, role: "follower", term: roles[x.node][roles[x.node].length - 1].term })
    else if (x.kind === "commit") commits[x.node].push({ t: x.t, k: Math.max(x.data as number, commits[x.node][commits[x.node].length - 1].k) })
    else if (x.kind === "len") lens[x.node].push({ t: x.t, k: x.data as number })
    else if (x.kind === "deadline") deadlines[x.node].push({ t: x.t, k: x.data as number })
  }
  const last = <T extends { t: number }>(xs: T[], t: number) => {
    let lo = 0
    let hi = xs.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (xs[mid].t <= t) lo = mid + 1
      else hi = mid
    }
    return xs[Math.max(0, lo - 1)]
  }
  return {
    role: (node: number, t: number) => last(roles[node], t),
    commit: (node: number, t: number) => last(commits[node], t).k,
    /** How many entries the node's log holds. */
    length: (node: number, t: number) => last(lens[node], t).k,
    /** The node's election countdown: when it was last reset, and when it runs out. */
    countdown: (node: number, t: number) => {
      const d = last(deadlines[node], t)
      return { set: d.t, end: d.k }
    },
  }
}

/** The leader's commit index over time: [t, committed] steps from the commit notes (the highest so far). */
export function commitsOver(run: RaftRun): [number, number][] {
  const out: [number, number][] = [[0, 0]]
  let best = 0
  for (const x of run.notes) {
    if (x.kind !== "commit") continue
    const k = x.data as number
    if (k > best) {
      best = k
      out.push([x.t, k])
    }
  }
  out.push([run.until, best])
  return out
}

/** Time until some node leads a term above `afterTerm`, counted from `from`. Infinity if none within the run. */
export function electedAfter(run: RaftRun, from: number, afterTerm: number) {
  for (const x of run.notes) {
    if (x.t < from || x.kind !== "role") continue
    const d = x.data as { role: Role; term: number }
    if (d.role === "leader" && d.term > afterTerm) return x.t - from
  }
  return Infinity
}

/** The first leader of a run and when it took over. */
export function firstLeader(run: RaftRun) {
  const x = run.notes.find((y) => y.kind === "role" && (y.data as { role: Role }).role === "leader")
  return x ? { node: x.node, t: x.t, term: (x.data as { term: number }).term } : null
}

/**
 * The leader crashes at a random moment; how long until there is a new one? Mean over `trials` runs. A trial that
 * finds no leader within `cap` seconds counts as `cap`.
 */
export function electionTime(spread: number, trials = 120, seed = 5, cap = 3) {
  const times: number[] = []
  const r = rng(seed)
  for (let k = 0; k < trials; k++) {
    const pre = simulateRaft({ spread, until: 1.2, seed: seed * 1000 + k })
    const lead = firstLeader(pre)
    if (!lead) {
      times.push(cap)
      continue
    }
    const at = Math.max(lead.t + 0.2, 0.6 + r() * 0.5)
    const run = simulateRaft({ spread, until: at + cap, seed: seed * 1000 + k, faults: [{ kind: "crash", node: lead.node, from: at }] })
    times.push(Math.min(cap, electedAfter(run, at, roleAt(run, lead.node, at - 1e-6).term)))
  }
  const sorted = [...times].sort((a, b) => a - b)
  return { mean: times.reduce((s, x) => s + x, 0) / times.length, p50: sorted[Math.floor(sorted.length / 2)], p99: sorted[Math.floor(sorted.length * 0.99)], times }
}

/**
 * Theory for an election without a split vote: the four followers last heard the leader about HEARTBEAT/2 before it
 * died (on average) plus one trip; the first of them times out after T_MIN plus the smallest of four uniform draws
 * (spread/5 on average); its vote requests and the replies take one more round trip. Split votes only add to this.
 */
export function electionTheory(spread: number, n = 5) {
  return T_MIN - HEARTBEAT / 2 + DELAY.mean + spread / n + 2 * DELAY.mean
}
