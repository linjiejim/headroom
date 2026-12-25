import { Arrow, Bar, Box, Dot, INK, Line, Mark, Paper, STROKE, Word, range, type ChapterArt } from "jim-learn/kit/art"
import { trace } from "@/lab/colors"
import { Database } from "./parts"

/** A follower's home page: posts under each other, the newest on top. */
function Feed({ x, y, fresh }: { x: number; y: number; fresh?: boolean }) {
  return (
    <Paper x={x - 13} y={y} w={26} h={50} r={4}>
      {range(4).map((i) => (
        <Bar key={i} x={x - 9} y={y + 5 + i * 11} w={18} h={7} r={2} {...(fresh && i === 0 ? { color: trace.request, tone: "ink" } : { tone: fresh === false && i === 0 ? "faint" : "soft" })} />
      ))}
    </Paper>
  )
}

/** The messages of a chat, by the number the server gave them, on a phone that had seen the first `seen` of them. */
function Phone({ x, seen }: { x: number; seen: number }) {
  return (
    <Paper x={x} y={18} w={92} h={144} r={12}>
      {range(5).map((i) => {
        const w = [46, 36, 52, 40, 44][i]
        const y = 28 + i * 25.5
        const missed = i >= seen
        const left = i % 2 ? x + 84 - w : x + 8
        return (
          <g key={i}>
            <Bar x={left} y={y} w={w} h={20} r={8} {...(missed ? { color: trace.request, tone: "ink" } : { tone: "soft" })} />
            <Word x={left + w / 2} y={y + 10} size={13} middle className={missed ? "fill-background" : undefined}>
              {i + 1}
            </Word>
          </g>
        )
      })}
    </Paper>
  )
}

export default {
  // a long address, letter by letter, and the code that stands for it: five letters of 62 kinds name 916 million links
  "url-shortener": (
    <>
      {range(3).map((row) =>
        range([26, 26, 17][row]).map((i) => <Bar key={`${row}-${i}`} x={24 + i * 10.5} y={24 + row * 15} w={8} h={11} r={2} tone={row === 0 && i < 8 ? "soft" : "mid"} />),
      )}
      <Arrow x={160} y={76} to={[160, 102]} tone="ink" />
      {[..."aB3x9"].map((c, i) => (
        <Box key={i} x={80 + i * 33} y={114} w={28} h={40} size={20} color={trace.request}>
          {c}
        </Box>
      ))}
    </>
  ),

  // an ordinary post is written into each follower's page as it is made; a star's millions of followers come and
  // fetch it when they read
  "news-feed": (
    <>
      <Dot x={84} y={36} r={9} tone="ink" />
      {range(4).map((i) => (
        <g key={i}>
          <Arrow x={84 + (i - 1.5) * 6} y={50} to={[84 + (i - 1.5) * 34, 104]} color={trace.request} />
          <Feed x={84 + (i - 1.5) * 34} y={112} fresh />
        </g>
      ))}
      <Line d="M160 24V156" tone="faint" />
      <Dot x={236} y={40} r={22} tone="ink" />
      <Word x={236} y={40} size={12} middle className="fill-background">
        300 万
      </Word>
      {range(4).map((i) => (
        <g key={i}>
          <Arrow x={236 + (i - 1.5) * 34} y={106} to={[236 + (i - 1.5) * 17, 70]} />
          <Feed x={236 + (i - 1.5) * 34} y={112} fresh={false} />
        </g>
      ))}
    </>
  ),

  // the server numbers every message and keeps it. The phone that was off had got as far as 2, and asks for what
  // comes after: nothing lost, nothing twice, the same order as on the other
  chat: (
    <>
      <Phone x={22} seen={5} />
      <Phone x={206} seen={2} />
      <Database x={160} y={90} w={42} h={56} />
      {range(5).map((i) => (
        <Bar key={i} x={146} y={76 + i * 7.5} w={28} h={4.5} r={2} {...(i > 1 ? { color: trace.request, tone: "ink" } : { tone: "mid" })} />
      ))}
      <Arrow x={136} y={90} to={[119, 90]} />
      <Arrow x={184} y={90} to={[201, 90]} color={trace.request} />
      <Line d="M208 77.5H296" color={trace.request} width={STROKE.join} dash />
    </>
  ),

  // to scale: 100 000 people in the first second, 2000 let in at the door, 1000 things to sell
  "flash-sale": (
    <>
      {range(300).map((i) => (
        <Dot key={i} x={27 + Math.floor(i / 15) * 9.1} y={26.3 + (i % 15) * 9.1} r={3} tone="mid" />
      ))}
      <path d="M216 18V74M216 106V162" fill="none" stroke={INK} strokeOpacity={0.88} strokeWidth={5} strokeLinecap="round" />
      {range(6).map((i) => (
        <Dot key={i} x={238 + (i % 2) * 11} y={79 + Math.floor(i / 2) * 11} r={3.6} color={trace.request} tone="ink" />
      ))}
      {range(3).map((i) => (
        <Mark key={i} x={284} y={64 + i * 26} r={8} ok />
      ))}
    </>
  ),

  // to scale: 50 ms of an ordinary request beside the 21 s of an answer, and the 105 that are open at once at five a second
  "llm-feature": (
    <>
      <Bar x={24} y={30} w={2} h={14} r={1} color={trace.request} tone="ink" />
      <Word x={34} y={37} size={13} middle start tone="mid">
        50 ms
      </Word>
      <Bar x={24} y={58} w={274} h={14} r={3} color={trace.latency} tone="mid" />
      <Bar x={24} y={58} w={13} h={14} r={3} color={trace.latency} tone="ink" />
      <Word x={298} y={86} size={16} middle end color={trace.latency}>
        21 s
      </Word>
      {range(105).map((i) => (
        <Dot key={i} x={27.5 + (i % 35) * 7.85} y={118 + Math.floor(i / 35) * 14} r={2.8} color={trace.request} tone="ink" />
      ))}
    </>
  ),

  // nine claims, all of them sure of themselves; checked one by one, two hold
  "review-ai-design": (
    <Paper x={70} y={12} w={180} h={156} r={5}>
      {range(9).map((i) => (
        <g key={i}>
          <Bar x={86} y={24 + i * 16.2} w={[104, 88, 112, 96, 108, 84, 100, 110, 92][i]} h={6} tone={i > 6 ? "mid" : "soft"} />
          <Mark x={230} y={27 + i * 16.2} r={6} ok={i > 6} />
        </g>
      ))}
    </Paper>
  ),
} satisfies ChapterArt
