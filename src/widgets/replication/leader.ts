import { dist, orderStatMean, rng, simulateNet, type Protocol } from "@/lab"

/*
 * Leader–follower replication, the model behind ReplicationLab and the lesson film. One leader (node 0) and
 * two followers (nodes 1, 2) on the replicas kernel (src/lab/replicas.ts). Client writes reach the leader as
 * a Poisson stream; the leader stores each one, ships it to every follower, and tells the client "done"
 *   - async:     at once, without waiting for anyone;
 *   - semi-sync: once one follower has it;
 *   - sync:      once every follower has it.
 * How long a follower takes to have a write (network + queueing + applying it) is lognormal with mean `lag`
 * and cv 0.5; the acknowledgement back is a 0.5 ms hop inside one data centre.
 *
 * The leader dies at some moment T. A failover tool promotes a follower and first copies over whatever any
 * surviving follower has that the new leader lacks, so what is really gone is the writes the client was told
 * were done but that no follower had by T. For a Poisson stream of rate λ and independent delays D₁…Dₖ that
 * number has mean
 *
 *   λ · ∫ P(every follower still lacks a write of age a) da = λ · E[min(D₁…Dₖ)]
 *
 * (async), and zero by construction for semi-sync and sync, which only say "done" once a follower has it.
 * The price is the wait: E[min D] + hop for semi-sync, E[max D] + hop for sync. Theory is exact for the model.
 */

export type Mode = "async" | "semi" | "sync"

export const LAG_CV = 0.5
/** Acknowledgement from a follower back to the leader: one hop inside a data centre. */
export const ACK_HOP = 0.0005
/** Writes per run: enough for a steady mean, few enough to rerun on every slider move. */
const WRITES = 3000
const CRASHES = 1500

type Msg = { t: "w"; id: number } | { t: "ack"; id: number }

interface Node {
  /** Leader: when each write came in, and when the client was told "done" (NaN: not yet). */
  came: number[]
  acked: number[]
  acks: number[]
  /** Follower: when it had each write (NaN: not yet). */
  got: number[]
}

function protocol(mode: Mode, followers: number): Protocol<Node, Msg, number> {
  const need = mode === "async" ? 0 : mode === "semi" ? 1 : followers
  return {
    init: () => ({ came: [], acked: [], acks: [], got: [] }),
    input(s, id, ctx) {
      s.came[id] = ctx.now
      s.acks[id] = 0
      s.acked[id] = need === 0 ? ctx.now : Number.NaN
      for (let f = 1; f < ctx.n; f++) ctx.send(f, { t: "w", id })
    },
    receive(s, from, m, ctx) {
      if (m.t === "w") {
        s.got[m.id] = ctx.now
        ctx.send(from, { t: "ack", id: m.id })
      } else {
        s.acks[m.id] = (s.acks[m.id] ?? 0) + 1
        if (s.acks[m.id] === need && Number.isNaN(s.acked[m.id])) s.acked[m.id] = ctx.now
      }
    },
  }
}

export interface ReplicationRun {
  mode: Mode
  lambda: number
  lag: number
  /** Followers still up. */
  alive: number
  /** Per write: when it came in, when it was acknowledged (NaN: never), when the first / each follower had it (NaN: never). */
  came: number[]
  acked: number[]
  firstGot: number[]
  got: number[][]
  /** Mean wait for "done", over acknowledged writes. */
  meanAck: number
  /** Share of writes acknowledged by the end (sync with a follower down: none). */
  ackedShare: number
  /** Acknowledged writes lost, averaged over many crash moments. */
  meanLost: number
  horizon: number
}

/** Simulate one stream of writes, then ask: had the leader died at each of many moments, how much was lost? */
export function simulateReplication(mode: Mode, lambda: number, lag: number, followerDown = false, seed = 5): ReplicationRun {
  const horizon = WRITES / lambda
  const r = rng(seed)
  const inputs: { at: number; node: number; input: number }[] = []
  for (let i = 0, t = 0; i < WRITES; i++) {
    t += -Math.log(1 - r()) / lambda
    inputs.push({ at: t, node: 0, input: i })
  }
  const until = inputs[inputs.length - 1].at + 20 * lag + 0.01
  const delay = dist.lognormal(lag, LAG_CV)
  const run = simulateNet(protocol(mode, 2), {
    n: 3,
    delay,
    linkDelay: (_from, to) => (to === 0 ? ACK_HOP : undefined),
    until,
    seed,
    faults: followerDown ? [{ kind: "crash", node: 2, from: 0 }] : [],
    inputs,
  })
  const [leader, a, b] = run.states
  const n = inputs.length
  const came = leader.came
  const acked = Array.from({ length: n }, (_, i) => leader.acked[i] ?? Number.NaN)
  const got = [a, b].map((f) => Array.from({ length: n }, (_, i) => f.got[i] ?? Number.NaN))
  const firstGot = came.map((_, i) => {
    const xs = got.map((g) => g[i]).filter((x) => !Number.isNaN(x))
    return xs.length ? Math.min(...xs) : Number.NaN
  })

  let waits = 0
  let ackedN = 0
  for (let i = 0; i < n; i++) {
    if (Number.isNaN(acked[i])) continue
    waits += acked[i] - came[i]
    ackedN++
  }

  // crash moments spread over the middle of the run, away from the empty start and the drained end
  const cr = rng(seed + 101)
  const t0 = Math.min(horizon * 0.2, 10 * lag)
  const t1 = horizon * 0.95
  let lostSum = 0
  let first = 0
  const moments = Array.from({ length: CRASHES }, () => t0 + cr() * (t1 - t0)).sort((x, y) => x - y)
  for (const T of moments) {
    while (first < n && came[first] < T - 30 * lag) first++
    let lost = 0
    for (let i = first; i < n && came[i] <= T; i++) if (acked[i] <= T && !(firstGot[i] <= T)) lost++
    lostSum += lost
  }

  return {
    mode,
    lambda,
    lag,
    alive: followerDown ? 1 : 2,
    came,
    acked,
    firstGot,
    got,
    meanAck: ackedN ? waits / ackedN : Number.NaN,
    ackedShare: ackedN / n,
    meanLost: lostSum / CRASHES,
    horizon,
  }
}

/** Theory for the same model: the mean wait for "done" and the mean number of acknowledged writes lost when the leader dies. */
export function replicationTheory(mode: Mode, lambda: number, lag: number, followerDown = false) {
  const k = followerDown ? 1 : 2
  const d = dist.lognormal(lag, LAG_CV)
  const fastest = orderStatMean(d, 1, k)
  const slowest = orderStatMean(d, k, k)
  if (mode === "async") return { wait: 0, lost: lambda * fastest, writable: true }
  if (mode === "semi") return { wait: fastest + ACK_HOP, lost: 0, writable: true }
  // sync waits for every follower: with one of them down, no write ever completes
  return { wait: followerDown ? Infinity : slowest + ACK_HOP, lost: 0, writable: !followerDown }
}

/** The writes just before moment T, newest last: was each acknowledged, and which follower had it. */
export function writesBefore(run: ReplicationRun, T: number, count: number) {
  let last = -1
  for (let i = 0; i < run.came.length && run.came[i] <= T; i++) last = i
  const out: { id: number; acked: boolean; has: boolean[]; lost: boolean }[] = []
  for (let i = Math.max(0, last - count + 1); i <= last; i++) {
    const acked = run.acked[i] <= T
    const has = run.got.map((g) => g[i] <= T)
    out.push({ id: i, acked, has, lost: acked && !has.some(Boolean) })
  }
  return out
}

/** How many acknowledged writes a crash at T would lose. */
export function lostAt(run: ReplicationRun, T: number) {
  let lost = 0
  for (let i = 0; i < run.came.length && run.came[i] <= T; i++) if (run.acked[i] <= T && !(run.firstGot[i] <= T)) lost++
  return lost
}
