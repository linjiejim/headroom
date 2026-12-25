import { FilmPlayer } from "../../FilmPlayer"
import { M, Scene, Svg, T, enter, lerp, type FilmDef, type StageProps } from "../../kit"
import { Big, ERR, FAINT, GOOD, LAT, MUTED, Outro, PAPER, REQ, SEC, behindOutro, during, land, move } from "../../parts"
import timing from "./timing.json"
import audio from "./audio.mp3"

/*
 * 一致性模型. A page that forgets, then the three rows of time behind it.
 *
 *   the comment is there, gone, back → the page slides off to the left, and three rows unfold: the primary and two
 *     replicas, the same versions, each row a little further behind (d and 2d, as in the lesson's lab)
 *   → a read is a dot on a row: it gets the version under it. Reading your own write too early is red; it waits, the dot
 *     slides right until the row has caught up: green → two reads on two rows step back a version: red; on one row: green
 *   → the rows fold into one: that is the strongest promise, and the arrow to it is long (held)
 *   → the three promises as three bars of cost.
 */

const T0 = 24
const T1 = 94
const px = (s: number) => lerp(T0, T1, s / 10)
const WRITES = [0, 1.8, 4.2, 6.4, 8.3]
const LAG = [0, 0.9, 1.8]
const ROW = [13, 25, 37]
const NAMES = ["主库", "从库 1", "从库 2"]

function Stage({ t, b, still }: StageProps) {
  const aside = move(t, b.copies - 0.3, 0.9, still)
  const rows = enter(t, b.copies + 0.3, 0.6)
  const slide = move(t, b.behind - 0.4, 1.2, still)
  const merge = move(t, b.single - 0.4, 1.1, still)
  const bars = enter(t, b.choose - 0.2, 0.5)
  const chart = rows * (1 - enter(t, b.choose - 0.4, 0.4))
  const has = t < b.gone - 0.1 || t > b.back - 0.1
  const wait = move(t, b.catch - 0.2, 1.1, still)
  const pin = move(t, b.pin - 0.2, 0.8, still)
  const rowY = (i: number) => lerp(ROW[i], 25, merge)
  const ver = (i: number, s: number) => WRITES.filter((w) => w + LAG[i] <= s).length
  // your own write is version 3, at 4.2 on the primary; you read replica 1 at 4.5, before it has it
  const mineX = lerp(4.5, 4.2 + LAG[1] + 0.15, wait)
  const own = during(t, b.own - 0.3, b.mono)
  const mono = during(t, b.noback - 1.2, b.linear - 0.1)
  const far = enter(t, b.far - 0.2, 0.4)
  const trip = still ? 1 : ((t - b.far) % 1.6) / 1.6
  const page = lerp(50, 7.4, aside)
  const k = lerp(1.6, 0.62, aside)
  const cost = [12, 1.5, 60]
  return (
    <>
      <Scene o={behindOutro(t, b.outro)}>
        <Svg>
          <g opacity={enter(t, 0.3, 0.5)}>
            <rect x={page - 8 * k} y={26 - 9 * k} width={16 * k} height={18 * k} rx={1.3 * k} fill={PAPER} strokeWidth={0.3} />
            {[-5, -1].map((d) => <rect key={d} x={page - 5.6 * k} y={26 + d * k} width={11.2 * k} height={2.6 * k} rx={0.5 * k} fill="var(--muted)" stroke="none" />)}
            {has && <rect x={page - 5.6 * k} y={26 + 3.2 * k} width={11.2 * k} height={2.8 * k} rx={0.5 * k} fill={LAT} stroke="none" />}
            {!has && <rect x={page - 5.6 * k} y={26 + 3.2 * k} width={11.2 * k} height={2.8 * k} rx={0.5 * k} fill="none" stroke={ERR} strokeWidth={0.35} strokeDasharray="0.9 0.6" />}
          </g>
          {/* the versions, row by row */}
          <g opacity={chart}>
            {ROW.map((_, i) => WRITES.map((w, v) => {
              const lag = LAG[i] * slide * (1 - merge)
              const x0 = px(Math.min(10, w + (v ? lag : 0)))
              const x1 = px(Math.min(10, (WRITES[v + 1] ?? 10) + (v + 1 < WRITES.length ? lag : 0)))
              return x1 > x0 ? <rect key={`${i}${v}`} x={x0} y={rowY(i) - 3} width={Math.max(0, x1 - x0 - 0.3)} height={6} rx={0.6} fill={v === 2 ? LAT : SEC} fillOpacity={v === 2 ? 0.75 : 0.18 + v * 0.13} stroke="none" opacity={i ? 1 - merge : 1} /> : null
            }))}
            {/* your own write, and reading it back */}
            <g opacity={own}>
              <path d={`M${px(4.2)} ${ROW[0] - 4.6}v3`} stroke={LAT} strokeWidth={0.7} />
              <circle cx={px(mineX)} cy={ROW[1]} r={1.7} fill={PAPER} stroke={wait > 0.95 ? GOOD : ERR} strokeWidth={0.8} />
              {wait > 0 && <path d={`M${px(4.5)} ${ROW[1] + 4.4}H${px(mineX)}`} stroke={LAT} strokeWidth={0.5} />}
            </g>
            {/* two reads, one after the other */}
            <g opacity={mono}>
              <path d={`M${px(7.5)} ${ROW[1]}L${px(7.95)} ${lerp(ROW[2], ROW[1], pin)}`} stroke={pin > 0.9 ? GOOD : ERR} strokeWidth={0.5} />
              <circle cx={px(7.5)} cy={ROW[1]} r={1.7} fill={PAPER} stroke={GOOD} strokeWidth={0.8} />
              <circle cx={px(7.95)} cy={lerp(ROW[2], ROW[1], pin)} r={1.7} fill={PAPER} stroke={pin > 0.9 ? GOOD : ERR} strokeWidth={0.8} />
            </g>
            {/* all the way to the one copy */}
            {far > 0 && (
              <g opacity={far}>
                <path d={`M${page + 6} 40H${px(8.6)}V29`} stroke={FAINT} strokeWidth={0.3} fill="none" />
                <circle cx={lerp(page + 6, px(8.6), trip < 0.5 ? trip * 2 : 2 - trip * 2)} cy={40} r={1.2} fill={trip < 0.5 ? REQ : GOOD} stroke="none" />
              </g>
            )}
          </g>
          {/* what each promise costs */}
          {bars > 0 && [0, 1, 2].map((i) => <rect key={i} x={52} y={12 + i * 11} width={36 * (cost[i] / 60) * move(t, b.choose + i * 0.25, 0.7, still)} height={5} rx={0.6} fill={i === 2 ? ERR : i === 0 ? GOOD : SEC} stroke="none" opacity={bars} />)}
        </Svg>
        <T x={50} y={46} size={4} weight={600} color={has ? GOOD : ERR} o={enter(t, b.gone - 0.1) * (1 - enter(t, b.copies - 0.3, 0.3))} scale={land(t, has ? b.back : b.gone, still)}>
          {has ? "又回来了" : "评论没了"}
        </T>
        {NAMES.map((n, i) => (
          <T key={n} x={T0 - 1.4} y={lerp(ROW[i], 25, merge)} size={2.5} anchor="end" weight={600} o={chart * (i ? 1 - merge : 1)}>
            {n}
          </T>
        ))}
        <T x={T1} y={ROW[2] + 5.6} size={2.4} anchor="end" color={MUTED} o={chart * (1 - merge) * slide}>
          时间；每一份都晚一点
        </T>
        <T x={56} y={49.6} size={3.6} weight={600} o={during(t, b.vow - 0.1, b.ryw - 0.1)}>
          读，能读到什么？
        </T>
        <T x={px(4.2)} y={ROW[0] - 6.4} size={2.8} weight={600} color={LAT} o={own}>
          你写的
        </T>
        <T x={56} y={49.6} size={3.6} weight={600} color={wait > 0.95 ? GOOD : ERR} o={own}>
          {wait > 0.95 ? "追上了，再回答" : `读到第 ${ver(1, mineX)} 版，自己写的是第 3 版`}
        </T>
        <T x={56} y={49.6} size={3.6} weight={600} color={pin > 0.9 ? GOOD : ERR} o={mono}>
          {pin > 0.9 ? "两次都问同一份" : "先看到新的，又退回旧的"}
        </T>
        <T x={56} y={18} size={3.6} weight={600} color={SEC} o={merge * during(t, b.single, b.choose - 0.4)}>
          好像只有一份
        </T>
        <Big x={56} y={47} t={t} at={b.sixty} until={b.choose - 0.3} still={still} color={ERR} size={5}>
          每次读 <M>60 ms</M>
        </Big>
        {["自己写的，看得到", "不会退回旧的", "像只有一份"].map((n, i) => (
          <T key={n} x={50} y={14.5 + i * 11} size={3} anchor="end" weight={600} o={bars}>
            {n}
          </T>
        ))}
        {["十来毫秒", "几乎不花", "60 ms"].map((n, i) => (
          <T key={n} x={(i === 2 ? 50.8 : 53.6) + 36 * (cost[i] / 60)} y={14.5 + i * 11} size={2.8} anchor={i === 2 ? "end" : "start"} color={i === 2 ? "var(--background)" : MUTED} o={enter(t, b.choose + 0.6 + i * 0.2)}>
            {n}
          </T>
        ))}
        <T x={60} y={47} size={3.8} weight={600} color={GOOD} o={enter(t, b.enough - 0.1)} scale={land(t, b.enough, still)}>
          多数时候，第一条就够
        </T>
      </Scene>
      <Outro t={t} at={b.outro} drag={b.drag} still={still}>
        换着看三种承诺，比一比红点
      </Outro>
    </>
  )
}

export const film: FilmDef = { title: "一致性模型", audio, timing, poster: 14.5, Stage }

export default function ConsistencyModelsFilm() {
  return <FilmPlayer film={film} />
}
