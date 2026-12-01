import * as React from "react"
import { trace } from "@/lab/colors"
import { lostAt, simulateReplication, type ReplicationRun } from "@/widgets/replication/leader"
import { Scene, Svg, T, World, camera, clamp01, easeInOut, easeOut, enter, lerp, pulse, span, spring, type FilmDef, type StageProps } from "../../kit"
import { FilmPlayer } from "../../FilmPlayer"
import timing from "./timing.json"
import audio from "./audio.mp3"

const REQ = trace.request
const COPY = trace.second
const LAT = trace.latency
const ERR = trace.error
const OK = trace.good
const MUTED = "var(--muted-foreground)"
const FAINT = "var(--faint-foreground)"

/*
 * 主从复制与故障切换, 69 s. One picture all the way: three replicas on the left, and to their right a strip of time
 * with one cell per write: the leader's row, each follower's row, and above them a dot for every "成功" the client
 * got. A line sweeps the strip: that is now. Nothing is replaced; each beat is the same strip doing something new.
 *
 *   one order lands in the leader, the client gets "成功", the leader dies, the order is gone      ← the cold open
 *   → the cross lifts, the leader box splits into three (the copies slide out of it)               ← split carries it
 *   → the rows draw out to the right, now starts sweeping; copies drop into the followers late      ← the strip is the subject
 *   → the bracket behind now is the lag; async: a 成功 dot over every cell at once
 *   → now reaches the crash: the leader is crossed, and 0.3 s later the cells no follower has turn red; the camera
 *     pushes in on them (a hold: "都没有")
 *   → pull back; the formula grows under the strip, its two terms lighting the cells and the bracket; then numbers
 *   → now runs backwards to the start (the rewind carries it); sync: cells stay hollow until both copies land,
 *     orange waits stretch along the 成功 row
 *   → follower B jams: hollow cells pile up, nothing more is acknowledged (全停了)
 *   → semi-sync: the waits snap back to where follower A had them, the dots popping one after another (a burst)
 *   → the card.
 *
 * The data is the lesson's model (src/widgets/replication/leader.ts) at 40 writes/s, lag 100 ms: the same writes
 * and the same follower delays under every mode. Seed 7 and the crash moment are the first where an async crash
 * loses exactly 3 acknowledged writes (the model's mean is λ·E[min D] ≈ 3.0) and no two writes in the strip are
 * closer than 6 ms.
 */

const LAMBDA = 40
const LAG = 0.1
const SEED = 7
const WIN = 0.6

const ASYNC = simulateReplication("async", LAMBDA, LAG, false, SEED)
const SYNC = simulateReplication("sync", LAMBDA, LAG, false, SEED)

/** The crash moment: an async crash there loses exactly 3, and the strip around it isn't crowded. */
const CRASH = (() => {
  for (let k = 0; k < 600; k++) {
    const t = 2 + k * 0.05
    if (lostAt(ASYNC, t) !== 3) continue
    const w0 = t + 0.04 - WIN
    const ids = ASYNC.came.flatMap((c, i) => (c >= w0 && c <= t + 0.04 ? [i] : []))
    let ok = ids.length >= 20 && ids.length <= 26
    for (let j = 1; j < ids.length; j++) if (ASYNC.came[ids[j]] - ASYNC.came[ids[j - 1]] < 0.006) ok = false
    if (ok) return t
  }
  throw new Error("no crash moment")
})()
const W1 = CRASH + 0.04
const W0 = W1 - WIN
const IDS = ASYNC.came.flatMap((c, i) => (c >= W0 && c <= W1 ? [i] : []))
const LOST = IDS.filter((i) => ASYNC.came[i] <= CRASH && !(ASYNC.firstGot[i] <= CRASH))
/** The order of the cold open: the newest of the writes the crash loses. */
const ORDER = LOST[LOST.length - 1]
/** Follower B jams here (sim time) in the sync replay. */
const STUCK = W0 + 0.4

// ── layout ──────────────────────────────────────────────────────────────────
// boxes at x 11 (13 × 6.6): 主库 y 16, 从库 A y 27.5, 从库 B y 39. Strip x 27 → 93. 成功 dots y 10.4.
// mode label y 4.2 (left), tally y 4.2 (right); lag bracket y 44, its label y 46.8; formula y 51.
const BX = 11
const BW = 13
const BH = 6.6
const ROWS = [16, 27.5, 39]
const X0 = 27
const X1 = 93
const ACK_Y = 10.4
const CW = 0.9
const CH = 4.4
const x = (s: number) => X0 + ((s - W0) / WIN) * (X1 - X0)

/** Piecewise-linear clock through (t, value) knots, eased within each piece, held at both ends. */
function knots(t: number, ks: [number, number][]) {
  if (t <= ks[0][0]) return ks[0][1]
  for (let i = 1; i < ks.length; i++) {
    const [t1, v1] = ks[i]
    const [t0, v0] = ks[i - 1]
    if (t <= t1) return lerp(v0, v1, (t - t0) / Math.max(1e-6, t1 - t0))
  }
  return ks[ks.length - 1][1]
}

type Mode = "async" | "sync" | "semi"

/** When the client is told "成功" for write i under a mode, given whether follower B jammed at STUCK. */
function ackOf(i: number, mode: Mode, jammed: boolean, run: ReplicationRun = SYNC) {
  if (mode === "async") return ASYNC.came[i]
  const a = run.got[0][i]
  const b = jammed && run.got[1][i] > STUCK ? Number.NaN : run.got[1][i]
  if (mode === "semi") return a + 0.0005
  return Number.isNaN(b) ? Number.NaN : Math.max(a, b) + 0.0005
}

function Stage({ t, b, still }: StageProps) {
  // ── clocks and phases ──
  const rewindAt = b.sync - 0.4
  const sim = knots(t, [
    [b.travel, W0],
    [b.dies, CRASH],
    [rewindAt, CRASH],
    [rewindAt + 1.0, W0],
    [b.wait, W0],
    [b.slowest + 0.5, W0 + 0.32],
    [b.stuck, STUCK],
    [b.stop, W1],
  ])
  const mode: Mode = t < rewindAt + 0.5 ? "async" : "sync"
  const crashed = t >= b.dies && t < rewindAt + 0.2
  const crashP = still ? (crashed ? 1 : 0) : spring(t, b.dies) * (crashed ? 1 : 0)
  const jammed = t >= b.stuck
  const semi = t >= b.fastest - 0.2
  const intro = t < b.copies + 0.8
  const introFade = 1 - enter(t, b.copies + 0.1, 0.6)
  const introDead = t >= b.dead && t < b.copies
  const outro = enter(t, b.outro - 0.1, 0.6)

  // the three boxes: one at first, then the two followers slide out of the leader
  const splitP = still ? enter(t, b.three, 0.01) : easeInOut((t - b.three) / 1.0)
  const boxY = [ROWS[0], lerp(ROWS[0], ROWS[1], splitP), lerp(ROWS[0], ROWS[2], splitP)]
  const rowsDrawn = easeInOut((t - (b.three + 0.6)) / 1.2)

  // camera: push in on the lost cells while the crash is explained, back out for the formula
  const band = (x(CRASH - LAG) + x(CRASH)) / 2
  const cam = camera(
    t,
    [
      { t: 0, x: 50, y: 28.125, zoom: 1 },
      { t: b.road - 0.2, x: band - 4, y: 25, zoom: 1.45, dur: 1.0 },
      { t: b.howMany - 0.3, x: 50, y: 28.125, zoom: 1, dur: 1.0 },
    ],
    still,
  )
  const zoomed = clamp01((cam.zoom - 1) / 0.45)

  // which writes are on the strip now
  const shown = IDS.filter((i) => (intro ? i === ORDER && t >= b.order : ASYNC.came[i] <= sim))
  const lostRed = t >= b.none - 0.1 && crashed
  const tally = enter(t, b.none + 0.2) * (1 - enter(t, rewindAt, 0.4))

  // the cold open: one order, its 成功, then gone
  const orderIn = still ? enter(t, b.order, 0.01) : spring(t, b.order + 0.1)
  const orderOk = enter(t, b.ok, 0.2) * (1 - enter(t, b.copies - 0.2, 0.4))
  const orderGone = t >= b.gone && t < b.copies

  const cells: React.ReactNode[] = []
  const acks: React.ReactNode[] = []
  for (const i of shown) {
    const cx = x(ASYNC.came[i])
    const cameAgo = sim - ASYNC.came[i]
    const popIn = intro ? orderIn : still ? 1 : easeOut(clamp01(cameAgo / 0.01))
    const isLost = LOST.includes(i)
    const ack = intro ? (t >= b.ok ? ASYNC.came[i] : Number.NaN) : ackOf(i, mode, jammed && mode === "sync")
    const semiAck = ackOf(i, "semi", true)
    const pendingSync = mode === "sync" && !(ack <= sim)
    // semi-sync, B still jammed: what was waiting snaps back to when follower A had it, one after another
    const order = IDS.indexOf(i)
    const firstPending = IDS.findIndex((k) => !(ackOf(k, "sync", true) <= W1))
    const snapAt = b.fastest - 0.1 + Math.max(0, order - firstPending) * 0.09
    const snapped = semi && pendingSync && semiAck <= W1 && t >= snapAt
    const filled = mode === "async" || ack <= sim || snapped
    const red = (isLost && lostRed) || (intro && i === ORDER && orderGone)
    const pulseBand = isLost ? 0.5 * pulse(t, b.rate + 0.2, 1.0) + 0.6 * pulse(t, b.road + 0.4, 0.9) : 0
    const h = CH * popIn * (1 + 0.25 * pulseBand)
    cells.push(
      <rect
        key={`l${i}`}
        x={cx - CW / 2}
        y={ROWS[0] - h / 2}
        width={CW}
        height={h}
        rx={0.2}
        fill={red ? ERR : filled ? REQ : "var(--background)"}
        stroke={red ? ERR : REQ}
        strokeWidth={filled || red ? 0 : 0.22}
        opacity={intro ? introFade : 1}
      />,
    )
    // the copies at each follower, landing when they arrive
    if (!intro) {
      for (const f of [0, 1]) {
        const got = ASYNC.got[f][i]
        const cut = f === 1 && jammed && got > STUCK
        if (!(got <= sim) || cut) continue
        const p = still ? 1 : easeOut(clamp01((sim - got) / 0.008))
        const fh = CH * p
        cells.push(<rect key={`f${f}${i}`} x={cx - CW / 2} y={boxY[f + 1] - fh / 2} width={CW} height={fh} rx={0.2} fill={COPY} stroke="none" opacity={crashed && f === 0 ? 1 : 1} />)
      }
    }
    // the 成功 row: a dot when the client was told; an orange wait while it hasn't been yet
    if (mode !== "async" && !intro) {
      const end = snapped ? semiAck : ack <= sim ? ack : sim
      const waitO = snapped ? 1 - clamp01((t - snapAt) / 0.6) : filled ? 1 - clamp01((sim - ack) / 0.06) : 1
      if (end > ASYNC.came[i] + 0.001) acks.push(<path key={`w${i}`} d={`M${cx} ${ACK_Y}H${x(end)}`} stroke={LAT} strokeWidth={0.5} opacity={0.75 * waitO} />)
    }
    if (filled && !(intro && t < b.ok)) {
      const at = mode === "async" || intro ? ASYNC.came[i] : snapped ? semiAck : ack
      const pop = snapped ? (still ? 1 : spring(t, snapAt)) : 1
      const crossed = red
      acks.push(
        <g key={`a${i}`} opacity={intro ? introFade : 1}>
          <circle cx={x(at)} cy={ACK_Y} r={0.55 * pop * (1 + 0.5 * (isLost ? pulse(t, b.thought, 0.9) : 0))} fill={crossed ? ERR : OK} stroke="none" />
        </g>,
      )
    }
  }

  // ── what's around the strip ──
  const nowO = !intro && t >= b.travel - 0.2 ? enter(t, b.travel - 0.2, 0.5) * (1 - outro) : 0
  const bracketO = enter(t, b.behind, 0.4) * (1 - enter(t, b.asyncName, 0.5)) + (t >= b.times - 0.2 && t < b.sync - 0.6 ? enter(t, b.times - 0.2, 0.4) * (1 - enter(t, b.sync - 0.9, 0.4)) : 0)
  const bracketEnd = t >= b.times - 0.3 ? CRASH : sim
  const modeLabel = (() => {
    if (t < b.asyncName - 0.1) return null
    if (t < rewindAt + 0.4) return { text: "异步复制：主库写完就回「成功」", o: enter(t, b.asyncName - 0.1, 0.4) * (1 - enter(t, b.dies - 0.1, 0.3)) }
    if (t < b.semiName - 0.1) return { text: "同步复制：两台从库都写下，才回「成功」", o: enter(t, b.syncName - 0.1, 0.4) * (1 - enter(t, b.semiName - 0.4, 0.3)) }
    return { text: "半同步：最快的一台写下，就回「成功」", o: enter(t, b.semiName - 0.1, 0.4) }
  })()
  const formulaO = span(t, b.howMany - 0.1, b.sync - 0.6, 0.4, 0.4)
  const numbers = enter(t, b.thousand - 0.1, 0.4)
  const hundredPop = still ? 1 : t >= b.hundred ? lerp(1.35, 1, spring(t, b.hundred)) : 1

  return (
    <>
      <World cam={cam}>
        <Scene o={1 - 0.88 * outro}>
          <Svg>
            {/* the rows of the strip, drawn out from the boxes */}
            {[0, 1, 2].map((k) => (
              <path key={k} d={`M${X0 - 1} ${boxY[k]}H${lerp(X0 - 1, X1, k === 0 ? Math.max(rowsDrawn, intro ? 1 : 0) : rowsDrawn)}`} stroke={FAINT} strokeWidth={0.18} opacity={k === 0 ? enter(t, b.order - 0.3, 0.5) : splitP} />
            ))}
            <path d={`M${X0 - 1} ${ACK_Y}H${lerp(X0 - 1, X1, Math.max(rowsDrawn, intro ? 1 : 0))}`} stroke={FAINT} strokeWidth={0.12} strokeDasharray="0.5 0.6" opacity={enter(t, b.ok - 0.3, 0.5)} />
            {/* the boxes */}
            {[0, 1, 2].map((k) => {
              const down = (k === 0 && (crashed || introDead)) || (k === 2 && jammed)
              const o = k === 0 ? enter(t, 0.2, 0.6) : splitP
              return (
                <g key={k} opacity={o * (down ? 0.45 : 1)}>
                  <rect x={BX - BW / 2} y={boxY[k] - BH / 2} width={BW} height={BH} rx={1} fill="var(--background)" strokeWidth={k === 0 ? 0.45 : 0.28} />
                </g>
              )
            })}
            {(crashed || introDead) && (
              <path
                d={`M${BX - BW / 2 + 1} ${ROWS[0] - BH / 2 + 1}L${BX + BW / 2 - 1} ${ROWS[0] + BH / 2 - 1}M${BX + BW / 2 - 1} ${ROWS[0] - BH / 2 + 1}L${BX - BW / 2 + 1} ${ROWS[0] + BH / 2 - 1}`}
                stroke={ERR}
                strokeWidth={0.4}
                opacity={introDead ? (still ? 1 : spring(t, b.dead)) : crashP}
              />
            )}
            {cells}
            {acks}
            {/* now */}
            {nowO > 0 && (
              <g opacity={nowO}>
                <path d={`M${x(sim)} 7.6V42`} stroke={crashed ? ERR : MUTED} strokeWidth={0.25} strokeDasharray={crashed ? undefined : "0.8 0.6"} />
              </g>
            )}
            {/* the lag, behind now */}
            {bracketO > 0.01 && (
              <g opacity={bracketO} stroke={LAT} strokeWidth={0.3}>
                <path d={`M${x(bracketEnd - LAG)} 43V44.2H${x(bracketEnd)}V43`} />
              </g>
            )}
          </Svg>
          {/* names in the boxes */}
          {(["主库", "从库 A", "从库 B"] as const).map((name, k) => (
            <T key={name} x={BX} y={boxY[k]} size={2.4} weight={k === 0 ? 600 : 500} o={(k === 0 ? enter(t, 0.2, 0.6) : enter(t, b.followers - 0.4, 0.4)) * ((k === 0 && (crashed || introDead)) || (k === 2 && jammed) ? 0.45 : 1) * (1 - zoomed)}>
              {name}
            </T>
          ))}
          <T x={X0 - 1.2} y={ACK_Y} size={2.4} anchor="end" color={OK} o={enter(t, b.ok - 0.2, 0.4) * (1 - zoomed)}>
            成功
          </T>
          <T x={BX} y={ROWS[0] + 5.6} size={2.4} weight={600} color={ERR} o={((introDead ? enter(t, b.dead + 0.2) : 0) + (crashed ? enter(t, b.dies + 0.2) : 0)) * (1 - zoomed)}>
            挂了
          </T>
          <T x={BX} y={ROWS[2] + 5.6} size={2.4} weight={600} color={ERR} o={enter(t, b.stuck) * (1 - outro)}>
            卡住
          </T>
          {/* the cold open */}
          <T x={x(ASYNC.came[ORDER])} y={ROWS[0] + 5.2} size={2.4} color={orderGone ? ERR : MUTED} o={enter(t, b.order + 0.2) * (1 - enter(t, b.copies - 0.2, 0.4))}>
            {orderGone ? "没了" : "订单"}
          </T>
          <T x={x(ASYNC.came[ORDER]) - 1.6} y={ACK_Y - 3} size={2.4} anchor="end" color={OK} o={orderOk}>
            客户端收到「成功」
          </T>
          <T x={x(sim)} y={5.4} size={2.4} color={MUTED} o={nowO * (1 - enter(t, b.asyncName - 0.4, 0.3))}>
            现在
          </T>
          <T x={(x(bracketEnd - LAG) + x(bracketEnd)) / 2} y={46.8} size={2.4} color={LAT} weight={600} o={bracketO}>
            {t >= b.lagName - 0.2 ? "复制延迟 ≈ 100 ms" : "落后一点"}
          </T>
          <T x={band} y={ROWS[1] + 5.2} size={2.4} color={ERR} weight={600} o={enter(t, b.none) * (1 - enter(t, b.howMany - 0.3, 0.4))}>
            从库都没有
          </T>
        </Scene>
      </World>

      {/* outside the camera: the mode, the tally, the formula */}
      {modeLabel && (
        <T x={X0} y={4.2} size={2.8} anchor="start" weight={600} o={modeLabel.o * (1 - outro)}>
          {modeLabel.text}
        </T>
      )}
      <T x={X1} y={4.2} size={2.8} anchor="end" weight={600} color={ERR} o={tally}>
        <span className="tabular">3 笔回过「成功」的写，没了</span>
      </T>
      <T x={X1} y={47} size={2.8} anchor="end" weight={600} color={ERR} o={enter(t, b.stop) * (1 - enter(t, b.semiName - 0.3, 0.3))}>
        从库 B 卡住，写入全停了
      </T>
      <Scene o={formulaO}>
        <T x={60} y={51} size={3.2} o={1 - numbers}>
          丢多少 ≈{" "}
          <span style={{ color: REQ, fontWeight: 600, opacity: lerp(0.55, 1, enter(t, b.rate - 0.1, 0.3)) }}>写入速率</span> ×{" "}
          <span style={{ color: LAT, fontWeight: 600, opacity: lerp(0.55, 1, enter(t, b.times - 0.1, 0.3)) }}>复制延迟</span>
        </T>
        <T x={60} y={51} size={3.2} o={numbers} className="tabular">
          <span style={{ color: REQ, fontWeight: 600 }}>每秒 1000 次</span> × <span style={{ color: LAT, fontWeight: 600, opacity: enter(t, b.hundredMs - 0.1, 0.3) }}>100 ms</span>
          <span style={{ opacity: enter(t, b.hundred - 0.1, 0.2) }}>
            {" "}={" "}
            <span className="inline-block" style={{ color: ERR, fontWeight: 600, transform: `scale(${hundredPop})`, transformOrigin: "left center" }}>
              100 笔
            </span>
          </span>
        </T>
      </Scene>

      <Scene o={outro}>
        <T x={50} y={24} size={6} weight={600} dy={still ? 0 : (1 - enter(t, b.outro, 0.5)) * 1.6}>
          动手试试
        </T>
        <T x={50} y={32.5} size={2.8} color={MUTED} o={enter(t, b.drag)}>
          先切换确认方式，再拖复制延迟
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
  title: "主从复制与故障切换",
  audio,
  timing,
  poster: 31,
  Stage,
}

export default function LeaderFollowerFilm() {
  return <FilmPlayer film={film} />
}
