import * as React from "react"
import { trace } from "@/lab/colors"
import { DB_SERVICE, DB_WORKERS, WRITE_SHARE, stationLoads, type PathSettings } from "@/widgets/method/bottleneck"
import { FilmPlayer } from "../../FilmPlayer"
import { M, Scene, Svg, T, easeInOut, enter, lerp, spring, type FilmDef, type StageProps } from "../../kit"
import timing from "./timing.json"
import audio from "./audio.mp3"

const REQ = trace.request
const WRITE = trace.third
const BW = trace.fourth
const LAT = trace.latency
const ERR = trace.error
const CAP = trace.capacity
const MUTED = "var(--muted-foreground)"
const FAINT = "var(--faint-foreground)"

/*
 * 找瓶颈, about 65 s. One picture the whole way: 拾光's read path as a row of stations (用户 → 应用 → 缓存 →
 * 数据库 → 从库, and the outbound link for images on the right), each with a utilisation bar under it against a
 * dashed 100% line. Nothing is swapped out; the bars move:
 *   the bars rise as each station is named → the database bar breaks through the line, 448% → a cache node
 *   lands on the arrow and the database bar falls to 77% → the "next" tag hops to the app servers, 90% →
 *   two more servers, 72% → the counter rolls to 30 000 and every bar jumps; the link and the database go
 *   red → a CDN lands in front of the link (its bar falls) and four replicas land beside the database: the
 *   read part of its bar drains into theirs, the write part stays above the line → the fixes' costs fly out
 *   of their nodes into a decision list → 「动手试试」.
 * Every number is stationLoads() from the bottleneck lesson's model, at the settings the narration names.
 */

const DB_CAP = DB_WORKERS / DB_SERVICE
interface Loads {
  app: number
  cache: number
  dbW: number
  dbR: number
  rep: number
  link: number
}
function loadsOf(s: PathSettings): Loads {
  const l = stationLoads(s)
  const get = (id: string) => l.find((x) => x.id === id)?.rho ?? 0
  const dbW = (s.traffic * WRITE_SHARE) / DB_CAP
  return { app: get("app"), cache: get("cache"), dbW, dbR: get("primary") - dbW, rep: get("replicas"), link: get("link") }
}
const S1 = loadsOf({ traffic: 6600, app: 8, hit: 0, replicas: 0, cdn: false })
const S2 = loadsOf({ traffic: 6600, app: 8, hit: 0.9, replicas: 0, cdn: false })
const S3 = loadsOf({ traffic: 6600, app: 10, hit: 0.9, replicas: 0, cdn: false })
const S4 = loadsOf({ traffic: 30_000, app: 40, hit: 0.9, replicas: 0, cdn: false })
const S5 = loadsOf({ traffic: 30_000, app: 40, hit: 0.9, replicas: 0, cdn: true })
const S6 = loadsOf({ traffic: 30_000, app: 40, hit: 0.9, replicas: 4, cdn: true })
const DB_NEED = 6600 * (1 + WRITE_SHARE)
const WRITES_AT_PUSH = 30_000 * WRITE_SHARE

// ── geometry ─────────────────────────────────────────────────────────────────
// Nodes on y 14 (10 × 6); bars under them from the baseline y 48, 14 units per 100% (the line at y 34), drawn
// at most to 170% with a jagged top; the value under the baseline.
const NY = 14
const NW = 10
const NH = 6
const X = { user: 6, app: 21, cache: 35, db: 49, rep: 63, cdn: 79, link: 93 }
const BASE = 48
const UNIT = 14
const TOP = 1.7
const BARW = 6

/** A value that steps through targets: each key eases from the previous target to its own. */
function track(t: number, keys: [number, number, number?][], still: boolean) {
  let v = 0
  for (const [at, to, dur = 0.8] of keys) {
    if (t < at) break
    v = lerp(v, to, still ? 1 : easeInOut(Math.min(1, (t - at) / dur)))
  }
  return v
}
const pct = (v: number) => `${Math.round(v * 100)}%`

function Node({ x, o = 1, scale = 1, hot, w = NW }: { x: number; o?: number; scale?: number; hot?: boolean; w?: number }) {
  if (o <= 0) return null
  return (
    <g opacity={o} transform={`translate(${x} ${NY}) scale(${scale}) translate(${-x} ${-NY})`}>
      <rect x={x - w / 2} y={NY - NH / 2} width={w} height={NH} rx={1} fill="var(--background)" stroke={hot ? ERR : "var(--foreground)"} strokeWidth={hot ? 0.45 : 0.3} />
    </g>
  )
}

function Bar({ x, parts, o = 1, hot }: { x: number; parts: { v: number; color: string; under?: string; mix?: number }[]; o?: number; hot?: boolean }) {
  const total = parts.reduce((a, p) => a + p.v, 0)
  if (o <= 0 || total <= 0) return null
  const shown = Math.min(total, TOP)
  let y = BASE
  let left = shown
  const rects = parts.map((p, i) => {
    const h = Math.min(p.v, left) * UNIT
    left -= Math.min(p.v, left)
    y -= h
    const r = { x: x - BARW / 2, y, width: BARW, height: Math.max(0, h), stroke: "none" }
    if (!p.under) return <rect key={i} {...r} fill={p.color} opacity={0.85} />
    return (
      <g key={i}>
        <rect {...r} fill={p.under} opacity={0.85} />
        <rect {...r} fill={p.color} opacity={0.85 * (p.mix ?? 0)} />
      </g>
    )
  })
  const cut = total > TOP
  const yTop = BASE - shown * UNIT
  return (
    <g opacity={o}>
      {rects}
      {cut && <path d={`M${x - BARW / 2} ${yTop + 0.6} l1 -1.2 l1 1.2 l1 -1.2 l1 1.2 l1 -1.2 l1 1.2`} stroke="var(--background)" strokeWidth={0.7} fill="none" />}
      {hot && <rect x={x - BARW / 2 - 0.4} y={yTop - 0.4} width={BARW + 0.8} height={shown * UNIT + 0.4} fill="none" stroke={ERR} strokeWidth={0.4} />}
    </g>
  )
}

const ADR: { from: keyof typeof X; text: string; color: string }[] = [
  { from: "cache", text: "缓存：数据可能旧 60 秒", color: "var(--foreground)" },
  { from: "rep", text: "从库：落后零点几秒，刚写的读不到", color: "var(--foreground)" },
  { from: "cdn", text: "CDN：删掉的图要等它过期", color: "var(--foreground)" },
  { from: "app", text: "加机器：每台都要钱", color: "var(--foreground)" },
  { from: "db", text: "主库的写：还没解决，下一步分片", color: ERR },
]

function Stage({ t, b, still }: StageProps) {
  const appear = enter(t, 0.2, 0.6)
  const outro = enter(t, b.outro - 0.1, 0.6)
  const land = (at: number) => (still ? 1 : lerp(1.3, 1, Math.min(1, Math.max(0, spring(t, at)))))
  const pop = (at: number) => (still ? (t >= at ? 1 : 0) : Math.min(1.15, Math.max(0, spring(t, at))))

  // loads over time
  const app = track(t, [[b.app, S1.app], [b.addtwo + 0.3, S3.app], [b.thirty, S4.app, 1.2]], still)
  const cache = track(t, [[b.addcache + 0.4, S2.cache], [b.thirty, S4.cache, 1.2]], still)
  const dbW = track(t, [[b.db, S1.dbW], [b.thirty, S4.dbW, 1.2]], still)
  const dbR = track(t, [[b.db, 1 - S1.dbW], [b.need, S1.dbR, 1], [b.ninety, S2.dbR], [b.thirty, S4.dbR, 1.2], [b.replicas + 0.3, S6.dbR, 1]], still)
  const rep = track(t, [[b.replicas + 0.3, S6.rep, 1]], still)
  const link = track(t, [[b.link, S1.link], [b.thirty, S4.link, 1.2], [b.cdn + 0.3, S5.link, 1]], still)
  const traffic = Math.round(track(t, [[0, 6600, 0.01], [b.thirty - 0.4, 30_000, 1.2]], still) / 100) * 100
  const servers = t >= b.forty - 0.2 ? 40 : t >= b.addtwo ? 10 : 8
  const db = dbW + dbR

  const cacheIn = pop(b.addcache)
  const repIn = pop(b.replicas)
  const cdnIn = pop(b.cdn)
  const recording = enter(t, b.price - 0.2, 0.6)
  const splitWrites = enter(t, b.replicas + 0.3, 1)
  // the counter opens large in the middle and docks top left when the stations arrive
  const dock = still ? (t >= b.app - 0.8 ? 1 : 0) : easeInOut(Math.min(1, Math.max(0, (t - (b.app - 0.9)) / 0.9)))
  const dim = 1 - 0.7 * recording

  // the station that is full, or the next one
  const loads: [keyof typeof X, number][] = [
    ["app", app],
    ["cache", cache],
    ["db", db],
    ["rep", rep],
    ["link", link],
  ]
  const nextOn = t >= b.move - 0.2 && t < b.addtwo + 0.3
  const next = loads.reduce((a, c) => (c[1] > a[1] ? c : a))
  const dbHot = db >= 1 && t >= b.over - 0.2
  const linkHot = link >= 1 && t >= b.red - 0.2

  const val = (k: keyof typeof X, v: number, at: number, hot: boolean) => (
    <T x={X[k]} y={BASE + 3.4} size={2.6} weight={hot ? 600 : 400} color={hot ? ERR : MUTED} o={enter(t, at) * dim} className="tabular">
      {pct(v)}
    </T>
  )

  return (
    <>
      <Scene o={appear * (1 - 0.9 * outro)}>
        <Svg>
          {/* the path */}
          <g stroke={FAINT} strokeWidth={0.3} fill="none" opacity={dim}>
            <path d={`M${X.user + 4.5} ${NY} H${X.app - NW / 2}`} opacity={enter(t, b.app - 0.3)} />
            <path d={`M${X.app + NW / 2} ${NY} H${X.db - NW / 2}`} opacity={enter(t, b.db - 0.3)} />
            <path d={`M${X.db + NW / 2} ${NY} H${X.rep - NW / 2}`} strokeDasharray="0.8 0.6" opacity={Math.min(1, repIn)} />
            <path d={`M${X.cdn + NW / 2} ${NY} H${X.link - NW / 2}`} strokeDasharray="0.8 0.6" opacity={Math.min(1, cdnIn)} />
          </g>
          <g>
            <Node x={X.user} w={9} o={enter(t, 0.3)} />
            <Node x={X.app} o={enter(t, b.app - 0.2)} />
            <Node x={X.cache} o={Math.min(1, cacheIn)} scale={Math.max(0.01, cacheIn)} />
            <Node x={X.db} w={11} o={enter(t, b.db - 0.2)} hot={dbHot} />
            <Node x={X.rep} o={Math.min(1, repIn)} scale={Math.max(0.01, repIn)} />
            <Node x={X.cdn} o={Math.min(1, cdnIn)} scale={Math.max(0.01, cdnIn)} />
            <Node x={X.link} o={enter(t, b.link - 0.2)} hot={linkHot} />
          </g>
          {/* the bars */}
          <g opacity={dim}>
            <path d={`M17 ${BASE} H97`} stroke={FAINT} strokeWidth={0.25} opacity={enter(t, b.app - 0.3)} />
            <path d={`M17 ${BASE - UNIT} H97`} stroke={CAP} strokeWidth={0.3} strokeDasharray="1 0.7" opacity={enter(t, b.limit - 0.2)} />
            <Bar x={X.app} parts={[{ v: app, color: REQ }]} />
            <Bar x={X.cache} parts={[{ v: cache, color: REQ }]} o={Math.min(1, cacheIn)} />
            <Bar x={X.db} parts={[{ v: dbW, color: WRITE, under: REQ, mix: splitWrites }, { v: dbR, color: REQ }]} hot={dbHot} />
            <Bar x={X.rep} parts={[{ v: rep, color: REQ }]} o={Math.min(1, repIn)} />
            <Bar x={X.link} parts={[{ v: link, color: BW }]} hot={linkHot} />
          </g>
        </Svg>
        {/* node labels */}
        <Scene o={1}>
          <T x={X.user} y={NY + 0.9} size={2.4} o={enter(t, 0.3)}>
            用户
          </T>
          <T x={X.app} y={NY + 0.9} size={2.4} o={enter(t, b.app - 0.2)}>
            应用
          </T>
          <T x={X.cache} y={NY + 0.9} size={2.4} o={Math.min(1, cacheIn)}>
            缓存
          </T>
          <T x={X.db} y={NY + 0.9} size={2.4} o={enter(t, b.db - 0.2)}>
            数据库
          </T>
          <T x={X.rep} y={NY + 0.9} size={2.4} o={Math.min(1, repIn)}>
            从库
          </T>
          <T x={X.cdn} y={NY + 0.9} size={2.4} o={Math.min(1, cdnIn)}>
            CDN
          </T>
          <T x={X.link} y={NY + 0.9} size={2.4} o={enter(t, b.link - 0.2)}>
            出口
          </T>
          <T x={X.app} y={NY + 6.2} size={2.4} color={MUTED} o={enter(t, b.app)} className="tabular" scale={t >= b.addtwo - 0.1 ? land(servers === 40 ? b.forty : b.addtwo) : 1}>
            {servers} 台
          </T>
          <T x={X.cache} y={NY + 6.2} size={2.4} color={MUTED} o={enter(t, b.ninety - 0.1)}>
            命中 90%
          </T>
          <T x={X.rep} y={NY + 6.2} size={2.4} color={MUTED} o={Math.min(1, repIn)}>
            4 台
          </T>
          <T x={X.cdn} y={NY + 6.2} size={2.4} color={MUTED} o={Math.min(1, cdnIn)}>
            命中 95%
          </T>
          <T x={X.link} y={NY + 6.2} size={2.4} color={MUTED} o={enter(t, b.link)}>
            图片
          </T>
          <T x={16} y={BASE - UNIT + 0.8} size={2.4} anchor="end" color={CAP} o={enter(t, b.limit - 0.2)}>
            上限
          </T>
          {/* tags above the nodes */}
          <T x={X.db} y={NY - 5.2} size={2.4} weight={600} color={ERR} o={dbHot ? enter(t, Math.max(b.over, t < b.thirty ? b.over : b.red) - 0.1) : 0}>
            到顶
          </T>
          <T x={X.link} y={NY - 5.2} size={2.4} weight={600} color={ERR} o={linkHot ? enter(t, b.red - 0.1) : 0}>
            到顶
          </T>
          <T x={X[next[0]]} y={NY - 5.2} size={2.4} weight={600} color={LAT} o={nextOn && next[1] < 1 ? enter(t, b.move - 0.2) : 0}>
            下一个
          </T>
        </Scene>
        {/* values under the bars */}
        <Scene o={1}>
          {val("app", app, b.app, app >= 1)}
          {cacheIn > 0 && val("cache", cache, b.addcache + 0.4, false)}
          {val("db", db, b.need, dbHot)}
          {repIn > 0 && val("rep", rep, b.replicas + 0.8, false)}
          {val("link", link, b.link, linkHot)}
          <T x={X.db + 4} y={BASE - (Math.min(dbW, TOP) * UNIT) / 2} size={2.4} weight={600} anchor="start" color={WRITE} o={enter(t, b.w2600 - 0.2) * dim} className="tabular">
            写 <M>{Math.round(WRITES_AT_PUSH / 100) * 100}</M> 次/秒
          </T>
        </Scene>
        {/* the counter and the readouts the narration names */}
        <Scene o={1}>
          <T x={lerp(29, 4, dock)} y={lerp(24, 4.6, dock)} size={lerp(5.2, 3, dock)} anchor="start" weight={600} o={enter(t, b.peak - 0.5)} className="tabular" scale={t >= b.thirty - 0.4 ? land(b.thirty + 0.8) : 1}>
            每秒 <M>{traffic.toLocaleString("en-US")}</M> 次看图
          </T>
          <T x={X.db} y={NY - 5.2} size={2.4} color={MUTED} o={enter(t, b.cap - 0.2) * (1 - enter(t, b.over - 0.3, 0.3))} className="tabular">
            上限 <M>{DB_CAP}</M> · 要扛 <M>{Math.round(DB_NEED / 100) * 100}</M>
          </T>
          <T x={X.db + 4.2} y={27} size={3.4} weight={600} anchor="start" color={ERR} o={enter(t, b.over - 0.1) * (1 - enter(t, b.ninety - 0.2, 0.4))} className="tabular" scale={land(b.over)}>
            是上限的 <M>{(S1.dbW + S1.dbR).toFixed(1)}</M> 倍
          </T>
        </Scene>
        {/* the decision list: each line flies out of its node */}
        <Scene o={recording}>
          <Svg>
            <rect x={53.5} y={21.5} width={45} height={26.5} rx={1.2} fill="var(--background)" stroke={FAINT} strokeWidth={0.3} opacity={0.96} />
          </Svg>
          <T x={56} y={25.4} size={2.6} weight={600} anchor="start">
            决策记录
          </T>
        </Scene>
        {ADR.map((r, i) => {
          const at = i === 0 ? b.stale - 0.2 : i === 1 ? b.lag - 0.2 : b.jot - 0.5 + (i - 2) * 0.3
          const p = enter(t, at, 0.4)
          if (p <= 0) return null
          const glow = still ? 0 : Math.max(0, 1 - Math.abs(t - at - 0.3) / 0.6)
          return (
            <React.Fragment key={i}>
              <Svg>
                <rect x={X[r.from] - (r.from === "db" ? 5.9 : 5.4)} y={NY - NH / 2 - 0.4} width={(r.from === "db" ? 11 : 10) + 0.8} height={NH + 0.8} rx={1.3} fill="none" stroke={r.color === ERR ? ERR : LAT} strokeWidth={0.5} opacity={glow} />
              </Svg>
              <T x={56} y={29.6 + i * 3.8} size={2.4} anchor="start" color={r.color} o={p} weight={i === 4 ? 600 : 400} dy={still ? 0 : (1 - easeInOut(p)) * 1.2}>
                {r.text}
              </T>
            </React.Fragment>
          )
        })}
      </Scene>

      <Scene o={outro}>
        <T x={50} y={24} size={6} weight={600} dy={still ? 0 : (1 - enter(t, b.outro, 0.5)) * 1.6}>
          动手试试
        </T>
        <T x={50} y={32.5} size={2.8} color={MUTED} o={enter(t, b.drag - 0.4)}>
          先把峰值拖到 30 000，看谁先红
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
export const debug = { S1, S2, S3, S4, S5, S6, DB_NEED, WRITES_AT_PUSH }

export const film: FilmDef = {
  title: "找瓶颈",
  audio,
  timing,
  poster: 40,
  Stage,
}

export default function BottlenecksFilm() {
  return <FilmPlayer film={film} />
}

