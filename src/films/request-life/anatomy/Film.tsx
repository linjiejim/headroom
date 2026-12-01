import * as React from "react"
import { trace } from "@/lab/colors"
import { ACCESS, APP, CACHE, DNS_EXTRA, FIBER, LB } from "@/widgets/request-life/WaterfallLab"
import { FilmPlayer } from "../../FilmPlayer"
import { Draw, M, Scene, Svg, T, World, camera, clamp01, easeInOut, enter, lerp, pulse, spring, type FilmDef, type StageProps } from "../../kit"
import timing from "./timing.json"
import audio from "./audio.mp3"

const NET = trace.latency // network round trips: orange, as in the lab
const SRV = trace.second // work inside the server: teal, as in the lab
const ERR = trace.error
const MEM = trace.capacity
const FG = "var(--foreground)"
const MUTED = "var(--muted-foreground)"
const FAINT = "var(--faint-foreground)"

/*
 * 请求经过的环节, 74 s. One picture all the way through: a request's time waterfall, time running left to right,
 * with the path it travels drawn as a strip above it. Nothing is replaced; every beat is the same waterfall again.
 *
 *   one grey bar, the user waiting; the focus closes in on the server's 3 ms sliver       ← the anomaly
 *   → the rest turns orange ("路上") and the bar splits into four rows, one by one          ← split: 拆开
 *   → the strip grows above it: you —1000 km— server, light goes there and back, RTT 20 ms
 *   → DNS 12, then the three round trips get their 20 in a burst                          ← burst: 连发
 *   → the finishing line drops in at 75 ms; the server is 4%                               ← hold: 定住 (2.5 s)
 *   → the server slides out to 15 000 km, RTT counts up to 160, the time axis pulls back to 500 ms (a camera
 *     move on time), then the three round-trip bars stretch one after another, each pushing the next (burst)
 *   → the "connection reuse" switch flips; DNS and both handshakes collapse, the request slides to 0: 163 ms
 *     (hold, 2 s; a ghost of 495 stays behind)
 *   → the switch goes off; a ghost of the server slides towards you along the strip and lands as the edge node,
 *     20 ms away (挪位); the handshakes regrow short, the request splits into 20 near + 150 over the long
 *     connection: about 210 ms
 *   → the edge has it cached: the long legs fold away, 60 ms (hold, 1.6 s)
 *   → the camera pushes into the strip: the long connection holds memory at the origin, a middlebox cuts it
 *   → the strip fades, then "try it below" fades in (the only fade-out).
 *
 * Sound: thump at the start, glass on 4%, air on the time-axis pull-back, knock on "将近半秒", glass on 163,
 * air on the push into the strip, knock on the cut, glass on the outro.
 *
 * The model is the lab's (src/widgets/request-life/WaterfallLab.tsx): light in fibre at 200 000 km/s, home
 * broadband 10 ms, DNS one access round trip plus 2 ms, load balancer + app + cache 3 ms. The edge scenes use the
 * lesson's table: the edge is 20 ms from you (1000 km on the same broadband) and reaches the origin over fibre
 * alone (15 000 km, 150 ms; no home broadband on that leg), DNS already cached, so 3 × 20 + 150 (+3) ≈ 210 and
 * 3 × 20 = 60.
 */

const ms = (s: number) => s * 1000
const NEAR_KM = 1000
const FAR_KM = 15000
const fibre = (km: number) => ms((2 * km) / FIBER)
const HOME = ms(ACCESS.broadband.rtt)
const R1 = HOME + fibre(NEAR_KM) // 20
const R2 = HOME + fibre(FAR_KM) // 160
const DNS = HOME + ms(DNS_EXTRA) // 12
const SERVER = ms(LB + APP + CACHE) // 3
const EDGE = R1 // 20
const LONG = fibre(FAR_KM) // 150
const HIT = ms(CACHE) // 0.5
const T_NEAR = DNS + 3 * R1 + SERVER // 75
const T_FAR = DNS + 3 * R2 + SERVER // 495
const T_REUSE = R2 + SERVER // 163
const T_EDGE = 3 * EDGE + LONG + SERVER // 213
const T_HIT = 3 * EDGE + HIT // 60.5
const SHARE = Math.round((SERVER / T_NEAR) * 100) // 4

// ── the frame ────────────────────────────────────────────────────────────────
// time 0 at x 24; 0–80 ms across to x 84 at first, 0–500 ms after the pull-back. Rows at y 17 / 24 / 31 / 38, values
// in a column at the right edge (x 96), axis at y 43.6. The strip runs along y 5: you at x 24, the server at 40 → 62.
const X0 = 24
const XMAX = 84
const K1 = (XMAX - X0) / 80
const K2 = (XMAX - X0) / 500
const ROW_Y = [17, 24, 31, 38]
const BAR_H = 3.2
const Y_ONE = 27.5
const AXIS_Y = 43.6
const VAL_X = 96
const LABEL_X = X0 - 1.6
const SY = 5
const YOU_X = X0
const SRV_X1 = 40
const SRV_X2 = 62
const EDGE_X = 31
const NAT_X = 47
const ROW_NAMES = ["DNS 查询", "TCP 握手", "TLS 握手", "请求和响应"]

function Stage({ t, b, still }: StageProps) {
  const mv = (at: number, dur = 0.6) => (still ? (t >= at ? 1 : 0) : easeInOut((t - at) / dur))
  const steps = (v0: number, s: [number, number, number][]) => s.reduce((v, [at, to, dur]) => lerp(v, to, mv(at, dur)), v0)
  const land = (at: number) => (t >= at && !still ? lerp(1.35, 1, spring(t, at)) : 1)
  const pop = (at: number) => (still ? (t >= at ? 1 : 0) : spring(t, at))
  const show = (a: number, z = Infinity, fi = 0.3, fo = 0.3) => enter(t, a, fi) * (1 - enter(t, z, fo))

  // ── clocks ──
  const grow0 = b.intro + 0.05
  const GROW = 2
  const reach = t >= grow0 + GROW + 0.05 ? Infinity : t < grow0 ? 0 : still ? T_NEAR : clamp01((t - grow0) / GROW) * T_NEAR
  const netC = mv(b.onRoad, 0.5) // grey → orange: the time is on the road
  const srvC = enter(t, b.check + 0.8, 0.3)
  const seam = 0.32 * netC
  const zoomP = mv(b.r160 + 0.3, 1.1) // the time axis pulls back to 500 ms
  const k = Math.exp(lerp(Math.log(K1), Math.log(K2), zoomP))
  const x = (v: number) => X0 + v * k
  const st = b.stretch
  const sk = b.skip
  const off = b.near + 0.15
  const reg = b.node + 0.35 // the handshakes come back, to the edge: TCP, then TLS
  const regAt = [reg, reg + 0.25]
  const hitAt = b.noOrigin - 0.4
  const push = b.price + 0.1
  const outroP = enter(t, b.outro - 0.1, 0.6)
  const waterO = 1 - enter(t, push - 0.1, 0.35)

  // ── the waterfall, in ms ──
  const dnsW = steps(DNS, [[sk, 0, 0.55]])
  const tcpW = steps(R1, [
    [st, R2, 0.55],
    [sk + 0.08, 0, 0.55],
    [reg, EDGE, 0.45],
  ])
  const tlsW = steps(R1, [
    [st + 0.3, R2, 0.55],
    [sk + 0.16, 0, 0.55],
    [regAt[1], EDGE, 0.45],
  ])
  const nearLeg = steps(R1 / 2, [
    [st + 0.6, R2 / 2, 0.55],
    [b.long, EDGE / 2, 0.6],
  ])
  const farLeg = steps(0, [
    [b.long, LONG / 2, 0.6],
    [hitAt, 0, 0.6],
  ])
  const srvW = steps(SERVER, [[hitAt, HIT, 0.6]])
  const tcp0 = dnsW
  const tls0 = dnsW + tcpW
  const req0 = dnsW + tcpW + tlsW
  const total = req0 + 2 * nearLeg + 2 * farLeg + srvW
  const srvMid = req0 + nearLeg + farLeg + srvW / 2
  // the opening's odd number is big; it settles to a row label when the request drops into its row
  // (it steps aside while the handshakes drop past it, and comes back under the request's row)
  const srvBig = lerp(1.3, 1, mv(b.shake, 0.3))
  const srvAway = t < b.trip + 0.4 ? 1 - enter(t, b.shake - 0.15, 0.25) : enter(t, b.trip + 0.4, 0.3)

  const ys = [mv(b.dns, 0.65), mv(b.shake, 0.65), mv(b.shake + 0.25, 0.65), mv(b.trip, 0.65)].map((p, i) => lerp(Y_ONE, ROW_Y[i], p))
  const rowLabelO = [b.dns, b.shake, b.shake + 0.25, b.trip].map((at) => enter(t, at + 0.35, 0.4))
  // marked as "skipped" once reuse is on, unmarked when the handshakes come back at the edge
  const marked = mv(b.flip + 0.3, 0.3) * (1 - mv(reg - 0.05, 0.2))
  const dimRow = [mv(sk, 0.4), mv(sk, 0.4) * (1 - mv(reg, 0.3)), mv(sk, 0.4) * (1 - mv(reg, 0.3)), 0]
  const flash = [0, pulse(t, b.hs, 0.9), pulse(t, b.hs + 0.15, 0.9), pulse(t, b.rr, 0.9)]

  /** One piece of a bar in its own colour (the grey before it is one bar, drawn whole). */
  const piece = (key: string, a: number, w: number, y: number, color: string, c: number, o = 1, minW = 0.05) => {
    const end = Math.min(a + w, reach)
    if (end <= a + 1e-6 || c <= 0) return null
    const x0 = x(a) + seam / 2
    const wid = Math.max(minW, x(end) - x(a) - seam)
    return <rect key={key} x={x0} y={y - BAR_H / 2} width={wid} height={BAR_H} rx={0.5} fill={color} opacity={c * o} stroke="none" />
  }

  const simpleRows = [
    { a: 0, w: dnsW },
    { a: tcp0, w: tcpW },
    { a: tls0, w: tlsW },
  ]
  const reqSegs: { a: number; w: number; far?: boolean; srv?: boolean }[] = [
    { a: req0, w: nearLeg },
    { a: req0 + nearLeg, w: farLeg, far: true },
    { a: req0 + nearLeg + farLeg, w: srvW, srv: true },
    { a: req0 + nearLeg + farLeg + srvW, w: farLeg, far: true },
    { a: req0 + nearLeg + 2 * farLeg + srvW, w: nearLeg },
  ]

  // the value column at the right edge, one label at a time per row
  const vals: { row: number; text: React.ReactNode; o: number; at: number; muted?: boolean }[] = [
    { row: 0, text: <M>{DNS} ms</M>, at: b.d12, o: show(b.d12, sk - 0.05) },
    { row: 0, text: "已复用", muted: true, at: sk + 0.35, o: show(sk + 0.35, off, 0.3, 0.2) },
    { row: 0, text: "已缓存", muted: true, at: off + 0.25, o: enter(t, off + 0.25, 0.3) },
    ...[1, 2].flatMap((row) => {
      const d = (row - 1) * 0.3
      const back = regAt[row - 1] + 0.45
      return [
        { row, text: <M>{R1} ms</M>, at: b.each + 0.15 + d, o: show(b.each + 0.15 + d, st + d - 0.05, 0.2) },
        { row, text: <M>{R2} ms</M>, at: st + d + 0.55, o: show(st + d + 0.55, sk - 0.05, 0.2) },
        { row, text: "已复用", muted: true, at: sk + 0.35, o: show(sk + 0.35, off, 0.3, 0.2) },
        { row, text: <M>{EDGE} ms</M>, at: back, o: enter(t, back, 0.2) },
      ]
    }),
    { row: 3, text: <M>{R1} ms</M>, at: b.each + 0.75, o: show(b.each + 0.75, st + 0.55, 0.2) },
    { row: 3, text: <M>{R2} ms</M>, at: st + 1.15, o: show(st + 1.15, b.long - 0.05, 0.2) },
    { row: 3, text: <M>{`${EDGE} + ${LONG}`}</M>, at: b.long + 0.6, o: show(b.long + 0.6, hitAt - 0.05, 0.2) },
    { row: 3, text: <M>{EDGE} ms</M>, at: hitAt + 0.6, o: enter(t, hitAt + 0.6, 0.2) },
  ]

  // the finishing line: where the response arrives. Labelled once it has settled.
  // it lifts while the round trips stretch (the bars carry the change) and drops in again at 495
  const finO = enter(t, b.sum - 0.05, 0.2) * (1 - enter(t, b.km15 - 0.1, 0.3)) + enter(t, b.half - 0.15, 0.2)
  const finDraw = t < b.half - 0.2 ? mv(b.sum - 0.05, 0.45) : mv(b.half - 0.15, 0.45)
  const finals = [
    { at: b.sum, until: b.km15 - 0.1, text: `${T_NEAR} ms` },
    { at: b.half, until: sk - 0.1, text: `${T_FAR} ms` },
    { at: b.r163, until: reg - 0.1, text: `${T_REUSE} ms` },
    { at: b.e210, until: hitAt - 0.1, text: `约 ${Math.round(T_EDGE / 10) * 10} ms` },
    { at: b.e60, until: Infinity, text: `${Math.round(T_HIT / 10) * 10} ms` },
  ]

  // axis ticks: two sets, crossfading as the axis pulls back
  const fine = [20, 40, 60, 80]
  const coarse = [100, 200, 300, 400, 500]
  const axisO = enter(t, 0.3, 0.6)
  const fineO = 1 - clamp01(zoomP * 2.5)
  const coarseO = clamp01(zoomP * 2.5 - 1.5)

  // the opening focus: a dashed frame round the whole bar closes in on the server's sliver
  const fP = mv(b.check + 0.1, 0.9)
  const focusO = enter(t, b.check, 0.25) * (1 - enter(t, b.rest - 0.1, 0.4))
  const fx0 = lerp(x(0) - 1, x(T_NEAR - 10 - SERVER) - 0.7, fP)
  const fx1 = lerp(x(T_NEAR) + 1, x(T_NEAR - 10) + 0.7, fP)

  // switch
  const swO = enter(t, b.reuse - 0.1, 0.4) * lerp(1, 0.45, mv(off, 0.3))
  const swOn = mv(b.flip, 0.3) * (1 - mv(off, 0.3))

  // ── the strip ──
  const stripO = enter(t, b.rtt - 0.1, 0.4)
  // the strip goes before the card comes: the one fade-out in the film
  const stripOut = enter(t, b.outro - 0.5, 0.35)
  const textO = 1 - stripOut
  const shapeO = 1 - stripOut
  const distP = mv(b.km15, 1.2)
  const sx = lerp(SRV_X1, SRV_X2, distP)
  const km = Math.exp(lerp(Math.log(NEAR_KM), Math.log(FAR_KM), distP))
  const fibNow = lerp(fibre(NEAR_KM), fibre(FAR_KM), mv(b.r160 - 0.25, 0.6))
  const l0 = b.light - 0.55
  const lp = t - l0
  const lightX = still || lp < 0 || lp > 1 ? null : lp < 0.5 ? lerp(YOU_X, sx, easeInOut(lp / 0.5)) : lerp(sx, YOU_X, easeInOut((lp - 0.5) / 0.5))
  // "离近点": a ghost of the server comes towards you and lands as the edge node
  const ghostX = lerp(SRV_X2 - 2, EDGE_X, mv(b.near + 0.2, 1.2))
  const ghostO = enter(t, b.near + 0.15, 0.3) * (1 - enter(t, b.node, 0.2))
  const edgeR = 0.9 * pop(b.node)
  const longO = enter(t, b.long, 0.4) * (1 - 0.75 * mv(hitAt, 0.4) * (1 - mv(push, 0.6)))
  const cutP = mv(b.cut, 0.35)
  const gapW = 1.3 + 1.2 * cutP
  const natR = pop(b.middle)

  const cam = camera(
    t,
    [
      { t: 0, x: 50, y: 28.125, zoom: 1 },
      { t: push, x: 44.5, y: 6.5, zoom: 1.85, dur: 1.0 },
    ],
    still,
  )

  return (
    <>
      <World cam={cam}>
        <Scene o={waterO}>
          <Svg>
            {/* axis */}
            <g opacity={axisO}>
              <path d={`M${X0} ${AXIS_Y} H${XMAX}`} stroke={FAINT} strokeWidth={0.2} />
              <path d={`M${x(0)} ${AXIS_Y} v0.8`} stroke={FAINT} strokeWidth={0.2} />
              {fine.map((m) => (
                <path key={`f${m}`} d={`M${x(m)} ${AXIS_Y} v0.8`} stroke={FAINT} strokeWidth={0.2} opacity={fineO} />
              ))}
              {coarse.map((m) => (
                <path key={`c${m}`} d={`M${x(m)} ${AXIS_Y} v0.8`} stroke={FAINT} strokeWidth={0.2} opacity={coarseO * (x(m) <= XMAX + 0.01 ? 1 : 0)} />
              ))}
            </g>
            {/* the ghost of the new connection's 495 ms, once reuse has cut it */}
            <path d={`M${x(T_FAR)} 13.6 V42.6`} stroke={FAINT} strokeWidth={0.22} strokeDasharray="0.7 0.6" opacity={enter(t, sk, 0.5) * 0.9} />
            {/* the opening focus */}
            {focusO > 0.01 && (
              <rect
                x={fx0}
                y={Y_ONE - BAR_H / 2 - 0.6}
                width={fx1 - fx0}
                height={BAR_H + 1.2}
                rx={0.8}
                stroke={SRV}
                strokeWidth={0.22}
                strokeDasharray="0.7 0.5"
                opacity={focusO}
              />
            )}
            {/* the user's wait, one grey bar until the narration says where the time goes */}
            {netC < 1 && reach > 0 && (
              <rect x={x(0)} y={Y_ONE - BAR_H / 2} width={x(Math.min(T_NEAR, reach)) - x(0)} height={BAR_H} rx={0.5} fill={MUTED} opacity={(1 - netC) * (0.45 + 0.35 * pulse(t, b.rest, 0.9))} stroke="none" />
            )}
            {/* DNS, TCP, TLS */}
            {simpleRows.map((r, i) => (
              <g key={i}>
                {piece(`r${i}`, r.a, r.w, ys[i], NET, netC, 1 - 0.7 * marked)}
                {marked > 0.01 && r.w > 0.3 && (
                  <rect x={x(r.a) + seam / 2} y={ys[i] - BAR_H / 2} width={Math.max(0.05, x(r.a + r.w) - x(r.a) - seam)} height={BAR_H} rx={0.5} stroke={NET} strokeWidth={0.2} strokeDasharray="0.6 0.45" opacity={marked} />
                )}
                {flash[i] > 0.01 && r.w > 0 && (
                  <rect x={x(r.a) - 0.3} y={ys[i] - BAR_H / 2 - 0.4} width={x(r.a + r.w) - x(r.a) + 0.6} height={BAR_H + 0.8} rx={0.8} stroke={FG} strokeWidth={0.22} opacity={flash[i]} />
                )}
              </g>
            ))}
            {/* the request and its response, with the server in the middle */}
            {reqSegs.map((s, i) =>
              s.srv
                ? piece(`q${i}`, s.a, s.w, ys[3], SRV, srvC, 1, 0.22)
                : piece(`q${i}`, s.a, s.w, ys[3], NET, netC, s.far ? 0.5 : 1),
            )}
            {flash[3] > 0.01 && <rect x={x(req0) - 0.3} y={ys[3] - BAR_H / 2 - 0.4} width={x(total) - x(req0) + 0.6} height={BAR_H + 0.8} rx={0.8} stroke={FG} strokeWidth={0.22} opacity={flash[3]} />}
            {/* the finishing line */}
            {finO > 0.01 && <Draw d={`M${x(total)} 13.6 V42.6`} p={finDraw} stroke={FG} strokeWidth={0.26} opacity={finO * 0.8} />}
            {/* the switch */}
            {swO > 0.01 && (
              <g opacity={swO}>
                <rect x={24} y={48.7} width={5} height={2.6} rx={1.3} fill={swOn > 0.5 ? FG : "var(--muted)"} stroke={FAINT} strokeWidth={0.15} />
                <circle cx={lerp(25.3, 27.7, swOn)} cy={50} r={0.95} fill={swOn > 0.5 ? "var(--background)" : FG} stroke="none" />
              </g>
            )}
          </Svg>

          {/* the opening: one request */}
          <T x={LABEL_X} y={Y_ONE} size={2.4} anchor="end" color={MUTED} o={enter(t, b.intro, 0.4) * (1 - enter(t, b.dns, 0.3))}>
            一次请求
          </T>
          {/* row names */}
          {ROW_NAMES.map((name, i) => (
            <T key={name} x={LABEL_X} y={ROW_Y[i]} size={2.4} anchor="end" color={dimRow[i] > 0.5 ? MUTED : undefined} o={rowLabelO[i] * lerp(1, 0.75, dimRow[i])}>
              {name}
            </T>
          ))}
          {/* the server's sliver */}
          <T x={x(srvMid) - 0.7} y={ys[3] + 3.6} size={2.4} anchor="end" color={SRV} weight={600} o={enter(t, b.check + 0.9) * srvAway * (1 - enter(t, hitAt, 0.3))} scale={srvBig}>
            服务器
          </T>
          <T x={x(srvMid) + 0.7} y={ys[3] + 3.6} size={2.4} anchor="start" color={SRV} weight={600} o={enter(t, b.three, 0.3) * srvAway * (1 - enter(t, hitAt, 0.3))} scale={land(b.three) * srvBig} className="tabular">
            <M>{SERVER} ms</M>
          </T>
          {/* values */}
          {vals.map((v, i) => (
            <T key={i} x={VAL_X} y={ROW_Y[v.row]} size={2.4} anchor="end" color={v.muted ? MUTED : NET} weight={v.muted ? undefined : 600} o={v.o} scale={v.muted ? 1 : land(v.at)} className="tabular">
              {v.text}
            </T>
          ))}
          {/* the finishing line's label */}
          {finals.map((f, i) => (
            <T key={i} x={x(total)} y={11.6} size={3} weight={600} o={enter(t, f.at, 0.25) * (1 - enter(t, f.until, 0.25))} scale={land(f.at)} className="tabular">
              {f.text.startsWith("约") ? (
                <>
                  约 <M>{f.text.slice(2)}</M>
                </>
              ) : (
                <M>{f.text}</M>
              )}
            </T>
          ))}
          {/* axis labels */}
          <T x={x(0)} y={AXIS_Y + 2.6} size={2.4} color={MUTED} o={axisO} className="tabular">
            <M>0</M>
          </T>
          {fine.map((m) => (
            <T key={`f${m}`} x={x(m)} y={AXIS_Y + 2.6} size={2.4} color={MUTED} o={axisO * fineO} className="tabular">
              <M>{m === 80 ? "80 ms" : m}</M>
            </T>
          ))}
          {coarse.map((m) => (
            <T key={`c${m}`} x={x(m)} y={AXIS_Y + 2.6} size={2.4} color={MUTED} o={axisO * coarseO * (x(m) <= XMAX + 0.01 ? 1 : 0)} className="tabular">
              <M>{m === 500 ? "500 ms" : m}</M>
            </T>
          ))}
          {/* the server's share */}
          <T x={VAL_X} y={50} size={2.8} anchor="end" color={MUTED} o={show(b.four - 0.1, b.km15 - 0.1, 0.3, 0.4)}>
            服务器只占{" "}
            <span className="inline-block font-semibold tabular" style={{ fontSize: "1.3em", color: SRV, transform: `scale(${land(b.four)})`, transformOrigin: "right center" }}>
              <M>{SHARE}%</M>
            </span>
          </T>
          {/* the switch's label */}
          <T x={30.6} y={50} size={2.6} anchor="start" o={swO}>
            连接复用
          </T>
          {/* the round trip, top right */}
          <T x={VAL_X} y={SY} size={2.8} anchor="end" weight={600} color={NET} o={stripO * show(b.rtt20, b.near)} scale={land(b.rtt20) * (1 + 0.1 * pulse(t, b.each - 0.1, 0.5))} className="tabular">
            一次往返 <M>{Math.round(HOME + fibNow)} ms</M>
          </T>
          <T x={VAL_X} y={SY + 3.2} size={2.4} anchor="end" color={MUTED} o={stripO * show(b.fib, b.near)} className="tabular">
            光纤 <M>{Math.round(fibNow)} ms</M>
            <span style={{ opacity: enter(t, b.home, 0.3) }}>
              {" "}
              + 宽带 <M>{HOME} ms</M>
            </span>
          </T>
        </Scene>

        {/* the path: you, (the edge), the server */}
        <Scene o={stripO * (1 - stripOut)}>
          <Svg>
            <g opacity={shapeO}>
              {/* the thin line: all the way before there is an edge, then only the first stretch stays thin */}
              <Draw d={`M${YOU_X} ${SY} H${EDGE_X}`} p={mv(b.rtt + 0.1, 0.25)} stroke={MUTED} strokeWidth={0.3} />
              {t >= b.rtt + 0.6 ? (
                <path d={`M${EDGE_X} ${SY} H${sx}`} stroke={MUTED} strokeWidth={0.3} opacity={1 - enter(t, b.long, 0.4)} />
              ) : (
                <Draw d={`M${EDGE_X} ${SY} H${sx}`} p={mv(b.rtt + 0.3, 0.3)} stroke={MUTED} strokeWidth={0.3} />
              )}
              {/* the long connection, edge to origin; cut by a middlebox at the end */}
              {longO > 0.01 && (
                <g opacity={longO} stroke={cutP > 0.5 ? ERR : NET} strokeWidth={0.7}>
                  <path d={`M${EDGE_X + 1} ${SY} H${NAT_X - (natR > 0 ? gapW : 0)}`} />
                  <path d={`M${NAT_X + (natR > 0 ? gapW : 0)} ${SY} H${sx - 1}`} />
                </g>
              )}
              {lightX !== null && <circle cx={lightX} cy={SY} r={0.65} fill={NET} stroke="none" />}
              <circle cx={YOU_X} cy={SY} r={0.9} fill={FG} stroke="none" opacity={enter(t, b.rtt - 0.1, 0.3)} />
              <rect x={sx - 1} y={SY - 1} width={2} height={2} rx={0.4} fill={SRV} stroke="none" opacity={enter(t, b.rtt + 0.45, 0.3)} />
              {ghostO > 0.01 && <circle cx={ghostX} cy={SY} r={0.9} fill="var(--background)" stroke={FG} strokeWidth={0.2} strokeDasharray="0.45 0.35" opacity={ghostO} />}
              {edgeR > 0.01 && <circle cx={EDGE_X} cy={SY} r={edgeR} fill={t >= b.hit ? SRV : FG} stroke="none" />}
              {/* the caveat: memory held at the origin, a middlebox in the way */}
              {[0, 1, 2].map((i) => {
                const h = 0.9 * pop(b.mem + i * 0.15)
                return h > 0.01 && <rect key={i} x={sx - 1.3} y={SY + 2 + i * 1.25} width={2.6} height={h} rx={0.2} fill={MEM} stroke="none" />
              })}
              {natR > 0.01 && (
                <g transform={`translate(${NAT_X} ${SY}) scale(${natR})`}>
                  <rect x={-1.2} y={-1} width={2.4} height={2} rx={0.4} fill="var(--background)" stroke={cutP > 0.5 ? ERR : FG} strokeWidth={0.2} />
                </g>
              )}
              {cutP > 0.01 && (
                <g stroke={ERR} strokeWidth={0.3} opacity={cutP}>
                  <path d={`M${NAT_X - 0.55} ${SY - 0.55} l1.1 1.1 M${NAT_X + 0.55} ${SY - 0.55} l-1.1 1.1`} />
                </g>
              )}
            </g>
          </Svg>
          <T x={YOU_X - 1.8} y={SY} size={2.6} anchor="end" o={textO * enter(t, b.rtt - 0.1, 0.3)}>
            你
          </T>
          <T x={sx + 1.8} y={SY} size={2.6} anchor="start" o={textO * show(b.rtt + 0.45, b.long - 0.55, 0.3, 0.25)}>
            服务器
          </T>
          <T x={sx + 1.8} y={SY} size={2.6} anchor="start" o={textO * enter(t, b.long - 0.25, 0.3)}>
            源站
          </T>
          <T x={(YOU_X + sx) / 2} y={SY + 3.2} size={2.4} color={MUTED} o={textO * show(b.km, b.node - 0.3)} className="tabular">
            <M>{Math.round(km / 100) * 100} km</M>
          </T>
          <T x={EDGE_X} y={SY - 3} size={2.4} o={textO * enter(t, b.node + 0.1, 0.3)}>
            边缘
          </T>
          <T x={EDGE_X + 2.6} y={SY - 3} size={2.4} anchor="start" color={SRV} weight={600} o={textO * enter(t, b.hit, 0.3)}>
            有缓存
          </T>
          <T x={(YOU_X + EDGE_X) / 2} y={SY + 3.2} size={2.4} color={NET} weight={600} o={textO * enter(t, b.node + 0.2, 0.3)} className="tabular">
            <M>{EDGE} ms</M>
          </T>
          <T x={(EDGE_X + sx) / 2} y={SY + 3.2} size={2.4} color={NET} o={textO * enter(t, b.long, 0.3) * lerp(1, 0.5, mv(hitAt, 0.4) * (1 - mv(push, 0.6)))} className="tabular">
            长连接 <M>{LONG} ms</M>
          </T>
          <T x={sx + 2.2} y={SY + 3.25} size={1.6} anchor="start" color={MEM} weight={600} o={textO * enter(t, b.mem + 0.3, 0.3)}>
            内存
          </T>
          <T x={NAT_X} y={SY - 3} size={1.6} o={textO * enter(t, b.middle + 0.1, 0.3)}>
            中间设备
          </T>
        </Scene>
      </World>

      <Scene o={outroP}>
        <T x={50} y={24} size={6} weight={600} dy={still ? 0 : (1 - enter(t, b.outro, 0.5)) * 1.6}>
          动手试试
        </T>
        <T x={50} y={32.5} size={2.8} color={MUTED} o={enter(t, b.drag - 0.3)}>
          先拖「到服务器的光纤距离」，再打开「连接复用」
        </T>
        <Svg>
          <g opacity={enter(t, b.drag)} transform={`translate(0 ${still ? 0 : Math.sin(t * 3.2) * 0.6})`} strokeWidth={0.45}>
            <path d="M50 38 V45 M47.6 42.6 L50 45 L52.4 42.6" />
          </g>
        </Svg>
      </Scene>
    </>
  )
}

export const film: FilmDef = {
  title: "请求经过的环节",
  audio,
  timing,
  poster: 32.6,
  Stage,
}

export default function AnatomyFilm() {
  return <FilmPlayer film={film} />
}
