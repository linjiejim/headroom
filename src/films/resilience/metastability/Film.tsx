import { trace } from "@/lab/colors"
import { simulateQueue, snapshot, timeline, type SimRun } from "@/lab/sim"
import { LAMBDA, MU, SHED_FROM, TIMEOUT, TRIGGER_AT, optionsOf } from "@/widgets/resilience/metastable"
import { M, Scene, Svg, T, enter, lerp, span, spring, type FilmDef, type StageProps } from "../../kit"
import { FilmPlayer } from "../../FilmPlayer"
import timing from "./timing.json"
import audio from "./audio.mp3"

const REQ = trace.request
const LAT = trace.latency
const ERR = trace.error
const OK = trace.good
const CAP = trace.capacity
const MUTED = "var(--muted-foreground)"
const FAINT = "var(--faint-foreground)"

/*
 * 重试风暴与亚稳态, 64 s. One picture all the way: the service on top (clients → the queue → ten servers → answers in
 * time), and under it the timeline of the lab (attempts per second, answers in time, capacity), drawn up to "now".
 *
 *   the whole night in six seconds: the green line drops at the slowdown and never comes back        ← the cold open
 *   → "now" runs back to 5 s (the rewind carries it); 180 in, 200 capacity, 90% busy
 *   → the servers slow to a third: the queue grows (cause), the line climbs (effect)
 *   → requests that waited a second turn grey: their clients left and sent again (orange retries)
 *   → a server finishes a grey one: done, nobody wants it (hold)
 *   → the servers are fine again, yet the queue is all grey and every arrival brings three
 *   → 0.9 × 3 = 2.7 lands beside the line; the line stays up (hold)
 *   → a gate narrows the entrance, then the grey cells drop out of the queue (a burst) and the green line climbs back
 *   → the card.
 *
 * Two runs of the lesson's model (src/widgets/resilience/metastable.ts, 2 retries, a 2.5 s slowdown at 10 s): one
 * where nothing is done, one with load shed at the edge from 20 s and servers skipping requests whose client left.
 * The simulator can't switch a remedy on half way, so the picture follows the first run until the remedy is named
 * and the second after; up to 20 s both are stuck alike.
 */

const STUCK: SimRun = simulateQueue(optionsOf({ retries: 2, trigger: 2.5, remedy: "none" }))
const FIXED: SimRun = simulateQueue(optionsOf({ retries: 2, trigger: 2.5, remedy: "shed+drop" }))
const TL_STUCK = timeline(STUCK, 0, 40, 160)
const TL_FIXED = timeline(FIXED, 0, 40, 160)
const TRIGGER_END = TRIGGER_AT + 2.5

// ── layout ──────────────────────────────────────────────────────────────────
// system row centred y 14: 客户端 pill x 7; queue cells x 19 → 61 (oldest on the right); servers box x 64–80 (two rows
// of five slots); answers at x 91. Timeline: x 8 → 92 over 0–40 s, y 50 (0) → 28 (600 a second).
const SYS_Y = 14
const Q_X0 = 19
const Q_X1 = 61
const CELL = 1.1
const PITCH = 1.4
const SLOTS = Math.floor((Q_X1 - Q_X0) / PITCH)
const SRV_X = 64
const SRV_W = 16
const PX0 = 8
const PX1 = 92
const PY0 = 50
const PY1 = 28
const px = (s: number) => PX0 + (s / 40) * (PX1 - PX0)
const py = (v: number) => PY0 - (Math.min(600, v) / 600) * (PY0 - PY1)

function knots(t: number, ks: [number, number][]) {
  if (t <= ks[0][0]) return ks[0][1]
  for (let i = 1; i < ks.length; i++) {
    const [t1, v1] = ks[i]
    const [t0, v0] = ks[i - 1]
    if (t <= t1) return lerp(v0, v1, (t - t0) / Math.max(1e-6, t1 - t0))
  }
  return ks[ks.length - 1][1]
}

/** A series of the timeline up to sim time `upTo`, switching to the remedied run from `switchAt`. */
function path(pick: (tl: typeof TL_STUCK, b: number) => number, upTo: number, switchAt: number) {
  const pts: string[] = []
  for (let b = 0; b < TL_STUCK.t.length; b++) {
    const t = TL_STUCK.t[b] + TL_STUCK.dt / 2
    if (t > upTo) break
    const v = pick(t >= switchAt ? TL_FIXED : TL_STUCK, b)
    pts.push(`${pts.length ? "L" : "M"}${px(t).toFixed(2)} ${py(v).toFixed(2)}`)
  }
  return pts.join("")
}

function Stage({ t, b, still }: StageProps) {
  const sim = knots(t, [
    [b.night + 0.3, 0],
    [b.never - 0.2, 30],
    [b.rewind, 30],
    [b.rewind + 1.2, 5],
    [b.busy + 0.6, 9.6],
    [b.slowNow, 10],
    [b.queue + 0.8, 11.2],
    [b.second, 11.4],
    [b.again + 0.4, 12.0],
    [b.nobody, 12.4],
    [b.recovered, TRIGGER_END],
    [b.three + 0.3, 16.5],
    [b.forever + 0.6, 19],
    [b.gate - 0.2, 19.5],
    [b.drop, SHED_FROM],
    [b.drop + 1.6, 21.6],
    [b.normal, 27],
    [b.outro, 30],
  ])
  const fixed = t >= b.drop - 0.05
  const run = fixed ? FIXED : STUCK
  const intro = t < b.rewind
  const outro = enter(t, b.outro - 0.1, 0.6)

  // ── the service now ──
  const snap = snapshot(run, sim, true, 30_000)
  const waiting = snap.waiting[0]
  const expired = (i: number) => sim - run.arrive[i] > TIMEOUT
  const greyShown = t >= b.second - 0.1
  const slow = sim >= TRIGGER_AT && sim < TRIGGER_END
  const shown = waiting.slice(0, SLOTS)
  const more = waiting.length - shown.length
  const recentRetries = (() => {
    const bin = Math.floor(sim / TL_STUCK.dt)
    const tl = fixed ? TL_FIXED : TL_STUCK
    return bin >= 0 && bin < tl.t.length ? { firsts: tl.firsts[bin], retries: tl.retries[bin] } : { firsts: 0, retries: 0 }
  })()
  const gate = enter(t, b.gate, 0.5)
  const systemO = intro ? enter(t, 0.2, 0.6) * 0.35 + 0.65 * enter(t, 0.2, 0.6) : 1

  return (
    <>
      <Scene o={1 - 0.88 * outro}>
        <Svg>
          {/* ── the service ── */}
          <g opacity={systemO}>
            <rect x={2} y={SYS_Y - 2.6} width={10} height={5.2} rx={2.6} fill="var(--background)" strokeWidth={0.28} />
            <path d={`M12.4 ${SYS_Y}H${Q_X0 - 1}`} stroke={FAINT} strokeWidth={0.25} />
            <path d={`M${Q_X0 - 2} ${SYS_Y - 0.9}l1 0.9l-1 0.9`} stroke={FAINT} strokeWidth={0.25} />
            {/* the gate: shedding at the entrance */}
            {gate > 0.01 && (
              <g opacity={gate}>
                <path d={`M15 ${SYS_Y - 3.6}V${SYS_Y - lerp(3.6, 0.9, gate)}M15 ${SYS_Y + 3.6}V${SYS_Y + lerp(3.6, 0.9, gate)}`} stroke={CAP} strokeWidth={0.6} />
              </g>
            )}
            {/* the queue: the oldest on the right, next to the servers */}
            <rect x={Q_X0 - 0.6} y={SYS_Y - 2.2} width={Q_X1 - Q_X0 + 1.2} height={4.4} rx={0.6} fill="var(--background)" strokeWidth={0.22} />
            {shown.map((i, k) => {
              const x = Q_X1 - (k + 1) * PITCH + (PITCH - CELL) / 2
              const grey = greyShown && expired(i)
              return <rect key={i} x={x} y={SYS_Y - 1.4} width={CELL} height={2.8} rx={0.2} fill={grey ? "var(--background)" : REQ} stroke={grey ? MUTED : "none"} strokeWidth={0.15} />
            })}
            {/* the servers: ten slots, grey when the client already left */}
            <rect x={SRV_X} y={SYS_Y - 4} width={SRV_W} height={8} rx={0.8} fill="var(--background)" stroke={slow ? ERR : "currentColor"} strokeWidth={slow ? 0.45 : 0.28} />
            {snap.serving.map((i, k) => {
              const cx = SRV_X + 1.6 + (k % 5) * 3
              const cy = SYS_Y - 1.8 + Math.floor(k / 5) * 3.6
              const busy = i >= 0
              const grey = busy && greyShown && expired(i)
              return <rect key={k} x={cx - 1} y={cy - 1.2} width={2} height={2.4} rx={0.3} fill={!busy ? "var(--muted)" : grey ? "var(--background)" : REQ} stroke={grey ? MUTED : "none"} strokeWidth={0.15} />
            })}
            <path d={`M${SRV_X + SRV_W + 0.4} ${SYS_Y}H87`} stroke={FAINT} strokeWidth={0.25} />
            <path d={`M86 ${SYS_Y - 0.9}l1 0.9l-1 0.9`} stroke={FAINT} strokeWidth={0.25} />
          </g>
          {/* ── the timeline ── */}
          <g opacity={enter(t, 0.3, 0.6)}>
            <rect x={px(TRIGGER_AT)} y={PY1 - 1} width={px(TRIGGER_END) - px(TRIGGER_AT)} height={PY0 - PY1 + 1} fill={ERR} fillOpacity={0.08} stroke="none" />
            <path d={`M${PX0} ${PY0}H${PX1}`} stroke={FAINT} strokeWidth={0.2} />
            <path d={`M${PX0} ${py(MU)}H${PX1}`} stroke={CAP} strokeWidth={0.22} strokeDasharray="0.8 0.6" />
            <path d={path((tl, k) => tl.firsts[k] + tl.retries[k], sim, fixed ? SHED_FROM : Infinity)} stroke={REQ} strokeWidth={0.35} />
            <path d={path((tl, k) => tl.ok[k], sim, fixed ? SHED_FROM : Infinity)} stroke={OK} strokeWidth={0.45} />
            <path d={`M${px(sim)} ${PY1 - 1}V${PY0}`} stroke={MUTED} strokeWidth={0.2} strokeDasharray="0.6 0.5" />
          </g>
        </Svg>

        {/* service labels */}
        <T x={7} y={SYS_Y} size={2.4} o={systemO}>
          客户端
        </T>
        <T x={7} y={SYS_Y + 5} size={2.4} color={REQ} o={span(t, b.in - 0.1, b.again - 0.2, 0.3, 0.3)} className="tabular">
          每秒 <M>{LAMBDA}</M>
        </T>
        <T x={7} y={SYS_Y + 5} size={2.4} color={LAT} weight={600} o={span(t, b.again - 0.1, b.gate - 0.3, 0.3, 0.3)} className="tabular">
          <span className="inline-block" style={{ transform: `scale(${t >= b.three && t < b.three + 1 && !still ? lerp(1.25, 1, spring(t, b.three)) : 1})` }}>
            每秒 <M>{Math.round(recentRetries.firsts + recentRetries.retries)}</M>
          </span>
        </T>
        <T x={7} y={SYS_Y + 8} size={2.4} color={LAT} o={span(t, b.again, b.gate - 0.3, 0.3, 0.3)} className="tabular">
          含重试 <M>{Math.round(recentRetries.retries)}</M>
        </T>
        <T x={15} y={SYS_Y + 7.6} size={2.4} color={CAP} weight={600} o={gate * (1 - outro)}>
          限流
        </T>
        <T x={(Q_X0 + Q_X1) / 2} y={SYS_Y - 5} size={2.4} color={MUTED} o={enter(t, 0.3, 0.6)} className="tabular">
          排队 <M>{snap.inSystem - snap.serving.filter((i) => i >= 0).length}</M>
          {more > 0 ? "（画不下）" : ""}
        </T>
        <T x={(Q_X0 + Q_X1) / 2} y={SYS_Y + 5} size={2.4} color={MUTED} o={span(t, b.second, b.recovered, 0.3, 0.3)}>
          灰色：等了 1 秒以上，客户端已经走了
        </T>
        <T x={(Q_X0 + Q_X1) / 2} y={SYS_Y + 5} size={2.4} weight={600} color={MUTED} o={span(t, b.expired - 0.1, b.drop, 0.3, 0.3)}>
          全都过期了
        </T>
        <T x={(Q_X0 + Q_X1) / 2} y={SYS_Y + 5} size={2.4} weight={600} color={CAP} o={span(t, b.drop, b.normal + 0.5, 0.3, 0.3)}>
          过期的直接丢掉
        </T>
        <T x={SRV_X + SRV_W / 2} y={SYS_Y - 5.6} size={2.4} color={slow ? ERR : MUTED} weight={slow ? 600 : 400} o={enter(t, b.cap - 0.1, 0.3)} className="tabular">
          {slow ? (
            <>
              变慢 3 倍：每秒 <M>{Math.round(MU / 3)}</M>
            </>
          ) : (
            <>
              最多每秒 <M>{MU}</M>
            </>
          )}
        </T>
        <T x={SRV_X + SRV_W / 2} y={SYS_Y + 6} size={2.4} color={ERR} weight={600} o={span(t, b.nobody - 0.2, b.recovered, 0.2, 0.3)}>
          做完了，没人要
        </T>
        <T x={SRV_X + SRV_W / 2} y={SYS_Y + 6} size={2.4} color={OK} o={span(t, b.recovered, b.expired, 0.3, 0.3)}>
          速度恢复了
        </T>
        <T x={92} y={SYS_Y} size={2.4} color={OK} o={enter(t, 0.3, 0.6)} className="tabular">
          按时回答
        </T>
        <T x={92} y={SYS_Y + 3.4} size={2.4} weight={600} color={OK} o={enter(t, 0.3, 0.6)} className="tabular">
          <M>{Math.round((fixed ? TL_FIXED : TL_STUCK).ok[Math.max(0, Math.min(TL_STUCK.t.length - 1, Math.floor(sim / TL_STUCK.dt)))])}</M>/s
        </T>
        <T x={SRV_X + SRV_W / 2} y={SYS_Y + 9} size={2.4} color={MUTED} o={span(t, b.busy - 0.1, b.slowNow, 0.3, 0.3)} className="tabular">
          忙 <M>90%</M>
        </T>

        {/* timeline labels */}
        <T x={PX1} y={py(MU) - 1.6} size={2.4} anchor="end" color={CAP} o={enter(t, 0.3, 0.6)} className="tabular">
          处理能力 <M>200</M>
        </T>
        <T x={px(TRIGGER_AT) - 0.6} y={PY1 + 2.4} size={2.4} anchor="end" color={ERR} o={enter(t, b.stall - 0.3, 0.4) * (1 - enter(t, b.slowNow - 0.4, 0.3)) + enter(t, b.slowNow, 0.3)}>
          卡了 2.5 秒
        </T>
        <T x={PX0 + 16} y={PY1 - 2.4} size={2.4} anchor="start" color={REQ} o={enter(t, 0.3, 0.6)}>
          蓝：进来的（含重试）
        </T>
        <T x={PX0} y={PY1 - 2.4} size={2.4} anchor="start" color={OK} o={enter(t, 0.3, 0.6)}>
          绿：按时回答
        </T>
        <T x={px(22)} y={PY1 + 4} size={2.4} anchor="start" weight={600} color={ERR} o={span(t, b.never - 0.1, b.rewind + 0.2, 0.3, 0.4)}>
          再也没回来
        </T>
        <T x={px(19) + 1} y={PY1 + 6.6} size={3.2} anchor="start" weight={600} o={span(t, b.load - 0.1, b.gate - 0.2, 0.3, 0.4)} className="tabular">
          <M>
            0.9 × 3 ={" "}
            <span className="inline-block" style={{ color: ERR, transform: `scale(${still ? 1 : t >= b.times ? lerp(1.3, 1, spring(t, b.times)) : 1})`, transformOrigin: "left center", opacity: enter(t, b.times - 0.1, 0.2) }}>
              2.7
            </span>
          </M>{" "}
          倍处理能力
        </T>
        <T x={px(19) + 1} y={PY1 + 10.4} size={2.4} anchor="start" color={MUTED} o={span(t, b.forever - 0.1, b.gate - 0.2, 0.3, 0.4)}>
          进来的永远比处理得多
        </T>
        <T x={px(27) + 1} y={py(180) - 3.2} size={2.6} anchor="start" weight={600} color={OK} o={span(t, b.normal - 0.1, b.outro, 0.3, 0.3)}>
          回到正常
        </T>
        <T x={PX0} y={PY0 + 2.6} size={2.4} anchor="start" color={MUTED} o={enter(t, 0.3, 0.6)} className="tabular">
          <M>0</M>
        </T>
        <T x={PX1} y={PY0 + 2.6} size={2.4} anchor="end" color={MUTED} o={enter(t, 0.3, 0.6)} className="tabular">
          <M>40 s</M>
        </T>
      </Scene>

      <Scene o={outro}>
        <T x={50} y={24} size={6} weight={600} dy={still ? 0 : (1 - enter(t, b.outro, 0.5)) * 1.6}>
          动手试试
        </T>
        <T x={50} y={32.5} size={2.8} color={MUTED} o={enter(t, b.drag)}>
          先拖变慢的时长，找到那个门槛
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
  title: "重试风暴与亚稳态",
  audio,
  timing,
  poster: 44,
  Stage,
}

export default function MetastabilityFilm() {
  return <FilmPlayer film={film} />
}
