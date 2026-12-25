import { KEYS, lruCurve, popularity } from "@/widgets/caching/hitrate"
import { FilmPlayer } from "../../FilmPlayer"
import { M, Scene, Svg, T, clamp01, enter, lerp, type FilmDef, type StageProps } from "../../kit"
import { Axes, Big, Database, ERR, FAINT, GOOD, LAT, MUTED, Outro, REQ, Stream, behindOutro, during, move, pathOf } from "../../parts"
import timing from "./timing.json"
import audio from "./audio.mp3"

/*
 * 命中率与访问倾斜. One bar becomes everything that follows; nothing fades to an empty stage.
 *
 *   every read as one long bar: green what the cache answers, the red end what gets past it. 99% → 90%: the green
 *     hardly moves
 *   → out of the red end falls the stream to the database, ten times as thick
 *   → the green bar is cut into fifty pieces, one per hundred keys, that drop to a baseline and stand up as high as the
 *     share each really gets (Zipf, s = 1): the first is 53%
 *   → on the same axes the LRU curve rises over them; three sizes land on it, each twice the last (the burst)
 *   → held: 4× the memory, 19 points; then the gap above the curve turns red: what still gets past.
 */

const X0 = 12
const X1 = 88
const Y0 = 47
const Y1 = 13
const SHOWN = 5000
const BLOCKS = 50
const z = popularity(1)
const share = Array.from({ length: BLOCKS }, (_, i) => z.topShare((i + 1) * 100) - z.topShare(i * 100))
const CURVE = lruCurve(z, 120).filter(([c]) => c >= 20 && c <= SHOWN)
const hitAt = (size: number) => {
  const i = CURVE.findIndex(([c]) => c >= size)
  const [c0, h0] = CURVE[i - 1]
  const [c1, h1] = CURVE[i]
  return lerp(h0, h1, (size - c0) / (c1 - c0))
}
const cx = (keys: number) => lerp(X0, X1, keys / SHOWN)
const cy = (h: number) => lerp(Y0, Y1, h)
const SIZES = [1000, 2000, 4000]

function Stage({ t, b, still }: StageProps) {
  const drop = move(t, b.drop, 0.8, still)
  const hit = lerp(0.99, 0.9, drop)
  const split = move(t, b.zipf + 0.1, 1.4, still)
  const barOut = enter(t, b.zipf - 0.1, 0.4)
  const curve = move(t, b.curve - 0.1, 1.4, still)
  const at = [b.p1, b.p2, b.p3]
  const edge = X0 + (X1 - X0) * hit
  const leak = move(t, b.leak - 0.1, 0.8, still)
  const hot = enter(t, b.burst - 0.1, 0.3)
  const dbO = enter(t, b.base - 0.3) * (1 - barOut)
  return (
    <>
      <Scene o={behindOutro(t, b.outro)}>
        {/* the bar of all reads */}
        <Svg>
          <g opacity={enter(t, 0.3, 0.6)}>
            {Array.from({ length: BLOCKS }, (_, i) => {
              const w = ((X1 - X0) * 1) / BLOCKS
              const x = X0 + i * w
              const inBar = Math.min(w, Math.max(0, edge - x))
              const h = share[i] * (Y0 - Y1)
              const top = lerp(14, Y0 - h, split)
              return <rect key={i} x={x + 0.12 * split} y={top} width={lerp(inBar, w - 0.24, split)} height={lerp(7, h, split)} rx={0.25 * split} fill={split > 0.5 ? REQ : GOOD} fillOpacity={split > 0.5 && i > 0 && t > b.hundred - 0.1 ? 0.45 : 0.85} stroke="none" />
            })}
            <rect x={edge} y={14} width={X1 - edge} height={7} fill={ERR} stroke="none" opacity={1 - barOut} />
          </g>
          {dbO > 0 && (
            <g opacity={dbO}>
              <Stream t={t} from={[lerp(87.6, 84.2, drop), 21.4]} to={[84, 38.6]} n={t < b.ten - 0.2 ? lerp(1, 5, drop) : 14} color={ERR} speed={12} />
            </g>
          )}
          <Axes x0={X0} x1={X1} y0={Y0} y1={Y1 - 1} p={enter(t, b.zipf + 0.8, 0.8)} />
          {curve > 0 && <path d={pathOf(CURVE.filter(([c]) => c <= Math.max(60, SHOWN * curve)).map(([c, h]) => [cx(c), cy(h)] as const))} stroke={GOOD} strokeWidth={0.55} fill="none" />}
          {SIZES.map((s, i) => {
            const o = enter(t, at[i] - 0.05, 0.2)
            const y = cy(hitAt(s))
            return o > 0 ? (
              <g key={s} opacity={o}>
                <path d={`M${cx(s)} ${Y0}V${y}`} stroke={FAINT} strokeWidth={0.24} strokeDasharray="0.7 0.6" />
                {leak > 0 && <path d={`M${cx(s)} ${y - 1.2}V${lerp(y - 1.2, Y1, leak)}`} stroke={ERR} strokeWidth={0.9} />}
                <circle cx={cx(s)} cy={y} r={1.1} fill={GOOD} stroke="var(--background)" strokeWidth={0.3} />
              </g>
            ) : null
          })}
          {leak > 0 && <path d={`M${X0} ${Y1}H${X1}`} stroke={FAINT} strokeWidth={0.24} strokeDasharray="0.9 0.7" />}
        </Svg>
        <Database x={84} y={44} w={14} label="数据库" color={hot > 0.5 ? ERR : undefined} o={dbO} />

        {/* readings on the bar */}
        <T x={X0} y={10} size={2.8} anchor="start" color={MUTED} o={enter(t, 0.4) * (1 - barOut)}>
          所有的读，缓存答了多少
        </T>
        <T x={X0 + 30} y={17.5} size={4.2} weight={600} color="var(--background)" o={enter(t, b.high - 0.2) * (1 - barOut)} className="tabular">
          <M>{Math.round(hit * 100)}%</M>
        </T>
        <T x={X0 + 30} y={25.4} size={2.8} color={MUTED} o={during(t, b.nine - 0.1, b.base + 0.6)}>
          只差 <M className="tabular">9</M> 个点
        </T>
        <Big x={64} y={33} t={t} at={b.ten} until={b.broke + 0.2} still={still} color={ERR} size={7}>
          <M>×10</M>
        </Big>
        <T x={74} y={27.5} size={2.8} anchor="end" color={ERR} weight={600} o={enter(t, b.one - 0.1) * (1 - barOut)} className="tabular">
          漏下来的 <M>{t < b.tenth - 0.1 ? "1%" : "1% → 10%"}</M>
        </T>
        <T x={74} y={44} size={3.2} anchor="end" color={ERR} weight={600} o={enter(t, b.burst - 0.1) * (1 - enter(t, b.ask + 0.2, 0.3))}>
          照 1% 配的，扛不住 10%
        </T>
        <T x={44} y={36} size={3.6} weight={600} o={during(t, b.ask + 0.2, b.zipf - 0.2)}>
          凭什么挡得住？
        </T>

        {/* the keys by popularity */}
        <Big x={cx(150)} y={cy(share[0]) + 1.4} t={t} at={b.half} until={b.curve - 0.1} still={still} color={REQ} size={5.4} anchor="start">
          <M>{Math.round(share[0] * 100)}%</M>
        </Big>
        <T x={cx(150)} y={cy(share[0]) + 6.4} size={2.8} anchor="start" color={MUTED} o={during(t, b.hundred - 0.1, b.curve - 0.1)}>
          最热的 <M className="tabular">100</M> 个键
        </T>
        <T x={X1} y={Y0 + (t < b.curve - 0.1 ? 3 : 6.2)} size={2.4} anchor="end" color={MUTED} o={enter(t, b.sort - 0.2)}>
          {t < b.curve - 0.1 ? `键，从热到冷（一共 ${KEYS / 10_000} 万个）` : "缓存放得下几个键"}
        </T>

        {/* the curve */}
        <T x={X0 + 1.4} y={Y1 - 2.6} size={2.4} anchor="start" color={MUTED} o={enter(t, b.curve)}>
          命中率
        </T>
        {SIZES.map((s, i) => (
          <T key={s} x={cx(s) + 1.6} y={cy(hitAt(s)) + 3} size={3.4} anchor="start" weight={600} color={GOOD} o={enter(t, at[i], 0.2) * (1 - 0.65 * clamp01(leak))} className="tabular">
            <M>{Math.round(hitAt(s) * 100)}%</M>
          </T>
        ))}
        {SIZES.map((s, i) => (
          <T key={s} x={cx(s)} y={Y0 + 3} size={2.4} color={MUTED} o={enter(t, at[i], 0.2)} className="tabular">
            <M>{s}</M>
          </T>
        ))}
        <Big x={57.6} y={33} t={t} at={b.four} until={b.miss + 0.6} still={still} color={LAT} size={4}>
          内存 <M>×4</M>
        </Big>
        <Big x={57.6} y={38.6} t={t} at={b.nineteen} until={b.miss + 0.6} still={still} color={GOOD} size={3.4}>
          命中只 <M>+19</M> 个点
        </Big>
        {SIZES.map((s, i) => (
          <T key={s} x={cx(s) + 1.6} y={lerp(cy(hitAt(s)), Y1, 0.55)} size={3} anchor="start" weight={600} color={ERR} o={enter(t, b.leak + 0.3 + i * 0.12)} className="tabular">
            漏 <M>{100 - Math.round(hitAt(s) * 100)}%</M>
          </T>
        ))}
      </Scene>
      <Outro t={t} at={b.outro} drag={b.drag} still={still}>
        拖动缓存大小，看数据库还剩多少
      </Outro>
    </>
  )
}

export const film: FilmDef = { title: "命中率与访问倾斜", audio, timing, poster: 42, Stage }

export default function HitRateFilm() {
  return <FilmPlayer film={film} />
}
