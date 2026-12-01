import { trace } from "@/lab/colors"
import { messagesAt, upAt, linkUp } from "@/lab/replicas"
import { electedAfter, firstLeader, simulateRaft, timelines } from "@/widgets/consensus/raft"
import { Scene, Svg, T, World, camera, clamp01, enter, lerp, span, spring, type FilmDef, type StageProps } from "../../kit"
import { FilmPlayer } from "../../FilmPlayer"
import timing from "./timing.json"
import audio from "./audio.mp3"

const REQ = trace.request
const COPY = trace.second
const LAT = trace.latency
const ERR = trace.error
const OK = trace.good
const TERM3 = trace.third
const MUTED = "var(--muted-foreground)"
const FAINT = "var(--faint-foreground)"

/*
 * Raft 的直觉, 68 s. One cluster all the way: five nodes on a pentagon (left), each node's log as a row of cells
 * (right: hollow = written, solid = committed), and the real messages of one simulated run flying between them,
 * played at whatever speed the line needs (from real time down to 1/300 for a single vote).
 *
 *   two crossed out, still writable; a third, not                                       ← the cold open, then the crosses lift
 *   → the first election flashes by; one command goes to the leader and out to four    ← the run starts, nothing replaced
 *   → three logs hold it, the cell turns solid: committed (3 / 5)
 *   → heartbeats every 50 ms (the sweep speeds up so they pulse once a second)
 *   → the leader dies: rings start shrinking round the other four (the countdown); the camera pushes in on the cluster
 *   → the first ring to run out turns its node into a candidate, term + 1, orange asks fly; three yes, a new leader;
 *     the camera pulls back, "152 ms" lands and holds
 *   → the old leader quietly restarts; the network cuts the leader and one follower off: their new cells stay hollow
 *   → the other three's rings run out, they elect, and their cells go solid in a new colour     ← cause, then effect
 *   → the card.
 *
 * The run is the lesson's model (src/widgets/consensus/raft.ts): 10 commands a second, leader crash at 0.8 s (back at
 * 1.25 s), the cut at 1.5 s. Seed 2 is the first where the first election is quick and both later elections have
 * exactly one candidate (no split vote), the first re-election in under 200 ms.
 */

const SEED = 2
const CRASH = 0.8
const BACK = 1.25
const CUT = 1.5
const END = 2.4

const L0 = firstLeader(simulateRaft({ until: END, rate: 10, seed: SEED }))!
const AFTER_CRASH = simulateRaft({ until: END, rate: 10, seed: SEED, faults: [{ kind: "crash", node: L0.node, from: CRASH, to: BACK }] })
const E1 = CRASH + electedAfter(AFTER_CRASH, CRASH, L0.term)
const L1 = [0, 1, 2, 3, 4].find((i) => timelines(AFTER_CRASH).role(i, E1 + 1e-4).role === "leader")!
const F = [0, 1, 2, 3, 4].find((i) => i !== L1 && i !== L0.node)!
const MAJ = [0, 1, 2, 3, 4].filter((i) => i !== L1 && i !== F)
const RUN = simulateRaft({
  until: END,
  rate: 10,
  seed: SEED,
  faults: [
    { kind: "crash", node: L0.node, from: CRASH, to: BACK },
    { kind: "partition", groups: [[L1, F], MAJ], from: CUT, to: END + 1 },
  ],
})
const LINES = timelines(RUN)
const TERM1 = LINES.role(L1, E1 + 1e-4).term
const E2 = CUT + electedAfter(RUN, CUT, TERM1)
const L2 = MAJ.find((i) => LINES.role(i, E2 + 1e-4).role === "leader")!
const candidateAt = (from: number) => RUN.notes.find((x) => x.kind === "role" && x.t > from && (x.data as { role: string }).role === "candidate")!
const C1 = candidateAt(CRASH)
const C2 = candidateAt(CUT)
/** The first command the first leader takes, and when a majority holds it. */
const CMD = RUN.notes.find((x) => x.kind === "len" && x.node === L0.node && x.t > L0.t)!
const COMMIT1 = RUN.notes.find((x) => x.kind === "commit" && x.node === L0.node)!
if (E1 - CRASH > 0.2 || C1.node !== L1 || C2.node !== L2) throw new Error("the film's run changed: pick another seed")

// ── layout ──────────────────────────────────────────────────────────────────
// pentagon centre (28, 29), radius 16.5, nodes r 4.4 at −90°, −18°, 54°, 126°, 198° (A top, then clockwise).
// logs: rows y 12 + 6.6 i, cells from x 62, letters at x 59. Captions y 51.5.
const CX = 28
const CY = 29
const RAD = 16.5
const NR = 4.4
const SPOT = Array.from({ length: 5 }, (_, i) => {
  const a = ((-90 + 72 * i) * Math.PI) / 180
  return { x: CX + RAD * Math.cos(a), y: CY + RAD * Math.sin(a), a }
})
const NAME = ["A", "B", "C", "D", "E"]
const LOG_X = 62
const rowY = (i: number) => 12 + 6.6 * i
const MAXLEN = Math.max(...RUN.states.map((s) => s.log.length))
const PITCH = Math.min(2.2, 32 / Math.max(1, MAXLEN))
const termColor = (term: number) => (term <= L0.term ? REQ : term === TERM1 ? COPY : TERM3)

function knots(t: number, ks: [number, number][]) {
  if (t <= ks[0][0]) return ks[0][1]
  for (let i = 1; i < ks.length; i++) {
    const [t1, v1] = ks[i]
    const [t0, v0] = ks[i - 1]
    if (t <= t1) return lerp(v0, v1, (t - t0) / Math.max(1e-6, t1 - t0))
  }
  return ks[ks.length - 1][1]
}

function edge(a: number, b: number) {
  const p = SPOT[a]
  const q = SPOT[b]
  const d = Math.hypot(q.x - p.x, q.y - p.y)
  const ux = (q.x - p.x) / d
  const uy = (q.y - p.y) / d
  return { x0: p.x + ux * NR, y0: p.y + uy * NR, x1: q.x - ux * NR, y1: q.y - uy * NR }
}

/** Where a node's tag goes: under the two side nodes (B, E), outward from the centre for the others. */
function tagAt(i: number, out = 3.4) {
  const s = SPOT[i]
  if (i === 1 || i === 4) return { x: s.x, y: s.y + NR + out, anchor: "middle" as const }
  const x = s.x + Math.cos(s.a) * (NR + out)
  const y = s.y + Math.sin(s.a) * (NR + out) + (i === 0 ? -0.6 : 0)
  const anchor: "start" | "middle" | "end" = Math.abs(Math.cos(s.a)) < 0.4 ? "middle" : Math.cos(s.a) > 0 ? "start" : "end"
  return { x, y, anchor }
}

/** When the first leader heard back from each follower that it holds the first entry. */
const ACKS = (() => {
  const first = new Map<number, number>()
  for (const m of RUN.messages) {
    const p = m.payload as { t: string; ok?: boolean; match?: number }
    if (m.to === L0.node && p.t === "appended" && p.ok && (p.match ?? 0) >= 1 && !m.lost && !first.has(m.from)) first.set(m.from, m.arrive)
  }
  return [...first.values()]
})()

/** Where the "命令都交给主" note sits: under the first leader's tag. */
const CMD_TAG = tagAt(L0.node)

function Stage({ t, b, still }: StageProps) {
  const sim = knots(t, [
    [b.leader + 0.2, 0],
    [b.elect, L0.t + 0.002],
    [b.cmd - 0.3, CMD.t - 0.002],
    [b.commitWord, COMMIT1.t + 0.001],
    [b.major, COMMIT1.t + 0.004],
    [b.heartbeat, COMMIT1.t + 0.12],
    [b.dead, CRASH],
    [b.first, C1.t],
    // the asks barely leave until "拉票" is said
    [b.ask - 0.2, C1.t + 0.0015],
    [b.newLeader, E1 + 0.001],
    [b.fast, E1 + 0.08],
    [b.cut, CUT],
    [b.other, C2.t],
    [b.goes, E2 + 0.001],
    [b.outro, END - 0.05],
  ])
  const intro = t < b.leader + 0.4
  const outro = enter(t, b.outro - 0.1, 0.6)

  // the camera leans in on the cluster for the vote, and back out when the new leader is in
  const cam = camera(
    t,
    [
      { t: 0, x: 50, y: 28.125, zoom: 1 },
      { t: b.count - 0.2, x: CX + 6, y: CY + 0.5, zoom: 1.45, dur: 1.1 },
      { t: b.newLeader + 0.6, x: 50, y: 28.125, zoom: 1, dur: 1.1 },
    ],
    still,
  )
  const zoomed = clamp01((cam.zoom - 1) / 0.45)

  // ── the cluster ──
  const roles = SPOT.map((_, i) => LINES.role(i, sim))
  const downs = SPOT.map((_, i) => !upAt(RUN.faults, i, sim))
  const crossed = (i: number) => (intro ? (t >= b.two && [2, 3].includes(i)) || (t >= b.three && i === 4) : downs[i])
  const introCross = (i: number) => (i === 4 ? enter(t, b.three, 0.2) : enter(t, b.two, 0.2)) * (1 - enter(t, b.leader, 0.4))
  const countdownO = span(t, b.count - 0.3, b.newLeader + 0.3, 0.3, 0.3) + span(t, b.cut + 0.2, b.goes + 0.2, 0.3, 0.3)
  const flying = intro ? [] : messagesAt(RUN, sim)

  // ── the followed command (scene 3): the leader itself, plus every follower whose "written" has come back ──
  const holders = 1 + ACKS.filter((x) => x <= sim).length
  const committedFirst = LINES.commit(L0.node, sim) >= 1

  return (
    <>
      <World cam={cam}>
        <Scene o={1 - 0.88 * outro}>
          <Svg>
            {/* links; the ones the cut runs through go red and dashed */}
            {SPOT.map((_, a) =>
              SPOT.map((__, c) => {
                if (c <= a) return null
                const e = edge(a, c)
                const up = intro || linkUp(RUN.faults, a, c, sim)
                return <path key={`${a}${c}`} d={`M${e.x0} ${e.y0}L${e.x1} ${e.y1}`} stroke={up ? FAINT : ERR} strokeWidth={up ? 0.14 : 0.22} strokeDasharray={up ? undefined : "0.6 0.6"} opacity={enter(t, 0.3, 0.6)} />
              }),
            )}
            {/* messages on the wire: appends and heartbeats blue, votes orange, lost ones hollow red */}
            {flying.map(({ m, p }) => {
              if (m.lost && p > 0.5) return null
              const e = edge(m.from, m.to)
              const kind = (m.payload as { t: string }).t
              const vote = kind === "vote" || kind === "voted"
              const reply = kind === "voted" || kind === "appended"
              const c = m.lost ? ERR : vote ? LAT : REQ
              return <circle key={m.id} cx={lerp(e.x0, e.x1, p)} cy={lerp(e.y0, e.y1, p)} r={reply ? 0.42 : 0.62} fill={m.lost ? "var(--background)" : c} stroke={m.lost ? c : "none"} strokeWidth={0.18} />
            })}
            {/* countdown rings round the followers: how long until each gives up on the leader */}
            {countdownO > 0.01 &&
              SPOT.map((s, i) => {
                if (downs[i] || roles[i].role === "leader") return null
                const cd = LINES.countdown(i, sim)
                if (!Number.isFinite(cd.end)) return null
                const left = clamp01((cd.end - sim) / Math.max(1e-6, cd.end - cd.set))
                const r = NR + 1.4
                const a1 = -Math.PI / 2 + left * 2 * Math.PI
                const large = left > 0.5 ? 1 : 0
                const d = left >= 0.999 ? `M${s.x} ${s.y - r}A${r} ${r} 0 1 1 ${s.x - 0.01} ${s.y - r}` : `M${s.x} ${s.y - r}A${r} ${r} 0 ${large} 1 ${s.x + r * Math.cos(a1)} ${s.y + r * Math.sin(a1)}`
                return <path key={i} d={d} stroke={LAT} strokeWidth={0.45} opacity={countdownO} />
              })}
            {/* the nodes */}
            {SPOT.map((s, i) => {
              const lead = !intro && roles[i].role === "leader" && !downs[i]
              const cand = !intro && roles[i].role === "candidate" && !downs[i]
              const x = crossed(i)
              const o = intro ? 1 - 0.55 * (x ? introCross(i) : 0) : downs[i] ? 0.4 : 1
              const pop = lead && i === L1 && t >= b.newLeader - 0.1 && t < b.newLeader + 1 ? lerp(1.2, 1, still ? 1 : spring(t, b.newLeader - 0.1)) : 1
              return (
                <g key={i} opacity={o * enter(t, 0.2, 0.6)}>
                  <circle cx={s.x} cy={s.y} r={NR * pop} fill={lead ? COPY : "var(--background)"} fillOpacity={lead ? 0.25 : 1} strokeWidth={lead ? 0.5 : 0.28} strokeDasharray={cand ? "0.9 0.6" : undefined} />
                  {(intro ? x && introCross(i) > 0 : downs[i]) && (
                    <path d={`M${s.x - 2.8} ${s.y - 2.8}L${s.x + 2.8} ${s.y + 2.8}M${s.x + 2.8} ${s.y - 2.8}L${s.x - 2.8} ${s.y + 2.8}`} stroke={ERR} strokeWidth={0.4} opacity={intro ? introCross(i) : 1} />
                  )}
                </g>
              )
            })}
            {/* logs: hollow = written, solid = committed, coloured by the term that wrote them */}
            {SPOT.map((_, i) => {
              const len = intro ? 0 : LINES.length(i, sim)
              const done = intro ? 0 : LINES.commit(i, sim)
              const y = rowY(i)
              return (
                <g key={i} opacity={(1 - zoomed) * enter(t, b.leader, 0.5) * (downs[i] ? 0.4 : 1)}>
                  <path d={`M${LOG_X - 0.4} ${y + 1.6}H${LOG_X + 33}`} stroke={FAINT} strokeWidth={0.12} />
                  {RUN.states[i].log.slice(0, len).map((e, k) => {
                    const solid = k < done
                    const c = termColor(e.term)
                    return <rect key={k} x={LOG_X + k * PITCH} y={y - 1.4} width={PITCH * 0.78} height={2.8} rx={0.25} fill={solid ? c : "var(--background)"} stroke={c} strokeWidth={solid ? 0 : 0.18} />
                  })}
                </g>
              )
            })}
          </Svg>
          {/* letters in the nodes, tags beside the leader and the candidate */}
          {SPOT.map((s, i) => (
            <T key={i} x={s.x} y={s.y} size={2.6} weight={600} o={enter(t, 0.2, 0.6) * (downs[i] && !intro ? 0.4 : 1)}>
              {NAME[i]}
            </T>
          ))}
          {SPOT.map((_, i) => {
            if (intro || downs[i]) return null
            const r = roles[i]
            if (r.role === "follower") return null
            const tag = tagAt(i)
            const isNewCand = r.role === "candidate"
            // the first candidate's term is named when it is said
            const termShown = !isNewCand || i !== C1.node || t >= b.term - 0.1
            return (
              <T key={`tag${i}`} x={tag.x} y={tag.y} size={2.4} anchor={tag.anchor} weight={600} color={isNewCand ? LAT : COPY}>
                {isNewCand ? (termShown ? `候选 · 任期 ${r.term}` : "候选") : `主 · 任期 ${r.term}`}
              </T>
            )
          })}
          {SPOT.map((_, i) => (
            <T key={`l${i}`} x={LOG_X - 2.2} y={rowY(i)} size={2.4} anchor="end" color={MUTED} o={(1 - zoomed) * enter(t, b.leader, 0.5) * (downs[i] ? 0.4 : 1)}>
              {NAME[i]}
            </T>
          ))}
          <T x={LOG_X - 0.4} y={5.4} size={2.4} anchor="start" color={MUTED} o={(1 - zoomed) * enter(t, b.leader, 0.5)}>
            日志：空心是写下了，实心是已提交
          </T>
          {/* scene 3: who holds the first command */}
          <T x={LOG_X + 2 * PITCH + 1} y={45.2} size={2.6} anchor="start" weight={600} color={committedFirst ? OK : MUTED} o={span(t, b.wrote - 0.2, b.heartbeat - 0.2, 0.3, 0.4) * (1 - zoomed)}>
            <span className="tabular">{committedFirst ? `${Math.min(holders, 3)} / 5 写下：提交` : `${holders} / 5 写下`}</span>
          </T>
          <T x={LOG_X + 2 * PITCH + 1} y={49.4} size={2.4} anchor="start" color={MUTED} o={span(t, b.major - 0.1, b.heartbeat - 0.2, 0.3, 0.4) * (1 - zoomed)}>
            3 台是 5 台里的多数
          </T>
          <T x={CX} y={CY} size={2.4} color={REQ} o={span(t, b.heartbeat - 0.2, b.dead - 0.1, 0.3, 0.3)}>
            心跳 · 50 ms
          </T>
          <T x={CX} y={CY} size={2.4} color={LAT} weight={600} o={span(t, b.count - 0.2, b.first, 0.3, 0.3)}>
            倒计时
          </T>
        </Scene>
      </World>

      {/* outside the camera: the cold open's verdicts, the election time, the cut's two sides */}
      <T x={CX} y={52} size={2.8} weight={600} color={OK} o={span(t, b.ok - 0.1, b.three - 0.1, 0.3, 0.3)}>
        挂 2 台：照样能写
      </T>
      <T x={CX} y={52} size={2.8} weight={600} color={ERR} o={span(t, b.none - 0.1, b.leader + 0.2, 0.2, 0.4)}>
        挂 3 台：写不进去
      </T>
      <T x={CX} y={52} size={3} weight={600} color={COPY} o={span(t, b.fast - 0.1, b.cut - 0.4, 0.3, 0.4)} className="tabular">
        <span className="inline-block" style={{ transform: `scale(${still ? 1 : t >= b.fast - 0.1 ? lerp(1.3, 1, spring(t, b.fast - 0.1)) : 1})` }}>
          没有主的时间：{Math.round((E1 - CRASH) * 1000)} ms
        </span>
      </T>
      <T x={tagAt(F).x} y={4.4} size={2.6} weight={600} color={ERR} o={span(t, b.only - 0.1, b.outro, 0.3, 0.3) * (1 - outro)}>
        这边 2 台：提交不了
      </T>
      <T x={CX} y={52} size={2.6} weight={600} color={TERM3} o={span(t, b.other - 0.1, b.outro, 0.3, 0.3) * (1 - outro)}>
        这边 3 台：选出新主，照常写
      </T>
      <T x={78} y={52} size={2.8} weight={600} o={span(t, b.tolerate - 0.1, b.outro, 0.3, 0.3) * (1 - outro)}>
        5 台能容忍 2 台出事
      </T>
      <T x={CMD_TAG.x} y={CMD_TAG.y + 3.2} size={2.4} anchor={CMD_TAG.anchor} color={REQ} o={span(t, b.cmd - 0.1, b.wrote, 0.3, 0.4)}>
        命令都交给主
      </T>

      <Scene o={outro}>
        <T x={50} y={24} size={6} weight={600} dy={still ? 0 : (1 - enter(t, b.outro, 0.5)) * 1.6}>
          动手试试
        </T>
        <T x={50} y={32.5} size={2.8} color={MUTED} o={enter(t, b.drag)}>
          先让主挂掉，再试试一次挂三台
        </T>
        <Svg>
          <g opacity={enter(t, b.drag + 0.3)} transform={`translate(0 ${still ? 0 : Math.sin(t * 3.2) * 0.6})`} strokeWidth={0.45}>
            <path d="M50 38 V45 M47.6 42.6 L50 45 L52.4 42.6" />
          </g>
        </Svg>
      </Scene>
    </>
  )
}


export const film: FilmDef = {
  title: "Raft 的直觉",
  audio,
  timing,
  poster: 38.5,
  Stage,
}

export default function RaftFilm() {
  return <FilmPlayer film={film} />
}
