import { Arrow, Bar, Box, Dot, INK, Line, Paper, STROKE, Word, range, type ChapterArt } from "jim-learn/kit/art"
import { trace } from "@/lab/colors"
import { APP, DAY, DAY_SHAPE } from "@/widgets/method/app"
import { Cache, Database } from "./parts"

/** Views a second on average, and what the push at eight adds: half a million people within two minutes, six photos each. */
const AVERAGE = (APP.dau * APP.viewsPerUser) / DAY
const PUSH = (0.1 * APP.dau * 6) / 120
const hourX = (h: number) => 24 + h * 11.33
const viewY = (perSecond: number) => 156 - perSecond / 240

/** The first version of the photo app at its peak: 7200 requests a second, and what each place can take. */
const DEMAND = 7200
const STAGES = [
  ["应用", 8000, 24, 92],
  ["数据库", 1600, 116, 88],
  ["出口", 12450, 204, 92],
] as const
const half = (perSecond: number) => perSecond / 200

/** A month's bill after a year, in dollars. */
const BILL = { egress: 18_000, storage: 16_560, data: 6_000, servers: 1_836 }
const TOTAL = Object.values(BILL).reduce((a, b) => a + b, 0)

export default {
  // a day of the app's traffic: 3472 a second on average (dashed), 1.9 times that at nine, and 8.8 times in the two
  // minutes after a push
  requirements: (
    <>
      <path d={`M${hourX(0)} 156${DAY_SHAPE.map((v, h) => `L${hourX(h + 0.5).toFixed(1)} ${viewY(AVERAGE * v).toFixed(1)}`).join("")}L${hourX(24)} 156Z`} fill={INK} fillOpacity={0.2} />
      <Bar x={hourX(20) - 1.5} y={viewY(PUSH + AVERAGE * 1.65)} w={3.5} h={156 - viewY(PUSH + AVERAGE * 1.65)} r={1.5} color={trace.request} tone="ink" />
      <Line d={`M${hourX(0)} 156H${hourX(24)}`} tone="soft" width={STROKE.join} />
      <Line d={`M${hourX(0)} ${viewY(AVERAGE)}H${hourX(24)}`} tone="ink" dash />
      <Word x={hourX(20) - 10} y={42} size={18} end color={trace.request}>
        8.8×
      </Word>
      <Word x={hourX(0)} y={viewY(AVERAGE) - 8} size={13}>
        平均
      </Word>
    </>
  ),

  // how each kind of data is used decides where it lives: whole files fetched by key, rows looked up and constrained,
  // one number everybody adds to
  "api-and-data": (
    <>
      <Paper x={34} y={24} w={60} h={48} r={5}>
        <path d="M34 72V60L52 44L66 56L76 48L94 62V67a5 5 0 0 1 -5 5Z" fill={INK} fillOpacity={0.44} />
        <Dot x={78} y={37} r={5} tone="mid" />
      </Paper>
      <Paper x={130} y={24} w={60} h={48} r={5}>
        {range(4).map((i) => (
          <g key={i}>
            <Bar x={137} y={31 + i * 10} w={10} h={5} {...(i === 2 ? { color: trace.request, tone: "ink" } : { tone: "mid" })} />
            <Bar x={151} y={31 + i * 10} w={[30, 24, 32, 20][i]} h={5} {...(i === 2 ? { color: trace.request, tone: "ink" } : { tone: "soft" })} />
          </g>
        ))}
      </Paper>
      {range(5).map((i) => (
        <Word key={i} x={238 + (i % 3) * 22 + (i > 2 ? 11 : 0)} y={i > 2 ? 60 : 38} size={14} middle color={trace.request}>
          +1
        </Word>
      ))}
      {[64, 160, 260].map((x) => (
        <Arrow key={x} x={x} y={80} to={[x, 104]} />
      ))}
      <Box x={30} y={114} w={68} h={42}>
        对象存储
      </Box>
      <Database x={160} y={135} w={68} h={50}>
        数据库
      </Database>
      <Cache x={258} y={137} w={68} h={42}>
        内存
      </Cache>
    </>
  ),

  // a pipe as wide as what each place can take: 8000 a second, 1600 and 12 450. 7200 arrive, and what gets through is
  // what fits the narrowest
  bottlenecks: (
    <>
      {[-1, 1].map((side) => (
        <Line
          key={side}
          d={`M${STAGES[0][2]} ${84 + side * half(STAGES[0][1])}${STAGES.map(([, takes, x, w]) => `L${x} ${84 + side * half(takes)}H${x + w}`).join("")}`}
          tone="ink"
          width={STROKE.join}
        />
      ))}
      <rect x={24} y={84 - half(DEMAND)} width={91} height={2 * half(DEMAND)} fill={trace.request} />
      <rect x={114} y={84 - half(1600) + 1} width={182} height={2 * half(1600) - 2} fill={trace.request} />
      {STAGES.map(([name, , x, w]) => (
        <Word key={name} x={x + w / 2} y={163} size={13} middle tone="mid">
          {name}
        </Word>
      ))}
    </>
  ),

  // the error rate over a few days (the blips are cut short: some reach 10%). They cross the 1% line and wake someone
  // for nothing; 0.8% for two days never does, and burns 53% of the month's budget
  observability: (
    <>
      <Line d="M24 150H296" tone="soft" width={STROKE.join} />
      {[
        [62, 78],
        [98, 104],
        [270, 90],
      ].map(([x, h]) => (
        <Bar key={x} x={x} y={150 - h} w={4} h={h} r={2} tone="mid" />
      ))}
      <rect x={128} y={150 - 0.8 * 62} width={112} height={0.8 * 62} rx={3} fill={trace.error} />
      <Line d="M24 88H296" tone="ink" dash />
      <Word x={24} y={80} size={14}>
        1%
      </Word>
      <Word x={184} y={126} size={15} middle className="fill-background">
        预算 −53%
      </Word>
    </>
  ),

  // the month's bill by area: 42% traffic, 39% photos, 14% database and cache, 4% servers
  cost: (() => {
    const [W, H] = [272, 140]
    const left = ((BILL.egress / TOTAL) * W) | 0
    const mid = ((BILL.storage / TOTAL) * W) | 0
    const right = W - left - mid
    const top = (BILL.data / (BILL.data + BILL.servers)) * H
    return (
      <>
        <Bar x={24} y={20} w={left - 3} h={H} r={5} tone="soft" />
        <Bar x={24 + left} y={20} w={mid - 3} h={H} r={5} tone="soft" />
        <Bar x={24 + left + mid} y={20} w={right} h={top - 3} r={5} tone="soft" />
        <Bar x={24 + left + mid} y={20 + top} w={right} h={H - top} r={5} color={trace.capacity} tone="ink" />
        <Word x={24 + left / 2} y={90} size={16} middle>
          流量
        </Word>
        <Word x={24 + left + mid / 2} y={90} size={16} middle>
          照片
        </Word>
        <Word x={24 + left + mid + right / 2} y={20 + top / 2} size={12} middle>
          数据库
        </Word>
        <Word x={24 + left + mid + right / 2} y={20 + top + (H - top) / 2} size={12} middle className="fill-background">
          服务器
        </Word>
      </>
    )
  })(),
} satisfies ChapterArt
