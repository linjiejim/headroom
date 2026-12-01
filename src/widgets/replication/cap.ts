import { majority, rng, simulateNet, type Fault, type Protocol } from "@/lab"

/*
 * A network partition between two data centres, the model behind CapLab. Five replicas: three in 机房 A (nodes
 * 0–2), two in 机房 B (nodes 3–4), on the replicas kernel. Users write to their local replica: 60% of the writes
 * come from A's side, 40% from B's, spread evenly over K keys. The link between the rooms is cut from PART_AT for
 * `duration` seconds.
 *
 *   拒绝 (CP): a write counts only once a majority of the five (3) has it. The coordinator sends it to every
 *   replica and waits; if 3 acks are not back within TIMEOUT it reports an error. During the cut, B's side has only
 *   2 replicas and every one of its writes fails; A's side goes on. In normal times B's writes still need one ack
 *   from A: a cross-room round trip on every write (the "else" half of PACELC).
 *   照答 (AP): every write is done at once locally and copied to the others in the background. Nothing fails, but
 *   during the cut the two sides take writes the other never sees. A key written on both sides has two values;
 *   last-write-wins keeps one and silently drops the other.
 *
 * Theory: errors = λ_B · duration. Keys written on both sides during the cut:
 *   K · (1 − e^{−λ_A·T/K}) · (1 − e^{−λ_B·T/K})
 * Mean write latency in normal times: CP = 0.6 · (local round trip) + 0.4 · (cross round trip); AP = 0.
 */

export type Choice = "cp" | "ap"

/** Writes per second, both rooms together. */
export const RATE = 50
export const SHARE_A = 0.6
/** One way inside a room. */
export const LOCAL = 0.0005
/** A write that has no majority after this long reports an error. */
export const TIMEOUT = 1
/** The cut starts here, after a stretch of normal traffic. */
export const PART_AT = 2
const ROOM_A = [0, 1, 2]
const ROOM_B = [3, 4]
const side = (node: number) => (node < 3 ? "A" : "B")

type Msg = { t: "rep"; id: number } | { t: "ack"; id: number }

interface Node {
  acks: Map<number, number>
  start: Map<number, number>
}

export interface Write {
  id: number
  at: number
  side: "A" | "B"
  key: number
  ok: boolean
  /** When it was confirmed (CP) or done (AP); NaN when it failed. */
  done: number
}

export interface CapRun {
  choice: Choice
  duration: number
  writes: Write[]
  end: number
  errors: number
  /** Keys written on both sides during the cut: under 照答 each one silently loses a write. */
  conflicts: number
  /** Mean write latency before the cut, by room. */
  latencyA: number
  latencyB: number
}

function cpProtocol(writes: Write[]): Protocol<Node, Msg, number> {
  const need = majority(5)
  return {
    init: () => ({ acks: new Map(), start: new Map() }),
    input(s, id, ctx) {
      s.acks.set(id, 1)
      s.start.set(id, ctx.now)
      ctx.broadcast({ t: "rep", id })
      ctx.after(TIMEOUT, `to${id}`)
    },
    receive(s, from, m, ctx) {
      if (m.t === "rep") ctx.send(from, { t: "ack", id: m.id })
      else {
        const k = (s.acks.get(m.id) ?? 0) + 1
        s.acks.set(m.id, k)
        if (k === need) {
          writes[m.id].ok = true
          writes[m.id].done = ctx.now
          ctx.cancel(`to${m.id}`)
        }
      }
    },
    timer(_s, name) {
      const id = Number(name.slice(2))
      if (!writes[id].ok) writes[id].done = Number.NaN
    },
  }
}

/** One run: normal traffic, the cut, then normal again. */
export function simulateCap(choice: Choice, duration: number, crossRtt: number, keys: number, seed = 11): CapRun {
  const r = rng(seed)
  const end = PART_AT + duration + 2
  const writes: Write[] = []
  for (let t = -Math.log(1 - r()) / RATE; t < end; t += -Math.log(1 - r()) / RATE) {
    const s = r() < SHARE_A ? "A" : "B"
    writes.push({ id: writes.length, at: t, side: s, key: Math.floor(r() * keys), ok: false, done: Number.NaN })
  }
  const nodeOf = (w: Write) => (w.side === "A" ? ROOM_A[w.id % 3] : ROOM_B[w.id % 2])
  const faults: Fault[] = [{ kind: "partition", groups: [ROOM_A, ROOM_B], from: PART_AT, to: PART_AT + duration }]

  if (choice === "cp") {
    simulateNet(cpProtocol(writes), {
      n: 5,
      delay: LOCAL,
      linkDelay: (a, b) => (side(a) === side(b) ? undefined : crossRtt / 2),
      until: end + TIMEOUT + 1,
      seed,
      faults,
      inputs: writes.map((w) => ({ at: w.at, node: nodeOf(w), input: w.id })),
    })
  } else {
    // done locally at once; the copies to the other room are what the cut holds back
    for (const w of writes) {
      w.ok = true
      w.done = w.at
    }
  }

  const inCut = (w: Write) => w.at >= PART_AT && w.at < PART_AT + duration
  const errors = writes.filter((w) => !w.ok).length
  let conflicts = 0
  if (choice === "ap") {
    const a = new Set<number>()
    const b = new Set<number>()
    for (const w of writes) if (inCut(w)) (w.side === "A" ? a : b).add(w.key)
    for (const k of a) if (b.has(k)) conflicts++
  }
  const before = writes.filter((w) => w.at < PART_AT - 0.2 && w.ok)
  const lat = (s: "A" | "B") => {
    const xs = before.filter((w) => w.side === s)
    return xs.length ? xs.reduce((sum, w) => sum + (w.done - w.at), 0) / xs.length : Number.NaN
  }
  return { choice, duration, writes, end, errors, conflicts, latencyA: lat("A"), latencyB: lat("B") }
}

export function capTheory(choice: Choice, duration: number, crossRtt: number, keys: number) {
  const la = RATE * SHARE_A
  const lb = RATE * (1 - SHARE_A)
  const both = (t: number) => keys * (1 - Math.exp((-la * t) / keys)) * (1 - Math.exp((-lb * t) / keys))
  return {
    errors: choice === "cp" ? lb * duration : 0,
    conflicts: choice === "ap" ? both(duration) : 0,
    conflictsAt: both,
    latencyA: choice === "cp" ? 2 * LOCAL : 0,
    latencyB: choice === "cp" ? crossRtt : 0,
  }
}
