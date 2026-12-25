import { shardTheory, simulateShards } from "@/widgets/storage/sharding"
import { FilmPlayer } from "../../FilmPlayer"
import { M, Scene, Svg, T, enter, lerp, type FilmDef, type StageProps } from "../../kit"
import { hash32 } from "@/lab/random"
import { Big, ERR, FAINT, GOOD, LAT, MUTED, Outro, PAPER, REQ, SEC, THIRD, behindOutro, during, land, move } from "../../parts"
import timing from "./timing.json"
import audio from "./audio.mp3"

/*
 * 分片. Ten machines stand in a row from the first cut to the last word; the columns over them are how busy each is.
 *
 *   one block too big for its machine, cut into ten, each slice sinking into its own box
 *   → the slices are coloured by age, the newest at the right end; reads rain on that end and the last column shoots up
 *     to 81% (the lab's shardTheory: newest read most, Zipf s = 1), held
 *   → the slices fly apart into other boxes (a hash) and the columns level out
 *   → a query for a run of a hundred: one line down before, ten now, one after another (the burst)
 *   → one key glows: the box it is in climbs above the rest → the slices recolour by owner, then all have to move.
 */

const N = 10
const RANGE = shardTheory({ scheme: "range", heat: "newest", shards: N, skew: 1 }).share
const HASH = simulateShards({ scheme: "hash", heat: "newest", shards: N, skew: 1 }).share
const HOT = HASH.indexOf(Math.max(...HASH))
const bx = (i: number) => 13.7 + i * 8.05
const BASE = 41
const PER = 4
/** Forty slices, oldest first; where each goes when the keys are hashed. */
const SLICES = Array.from({ length: N * PER }, (_, i) => i)
const SHUFFLE = SLICES.map((i) => [hash32(i, 5), i] as const).sort((a, b) => a[0] - b[0]).map(([, i]) => i)
const placeOf = SLICES.map((i) => SHUFFLE.indexOf(i))

function Stage({ t, b, still }: StageProps) {
  const cut = move(t, b.cut - 0.1, 0.5, still)
  const down = move(t, b.ten - 0.3, 1.0, still)
  const mix = move(t, b.mix - 0.3, 1.3, still)
  const skew = move(t, b.hottest, 1.6, still)
  const level = move(t, b.mix + 0.2, 1.3, still)
  // once the columns are level the scale opens up, so a tenth is tall enough to compare
  const K = lerp(34, 120, level)
  const byUser = enter(t, b.user - 0.2, 0.6)
  const shift = move(t, b.moveall - 0.2, 1.4, still)
  const star = enter(t, b.one - 0.2, 0.4)
  const scanning = t >= b.scan - 0.1 && t < b.star - 0.1
  const cols = RANGE.map((r, i) => lerp(r * skew, HASH[i], level) * (1 - 0.65 * shift))
  const slot = (p: number): [number, number] => [bx(Math.floor(p / PER)) - 2.55 + (p % PER) * 1.7, 47]
  return (
    <>
      <Scene o={behindOutro(t, b.outro)}>
        <Svg>
          {/* the machines */}
          {Array.from({ length: N }, (_, i) => (
            <rect key={i} x={bx(i) - 3.6} y={43} width={7.2} height={8} rx={0.9} fill={PAPER} stroke={i === N - 1 && skew > 0.5 && level < 0.5 ? ERR : i === HOT && star > 0.5 ? ERR : "currentColor"} strokeWidth={0.3} opacity={down} />
          ))}
          {t < b.ten && <rect x={34} y={43} width={32} height={8} rx={0.9} fill="none" strokeWidth={0.35} opacity={enter(t, 0.4) * (1 - down)} />}
          {/* how busy each is */}
          {cols.map((c, i) => <rect key={i} x={bx(i) - 2.6} y={BASE - c * K} width={5.2} height={c * K} rx={0.5} fill={c > 0.3 || (i === HOT && star > 0.5) ? ERR : REQ} fillOpacity={0.85} stroke="none" />)}
          {skew > 0 && <path d={`M9 ${BASE - 0.1 * K}H91`} stroke={FAINT} strokeWidth={0.26} strokeDasharray="0.9 0.7" opacity={enter(t, b.eighty)} />}
          {/* the data */}
          {SLICES.map((i) => {
            const whole: [number, number] = [20.8 + i * 1.5 + cut * (Math.floor(i / PER) - 4.5) * 0.7, 24]
            const a = slot(i)
            const z = slot(placeOf[i])
            const m: [number, number] = [lerp(a[0], z[0], mix), lerp(a[1], z[1], mix) - Math.sin(Math.PI * mix) * 7 * (0.4 + (hash32(i, 9) % 10) / 10)]
            const far = slot((placeOf[i] + 13) % (N * PER))
            const e: [number, number] = [lerp(m[0], far[0], shift), m[1] - Math.sin(Math.PI * shift) * 6]
            const x = lerp(whole[0], e[0], down)
            const y = lerp(whole[1], e[1], down)
            const age = i / (N * PER - 1)
            const glow = star > 0 && t < b.pick && i === SHUFFLE[HOT * PER + 1]
            const owner = [REQ, SEC, THIRD, LAT, GOOD][Math.floor(placeOf[i] / PER) % 5]
            return <rect key={i} x={x - lerp(0.72, 0.6, down)} y={y - lerp(6, 2.6, down)} width={lerp(1.44, 1.2, down)} height={lerp(12, 5.2, down)} rx={0.25} fill={byUser > 0.5 ? owner : glow ? ERR : t > b.newest - 0.2 ? LAT : "var(--muted-foreground)"} fillOpacity={byUser > 0.5 || glow ? 0.9 : t > b.newest - 0.2 ? 0.15 + 0.85 * age ** 3 : 0.45} stroke="none" opacity={enter(t, 0.3, 0.5)} />
          })}
          {/* reads falling on the newest */}
          {t > b.hottest - 0.4 && t < b.hash && Array.from({ length: 12 }, (_, i) => {
            const p = (t * 0.9 + i * 0.083) % 1
            const target = i < 10 ? N - 1 : i % 9
            const top = BASE - cols[target] * K
            return <circle key={i} cx={bx(target) + ((i * 37) % 10) / 2.6 - 1.9} cy={lerp(2, Math.max(4, top - 0.8), p)} r={0.55} fill={REQ} stroke="none" opacity={top > 4 ? 1 : 0} />
          })}
          {/* the query for a hundred in a row */}
          {scanning && Array.from({ length: N }, (_, i) => {
            const o = i === 6 ? enter(t, b.hundred - 0.1) : enter(t, b.all - 0.2 + i * 0.07, 0.15)
            return <path key={i} d={`M50 9.4L${bx(i)} ${BASE - cols[i] * K - 1}`} stroke={i === 6 && t < b.all - 0.2 ? GOOD : LAT} strokeWidth={0.45} opacity={o} />
          })}
        </Svg>
        <T x={50} y={14} size={3.2} weight={600} color={ERR} o={during(t, b.full - 0.1, b.cut + 0.2)} scale={land(t, b.full, still)}>
          一台装不下
        </T>
        <T x={bx(0) - 3.6} y={53.6} size={2.4} anchor="start" color={MUTED} o={enter(t, b.order - 0.1) * (1 - mix)}>
          编号小，旧
        </T>
        <T x={bx(N - 1) + 3.6} y={53.6} size={2.4} anchor="end" color={LAT} weight={600} o={enter(t, b.newest - 0.1) * (1 - mix)}>
          最新
        </T>
        <Big x={bx(N - 1) - 5.4} y={16} t={t} at={b.eighty} until={b.hash + 0.2} still={still} color={ERR} size={6} anchor="end">
          <M>{Math.round(RANGE[N - 1] * 100)}%</M>
        </Big>
        <T x={bx(N - 1) - 5.4} y={22} size={2.8} anchor="end" color={MUTED} o={during(t, b.useless - 0.1, b.hash + 0.1)}>
          再加机器，也分不走
        </T>
        <T x={32} y={32.6} size={3} color={MUTED} o={during(t, b.last + 0.4, b.hash)}>
          九台闲着
        </T>
        <T x={92} y={BASE - 0.1 * K} size={2.4} anchor="start" color={MUTED} o={enter(t, b.even)}>
          平均
        </T>
        <Big x={50} y={17} t={t} at={b.even} until={b.scan - 0.1} still={still} color={GOOD} size={4.2}>
          差不多忙
        </Big>
        <T x={50} y={6} size={3.2} weight={600} o={scanning ? enter(t, b.hundred - 0.2) : 0}>
          连着的 <M>100</M> 条
        </T>
        <T x={70} y={8} size={3.2} weight={600} anchor="start" color={LAT} o={scanning ? enter(t, b.all - 0.1) : 0} scale={land(t, b.all, still)}>
          问遍 <M>10</M> 台
        </T>
        <T x={bx(HOT)} y={BASE - HASH[HOT] * K - 3.4} size={3} weight={600} color={ERR} o={during(t, b.busy - 0.1, b.pick)} scale={land(t, b.busy, still)}>
          一条太火
        </T>
        <T x={50} y={12} size={3.8} weight={600} o={during(t, b.query - 0.1, b.late)}>
          {t < b.user - 0.2 ? "平时最常怎么查？" : "按人查，就按人切"}
        </T>
        <T x={50} y={12} size={3.8} weight={600} color={ERR} o={enter(t, b.moveall - 0.2)} scale={land(t, b.moveall, still)}>
          改主意，就要全搬
        </T>
      </Scene>
      <Outro t={t} at={b.outro} drag={b.drag} still={still}>
        看最后那一片，再切到按哈希
      </Outro>
    </>
  )
}

export const film: FilmDef = { title: "分片", audio, timing, poster: 20, Stage }

export default function ShardingFilm() {
  return <FilmPlayer film={film} />
}
