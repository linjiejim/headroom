import * as React from "react"
import { Button } from "jim-learn/kit/ui"
import { CacheNode, ClientNode, DatabaseNode, FlowMap, Lab, LabControls, LabNote, LabReadouts, LabStage, Pipe, QueueNode, Readout, ServerNode, SliderField, VsReadout, trace } from "@/lab"

/*
 * The case chapter's one lab: the same system grows with a traffic slider. The slider stops at the next
 * number the current design cannot get past (a milestone); a card asks for a decision with two or three
 * options; the case's models compute what the chosen design does at that traffic, wrong choices included,
 * and the slider moves on only once the design holds up to the next milestone. Decisions made so far are
 * listed with what each one costs: the decision record of the method chapter.
 *
 * A case supplies the milestones, which options carry the system to the next one (`works`), and
 * `evaluate`: the stations to draw, the readouts (simulation beside theory where there is one) and a note.
 */

export interface CaseOption {
  id: string
  label: string
}

export interface Milestone {
  /** The traffic at which the design so far runs out. */
  at: number
  title: string
  question: string
  options: CaseOption[]
}

export type Choices = (string | undefined)[]

export interface CaseReadout {
  label: string
  /** A simulated value beside its theory … */
  sim?: string
  theory?: string
  /** … or a single value. */
  value?: string
  sub?: string
  color?: string
}

export interface CaseStation {
  kind: "client" | "server" | "cache" | "db" | "queue"
  /** Inside the node, about four characters. */
  label: string
  sub?: string
  sub2?: string
  load?: number
  dim?: boolean
}

export interface CaseState {
  /** One or two rows of up to four stations, joined left to right. */
  stations: CaseStation[][]
  readouts: CaseReadout[]
  note: string
  tone: "good" | "warn" | "bad" | "neutral"
}

export interface CaseDef {
  title: string
  hint: string
  traffic: { label: string; min: number; max: number; format: (v: number) => string }
  milestones: Milestone[]
  /** Whether option `id` at milestone k carries the design to the next milestone. */
  works(k: number, id: string, choices: Choices): boolean
  /** The system at traffic x with these choices; `open` is the milestone whose card is showing, if any. */
  evaluate(x: number, choices: Choices, open: number | null): CaseState
  /** What the chosen option costs, for the decision record. */
  cost(k: number, id: string): string
}

function Diagram({ rows, label }: { rows: CaseStation[][]; label: string }) {
  const W = 340
  const ROW = 96
  const height = rows.length * ROW + 8
  return (
    <FlowMap width={W} height={height} label={label}>
      {rows.map((row, r) => {
        const y = 36 + r * ROW
        const n = row.length
        const xs = row.map((_, i) => (n === 1 ? W / 2 : 40 + (i * (W - 80)) / (n - 1)))
        return (
          <g key={r}>
            {row.slice(1).map((s, i) => (
              <Pipe key={i} points={[[xs[i] + 30, y], [xs[i + 1] - 32, y]]} dashed={s.dim} />
            ))}
            {row.map((s, i) => {
              const p = { x: xs[i], y, label: s.label, sub: s.sub, sub2: s.sub2, load: s.load, dim: s.dim, status: (s.load ?? 0) >= 1 ? ("hot" as const) : ("ok" as const) }
              if (s.kind === "client") return <ClientNode key={i} {...p} w={56} h={36} load={undefined} />
              if (s.kind === "cache") return <CacheNode key={i} {...p} w={58} />
              if (s.kind === "db") return <DatabaseNode key={i} {...p} w={58} h={46} />
              if (s.kind === "queue")
                return <QueueNode key={i} x={xs[i]} y={y} length={s.dim ? 0 : 3} slots={4} label={s.label} sub={s.sub} sub2={s.sub2} dim={s.dim} />
              return <ServerNode key={i} {...p} w={58} />
            })}
          </g>
        )
      })}
    </FlowMap>
  )
}

export function CaseLab({ def }: { def: CaseDef }) {
  const { traffic, milestones } = def
  const [x, setX] = React.useState(traffic.min)
  const [choices, setChoices] = React.useState<Choices>([])
  const firstOpen = milestones.findIndex((_, k) => !choices[k] || !def.works(k, choices[k]!, choices))
  const cap = firstOpen < 0 ? traffic.max : milestones[firstOpen].at
  // the card of the milestone the slider is standing on (the open one, or one decided at this very traffic)
  const card = (() => {
    for (let k = milestones.length - 1; k >= 0; k--) {
      if (firstOpen >= 0 && k > firstOpen) continue
      if (Math.abs(x - milestones[k].at) <= milestones[k].at * 1e-6) return k
    }
    return null
  })()
  const dx = React.useDeferredValue(x)
  const dChoices = React.useDeferredValue(choices)
  const state = React.useMemo(() => def.evaluate(dx, dChoices, card), [def, dx, dChoices, card])
  const choose = (k: number, id: string) => setChoices((c) => [...c.slice(0, k), id])
  const next = firstOpen < 0 ? null : firstOpen
  const nextAt = next == null ? null : milestones[next].at
  // standing on an open milestone: the slider can't go right until the card is answered. At the very start it
  // can't go anywhere (every case opens with a decision at its lowest traffic), so it shows as off, with the reason.
  const blocked = nextAt != null && x >= nextAt
  const stuck = blocked && x <= traffic.min
  const decided = milestones.map((m, k) => ({ m, k, id: choices[k] })).filter(({ k, id }) => id && def.works(k, id, choices) && (firstOpen < 0 || k < firstOpen))

  return (
    <Lab
      title={def.title}
      hint={def.hint}
      onReset={() => {
        setX(traffic.min)
        setChoices([])
      }}
    >
      <LabStage>
        <Diagram rows={state.stations} label={`${traffic.label} ${traffic.format(x)}：${state.note}`} />
      </LabStage>
      <LabControls columns={1}>
        <SliderField
          label={traffic.label}
          value={x}
          onChange={(v) => setX(Math.min(v, cap))}
          min={traffic.min}
          max={traffic.max}
          log
          format={traffic.format}
          color={trace.request}
          disabled={stuck}
        />
        {blocked && (
          <p className="text-small font-medium">
            {stuck ? "先在下面拍板，滑杆才能往右拖。" : "现在的设计到这里撑不住了：先在下面拍板，选对了滑杆才能接着往右。"}
          </p>
        )}
        {nextAt != null && !blocked && (
          <div className="flex items-center justify-between gap-3 text-small text-muted-foreground">
            <span>到 {traffic.format(nextAt)} 时现在的设计会撑不住，要先拍板。</span>
            <Button size="sm" variant="secondary" onClick={() => setX(nextAt)}>
              长到 {traffic.format(nextAt)}
            </Button>
          </div>
        )}
        {card != null && (
          <div className="rounded-lg border p-3">
            <div className="text-small font-medium">
              {traffic.format(milestones[card].at)} · {milestones[card].title}
            </div>
            <p className="mt-1 text-small text-muted-foreground">{milestones[card].question}</p>
            <div className="mt-2 grid gap-1.5" role="group" aria-label={milestones[card].title}>
              {milestones[card].options.map((o) => {
                const picked = choices[card] === o.id
                const ok = def.works(card, o.id, choices)
                return (
                  <button
                    key={o.id}
                    type="button"
                    aria-pressed={picked}
                    onClick={() => choose(card, o.id)}
                    className={[
                      "w-full rounded-md border px-3 py-2 text-left text-small transition-colors",
                      picked ? (ok ? "border-success bg-success-subtle" : "border-destructive bg-destructive-subtle") : "hover:bg-accent",
                    ].join(" ")}
                  >
                    {o.label}
                    {picked && <span className={ok ? "ml-1.5 text-success" : "ml-1.5 text-destructive"}>{ok ? "✓ 撑得住" : "✗ 撑不住"}</span>}
                  </button>
                )
              })}
            </div>
          </div>
        )}
      </LabControls>
      <LabReadouts>
        {state.readouts.map((r) =>
          r.sim != null ? (
            <VsReadout key={r.label} label={r.label} sim={r.sim} theory={r.theory} color={r.color} note={r.sub} />
          ) : (
            <Readout key={r.label} label={r.label} value={r.value ?? ""} sub={r.sub} color={r.color} />
          ),
        )}
      </LabReadouts>
      <LabNote tone={state.tone}>{state.note}</LabNote>
      {decided.length > 0 && (
        <div className="border-t px-4 py-3 text-small">
          <div className="mb-1.5 font-medium">决策记录</div>
          <ul className="space-y-1 text-muted-foreground">
            {decided.map(({ m, k, id }) => (
              <li key={k}>
                <span className="text-foreground">{m.title}：</span>
                {m.options.find((o) => o.id === id)?.label}。{def.cost(k, id!)}
              </li>
            ))}
          </ul>
        </div>
      )}
    </Lab>
  )
}
