import { Arrow, Bar, Box, Dot, INK, Line, Mark, Paper, STROKE, Word, range, type ChapterArt } from "jim-learn/kit/art"
import { trace } from "@/lab/colors"
import { Server } from "./parts"

/** The primary's version at time t, and what a replica `lag` behind it still answers. */
const WRITES = [0.12, 0.34, 0.52, 0.78]
const version = (t: number, lag = 0) => WRITES.filter((w) => w + lag <= t).length
const tx = (t: number) => 24 + t * 272
const vy = (v: number) => 148 - v * 28
const stairs = (lag: number) => `M${tx(0)} ${vy(0)}${WRITES.filter((w) => w + lag < 1).map((w, i) => `H${tx(w + lag)}V${vy(i + 1)}`).join("")}H${tx(1)}`
/** One reader, asking whichever replica: when, and how far behind it is. */
const READS = [
  [0.24, 0.07],
  [0.46, 0.07],
  [0.62, 0.07],
  [0.7, 0.21],
  [0.92, 0.07],
].map(([t, lag]) => ({ t, v: version(t, lag) }))

export default {
  // one write, time to the right: it reaches one replica, then the other. Whether the primary answers at once, after
  // the first or after the last is the whole choice; in red, the time a confirmed write exists on one machine only
  "leader-follower": (
    <>
      <Bar x={74} y={42} w={70} h={28} r={0} color={trace.error} tone="soft" />
      {(
        [
          ["主", 56],
          ["从", 104],
          ["从", 146],
        ] as const
      ).map(([name, y]) => (
        <g key={y}>
          <Line d={`M46 ${y}H300`} tone="soft" width={STROKE.join} />
          <Server x={34} y={y} w={28} h={26}>
            {name}
          </Server>
        </g>
      ))}
      <Line d="M144 104V60M256 146V60" dash />
      <Arrow x={74} y={56} to={[140, 101]} tone="ink" />
      <Arrow x={74} y={56} to={[252, 143]} tone="ink" />
      <Dot x={144} y={104} r={4.5} tone="ink" />
      <Dot x={256} y={146} r={4.5} tone="ink" />
      {(
        [
          ["异步", 74],
          ["半同步", 144],
          ["同步", 256],
        ] as const
      ).map(([name, x], i) => (
        <g key={name}>
          <Dot x={x} y={56} r={5.5} color={i ? trace.good : trace.error} tone="ink" />
          <Word x={x} y={28} size={13} middle>
            {name}
          </Word>
        </g>
      ))}
    </>
  ),

  // five replicas; a write waits for three of them and a read asks three: whichever they are, one is in both
  quorums: (
    <>
      <rect x={24} y={38} width={164} height={76} rx={14} fill={INK} fillOpacity={0.05} stroke={INK} strokeOpacity={0.88} strokeWidth={STROKE.join} />
      <rect x={132} y={66} width={164} height={76} rx={14} fill={INK} fillOpacity={0.05} stroke={INK} strokeOpacity={0.88} strokeWidth={STROKE.join} strokeDasharray="5 5" />
      {range(5).map((i) => (
        <Server key={i} x={52 + i * 54} y={90} w={36} h={36} color={i === 2 ? trace.good : undefined} />
      ))}
      <Bar x={154} y={84} w={12} h={12} r={3} color={trace.good} tone="ink" />
      {range(2).map((i) => (
        <Bar key={i} x={46 + i * 54} y={84} w={12} h={12} r={3} tone="mid" />
      ))}
      <Word x={24} y={28} size={15}>
        W = 3
      </Word>
      <Word x={296} y={162} size={15} end>
        R = 3
      </Word>
    </>
  ),

  // versions over time: the primary, and two replicas that lag behind it (a reader asks either). The fourth read
  // lands on the slower one and goes back a version
  "consistency-models": (
    <>
      <Line d={stairs(0.21)} tone="soft" width={STROKE.join} />
      <Line d={stairs(0.07)} tone="mid" width={STROKE.join} />
      <Line d={stairs(0)} tone="ink" width={STROKE.subject} />
      {READS.slice(1).map((read, i) => (
        <Line key={i} d={`M${tx(READS[i].t)} ${vy(READS[i].v)}L${tx(read.t)} ${vy(read.v)}`} color={read.v < READS[i].v ? trace.error : trace.request} width={read.v < READS[i].v ? STROKE.subject : STROKE.thin} dash={read.v >= READS[i].v} />
      ))}
      {READS.map((read, i) => (
        <Dot key={i} x={tx(read.t)} y={vy(read.v)} r={6} color={i && read.v < READS[i - 1].v ? trace.error : trace.request} tone="ink" />
      ))}
    </>
  ),

  // three replicas here, two there, and the line between them cut: the side with a majority carries on, and only the
  // other one has to choose
  cap: (
    <>
      <Paper x={20} y={22} w={132} h={62} />
      <Paper x={204} y={22} w={96} h={62} />
      {[44, 86, 128, 230, 274].map((x) => (
        <Server key={x} x={x} y={53} w={32} h={32} />
      ))}
      <Line d="M156 53H168M188 53H200" tone="ink" width={STROKE.subject} />
      <Line d="M173 48l10 10m0 -10l-10 10" color={trace.error} width={3} />
      <Arrow x={86} y={90} to={[86, 116]} />
      <Mark x={86} y={134} ok r={11} />
      <Arrow x={246} y={90} to={[226, 116]} />
      <Arrow x={258} y={90} to={[278, 116]} />
      <Box x={200} y={122} w={48} h={24} size={13}>
        拒绝
      </Box>
      <Box x={256} y={122} w={48} h={24} size={13}>
        照答
      </Box>
      <Word x={224} y={158} size={15} middle>
        C
      </Word>
      <Word x={280} y={158} size={15} middle>
        A
      </Word>
    </>
  ),
} satisfies ChapterArt
