import * as React from "react"
import { ControlField, FlowMap, Label, Lab, LabControls, LabNote, LabReadouts, LabStage, Readout, Segmented, SliderField, trace } from "@/lab"
import { Legend } from "@/widgets/replication/parts"
import { SCENES, expected, runScene, type Attempt, type Level, type SceneId, type SceneRun } from "./isolation"

/*
 * Two transactions on one time axis, run by the small multi-version store in ./isolation.ts. A bar is one run of a
 * transaction; the ring is a read (with what it saw), the square a write, the tick its commit, the cross a refusal.
 * Under them, the rows everybody can see, changing at each commit.
 *
 * Picture, 340 × 178: names at x 4, time 0–200 ms from x 50 to 334 (1.42 px a ms). Bars at y 40 and 98, 10 high.
 * A first run's labels sit above its bar (y −12), a retry's below it (y +24), so the two never meet.
 * The committed rows: a line at y 146, a dot where each commit lands on it, its values at y 164.
 */

const X0 = 50
const X1 = 334
const SPAN = 200
const Y = [40, 98]
const x = (t: number) => X0 + (Math.min(SPAN, Math.max(0, t)) / SPAN) * (X1 - X0)
const INITIAL = { scene: "lost" as SceneId, level: "rc" as Level, delay: 20 }
const TXN = [trace.request, trace.second]

const SCENE_OPTIONS = [
  { value: "report", label: "两次读不一样" },
  { value: "lost", label: "丢失更新" },
  { value: "skew", label: "写偏斜" },
] as const
const LEVEL_OPTIONS = [
  { value: "rc", label: "读已提交" },
  { value: "si", label: "快照隔离" },
  { value: "ser", label: "可串行化" },
] as const

function Bar({ a }: { a: Attempt }) {
  const y = Y[a.txn]
  const color = TXN[a.txn]
  const below = a.n > 0
  return (
    <g opacity={a.ok ? 1 : 0.75}>
      <rect x={x(a.start)} y={y - 5} width={x(a.end) - x(a.start)} height={10} rx={5} fill={color} fillOpacity={0.18} stroke="none" />
      {a.wait && <rect x={x(a.wait[0])} y={y - 5} width={Math.max(2, x(a.wait[1]) - x(a.wait[0]))} height={10} fill={trace.latency} stroke="none" />}
      {a.marks.map((m, i) => (
        <g key={i}>
          {m.kind === "read" ? <circle cx={x(m.t)} cy={y} r={4} fill="var(--background)" stroke={color} strokeWidth={2} /> : <rect x={x(m.t) - 4} y={y - 4} width={8} height={8} rx={1.5} fill={color} stroke="none" />}
          {m.label && (
            <Label x={x(m.t) - 4} y={below ? y + 24 : y - 12} anchor="start" size={12}>
              {m.label}
            </Label>
          )}
        </g>
      ))}
      {a.ok ? (
        <path d={`M${x(a.end) - 1} ${y}l3.5 4l6 -8`} stroke={trace.good} strokeWidth={2} />
      ) : (
        <path d={`M${x(a.end) - 5} ${y - 5}l10 10m0 -10l-10 10`} stroke={trace.error} strokeWidth={2} />
      )}
    </g>
  )
}

function Picture({ run, id }: { run: SceneRun; id: SceneId }) {
  const scene = SCENES[id]
  // the values between two commits, dropped where the stretch is too short to write in
  const parts = run.states.map((s, i) => ({ from: x(s.t), to: i + 1 < run.states.length ? x(run.states[i + 1].t) : X1, text: scene.show(s.rows) }))
  const tone = run.right ? trace.good : trace.error
  return (
    <FlowMap width={340} height={178} label={`${scene.names.join("、")}两个事务，最后${scene.show(run.rows)}${run.right ? "" : "，和一个一个做的结果不一样"}`}>
      {scene.names.map((name, k) => (
        <g key={name}>
          <Label x={4} y={Y[k] + 4} anchor="start" size={12} color={TXN[k]}>
            {name}
          </Label>
          <path d={`M${X0} ${Y[k]}H${X1}`} stroke="var(--border)" />
        </g>
      ))}
      {run.attempts.map((a, i) => (
        <Bar key={i} a={a} />
      ))}
      <Label x={4} y={150} anchor="start" size={12} muted>
        已提交
      </Label>
      <path d={`M${X0} 146H${X1}`} stroke="var(--muted-foreground)" />
      {run.attempts
        .filter((a) => a.ok && run.states.some((s) => s.t === a.end))
        .map((a) => (
          <circle key={a.txn} cx={x(a.end)} cy={146} r={4} fill={TXN[a.txn]} stroke="none" />
        ))}
      {parts.map((p, i) => {
        const last = i === parts.length - 1
        return p.to - p.from > p.text.length * 8 + 8 || last ? (
          <Label key={i} x={last ? X1 : p.from + 2} y={164} anchor={last ? "end" : "start"} size={12} color={last ? tone : undefined}>
            {p.text}
          </Label>
        ) : null
      })}
    </FlowMap>
  )
}

function noteFor(id: SceneId, level: Level, run: SceneRun): { tone: "good" | "bad" | "warn"; text: string } {
  const seen = run.attempts[0].seen
  if (!run.right) {
    if (id === "report") return { tone: "bad", text: `对账先读到转账前的 A，再读到转账后的 B，加起来 ${seen.a! + seen.b!}：凭空多出 100。读已提交的每次读都拿最新提交的值，两次读之间别人可以插进来。` }
    if (id === "lost") return { tone: "bad", text: "两笔都读到 100，各自算好新余额写回去，后写的盖掉先写的：充值的 50 没了，两笔却都报了成功。" }
    return { tone: "bad", text: `两人都查到在线 2 台，改的又是不同的行，没有谁盖掉谁，数据库看不出冲突。${level === "si" ? "快照隔离只查「我要改的行有没有被别人改过」，查不到这种。" : ""}结果一台都不剩。` }
  }
  if (run.retries > 0)
    return id === "lost"
      ? { tone: "warn", text: "第二笔要写的那一行，在它开始之后被别人改过：数据库拒绝了它，程序从头再做一遍，这次读到了新余额。钱对了，代价是白做一遍。" }
      : { tone: "warn", text: "提交时数据库发现它读过的行已经变了，拒绝了它。从头再查一遍，只剩一台在线，于是不关了。规则守住了，代价是白做一遍。" }
  if (id === "report" && level !== "rc") return { tone: "good", text: `对账从头到尾读的都是它开始那一刻的数据，转账提交了也看不见：合计 ${seen.a! + seen.b!}，正好。它没有改数据，所以也不会被拒绝。` }
  return { tone: "good", text: "这个先后下没有出错：后一个开始得够晚，看到的已经是前一个的结果。" }
}

export function IsolationLab() {
  const [scene, setScene] = React.useState<SceneId>(INITIAL.scene)
  const [level, setLevel] = React.useState<Level>(INITIAL.level)
  const [delay, setDelay] = React.useState(INITIAL.delay)
  const run = React.useMemo(() => runScene(scene, level, delay), [scene, level, delay])
  const note = noteFor(scene, level, run)
  const report = run.attempts[0].seen
  return (
    <Lab
      title="两个事务交错"
      hint="选一种交错和一个隔离级别，再拖第二个事务晚多久开始。圆圈是读，方块是写，对勾是提交，叉是被数据库拒绝。"
      onReset={() => {
        setScene(INITIAL.scene)
        setLevel(INITIAL.level)
        setDelay(INITIAL.delay)
      }}
    >
      <LabStage>
        <Picture run={run} id={scene} />
        <Legend
          items={[
            { label: "第一个事务", color: TXN[0] },
            { label: "第二个事务", color: TXN[1] },
            { label: "在等行锁", color: trace.latency },
          ]}
        />
      </LabStage>
      <LabControls columns={1}>
        <ControlField label="哪种交错">
          <Segmented<SceneId> value={scene} onValueChange={(v) => v && setScene(v)} aria-label="哪种交错" options={[...SCENE_OPTIONS]} />
        </ControlField>
        <ControlField label="隔离级别">
          <Segmented<Level> value={level} onValueChange={(v) => v && setLevel(v)} aria-label="隔离级别" options={[...LEVEL_OPTIONS]} />
        </ControlField>
        <SliderField label="第二个事务晚多久开始" value={delay} onChange={setDelay} min={0} max={100} step={5} format={(v) => `${v} ms`} color={TXN[1]} />
      </LabControls>
      <LabReadouts>
        {scene === "report" ? (
          <Readout label="对账算出的合计" value={`${report.a! + report.b!}`} sub="应该是 1000" color={run.right ? trace.good : trace.error} />
        ) : (
          <Readout label="最后留下的" value={SCENES[scene].show(run.rows)} sub={`一个一个做，应该是「${expected(scene)}」`} color={run.right ? trace.good : trace.error} />
        )}
        <Readout label="被拒绝、重做" value={`${run.retries} 次`} color={run.retries ? trace.latency : undefined} />
        <Readout label="两个都做完" value={`${Math.round(run.end)} ms`} color={trace.latency} />
      </LabReadouts>
      <LabNote tone={note.tone}>{note.text}</LabNote>
    </Lab>
  )
}
