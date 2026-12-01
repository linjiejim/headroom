import { trace } from "@/lab/colors"
import { hashRing, keyPosition, modNode, movedShare, type Ring } from "@/lab/ring"
import { FilmPlayer } from "../../FilmPlayer"
import { M, Scene, Svg, T, World, camera, easeInOut, enter, lerp, spring, type FilmDef, type StageProps } from "../../kit"
import timing from "./timing.json"
import audio from "./audio.mp3"

const REQ = trace.request
const TEAL = trace.second
const LAT = trace.latency
const ERR = trace.error
const GOOD = trace.good
const CAP = trace.capacity
const MUTED = "var(--muted-foreground)"
const FAINT = "var(--faint-foreground)"

/*
 * 一致性哈希, 60 s. One world: a ring of keys on the left (each at its hash position), a bar per machine on
 * the right (its share of the keys, against the fair share):
 *   hash-mod-10, ten equal bars → an eleventh bar springs up → the keys that changed machine turn orange in a
 *   sweep, 91% → 「九成失效」 → the machines land on the ring as points and the ring takes their colours; the
 *   bars turn lopsided → the camera pushes in: one key walks clockwise to its machine → pull back, a new point
 *   springs onto the ring and only its arc turns orange, 9% → the busiest bar is ringed, 2.6× → each machine
 *   gets a hundred points: the ring's colours turn to fine grain and the bars settle on the line → 「动手试试」.
 * The ring and the keys are ring.ts with seed 29, chosen because its single-point layout shows the average
 * case the narration quotes (moved ≈ 1/11, busiest ≈ 2.6×); every number on screen is measured from it.
 */

const SEED = 29
const KEYS = 120
const BEFORE = Array.from({ length: 10 }, (_, i) => i)
const AFTER = [...BEFORE, 10]
const R1a = hashRing(BEFORE, 1, SEED)
const R1b = hashRing(AFTER, 1, SEED)
const R100 = hashRing(AFTER, 100, SEED)
const KEY_POS = Array.from({ length: KEYS }, (_, k) => keyPosition(k, SEED))
const MOD_MOVED = Array.from({ length: KEYS }, (_, k) => modNode(k, 10, SEED) !== modNode(k, 11, SEED))
const RING_MOVED = Array.from({ length: KEYS }, (_, k) => R1a.node(k) !== R1b.node(k))
const MOD_SHARE = movedShare((k) => modNode(k, 10, SEED), (k) => modNode(k, 11, SEED), 50_000)
const RING_SHARE = movedShare(R1a.node, R1b.node, 50_000)
const busiestOf = (r: Ring) => Math.max(...r.shares) * r.nodes.length
// the key whose walk is shown: one far enough from its machine that the walk is visible
const WALKER = (() => {
  let best = 0
  let gap = 0
  for (let k = 0; k < KEYS; k++) {
    const p = KEY_POS[k]
    const owner = R1a.locate(p)
    const at = R1a.pos[R1a.owner.indexOf(owner)]
    const d = (at - p + 1) % 1
    if (d > gap && d < 0.12 && !RING_MOVED[k]) {
      gap = d
      best = k
    }
  }
  return { key: best, from: KEY_POS[best], to: KEY_POS[best] + gap }
})()

// ── geometry ─────────────────────────────────────────────────────────────────
// Ring centre (32, 28), radius 17: arcs on r 17, key dots on r 19.6, machine points from r 14.5 to 19.
// Bars: 11 columns from x 56 on a 3.6 pitch, 3 wide, baseline y 44; the fair share is 8 units high (y 36).
const CX = 32
const CY = 28
const R = 17
const BX = 56
const BP = 3.6
const BASE = 44
const UNIT = 8
const polar = (p: number, r: number): [number, number] => {
  const a = p * 2 * Math.PI - Math.PI / 2
  return [CX + r * Math.cos(a), CY + r * Math.sin(a)]
}
/** Which arc of the ring (counting points clockwise) a position falls in: arcs alternate two colours by it. */
function arcIndex(ring: Ring, p: number) {
  let lo = 0
  let hi = ring.pos.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (ring.pos[mid] < p) lo = mid + 1
    else hi = mid
  }
  return lo % ring.pos.length
}
function arcsOf(ring: Ring, segments: number, changedFrom?: Ring) {
  return Array.from({ length: segments }, (_, i) => {
    const mid = (i + 0.5) / segments
    const changed = changedFrom ? changedFrom.locate(mid) !== ring.locate(mid) : false
    return { i, n: segments, shade: arcIndex(ring, mid) % 2, changed }
  })
}
const ARCS_A = arcsOf(R1a, 240)
const ARCS_B = arcsOf(R1b, 240, R1a)
const ARCS_100 = arcsOf(R100, 720)

function Stage({ t, b, still }: StageProps) {
  const appear = enter(t, 0.2, 0.6)
  const outro = enter(t, b.outro - 0.1, 0.6)
  const land = (at: number) => (still ? 1 : lerp(1.3, 1, Math.min(1, Math.max(0, spring(t, at)))))
  const ringPhase = t >= b.circle - 0.2
  const added = t >= b.again - 0.1
  const fine = still ? enter(t, b.hundred) : easeInOut((t - b.hundred) / 1.2)

  const cam = camera(
    t,
    [
      { t: 0, x: 50, y: 28.125, zoom: 1 },
      { t: b.clockwise - 0.3, x: 32, y: 28, zoom: 1.55, dur: 1 },
      { t: b.again - 0.6, x: 50, y: 28.125, zoom: 1, dur: 1 },
    ],
    still,
  )
  const close = enter(t, b.clockwise - 0.4, 0.3) * (1 - enter(t, b.again - 0.4, 0.4))

  // ── bars: equal under mod-N, then the ring's shares, then with a hundred points each ──
  const nBars = t >= b.addone - 0.1 ? 11 : 10
  const eleventh = still ? (nBars === 11 ? 1 : 0) : Math.min(1, Math.max(0, spring(t, b.addone)))
  const ringBars = enter(t, b.onring, 0.8)
  const shareOf = (k: number) => {
    const mod = 1 / nBars
    if (!ringPhase) return mod
    const one = added ? R1b.shares[k] ?? 0 : k < 10 ? R1a.shares[k] : 0
    const hundred = R100.shares[k]
    return lerp(lerp(mod, one, ringBars), hundred, fine)
  }
  const fair = 1 / nBars
  const busiest = ringPhase && added ? R1b.shares.indexOf(Math.max(...R1b.shares)) : -1

  // ── keys: orange when they changed machine ──
  const modSweep = (k: number) => (still ? enter(t, b.every) : enter(t, b.every - 0.3 + (KEY_POS[k] * 1.2), 0.25))
  const ringSweep = enter(t, b.neighbor - 0.1, 0.5)
  const keyColor = (k: number) => {
    if (!ringPhase) return MOD_MOVED[k] && modSweep(k) > 0.5 ? LAT : MUTED
    if (added && fine < 0.5 && RING_MOVED[k] && ringSweep > 0.5) return LAT
    return MUTED
  }
  const modFade = 1 - enter(t, b.other, 0.6)

  // the walk: a marker travels clockwise from the key to its machine
  const walk = still ? enter(t, b.home) : easeInOut((t - b.clockwise - 0.2) / 2.6)
  const walkOn = t >= b.clockwise - 0.2 && t < b.again - 0.5
  const walkPath = (() => {
    const steps = 30
    const pts: string[] = []
    for (let i = 0; i <= steps; i++) {
      const p = lerp(WALKER.from, lerp(WALKER.from, WALKER.to, walk), i / steps)
      const [x, y] = polar(p, R + 2.6)
      pts.push(`${x.toFixed(2)} ${y.toFixed(2)}`)
    }
    return `M${pts.join("L")}`
  })()

  const arcs = !ringPhase ? null : fine > 0.5 ? ARCS_100 : added ? ARCS_B : ARCS_A
  const arcIn = enter(t, b.circle - 0.2, 0.8)
  const points = ringPhase ? (added ? R1b : R1a) : null
  const pointIn = (i: number) => (still ? enter(t, b.onring) : Math.min(1, Math.max(0, spring(t, b.onring + i * 0.06))))

  const movedNow = !ringPhase ? MOD_SHARE : RING_SHARE
  const counterOn = !ringPhase ? enter(t, b.nine - 0.2) * modFade : added && fine < 0.5 ? enter(t, b.eleventh - 0.2) * (1 - enter(t, b.hundred - 0.3, 0.3)) : 0

  return (
    <>
      <World cam={cam}>
        <Scene o={1 - 0.9 * outro}>
          <Svg>
            <g opacity={appear}>
              {!ringPhase && <circle cx={CX} cy={CY} r={R} fill="none" stroke={FAINT} strokeWidth={0.25} />}
              {arcs &&
                arcs.map(({ i, n, shade, changed }) => {
                  const [x0, y0] = polar(i / n, R)
                  const [x1, y1] = polar((i + 1) / n, R)
                  const color = changed && fine < 0.5 && ringSweep > 0.5 ? LAT : t < b.onring ? FAINT : shade ? REQ : TEAL
                  return <path key={i} d={`M${x0.toFixed(2)} ${y0.toFixed(2)}L${x1.toFixed(2)} ${y1.toFixed(2)}`} stroke={color} strokeWidth={changed && ringSweep > 0.5 && fine < 0.5 ? 1.6 : 1.1} strokeLinecap="butt" opacity={arcIn} />
                })}
              {points &&
                fine < 0.5 &&
                Array.from(points.pos, (p, i) => {
                  const isNew = points.owner[i] === 10
                  const o = isNew ? (still ? 1 : Math.min(1, Math.max(0, spring(t, b.again)))) : pointIn(i)
                  const [x0, y0] = polar(p, R - 2.5 * o)
                  const [x1, y1] = polar(p, R + 2 * o)
                  return <path key={i} d={`M${x0} ${y0}L${x1} ${y1}`} stroke={isNew ? LAT : "var(--foreground)"} strokeWidth={isNew ? 0.55 : 0.4} opacity={Math.min(1, o)} />
                })}
              {KEY_POS.map((p, k) => {
                const [x, y] = polar(p, R + 2.6)
                const hot = keyColor(k) === LAT
                return <circle key={k} cx={x} cy={y} r={hot ? 0.55 : 0.42} fill={keyColor(k)} opacity={hot ? 1 : 0.55} stroke="none" />
              })}
              {walkOn && (
                <>
                  <path d={walkPath} stroke={GOOD} strokeWidth={0.5} fill="none" />
                  <circle cx={polar(lerp(WALKER.from, WALKER.to, walk), R + 2.6)[0]} cy={polar(lerp(WALKER.from, WALKER.to, walk), R + 2.6)[1]} r={0.8} fill={GOOD} stroke="none" />
                </>
              )}
            </g>
            {/* bars */}
            <g opacity={appear * (1 - close)}>
              <path d={`M${BX - 1} ${BASE} H${BX + 11 * BP}`} stroke={FAINT} strokeWidth={0.22} />
              <path d={`M${BX - 1} ${BASE - UNIT} H${BX + 11 * BP}`} stroke={CAP} strokeWidth={0.25} strokeDasharray="0.8 0.6" />
              {Array.from({ length: nBars }, (_, k) => {
                const h = Math.min(32, (shareOf(k) / fair) * UNIT) * (k === 10 ? eleventh : 1)
                const hot = k === busiest && t >= b.twice - 0.2 && fine < 0.5
                return <rect key={k} x={BX + k * BP} y={BASE - h} width={3} height={Math.max(0, h)} rx={0.4} fill={k === 10 ? LAT : REQ} opacity={0.8} stroke={hot ? ERR : "none"} strokeWidth={0.4} />
              })}
            </g>
          </Svg>
          <Scene o={appear * (1 - close)}>
            {Array.from({ length: nBars }, (_, k) => (
              <T key={k} x={BX + k * BP + 1.5} y={BASE + 2.4} size={2.4} color={k === 10 ? LAT : MUTED} o={k === 10 ? eleventh : 1}>
                {String.fromCharCode(65 + k)}
              </T>
            ))}
            <T x={BX + 5.5 * BP} y={8.5} size={2.6} weight={600}>
              每台分到的键
            </T>
            <T x={BX + 11 * BP} y={BASE - UNIT - 1.8} size={2.4} anchor="end" color={CAP}>
              平均
            </T>
            <T x={BX + 5.5 * BP} y={13} size={2.6} color={MUTED} o={enter(t, b.mod - 0.1) * (1 - enter(t, b.other, 0.4))} className="tabular">
              {nBars === 11 ? "哈希 mod 11" : "哈希 mod 10"}
            </T>
            <T x={BX + 5.5 * BP} y={13} size={2.6} color={MUTED} o={enter(t, b.onring) * (1 - enter(t, b.hundred - 0.3, 0.3))}>
              每台环上一个点
            </T>
            <T x={BX + 5.5 * BP} y={13} size={2.6} weight={600} color={GOOD} o={enter(t, b.hundred)}>
              每台一百个点
            </T>
            {busiest >= 0 && (
              <T x={BX + busiest * BP + 1.5} y={BASE - (R1b.shares[busiest] / (1 / 11)) * UNIT - 2.4} size={2.6} weight={600} color={ERR} o={enter(t, b.twice - 0.1) * (1 - enter(t, b.hundred - 0.2, 0.3))} className="tabular" scale={land(b.twice)}>
                <M>{busiestOf(R1b).toFixed(1)}</M> 倍
              </T>
            )}
            <T x={BX + 5.5 * BP} y={BASE + 6.5} size={2.6} weight={600} color={GOOD} o={enter(t, b.even - 0.2)} className="tabular" scale={land(b.even)}>
              最忙的只有 <M>{busiestOf(R100).toFixed(2)}</M> 倍
            </T>
          </Scene>
          {/* ring labels */}
          <Scene o={appear}>
            <T x={CX} y={CY - 1.4} size={3} weight={600} color={LAT} o={counterOn} className="tabular" scale={land(!ringPhase ? b.nine : b.eleventh)}>
              换了家 <M>{Math.round(movedNow * 100)}%</M>
            </T>
            <T x={CX} y={CY + 2.6} size={2.4} weight={600} color={ERR} o={enter(t, b.ninety - 0.1) * modFade}>
              缓存九成失效
            </T>
            <T x={CX} y={CY + 2.6} size={2.4} color={MUTED} o={added && fine < 0.5 ? enter(t, b.stay) * (1 - enter(t, b.hundred - 0.3, 0.3)) : 0}>
              别的键都不动
            </T>
            <T x={CX} y={CY - 22.5} size={2.4} color={MUTED} o={enter(t, b.circle) * (1 - close)}>
              环上的位置 = 哈希值
            </T>
          </Scene>
          {/* the walk, in the close-up (world units the camera enlarges 1.55×) */}
          <Scene o={close}>
            <T x={polar(WALKER.from, R + 5.6)[0]} y={polar(WALKER.from, R + 5.6)[1]} size={1.7} weight={600} color={GOOD} o={enter(t, b.clockwise)}>
              键
            </T>
            <T x={polar(WALKER.to, R - 5)[0]} y={polar(WALKER.to, R - 5)[1]} size={1.7} weight={600} color={GOOD} o={enter(t, b.home - 0.2)}>
              它的家
            </T>
            <T x={CX} y={CY} size={1.7} color={MUTED} o={enter(t, b.clockwise + 0.3)}>
              顺时针，遇到的第一台
            </T>
          </Scene>
        </Scene>
      </World>

      <Scene o={outro}>
        <T x={50} y={24} size={6} weight={600} dy={still ? 0 : (1 - enter(t, b.outro, 0.5)) * 1.6}>
          动手试试
        </T>
        <T x={50} y={32.5} size={2.8} color={MUTED} o={enter(t, b.drag - 0.4)}>
          先加一台机器，再拖虚拟节点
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
export const debug = { MOD_SHARE, RING_SHARE, busiest1: busiestOf(R1b), busiest100: busiestOf(R100), WALKER }

export const film: FilmDef = {
  title: "一致性哈希",
  audio,
  timing,
  poster: 39,
  Stage,
}

export default function ConsistentHashingFilm() {
  return <FilmPlayer film={film} />
}
