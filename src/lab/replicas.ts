import { rng, type Dist, type Rand } from "./random"

/*
 * Replicas and the network between them: the stage of the third stage (replication, consistency, consensus).
 *
 * A small discrete-event simulator for message passing. n nodes each run the same protocol, a state machine
 * driven by three kinds of event: a message arrives, a timer fires, a client request comes in. Messages take a
 * random one-way delay. Links can be cut, the network can split into groups, nodes can crash (losing whatever
 * the protocol keeps in memory), pause (a long GC pause or a frozen VM: nothing runs, events wait, the clock
 * keeps going), and run on a clock that is off and drifting. Leader–follower replication, quorums, a
 * partition under CAP, leases, Raft and two-phase commit are all protocols on this one kernel
 * (src/widgets/replication, src/widgets/consensus).
 *
 * Seeded and recorded: the same options give the same run, and the run keeps every message and every note
 * the protocol made, so a widget can quote statistics from it and draw it as a pure function of time
 * (messagesAt, upAt, linkUp, noteAt).
 */

/** A one-way message delay in seconds: a distribution, or a fixed time. */
export type Delay = Dist | number

export type Fault =
  /** Down in [from, to): messages to it are lost, its timers die, and on restart it keeps only what the protocol's `restart` keeps. No `to`: down for good. */
  | { kind: "crash"; node: number; from: number; to?: number }
  /** Frozen in [from, to): it runs nothing and everything addressed to it waits; its clock keeps going. A stop-the-world GC, a paused VM. */
  | { kind: "pause"; node: number; from: number; to: number }
  /** The link between a and b drops every message, both ways, in [from, to). */
  | { kind: "cut"; a: number; b: number; from: number; to?: number }
  /** In [from, to) only nodes in the same group can talk. Nodes not listed are each on their own. */
  | { kind: "partition"; groups: number[][]; from: number; to?: number }

/** A node's clock: it reads offset + t · (1 + drift) at true time t. Drift 1e-4 is 100 ppm, fast. */
export interface Clock {
  offset?: number
  drift?: number
}

export interface Msg<P> {
  id: number
  from: number
  to: number
  sent: number
  /** When it reaches the other end (or would have, if lost). */
  arrive: number
  payload: P
  /** Dropped: the link was cut or the receiver down at either end of the trip, or random loss. */
  lost: boolean
}

/** Something a protocol wrote down for the widget: "elected", "commit", "ack"… */
export interface Note {
  t: number
  node: number
  kind: string
  data?: unknown
}

/** What a node can do while handling an event. Times are true seconds except `clock` and `after`, which are local. */
export interface Ctx<P> {
  readonly id: number
  readonly n: number
  /** True time now (what the widget's time axis shows). */
  readonly now: number
  /** This node's own clock reading. */
  readonly clock: number
  send(to: number, payload: P): void
  /** To every other node. */
  broadcast(payload: P): void
  /** Fire `timer(name)` after `seconds` on this node's clock. Replaces a pending timer of the same name. */
  after(seconds: number, name: string): void
  cancel(name: string): void
  /** This node's own random stream. */
  rand(): number
  note(kind: string, data?: unknown): void
}

export interface Protocol<S, P, I = unknown> {
  /** State at the start, also after a crash unless `restart` says otherwise. */
  init(ctx: Ctx<P>): S
  receive?(s: S, from: number, payload: P, ctx: Ctx<P>): void
  timer?(s: S, name: string, ctx: Ctx<P>): void
  /** A client request addressed to this node. */
  input?(s: S, input: I, ctx: Ctx<P>): void
  /** Coming back from a crash: build the new state from the old one, keeping only what was on disk. */
  restart?(s: S, ctx: Ctx<P>): S
}

export interface NetOptions<I> {
  n: number
  /** One-way delay of every message. */
  delay: Delay
  /** A different delay on some links (across data centres, say); undefined keeps `delay`. */
  linkDelay?: (from: number, to: number) => Delay | undefined
  /** Chance that a message on a working link is lost anyway. */
  loss?: number
  /** Simulate up to this true time, seconds. */
  until: number
  seed?: number
  faults?: Fault[]
  clocks?: Clock[]
  /** Client requests: at true time `at`, `input` arrives at `node`. */
  inputs?: { at: number; node: number; input: I }[]
}

export interface NetRun<S, P> {
  n: number
  until: number
  /** Each node's state at the end. */
  states: S[]
  /** Every message, in the order sent. */
  messages: Msg<P>[]
  notes: Note[]
  faults: Fault[]
  clocks: Clock[]
  /** Longest delay of any message: how far back `messagesAt` looks. */
  maxDelay: number
}

// ── faults as functions of time ─────────────────────────────────────────────

const within = (t: number, from: number, to?: number) => t >= from && (to == null || t < to)

/** Whether a node is up (not crashed) at time t. A paused node is up. */
export function upAt(faults: readonly Fault[], node: number, t: number) {
  return !faults.some((f) => f.kind === "crash" && f.node === node && within(t, f.from, f.to))
}

/** The pause a node is in at time t, if any. */
export function pauseAt(faults: readonly Fault[], node: number, t: number) {
  return faults.find((f): f is Extract<Fault, { kind: "pause" }> => f.kind === "pause" && f.node === node && within(t, f.from, f.to))
}

function group(groups: number[][], node: number) {
  const i = groups.findIndex((g) => g.includes(node))
  return i < 0 ? -1 - node : i
}

/** Whether a and b can exchange messages at time t (the link, not the nodes). */
export function linkUp(faults: readonly Fault[], a: number, b: number, t: number) {
  if (a === b) return true
  for (const f of faults) {
    if (f.kind === "cut" && ((f.a === a && f.b === b) || (f.a === b && f.b === a)) && within(t, f.from, f.to)) return false
    if (f.kind === "partition" && within(t, f.from, f.to) && group(f.groups, a) !== group(f.groups, b)) return false
  }
  return true
}

/** A node's clock reading at true time t. */
export function clockAt(clocks: readonly Clock[], node: number, t: number) {
  const c = clocks[node]
  return (c?.offset ?? 0) + t * (1 + (c?.drift ?? 0))
}

// ── the event loop ──────────────────────────────────────────────────────────

const DELIVER = 0
const TIMER = 1
const INPUT = 2
const CRASH = 3
const RESTART = 4

interface Ev {
  t: number
  seq: number
  kind: number
  node: number
  /** DELIVER: message index; TIMER: token; INPUT: input index. */
  ref: number
  name?: string
  /** Held back by a pause: it already reached the node, so a link cut since then doesn't matter. */
  late?: boolean
}

/** A binary min-heap on (t, seq): ties go in the order they were scheduled, so runs are deterministic. */
class Heap {
  private a: Ev[] = []
  get size() {
    return this.a.length
  }
  private less(x: Ev, y: Ev) {
    return x.t < y.t || (x.t === y.t && x.seq < y.seq)
  }
  push(e: Ev) {
    const a = this.a
    a.push(e)
    let i = a.length - 1
    while (i > 0) {
      const p = (i - 1) >> 1
      if (!this.less(a[i], a[p])) break
      ;[a[i], a[p]] = [a[p], a[i]]
      i = p
    }
  }
  pop(): Ev | undefined {
    const a = this.a
    if (!a.length) return undefined
    const top = a[0]
    const last = a.pop()!
    if (a.length) {
      a[0] = last
      let i = 0
      for (;;) {
        const l = 2 * i + 1
        const r = l + 1
        let m = i
        if (l < a.length && this.less(a[l], a[m])) m = l
        if (r < a.length && this.less(a[r], a[m])) m = r
        if (m === i) break
        ;[a[i], a[m]] = [a[m], a[i]]
        i = m
      }
    }
    return top
  }
}

function sampler(d: Delay): (r: Rand) => number {
  return typeof d === "number" ? () => d : (r) => d.sample(r)
}

/** Run a protocol on n nodes until `until`. Fast enough to rerun on every slider move for a few thousand messages. */
export function simulateNet<S, P, I = unknown>(protocol: Protocol<S, P, I>, opts: NetOptions<I>): NetRun<S, P> {
  const { n, until } = opts
  const seed = opts.seed ?? 1
  const faults = opts.faults ?? []
  const clocks = opts.clocks ?? []
  const inputs = opts.inputs ?? []
  const loss = opts.loss ?? 0
  const delayR = rng(seed * 7919 + 1)
  const lossR = rng(seed * 7919 + 2)
  const base = sampler(opts.delay)
  const perLink: ((r: Rand) => number)[][] = Array.from({ length: n }, (_, a) =>
    Array.from({ length: n }, (_, b) => {
      const d = opts.linkDelay?.(a, b)
      return d == null ? base : sampler(d)
    }),
  )

  const heap = new Heap()
  let seq = 0
  const push = (t: number, kind: number, node: number, ref: number, name?: string, late?: boolean) => heap.push({ t, seq: seq++, kind, node, ref, name, late })

  const messages: Msg<P>[] = []
  const notes: Note[] = []
  const timers: Map<string, number>[] = Array.from({ length: n }, () => new Map())
  const down = Array.from({ length: n }, (_, i) => !upAt(faults, i, 0))
  let token = 0
  let maxDelay = 0
  let now = 0

  const ctxs: Ctx<P>[] = Array.from({ length: n }, (_, id) => {
    const rand = rng(seed * 104729 + 17 * id + 3)
    const drift = clocks[id]?.drift ?? 0
    const ctx: Ctx<P> = {
      id,
      n,
      get now() {
        return now
      },
      get clock() {
        return clockAt(clocks, id, now)
      },
      send(to, payload) {
        const d = Math.max(0, perLink[id][to](delayR))
        const arrive = now + d
        maxDelay = Math.max(maxDelay, d)
        const lost = !linkUp(faults, id, to, now) || (loss > 0 && lossR() < loss)
        const m: Msg<P> = { id: messages.length, from: id, to, sent: now, arrive, payload, lost }
        messages.push(m)
        if (arrive <= until) push(arrive, DELIVER, to, m.id)
      },
      broadcast(payload) {
        for (let to = 0; to < n; to++) if (to !== id) ctx.send(to, payload)
      },
      after(seconds, name) {
        const k = ++token
        timers[id].set(name, k)
        const at = now + Math.max(0, seconds) / (1 + drift)
        if (at <= until) push(at, TIMER, id, k, name)
      },
      cancel(name) {
        timers[id].delete(name)
      },
      rand,
      note(kind, data) {
        notes.push({ t: now, node: id, kind, data })
      },
    }
    return ctx
  })

  for (const f of faults) {
    if (f.kind !== "crash") continue
    if (f.from > 0 && f.from <= until) push(f.from, CRASH, f.node, 0)
    if (f.to != null && f.to <= until) push(f.to, RESTART, f.node, 0)
  }
  inputs.forEach((x, i) => {
    if (x.at <= until) push(x.at, INPUT, x.node, i)
  })

  const states: S[] = ctxs.map((c) => protocol.init(c))

  for (let e = heap.pop(); e; e = heap.pop()) {
    if (e.t > until) break
    now = e.t
    const id = e.node
    if (e.kind === CRASH) {
      down[id] = true
      timers[id] = new Map()
      notes.push({ t: now, node: id, kind: "crash" })
      continue
    }
    if (e.kind === RESTART) {
      down[id] = false
      timers[id] = new Map()
      states[id] = protocol.restart ? protocol.restart(states[id], ctxs[id]) : protocol.init(ctxs[id])
      notes.push({ t: now, node: id, kind: "restart" })
      continue
    }
    if (e.kind === TIMER && timers[id].get(e.name!) !== e.ref) continue
    if (e.kind === DELIVER) {
      const m = messages[e.ref]
      if (m.lost) continue
      if (down[id] || (!e.late && !linkUp(faults, m.from, m.to, now))) {
        // the link went down while it was on the way, or there is nobody to receive it
        if (!e.late) m.lost = true
        continue
      }
    }
    if (down[id]) {
      if (e.kind === INPUT) notes.push({ t: now, node: id, kind: "unreachable", data: inputs[e.ref].input })
      continue
    }
    const pause = pauseAt(faults, id, now)
    if (pause) {
      // everything addressed to a frozen node waits until it thaws, in order
      push(pause.to, e.kind, id, e.ref, e.name, true)
      continue
    }
    const s = states[id]
    const ctx = ctxs[id]
    if (e.kind === DELIVER) {
      const m = messages[e.ref]
      protocol.receive?.(s, m.from, m.payload, ctx)
    } else if (e.kind === TIMER) {
      timers[id].delete(e.name!)
      protocol.timer?.(s, e.name!, ctx)
    } else if (e.kind === INPUT) {
      protocol.input?.(s, inputs[e.ref].input, ctx)
    }
  }

  return { n, until, states, messages, notes, faults, clocks, maxDelay }
}

// ── reading a run back as a function of time ────────────────────────────────

/** Messages on the wire at time t, each with how far along it is (0 at the sender, 1 at the receiver). */
export function messagesAt<P>(run: { messages: Msg<P>[]; maxDelay: number }, t: number, filter?: (m: Msg<P>) => boolean): { m: Msg<P>; p: number }[] {
  const ms = run.messages
  // messages are recorded in send order: find the last one sent by t, walk back as far as the longest trip
  let lo = 0
  let hi = ms.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (ms[mid].sent <= t) lo = mid + 1
    else hi = mid
  }
  const out: { m: Msg<P>; p: number }[] = []
  for (let i = lo - 1; i >= 0; i--) {
    const m = ms[i]
    if (m.sent < t - run.maxDelay - 1e-9) break
    if (t < m.arrive && (!filter || filter(m))) {
      const span = m.arrive - m.sent
      out.push({ m, p: span > 0 ? (t - m.sent) / span : 1 })
    }
  }
  return out.reverse()
}

/** The last note of a kind a node made at or before t (notes are in time order). */
export function noteAt(run: { notes: Note[] }, node: number, kind: string, t: number): Note | undefined {
  let found: Note | undefined
  for (const x of run.notes) {
    if (x.t > t) break
    if (x.node === node && x.kind === kind) found = x
  }
  return found
}

// ── theory that the replication lessons share ───────────────────────────────

/** n choose k, as a float (exact for the small n here). */
export function choose(n: number, k: number): number {
  if (k < 0 || k > n) return 0
  let c = 1
  for (let i = 1; i <= k; i++) c = (c * (n - k + i)) / i
  return c
}

/** P(Binomial(n, p) = k). */
export function binomialPmf(n: number, k: number, p: number) {
  if (k < 0 || k > n) return 0
  return choose(n, k) * p ** k * (1 - p) ** (n - k)
}

/** P(Binomial(n, p) ≥ k): at least k of n independent things, each there with probability p. */
export function atLeast(n: number, k: number, p: number) {
  let s = 0
  for (let j = Math.max(0, k); j <= n; j++) s += binomialPmf(n, j, p)
  return Math.min(1, s)
}

/** The smallest majority of n: 2 of 3, 3 of 5. */
export const majority = (n: number) => Math.floor(n / 2) + 1

/**
 * E[X₍ₖ₎], the mean of the k-th smallest of n independent draws from a distribution (k = 1 the fastest,
 * k = n the slowest): ∫ Q(u) · Beta(k, n − k + 1)(u) du, on a midpoint grid in probability space.
 * The W-th fastest acknowledgement of n replicas is how long a write waits for W of them.
 */
export function orderStatMean(d: Dist, k: number, n: number, steps = 4000) {
  if (k < 1 || k > n) return Number.NaN
  if (d.cv === 0) return d.mean
  // Beta(k, n−k+1) density: n!/((k−1)!(n−k)!) u^(k−1) (1−u)^(n−k)
  const c = n * choose(n - 1, k - 1)
  let s = 0
  for (let i = 0; i < steps; i++) {
    const u = (i + 0.5) / steps
    s += d.quantile(u) * c * u ** (k - 1) * (1 - u) ** (n - k)
  }
  return s / steps
}

/** P(X₍ₖ₎ ≤ x): at least k of n independent draws are at most x. */
export function orderStatCdf(d: Dist, k: number, n: number, x: number) {
  return atLeast(n, k, d.cdf(x))
}
