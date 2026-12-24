import { Axes, Bar, Box, Curve, Dot, Line, STROKE, Word, range, type ChapterArt } from "jim-learn/kit/art"
import { trace } from "@/lab/colors"
import { mg1 } from "@/lab/queueing"
import { Queue } from "./parts"

/** A small machine: with a request on it, or idle (闲). */
function Worker({ x, y, busy }: { x: number; y: number; busy?: boolean }) {
  return (
    <>
      <Box x={x - 14} y={y - 12} w={28} h={24}>
        {!busy && "闲"}
      </Box>
      {busy && <Bar x={x - 5} y={y - 7} w={10} h={14} r={2} color={trace.request} tone="ink" />}
    </>
  )
}

/** Ten services of 100 ms on average, in ms: all alike (C = 0), and one slow among nine quick ones so that C = 2. */
const STEADY = range(10).map(() => 100)
const LUMPY = [...range(9).map(() => 100 / 3), 700]

export default {
  // W = S / (1 − ρ), up to 12 times the service time: 5 times at 80%, and no end to it towards 100%
  utilization: (
    <>
      <Axes x={36} y={20} w={252} h={128} />
      <Line d="M276 20V148" dash />
      <Line d={`M228 ${148 - (5 / 12) * 128}V148`} dash />
      <Curve x={36} y={20} w={240} h={128} f={(rho) => 1 / (1 - rho) / 12} steps={240} color={trace.latency} area />
      <Dot x={228} y={148 - (5 / 12) * 128} r={6} color={trace.latency} tone="ink" />
      <Word x={216} y={90} size={16} end>
        5×
      </Word>
      <Word x={228} y={161} middle size={13} tone="mid">
        80%
      </Word>
      <Word x={276} y={161} middle size={13} tone="mid">
        100%
      </Word>
    </>
  ),

  // a request comes every 16 units of time and stays 96: whenever you look, 96 / 16 = 6 of them are inside
  "littles-law": (
    <>
      {range(12).map((i) => {
        const x = 24 + i * 16
        const inside = x < 164 && x + 96 > 164
        return <Bar key={i} x={x} y={25 + i * 11} w={96} h={8} r={2.5} {...(inside ? { color: trace.request, tone: "ink" } : {})} />
      })}
      <Line d="M164 16V164" tone="ink" width={STROKE.join} dash />
      <Word x={296} y={50} size={20} end>
        L = λW
      </Word>
    </>
  ),

  // both rows are ten services adding up to the same second; below each, on the same scale, the mean wait in the queue
  // at 80% load (Pollaczek–Khinchine): 200 ms and 1 s
  variability: [STEADY, LUMPY].map((services, row) => {
    const y = 26 + row * 74
    const wait = mg1(8, 0.1, row * 2).Wq
    return (
      <g key={row}>
        {services.map((ms, i) => (
          <Bar key={i} x={24 + services.slice(0, i).reduce((a, b) => a + b, 0) * 0.272} y={y} w={ms * 0.272 - 2} h={24} r={2.5} tone={ms > 100 ? "ink" : "mid"} />
        ))}
        <Bar x={24} y={y + 32} w={wait * 272 - 2} h={24} r={2.5} color={trace.latency} tone="ink" />
        <Word {...(row ? { x: 159, middle: true, className: "fill-background" } : { x: 86, middle: true, start: true, color: trace.latency })} y={y + 44} size={14}>
          {row ? "排 1 s" : "排 200 ms"}
        </Word>
      </g>
    )
  }),

  // nine requests and four machines both times. Queues of their own: one machine idles beside a queue of four. One
  // queue: none idles while anyone waits
  pooling: (
    <>
      {[2, 0, 4, 0].map((n, i) => (
        <g key={i}>
          <Queue x={57} y={36 + i * 36} n={n} slots={5} cell={10} h={22} />
          <Line d={`M92 ${36 + i * 36}H102`} />
          <Worker x={118} y={36 + i * 36} busy={i !== 1} />
        </g>
      ))}
      <Line d="M160 20V160" tone="faint" />
      <Queue x={213} y={90} n={5} slots={5} cell={10} h={22} />
      {range(4).map((i) => (
        <g key={i}>
          <Line d={`M248 90L272 ${36 + i * 36}`} />
          <Worker x={288} y={36 + i * 36} busy />
        </g>
      ))}
    </>
  ),
} satisfies ChapterArt
