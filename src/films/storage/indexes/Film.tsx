import { FilmPlayer } from "../../FilmPlayer"
import { M, Scene, Svg, T, World, camera, enter, lerp, pulse, type FilmDef, type StageProps } from "../../kit"
import { Big, ERR, FAINT, GOOD, LAT, MUTED, Outro, PAPER, Packet, REQ, SEC, behindOutro, land, move } from "../../parts"
import timing from "./timing.json"
import audio from "./audio.mp3"

/*
 * 索引. The table is a long strip, and stays on stage as the floor everything else stands on.
 *
 *   a light sweeps the strip from end to end, several seconds of it → the strip sinks to the floor and a tree grows on
 *     it, a level at a time, the way down lit as it is named: 700, 700, 700
 *   → 1000 times the rows: the camera lifts and one more page appears on top (held)
 *   → the camera goes down to what a write costs: the same tree is now one of three beside the table, and one write
 *     lands in four places, one after the other (the burst)
 *   → two rows of leaf pages: random keys land all over, growing ones always at the end.
 */

const LEVELS = [
  { n: 1, w: 15, y: 8, on: 0 },
  { n: 7, w: 9, y: 21, on: 4 },
  { n: 28, w: 2.3, y: 34, on: 18 },
]
const nx = (l: number, i: number) => 10 + ((i + 0.5) * 80) / LEVELS[l].n
const HIT = 77
const STRIP = 120
const sx = (i: number) => 10 + (i * 80) / STRIP
const PAGES = 26
/** Which page each write touches: anywhere, for random keys. */
const JUMPS = [17, 4, 22, 9, 13, 1, 20, 7, 24, 11]

function Stage({ t, b, still }: StageProps) {
  const sink = move(t, b.tree - 0.2, 1.0, still)
  const ys = lerp(26, 47, sink)
  const sweep = Math.min(1, Math.max(0, (t - b.scan) / 5))
  const grown = [b.tree + 0.5, b.down - 0.9, b.third - 0.4].map((at) => enter(t, at, 0.6))
  const step = [b.down, b.again, b.found].map((at) => move(t, at - 0.2, 0.6, still))
  const more = enter(t, b.one - 0.4, 0.6)
  const cam = camera(t, [{ t: 0, x: 50, y: 28.125 }, { t: b.thousand - 0.2, x: 50, y: 22, zoom: 0.84, dur: 1 }, { t: b.cost - 0.4, x: 50, y: 88, zoom: 1, dur: 1.3 }], still)
  const upper = 1 - enter(t, b.cost - 0.1, 0.5)
  const lower = enter(t, b.cost + 0.4, 0.5)
  const way: [number, number][] = [[nx(0, 0), 8], [nx(1, 4), 21], [nx(2, 18), 34], [sx(HIT) + 0.3, 47]]
  const four = [16, 40, 62, 84]
  const wrote = (i: number) => move(t, b.write + 0.1 + i * 0.28, 0.6, still)
  const beat = Math.max(0, Math.floor((t - b.jump + 0.4) / 0.42))
  const tail = Math.max(0, Math.floor((t - b.tail + 0.2) / 0.42))
  return (
    <>
      <Scene o={behindOutro(t, b.outro)}>
        <World cam={cam}>
          <Scene o={upper}>
            <Svg>
              {/* the tree */}
              {[1, 2].map((l) => Array.from({ length: LEVELS[l].n }, (_, i) => {
                const up = Math.floor((i * LEVELS[l - 1].n) / LEVELS[l].n)
                return <path key={`${l}${i}`} d={`M${nx(l - 1, up)} ${LEVELS[l - 1].y + 2.5}L${nx(l, i)} ${LEVELS[l].y - 2.5}`} stroke={FAINT} strokeWidth={0.18} opacity={grown[l]} />
              }))}
              {[0, 1, 2].map((k) => step[k] > 0 && <path key={k} d={`M${way[k][0]} ${way[k][1] + 2.5}L${lerp(way[k][0], way[k + 1][0], step[k])} ${lerp(way[k][1] + 2.5, way[k + 1][1] - 2.5, step[k])}`} stroke={REQ} strokeWidth={0.6} />)}
              {more > 0 && <path d={`M50 -2.5V5.5M50 -2.5L20 5.5M50 -2.5L80 5.5`} stroke={FAINT} strokeWidth={0.22} opacity={more} />}
              {more > 0 && <rect x={42.5} y={-7.5} width={15} height={5} rx={0.8} fill={SEC} stroke="none" opacity={more} />}
              {LEVELS.map(({ n, w, y, on }, l) => Array.from({ length: n }, (_, i) => {
                const lit = i === on && (l === 0 ? grown[0] > 0.5 : step[l - 1] > 0.8)
                return <rect key={`${l}-${i}`} x={nx(l, i) - w / 2} y={y - 2.5} width={w} height={5} rx={0.7} fill={lit ? REQ : "var(--muted-foreground)"} fillOpacity={lit ? 1 : 0.35} stroke="none" opacity={grown[l]} />
              }))}
              {/* the table */}
              <g opacity={enter(t, 0.3, 0.6)}>
                {Array.from({ length: STRIP }, (_, i) => {
                  const near = sweep > 0 && sweep < 1 ? Math.max(0, 1 - Math.abs(i / STRIP - sweep) * 26) : 0
                  const hit = step[2] > 0.9 && i === HIT
                  return <rect key={i} x={sx(i)} y={ys - lerp(4, 2.4, sink)} width={0.5} height={lerp(8, 4.8, sink)} fill={hit ? REQ : near > 0 ? LAT : "var(--muted-foreground)"} fillOpacity={hit ? 1 : 0.32 + 0.68 * near} stroke="none" />
                })}
              </g>
            </Svg>
            <T x={10} y={18} size={3} anchor="start" color={MUTED} o={enter(t, 0.5) * (1 - sink)}>
              一张表，<M>1</M> 亿行
            </T>
            <Big x={50} y={39} t={t} at={b.secs} until={b.tree - 0.2} still={still} color={ERR} size={4.6}>
              <M>20 GB</M>，好几秒
            </Big>
            {[b.seven, b.third + 0.4, b.again + 0.3].map((at, l) => (
              <T key={l} x={95} y={LEVELS[l].y} size={2.8} color={REQ} weight={600} o={enter(t, at)} className="tabular">
                <M>×700</M>
              </T>
            ))}
            <T x={23} y={4.2} size={2.6} color={MUTED} o={enter(t, b.cube)} className="tabular">
              <M>700 × 700 × 700</M>
            </T>
            <Big x={23} y={8.6} t={t} at={b.three} still={still} color={REQ} size={3.8}>
              ≈ <M>3.4</M> 亿
            </Big>
            <T x={23} y={13.4} size={2.8} color={GOOD} weight={600} o={enter(t, b.enough - 0.1)}>
              三层，够了
            </T>
            <T x={76} y={-5} size={3.2} color={SEC} weight={600} o={enter(t, b.one - 0.2)} scale={land(t, b.one, still)}>
              <M>1000</M> 倍，多一层
            </T>
          </Scene>
          <Scene o={lower}>
            <Svg>
              <rect x={8} y={74} width={16} height={12} rx={1.1} fill={PAPER} strokeWidth={0.3} stroke={wrote(0) > 0.95 ? LAT : "currentColor"} />
              {four.slice(1).map((x, i) => <path key={x} d={`M${x} 73L${x + 9} 86H${x - 9}Z`} fill={PAPER} strokeWidth={0.3} stroke={wrote(i + 1) > 0.95 ? LAT : "currentColor"} />)}
              <circle cx={50} cy={65} r={1.5} fill={LAT} stroke="none" opacity={enter(t, b.write - 0.4)} />
              {four.map((x, i) => (
                <g key={x}>
                  <Packet p={wrote(i)} from={[50, 65]} to={[x, 77]} color={LAT} />
                  {wrote(i) >= 1 && <circle cx={x} cy={i ? 82 : 80} r={1.2 + 1.6 * pulse(t, b.write + 0.6 + i * 0.28, 0.5)} fill={LAT} stroke="none" />}
                </g>
              ))}
              {[0, 1].map((row) => (
                <g key={row} opacity={enter(t, row ? b.tail - 0.8 : b.order - 0.1)}>
                  {Array.from({ length: PAGES }, (_, i) => {
                    const n = row ? tail : beat
                    const on = row ? i === PAGES - 1 && n > 0 : n > 0 && JUMPS[(n - 1) % JUMPS.length] === i
                    return <rect key={i} x={24 + i * 2.7} y={98 + row * 8} width={2.2} height={3.6} rx={0.4} fill={on ? (row ? GOOD : ERR) : "var(--muted-foreground)"} fillOpacity={on ? 1 : 0.28} stroke="none" />
                  })}
                </g>
              ))}
            </Svg>
            <T x={16} y={90} size={2.6} color={MUTED}>
              表
            </T>
            {four.slice(1).map((x, i) => (
              <T key={x} x={x} y={90} size={2.6} color={MUTED}>
                索引 <M>{i + 1}</M>
              </T>
            ))}
            <T x={53} y={65} size={2.8} anchor="start" color={LAT} weight={600} o={enter(t, b.write - 0.3)}>
              写一行{t > b.places - 0.1 ? "，改四处" : ""}
            </T>
            <T x={22} y={99.8} size={2.6} anchor="end" color={ERR} weight={600} o={enter(t, b.order - 0.1)}>
              随机的键
            </T>
            <T x={22} y={107.8} size={2.6} anchor="end" color={GOOD} weight={600} o={enter(t, b.tail - 0.7)}>
              递增的键
            </T>
          </Scene>
        </World>
      </Scene>
      <Outro t={t} at={b.outro} drag={b.drag} still={still}>
        拖动行数，看层数变不变
      </Outro>
    </>
  )
}

export const film: FilmDef = { title: "索引", audio, timing, poster: 27, Stage }

export default function IndexesFilm() {
  return <FilmPlayer film={film} />
}
