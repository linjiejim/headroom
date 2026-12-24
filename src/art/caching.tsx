import { Arrow, Bar, Box, Dot, INK, Line, STROKE, Word, range, type ChapterArt } from "jim-learn/kit/art"
import { trace } from "@/lab/colors"
import { Cache, Database } from "./parts"

/** Eight slots, each holding a hot key or one the scan brought. */
function Slots({ y, hot }: { y: number; hot: (i: number) => boolean }) {
  return (
    <>
      <Box x={92} y={y - 17} w={148} h={34} />
      {range(8).map((i) => (
        <Bar key={i} x={97 + i * 17.4} y={y - 11} w={15} h={22} r={3} {...(hot(i) ? { color: trace.request, tone: "ink" } : { tone: "mid" })} />
      ))}
    </>
  )
}

export default {
  // a hundred reads each time; what the cache doesn't have goes on to the database: 1 of them at 99%, 10 at 90%
  "hit-rate": (
    <>
      {[99, 90].map((hit, row) => {
        const y = 50 + row * 82
        return (
          <g key={hit}>
            {range(100).map((i) => (
              <Dot key={i} x={24 + (i % 10) * 6.4} y={y - 28.8 + Math.floor(i / 10) * 6.4} r={2.2} tone="mid" />
            ))}
            <Cache x={132} y={y} w={58} h={44} size={15}>
              {hit}%
            </Cache>
            {range(100 - hit).map((i) => (
              <Dot key={i} x={(row ? 174 : 205.5) + i * 7} y={y} r={2.6} color={trace.request} tone="ink" />
            ))}
            <Database x={272} y={y} w={48} h={48} />
          </g>
        )
      })}
    </>
  ),

  // a scan reads keys nobody else wants, once each. LRU lets them in and the hot keys fall out at the other end; LFU
  // counts reads and keeps them at the door
  eviction: (
    <>
      <Word x={24} y={54} size={15} middle start>
        LRU
      </Word>
      <Slots y={54} hot={(i) => i > 5} />
      {range(3).map((i) => (
        <Bar key={i} x={248 + i * 17.4} y={43} w={15} h={22} r={3} color={trace.request} tone={(["mid", "soft", "faint"] as const)[i]} />
      ))}
      <Word x={24} y={126} size={15} middle start>
        LFU
      </Word>
      <Slots y={126} hot={() => true} />
      <Bar x={68} y={115} w={15} h={22} r={3} tone="mid" />
      <Bar x={68} y={91} w={15} h={22} r={3} tone="mid" />
      <Bar x={68} y={139} w={15} h={22} r={3} tone="mid" />
    </>
  ),

  // a read that missed takes the old price from the database, and is slow to put it in the cache; meanwhile a write
  // changes the price and clears the cache. The old value lands last, and stays
  invalidation: (
    <>
      <Word x={24} y={42} size={13} middle start tone="mid">
        数据库
      </Word>
      <Word x={24} y={138} size={13} middle start tone="mid">
        缓存
      </Word>
      <Bar x={76} y={28} w={78} h={28} r={4} tone="soft" />
      <Bar x={156} y={28} w={140} h={28} r={4} tone="ink" />
      <rect x={76.75} y={124.75} width={144.5} height={26.5} rx={4} fill="none" stroke={INK} strokeOpacity={0.3} strokeWidth={STROKE.thin} strokeDasharray="3 4" />
      <Bar x={224} y={124} w={72} h={28} r={4} color={trace.error} tone="ink" />
      <Word x={115} y={42} size={14} middle>
        旧
      </Word>
      <Word x={226} y={42} size={14} middle className="fill-background">
        新
      </Word>
      <Word x={260} y={138} size={14} middle className="fill-background">
        旧
      </Word>
      <Arrow x={156} y={60} to={[176, 120]} tone="ink" />
      <Arrow x={104} y={60} to={[226, 120]} color={trace.error} width={STROKE.subject} />
    </>
  ),

  // a hot key has just expired and everyone wants it: each asks the database, or one asks for all of them
  stampede: (
    <>
      {[false, true].map((merged, side) => {
        const x = 84 + side * 152
        return (
          <g key={side}>
            {range(9).map((i) => (
              <g key={i}>
                <Line d={merged ? `M${x - 56 + i * 14} 32L${x} 78` : `M${x - 56 + i * 14} 32L${x - 18 + i * 4.5} 116`} {...(merged ? { tone: "mid" } : { color: trace.error, width: STROKE.join })} />
                <Dot x={x - 56 + i * 14} y={28} r={4.5} color={trace.request} tone="ink" />
              </g>
            ))}
            {merged && <Line d={`M${x} 78V112`} color={trace.request} width={STROKE.subject} />}
            {merged && <Dot x={x} y={80} r={6} color={trace.request} tone="ink" />}
            <Database x={x} y={138} w={60} h={46} color={merged ? undefined : trace.error} />
          </g>
        )
      })}
    </>
  ),
} satisfies ChapterArt
