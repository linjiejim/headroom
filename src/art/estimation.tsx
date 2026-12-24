import { Bar, Dot, INK, Line, Mark, STROKE, Word, range, type ChapterArt } from "jim-learn/kit/art"
import { trace } from "@/lab/colors"
import { Server } from "./parts"

/** The lesson's example: ten million users a day, 20 requests each, a tenth of them writes, 1 KB, kept five years, peaks of 3. */
const PEAK = ((10e6 * 20) / 86_400) * 3
/** Each quantity over what one machine takes: 5000 requests and 2000 writes a second, 10 TB. */
const NEEDS = [
  ["请求", PEAK / 5000],
  ["写入", (PEAK * 0.1) / 2000],
  ["存储", (10e6 * 20 * 0.1 * 1e3 * 365 * 5) / 10e12],
] as const

/** A year of incidents, in minutes down: one a month and 30 minutes a month on average, as in the lesson. */
const YEAR = [[24], [], [18, 40], [33], [], [11, 14], [106], [], [26, 9, 21], [], [17], [41]]

/** Unavailability of n replicas at 99%, when a share `beta` of the failures takes all of them down at once. */
const down = (n: number, beta: number) => beta * 0.01 + (1 - beta * 0.01) * ((1 - beta) * 0.01) ** n
/** On a log axis from 10⁻² down to 10⁻⁸. */
const level = (u: number) => 34 + ((-2 - Math.log10(u)) / 6) * 102

export default {
  // the line is one machine: storage needs 3.65 of them, requests 1.39, the rest a fraction of one
  "back-of-envelope": (
    <>
      {NEEDS.map(([name, share], i) => {
        const y = 28 + i * 42
        return (
          <g key={name}>
            <Word x={22} y={y + 13} size={13} middle start tone="mid">
              {name}
            </Word>
            <Bar x={60} y={y} w={Math.min(1, share) * 64} h={26} r={2} tone="mid" />
            {share > 1 && <Bar x={124} y={y} w={(share - 1) * 64} h={26} r={2} color={trace.capacity} tone="ink" />}
          </g>
        )
      })}
      <Line d="M124 18V162" color={trace.capacity} width={STROKE.join} dash />
      <Word x={132} y={158} size={14} color={trace.capacity}>
        1 台
      </Word>
    </>
  ),

  // minutes down in each month of a year, incident on incident, against a month's budget: 43.2 at 99.9%, 4.32 at
  // 99.99%. The average month is fine (30), three of them are not
  nines: (
    <>
      {YEAR.map((incidents, m) =>
        incidents.map((min, i) => {
          const below = incidents.slice(0, i).reduce((a, b) => a + b, 0)
          const over = incidents.reduce((a, b) => a + b, 0) > 43.2
          return <Bar key={`${m}-${i}`} x={24 + m * 18} y={154 - (below + min) * 1.2 + 1} w={13} h={min * 1.2 - 1.5} r={2} {...(over ? { color: trace.error, tone: "ink" } : { tone: "mid" })} />
        }),
      )}
      <Line d="M20 154H244" tone="soft" width={STROKE.join} />
      <Line d={`M20 ${154 - 43.2 * 1.2}H244`} tone="ink" dash />
      <Line d={`M20 ${154 - 4.32 * 1.2}H244`} tone="ink" dash />
      <Word x={252} y={154 - 43.2 * 1.2} size={13} middle start>
        99.9%
      </Word>
      <Word x={252} y={154 - 4.32 * 1.2} size={13} middle start>
        99.99%
      </Word>
    </>
  ),

  // five at 99.9% in a row: one down and nothing gets through (0.999⁵ = 99.5%). Two at 99% side by side: the other
  // one still answers (1 − 0.01² = 99.99%)
  "series-parallel": (
    <>
      <Line d="M18 52H118" tone="ink" width={STROKE.join} />
      <Line d="M118 52H222" dash />
      {range(5).map((i) => (
        <Server key={i} x={40 + i * 39} y={52} w={30} h={28} down={i === 2} />
      ))}
      <Mark x={236} y={52} r={8} />
      <Word x={250} y={52} size={13} middle start>
        99.5%
      </Word>
      <Line d="M18 126H64V106H100M136 106H176V126" dash />
      <Line d="M18 126H64V146H176V126H222" tone="ink" width={STROKE.join} />
      <Server x={118} y={106} w={30} h={28} down />
      <Server x={118} y={146} w={30} h={28} />
      <Mark x={236} y={126} r={8} ok />
      <Word x={250} y={126} size={13} middle start>
        99.99%
      </Word>
    </>
  ),

  // time down (log scale) against the number of replicas at 99%: each failing alone, every replica divides it by a
  // hundred; with one failure in ten taking all of them, it stops at a floor. At three: 31.5 s a year or 8.8 hours
  "correlated-failures": (
    <>
      <Line d={range(4).map((i) => `${i ? "L" : "M"}${52 + i * 72} ${level(down(i + 1, 0))}`).join("")} tone="mid" width={STROKE.join} dash />
      <Line d={range(4).map((i) => `${i ? "L" : "M"}${52 + i * 72} ${level(down(i + 1, 0.1))}`).join("")} color={trace.error} width={STROKE.subject} />
      {range(4).map((i) => (
        <g key={i}>
          {i > 0 && <Dot x={52 + i * 72} y={level(down(i + 1, 0))} r={4.5} tone="ink" />}
          <Dot x={52 + i * 72} y={level(down(i + 1, 0.1))} r={5.5} color={trace.error} tone="ink" />
          {range(i + 1).map((k) => (
            <rect key={k} x={52 + i * 72 - (i + 1) * 5.5 + k * 11 + 1} y={150} width={9} height={9} rx={2} fill={INK} fillOpacity={0.44} />
          ))}
        </g>
      ))}
      <Word x={196} y={level(down(3, 0.1)) - 18} size={14} middle color={trace.error}>
        8.8 小时
      </Word>
      <Word x={184} y={level(down(3, 0)) + 16} size={14} end>
        31.5 秒
      </Word>
    </>
  ),
} satisfies ChapterArt
