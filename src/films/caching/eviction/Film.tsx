import { HORIZON, SCAN, SHIFT, normalTimeline, runPolicy } from "@/widgets/caching/eviction"
import { FilmPlayer } from "../../FilmPlayer"
import { M, Scene, Svg, T, enter, lerp, type FilmDef, type StageProps } from "../../kit"
import { Axes, ERR, FAINT, GOOD, MUTED, Outro, PAPER, REQ, SEC, behindOutro, during, land, move, pathOf } from "../../parts"
import timing from "./timing.json"
import audio from "./audio.mp3"

/*
 * 淘汰策略. Two shelves of twelve cells above, the hit rates of the same run below, and one clock for both.
 *
 *   a full shelf, a new key arrives, one has to go → the shelf becomes two, LRU's and LFU's
 *   → the chart starts drawing under them (the lab's own runs: 5000 keys, a scan at 60 s, popularity moved at 120 s);
 *     the clock runs while the narration describes, and is held on the two events
 *   → the scan: grey keys pour into LRU's shelf and push the hot ones out; LFU's stays, held
 *   → popularity moves: LFU's shelf is full of yesterday, LRU's turns over at once
 *   → decay: a third line, dashed, that dips less and comes back.
 *
 * How many of a shelf's cells hold wanted keys is that policy's hit rate at that second, over its calm level.
 */

const S = { size: 300, ttl: 10, decay: false }
const LRU = normalTimeline(runPolicy("lru", S))
const LFU = normalTimeline(runPolicy("lfu", S))
const AGED = normalTimeline(runPolicy("lfu", { ...S, decay: true }))
const at = (line: [number, number][], s: number) => line[Math.max(0, Math.min(line.length - 1, Math.floor(s / 2)))][1]
const mean = (line: [number, number][], a: number, z: number) => {
  const v = line.filter(([s]) => s >= a && s < z).map(([, h]) => h)
  return v.reduce((x, y) => x + y, 0) / v.length
}
const CALM = { lru: mean(LRU, 20, 60), lfu: mean(LFU, 20, 60) }

const CH = { x0: 12, x1: 90, y0: 50, y1: 29 }
const cx = (s: number) => lerp(CH.x0, CH.x1, s / HORIZON)
const cy = (h: number) => lerp(CH.y0, CH.y1, h / 0.8)
const N = 12
const CELL = 4.6

function Shelf({ x, y, good, bad, stale, o, color, w = CELL }: { x: number; y: number; good: number; bad?: boolean; stale?: boolean; o: number; color: string; w?: number }) {
  return (
    <g opacity={o}>
      <rect x={x - 0.8} y={y - w / 2 - 0.8} width={N * w + 1.6} height={w + 1.6} rx={0.9} fill={PAPER} stroke={bad ? ERR : "currentColor"} strokeWidth={0.28} />
      {Array.from({ length: N }, (_, i) => (
        <rect key={i} x={x + i * w + 0.3} y={y - w / 2 + 0.3} width={w - 0.6} height={w - 0.6} rx={0.5} fill={i < good ? color : "var(--muted-foreground)"} fillOpacity={i < good ? 0.85 : stale ? 0.4 : 0.22} stroke="none" />
      ))}
    </g>
  )
}

function Stage({ t, b, still }: StageProps) {
  // the run's clock: to 60 s while the calm is described, held at the scan, on to 120 s, held, then to the end
  const clock = (() => {
    const keys: [number, number][] = [
      [b.calm - 0.2, 2],
      [b.scan, 58],
      [b.read, 60],
      [b.dip + 0.4, 63],
      [b.shift - 0.3, 96],
      [b.swap, 120],
      [b.stuck, 126],
      [b.quick + 1.2, 150],
      [b.decay, 178],
    ]
    if (t <= keys[0][0]) return 0
    for (let i = 1; i < keys.length; i++) if (t < keys[i][0]) return lerp(keys[i - 1][1], keys[i][1], (t - keys[i - 1][0]) / (keys[i][0] - keys[i - 1][0]))
    return HORIZON - 1
  })()
  const two = move(t, b.who - 0.1, 0.9, still)
  const chart = enter(t, b.calm - 0.4, 0.6)
  const evicted = move(t, b.evict - 0.1, 0.7, still)
  const cells = (line: [number, number][], calm: number) => (clock <= 0 ? N : Math.max(0, Math.min(N, Math.round((at(line, clock) / calm) * N))))
  // the scan and the shift act at a moment the two-second bins blur: say so on the shelf straight away
  const lru = t >= b.push - 0.1 && t < b.dip + 0.6 ? Math.round(lerp(N, 3, move(t, b.push - 0.1, 0.9, still))) : cells(LRU, CALM.lru)
  const lfu = cells(LFU, CALM.lfu)
  const line = (l: [number, number][], upto: number) => pathOf(l.filter(([s]) => s <= upto && s > 4).map(([s, h]) => [cx(s), cy(h)] as const))
  const fade = move(t, b.fade, 1.6, still)
  const x1 = 22.5
  const yA = lerp(19, 9, two)
  return (
    <>
      <Scene o={behindOutro(t, b.outro)}>
        <Svg>
          <Shelf x={x1} y={yA} good={t < b.who ? N : lru} bad={lru < 7} o={enter(t, 0.3, 0.5)} color={REQ} />
          <Shelf x={x1} y={lerp(19, 19.5, two)} good={lfu} bad={lfu < 7 && fade < 0.5} stale={t > b.swap} o={two} color={SEC} />
          {/* the new key and the one that goes */}
          {t < b.who && (
            <g opacity={enter(t, b.full + 0.5)}>
              <rect x={lerp(6, x1 + 0.3, evicted)} y={16.9} width={4} height={4} rx={0.5} fill={GOOD} stroke="none" />
              <rect x={lerp(x1 + 11 * CELL + 0.3, 90, evicted)} y={lerp(16.9, 24, evicted)} width={4} height={4} rx={0.5} fill={ERR} stroke="none" opacity={evicted > 0 ? 1 - 0.6 * evicted : 0} />
            </g>
          )}
          {/* the report's cold keys, on their way into both shelves */}
          {t > b.read - 0.6 && t < b.dip && Array.from({ length: 14 }, (_, i) => {
            // LRU takes them in from above; under LFU's shelf they come up, bounce off and fade
            const p = (((t - b.read + 0.6) * 0.9 + i * 0.13) % 1.3) / 1.3
            const x = x1 + 3 + ((i * 17) % 50)
            const y = i % 2 ? lerp(0.6, 5, p) : 23.6 + 2.4 * Math.abs(1 - 2 * p)
            return <rect key={i} x={x} y={y} width={1.5} height={1.5} rx={0.3} fill="var(--muted-foreground)" stroke="none" opacity={i % 2 ? 0.85 : 0.85 * (1 - p)} />
          })}
          <g opacity={chart}>
            <Axes x0={CH.x0} x1={CH.x1} y0={CH.y0} y1={CH.y1 - 1} p={1} />
            {[SCAN.at, SHIFT.at].map((s, i) => (
              <path key={s} d={`M${cx(s)} ${CH.y0}V${CH.y1 - 0.6}`} stroke={FAINT} strokeWidth={0.24} strokeDasharray="0.7 0.6" opacity={enter(t, i ? b.shift : b.scan)} />
            ))}
            <path d={line(LRU, clock)} stroke={REQ} strokeWidth={0.5} fill="none" />
            <path d={line(LFU, clock)} stroke={SEC} strokeWidth={0.5} fill="none" opacity={1 - 0.6 * fade} />
            {fade > 0 && <path d={line(AGED, lerp(0, HORIZON, fade))} stroke={GOOD} strokeWidth={0.65} fill="none" />}
          </g>
        </Svg>
        <T x={x1 - 2.4} y={lerp(19, 9, two)} size={2.8} anchor="end" weight={600} color={t < b.lru - 0.3 ? undefined : REQ} o={enter(t, 0.4)}>
          {t < b.lru - 0.3 ? "缓存" : "LRU"}
        </T>
        <T x={x1 - 2.4} y={19.5} size={2.8} anchor="end" weight={600} color={SEC} o={enter(t, b.lfu - 0.3)}>
          LFU
        </T>
        <T x={x1 + N * CELL + 3} y={9} size={2.6} anchor="start" color={MUTED} o={during(t, b.lru - 0.1, b.scan - 0.2)}>
          扔最久没看的
        </T>
        <T x={x1 + N * CELL + 3} y={19.5} size={2.6} anchor="start" color={MUTED} o={during(t, b.lfu - 0.1, b.scan - 0.2)}>
          扔看得最少的
        </T>
        <T x={50} y={39} size={3.4} weight={600} o={during(t, b.guess - 0.3, b.calm - 0.4)}>
          猜：谁还会再来？
        </T>
        <T x={x1 + N * CELL + 3} y={9} size={3} anchor="start" weight={600} color={ERR} o={during(t, b.push, b.shift - 0.3)} scale={land(t, b.push, still)}>
          热键被挤走
        </T>
        <T x={x1 + N * CELL + 3} y={19.5} size={3} anchor="start" weight={600} color={GOOD} o={during(t, b.still - 0.1, b.shift - 0.3)} scale={land(t, b.still, still)}>
          没动
        </T>
        <T x={x1 + N * CELL + 3} y={19.5} size={3} anchor="start" weight={600} color={ERR} o={during(t, b.stuck - 0.1, b.quick + 0.6)} scale={land(t, b.stuck, still)}>
          多半是旧的
        </T>
        <T x={x1 + N * CELL + 3} y={19.5} size={3} anchor="start" weight={600} color={ERR} o={during(t, b.quick + 1.2, b.fade)}>
          慢慢才追上
        </T>
        <T x={x1 + N * CELL + 3} y={9} size={3} anchor="start" weight={600} color={GOOD} o={during(t, b.quick - 0.1, b.outro)} scale={land(t, b.quick, still)}>
          跟上了
        </T>
        <T x={CH.x0 + 1} y={CH.y1 - 2.6} size={2.4} anchor="start" color={MUTED} o={chart}>
          命中率
        </T>
        <T x={31} y={cy(0.12)} size={2.8} anchor="start" color={SEC} weight={600} o={during(t, b.lead - 0.1, b.scan + 0.6)} className="tabular">
          LFU <M>{Math.round(CALM.lfu * 100)}%</M>
        </T>
        <T x={15} y={cy(0.12)} size={2.8} anchor="start" color={REQ} weight={600} o={during(t, b.lead - 0.1, b.scan + 0.6)} className="tabular">
          LRU <M>{Math.round(CALM.lru * 100)}%</M>
        </T>
        <T x={cx(SCAN.at)} y={CH.y0 + 2.8} size={2.4} color={MUTED} o={enter(t, b.scan)} className="tabular">
          <M>60</M> 秒：全表扫描
        </T>
        <T x={cx(SHIFT.at)} y={CH.y0 + 2.8} size={2.4} color={MUTED} o={enter(t, b.shift)} className="tabular">
          <M>120</M> 秒：热门换了
        </T>
        <T x={cx(150)} y={cy(0.12)} size={3} weight={600} color={GOOD} o={enter(t, b.both - 0.1)} scale={land(t, b.both, still)}>
          LFU，次数会打折
        </T>
      </Scene>
      <Outro t={t} at={b.outro} drag={b.drag} still={still}>
        看两次出事的时刻，再打开衰减
      </Outro>
    </>
  )
}

export const film: FilmDef = { title: "淘汰策略", audio, timing, poster: 30, Stage }

export default function EvictionFilm() {
  return <FilmPlayer film={film} />
}
