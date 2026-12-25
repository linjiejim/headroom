import { ANSWER, BASE_THREADS, EASY, OTPM, PRICE, SAVED, THREADS, TTFT, answerCost, perMonth } from "@/widgets/cases/llm"
import { FilmPlayer } from "../../FilmPlayer"
import { M, Scene, Svg, T, clamp01, enter, lerp, type FilmDef, type StageProps } from "../../kit"
import { Big, CAP, ERR, FAINT, GOOD, LAT, MUTED, Outro, PAPER, REQ, SEC, Server, behindOutro, during, land, move } from "../../parts"
import timing from "./timing.json"
import audio from "./audio.mp3"

/*
 * 给系统接上大模型. One call that takes twenty-one seconds, and everything that follows from it.
 *
 *   a site, one new box beside it, one arrow → two bars on one time axis: other calls are a tick wide, this one runs on and
 *     on while the lines of an answer are written over it → the same answer shown as it is written: the first words at one
 *     second, the end where it was
 *   → the site's threads as a grid: half in use, then a question takes one and does not give it back, until none is left
 *     (held) → the questions move out into a box of their own, with a lid
 *   → the supplier's allowance as a tank by the minute; what does not fit turns off to the old search
 *   → the bill as one bar: half a million, cut down to eighty thousand by the two that are cheap (held).
 */

const AX = { x0: 16, x1: 88 }
const sx = (s: number) => lerp(AX.x0, AX.x1, s / 24)
const FLYING = Math.round(5 * ANSWER)
const FULL = perMonth(30) * answerCost(PRICE.big)
const PART = { small: perMonth(30) * (1 - SAVED) * EASY * answerCost(PRICE.small), big: perMonth(30) * (1 - SAVED) * (1 - EASY) * answerCost(PRICE.big) }
const LINES = [26, 30, 22, 28, 17]
const TOTAL = LINES.reduce((a, c) => a + c, 0)
const wan = (v: number) => `${Math.round(v / 10_000)} 万`

/** A page of answer: `p` of it written. */
function Page({ x, y, p, o, color = REQ }: { x: number; y: number; p: number; o: number; color?: string }) {
  return (
    <g opacity={o}>
      <rect x={x} y={y} width={34} height={17} rx={1.2} fill={PAPER} />
      {LINES.map((w, i) => {
        const before = LINES.slice(0, i).reduce((a, c) => a + c, 0)
        const q = clamp01((p * TOTAL - before) / w)
        return q > 0 ? <path key={i} d={`M${x + 2.5} ${y + 3 + i * 2.75}H${x + 2.5 + w * q}`} stroke={color} strokeWidth={0.9} opacity={0.7} /> : null
      })}
    </g>
  )
}

function Stage({ t, b, still }: StageProps) {
  const p = (at: number, d = 0.7) => move(t, at, d, still)
  const intro = 1 - enter(t, b.long - 0.2, 0.4)
  // the clock of one answer, run twice
  const run = t < b.stream - 0.2 ? 21 * clamp01((t - b.long - 0.6) / (b.word + 1.5 - b.long - 0.6)) : t < b.show + 0.1 ? clamp01((t - b.stream - 0.3) / (b.show - b.stream - 0.2)) : lerp(1, 21, clamp01((t - b.show - 0.1) / (b.still21 + 0.1 - b.show)))
  const streaming = t > b.stream - 0.1
  const axis = enter(t, b.long - 0.1) * (1 - enter(t, b.pile - 0.2, 0.4))
  const written = clamp01((run - TTFT) / (ANSWER - TTFT))
  // the threads
  const grid = enter(t, b.pile - 0.1) * (1 - enter(t, b.limit - 0.3, 0.4))
  const taken = Math.round(FLYING * clamp01((t - b.pile - 0.2) / (b.hundred + 0.2 - b.pile - 0.2)))
  const inside = Math.min(THREADS - BASE_THREADS, taken)
  const out = p(b.box - 0.1, 1)
  const stuck = t > b.full - 0.1 && out < 0.3
  const [gx, gy, gs] = [lerp(27, 10, out), 10, 2.35]
  const at = (i: number): [number, number] => [gx + (i % 20) * gs, gy + Math.floor(i / 20) * gs]
  const room = (i: number): [number, number] => [68 + (i % 10) * gs, gy + Math.floor(i / 10) * gs]
  // the allowance
  const limit = enter(t, b.limit - 0.1) * (1 - enter(t, b.money - 0.3, 0.4))
  const level = clamp01((t - b.limit - 0.4) / 1.6)
  const back = enter(t, b.back - 0.3)
  // the bill
  const money = enter(t, b.money - 0.1)
  const saved = p(b.reuse - 0.1, 0.8)
  const small = p(b.small - 0.1, 0.8)
  const W = 72
  const usd = (v: number) => (v / FULL) * W
  const kept = FULL * (1 - SAVED * saved)
  const bigPart = lerp(kept, PART.big, small)
  const smallPart = PART.small * small
  return (
    <>
      <Scene o={behindOutro(t, b.outro)}>
        {/* one more call */}
        <Svg>
          <path d={`M41 24H${lerp(41, 62, p(b.oneline - 0.3, 0.7))}`} stroke={LAT} strokeWidth={0.55} opacity={intro * (t > b.oneline - 0.3 ? 1 : 0)} />
          <path d="M59.6 22.4L62 24L59.6 25.6" stroke={LAT} strokeWidth={0.55} fill="none" opacity={intro * enter(t, b.oneline + 0.3)} />
        </Svg>
        <Server x={30} y={24} w={22} h={14} label="帮助中心" size={3.2} o={enter(t, 0.3) * intro} />
        <Server x={73} y={24} w={20} h={14} label="大模型" size={3.2} color={LAT} o={enter(t, b.intro + 1) * intro} />
        <T x={51} y={20} size={2.6} color={LAT} weight={600} o={enter(t, b.oneline) * intro}>
          问一问
        </T>

        {/* how long one takes */}
        <Svg>
          <g opacity={axis}>
            <path d={`M${AX.x0} 46H${AX.x1}`} stroke={FAINT} strokeWidth={0.26} />
            {[0, 5, 10, 15, 20].map((s) => <path key={s} d={`M${sx(s)} 46v0.9`} stroke={FAINT} strokeWidth={0.26} />)}
            <rect x={AX.x0} y={32.4} width={0.5} height={3.6} fill={CAP} stroke="none" />
            <rect x={AX.x0} y={39} width={Math.max(0.01, sx(run) - AX.x0)} height={4} rx={0.4} fill={LAT} fillOpacity={0.85} stroke="none" />
            {streaming && run > TTFT && <path d={`M${sx(TTFT)} 38.2V43.8`} stroke={REQ} strokeWidth={0.6} />}
          </g>
          <Page x={33} y={9} p={streaming ? written : run >= 20.9 ? 1 : 0} o={axis} />
          {!streaming && run < 20.9 && <circle cx={50} cy={17.5} r={2.4} stroke={FAINT} strokeWidth={0.5} fill="none" strokeDasharray="9 6" opacity={axis} transform={`rotate(${t * 220} 50 17.5)`} />}
        </Svg>
        {[0, 5, 10, 15, 20].map((s) => (
          <T key={s} x={sx(s)} y={48.6} size={2.2} color={MUTED} o={axis} className="tabular">
            {s} 秒
          </T>
        ))}
        <T x={AX.x0 + 2} y={34.2} size={2.5} anchor="start" weight={600} color={CAP} o={axis}>
          别的请求，50 毫秒
        </T>
        <T x={Math.min(sx(run) + 1.4, 80)} y={41} size={2.8} anchor="start" weight={600} color={LAT} o={axis * (run > 0.2 ? 1 : 0)} className="tabular">
          <M>{run.toFixed(0)} 秒</M>
        </T>
        <T x={71} y={14} size={3} anchor="start" weight={600} color={REQ} o={axis * enter(t, b.show + 0.5)} scale={land(t, b.show + 0.5, still, 1.15)}>
          开头：第 <M>1</M> 秒
        </T>
        <T x={71} y={19.5} size={3} anchor="start" weight={600} color={LAT} o={axis * enter(t, b.still21)} scale={land(t, b.still21, still, 1.15)}>
          写完：第 <M>21</M> 秒
        </T>

        {/* the threads of the site */}
        <Svg>
          <g opacity={grid}>
            {Array.from({ length: THREADS }, (_, i) => {
              const [x, y] = at(i)
              const busy = i < BASE_THREADS
              const mine = !busy && i - BASE_THREADS < inside
              const [rx, ry] = room(i - BASE_THREADS)
              return (
                <g key={i}>
                  <rect x={x} y={y} width={1.8} height={1.8} rx={0.3} fill={busy ? (stuck ? ERR : CAP) : "var(--muted)"} fillOpacity={busy ? 0.75 : 1} stroke="none" />
                  {mine && <rect x={lerp(x, rx, out)} y={lerp(y, ry, out)} width={1.8} height={1.8} rx={0.3} fill={stuck ? ERR : LAT} stroke="none" />}
                </g>
              )
            })}
            <rect x={66.4} y={8.4} width={26} height={26.6} rx={1.2} stroke={LAT} strokeWidth={0.45} fill="none" opacity={out} />
            <path d="M65 8.4H94" stroke={LAT} strokeWidth={1.1} opacity={enter(t, b.box + 1.1)} />
          </g>
        </Svg>
        <T x={gx} y={6.6} size={2.6} anchor="start" color={MUTED} o={grid}>
          网站的 200 个线程
        </T>
        <T x={gx} y={38} size={2.8} anchor="start" weight={600} color={LAT} o={grid * (1 - enter(t, b.box - 0.2, 0.3))} className="tabular">
          挂着的提问 <M>{taken}</M>
        </T>
        <Big x={50} y={46} t={t} at={b.stop - 0.1} until={b.box - 0.2} still={still} color={ERR} size={4.6}>
          别的请求也进不来了
        </Big>
        <T x={79.4} y={39} size={2.8} weight={600} color={LAT} o={grid * enter(t, b.box + 0.5)}>
          问一问，自己一间
        </T>
        <T x={33} y={39} size={2.8} weight={600} color={GOOD} o={grid * enter(t, b.box + 0.7)}>
          别的接口，照常
        </T>
        <T x={79.4} y={5.4} size={2.6} weight={600} color={LAT} o={grid * enter(t, b.box + 1.1)}>
          上限
        </T>

        {/* so many a minute */}
        <Svg>
          <g opacity={limit}>
            <rect x={42} y={9} width={18} height={26} rx={1.2} fill={PAPER} stroke={level >= 1 ? ERR : "currentColor"} strokeWidth={0.45} />
            <rect x={42.8} y={34.2 - 24.4 * level} width={16.4} height={24.4 * level} rx={0.6} fill={LAT} fillOpacity={0.8} stroke="none" />
            {Array.from({ length: 9 }, (_, i) => {
              const q = (t * 0.8 + i / 9) % 1
              const over = level >= 1 && i % 2 === 0
              if (!over) return <circle key={i} cx={lerp(10, 40.5, q)} cy={22} r={1} fill={REQ} stroke="none" />
              const x = lerp(10, 40.5, q)
              const k = clamp01((x - 32) / 8.5)
              return <circle key={i} cx={x - k * 4} cy={lerp(22, 42, k)} r={1} fill={back > 0.5 ? GOOD : ERR} stroke="none" />
            })}
            <path d="M32.6 24L36.4 41.6" stroke={GOOD} strokeWidth={0.35} strokeDasharray="1 0.8" opacity={back} />
          </g>
        </Svg>
        <T x={62} y={14} size={2.8} anchor="start" weight={600} o={limit * enter(t, b.tok - 0.1)}>
          每分钟 <M>{OTPM / 10_000}</M> 万 token
        </T>
        <T x={62} y={19} size={2.6} anchor="start" color={MUTED} o={limit * enter(t, b.tok + 0.6)}>
          只合每秒 <M>6.7</M> 个回答
        </T>
        <Server x={38} y={46.5} w={24} h={7} label="原来的搜索结果" color={GOOD} o={limit * back} />

        {/* the bill */}
        <Svg>
          <g opacity={money}>
            <rect x={14} y={20} width={W * p(b.money + 0.2, 1.2)} height={8} rx={0.8} stroke={FAINT} strokeWidth={0.3} strokeDasharray="1 0.8" fill="none" />
            <rect x={14} y={20} width={usd(bigPart) * p(b.money + 0.2, 1.2)} height={8} rx={0.8} fill={LAT} fillOpacity={0.85} stroke="none" />
            {small > 0 && <rect x={14 + usd(bigPart) + 0.4} y={20} width={Math.max(0.4, usd(smallPart))} height={8} rx={0.3} fill={SEC} stroke="none" />}
          </g>
        </Svg>
        <T x={14} y={16.6} size={2.8} anchor="start" weight={600} color={MUTED} o={during(t, b.money + 0.3, b.fifty - 0.2)}>
          高峰每秒 <M>30</M> 个，全用大模型
        </T>
        <Big x={50} y={13} t={t} at={b.fifty - 0.1} until={b.eight - 0.2} still={still} color={ERR} size={5}>
          每月 {wan(FULL)}美元
        </Big>
        <Big x={50} y={13} t={t} at={b.eight - 0.1} still={still} color={GOOD} size={5}>
          每月 {wan(PART.big + PART.small)}美元
        </Big>
        <T x={86} y={32} size={2.8} anchor="end" weight={600} color={MUTED} o={money * enter(t, b.reuse)}>
          三成：用存好的答案
        </T>
        <T x={86} y={36.5} size={2.8} anchor="end" weight={600} color={SEC} o={money * enter(t, b.small)}>
          简单的：小模型
        </T>
        <T x={14} y={32} size={2.8} anchor="start" weight={600} color={LAT} o={money * enter(t, b.small + 0.6)}>
          难的：大模型
        </T>
      </Scene>
      <Outro t={t} at={b.outro} drag={b.drag} still={still}>
        把提问数往上拖，由你拍板
      </Outro>
    </>
  )
}

export const film: FilmDef = { title: "给系统接上大模型", audio, timing, poster: 30, Stage }

export default function LlmFeatureFilm() {
  return <FilmPlayer film={film} />
}
