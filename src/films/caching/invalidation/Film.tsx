import { FilmPlayer } from "../../FilmPlayer"
import { M, Scene, Svg, T, enter, lerp, type FilmDef, type StageProps } from "../../kit"
import { Client, Database, ERR, FAINT, GOOD, LAT, MUTED, Outro, PAPER, Packet, SEC, behindOutro, during, land, move } from "../../parts"
import timing from "./timing.json"
import audio from "./audio.mp3"

/*
 * 失效与一致性. One stage throughout: the writer on the left, a reader on the right, the cache above the database
 * between them, each holding a price. What changes is only who gets where first.
 *
 *   the database says 80, the page 100: two copies, two steps, a gap between them
 *   → delete first: the entry goes, a reader slips in, reads 100, the 80 lands, the 100 is put back: red, and held
 *   → everything rewinds to 100 and plays the other way round: 80 lands first, then the entry goes
 *   → an hourglass bar under the cache: whatever slips through dies with it
 *   → the reader's line swings past the cache, straight to the database.
 */

const W: [number, number] = [14, 28]
const R: [number, number] = [86, 28]
const C = { x: 50, y: 15 }
const D = { x: 50, y: 43 }

/** A value card on a store. */
function Tag({ x, y, v, color, o, scale = 1 }: { x: number; y: number; v: string; color?: string; o: number; scale?: number }) {
  return (
    <T x={x} y={y} size={4} weight={600} color={color} o={o} scale={scale} className="tabular">
      {/^\d+$/.test(v) ? <M>{v}</M> : v}
    </T>
  )
}

function Stage({ t, b, still }: StageProps) {
  // act 1: before; act 2: delete, then write; act 3: write, then delete
  const act2 = t >= b.del - 0.2
  const act3 = t >= b.flip - 0.1
  const cache = !act2 ? "100" : !act3 ? (t < b.gone ? "100" : t < b.refill + 0.2 ? "空" : "100") : t < b.then + 0.5 ? "100" : t < b.rare ? "空" : "80"
  const db = !act2 ? (t < b.dbnew ? "100" : "80") : !act3 ? (t < b.write + 0.3 ? "100" : "80") : t < b.first + 0.5 ? "100" : "80"
  const stale = (!act2 && t >= b.page - 0.1) || (act2 && !act3 && t >= b.refill + 0.2)
  const p = (at: number, dur = 0.7) => move(t, at, dur, still)
  const toCacheL: [[number, number], [number, number]] = [[W[0] + 6, W[1] - 2], [C.x - 9, C.y + 1]]
  const toDbL: [[number, number], [number, number]] = [[W[0] + 6, W[1] + 2], [D.x - 7.5, D.y - 1]]
  const toCacheR: [[number, number], [number, number]] = [[R[0] - 6, R[1] - 2], [C.x + 9, C.y + 1]]
  const toDbR: [[number, number], [number, number]] = [[R[0] - 6, R[1] + 2], [D.x + 7.5, D.y - 1]]
  const lines = enter(t, b.two - 0.2, 0.5)
  const ttl = t < b.expire - 0.1 ? 0 : t < b.worst ? 1 : 1 - p(b.worst, 1.4)
  const direct = p(b.direct - 0.1, 0.6)
  const flash = enter(t, b.stuck - 0.1, 0.3) * (1 - enter(t, b.flip - 0.3, 0.3))
  return (
    <>
      <Scene o={behindOutro(t, b.outro)}>
        <Svg>
          <g opacity={lines} stroke={FAINT} strokeWidth={0.24} fill="none">
            {[toCacheL, toDbL, toCacheR, toDbR].map(([a, z], i) => (
              <path key={i} d={`M${a[0]} ${a[1]}L${z[0]} ${z[1]}`} stroke={i === 3 && direct > 0.5 ? GOOD : i === 2 && direct > 0.5 ? "var(--border)" : FAINT} strokeWidth={i === 3 && direct > 0.5 ? 0.5 : 0.24} />
            ))}
          </g>
          {/* the cache: two sheets, as in the lessons */}
          <g opacity={enter(t, 0.5, 0.5)}>
            <rect x={C.x - 7.4} y={C.y - 5.6} width={16} height={10} rx={1.2} fill={PAPER} strokeWidth={0.28} />
            <rect x={C.x - 8} y={C.y - 5} width={16} height={10} rx={1.2} fill={PAPER} stroke={stale ? ERR : "currentColor"} strokeWidth={stale ? 0.5 : 0.28} />
          </g>
          {/* act 1: a look at the page */}
          <Packet p={p(b.page - 0.8, 0.8)} from={[C.x + 8, C.y + 1]} to={toCacheR[0]} color={LAT} />
          {/* act 2 */}
          <Packet p={p(b.gone - 0.7)} from={toCacheL[0]} to={toCacheL[1]} color={SEC} />
          <Packet p={p(b.miss - 0.6)} from={toCacheR[0]} to={toCacheR[1]} />
          <Packet p={p(b.old - 0.9, 0.9)} from={toDbR[0]} to={toDbR[1]} />
          <Packet p={p(b.old + 0.3, 1.4)} from={toDbR[1]} to={toDbR[0]} color={ERR} />
          <Packet p={p(b.write - 0.5, 0.8)} from={toDbL[0]} to={toDbL[1]} color={SEC} />
          <Packet p={p(b.refill - 0.7, 0.9)} from={toCacheR[0]} to={toCacheR[1]} color={ERR} />
          {/* act 3 */}
          {act3 && <Packet p={p(b.first - 0.2)} from={toDbL[0]} to={toDbL[1]} color={SEC} />}
          {act3 && <Packet p={p(b.then - 0.2)} from={toCacheL[0]} to={toCacheL[1]} color={SEC} />}
          {t > b.rare - 0.2 && t < b.per && <Packet p={(((t - b.rare) * 0.7) % 1.1) + 0.001} from={toCacheR[0]} to={toCacheR[1]} />}
          {direct > 0 && <Packet p={(((t - b.direct) * 0.8) % 1.2) + 0.001} from={toDbR[1]} to={toDbR[0]} color={GOOD} />}
          {/* the time an entry has left */}
          {t > b.expire - 0.2 && (
            <g opacity={enter(t, b.expire - 0.2)}>
              <rect x={C.x - 8} y={C.y + 6.6} width={16} height={1.2} rx={0.6} fill="var(--muted)" stroke="none" />
              <rect x={C.x - 8} y={C.y + 6.6} width={16 * ttl} height={1.2} rx={0.6} fill={GOOD} stroke="none" />
            </g>
          )}
        </Svg>
        <Database x={D.x} y={D.y} w={15} h={11} o={enter(t, 0.5, 0.5)} />
        <Client x={W[0]} y={W[1]} w={12} label="改价的人" color={SEC} o={enter(t, 0.7)} />
        <Client x={R[0]} y={R[1]} w={12} label="看价的人" o={enter(t, 0.7)} />
        <T x={C.x} y={6.6} size={2.6} color={MUTED} o={enter(t, 0.6)}>
          缓存
        </T>
        <T x={D.x} y={51.4} size={2.6} color={MUTED} o={enter(t, 0.6)}>
          数据库
        </T>
        <Tag x={C.x} y={C.y} v={cache} color={stale ? ERR : cache === "空" ? MUTED : undefined} o={enter(t, 0.7)} scale={act2 && !act3 ? land(t, b.refill + 0.2, still) : 1} />
        <Tag x={D.x} y={D.y + 1} v={db} color={db === "80" ? GOOD : undefined} o={enter(t, 0.7)} scale={land(t, !act2 ? b.dbnew : !act3 ? b.write + 0.3 : b.first + 0.5, still)} />
        <T x={R[0]} y={R[1] + 5.4} size={2.8} weight={600} color={direct > 0.5 ? GOOD : ERR} o={during(t, b.page, b.two + 0.6) + during(t, b.old + 1, b.flip - 0.3) + enter(t, b.direct + 1)} className="tabular">
          看到 <M>{direct > 0.5 ? 80 : 100}</M>
        </T>
        <T x={W[0]} y={W[1] - 6} size={2.8} color={SEC} weight={600} o={during(t, b.two, b.del - 0.2)}>
          两步，有空隙
        </T>
        <T x={22} y={10} size={3} anchor="middle" weight={600} color={ERR} o={during(t, b.del, b.flip - 0.3)}>
          先删缓存，再写库
        </T>
        <T x={22} y={10} size={3} anchor="middle" weight={600} color={GOOD} o={during(t, b.flip + 0.1, b.outro)}>
          先写库，再删缓存
        </T>
        <T x={78} y={10} size={4.6} weight={600} color={ERR} o={enter(t, b.third - 0.1) * flash} scale={land(t, b.third, still)}>
          三成的改动
        </T>
        <T x={78} y={15} size={2.6} color={MUTED} o={enter(t, b.third + 0.3) * flash}>
          会留下旧价格
        </T>
        <T x={80} y={10} size={3.4} weight={600} color={GOOD} o={enter(t, b.per - 0.1) * (1 - enter(t, b.must, 0.3))} scale={land(t, b.per, still)} className="tabular">
          <M>1000</M> 次里不到 <M>1</M> 次
        </T>
        <T x={C.x} y={C.y + 10.6} size={2.6} color={GOOD} weight={600} o={enter(t, b.expire - 0.1) * (1 - enter(t, b.must, 0.3))}>
          {ttl > 0.02 ? "过期倒计时" : "到点清掉"}
        </T>
        <T x={lerp(68, 70, direct)} y={43} size={3} anchor="start" color={GOOD} weight={600} o={enter(t, b.direct + 0.2)}>
          绕开缓存
        </T>
      </Scene>
      <Outro t={t} at={b.outro} drag={b.drag} still={still}>
        换换先后，看旧值留下来几次
      </Outro>
    </>
  )
}

export const film: FilmDef = { title: "失效与一致性", audio, timing, poster: 25, Stage }

export default function InvalidationFilm() {
  return <FilmPlayer film={film} />
}
