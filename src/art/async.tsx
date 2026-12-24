import { Arrow, Bar, Box, INK, Line, STROKE, Word, range, type ChapterArt } from "jim-learn/kit/art"
import { trace } from "@/lab/colors"

/** The lesson's burst: 600 a second, then 1800 for 30 seconds, on a consumer that does 1000. */
const sec = (t: number) => 26 + t * 2.1
const rate = (perSecond: number) => 154 - perSecond * 0.066

/** Messages of a batch of ten, after an earlier batch; the consumer dies half way through the second. */
const cell = (i: number) => 24 + i * 13.7

export default {
  // what comes over the line, 800 a second for 30 seconds, is worked off in the room under it afterwards, 400 a
  // second for 60: the two areas are the same 24 000 messages
  buffering: (
    <>
      <path d={`M${sec(0)} 154V${rate(600)}H${sec(20)}V${rate(1000)}H${sec(50)}V${rate(600)}H${sec(128)}V154Z`} fill={INK} fillOpacity={0.2} />
      <rect x={sec(20)} y={rate(1800)} width={sec(50) - sec(20)} height={rate(1000) - rate(1800)} rx={3} fill={trace.request} />
      <rect x={sec(50) + 1} y={rate(1000)} width={sec(110) - sec(50)} height={rate(600) - rate(1000)} fill={trace.request} fillOpacity={0.28} />
      <Arrow x={sec(50) + 8} y={rate(1500)} to={[sec(76), rate(1000) - 8]} color={trace.request} />
      <Line d={`M${sec(0)} ${rate(1000)}H${sec(128)}`} color={trace.capacity} width={STROKE.join} dash />
      <Line d={`M${sec(0)} 154H${sec(128)}`} tone="soft" width={STROKE.join} />
    </>
  ),

  // 120 a second arrive and 100 are done: the queue every two seconds, ten requests to a cell, next one on the right.
  // Past 100 a request waits longer than the client's second, and its answer is for nobody
  overload: (
    <>
      {range(6).map((row) =>
        range((row + 1) * 4).map((i) => <Bar key={`${row}-${i}`} x={286 - i * 10.8} y={42 + row * 20} w={9} h={14} r={2} color={i < 10 ? trace.request : trace.error} tone="ink" />),
      )}
      <Line d="M187 24V164" tone="ink" dash />
      <Word x={193} y={31} size={14}>
        1 s
      </Word>
    </>
  ),

  // batches of ten and a crash half way: acknowledged first, what wasn't done is lost; acknowledged last, what was
  // done is done again
  delivery: (
    <>
      {range(20).map((i) => (
        <g key={i}>
          {i < 15 ? <Bar x={cell(i)} y={38} w={11} h={24} r={2.5} tone="mid" /> : <rect x={cell(i) + 0.75} y={38.75} width={9.5} height={22.5} rx={2.5} fill="none" stroke={trace.error} strokeWidth={STROKE.join} strokeDasharray="3 3" />}
          <Bar x={cell(i)} y={118} w={11} h={24} r={2.5} tone={i < 15 ? "mid" : "faint"} />
          {i > 9 && i < 15 && <Bar x={cell(i)} y={91} w={11} h={24} r={2.5} color={trace.error} tone="ink" />}
        </g>
      ))}
      <Line d={`M${cell(15) - 1.4} 22V158`} tone="ink" dash />
      <Word x={cell(17.5) - 1.3} y={82} size={16} middle={false} color={trace.error}>
        丢
      </Word>
      <Word x={cell(9) - 6} y={103} size={16} middle color={trace.error}>
        重
      </Word>
    </>
  ),

  // add 50, and the request comes a second time: without a key it is added again; with one, the second is recognised
  idempotency: (
    <>
      {[false, true].map((keyed, row) => {
        const y = 52 + row * 78
        return (
          <g key={row}>
            <Box x={22} y={y - 17} w={56} h={34} size={16}>
              100
            </Box>
            <Box x={132} y={y - 17} w={56} h={34} size={16}>
              150
            </Box>
            <Box x={242} y={y - 17} w={56} h={34} size={16} color={keyed ? trace.good : trace.error}>
              {keyed ? "150" : "200"}
            </Box>
            <Arrow x={84} y={y} w={42} tone="ink" />
            <Arrow x={194} y={y} w={42} tone={keyed ? "soft" : "ink"} />
            {[105, 215].map((x, i) => (
              <g key={x}>
                <Word x={x} y={y - 12} middle size={13} tone={keyed && i ? "mid" : "ink"}>
                  +50
                </Word>
                {keyed && (
                  <Word x={x} y={y + 14} middle size={13} mono color={trace.good}>
                    #7
                  </Word>
                )}
              </g>
            ))}
          </g>
        )
      })}
    </>
  ),
} satisfies ChapterArt
