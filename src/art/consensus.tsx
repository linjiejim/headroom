import { Arrow, Bar, Dot, INK, Line, Mark, STROKE, Word, range, type ChapterArt } from "jim-learn/kit/art"
import { trace } from "@/lab/colors"
import { Server } from "./parts"

/** Writes to one key, by when they really happen; B's clock is 26 units slow, A's is right. */
const WRITES = [
  [92, "A"],
  [150, "B"],
  [184, "A"],
  [200, "B"],
  [246, "A"],
  [290, "B"],
] as const
const stamped = (x: number, by: string) => (by === "B" ? x - 26 : x)

/** How much of the log each of the five has; the last two are down. */
const LOGS = [9, 9, 8, 5, 3]
/** Written by three of the five: the third longest log. */
const COMMITTED = [...LOGS].sort((a, b) => b - a)[2]

export default {
  // above, when each write really happens; below, when its clock says. Where a line from the slow machine crosses its
  // neighbour's, the later write has the smaller stamp and is dropped
  clocks: (
    <>
      <Word x={22} y={50} size={13} middle start tone="mid">
        真实
      </Word>
      <Word x={22} y={134} size={13} middle start tone="mid">
        时间戳
      </Word>
      <Line d="M72 50H300M72 134H300" tone="soft" width={STROKE.join} />
      {WRITES.map(([x, by], i) => {
        const lost = i === 3
        return (
          <g key={x}>
            <Line d={`M${x} 50L${stamped(x, by)} 134`} color={lost ? trace.error : INK} tone="mid" width={lost ? STROKE.subject : STROKE.join} />
            {[50, 134].map((y) => (
              <Dot key={y} x={y === 50 ? x : stamped(x, by)} y={y} r={6.5} color={lost ? trace.error : undefined} tone="ink" />
            ))}
            <Word x={x} y={34} size={13} middle color={lost ? trace.error : undefined}>
              {by}
            </Word>
          </g>
        )
      })}
    </>
  ),

  // A stalls (dashed) and its lease runs out; B is made primary with the next token. A wakes up still sure it is the
  // one, and the store turns its old number away
  "split-brain": (
    <>
      <Word x={22} y={42} size={15} middle start>
        A
      </Word>
      <Word x={22} y={86} size={15} middle start>
        B
      </Word>
      <Bar x={44} y={30} w={84} h={24} r={4} tone="soft" />
      <Line d="M132 42H224" dash />
      <Bar x={228} y={30} w={70} h={24} r={4} color={trace.error} tone="ink" />
      <Bar x={162} y={74} w={136} h={24} r={4} tone="ink" />
      <Word x={86} y={42} size={14} middle>
        33
      </Word>
      <Word x={263} y={42} size={14} middle className="fill-background">
        33
      </Word>
      <Word x={230} y={86} size={14} middle className="fill-background">
        34
      </Word>
      <Arrow x={86} y={58} to={[86, 126]} />
      <Arrow x={196} y={102} to={[196, 126]} />
      <Line d="M263 58V70" color={trace.error} width={STROKE.join} />
      <Arrow x={263} y={102} to={[263, 126]} color={trace.error} />
      <Line d="M44 152H298" tone="soft" width={STROKE.join} />
      <Mark x={86} y={142} r={9} ok />
      <Mark x={196} y={142} r={9} ok />
      <Mark x={263} y={142} r={9} />
    </>
  ),

  // five copies of the log, two of the machines down: what three have written is committed (green), and the last entry
  // waits for its third
  raft: (
    <>
      {LOGS.map((length, row) => {
        const y = 28 + row * 31
        const dead = row > 2
        return (
          <g key={row}>
            <Server x={44} y={y} w={40} h={25} down={dead}>
              {row === 0 && "主"}
            </Server>
            {range(length).map((i) => (
              <Bar key={i} x={78 + i * 24.6} y={y - 10} w={20} h={20} r={3} {...(i >= COMMITTED ? { tone: "mid" } : dead ? { tone: "soft" } : { color: trace.good, tone: "ink" })} />
            ))}
          </g>
        )
      })}
      <Line d={`M${78 + COMMITTED * 24.6 - 2.3} 16V164`} tone="ink" dash />
    </>
  ),

  // time each of three services keeps its row locked. Two-phase commit: all of them until the coordinator speaks, and
  // it is down. Saga: a moment each; the third step fails, and the first two are undone one by one
  transactions: (
    <>
      <Word x={22} y={50} size={14} middle start>
        2PC
      </Word>
      {range(3).map((i) => (
        <g key={i}>
          <Bar x={72 + i * 6} y={24 + i * 20} w={200 - i * 6} h={14} r={3} color={trace.latency} tone="ink" />
          <Line d={`M276 ${31 + i * 20}H298`} color={trace.latency} width={STROKE.subject} dash />
        </g>
      ))}
      <Line d="M22 92H298" tone="faint" />
      <Word x={22} y={130} size={14} middle start>
        Saga
      </Word>
      {[0, 1].map((i) => (
        <g key={i}>
          <Bar x={72 + i * 40} y={104 + i * 20} w={16} h={14} r={3} color={trace.latency} tone="ink" />
          <Arrow x={92 + i * 40} y={111 + i * 20} to={[108 + i * 40, 127 + i * 20]} />
          <Arrow x={176 + i * 40} y={147 - i * 20} to={[192 + i * 40, 135 - i * 20]} />
          <rect x={196.75 + i * 40} y={124.75 - i * 20} width={14.5} height={12.5} rx={3} fill="none" stroke={trace.latency} strokeWidth={STROKE.join} />
        </g>
      ))}
      <Mark x={160} y={151} r={8} />
    </>
  ),
} satisfies ChapterArt
