import * as React from "react"
import { Bar, Curve, Dot, Gap, Line, Mark, STROKE, Word, range, type ChapterArt } from "jim-learn/kit/art"
import { trace } from "@/lab/colors"
import { rng } from "@/lab/random"
import { Server } from "./parts"

/** Response time on a log axis, 10 ms to 60 s. */
const msX = (ms: number) => 24 + (Math.log10(ms / 10) / Math.log10(6000)) * 272
/** A backend with a mean of 50 ms, a p99 of 200 and a p99.9 of 600: nearly all quick, and 2% that drag. */
const density = (ms: number) => [
  [0.98, 46, 0.35],
  [0.02, 200, 0.668],
].reduce((sum, [share, median, s]) => sum + (share / s) * Math.exp(-((Math.log(ms / median) / s) ** 2) / 2), 0)

/** When each of seven clients tries again after failing together at 0, waiting 1, 2, 4, 8 or up to that at random. */
const TRIES = [false, true].map((jitter) => {
  const r = rng(12)
  return range(7).map(() => {
    let t = 0
    return [0, ...range(4).map((k) => (t += 2 ** k * (jitter ? r() : 1)))]
  })
})

/** One run of the lesson's simulation, second by second: all attempts, and answers that came in time. */
const ATTEMPTS = [177, 177, 199, 182, 191, 187, 180, 181, 178, 174, 161, 197, 390, 557, 557, 550, 566, 603, 595, 578, 531, 541, 518, 529, 515, 516, 506, 501, 525, 535, 532, 524]
const ANSWERS = [163, 177, 201, 184, 164, 182, 206, 178, 193, 172, 74, 70, ...range(20).map(() => 0)]
const secX = (t: number) => 24 + t * 8.75
const perSec = (v: number) => 156 - v * 0.21

/** Calls on their way along a wire. */
function Calls({ d }: { d: string }) {
  return <path d={d} fill="none" stroke={trace.request} strokeWidth={5} strokeLinecap="round" strokeDasharray="0.01 16" strokeDashoffset={-8} />
}

/** Two terminals and a lever between a caller and the one it calls. */
function Breaker({ y, angle, down, children }: { y: number; angle: number; down?: boolean; children?: React.ReactNode }) {
  const a = (angle * Math.PI) / 180
  return (
    <>
      <Server x={46} y={y} w={44} h={34} />
      <Line d={`M68 ${y}H132M188 ${y}H252`} tone="ink" width={STROKE.join} />
      {children}
      <Line d={`M132 ${y}L${132 + 56 * Math.cos(a)} ${y - 56 * Math.sin(a)}`} tone="ink" width={STROKE.subject + 0.5} />
      <Dot x={132} y={y} r={4} tone="ink" />
      <Dot x={188} y={y} r={4} tone="ink" />
      <Server x={274} y={y} w={44} h={34} down={down} />
    </>
  )
}

export default {
  // the timeout goes just past the tail: at 100 ms it cuts off calls that would have made it, at 30 s the ones that
  // never answer hold their threads
  timeouts: (
    <>
      <Curve x={24} y={30} w={msX(1000) - 24} h={110} from={Math.log(10)} to={Math.log(1000)} steps={120} f={(t) => density(Math.exp(t)) / 2.9} color={trace.latency} area />
      <Line d="M24 140H296" tone="soft" width={STROKE.join} />
      {(
        [
          [100, "100 ms", false],
          [1000, "1 s", true],
          [30_000, "30 s", false],
        ] as const
      ).map(([ms, name, ok]) => (
        <g key={name}>
          <Line d={`M${msX(ms)} 52V140`} tone={ok ? "ink" : "mid"} width={ok ? STROKE.join : STROKE.thin} dash />
          <Mark x={msX(ms)} y={42} r={8} ok={ok} />
          <Word x={msX(ms)} y={155} middle size={13} tone={ok ? "ink" : "mid"}>
            {name}
          </Word>
        </g>
      ))}
    </>
  ),

  // one row a client, one dot a try. Backing off by the same rule they all come back at once, every time; with
  // jitter they spread out
  retries: (
    <>
      {TRIES.map((clients, half) =>
        clients.map((tries, c) =>
          tries.map((t, k) => <Dot key={`${half}-${c}-${k}`} x={28 + t * 17.6} y={24 + half * 78 + c * 9} r={3.4} {...(k === 0 ? { tone: "mid" } : { color: half ? trace.request : trace.error, tone: "ink" })} />),
        ),
      )}
      <Line d="M24 90.5H296" tone="faint" />
    </>
  ),

  // a hundred requests a second, counted by the clock (a dot is ten): each second keeps to its hundred, and the two
  // tenths around the boundary let two hundred through
  "rate-limiting": (
    <>
      <Gap x={146.4} y={42} w={27.2} h={92} color={trace.error} />
      <Line d="M24 134H296M24 126V134M296 126V134" tone="mid" width={STROKE.join} />
      <Line d="M160 30V146" tone="ink" dash />
      {range(20).map((i) => (
        <Dot key={i} x={(i < 10 ? 150 : 164) + (i % 2) * 6.2} y={60 + Math.floor((i % 10) / 2) * 12} r={2.7} color={trace.error} tone="ink" />
      ))}
      {[88, 232].map((x) => (
        <Word key={x} x={x} y={90} size={22} middle tone="mid">
          100
        </Word>
      ))}
      <Word x={160} y={158} size={14} middle color={trace.error}>
        200
      </Word>
      {[88, 232].map((x) => (
        <Word key={x} x={x} y={152} size={13} middle tone="mid">
          1 s
        </Word>
      ))}
    </>
  ),

  // closed, calls go through; open, they are turned back and the one that is down gets a rest; half open, a single
  // call is let through to see
  "circuit-breakers": (
    <>
      <Breaker y={38} angle={0}>
        <Calls d="M72 38H248" />
      </Breaker>
      <Breaker y={92} angle={38} down>
        <Calls d="M72 92H128" />
      </Breaker>
      <Breaker y={146} angle={14}>
        <Dot x={222} y={146} r={4} color={trace.request} tone="ink" />
      </Breaker>
    </>
  ),

  // the servers slow down for two and a half seconds (grey) and are fine again. The answers that come in time go to
  // none and stay there, because the retries keep the load at almost three times what it was
  metastability: (
    <>
      <Bar x={secX(10)} y={24} w={2.5 * 8.75} h={132} r={0} />
      <Line d="M24 156H304" tone="soft" width={STROKE.join} />
      <Line d={`M${ATTEMPTS.map((v, i) => `${secX(i + 0.5)} ${perSec(v).toFixed(1)}`).join("L")}`} color={trace.request} width={STROKE.join} />
      <Line d={`M${ANSWERS.map((v, i) => `${secX(i + 0.5)} ${perSec(v).toFixed(1)}`).join("L")}`} color={trace.good} width={3} />
      <Word x={secX(31.5)} y={34} size={14} end color={trace.request}>
        进来的
      </Word>
      <Word x={secX(31.5)} y={146} size={14} end color={trace.good}>
        答上来的
      </Word>
    </>
  ),
} satisfies ChapterArt
