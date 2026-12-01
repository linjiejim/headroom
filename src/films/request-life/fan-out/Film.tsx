import * as React from "react"
import { trace } from "@/lab/colors"
import { dist, rng, type Rand } from "@/lab/random"
import { hedgeDelay } from "@/widgets/request-life/fanout"
import { FilmPlayer } from "../../FilmPlayer"
import { M, Scene, Svg, T, World, camera, clamp01, easeInOut, enter, glide, lerp, pulse, span, spring, type FilmDef, type StageProps } from "../../kit"
import timing from "./timing.json"
import audio from "./audio.mp3"

const REQ = trace.request
const LAT = trace.latency
const ERR = trace.error
const COPY = trace.second
const MUTED = "var(--muted-foreground)"
const FAINT = "var(--faint-foreground)"

/*
 * 扇出放大尾延迟, 66 s. One picture all the way through: a page's calls as a waterfall, time running left to
 * right, a sweep line that is "now". Nothing is replaced; every beat is the same waterfall doing something new.
 *
 *   one call: fast (10 ms), then the 1-in-100 slow one (300 ms)          ← the slow bar is the subject
 *   → the row splits into 100 rows, the page waits for the slowest       ← the split carries it
 *   → nine more pages flash past (a burst), a tally fills: 6 of 10 slow
 *   → the camera pulls back to the left half; 0.99¹⁰⁰ ≈ 37%, 1 − … ≈ 63%, backend 1% vs page 63% (a hold)
 *   → push back in; time zooms into the first 50 ms around the slow row; at p95 a copy goes out and wins
 *   → zoom out: every late call has its copy, the page is back to ~30 ms; 63% → 1%, +5% requests
 *   → overload: every bar stretches ×5, copies too → "try it below".
 *
 * The model is the lesson's (src/widgets/request-life/fanout.ts): a call is fast (lognormal, mean 10 ms) or,
 * with probability 1%, slow (lognormal, mean 300 ms); copies go out at the call's p95.
 */

const N = 100
const P = 0.01
const PAGES = 10
/** When a copy goes out, ms: the call's p95, about 20 ms. */
const D = hedgeDelay(P) * 1000
const FAST = dist.lognormal(10, 0.5)
const SLOW = dist.lognormal(300, 0.3)

interface Page {
  ms: number[]
  /** A copy's own duration for the calls still out at D, else 0. */
  copy: number[]
  slow: number[]
  max: number
  hedged: number
}

function makePage(r: Rand): Page {
  const ms: number[] = []
  const copy: number[] = []
  const slow: number[] = []
  for (let i = 0; i < N; i++) {
    const s = r() < P
    if (s) slow.push(i)
    ms.push((s ? SLOW : FAST).sample(r))
  }
  for (let i = 0; i < N; i++) copy.push(ms[i] > D ? (r() < P ? SLOW : FAST).sample(r) : 0)
  const max = Math.max(...ms)
  const hedged = Math.max(...ms.map((x, i) => (x > D ? Math.min(x, D + copy[i]) : x)))
  return { ms, copy, slow, max, hedged }
}

/**
 * The first seed whose ten pages tell the story at the lesson's rates: the first page has exactly one slow call,
 * about 300 ms, away from the edges, and its copies all come back fast; 6 of the 10 pages are slow (the model
 * says 63%).
 */
const { pages: BOOK, seed: SEED } = (() => {
  for (let seed = 1; seed < 5000; seed++) {
    const r = rng(seed)
    const pages = Array.from({ length: PAGES }, () => makePage(r))
    const p0 = pages[0]
    const slowPages = pages.filter((p) => p.slow.length > 0).length
    if (p0.slow.length !== 1 || slowPages !== 6) continue
    if (p0.max < 280 || p0.max > 320 || p0.slow[0] < 20 || p0.slow[0] > 80) continue
    if (p0.hedged > 40 || pages[1].slow.length === 0) continue
    return { pages, seed }
  }
  throw new Error("no seed")
})()
void SEED
const P0 = BOOK[0]
const J = P0.slow[0]

// ── the waterfall's frame ────────────────────────────────────────────────────
// page node: centre (11, 28), 11 × 6 → right port 16.5. Rows from y 9.5 to 46.1, time 0 at x 24.
// Axis labels at y 49. Tally of pages under the node: 5 × 2 dots from (6.5, 37).

const X0 = 24
const XMAX = 90
const NODE = { x: 11, y: 28, w: 11, h: 6 }
const ROW0 = 9.5
const ROWS_H = 36.6
const K_FULL = 0.18 // stage units per ms: 0–366 ms across
const K_ZOOM = 1.25 // 0–53 ms across
const rowY = (i: number) => ROW0 + (i + 0.5) * (ROWS_H / N)

/** Piecewise-linear clock through (t, value) knots, held at both ends. */
function knots(t: number, ks: [number, number][]) {
  if (t <= ks[0][0]) return ks[0][1]
  for (let i = 1; i < ks.length; i++) {
    const [t1, v1] = ks[i]
    const [t0, v0] = ks[i - 1]
    if (t <= t1) return lerp(v0, v1, (t - t0) / Math.max(1e-6, t1 - t0))
  }
  return ks[ks.length - 1][1]
}

function Stage({ t, b, still }: StageProps) {
  // ── phases ──
  const split = still ? enter(t, b.page, 0.01) : easeInOut((t - b.page - 0.35) / 1.3)
  const burstStart = b.more + 0.1
  const dt = (b.six - 0.1 - burstStart) / (PAGES - 1)
  const pageAt = (k: number) => burstStart + (k - 1) * dt
  const zoomIn = easeInOut((t - (b.hedge - 0.1)) / 1.1)
  const zoomOut = easeInOut((t - (b.result - 0.1)) / 1.0)
  const zoom = still ? (t >= b.hedge && t < b.result ? 1 : 0) : zoomIn * (1 - zoomOut)
  const k = Math.exp(lerp(Math.log(K_FULL), Math.log(K_ZOOM), zoom))
  const hedging = t >= b.result - 0.1 // every late call has its copy
  const over = glide(t, b.overload - 0.2, 1, 5, 1.2)
  const outro = enter(t, b.outro - 0.1, 0.6)

  // which page is on screen, and how far its clock has run (ms)
  let page = P0
  let pageIdx = 0
  let sweep = 0
  if (t < b.more + 0.1 || t >= b.hedge - 0.1) {
    const s0 = b.slowest - 0.55
    sweep = t < b.hedge - 0.1 ? clamp01((t - s0) / (b.done - s0)) * P0.max : 1e9
  } else {
    pageIdx = Math.min(PAGES - 1, Math.max(1, 1 + Math.floor((t - burstStart) / dt)))
    page = BOOK[pageIdx]
    sweep = 1e9
  }

  // the focus: the slow row lifted out, replayed in slow motion against the p95 line
  const focus = still ? (t >= b.hedge && t < b.result ? 1 : 0) : easeInOut((t - (b.hedge + 0.4)) / 1.0) * (1 - zoomOut)
  const copyDur = P0.copy[J]
  const focusClock = knots(t, [
    [b.p95 - 1.2, P0.ms[J]],
    [b.p95 - 0.85, 0],
    [b.p95 - 0.6, 0],
    [b.another, D],
    [b.first, D + copyDur],
    [b.first + 2, D + copyDur + 4],
  ])
  const inFocusPhase = t >= b.p95 - 1.2 && t < b.result + 0.4
  const replay = t >= b.p95 - 0.6 // after the rewind

  const x = (ms: number) => X0 + Math.min(ms * k, XMAX - X0)

  // camera: full frame, then the waterfall pulls back into the left half for the arithmetic, then back
  const cam = camera(
    t,
    [
      { t: 0, x: 50, y: 28.125, zoom: 1 },
      { t: b.math - 0.2, x: 94, y: 28.3, zoom: 0.52, dur: 1.1 },
      { t: b.hedge - 0.35, x: 50, y: 28.125, zoom: 1, dur: 1.0 },
    ],
    still,
  )

  // ── intro: one call, one row ──
  const intro = t < b.page + 2
  const fastP = clamp01((t - (b.one + 0.15)) / 0.12)
  const slowP = clamp01((t - (b.slow + 0.1)) / 1.2)
  const rewind = 1 - clamp01((t - b.page) / 0.35)
  const introMs = t < b.slow + 0.1 ? 10 * fastP : 300 * slowP * rewind

  const dimOthers = 1 - 0.85 * focus
  const rows: React.ReactNode[] = []
  if (t >= b.page) {
    for (let i = 0; i < N; i++) {
      // the rows grow out of the single row, the middle ones first
      const delay = (Math.abs(i - J) / N) * 0.5
      const s = still ? split : easeInOut((t - b.page - 0.35 - delay) / 0.9)
      const yFinal = rowY(i)
      const isFocus = i === J && pageIdx === 0
      const fy = isFocus ? lerp(yFinal, 22, focus) : yFinal
      const y = lerp(28, fy, s)
      const thin = page.ms[i] * over > 100 && !(hedging && page.copy[i] > 0) ? 0.55 : 0.24
      const h = isFocus ? lerp(lerp(3, thin, s), 3, focus) : lerp(3, thin, s)
      const o = s < 0.02 && i !== J ? 0 : isFocus ? 1 : dimOthers
      let ms = page.ms[i] * over
      let shown = Math.min(ms, sweep)
      if (isFocus && inFocusPhase && !hedging) shown = Math.min(ms, focusClock)
      const cDur = page.copy[i] * over
      const dOver = D * over
      const copied = page.copy[i] > 0 && (hedging || (isFocus && inFocusPhase && replay && focusClock > D))
      const copyEnd = copied ? (hedging ? Math.min(dOver + cDur, ms) : Math.min(D + cDur, focusClock)) : 0
      const won = copied && (hedging ? dOver + cDur < ms : replay && focusClock >= D + cDur)
      if (won) {
        ms = hedging ? dOver + cDur : D + cDur
        shown = Math.min(shown, isFocus && !hedging ? page.ms[i] : ms)
      }
      const slowNow = shown > 100
      const color = slowNow ? LAT : REQ
      if (o <= 0.01) continue
      rows.push(
        <g key={i} opacity={o}>
          {won && isFocus && !hedging ? (
            // the original, cancelled when the copy won: left as an outline
            <rect
              x={X0}
              y={y - h / 2}
              width={Math.max(0.01, x(Math.min(focusClock, D + copyDur)) - X0)}
              height={h}
              rx={Math.min(0.5, h / 3)}
              fill="none"
              stroke={MUTED}
              strokeWidth={0.18}
              strokeDasharray="0.6 0.5"
            />
          ) : (
            shown > 0 && <rect x={X0} y={y - h / 2} width={Math.max(0.05, x(shown) - X0)} height={h} rx={Math.min(0.5, h / 3)} fill={color} stroke="none" />
          )}
          {copied && copyEnd > D * (hedging ? over : 1) && (
            <rect
              x={x(D * (hedging ? over : 1))}
              y={isFocus && !hedging ? lerp(y, 29, focus) - h / 2 : y - h / 2}
              width={Math.max(0.05, x(copyEnd) - x(D * (hedging ? over : 1)))}
              height={h}
              rx={Math.min(0.5, h / 3)}
              fill={over > 1.5 && t > b.worse ? ERR : COPY}
              stroke="none"
            />
          )}
          {ms * k > XMAX - X0 && shown * k >= XMAX - X0 - 0.01 && h > 1 && <path d={`M${XMAX + 0.6} ${y - 1} l1.4 1 l-1.4 1`} stroke={color} strokeWidth={0.3} />}
        </g>,
      )
    }
  }

  // the page's own time: the slowest call so far, or the clock while one is still out
  const pageMs = (() => {
    if (t < b.page) return 0
    const final = (hedging ? page.hedged : page.max) * over
    if (inFocusPhase && !hedging) return 0
    return Math.min(final, sweep)
  })()
  const pageFinal = (hedging ? page.hedged : page.max) * over
  const pageDone = sweep >= pageFinal - 1e-6
  const pageLine = t >= b.slowest - 0.55 && !(inFocusPhase && !hedging) ? 1 - focus : 0

  // tally of pages: one dot per page once it has finished
  const tallyO = enter(t, b.done - 0.2) * (1 - enter(t, b.hedge - 0.3, 0.4))
  const finished = (kk: number) => (kk === 0 ? t >= b.done : t >= pageAt(kk))
  const slowCount = BOOK.filter((p, kk) => finished(kk) && p.slow.length > 0).length
  const doneCount = BOOK.filter((_, kk) => finished(kk)).length

  // axis ticks: two sets that slide with the scale, crossfading as it zooms
  const full = [0, 100, 200, 300]
  const fine = [0, 10, 20, 30, 40, 50]
  const axisO = enter(t, 0.4, 0.6)

  // the hedge readout, top right: 63% → 1%
  const rate = glide(t, b.to1 - 0.2, 63, 1, 0.9)

  return (
    <>
      <World cam={cam}>
        <Scene o={1 - 0.88 * outro}>
          <Svg>
            {/* page node and the fan of calls */}
            <g opacity={enter(t, 0.3, 0.6)}>
              <rect x={NODE.x - NODE.w / 2} y={NODE.y - NODE.h / 2} width={NODE.w} height={NODE.h} rx={1} fill="var(--background)" strokeWidth={0.3} />
              {t < b.page + 0.6 && <path d={`M${NODE.x + NODE.w / 2} 28 H${X0 - 0.6}`} stroke={FAINT} strokeWidth={0.22} opacity={1 - split} />}
              {t >= b.page &&
                Array.from({ length: N }, (_, i) => {
                  if (i % 3 !== 1 && i !== J) return null
                  const s = easeInOut((t - b.page - 0.35 - (Math.abs(i - J) / N) * 0.5) / 0.9)
                  const y = lerp(28, rowY(i), still ? split : s)
                  return <path key={i} d={`M${NODE.x + NODE.w / 2} 28 L${X0 - 0.6} ${y}`} stroke={FAINT} strokeWidth={0.07} opacity={0.6 * dimOthers} />
                })}
            </g>
            {/* intro: the one row */}
            {intro && introMs > 0 && <rect x={X0} y={26.5} width={introMs * K_FULL} height={3} rx={0.5} fill={introMs > 100 ? LAT : REQ} stroke="none" opacity={t < b.page ? 1 : rewind} />}
            {/* where each call starts: visible before any of them has come back */}
            <g opacity={enter(t, b.page + 0.6, 0.6) * dimOthers * (t < b.slowest ? 1 : 0.5)}>
              {Array.from({ length: N }, (_, i) => (
                <circle key={i} cx={X0} cy={lerp(28, rowY(i), still ? split : easeInOut((t - b.page - 0.35 - (Math.abs(i - J) / N) * 0.5) / 0.9))} r={0.16} fill={REQ} stroke="none" />
              ))}
            </g>
            {rows}
            {/* the p95 line, while zoomed */}
            <g opacity={enter(t, b.p95 - 0.15) * zoom}>
              <path d={`M${x(D)} 15 V33`} stroke={MUTED} strokeWidth={0.22} strokeDasharray="0.8 0.7" />
            </g>
            {/* the page's finishing line */}
            {pageLine > 0.01 && t >= b.page && (
              <g opacity={pageLine}>
                <path d={`M${x(pageMs)} 8.6 V47`} stroke={pageDone ? (pageFinal > 100 ? LAT : REQ) : MUTED} strokeWidth={0.28} strokeDasharray={pageDone ? undefined : "0.8 0.6"} />
              </g>
            )}
            {/* axis */}
            <g opacity={axisO}>
              <path d={`M${X0} 47.6 H${XMAX}`} stroke={FAINT} strokeWidth={0.2} />
              {full.map((m) => (
                <path key={`f${m}`} d={`M${x(m)} 47.6 v0.8`} stroke={FAINT} strokeWidth={0.2} opacity={(1 - zoom) * (m * k <= XMAX - X0 ? 1 : 0)} />
              ))}
              {fine.map((m) => (
                <path key={`z${m}`} d={`M${x(m)} 47.6 v0.8`} stroke={FAINT} strokeWidth={0.2} opacity={zoom} />
              ))}
            </g>
            {/* intro: 100 calls of one backend, one of them slow */}
            <g opacity={enter(t, b.hundred, 0.3) * (1 - enter(t, b.page, 0.4))}>
              {Array.from({ length: 100 }, (_, i) => {
                const cx = 62.6 + (i % 20) * 1.35
                const cy = 13.2 + Math.floor(i / 20) * 1.35
                const on = enter(t, b.hundred + (i / 100) * 0.8, 0.15)
                const bad = i === 47
                return <circle key={i} cx={cx} cy={cy} r={bad ? 0.5 + 0.3 * pulse(t, b.slow, 0.8) : 0.42} fill={bad && t >= b.slow - 0.3 ? LAT : REQ} stroke="none" opacity={on} />
              })}
            </g>
            {/* tally of pages */}
            <g opacity={tallyO}>
              {BOOK.map((p, kk) => {
                const cx = 6.6 + (kk % 5) * 2.2
                const cy = 41.4 + Math.floor(kk / 5) * 2.4
                const on = finished(kk)
                return <circle key={kk} cx={cx} cy={cy} r={0.75} fill={on ? (p.slow.length ? LAT : REQ) : "var(--muted)"} stroke="none" opacity={on ? 1 : 0.6} />
              })}
            </g>
          </Svg>

          <T x={NODE.x} y={NODE.y} size={2.4} o={enter(t, 0.3, 0.6) * (1 - enter(t, b.page, 0.3))}>
            调用方
          </T>
          <T x={X0} y={23.8} size={2.4} anchor="start" color={MUTED} o={enter(t, b.one) * (1 - enter(t, b.page, 0.3))}>
            调一次后端
          </T>
          <T x={NODE.x} y={NODE.y} size={2.4} o={enter(t, b.page + 0.1, 0.4)}>
            页面
          </T>
          {/* intro labels */}
          <T x={X0 + 10 * K_FULL + 1.6} y={28} size={2.6} anchor="start" weight={600} color={REQ} o={enter(t, b.one + 0.3) * (1 - enter(t, b.slow, 0.3))} className="tabular">
            <M>10 ms</M>
          </T>
          <T x={X0 + 300 * K_FULL + 1.6} y={28} size={2.6} anchor="start" weight={600} color={LAT} o={enter(t, b.slow + 1.2) * (1 - enter(t, b.page, 0.3))} className="tabular">
            <M>300 ms</M>
          </T>
          <T x={75.6} y={9.8} size={2.4} color={MUTED} o={enter(t, b.hundred, 0.3) * (1 - enter(t, b.page, 0.4))}>
            <span className="tabular">100 次调用，1 次慢</span>
          </T>
          {/* the fan */}
          <T x={NODE.x} y={NODE.y + 5.6} size={2.4} color={MUTED} o={enter(t, b.many) * (1 - enter(t, b.hedge - 0.3, 0.4))} className="tabular">
            100 个后端
          </T>
          <T
            x={x(pageMs)}
            y={6.4}
            size={2.6}
            weight={600}
            color={pageDone && pageFinal > 100 ? LAT : REQ}
            o={pageLine * enter(t, b.slowest - 0.4) * (pageMs > 0.5 ? 1 : 0) * (1 - outro)}
            className="tabular"
          >
            <span style={{ display: "inline-block", transform: `scale(${pageDone && t < b.hedge ? lerp(1.25, 1, spring(t, b.done)) : 1})` }}>
              页面 <M>{Math.round(pageMs)} ms</M>
            </span>
          </T>
          <T x={NODE.x} y={38.5} size={2.4} color={MUTED} o={tallyO} className="tabular">
            {doneCount} 个页面
          </T>
          <T x={NODE.x} y={47.6} size={2.6} weight={600} color={LAT} o={tallyO * enter(t, b.done)} className="tabular">
            <span style={{ display: "inline-block", transform: `scale(${t >= b.six ? lerp(1.3, 1, spring(t, b.six)) : 1})` }}>慢 {slowCount}</span>
          </T>
          {/* axis labels */}
          {full.map((m) => (
            <T key={`f${m}`} x={x(m)} y={50} size={2.2} color={MUTED} o={axisO * (1 - zoom) * (m * k <= XMAX - X0 ? 1 : 0)} className="tabular">
              <M>{m === 300 ? "300 ms" : m}</M>
            </T>
          ))}
          {fine.map((m) => (
            <T key={`z${m}`} x={x(m)} y={50} size={2.2} color={MUTED} o={axisO * zoom} className="tabular">
              <M>{m === 50 ? "50 ms" : m}</M>
            </T>
          ))}
          {/* hedging, zoomed in */}
          <T x={50} y={5.2} size={3.4} weight={600} o={enter(t, b.hedgeName) * (1 - enter(t, b.result - 0.2, 0.4))}>
            对冲请求
          </T>
          <T x={x(D)} y={13.4} size={2.4} color={MUTED} o={enter(t, b.p95) * zoom} className="tabular">
            <M>p95 ≈ {Math.round(D)} ms</M>
          </T>
          <T x={X0 - 1.4} y={22} size={2.4} anchor="end" color={MUTED} o={focus * enter(t, b.copy)}>
            原请求
          </T>
          <T x={X0 - 1.4} y={29} size={2.4} anchor="end" color={COPY} weight={600} o={focus * enter(t, b.another)}>
            副本
          </T>
          <T x={x(D + copyDur) + 1.6} y={29} size={2.6} anchor="start" weight={600} color={COPY} o={focus * enter(t, b.first)} className="tabular">
            <M>{Math.round(D + copyDur)} ms</M> 先回来
          </T>
          <T x={x(D + copyDur) + 1.6} y={22} size={2.4} anchor="start" color={MUTED} o={focus * enter(t, b.first + 0.5)}>
            原请求取消
          </T>
          {/* after: every late call hedged */}
          <T x={95} y={4.6} size={2.6} anchor="end" color={MUTED} o={enter(t, b.from63 - 0.2) * (1 - enter(t, b.overload - 0.4, 0.4))} className="tabular">
            慢页面{" "}
            <span className="font-semibold" style={{ color: rate > 10 ? LAT : REQ }}>
              {Math.round(rate)}%
            </span>
          </T>
          <T x={x(D) + 2} y={42} size={2.6} anchor="start" weight={600} color={COPY} o={enter(t, b.extra) * (1 - enter(t, b.overload - 0.4, 0.4))} className="tabular">
            多发 <M>5%</M> 的请求
          </T>
          {/* overload */}
          <T x={95} y={4.6} size={2.6} anchor="end" weight={600} color={ERR} o={enter(t, b.overload) * (1 - outro)}>
            整层过载：每次调用都慢 5 倍
          </T>
          <T x={95} y={8.4} size={2.4} anchor="end" weight={600} color={ERR} o={enter(t, b.same) * (1 - outro)}>
            副本也一样慢，还会更堵
          </T>
        </Scene>
      </World>

      {/* the arithmetic, in the right half while the waterfall waits on the left */}
      <Scene o={span(t, b.math - 0.1, b.hedge - 0.45, 0.4, 0.4)}>
        <Odds t={t} b={b} />
      </Scene>

      <Scene o={outro}>
        <T x={50} y={24} size={6} weight={600} dy={still ? 0 : (1 - enter(t, b.outro, 0.5)) * 1.6}>
          动手试试
        </T>
        <T x={50} y={32.5} size={2.8} color={MUTED} o={enter(t, b.drag)}>
          拖动扇出数，再打开对冲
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

/** 0.99¹⁰⁰ ≈ 37% all fast, so 63% have at least one slow call; then the backend's 1% next to the page's 63%. */
function Odds({ t, b }: Pick<StageProps, "t" | "b">) {
  const L = 53
  const TRACK = 26
  const backend = easeInOut((t - (b.backend + 0.1)) / 0.6)
  const user = easeInOut((t - (b.user - 0.2)) / 1.1)
  return (
    <>
      <T x={L} y={9} size={2.6} anchor="start" color={MUTED} o={enter(t, b.allFast - 0.2)}>
        100 个全都快
      </T>
      <T x={L} y={14.2} size={4.2} anchor="start" o={enter(t, b.pow - 0.1)} className="tabular">
        <M>
          0.99<sup>100</sup>
          <span style={{ opacity: enter(t, b.only) }}> ≈ 37%</span>
        </M>
      </T>
      <T x={L} y={21.4} size={2.6} anchor="start" color={MUTED} o={enter(t, b.rest)}>
        至少一个慢，页面就慢
      </T>
      <T x={L} y={26.6} size={4.2} anchor="start" o={enter(t, b.rest + 0.3)} className="tabular">
        <M>
          1 − 0.99<sup>100</sup> ≈{" "}
          <span className="inline-block font-semibold" style={{ color: LAT, transform: `scale(${t >= b.rest + 0.6 ? lerp(1.3, 1, spring(t, b.rest + 0.6)) : 1})`, transformOrigin: "left center" }}>
            63%
          </span>
        </M>
      </T>
      <Svg>
        <g stroke="none">
          <rect x={L + 9} y={34.6} width={TRACK} height={2.8} rx={0.6} fill="var(--muted)" opacity={enter(t, b.backend - 0.2)} />
          <rect x={L + 9} y={34.6} width={Math.max(0.35, TRACK * 0.01) * backend} height={2.8} rx={0.3} fill={LAT} opacity={backend > 0.01 ? 1 : 0} />
          <rect x={L + 9} y={41.6} width={TRACK} height={2.8} rx={0.6} fill="var(--muted)" opacity={enter(t, b.user - 0.4)} />
          <rect x={L + 9} y={41.6} width={TRACK * 0.634 * user} height={2.8} rx={0.6} fill={LAT} opacity={user > 0.01 ? 1 : 0} />
        </g>
      </Svg>
      <T x={L} y={36} size={2.6} anchor="start" color={MUTED} o={enter(t, b.backend - 0.2)}>
        调用
      </T>
      <T x={L + 9 + TRACK + 1.4} y={36} size={2.8} anchor="start" weight={600} color={LAT} o={enter(t, b.backend + 0.4)} className="tabular">
        <M>1%</M>
      </T>
      <T x={L} y={43} size={2.6} anchor="start" color={MUTED} o={enter(t, b.user - 0.4)}>
        页面
      </T>
      <T x={L + 9 + TRACK + 1.4} y={43} size={2.8} anchor="start" weight={600} color={LAT} o={enter(t, b.user + 0.7)} className="tabular">
        <M>63%</M>
      </T>
      <T x={L + 9 + TRACK / 2} y={49.4} size={2.6} anchor="middle" weight={600} o={enter(t, b.daily)}>
        后端的尾巴，成了用户的常态
      </T>
    </>
  )
}

export const film: FilmDef = {
  title: "扇出放大尾延迟",
  audio,
  timing,
  poster: 10.6,
  Stage,
}

export default function FanOutFilm() {
  return <FilmPlayer film={film} />
}
