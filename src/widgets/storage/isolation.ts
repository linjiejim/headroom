import { dist, mg1, rng } from "@/lab"

/*
 * Two models for the isolation lesson.
 *
 * 1. A small multi-version store running two transactions with a set delay between them (runScene). Every commit adds
 *    versions stamped with its time. What a transaction reads and when it is refused depends on the level:
 *      - 读已提交 (rc): each read takes the newest committed version; a write waits for the row's lock, then goes in.
 *      - 快照隔离 (si): every read takes what was committed when the transaction began; writing a row that somebody
 *        else has committed since then aborts (first committer wins), and the program starts the transaction again.
 *      - 可串行化 (ser): as si, and a transaction that writes also aborts at commit if any row it *read* has changed
 *        since it began. (PostgreSQL's SSI refuses fewer transactions than this check does; on these scenes both
 *        refuse the same one.)
 *    A result is right if some order of running the two one after the other gives the same final rows and the same
 *    reads: that is what serializable means, and `right` tests exactly it.
 *
 * 2. Many transactions on one row (simulateHotRow): Poisson arrivals at λ, each reads the row and commits a new value
 *    g later.
 *      - rc: a commit is overwritten if another transaction read the row during (t, t + g): lost share 1 − e^(−λg).
 *      - si with retries: a run succeeds if nobody committed during its g. After a commit the next success is the first
 *        run that starts later, so commits come every 1/a + g for runs at rate a; all λ get done when
 *        λ = a / (1 + a·g), so each needs a/λ = 1 / (1 − λg) runs.
 *      - lock: the row is one server with fixed service g, an M/D/1 queue.
 *    Either way one row takes at most 1/g a second.
 */

export type Level = "rc" | "si" | "ser"
export type SceneId = "report" | "lost" | "skew"

type Row = "a" | "b"
type Rows = Record<Row, number>

interface Op {
  /** Milliseconds after the transaction starts. */
  dt: number
  read?: Row[]
  write?: (seen: Partial<Rows>) => Partial<Rows>
  label?: (seen: Partial<Rows>) => string
}
export interface Scene {
  rows: Rows
  names: [string, string]
  txns: [Op[], Op[]]
  show: (rows: Rows) => string
}

const online = (r: Partial<Rows>) => (r.a ?? 0) + (r.b ?? 0)

export const SCENES: Record<SceneId, Scene> = {
  // a report adds up two accounts while somebody moves 100 from one to the other
  report: {
    rows: { a: 500, b: 500 },
    names: ["对账", "转账"],
    txns: [
      [
        { dt: 0, read: ["a"], label: (s) => `A ${s.a}` },
        { dt: 60, read: ["b"], label: (s) => `B ${s.b}` },
      ],
      [
        { dt: 0, read: ["a", "b"] },
        { dt: 10, write: (s) => ({ a: s.a! - 100, b: s.b! + 100 }), label: () => "A→B 100" },
      ],
    ],
    show: (r) => `A ${r.a}，B ${r.b}`,
  },
  // two deposits: each reads the balance, adds its own and writes the sum back
  lost: {
    rows: { a: 100, b: 0 },
    names: ["充值", "返现"],
    txns: [
      [
        { dt: 0, read: ["a"], label: (s) => `读到 ${s.a}` },
        { dt: 50, write: (s) => ({ a: s.a! + 50 }), label: (s) => `写 ${s.a! + 50}` },
      ],
      [
        { dt: 0, read: ["a"], label: (s) => `读到 ${s.a}` },
        { dt: 50, write: (s) => ({ a: s.a! + 30 }), label: (s) => `写 ${s.a! + 30}` },
      ],
    ],
    show: (r) => `余额 ${r.a}`,
  },
  // the rule is that one machine stays online; each person checks, then takes a different one down
  skew: {
    rows: { a: 1, b: 1 },
    names: ["下线 A", "下线 B"],
    txns: [
      [
        { dt: 0, read: ["a", "b"], label: (s) => `在线 ${online(s)} 台` },
        { dt: 50, write: (s): Partial<Rows> => (online(s) > 1 ? { a: 0 } : {}), label: (s) => (online(s) > 1 ? "关 A" : "不关了") },
      ],
      [
        { dt: 0, read: ["a", "b"], label: (s) => `在线 ${online(s)} 台` },
        { dt: 50, write: (s): Partial<Rows> => (online(s) > 1 ? { b: 0 } : {}), label: (s) => (online(s) > 1 ? "关 B" : "不关了") },
      ],
    ],
    show: (r) => `在线 ${online(r)} 台`,
  },
}

export interface Mark {
  t: number
  kind: "read" | "write"
  label?: string
}
/** One run of a transaction: from its first statement to its commit, or to the moment the database refused it. */
export interface Attempt {
  txn: 0 | 1
  n: number
  start: number
  end: number
  ok: boolean
  /** Waited for the other's row lock, from … to. */
  wait?: [number, number]
  marks: Mark[]
  seen: Partial<Rows>
}
export interface SceneRun {
  attempts: Attempt[]
  /** The committed rows after each commit, oldest first; the first entry is the starting state at −∞. */
  states: { t: number; rows: Rows }[]
  rows: Rows
  right: boolean
  retries: number
  end: number
}

/** From the last write to the commit, and from a refusal to the next try. */
const COMMIT = 10
const RETRY = 10

/** The rows and reads after running the two one after the other, in the given order. */
function serial(scene: Scene, order: [0 | 1, 0 | 1]) {
  const rows = { ...scene.rows }
  const seen: Partial<Rows>[] = [{}, {}]
  for (const k of order)
    for (const op of scene.txns[k]) {
      for (const r of op.read ?? []) seen[k][r] = rows[r]
      if (op.write) Object.assign(rows, op.write(seen[k]))
    }
  return { rows, seen }
}

export function runScene(id: SceneId, level: Level, delay: number): SceneRun {
  const scene = SCENES[id]
  const states: SceneRun["states"] = [{ t: -Infinity, rows: { ...scene.rows } }]
  const versions: Record<Row, { t: number; v: number }[]> = { a: [{ t: -Infinity, v: scene.rows.a }], b: [{ t: -Infinity, v: scene.rows.b }] }
  const at = (row: Row, t: number) => versions[row].filter((x) => x.t <= t).at(-1)!.v
  const changedSince = (row: Row, t: number) => versions[row].at(-1)!.t > t
  const attempts: Attempt[] = []
  // each transaction's place in its script; `dirty` holds what it has written and still has locked
  const live = [0, delay].map((start, k) => ({ k: k as 0 | 1, op: 0, next: start, dirty: null as Partial<Rows> | null, run: null as Attempt | null, done: false, n: 0 }))

  for (let guard = 0; guard < 100 && live.some((x) => !x.done); guard++) {
    const me = live.filter((x) => !x.done).sort((x, y) => x.next - y.next || x.k - y.k)[0]
    const other = live[1 - me.k]
    const t = me.next
    const script = scene.txns[me.k]
    if (!me.run) {
      me.run = { txn: me.k, n: me.n, start: t, end: t, ok: false, marks: [], seen: {} }
      attempts.push(me.run)
    }
    const run = me.run
    const refuse = () => {
      run.end = t
      Object.assign(me, { op: 0, next: t + RETRY, dirty: null, run: null, n: me.n + 1 })
    }
    if (me.op === script.length) {
      const stale = level === "ser" && me.dirty && Object.keys(me.dirty).length > 0 && (Object.keys(run.seen) as Row[]).some((r) => changedSince(r, run.start))
      if (stale) {
        refuse()
        continue
      }
      for (const r of Object.keys(me.dirty ?? {}) as Row[]) versions[r].push({ t, v: me.dirty![r]! })
      if (me.dirty && Object.keys(me.dirty).length) states.push({ t, rows: { ...states.at(-1)!.rows, ...me.dirty } })
      run.end = t
      run.ok = true
      me.done = true
      me.dirty = null
      continue
    }
    const op = script[me.op]
    for (const r of op.read ?? []) run.seen[r] = at(r, level === "rc" ? t : run.start)
    if (op.write) {
      const out = op.write(run.seen)
      const keys = Object.keys(out) as Row[]
      if (other.dirty && keys.some((r) => r in other.dirty!)) {
        // the row is locked: try again the moment the other one has finished
        run.wait = [run.wait?.[0] ?? t, other.next]
        me.next = other.next + 1e-6
        continue
      }
      if (level !== "rc" && keys.some((r) => changedSince(r, run.start))) {
        run.marks.push({ t, kind: "write", label: op.label?.(run.seen) })
        refuse()
        continue
      }
      me.dirty = out
    }
    run.marks.push({ t, kind: op.write ? "write" : "read", label: op.label?.(run.seen) })
    me.op++
    me.next = me.op === script.length ? t + COMMIT : run.start + script[me.op].dt
  }

  const rows = states.at(-1)!.rows
  const seen = [0, 1].map((k) => attempts.filter((a) => a.txn === k).at(-1)!.seen)
  const same = (x: Partial<Rows>, y: Partial<Rows>) => x.a === y.a && x.b === y.b
  const right = ([[0, 1], [1, 0]] as [0 | 1, 0 | 1][]).some((order) => {
    const s = serial(scene, order)
    return same(s.rows, rows) && same(s.seen[0], seen[0]) && same(s.seen[1], seen[1])
  })
  return { attempts, states, rows, right, retries: attempts.length - 2, end: Math.max(...attempts.map((a) => a.end)) }
}

/** The answer the two should have left, run one after the other (either order gives the same rows in these scenes, bar which machine is off). */
export const expected = (id: SceneId) => SCENES[id].show(serial(SCENES[id], [0, 1]).rows)

export type HotMode = "rc" | "si" | "lock"

export const hotTheory = (mode: HotMode, lambda: number, g: number) => {
  const rho = lambda * g
  return {
    rho,
    lost: mode === "rc" ? 1 - Math.exp(-rho) : 0,
    runs: mode === "si" ? 1 / (1 - rho) : 1,
    wait: mode === "lock" ? mg1(lambda, g, 0).Wq : 0,
    /** Transactions a second whose change is still there afterwards. */
    kept: mode === "rc" ? lambda * Math.exp(-rho) : Math.min(lambda, 1 / g),
  }
}

/** A refused run waits this many times g on average before it starts again: long enough that retries arrive at random. */
const BACKOFF = 20

export function simulateHotRow(mode: HotMode, lambda: number, g: number, count = 20_000, seed = 11, back = BACKOFF) {
  const r = rng(seed)
  const gap = dist.exponential(1 / lambda)
  const starts = new Float64Array(count)
  let t = 0
  for (let i = 0; i < count; i++) starts[i] = t += gap.sample(r)
  if (mode === "rc") {
    let lost = 0
    for (let i = 0; i + 1 < count; i++) if (starts[i + 1] < starts[i] + g) lost++
    return { lost: lost / count, runs: 1, wait: 0 }
  }
  if (mode === "lock") {
    let free = 0
    let wait = 0
    for (let i = 0; i < count; i++) {
      const begin = Math.max(free, starts[i])
      wait += begin - starts[i]
      free = begin + g
    }
    return { lost: 0, runs: 1, wait: wait / count }
  }
  // runs in order of their start: with one fixed g that is also the order they reach their commit
  const heap = new MinHeap()
  for (let i = 0; i < count; i++) heap.push(starts[i])
  const backoff = dist.exponential(back * g)
  let last = -Infinity
  let runs = 0
  let done = 0
  while (heap.size && done < count * 0.98) {
    const s = heap.pop()
    runs++
    if (last > s) heap.push(s + g + backoff.sample(r))
    else {
      last = s + g
      done++
    }
  }
  return { lost: 0, runs: runs / done, wait: 0 }
}

class MinHeap {
  private a: number[] = []
  get size() {
    return this.a.length
  }
  push(v: number) {
    const a = this.a
    let i = a.push(v) - 1
    while (i > 0) {
      const p = (i - 1) >> 1
      if (a[p] <= v) break
      a[i] = a[p]
      i = p
    }
    a[i] = v
  }
  pop() {
    const a = this.a
    const top = a[0]
    const v = a.pop()!
    if (a.length) {
      let i = 0
      for (;;) {
        let c = 2 * i + 1
        if (c >= a.length) break
        if (c + 1 < a.length && a[c + 1] < a[c]) c++
        if (a[c] >= v) break
        a[i] = a[c]
        i = c
      }
      a[i] = v
    }
    return top
  }
}
