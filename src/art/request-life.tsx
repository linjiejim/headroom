import { Bar, Box, Line, STROKE, Word, range, type ChapterArt } from "jim-learn/kit/art"
import { trace } from "@/lab/colors"
import { Server } from "./parts"

/** The lesson's mixture (mean 40 ms, and 2% of the requests 20 times slower), at the middle of each fiftieth, in ms. */
const SORTED = [12, 15, 17, 18, 19, 20, 21, 22, 23, 24, 25, 25, 26, 27, 28, 29, 29, 30, 31, 32, 32, 33, 34, 35, 36, 37, 38, 38, 39, 40, 41, 43, 44, 45, 46, 47, 49, 50, 52, 54, 56, 58, 61, 64, 67, 71, 77, 87, 107, 716]

export default {
  // 1000 km away on home broadband, time running to the right at 3 units a millisecond: DNS 12 ms (5 to the resolver,
  // which is half as far), then three round trips of 20 ms, the last with the server's 3 ms in it: 75 ms in all
  anatomy: (
    <>
      <Line d="M68 52H304M68 136H304" tone="soft" />
      <Box x={16} y={39} w={52} h={26} r={13}>
        用户
      </Box>
      <Server x={42} y={136} w={52} h={26}>
        服务器
      </Server>
      <Line d="M76 52L91 94H97L112 52L142 136L172 52L202 136L232 52L262 136M271 136L301 52" color={trace.latency} width={STROKE.subject} />
      <Line d="M262 136H271" tone="ink" width={5} />
      {(
        [
          ["DNS", 94],
          ["TCP", 142],
          ["TLS", 202],
          ["HTTP", 266.5],
        ] as const
      ).map(([name, x]) => (
        <Word key={name} x={x} y={36} middle tone="mid">
          {name}
        </Word>
      ))}
      <Word x={266.5} y={156} size={13} middle>
        3 ms
      </Word>
    </>
  ),

  // each square's area is its time: SSD 100 μs, one round trip in the data centre, between cities, across an ocean
  // (memory, 100 ns, would be a tenth of a unit wide)
  "latency-numbers": (
    <>
      {(
        [
          ["SSD", 100e-6, 36],
          ["机房", 500e-6, 80],
          ["跨城", 30e-3, 138],
          ["跨洋", 150e-3, 240],
        ] as const
      ).map(([name, t, x]) => {
        const side = 122 * Math.sqrt(t / 150e-3)
        return (
          <g key={name}>
            <Bar x={x - side / 2} y={140 - side} w={side} h={side} r={Math.min(4, side / 6)} {...(name === "跨洋" ? { color: trace.latency, tone: "ink" } : { tone: side < 10 ? "ink" : "mid" })} />
            <Word x={x} y={158} middle size={13} tone="mid">
              {name}
            </Word>
          </g>
        )
      })}
      <Word x={240} y={79} size={16} middle className="fill-background">
        150 ms
      </Word>
    </>
  ),

  // every fiftieth request, fastest to slowest, at its real height: the last one is the p99, 716 ms, while the mean of
  // the whole mixture is only 55
  percentiles: (
    <>
      {SORTED.map((ms, i) => (
        <Bar key={i} x={24 + i * 5.5} y={156 - ms * 0.18} w={3.5} h={ms * 0.18} r={1} {...(i === 49 ? { color: trace.latency, tone: "ink" } : { tone: "mid" })} />
      ))}
      <Line d="M20 146.1H290" tone="ink" dash />
      <Word x={24} y={134} size={14}>
        平均 55 ms
      </Word>
      <Word x={284} y={42} size={14} end color={trace.latency}>
        p99 716 ms
      </Word>
    </>
  ),

  // one page calls 100 backends, each slow 1% of the time, and waits for the slowest: 1 − 0.99¹⁰⁰ = 63% of pages are slow
  "fan-out": (
    <>
      {range(10).map((i) => (
        <Line key={i} d={`M88 80L170 ${26 + i * 12}`} tone="soft" />
      ))}
      <Line d="M88 80L172 98" color={trace.latency} width={STROKE.subject} />
      {range(100).map((i) => (
        <Bar key={i} x={174 + (i % 10) * 12} y={21.5 + Math.floor(i / 10) * 12} w={9} h={9} r={2} {...(i === 60 ? { color: trace.latency, tone: "ink" } : {})} />
      ))}
      <Box x={28} y={62} w={60} h={36} size={14} color={trace.latency}>
        页面
      </Box>
      <Word x={58} y={112} size={14} middle color={trace.latency}>
        63% 慢
      </Word>
      <Word x={232.5} y={154} size={14} middle tone="mid">
        每次 1% 慢
      </Word>
    </>
  ),
} satisfies ChapterArt
