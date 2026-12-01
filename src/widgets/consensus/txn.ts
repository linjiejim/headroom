import { dist, simulateNet, type Fault, type Msg as NetMsg, type Protocol } from "@/lab"

/*
 * One order across three services, the model behind TxnLab. On the replicas kernel: node 0 is the coordinator,
 * nodes 1–3 are 订单, 库存 and 支付. One-way delay is lognormal (mean RTT/2); every durable step (a participant's
 * prepare record, the coordinator's decision, a local commit) is one disk write of FSYNC.
 *
 *   两阶段提交: the coordinator asks all three to prepare. Each locks its row, writes a prepare record and votes. With
 *   three yes votes the coordinator writes "commit" and sends it, one participant after another; each applies,
 *   unlocks and acknowledges. A no vote (支付 refuses) makes it "abort" instead. A participant that voted yes can't
 *   decide alone: until it hears the outcome its row stays locked. If the coordinator crashes after the votes, it
 *   finds out again only after restarting R later (it re-sends its decision, or aborts if it had none).
 *
 *   Saga: the coordinator runs three local transactions in turn (create the order, take the stock, charge), each
 *   committing and unlocking at once. If the charge fails it runs compensations backwards (put the stock back, cancel
 *   the order). Nothing stays locked across services, but between "stock taken" and the end (or its compensation)
 *   everyone can see stock that is gone for an order that may not happen. A crashed coordinator resumes from its log.
 *
 * Theory, without a crash: a 2PC participant holds its lock for about one round trip plus three disk writes (its own
 * prepare, the coordinator's decision, its commit) and a share of the sequential commits; with a crash after the
 * votes, for about R. A row locked h seconds can take at most 1/h such orders a second.
 */

export type Mode = "2pc" | "saga"
export type CrashAt = "none" | "voted" | "half"

export const FSYNC = 0.001
/** Between sending the outcome to one participant and the next. */
const GAP = 0.0005
export const NAMES = ["协调者", "订单", "库存", "支付"]

type Msg =
  | { t: "prepare" }
  | { t: "vote"; yes: boolean }
  | { t: "decide"; commit: boolean }
  | { t: "ack" }
  | { t: "step"; undo: boolean }
  | { t: "done"; ok: boolean }

interface Node {
  // coordinator
  votes: number
  yes: boolean
  decided: "none" | "commit" | "abort"
  sentTo: number
  stage: number
  undoing: boolean
  // participants
  lockedAt: number
  releasedAt: number
  /** Every stretch the row was locked: one for 2PC, one per local step for a saga. */
  holds: [number, number][]
  /** When the effect (stock taken, order created) became visible to others, and when it was undone. */
  shownAt: number
  undoneAt: number
}

export interface TxnRun {
  mode: Mode
  crashAt: CrashAt
  recover: number
  fail: boolean
  messages: NetMsg<Msg>[]
  locks: { node: number; from: number; to: number }[]
  /** Saga: how long the stock was visibly taken (until the end, or until put back). */
  shown: { node: number; from: number; to: number }[]
  crash?: { from: number; to: number }
  outcome: "commit" | "abort"
  end: number
}

function protocol(mode: Mode, fail: boolean): Protocol<Node, Msg, number> {
  const fresh = (): Node => ({ votes: 0, yes: true, decided: "none", sentTo: 0, stage: 0, undoing: false, lockedAt: Number.NaN, releasedAt: Number.NaN, holds: [], shownAt: Number.NaN, undoneAt: Number.NaN })
  return {
    init: () => fresh(),
    restart(s, ctx) {
      // the coordinator's log survives: re-send the decision, abort an undecided 2PC, resume a saga
      const n = { ...fresh(), decided: s.decided, stage: s.stage, undoing: s.undoing }
      if (ctx.id !== 0) return { ...s }
      if (mode === "2pc") {
        if (n.decided === "none") n.decided = "abort"
        n.sentTo = 0
        ctx.after(FSYNC, "send")
      } else ctx.after(0, "next")
      return n
    },
    input(s, _id, ctx) {
      if (mode === "2pc") for (let p = 1; p <= 3; p++) ctx.send(p, { t: "prepare" })
      else {
        s.stage = 1
        ctx.send(1, { t: "step", undo: false })
      }
    },
    receive(s, from, m, ctx) {
      if (m.t === "prepare") {
        s.lockedAt = ctx.now
        ctx.after(FSYNC, "voteReady")
      } else if (m.t === "vote") {
        s.votes++
        if (!m.yes) s.yes = false
        if (s.votes === 3) {
          s.decided = s.yes ? "commit" : "abort"
          ctx.note("decided", s.decided)
          ctx.after(FSYNC, "send")
        }
      } else if (m.t === "decide") {
        if (!Number.isNaN(s.releasedAt)) return
        ctx.after(FSYNC, "apply")
      } else if (m.t === "step") {
        s.lockedAt = ctx.now
        ctx.after(FSYNC, m.undo ? "undo" : "do")
      } else if (m.t === "done") {
        if (s.undoing) {
          s.stage--
          ctx.after(0, "next")
        } else if (!m.ok) {
          s.undoing = true
          s.stage--
          ctx.after(0, "next")
        } else {
          s.stage++
          ctx.after(0, "next")
        }
        void from
      }
    },
    timer(s, name, ctx) {
      if (name === "voteReady") ctx.send(0, { t: "vote", yes: !(fail && ctx.id === 3) })
      else if (name === "send") {
        s.sentTo++
        ctx.send(s.sentTo, { t: "decide", commit: s.decided === "commit" })
        if (s.sentTo < 3) ctx.after(GAP, "send")
        else ctx.note("outcome", s.decided)
      } else if (name === "apply") {
        s.releasedAt = ctx.now
        s.holds.push([s.lockedAt, ctx.now])
        ctx.send(0, { t: "ack" })
      } else if (name === "do") {
        s.releasedAt = ctx.now
        s.holds.push([s.lockedAt, ctx.now])
        const ok = !(fail && ctx.id === 3)
        if (ok && ctx.id !== 3) s.shownAt = ctx.now
        ctx.send(0, { t: "done", ok })
      } else if (name === "undo") {
        s.undoneAt = ctx.now
        s.holds.push([s.lockedAt, ctx.now])
        ctx.send(0, { t: "done", ok: true })
      } else if (name === "next") {
        // saga: run the next step, or the next compensation backwards
        if (!s.undoing && s.stage >= 1 && s.stage <= 3) ctx.send(s.stage, { t: "step", undo: false })
        else if (s.undoing && s.stage >= 1) ctx.send(s.stage, { t: "step", undo: true })
        else ctx.note("outcome", s.undoing ? "abort" : "commit")
      }
    },
  }
}

export function simulateTxn(mode: Mode, crashAt: CrashAt, recover: number, fail: boolean, rtt: number, seed = 4): TxnRun {
  const delay = dist.lognormal(rtt / 2, 0.3)
  const base = { n: 4, delay, seed, inputs: [{ at: 0.001, node: 0, input: 0 }] }
  // where to crash: after the votes are in (2PC) / after the stock step (saga), or between the first and second outcome
  let crash: { from: number; to: number } | undefined
  if (crashAt !== "none") {
    const calm = simulateNet(protocol(mode, fail), { ...base, until: 5 })
    const at =
      mode === "2pc"
        ? crashAt === "voted"
          ? calm.notes.find((x) => x.kind === "decided")!.t - 1e-6
          : calm.notes.find((x) => x.kind === "decided")!.t + FSYNC + GAP / 2
        : crashAt === "voted"
          ? calm.messages.find((m) => m.to === 0 && m.from === 2)!.arrive + 1e-6
          : calm.messages.find((m) => m.to === 0 && m.from === 2)!.arrive - 1e-6
    crash = { from: at, to: at + recover }
  }
  const faults: Fault[] = crash ? [{ kind: "crash", node: 0, from: crash.from, to: crash.to }] : []
  const until = (crash ? crash.to : 0) + 2
  const run = simulateNet(protocol(mode, fail), { ...base, until, faults })
  const locks = [1, 2, 3].flatMap((node) => run.states[node].holds.map(([from, to]) => ({ node, from, to })))
  const outcomeNote = [...run.notes].reverse().find((x) => x.kind === "outcome")
  const outcome = (outcomeNote?.data as "commit" | "abort" | undefined) ?? "abort"
  const endT = outcomeNote?.t ?? until
  const shown = [1, 2]
    .map((node) => {
      const st = run.states[node]
      return { node, from: st.shownAt, to: Number.isNaN(st.undoneAt) ? endT : st.undoneAt }
    })
    .filter((x) => !Number.isNaN(x.from))
  const lastAck = Math.max(...run.messages.filter((m) => m.to === 0 && !m.lost).map((m) => m.arrive))
  return { mode, crashAt, recover, fail, messages: run.messages, locks, shown, crash, outcome, end: Math.max(endT, lastAck) }
}

/** Theory: how long 库存's row stays locked (2PC), or how long its stock is visibly taken (saga). */
export function txnTheory(mode: Mode, crashAt: CrashAt, recover: number, fail: boolean, rtt: number) {
  if (mode === "2pc") {
    // prepare record, the round trip of vote + decision, the coordinator's write, its own commit; 库存 is told second
    const normal = rtt + 3 * FSYNC + GAP
    // crashed before deciding: on restart it writes "abort" and sends it; crashed half way: it re-sends from the first
    return crashAt === "voted" ? recover + normal : crashAt === "half" ? recover + normal + FSYNC + GAP / 2 : normal
  }
  // saga: stock is taken from the stock step until the charge is done (its "done" back, the charge out, the charge
  // and its "done" back: 1.5 round trips and a write), or until the compensation has run (another round trip and write)
  const afterStock = 1.5 * rtt + FSYNC + (fail ? rtt / 2 + FSYNC : 0)
  return crashAt !== "none" ? recover + afterStock : afterStock
}
