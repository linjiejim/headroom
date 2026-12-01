import { trace } from "@/lab/colors"
import { CELEB_SHARE, FANOUT, FOLLOWS, pipelineTheory } from "@/widgets/cases/feed"
import { FilmPlayer } from "../../FilmPlayer"
import { M, Scene, Svg, T, easeInOut, enter, lerp, spring, type FilmDef, type StageProps } from "../../kit"
import timing from "./timing.json"
import audio from "./audio.mp3"

const REQ = trace.request
const LAT = trace.latency
const ERR = trace.error
const GOOD = trace.good
const MUTED = "var(--muted-foreground)"
const FAINT = "var(--faint-foreground)"

/*
 * 信息流, about 65 s. One picture: the author on the left, the push pipeline in the middle, the followers'
 * timelines as a grid on the right.
 *   a post lands beside the author → the pipeline appears and the post fans out, a dot flying into each of
 *   the 200 cells (200 writes) → one cell is the reader: it lights, one read → two bars, reads twenty times
 *   the posts → the grid thickens into a dense field, three million followers, and the author becomes a
 *   celebrity → a big block enters the pipeline and crawls across it, 15 s → ordinary posts pile up behind
 *   it at the entrance → the big block lifts out of the pipeline into the celebrity's own list above; the
 *   queued posts rush through → a curved arrow pulls the list into the reader's cell, reads 1 → 6, the list
 *   glows (it lives in the cache) → 「动手试试」.
 * Numbers from the news-feed lesson's model at 10 million daily users (pipelineTheory).
 */

const DAU = 10_000_000
const PIPE = pipelineTheory(DAU, true)
const CELEB = CELEB_SHARE * DAU

// ── geometry ─────────────────────────────────────────────────────────────────
const AX = 7
const AY = 28
const P0 = 25
const P1 = 56
const PY = 28
const PH = 7
const COLS = 20
const ROWS = 10
const GX = 63.5
const GY = 19.5
const PITCH = 1.7
const CELL = 1.15
const cellXY = (i: number): [number, number] => [GX + (i % COLS) * PITCH, GY + Math.floor(i / COLS) * PITCH]
const READER = 7 * COLS + 13
const LISTX = 44
/** The celebrity's followers: a dense field over the grid's area. */
const DENSE: [number, number][] = []
for (let r = 0; r < 19; r++) for (let c = 0; c < 38; c++) DENSE.push([GX - 0.3 + c * 0.89, GY - 0.4 + r * 0.89])
const LISTY = 11

function Stage({ t, b, still }: StageProps) {
  const appear = enter(t, 0.2, 0.6)
  const outro = enter(t, b.outro - 0.1, 0.6)
  const land = (at: number) => (still ? 1 : lerp(1.3, 1, Math.min(1, Math.max(0, spring(t, at)))))
  const pop = (at: number) => (still ? (t >= at ? 1 : 0) : Math.min(1.15, Math.max(0, spring(t, at))))
  const ease = (at: number, dur: number) => (still ? (t >= at ? 1 : 0) : easeInOut(Math.min(1, Math.max(0, (t - at) / dur))))

  const celeb = enter(t, b.million - 0.2, 0.8)
  const pipeOn = enter(t, b.pushing - 0.2, 0.6)
  // the 200 writes: one dot per cell, launched over 1.6 s
  const launch = (i: number) => b.stuff + (i / (COLS * ROWS)) * 1.6
  const filled = (i: number) => t >= launch(i) + 0.45
  // the celebrity's block: enters at b.rate, crawls until it is lifted out at b.nopush
  const crawl = ease(b.rate, b.nopush - b.rate + 0.4)
  const lifted = ease(b.nopush - 0.1, 0.9)
  const queued = (k: number) => pop(b.behind + k * 0.22)
  const flushed = ease(b.flows - 0.3, 1.0)
  const pullArrow = ease(b.pullit - 0.1, 0.9)
  const reads = t >= b.extra - 0.1 ? 6 : 1

  return (
    <>
      <Scene o={appear * (1 - 0.9 * outro)}>
        <Svg>
          {/* author */}
          <rect x={AX - 5} y={AY - 3.5} width={10} height={7} rx={1.4} fill="var(--background)" stroke={celeb > 0.5 ? LAT : "var(--foreground)"} strokeWidth={0.35} />
          {/* the post card beside the author */}
          <g opacity={enter(t, b.post - 0.1) * (1 - enter(t, b.stuff, 0.3))} transform={`translate(${AX + 7} ${AY}) scale(${pop(b.post)}) translate(${-(AX + 7)} ${-AY})`}>
            <rect x={AX + 5.5} y={AY - 1.5} width={3} height={3} rx={0.5} fill={REQ} stroke="none" />
          </g>
          {/* pipeline */}
          <g opacity={pipeOn}>
            <rect x={P0} y={PY - PH / 2} width={P1 - P0} height={PH} rx={1.2} fill="none" stroke={FAINT} strokeWidth={0.35} />
            <path d={`M${AX + 5} ${AY} H${P0}`} stroke={FAINT} strokeWidth={0.3} />
            <path d={`M${P1} ${PY} H${GX - 2}`} stroke={FAINT} strokeWidth={0.3} />
          </g>
          {/* the 200 dots in flight */}
          {t > b.stuff && t < b.stuff + 2.4 &&
            Array.from({ length: COLS * ROWS }, (_, i) => {
              const p = Math.min(1, Math.max(0, (t - launch(i)) / 0.45))
              if (p <= 0 || p >= 1) return null
              const [cx, cy] = cellXY(i)
              const x = lerp(P0, P1, Math.min(1, p * 2)) + (p > 0.5 ? (cx - P1) * (p - 0.5) * 2 : 0)
              const y = p > 0.5 ? lerp(PY, cy, (p - 0.5) * 2) : PY
              return <circle key={i} cx={x} cy={y} r={0.45} fill={REQ} stroke="none" />
            })}
          {/* the grid of timelines */}
          <g opacity={enter(t, b.fans - 0.4, 0.6) * (1 - celeb)}>
            {Array.from({ length: COLS * ROWS }, (_, i) => {
              const [x, y] = cellXY(i)
              const reader = i === READER && t >= b.refresh - 0.2
              return <rect key={i} x={x} y={y} width={CELL} height={CELL} rx={0.2} fill={filled(i) ? REQ : FAINT} opacity={filled(i) ? 0.85 : 0.5} stroke={reader ? GOOD : "none"} strokeWidth={0.45} />
            })}
          </g>
          <g opacity={celeb}>
            {DENSE.map(([x, y], i) => (
              <rect key={i} x={x} y={y} width={0.5} height={0.5} fill={FAINT} opacity={0.7} stroke="none" />
            ))}
            {(() => {
              const [x, y] = cellXY(READER)
              return <rect x={x} y={y} width={CELL} height={CELL} rx={0.2} fill={t >= b.flows ? REQ : FAINT} stroke={t >= b.pullit - 0.2 ? GOOD : "none"} strokeWidth={0.45} />
            })()}
          </g>
          {/* the celebrity's block: crawling through the pipeline, then lifted out to its own list */}
          {t >= b.rate - 0.2 && (
            <g opacity={enter(t, b.rate - 0.2, 0.4)}>
              <rect
                x={lerp(P0 + 0.6, LISTX - 7, lifted)}
                y={lerp(PY - PH / 2 + 0.6, LISTY - 2.6, lifted)}
                width={lerp((P1 - P0 - 1.2) * Math.max(0.04, crawl * (1 - lifted)) + 0.0001, 14, lifted)}
                height={lerp(PH - 1.2, 5.2, lifted)}
                rx={0.6}
                fill={LAT}
                opacity={0.85}
                stroke="none"
              />
            </g>
          )}
          {/* the celebrity's list, glowing once it is the hot one */}
          <g opacity={lifted}>
            <rect x={LISTX - 7.6} y={LISTY - 3.2} width={15.2} height={6.4} rx={1} fill="none" stroke={t >= b.hot - 0.1 ? GOOD : LAT} strokeWidth={t >= b.hot - 0.1 ? 0.55 : 0.35} />
          </g>
          {/* ordinary posts waiting at the entrance, then rushing through */}
          {t >= b.behind - 0.2 &&
            Array.from({ length: 4 }, (_, k) => {
              const q = queued(k)
              if (q <= 0) return null
              const x0 = P0 - 2.4 - k * 2.6
              const x = lerp(x0, GX + (READER % COLS) * PITCH, Math.min(1, Math.max(0, flushed * 1.2 - k * 0.04)))
              const y = lerp(PY, cellXY(READER)[1], Math.max(0, flushed * 1.2 - 0.6) / 0.6)
              return <rect key={k} x={x - 1} y={y - 1} width={2} height={2} rx={0.3} fill={REQ} opacity={flushed >= 0.98 ? 0 : 0.9} stroke="none" transform={`translate(${x} ${y}) scale(${Math.min(1, q)}) translate(${-x} ${-y})`} />
            })}
          {/* the pull: a curved arrow from the celebrity's list to the reader */}
          {pullArrow > 0 &&
            (() => {
              const [rx, ry] = cellXY(READER)
              const ex = rx + CELL / 2
              const ey = ry - 0.6
              const d = `M${LISTX + 7.6} ${LISTY} Q ${ex} ${LISTY - 2} ${ex} ${ey}`
              return <path d={d} fill="none" stroke={GOOD} strokeWidth={0.45} strokeDasharray="60" strokeDashoffset={60 * (1 - pullArrow)} />
            })()}
        </Svg>
        {/* words */}
        <T x={AX} y={AY + 0.9} size={2.4} weight={600} color={celeb > 0.5 ? LAT : undefined}>
          {celeb > 0.5 ? "大 V" : "作者"}
        </T>
        <T x={(P0 + P1) / 2} y={PY - PH / 2 - 2.2} size={2.4} color={MUTED} o={pipeOn}>
          推送
        </T>
        <T x={GX + (COLS * PITCH) / 2} y={GY - 3.4} size={2.4} color={MUTED} o={enter(t, b.fans - 0.2) * (1 - celeb)} className="tabular">
          <M>{FOLLOWS}</M> 个粉丝的时间线
        </T>
        <T x={GX + (COLS * PITCH) / 2} y={GY + ROWS * PITCH + 3.4} size={2.6} weight={600} color={LAT} o={celeb} className="tabular" scale={land(b.million)}>
          <M>{Math.round(CELEB / 1e4)}</M> 万个粉丝
        </T>
        <T x={GX + (COLS * PITCH) / 2} y={GY + ROWS * PITCH + 3.4} size={2.6} weight={600} color={REQ} o={enter(t, b.twohundred - 0.2) * (1 - enter(t, b.million - 0.3, 0.3))} className="tabular" scale={land(b.twohundred)}>
          写 <M>{FOLLOWS}</M> 次
        </T>
        <T x={GX + (COLS * PITCH) / 2} y={GY + ROWS * PITCH + 7.2} size={2.6} weight={600} color={GOOD} o={enter(t, b.once - 0.2) * (1 - enter(t, b.million - 0.3, 0.3))} className="tabular">
          读者：读 <M>1</M> 次
        </T>
        <T x={GX + (COLS * PITCH) / 2} y={GY + ROWS * PITCH + 11} size={2.6} weight={600} color={LAT} o={enter(t, b.pull200 - 0.2) * (1 - enter(t, b.million - 0.3, 0.3))} className="tabular" scale={land(b.pull200)}>
          拉：刷一次读 <M>{FOLLOWS}</M> 份
        </T>
        {/* reads vs posts */}
        <Scene o={enter(t, b.twenty - 0.3) * (1 - enter(t, b.million - 0.3, 0.4))}>
          <Svg>
            <rect x={P0} y={40.5} width={(P1 - P0) * 0.95} height={2.4} rx={0.4} fill={GOOD} opacity={0.8} stroke="none" />
            <rect x={P0} y={45} width={((P1 - P0) * 0.95) / 20} height={2.4} rx={0.4} fill={REQ} opacity={0.8} stroke="none" />
          </Svg>
          <T x={P0 - 1.2} y={42.6} size={2.4} anchor="end" color={GOOD}>
            刷首页
          </T>
          <T x={P0 - 1.2} y={47.1} size={2.4} anchor="end" color={REQ}>
            发帖
          </T>
          <T x={P0 + (P1 - P0) * 0.95 + 1.2} y={42.6} size={2.6} weight={600} anchor="start" color={GOOD} className="tabular" scale={land(b.twenty)}>
            <M>20</M> 倍
          </T>
        </Scene>
        {/* the slow push */}
        <T x={(P0 + P1) / 2} y={PY + PH / 2 + 3} size={2.4} color={MUTED} o={enter(t, b.rate - 0.2) * (1 - lifted)} className="tabular">
          每秒写 <M>{Math.round(FANOUT / 1e4)}</M> 万条
        </T>
        <T x={(P0 + P1) / 2} y={PY + PH / 2 + 7} size={3.2} weight={600} color={ERR} o={enter(t, b.fifteen - 0.1) * (1 - lifted)} className="tabular" scale={land(b.fifteen)}>
          推一条要 <M>{Math.round(PIPE.celeb)}</M> 秒
        </T>
        <T x={(P0 + P1) / 2} y={PY + PH / 2 + 11} size={2.4} color={ERR} o={enter(t, b.waiting - 0.2) * (1 - flushed)} className="tabular">
          普通帖子平均多等 <M>{PIPE.wait.toFixed(1)}</M> 秒
        </T>
        <T x={LISTX} y={LISTY + 0.9} size={2.4} weight={600} color="var(--background)" o={lifted}>
          大 V 的列表
        </T>
        <T x={LISTX} y={LISTY + 6.2} size={2.4} color={GOOD} o={enter(t, b.hot - 0.1)}>
          最热，在缓存里
        </T>
        <T x={GX + (COLS * PITCH) / 2} y={GY + ROWS * PITCH + 8} size={2.6} weight={600} color={GOOD} o={enter(t, b.pullit + 0.2)} className="tabular" scale={reads === 6 ? land(b.extra) : 1}>
          读者：读 <M>{reads}</M> 次
        </T>
      </Scene>

      <Scene o={outro}>
        <T x={50} y={24} size={6} weight={600} dy={still ? 0 : (1 - enter(t, b.outro, 0.5)) * 1.6}>
          动手试试
        </T>
        <T x={50} y={32.5} size={2.8} color={MUTED} o={enter(t, b.drag - 0.4)}>
          先选写时推，再把日活拖到一千万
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
export const debug = { PIPE, CELEB }

export const film: FilmDef = {
  title: "信息流",
  audio,
  timing,
  poster: 30,
  Stage,
}

export default function NewsFeedFilm() {
  return <FilmPlayer film={film} />
}
