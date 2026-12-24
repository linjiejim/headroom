import * as React from "react"
import { Button } from "jim-learn/kit/ui"
import { trace } from "@/lab/colors"

/*
 * The home page's one experiment, and where the course's name comes from. A server that is busy 80% of the time gets a
 * little busier with each press: 90, 95, 99. The line in front of it doubles, doubles again, and then runs away. The
 * numbers are M/M/1 with a mean service time of 0.1 s: response time S / (1 − ρ), requests inside ρ / (1 − ρ).
 */

const S = 0.1
const STEPS = [
  { busy: 0.8, says: "一台服务器，八成时间在干活。看着还有两成富余。", next: "再忙一点" },
  { busy: 0.9, says: "只多忙了一成，等的时间翻了一倍。", next: "再忙一点点" },
  { busy: 0.95, says: "又多忙了半成，再翻一倍。", next: "再挤 4%" },
  { busy: 0.99, says: "机器还没忙满，人已经等不下去了。", next: "重来" },
]
const wait = (busy: number) => S / (1 - busy)
const inside = (busy: number) => Math.round(busy / (1 - busy))

const calm = () => typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches

/** The picture, in px: the server and the room around it. The line takes the rest, 99 places in a few rows. */
const SERVER = 68
const PAD = 24
const HEIGHT = 252
const LONGEST = inside(0.99)
/** Requests the server takes from the head of the line each second, slowed down enough to follow. */
const PACE = 2.4

export default function Opening() {
  const [step, setStep] = React.useState(0)
  // how busy the picture is right now: it walks from one step to the next
  const [busy, setBusy] = React.useState(STEPS[0].busy)
  const [width, setWidth] = React.useState(0)
  const stage = React.useRef<SVGSVGElement>(null)
  const line = React.useRef<SVGGElement>(null)
  const count = inside(busy)
  const { says, next } = STEPS[step]
  const hot = step === STEPS.length - 1

  React.useEffect(() => {
    const to = STEPS[step].busy
    if (calm()) return setBusy(to)
    let from: number | undefined
    let began = 0
    let frame = requestAnimationFrame(function walk(now) {
      began ||= now
      const t = Math.min(1, (now - began) / 900)
      setBusy((b) => {
        from ??= b
        // even steps in waiting time, not in load: the last percent is where everything happens
        const w = wait(from) + (wait(to) - wait(from)) * (1 - (1 - t) ** 3)
        return t === 1 ? to : 1 - S / w
      })
      if (t < 1) frame = requestAnimationFrame(walk)
    })
    return () => cancelAnimationFrame(frame)
  }, [step])

  React.useLayoutEffect(() => {
    const el = stage.current
    if (!el) return
    const measure = () => setWidth(el.clientWidth)
    measure()
    if (typeof ResizeObserver === "undefined") return
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // the line runs away from the server to the left edge, turns, and comes back under itself
  const cols = width > 640 ? 22 : 12
  const pitch = (width - SERVER - 2 * PAD - 8) / cols
  const right = PAD + (cols - 0.5) * pitch
  const top = (HEIGHT - 28 - (Math.ceil(LONGEST / cols) - 1) * pitch) / 2
  const server = { x: width - PAD - SERVER, y: Math.max(12, top - SERVER / 2) }
  const place = React.useCallback(
    (at: number) => {
      const row = Math.floor(at / cols)
      const along = at - row * cols
      const col = Math.min(cols - 1, along)
      return [row % 2 ? right - (cols - 1 - col) * pitch : right - col * pitch, top + (row + Math.max(0, along - (cols - 1))) * pitch]
    },
    [cols, pitch, right, top],
  )

  React.useEffect(() => {
    const g = line.current
    if (!g || !width) return
    let phase = 0
    let last = 0
    const draw = () => {
      ;[...g.children].forEach((dot, i) => {
        const at = i - phase
        const [x, y] = at >= 0 ? place(at) : [right - at * (server.x + SERVER / 2 - right), top]
        dot.setAttribute("transform", `translate(${x.toFixed(1)} ${y.toFixed(1)})`)
      })
    }
    draw()
    if (calm()) return
    let frame = requestAnimationFrame(function move(now) {
      phase = (phase + PACE * Math.min(0.05, (now - (last || now)) / 1000)) % 1
      last = now
      draw()
      frame = requestAnimationFrame(move)
    })
    return () => cancelAnimationFrame(frame)
  }, [width, place, right, top, server.x, count])

  const seconds = wait(busy)
  return (
    <div className="text-center">
      <div className="flex justify-center gap-10 sm:gap-20">
        <Figure label="服务器有多忙" value={`${Math.round(busy * 100)}%`} />
        <Figure label="平均要等" value={`${seconds < 9.95 ? seconds.toFixed(1) : Math.round(seconds)} 秒`} color={hot ? trace.error : trace.latency} />
      </div>
      <svg ref={stage} role="img" aria-label={`服务器忙 ${Math.round(STEPS[step].busy * 100)}%，里面平均有 ${inside(STEPS[step].busy)} 个请求，平均响应时间 ${wait(STEPS[step].busy).toFixed(1)} 秒`} className="mt-6 block w-full rounded-lg border bg-sunken" height={HEIGHT}>
        {width > 0 && (
          <>
            {Array.from({ length: LONGEST }, (_, i) => {
              const [x, y] = place(i)
              return <circle key={i} cx={x} cy={y} r={pitch * 0.09} fill="var(--foreground)" fillOpacity={0.14} />
            })}
            <g ref={line}>
              {Array.from({ length: count }, (_, i) => (
                <circle key={i} r={pitch * 0.31} fill={hot ? trace.error : trace.request} />
              ))}
            </g>
            <rect x={server.x} y={server.y} width={SERVER} height={SERVER} rx={10} className="fill-popover" stroke="var(--foreground)" strokeOpacity={0.3} strokeWidth={1.5} />
            <text x={server.x + SERVER / 2} y={server.y + SERVER / 2 + 4.5} textAnchor="middle" fontSize={13} fontWeight={500} fill="var(--foreground)">
              服务器
            </text>
            <text x={PAD} y={HEIGHT - 14} fontSize={12} fill="var(--muted-foreground)" className="tabular">
              里面平均 {count} 个请求
            </text>
          </>
        )}
      </svg>
      <p aria-live="polite" className="mt-6 min-h-7 text-balance text-reading">
        {says}
      </p>
      <Button size="lg" className="mt-4 min-w-32" onClick={() => setStep(hot ? 0 : step + 1)}>
        {next}
      </Button>
    </div>
  )
}

function Figure({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div>
      <div className="text-small text-muted-foreground">{label}</div>
      <div className="tabular mt-1 text-display font-semibold sm:text-hero" style={{ color }}>
        {value}
      </div>
    </div>
  )
}
