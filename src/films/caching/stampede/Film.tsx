import { trace } from "@/lab/colors"
import { BIN, FLUSH_AT, HORIZON, LAMBDA, STEADY_HIT, TIMEOUT, minHit, stampede, type StampedeRun } from "@/widgets/caching/stampede"
import { FilmPlayer } from "../../FilmPlayer"
import { M, Scene, Svg, T, World, camera, easeInOut, enter, lerp, spring, type FilmDef, type StageProps } from "../../kit"
import timing from "./timing.json"
import audio from "./audio.mp3"

const REQ = trace.request
const ERR = trace.error
const GOOD = trace.good
const CAP = trace.capacity
const LAT = trace.latency
const MUTED = "var(--muted-foreground)"
const FAINT = "var(--faint-foreground)"

/*
 * 击穿、雪崩与冷启动, 65 s. One world, two runs of the lab's own model (2000 requests a second, a cache that
 * hits 92%, a database that does 400 queries a second, 0.5 s timeout), the same seed, flushed at 15 s:
 *   the system, close up: the cache grid nearly full, a trickle to the database → the grid empties in a sweep
 *   (the flush), the stream to the database thickens, its queue overflows, answers come back hollow and fade
 *   (too late, nobody waiting) → the grid stays half full, the hit rate sticks at half → the camera pulls back
 *   and the chart below has been drawing all along: a flat line under the floor the database can live with,
 *   held → the camera pushes into the hottest key: 5000 a second × 0.2 s = 1000 identical queries → they merge
 *   into one → pull back, flush again, this time coalescing: a second line climbs back to 92%.
 *
 * Every rate on the stage is a bin of the runs (hit rate, queries per second, queue wait); the queue length
 * is Little's law on the database, wait × capacity. The hot-key burst is the narration's arithmetic, drawn.
 */

const CAPACITY = 400
const A = stampede({ flush: true, coalesce: false, capacity: CAPACITY })
const B = stampede({ flush: true, coalesce: true, capacity: CAPACITY })
const FLOOR = minHit(CAPACITY)

const binAt = (run: StampedeRun, key: keyof Pick<StampedeRun, "hit" | "ok" | "queries" | "dbWait">, sim: number) => {
  const a = run[key]
  const i = Math.max(0, Math.min(a.length - 1, Math.floor(sim / BIN)))
  const v = a[i]
  return Number.isFinite(v) ? v : 0
}

// ── geometry ─────────────────────────────────────────────────────────────────
// users pill (14, 15) 9 × 5 → stream y 15 from 18.5 to the cache's left edge 22.
// Cache box 22 … 43, y 7 … 23; a 10 × 6 grid of key cells (1.6, pitch 2), hottest top-left, from (23, 9).
// Misses leave the cache's right edge on y 13 to the queue (cells x 48 … 64, y 13); database box 68 … 80,
// y 8 … 18. Answers return on y 20.5 from 68 to 43. Readings below at y 27.
// Chart below: x 12 … 90 ↔ 0 … 45 simulated seconds, y 52 … 35 ↔ hit rate 0 … 100%.

const GRID = { x: 23, y: 9, cols: 10, rows: 6, pitch: 2, cell: 1.6 }
const CELLS = GRID.cols * GRID.rows
const Q = { x0: 48, cells: 8, pitch: 2, cell: 1.6, y: 13 }
const DB = { x0: 68, x1: 80, y0: 8, y1: 18 }
const CH = { x0: 12, x1: 90, y0: 52, y1: 35 }
const cx = (sim: number) => lerp(CH.x0, CH.x1, sim / HORIZON)
const cy = (h: number) => lerp(CH.y0, CH.y1, h)

/** Particles along a segment: particle i of `max` is shown while i < n, at a fixed phase, so the stream thickens without jumping. */
function stream(t: number, n: number, max: number, from: [number, number], to: [number, number], speed: number, color: string, hollow = false, fade = false) {
  const len = Math.hypot(to[0] - from[0], to[1] - from[1])
  return Array.from({ length: Math.min(max, Math.round(n)) }, (_, i) => {
    const phase = ((i * 0.618034) % 1) * len
    const d = (t * speed + phase) % len
    const p = d / len
    const x = lerp(from[0], to[0], p)
    const y = lerp(from[1], to[1], p)
    const o = fade ? Math.max(0, 1 - p * 1.6) : 1
    return <circle key={i} cx={x} cy={y} r={0.55} fill={hollow ? "var(--background)" : color} stroke={hollow ? color : "none"} strokeWidth={0.25} opacity={o} />
  })
}

function Stage({ t, b, still }: StageProps) {
  // ── clocks: run A from 5 s before the flush to near its end, then run B from its flush ──
  // run A: 1:1 up to the restart, held at the very instant of the flush while「空空如也」is said, then on
  const resume = b.rush - 0.2
  const simA = Math.min(HORIZON - 0.5, t < b.restart ? FLUSH_AT - (b.restart - t) : t < resume ? FLUSH_AT : FLUSH_AT + (t - resume) * 1.3)
  const bStart = b.again + 0.3
  const simB = FLUSH_AT + Math.max(0, t - bStart) * 1.6
  const onB = t >= bStart
  const run = onB ? B : A
  const sim = onB ? simB : simA
  const atFlush = !onB && t >= b.restart && t < resume
  const hit = atFlush ? 0 : binAt(run, "hit", sim)
  const queries = !onB && t >= b.restart && t < resume ? binAt(run, "queries", FLUSH_AT - 1) : binAt(run, "queries", sim)
  const wait = binAt(run, "dbWait", sim)
  const flushedAt = onB ? bStart : b.restart
  // the grid empties in a sweep when the cache restarts, then fills with the hit rate (hottest first)
  const sweep = still ? (t >= flushedAt ? 1 : 0) : easeInOut((t - flushedAt) / 0.45)
  const filled = t < flushedAt ? Math.round(hit * CELLS) : sweep < 1 ? Math.round((1 - sweep) * STEADY_HIT * CELLS) : atFlush ? 0 : Math.round(hit * CELLS)
  const queue = atFlush ? 0 : Math.round(wait * CAPACITY)
  const late = !atFlush && wait > TIMEOUT

  // ── camera ──
  const cam = camera(
    t,
    [
      { t: 0, x: 47, y: 16, zoom: 1.32 },
      { t: b.half + 0.3, x: 50, y: 28.125, zoom: 1, dur: 1.2 },
      { t: b.hot - 0.2, x: 31, y: 16, zoom: 2, dur: 1.1 },
      { t: b.again - 0.3, x: 50, y: 28.125, zoom: 1, dur: 1.1 },
    ],
    still,
  )
  // the system's labels hide before the push-in and come back once the camera has pulled out again
  const close = enter(t, b.hot - 0.3, 0.3) * (1 - enter(t, b.again + 0.7, 0.4))
  const closeText = enter(t, b.hot + 0.6, 0.4) * (1 - enter(t, b.again - 0.7, 0.3))
  const chartIn = enter(t, b.half + 1.4, 0.6)
  const outro = enter(t, b.outro - 0.1, 0.6)

  // ── the hot key's burst (close-up): 1000 identical queries, then merged into one ──
  const burst = enter(t, b.onek - 0.4, 0.3) * (1 - enter(t, b.again - 0.6, 0.3))
  const merge = still ? enter(t, b.same) : easeInOut((t - b.same + 0.2) / 0.9)
  // the burst sits under the cache box, the arithmetic to its right
  const BURST: [number, number] = [32.5, 26.8]
  const burstDots = Array.from({ length: 36 }, (_, i) => {
    const a = (i / 36) * Math.PI * 2
    const r0 = 1.2 + ((i * 7) % 5) * 0.55
    const spread: [number, number] = [BURST[0] + Math.cos(a) * r0, BURST[1] + Math.sin(a) * r0 * 0.55]
    const one: [number, number] = BURST
    const p = merge
    const x = lerp(spread[0], one[0], p)
    const y = lerp(spread[1], one[1], p)
    return <circle key={i} cx={x} cy={y} r={0.38} fill={LAT} stroke="none" opacity={burst * (i === 0 ? 1 : 1 - merge * 0.95)} />
  })

  // ── the chart: run A's line up to its clock; run B's from its flush ──
  const lineOf = (r: StampedeRun, upto: number, from = 0) => {
    const pts: string[] = []
    for (let i = Math.floor(from / BIN); i < r.hit.length; i++) {
      const s = (i + 0.5) * BIN
      if (s > upto) break
      pts.push(`${cx(s).toFixed(2)} ${cy(r.hit[i]).toFixed(2)}`)
    }
    return pts.length > 1 ? `M${pts.join("L")}` : ""
  }
  const aLine = lineOf(A, simA)
  const bLine = onB ? lineOf(B, simB, FLUSH_AT - BIN) : ""
  const recoveredB = FLUSH_AT + B.recovery

  const appear = enter(t, 0.2, 0.6)
  const hitColor = hit < FLOOR ? ERR : GOOD
  const land = (at: number) => (still ? 1 : lerp(1.3, 1, Math.min(1, Math.max(0, spring(t, at)))))

  return (
    <>
      <World cam={cam}>
        <Scene o={1 - 0.9 * outro}>
          <Svg>
            <g opacity={appear}>
              {/* users, cache, queue, database (only the cache stays in the close-up) */}
              <rect x={9.5} y={12.5} width={9} height={5} rx={2.5} fill="var(--background)" strokeWidth={0.28} opacity={1 - close} />
              <rect x={22} y={7} width={21} height={16} rx={1.2} fill="var(--background)" strokeWidth={0.28} />
              <g opacity={1 - close}>
              <path d={`M43 13 H${Q.x0 - 0.8}`} stroke={FAINT} strokeWidth={0.22} />
              <rect x={Q.x0 - 0.6} y={Q.y - 1.6} width={Q.cells * Q.pitch + 0.8} height={3.2} rx={0.6} fill="var(--background)" strokeWidth={0.22} stroke={queue > Q.cells ? ERR : "currentColor"} />
              {Array.from({ length: Q.cells }, (_, m) => (
                <rect key={m} x={Q.x0 + (Q.cells - 1 - m) * Q.pitch} y={Q.y - Q.cell / 2} width={Q.cell} height={Q.cell} rx={0.3} fill={m < queue ? REQ : "var(--muted)"} stroke="none" />
              ))}
              <path d={`M${Q.x0 + Q.cells * Q.pitch + 0.4} 13 H${DB.x0}`} stroke={FAINT} strokeWidth={0.22} />
              <path d={`M${DB.x0} ${DB.y0 + 1.2} V${DB.y1 - 1.2} A6 1.2 0 0 0 ${DB.x1} ${DB.y1 - 1.2} V${DB.y0 + 1.2}`} fill="var(--background)" strokeWidth={0.28} stroke={late ? ERR : "currentColor"} />
              <ellipse cx={(DB.x0 + DB.x1) / 2} cy={DB.y0 + 1.2} rx={6} ry={1.2} fill="var(--background)" strokeWidth={0.28} stroke={late ? ERR : "currentColor"} />
              <path d={`M${DB.x0} 20.5 H43`} stroke={FAINT} strokeWidth={0.18} strokeDasharray="0.6 0.6" />
              </g>
              {/* key cells, hottest first */}
              {Array.from({ length: CELLS }, (_, i) => {
                const green = close > 0.5 ? i > 0 && i < STEADY_HIT * CELLS : i < filled
                return (
                <rect
                  key={i}
                  x={GRID.x + (i % GRID.cols) * GRID.pitch}
                  y={GRID.y + Math.floor(i / GRID.cols) * GRID.pitch}
                  width={GRID.cell}
                  height={GRID.cell}
                  rx={0.3}
                  fill={green ? GOOD : "var(--muted)"}
                  opacity={green ? 0.85 : 1}
                  stroke={i === 0 && close > 0.5 ? LAT : "none"}
                  strokeWidth={0.3}
                />
                )
              })}
            </g>
            {/* streams */}
            <g opacity={appear * (1 - close)}>
              {stream(t, 10, 10, [18.5, 15], [22, 15], 6, REQ)}
              {stream(t, Math.max(1, queries / 90), 14, [43, 13], [Q.x0 - 0.8, 13], 5, REQ)}
              {stream(t, Math.min(CAPACITY, queries) / 70, 6, [DB.x0, 20.5], [43, 20.5], 9, late ? ERR : GOOD, late, late)}
            </g>
            {/* the chart */}
            <g opacity={chartIn * (1 - close)}>
              <path d={`M${CH.x0} ${CH.y0} H${CH.x1} M${CH.x0} ${CH.y0} V${CH.y1 - 1}`} stroke={FAINT} strokeWidth={0.22} />
              <path d={`M${CH.x0} ${cy(FLOOR)} H${CH.x1}`} stroke={ERR} strokeWidth={0.22} strokeDasharray="0.9 0.7" />
              <path d={`M${cx(FLUSH_AT)} ${CH.y0} V${CH.y1}`} stroke={FAINT} strokeWidth={0.2} strokeDasharray="0.6 0.6" />
              {aLine && <path d={aLine} stroke={ERR} strokeWidth={0.45} fill="none" opacity={onB ? 0.45 : 1} />}
              {bLine && <path d={bLine} stroke={GOOD} strokeWidth={0.5} fill="none" />}
            </g>
            <g opacity={close}>{burstDots}</g>
          </Svg>
          {/* system labels */}
          <Scene o={appear * (1 - close)}>
            <T x={14} y={15} size={2.4}>
              用户
            </T>
            <T x={32.5} y={4.6} size={2.6} weight={600}>
              缓存
            </T>
            <T x={74} y={4.6} size={2.6} weight={600}>
              数据库
            </T>
            <T x={32.5} y={27} size={3} weight={600} color={hitColor} o={enter(t, b.ninety - 0.1)} className="tabular" scale={land(b.ninety)}>
              命中 <M>{Math.round(hit * 100)}%</M>
            </T>
            <T x={74} y={23.5} size={2.4} color={late ? ERR : MUTED} weight={late ? 600 : undefined} o={enter(t, b.forty - 0.1)} className="tabular">
              收到 <M>{Math.round(queries)}</M> 次/秒
            </T>
            <T x={74} y={27} size={2.4} color={CAP} o={enter(t, b.forty - 0.1)} className="tabular">
              能做 <M>{CAPACITY}</M> 次/秒
            </T>
            <T x={56} y={8.6} size={2.4} weight={600} color={ERR} o={queue > Q.cells ? 1 : 0} className="tabular">
              排队 <M>{queue < 10_000 ? queue : `${(queue / 10_000).toFixed(1)} 万`}</M>
            </T>
            <T x={55.5} y={17.6} size={2.4} color={ERR} o={enter(t, b.gone - 0.2) * (1 - enter(t, b.past, 0.4)) * (late ? 1 : 0)}>
              回来时，人已经走了
            </T>
            <T x={74} y={30.5} size={2.4} color={CAP} weight={600} o={enter(t, b.eight - 0.1) * (1 - enter(t, b.restart - 0.2, 0.3))} className="tabular">
              按剩下的 <M>8%</M> 配
            </T>
            <T x={32.5} y={15} size={3.2} weight={600} color={ERR} o={enter(t, b.empty - 0.2) * (1 - enter(t, b.rush + 0.3, 0.4))}>
              空了
            </T>
            <T x={58} y={30.5} size={3.2} weight={600} color={ERR} o={enter(t, b.times - 0.1) * (1 - enter(t, b.longer + 0.6, 0.4))} className="tabular" scale={land(b.times)}>
              <M>1 ÷ 8% = 12.5</M> 倍
            </T>
          </Scene>
          {/* chart labels */}
          <Scene o={chartIn * (1 - close)}>
            <T x={CH.x0 - 1} y={cy(1)} size={2.4} anchor="end" color={MUTED} className="tabular">
              <M>100%</M>
            </T>
            <T x={CH.x0 - 1} y={cy(0)} size={2.4} anchor="end" color={MUTED} className="tabular">
              <M>0</M>
            </T>
            <T x={CH.x1} y={cy(FLOOR) + 1.9} size={2.4} anchor="end" color={ERR}>
              数据库扛得住的最低命中率
            </T>
            <T x={cx(FLUSH_AT)} y={CH.y0 + 2.6} size={2.4} color={MUTED}>
              清空
            </T>
            <T x={CH.x0} y={CH.y1 - 2.4} size={2.4} anchor="start" color={MUTED}>
              命中率
            </T>
            <T x={cx(simA)} y={cy(binAt(A, "hit", simA)) + 2.6} size={2.6} weight={600} anchor="end" color={ERR} o={enter(t, b.stand - 0.1) * (onB ? 0.5 : 1)} scale={land(b.stand)}>
              {onB ? "不合并：回不来" : "回不来"}
            </T>
            <T x={cx(recoveredB)} y={CH.y1 - 2.4} size={2.6} weight={600} anchor="start" color={GOOD} o={onB && simB >= recoveredB ? enter(t, b.back2 - 0.2) : 0} className="tabular" scale={land(b.back2)}>
              请求合并：<M>{Math.round(B.recovery)}</M> 秒后恢复
            </T>
          </Scene>
          {/* the close-up on the hottest key, in world units the camera doubles */}
          <Scene o={closeText}>
            <T x={22} y={5.4} size={1.3} anchor="start" weight={600} color={LAT}>
              最热的键过期了
            </T>
            <T x={44.5} y={11} size={1.3} anchor="start" color={MUTED} o={enter(t, b.fivek - 0.1)} className="tabular">
              <M>5000</M> 次/秒
            </T>
            <T x={44.5} y={13.6} size={1.3} anchor="start" color={MUTED} o={enter(t, b.twohundred - 0.1)} className="tabular">
              × <M>0.2</M> 秒
            </T>
            <T x={44.5} y={16.6} size={1.5} anchor="start" weight={600} color={LAT} o={enter(t, b.onek - 0.1) * (1 - enter(t, b.same + 0.6, 0.4))} className="tabular" scale={land(b.onek)}>
              = <M>1000</M> 个查询
            </T>
            <T x={44.5} y={16.6} size={1.5} anchor="start" weight={600} color={GOOD} o={enter(t, b.same + 0.7)} className="tabular" scale={land(b.same + 0.8)}>
              合并成 <M>1</M> 个
            </T>
          </Scene>
        </Scene>
      </World>

      <Scene o={outro}>
        <T x={50} y={24} size={6} weight={600} dy={still ? 0 : (1 - enter(t, b.outro, 0.5)) * 1.6}>
          动手试试
        </T>
        <T x={50} y={32.5} size={2.8} color={MUTED} o={enter(t, b.drag - 0.4)}>
          先清空缓存，再打开请求合并
        </T>
        <Svg>
          <g opacity={enter(t, b.drag)} transform={`translate(0 ${still ? 0 : Math.sin(t * 3.2) * 0.6})`} strokeWidth={0.45}>
            <path d="M50 38 V45 M47.6 42.6 L50 45 L52.4 42.6" />
          </g>
        </Svg>
      </Scene>
    </>
  )
}

/** For checking the film against its narration in the browser console. */
export const debug = { A, B, FLOOR, LAMBDA }

export const film: FilmDef = {
  title: "击穿、雪崩与冷启动",
  audio,
  timing,
  poster: 31.9,
  Stage,
}

export default function StampedeFilm() {
  return <FilmPlayer film={film} />
}
