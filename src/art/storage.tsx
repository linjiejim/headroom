import { Arrow, Bar, Box, INK, Line, STROKE, Word, range, type ChapterArt } from "jim-learn/kit/art"
import { trace } from "@/lab/colors"
import { hash32 } from "@/lab/random"
import { hashRing } from "@/lab/ring"
import { Database } from "./parts"

/** The boxes of the tree, level by level: how many are drawn, their width, and which one is on the way to the row. */
const LEVELS = [
  { n: 1, w: 40, on: 0 },
  { n: 5, w: 32, on: 3 },
  { n: 20, w: 9, on: 13 },
]
const nodeX = (level: number, i: number) => 24 + ((i + 0.5) * 220) / LEVELS[level].n
const nodeY = (level: number) => 22 + level * 42

/** Share of the reads on each of ten shards: 100 000 orders, the newest read most (Zipf, s = 1), split by range or by hash. */
const KEYS = 100_000
const byShard = (shard: (age: number) => number) => {
  const load = range(10).map(() => 0)
  let all = 0
  for (let age = 0; age < KEYS; age++) {
    load[shard(age)] += 1 / (age + 1)
    all += 1 / (age + 1)
  }
  return load.map((v) => v / all)
}
const BY_RANGE = byShard((age) => 9 - Math.floor(age / (KEYS / 10)))
const BY_HASH = byShard((age) => hash32(age, 7) % 10)

/** Keys around the circle, and whether each moves when ten machines become eleven (seeds that show the expected shares). */
const MARKS = 88
const BEFORE = hashRing(10, 1, 17)
const AFTER = hashRing(11, 1, 17)
const MOVES = [range(MARKS).map((k) => hash32(k, 24) % 10 !== hash32(k, 24) % 11), range(MARKS).map((k) => BEFORE.locate(k / MARKS) !== AFTER.locate(k / MARKS))]

export default {
  // 700 keys to a page: three levels reach 700³ = 343 million rows, and finding one reads one page of each
  indexes: (
    <>
      {LEVELS.slice(1).map(({ n, on }, l) =>
        range(n).map((i) => {
          const hit = i === on
          return hit ? null : <Line key={`${l}-${i}`} d={`M${nodeX(l, Math.floor((i * LEVELS[l].n) / n))} ${nodeY(l) + 18}L${nodeX(l + 1, i)} ${nodeY(l + 1)}`} tone="soft" />
        }),
      )}
      <Line d={`M${nodeX(0, 0)} ${nodeY(0) + 18}L${nodeX(1, 3)} ${nodeY(1)}M${nodeX(1, 3)} ${nodeY(1) + 18}L${nodeX(2, 13)} ${nodeY(2)}M${nodeX(2, 13)} ${nodeY(2) + 18}V160`} color={trace.request} width={STROKE.subject} />
      {LEVELS.map(({ n, w, on }, l) =>
        range(n).map((i) => <Bar key={`${l}-${i}`} x={nodeX(l, i) - w / 2} y={nodeY(l)} w={w} h={18} r={3} {...(i === on ? { color: trace.request, tone: "ink" } : { tone: "mid" })} />),
      )}
      {range(74).map((i) => (
        <Bar key={i} x={24 + i * 2.973} y={146} w={1.6} h={14} r={0} />
      ))}
      {range(3).map((l) => (
        <Word key={l} x={258} y={nodeY(l) + 30} size={13} middle start tone="mid">
          ×700
        </Word>
      ))}
    </>
  ),

  // two transactions side by side: both read 100, one writes 150, the other 130 over it, and the 50 is gone
  isolation: (
    <>
      {[
        { y: 44, x: 24, wrote: "150" },
        { y: 100, x: 62, wrote: "130" },
      ].map(({ y, x, wrote }, i) => (
        <g key={i}>
          <Bar x={x} y={y - 5} w={196} h={10} r={5} tone="soft" />
          <Box x={x} y={y - 17} w={52} h={34} size={16}>
            100
          </Box>
          <Box x={x + 144} y={y - 17} w={52} h={34} size={16} color={i ? trace.error : trace.request}>
            {wrote}
          </Box>
        </g>
      ))}
      <Line d="M24 146H298" tone="mid" />
      <Line d="M194 65V146" color={trace.request} dash />
      <Line d="M232 121V146" color={trace.error} dash />
      <Word x={24} y={160} size={13} start middle tone="mid">
        100
      </Word>
      <Word x={298} y={160} size={16} end middle color={trace.error}>
        130
      </Word>
    </>
  ),

  // the primary's last writes reach each replica a little later: ask one that hasn't got them yet and you read the old value
  "read-replicas": (
    <>
      <Database x={74} y={90} w={100} h={84} />
      <Word x={74} y={82} size={16} middle>
        主
      </Word>
      {range(7).map((i) => (
        <Bar key={i} x={34 + i * 11.6} y={98} w={9} h={18} r={2} {...(i > 4 ? { color: trace.request, tone: "ink" } : { tone: "mid" })} />
      ))}
      {[7, 6, 5].map((got, r) => {
        const y = 40 + r * 50
        return (
          <g key={r}>
            <Arrow x={130} y={90 + (r - 1) * 8} to={[184, y]} />
            <Database x={244} y={y} w={108} h={42} />
            {range(7).map((i) =>
              i < got ? (
                <Bar key={i} x={204 + i * 11.6} y={y - 4} w={9} h={16} r={2} {...(i > 4 ? { color: trace.request, tone: "ink" } : { tone: "mid" })} />
              ) : (
                <rect key={i} x={204.75 + i * 11.6} y={y - 3.25} width={7.5} height={14.5} rx={2} fill="none" stroke={trace.latency} strokeWidth={STROKE.join} strokeDasharray="2.5 2.5" />
              ),
            )}
          </g>
        )
      })}
    </>
  ),

  // the same reads on ten shards: cut by range, the newest tenth of the orders takes 81% of them; cut by hash, each
  // shard is near its tenth (dashed), but for the one holding the hottest order
  sharding: (
    <>
      {[BY_RANGE, BY_HASH].map((load, side) =>
        load.map((share, i) => <Bar key={`${side}-${i}`} x={24 + side * 146 + i * 12.8} y={138 - share * 140} w={10} h={share * 140} r={2} {...(share > 0.5 ? { color: trace.error, tone: "ink" } : { tone: "mid" })} />),
      )}
      <Line d="M22 124H152M168 124H298" tone="ink" dash />
      <Word x={132} y={40} size={16} end color={trace.error}>
        81%
      </Word>
      {["按范围", "按哈希"].map((name, side) => (
        <Word key={name} x={87 + side * 146} y={155} size={13} middle tone="mid">
          {name}
        </Word>
      ))}
    </>
  ),

  // which keys move when ten machines become eleven: hash mod N, 10 in 11; on a ring, only the stretch the new one takes
  "consistent-hashing": (
    <>
      {MOVES.map((moves, side) => (
        <g key={side}>
          {moves.map((moved, k) => {
            const a = (k / MARKS) * 2 * Math.PI
            const [c, s] = [Math.sin(a), -Math.cos(a)]
            const x = 86 + side * 148
            return <path key={k} d={`M${(x + 46 * c).toFixed(1)} ${(90 + 46 * s).toFixed(1)}L${(x + 60 * c).toFixed(1)} ${(90 + 60 * s).toFixed(1)}`} fill="none" stroke={moved ? trace.request : INK} strokeOpacity={moved ? 1 : 0.24} strokeWidth={2.6} strokeLinecap="round" />
          })}
          <Word x={86 + side * 148} y={90} size={22} weight={600} middle color={trace.request}>
            {Math.round((moves.filter(Boolean).length / MARKS) * 100)}%
          </Word>
        </g>
      ))}
    </>
  ),
} satisfies ChapterArt
