import { HORIZON, LIMIT, rollingCount, simulateLimit, type LimitRun } from "@/widgets/resilience/limit"
import { FilmPlayer } from "../../FilmPlayer"
import { M, Scene, Svg, T, World, camera, clamp01, enter, lerp, type FilmDef, type StageProps } from "../../kit"
import { Axes, Big, ERR, FAINT, GOOD, MUTED, Outro, PAPER, REQ, THIRD, behindOutro, land, move, pathOf } from "../../parts"
import timing from "./timing.json"
import audio from "./audio.mp3"

/*
 * 限流. One burst, told three ways: the row of ticks is the same 200 requests throughout, only their colour changes.
 *
 *   the ticks and the whole-second boxes with their counters → the burst straddles the line between two boxes, both
 *   counters say 100, and the curve below (how many went through in the last second) climbs to nearly 200: held
 *   → the two boxes merge into one frame that slides along with the clock: the curve stays under 100
 *   → the camera pulls back to make room for a bucket on the left: tokens drip in, requests take them out; the curve goes
 *   over by exactly what was saved up.
 *
 * All of it is simulateLimit's: which tick is let through, the counts, the tokens left.
 */

const BUCKET = 100
const FIXED = simulateLimit("fixed", 200, BUCKET)
const SLIDE = simulateLimit("sliding", 200, BUCKET)
const TOKEN = simulateLimit("token", 200, BUCKET)
const curve = (run: LimitRun) => rollingCount(run).filter((_, i) => i % 2 === 0)
const CURVES = { fixed: curve(FIXED), slide: curve(SLIDE), token: curve(TOKEN) }
const CH = { x0: 12, x1: 90, y0: 50, y1: 28 }
const TOP = 220
const cx = (s: number) => lerp(CH.x0, CH.x1, s / HORIZON)
const cy = (v: number) => lerp(CH.y0, CH.y1, v / TOP)
const most = (c: [number, number][]) => Math.max(...c.map(([, v]) => v))
/** Tokens in the bucket at s: filled at LIMIT a second up to its size, one gone for each request let through. */
const LEVEL = (() => {
  const out: number[] = []
  let left = BUCKET
  let last = 0
  let k = 0
  for (let s = 0; s <= HORIZON; s += 0.02) {
    while (k < TOKEN.arrivals.length && TOKEN.arrivals[k] <= s) {
      left = Math.min(BUCKET, left + (TOKEN.arrivals[k] - last) * LIMIT)
      last = TOKEN.arrivals[k]
      if (TOKEN.allowed[k]) left = Math.max(0, left - 1)
      k++
    }
    out.push(Math.min(BUCKET, left + (s - last) * LIMIT))
  }
  return out
})()

function Stage({ t, b, still }: StageProps) {
  const mode = t < b.slide ? "fixed" : t < b.token ? "slide" : "token"
  const run = mode === "fixed" ? FIXED : mode === "slide" ? SLIDE : TOKEN
  // the clock of the run, once per way of counting
  const clock =
    mode === "fixed"
      ? t < b.first - 0.4 ? 0.82 * clamp01((t - b.fixed) / (b.first - 0.4 - b.fixed)) : t < b.second ? lerp(0.82, 1, clamp01((t - b.first + 0.4) / (b.second - b.first))) : t < b.window ? lerp(1, 1.1, clamp01((t - b.second) / 1.2)) : lerp(1.1, 3, move(t, b.twice + 0.6, 1.6, still))
      : mode === "slide" ? lerp(0, 3, clamp01((t - b.slide) / (b.token - b.slide - 0.6))) : t < b.spend ? lerp(0, 0.86, clamp01((t - b.take) / (b.spend - b.take))) : lerp(0.86, 3, clamp01((t - b.spend) / (b.price + 0.6 - b.spend)))
  const cam = camera(t, [{ t: 0, x: 50, y: 28.125 }, { t: b.token - 0.3, x: 37, y: 28.125, zoom: 0.78, dur: 1.1 }], still)
  const merge = move(t, b.slide - 0.1, 0.9, still)
  const c = CURVES[mode]
  const boxes = enter(t, b.fixed - 0.1, 0.5) * (1 - enter(t, b.token - 0.3, 0.4))
  const counts = [0, 1, 2].map((k) => FIXED.out.filter((x) => x >= k && x < k + 1 && x <= clock).length)
  const slideX = Math.max(0, clock - 1)
  const level = LEVEL[Math.min(LEVEL.length - 1, Math.floor(clock / 0.02))]
  const tokens = mode === "token" ? enter(t, b.token - 0.1, 0.5) : 0
  return (
    <>
      <Scene o={behindOutro(t, b.outro)}>
        <World cam={cam}>
          <Svg>
            <path d={`M${CH.x0} 18H${CH.x1}`} stroke={FAINT} strokeWidth={0.24} opacity={enter(t, 0.3)} />
            {run.arrivals.map((s, i) => {
              const seen = t < b.fixed ? s < 3 * clamp01((t - 0.3) / 1.5) : s <= clock
              return seen ? <path key={i} d={`M${cx(s)} 15.4V20.6`} stroke={t < b.fixed ? REQ : run.allowed[i] ? GOOD : ERR} strokeWidth={0.3} opacity={0.75} /> : null
            })}
            <g opacity={boxes}>
              {merge < 1 && [0, 1, 2].map((k) => <rect key={k} x={cx(k) + 0.3} y={12.6} width={cx(1) - cx(0) - 0.6} height={10.8} rx={1} fill="none" stroke="currentColor" strokeWidth={0.32} opacity={1 - merge} />)}
              {merge > 0 && <rect x={cx(slideX)} y={12.6} width={cx(1) - cx(0)} height={10.8} rx={1} fill={GOOD} fillOpacity={0.07} stroke={GOOD} strokeWidth={0.45} opacity={merge} />}
            </g>
            <Axes x0={CH.x0} x1={CH.x1} y0={CH.y0} y1={CH.y1 - 1} p={enter(t, b.fixed + 0.4, 0.7)} />
            <path d={`M${CH.x0} ${cy(LIMIT)}H${CH.x1}`} stroke={ERR} strokeWidth={0.3} strokeDasharray="1 0.8" opacity={enter(t, b.limit - 0.2)} />
            {mode !== "fixed" && <path d={pathOf(CURVES.fixed.map(([s, v]) => [cx(s), cy(v)] as const))} stroke={ERR} strokeWidth={0.4} fill="none" opacity={0.25} />}
            {t > b.fixed && <path d={pathOf(c.filter(([s]) => s <= clock).map(([s, v]) => [cx(s), cy(v)] as const))} stroke={mode === "fixed" ? ERR : mode === "slide" ? GOOD : THIRD} strokeWidth={0.6} fill="none" />}
            {tokens > 0 && (
              <g opacity={tokens}>
                <path d="M-10 27V46H4V27" fill={PAPER} strokeWidth={0.4} />
                <rect x={-9.7} y={45.7 - 18 * (level / BUCKET)} width={13.4} height={18 * (level / BUCKET)} fill={THIRD} fillOpacity={0.35} stroke="none" />
                {[0, 1, 2].map((i) => {
                  const p = (t * 1.6 + i / 3) % 1
                  return <circle key={i} cx={-3} cy={lerp(16, 27 + 18 * (1 - level / BUCKET), p)} r={0.8} fill={THIRD} stroke="none" />
                })}
              </g>
            )}
          </Svg>
          <T x={CH.x0} y={9} size={2.6} anchor="start" color={MUTED} o={enter(t, 0.4) * (1 - enter(t, b.fixed, 0.3))}>
            一阵突发的请求
          </T>
          {[0, 1, 2].map((k) => (
            <T key={k} x={cx(k + 0.5)} y={9.6} size={3} weight={600} color={counts[k] >= LIMIT - 4 ? ERR : undefined} o={boxes * (1 - merge)} className="tabular">
              第 <M>{k + 1}</M> 秒：<M>{counts[k]}</M>
            </T>
          ))}
          <T x={cx(slideX + 0.5)} y={9.6} size={3} weight={600} color={GOOD} o={boxes * enter(t, b.look - 0.1)}>
            过去这一秒
          </T>
          <T x={CH.x0 + 1} y={CH.y1 - 1} size={2.4} anchor="start" color={MUTED} o={enter(t, b.fixed + 0.6)}>
            过去 <M>1</M> 秒放过几个
          </T>
          <T x={CH.x1} y={cy(LIMIT) - 1.8} size={2.6} anchor="end" color={ERR} o={enter(t, b.limit)} className="tabular">
            说好的 <M>100</M>
          </T>
          <Big x={cx(1.5)} y={26.4} t={t} at={b.twice} until={b.slide} still={still} color={ERR} size={5.4} anchor="start">
            <M>{most(CURVES.fixed)}</M>
          </Big>
          <Big x={cx(2.05)} y={cy(140)} t={t} at={b.nogap} until={b.token - 0.2} still={still} color={GOOD} size={4}>
            压在 <M>100</M> 以下
          </Big>
          <T x={-3} y={12} size={3} weight={600} color={THIRD} o={enter(t, b.coin - 0.1)}>
            每秒 <M>100</M> 个
          </T>
          <T x={-3} y={50.4} size={3} weight={600} o={enter(t, b.save - 0.1)} className="tabular">
            攒着 <M>{Math.round(level)}</M> 个
          </T>
          <Big x={cx(1.12) + 2} y={cy(212)} t={t} at={b.loose} until={b.tell} still={still} color={THIRD} size={4} anchor="start">
            <M>{most(CURVES.token)}</M>：攒下的一次花掉
          </Big>
          <T x={cx(1.12) + 2} y={cy(212)} size={3.8} anchor="start" weight={600} color={ERR} o={enter(t, b.later - 0.2)} scale={land(t, b.later, still)}>
            <M>429</M>，过一会儿再来
          </T>
        </World>
      </Scene>
      <Outro t={t} at={b.outro} drag={b.drag} still={still}>
        同一阵突发，换四种算法
      </Outro>
    </>
  )
}

export const film: FilmDef = { title: "限流", audio, timing, poster: 24, Stage }

export default function RateLimitingFilm() {
  return <FilmPlayer film={film} />
}
