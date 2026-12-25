import { SCENES, runScene, type Attempt, type SceneRun } from "@/widgets/storage/isolation"
import { FilmPlayer } from "../../FilmPlayer"
import { M, Scene, Svg, T, clamp01, enter, lerp, type FilmDef, type StageProps } from "../../kit"
import { Big, Database, ERR, FAINT, GOOD, LAT, MUTED, Outro, PAPER, REQ, SEC, Server, behindOutro, land, move } from "../../parts"
import timing from "./timing.json"
import audio from "./audio.mp3"

/*
 * 隔离级别. A sum that doesn't add up, then why, on two lanes of time played by the lab's own engine (runScene).
 *
 *   100 + 50 + 30 = 180, but 130 is there: the +50 and the +30 move down and become the two lanes' names
 *   → act one, 读已提交: both read 100, 150 goes in, 130 goes over it (held)
 *   → act two, the same two under 快照隔离: the second write is refused, starts again, 180
 *   → act three: the account becomes two machines; both lanes see two, each turns off its own: none left, no refusal.
 */

const ACTS = { lost: runScene("lost", "rc", 20), saved: runScene("lost", "si", 20), skew: runScene("skew", "si", 20) }
const LANE = [15, 27]
const X0 = 24
const tx = (ms: number) => X0 + ms * 0.47
const COLOR = [REQ, SEC]

function Run({ a, now }: { a: Attempt; now: number }) {
  if (now < a.start) return null
  const y = LANE[a.txn]
  const c = COLOR[a.txn]
  const done = now >= a.end
  const x1 = tx(Math.min(now, a.end))
  return (
    <g opacity={done && !a.ok ? 0.55 : 1}>
      <rect x={tx(a.start)} y={y - 1.7} width={Math.max(0.1, x1 - tx(a.start))} height={3.4} rx={1.7} fill={c} fillOpacity={0.2} stroke="none" />
      {a.marks.filter((m) => m.t <= now).map((m, i) => (m.kind === "read" ? <circle key={i} cx={tx(m.t)} cy={y} r={1.2} fill={PAPER} stroke={c} strokeWidth={0.6} /> : <rect key={i} x={tx(m.t) - 1.2} y={y - 1.2} width={2.4} height={2.4} rx={0.4} fill={c} stroke="none" />))}
      {done && (a.ok ? <path d={`M${x1 + 0.4} ${y}l1.2 1.4l2.2 -3`} stroke={GOOD} strokeWidth={0.7} fill="none" /> : <path d={`M${x1 - 1.6} ${y - 1.6}l3.2 3.2m0 -3.2l-3.2 3.2`} stroke={ERR} strokeWidth={0.7} />)}
    </g>
  )
}

function Stage({ t, b, still }: StageProps) {
  const act = t < b.strict - 0.2 ? "lost" : t < b.skew - 0.2 ? "saved" : "skew"
  const run: SceneRun = ACTS[act]
  const keys: [number, number][] =
    act === "lost" ? [[b.ra - 0.2, 0], [b.rb, 20], [b.over, 40], [b.wa, 50], [b.wa + 0.8, 61], [b.wb, 70], [b.cover, 81]]
    : act === "saved" ? [[b.strict, 0], [b.changed - 0.3, 61], [b.refuse, 70], [b.redo, 80], [b.right + 0.4, 90], [b.fine, 131], [b.fine + 0.6, 141]]
    : [[b.blind + 1.2, 0], [b.two, 22], [b.off, 50], [b.off + 0.7, 70], [b.none, 81]]
  let now = t < keys[0][0] ? -1 : keys.at(-1)![1]
  for (let i = 1; i < keys.length; i++)
    if (t >= keys[i - 1][0] && t < keys[i][0]) {
      now = lerp(keys[i - 1][1], keys[i][1], clamp01((t - keys[i - 1][0]) / (keys[i][0] - keys[i - 1][0])))
      break
    }
  const rows = run.states.filter((s) => s.t <= now || s.t === -Infinity).at(-1)!.rows
  const go = move(t, b.both - 0.4, 1.0, still)
  const lanes = enter(t, b.both + 0.2, 0.5)
  const machines = enter(t, b.skew + 0.6, 0.5)
  const names = act === "skew" ? SCENES.skew.names : ["充值 +50", "返现 +30"]
  const bad = act === "lost" ? t >= b.cover - 0.1 : act === "skew" && t >= b.zero - 0.1
  const acctO = enter(t, 0.3, 0.5) * (1 - enter(t, b.skew - 0.6, 0.35))
  return (
    <>
      <Scene o={behindOutro(t, b.outro)}>
        {/* the sum */}
        <T x={26} y={19} size={5.4} weight={600} o={enter(t, 0.5) * (1 - go)} className="tabular">
          <M>100</M>
        </T>
        <T x={lerp(42, 12, go)} y={lerp(19, LANE[0], go)} size={lerp(5.4, 3, go)} weight={600} color={REQ} o={enter(t, b.top - 0.1) * (1 - lanes)} className="tabular">
          <M>+ 50</M>
        </T>
        <T x={lerp(57, 12, go)} y={lerp(19, LANE[1], go)} size={lerp(5.4, 3, go)} weight={600} color={SEC} o={enter(t, b.back - 0.1) * (1 - lanes)} className="tabular">
          <M>+ 30</M>
        </T>
        <T x={74} y={19} size={5.4} weight={600} o={enter(t, b.should - 0.1) * (1 - go)} className="tabular">
          <M>= 180</M>
        </T>

        {/* the lanes */}
        <Svg>
          <g opacity={lanes}>
            {LANE.map((y) => <path key={y} d={`M${X0} ${y}H94`} stroke={FAINT} strokeWidth={0.22} />)}
            {run.attempts.map((a, i) => <Run key={i} a={a} now={now} />)}
          </g>
        </Svg>
        {names.map((n, k) => (
          <T key={k} x={12} y={LANE[k]} size={3} weight={600} color={COLOR[k]} o={lanes}>
            {n}
          </T>
        ))}
        {run.attempts.flatMap((a, i) => a.marks.map((m, j) => (
          <T key={`${i}-${j}`} x={tx(m.t) - 1.2} y={LANE[a.txn] + (a.n ? 4.4 : -4)} size={2.8} anchor="start" weight={600} o={now >= m.t ? lanes : 0} className="tabular">
            {m.label}
          </T>
        )))}

        {/* what everybody sees */}
        <Database x={50} y={45} w={24} h={14} o={acctO} color={bad || (t > b.only - 0.1 && t < b.both) ? ERR : act === "saved" && t > b.fine + 0.4 ? GOOD : undefined} />
        <T x={50} y={46} size={5} weight={600} color={t < b.both ? (t > b.only - 0.1 ? ERR : undefined) : bad ? ERR : act === "saved" && t > b.fine + 0.4 ? GOOD : undefined} o={acctO} scale={land(t, act === "saved" ? b.fine + 0.5 : t < b.both ? b.only : b.cover, still)} className="tabular">
          <M>{t < b.both ? (t < b.only - 0.1 ? "?" : 130) : rows.a}</M>
        </T>
        <T x={35} y={45} size={2.8} anchor="end" color={MUTED} o={acctO}>
          账户里
        </T>
        {(["a", "b"] as const).map((k, i) => (
          <Server key={k} x={38 + i * 24} y={44} w={16} h={11} label={`机器 ${k.toUpperCase()}`} sub={act === "skew" && rows[k] ? "在线" : "关了"} subColor={act === "skew" && rows[k] ? GOOD : ERR} dead={act === "skew" && !rows[k] ? 1 : 0} o={machines} />
        ))}
        <Big x={76} y={45} t={t} at={b.gone} until={b.strict - 0.2} still={still} color={ERR} size={4.4}>
          少了 <M>50</M>
        </Big>
        <Big x={78} y={45} t={t} at={b.refuse} until={b.right - 0.2} still={still} color={ERR} size={3.8}>
          有人改过，重来
        </Big>
        <Big x={78} y={45} t={t} at={b.twice} until={b.skew - 0.2} still={still} color={LAT} size={3.8}>
          代价：做两遍
        </Big>
        <Big x={84} y={44} t={t} at={b.zero} still={still} color={ERR} size={4.4}>
          <M>0</M> 台在线
        </Big>
      </Scene>
      <Outro t={t} at={b.outro} drag={b.drag} still={still}>
        把第二个事务往后拖，再换级别
      </Outro>
    </>
  )
}

export const film: FilmDef = { title: "隔离级别", audio, timing, poster: 22, Stage }

export default function IsolationFilm() {
  return <FilmPlayer film={film} />
}
