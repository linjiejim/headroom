import { Bar, Box, Dot, INK, Line, Mark, STROKE, Word, range, type ChapterArt } from "jim-learn/kit/art"
import { trace } from "@/lab/colors"
import { Database, Queue, Server } from "./parts"

/** Sessions: who is signed in, one block each. */
function Sessions({ x, y, cols, n, color }: { x: number; y: number; cols: number; n: number; color?: string }) {
  return range(n).map((i) => <Bar key={i} x={x + (i % cols) * 11} y={y + Math.floor(i / cols) * 11} w={8} h={8} r={2} tone={color ? "ink" : "mid"} color={color} />)
}

/** Waiting requests at each of the machines the balancer can pick; the second is a slow one. */
const WAITING = [2, 7, 1, 3, 2]
const PICKED = [1, 3]

/** Traffic that doubles in two minutes, starting three minutes in; time in minutes. */
const traffic = (t: number) => 1 + Math.min(1, Math.max(0, (t - 3) / 2))
/** What the autoscaler runs, aiming at 80% full on machines that take three minutes to start; ten machines to begin with. */
const capacity = (t: number) => Math.ceil(Math.round((traffic(Math.floor(t * 2) / 2 - 3) / 0.8) * 800) / 100) / 8
const X = (t: number) => Math.round((28 + t * 24) * 10) / 10
const Y = (v: number) => Math.round((158 - v * 50) * 10) / 10
const TIMES = range(221).map((i) => i / 20)
const SHORT = TIMES.filter((t) => traffic(t) > capacity(t))

export default {
  // the same machine goes down twice: with the sessions on the machines its share of them is gone, with the sessions
  // in a store they share, none
  stateless: (
    <>
      {range(3).map((i) => (
        <g key={i}>
          <Box x={20 + i * 44} y={48} w={38} h={84} />
          {i === 1 && <path d="M76 58l14 14m0 -14l-14 14" fill="none" stroke={trace.error} strokeWidth={STROKE.subject} strokeLinecap="round" />}
          <Sessions x={24 + i * 44} y={86} cols={3} n={9} color={i === 1 ? trace.error : undefined} />
        </g>
      ))}
      <Line d="M160 24V156" tone="faint" />
      {range(3).map((i) => (
        <g key={i}>
          <Line d={`M${193 + i * 44} 65V78H237V88`} tone="mid" dash={i === 1} />
          <Server x={193 + i * 44} y={48} w={36} h={34} down={i === 1} />
        </g>
      ))}
      <Database x={237} y={123} w={118} h={70} />
      <Sessions x={189} y={110} cols={9} n={27} />
    </>
  ),

  // two machines picked at random, and the request goes to the one with fewer waiting: the slow one is left alone
  balancing: (
    <>
      {WAITING.map((n, i) => (
        <g key={i}>
          <Line
            d={`M86 90L150 ${26 + i * 32}`}
            {...(i === PICKED[1] ? { color: trace.request, width: STROKE.subject } : PICKED.includes(i) ? { tone: "ink", width: STROKE.join, dash: true } : { tone: "faint" })}
          />
          <Queue x={203} y={26 + i * 32} n={n} slots={7} cell={11} h={22} />
          <Line d={`M259 ${26 + i * 32}H270`} />
          <Server x={286} y={26 + i * 32} w={30} h={22} />
        </g>
      ))}
      <path d="M34 72H76L88 90L76 108H34L22 90Z" className="fill-popover" stroke={INK} strokeOpacity={0.24} strokeWidth={STROKE.thin} strokeLinejoin="round" />
      <Word x={55} y={90} size={14} middle>
        挑 2
      </Word>
    </>
  ),

  // a probe every 10 seconds and three failures in a row to be taken out: the machine that dies between two probes
  // goes on being sent requests for 25 seconds on average
  "health-checks": (
    <>
      <Bar x={98} y={74} w={100} h={32} r={0} color={trace.error} tone="soft" />
      <Line d="M22 90H298" tone="soft" width={STROKE.join} />
      {range(20).map((i) => (
        <Dot key={i} x={23 + i * 9} y={90} r={2.8} {...(i > 8 ? { color: trace.error, tone: "ink" } : { tone: "mid" })} />
      ))}
      {range(7).map((i) => (
        <g key={i}>
          <Line d={`M${38 + i * 40} 52V68`} tone="soft" />
          <Mark x={38 + i * 40} y={42} r={8} ok={i < 2} />
        </g>
      ))}
      <Word x={148} y={134} size={16} middle color={trace.error}>
        25 s
      </Word>
    </>
  ),

  // traffic doubles in two minutes; at 80% full and with machines that take three minutes to start, what is running
  // falls short in between
  autoscaling: (
    <>
      <path d={`M${X(SHORT[0])} ${Y(traffic(SHORT[0]))}${SHORT.map((t) => `L${X(t)} ${Y(traffic(t))}`).join("")}${[...SHORT].reverse().map((t) => `V${Y(capacity(t))}H${X(t)}`).join("")}Z`} fill={trace.error} fillOpacity={0.3} />
      <Line d="M28 158H292" tone="soft" width={STROKE.join} />
      <Line d={`M${X(0)} ${Y(capacity(0))}${TIMES.map((t) => `H${X(t)}V${Y(capacity(t))}`).join("")}`} color={trace.capacity} width={STROKE.subject} />
      <Line d={`M${TIMES.map((t) => `${X(t)} ${Y(traffic(t))}`).join("L")}`} tone="ink" width={STROKE.subject} />
      <Word x={28} y={Y(1.25) - 9} size={13} color={trace.capacity}>
        机器
      </Word>
      <Word x={28} y={Y(1) + 20} size={13}>
        流量
      </Word>
    </>
  ),
} satisfies ChapterArt
