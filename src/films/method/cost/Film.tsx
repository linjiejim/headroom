import { bestReserved, bill, serverCost, serversTheory, type CostSettings } from "@/widgets/method/cost"
import { FilmPlayer } from "../../FilmPlayer"
import { M, Scene, Svg, T, enter, lerp, type FilmDef, type StageProps } from "../../kit"
import { Big, CAP, ERR, FAINT, GOOD, LAT, MUTED, Outro, PAPER, REQ, SEC, behindOutro, during, land, move } from "../../parts"
import timing from "./timing.json"
import audio from "./audio.mp3"

/*
 * 成本. One bill, taken apart, then the room it runs in.
 *
 *   one long bar, 42 000 dollars → it falls apart into four rows, the servers' the shortest → the servers' discount takes a
 *     sliver, half the picture size takes half of the longest bar; its old length stays as an outline (held)
 *   → what each row follows; then two years run and the photos' bar grows past the others and past the scale (held)
 *   → machine rooms as tanks: two full ones, one goes and the other fills to the brim; three half ones, one goes and two fill:
 *     the same load, a tank and a half instead of two (held).
 */

const S: CostSettings = { dau: 5_000_000, reserved: 0, zones: 1, month: 12 }
const YEAR = bill(S)
const HOURLY = serversTheory(S)
const SAVED = serverCost(HOURLY, 0) - serverCost(HOURLY, bestReserved(HOURLY))
const X0 = 30
const ROWS = [
  { name: "服务器", color: CAP, y: 12 },
  { name: "数据库和缓存", color: SEC, y: 21 },
  { name: "照片存储", color: LAT, y: 30 },
  { name: "流量", color: REQ, y: 39 },
]
const usd = (v: number) => (v >= 10_000 ? `${(v / 10_000).toFixed(1)} 万` : `${Math.round(v / 100) * 100}`)

/** A machine room as a tank: `size` is what it could carry, `level` what it does, both in shares of the whole load. */
function Room({ x, size, level, dead, o }: { x: number; size: number; level: number; dead: number; o: number }) {
  const [foot, unit, w] = [39, 22, 9.6]
  return (
    <g opacity={o}>
      <rect x={x - w / 2} y={foot - unit * size} width={w} height={unit * size} rx={0.9} fill={PAPER} stroke={dead > 0.5 ? ERR : level / size > 0.99 ? CAP : "currentColor"} strokeWidth={0.4} opacity={1 - 0.6 * dead} />
      <rect x={x - w / 2 + 0.7} y={foot - unit * level + 0.6} width={w - 1.4} height={Math.max(0, unit * level - 1.3)} rx={0.5} fill={REQ} fillOpacity={0.75} stroke="none" />
      {dead > 0 && <path d={`M${x - 3.4} ${foot - unit * size + 2}L${x + 3.4} ${foot - 2}M${x + 3.4} ${foot - unit * size + 2}L${x - 3.4} ${foot - 2}`} stroke={ERR} strokeWidth={0.6} opacity={dead} />}
    </g>
  )
}

function Stage({ t, b, still }: StageProps) {
  const p = (at: number, d = 0.7) => move(t, at, d, still)
  const apart = p(b.servers - 0.1, 1)
  const back = p(b.grow - 0.2, 0.8)
  const months = lerp(12, 36, p(b.only + 0.5, b.over - b.only - 0.3))
  const now = bill({ ...S, month: months })
  const cutS = p(b.few - 0.2, 0.6) * (1 - back)
  const cutT = p(b.half - 0.1, 0.8) * (1 - back)
  const cost = [now.servers - SAVED * cutS, now.dataTier, now.storage, now.egress * (1 - 0.5 * cutT)]
  const scale = 46 / Math.max(23_000, now.storage * 1.02)
  const whole = 70 / YEAR.total
  const bills = 1 - enter(t, b.two - 0.2, 0.5)
  let run = 15
  const bars = ROWS.map((r, i) => {
    const w0 = [YEAR.servers, YEAR.dataTier, YEAR.storage, YEAR.egress][i] * whole
    const box = { x: lerp(run, X0, apart), y: lerp(26, r.y, apart), w: lerp(w0 * p(b.intro + 0.3, 1.2), cost[i] * scale, apart) }
    run += w0 * p(b.intro + 0.3, 1.2)
    return box
  })
  const lit = (i: number) => {
    const at = [b.four, 0, b.photos, b.cdn][i]
    return t > b.servers && t < b.cut - 0.2 && at ? enter(t, at - 0.1, 0.2) * (1 - enter(t, at + 1.4, 0.4)) : 0
  }
  const follows = [["看最忙的时候", b.peak, 0], ["看次数", b.views, 3], ["只增不减", b.only, 2]] as const
  // the rooms
  const die2 = p(b.alone - 0.2, 0.7)
  const die3 = p(b.share - 0.3, 0.7)
  return (
    <>
      <Scene o={behindOutro(t, b.outro)}>
        <Svg>
          <g opacity={bills}>
            {bars.map((r, i) => (
              <g key={i}>
                {i === 3 && cutT > 0 && <rect x={X0} y={r.y - 2.4} width={now.egress * scale} height={4.8} rx={0.6} fill="none" stroke={FAINT} strokeWidth={0.3} strokeDasharray="1 0.8" opacity={cutT} />}
                <rect x={r.x} y={r.y - lerp(3.6, 2.4, apart)} width={Math.max(0.01, r.w)} height={lerp(7.2, 4.8, apart)} rx={lerp(0, 0.6, apart)} fill={apart > 0.02 ? ROWS[i].color : MUTED} fillOpacity={lerp(0.55, 0.85, apart)} stroke={lit(i) > 0 ? ROWS[i].color : "none"} strokeWidth={0.9 * lit(i)} />
              </g>
            ))}
          </g>
        </Svg>
        <Big x={50} y={17} t={t} at={b.bill - 0.1} until={b.servers - 0.1} still={still} size={5.4}>
          每月 4.2 万美元
        </Big>
        <T x={50} y={35} size={3.4} color={MUTED} o={during(t, b.most, b.servers - 0.1)}>
          哪一项最贵？
        </T>
        {ROWS.map((r) => (
          <T key={r.name} x={X0 - 2} y={r.y} size={2.8} anchor="end" weight={600} o={enter(t, b.servers + 0.6) * bills}>
            {r.name}
          </T>
        ))}
        {ROWS.map((r, i) => (
          <T key={r.name} x={bars[i].x + (i === 3 && cutT > 0 ? now.egress * scale : bars[i].w) + 1.6} y={r.y} size={2.8} anchor="start" color={r.color} weight={600} o={enter(t, b.servers + 0.8) * bills} className="tabular">
            <M>{usd(cost[i])}</M>{i === 0 && t > b.four - 0.1 && t < b.cut ? "，占 4%" : ""}
          </T>
        ))}
        <T x={X0 + 13} y={ROWS[0].y} size={3} anchor="start" weight={600} color={MUTED} o={during(t, b.few, b.grow - 0.3)} className="tabular">
          <M>− {Math.round(SAVED / 100) * 100}</M>
        </T>
        <Big x={X0 + 30} y={47.5} t={t} at={b.nine - 0.1} until={b.grow - 0.3} still={still} color={GOOD} size={4.6}>
          每月 − 9000
        </Big>
        <Svg>
          {/* the picture, pressed to half */}
          <g opacity={during(t, b.half - 0.5, b.grow - 0.3)} stroke={REQ} strokeWidth={0.4}>
            <rect x={9 - 3.6 * lerp(1, 0.7, cutT)} y={47 - 2.8 * lerp(1, 0.7, cutT)} width={7.2 * lerp(1, 0.7, cutT)} height={5.6 * lerp(1, 0.7, cutT)} rx={0.6} fill={PAPER} />
            <path d={`M${9 - 2.4 * lerp(1, 0.7, cutT)} ${47 + 1.6 * lerp(1, 0.7, cutT)}L9 ${47 - 1.2 * lerp(1, 0.7, cutT)}L${9 + 2.4 * lerp(1, 0.7, cutT)} ${47 + 1.6 * lerp(1, 0.7, cutT)}Z`} fill={REQ} stroke="none" />
          </g>
        </Svg>
        <T x={14} y={47} size={2.8} anchor="start" color={REQ} o={during(t, b.half - 0.4, b.grow - 0.3)} className="tabular">
          <M>{Math.round(lerp(100, 50, cutT))} KB</M>
        </T>
        {follows.map(([label, at, i]) => (
          <T key={label} x={X0 + 1} y={ROWS[i].y + 4.4} size={2.5} anchor="start" color={MUTED} o={enter(t, at - 0.1) * bills}>
            {label}
          </T>
        ))}
        <T x={90} y={49} size={3.4} anchor="end" weight={600} color={LAT} o={enter(t, b.only) * bills} className="tabular">
          上线第 <M>{Math.round(months)}</M> 个月
        </T>
        <T x={X0 + 1} y={49} size={3.4} anchor="start" weight={600} color={LAT} o={enter(t, b.over - 0.1) * bills} scale={land(t, b.over - 0.1, still)}>
          流量的 <M>{(now.storage / now.egress).toFixed(1)}</M> 倍
        </T>

        {/* machine rooms */}
        <Svg>
          <Room x={20} size={1} level={lerp(1, 0.5, p(b.twoz)) * (1 - die2)} dead={die2} o={enter(t, b.two + 0.1)} />
          <Room x={33} size={1} level={lerp(0.5 * p(b.twoz), 1, die2)} dead={0} o={enter(t, b.twoz + 0.1)} />
          <Room x={63} size={0.5} level={(1 / 3) * (1 - die3)} dead={die3} o={enter(t, b.threez - 0.1)} />
          <Room x={75} size={0.5} level={lerp(1 / 3, 0.5, die3)} dead={0} o={enter(t, b.threez)} />
          <Room x={87} size={0.5} level={lerp(1 / 3, 0.5, die3)} dead={0} o={enter(t, b.threez + 0.1)} />
        </Svg>
        <T x={26.5} y={8} size={3.2} weight={600} o={enter(t, b.two + 0.1)}>
          {t < b.twoz - 0.1 ? "一个机房" : "两个机房"}
        </T>
        <T x={75} y={8} size={3.2} weight={600} o={enter(t, b.threez - 0.1)}>
          三个机房
        </T>
        <T x={75} y={22} size={2.6} color={MUTED} o={enter(t, b.threez + 0.5)}>
          每个只备一半
        </T>
        <T x={26.5} y={43} size={2.6} color={MUTED} o={enter(t, b.alone)}>
          剩下的接住全部
        </T>
        <T x={75} y={43} size={2.6} color={MUTED} o={enter(t, b.share)}>
          剩下的各接一半
        </T>
        <Big x={26.5} y={49} t={t} at={b.double - 0.1} still={still} color={CAP} size={4.4}>
          备 2 份
        </Big>
        <Big x={75} y={49} t={t} at={b.onehalf - 0.1} still={still} color={GOOD} size={4.4}>
          备 1.5 份
        </Big>
      </Scene>
      <Outro t={t} at={b.outro} drag={b.drag} still={still}>
        把月份拖到第三年
      </Outro>
    </>
  )
}

export const film: FilmDef = { title: "成本", audio, timing, poster: 36, Stage }

export default function CostFilm() {
  return <FilmPlayer film={film} />
}
