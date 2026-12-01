import * as React from "react"
import { Lab, LabControls, LabNote, LabReadouts, LabStage, Plot, Readout, SliderField, VsReadout, formatBytes, formatCount, formatSI, percent, sig, trace } from "@/lab"
import { APP, PEAK_FACTOR, dayProfile } from "./app"
import { PUSH_AT, requirementsTheory, simulateDay, type ReqSettings } from "./requirements"

/*
 * 拾光's requirements as numbers. The plot is one simulated day, requests per second minute by minute, with
 * the daily curve the estimate assumes dashed. Readouts: the average and the peak (simulated against the
 * estimate), and what follows from them: writes, storage a year, bandwidth at the peak. One day second by
 * second is 86 400 draws, about 20 ms.
 */

const INITIAL: ReqSettings = { dau: APP.dau, views: APP.viewsPerUser, push: 0 }
const qps = (v: number) => formatCount(v, "次/秒")

export function RequirementsLab() {
  const [s, setS] = React.useState<ReqSettings>(INITIAL)
  const d = React.useDeferredValue(s)
  const sim = React.useMemo(() => simulateDay(d), [d])
  const th = requirementsTheory(d)
  const profile = dayProfile(th.avg)
  const yMax = Math.max(th.peak, th.avg * PEAK_FACTOR) * 1.15
  const points = Array.from(sim.perMinute, (v, m) => [m / 60, v] as [number, number])

  const note =
    d.push > 0
      ? `晚上 8 点一次推送，${percent(d.push)} 的人在两分钟里打开，峰值冲到平均的 ${sig(th.factor, 2)} 倍：每秒 ${qps(th.peak)}，比晚上 9 点的自然高峰还高 ${sig(th.peak / (th.avg * PEAK_FACTOR), 2)} 倍。机器要按这个数准备，或者在推送时分批发。`
      : `平均每秒 ${qps(th.avg)}，可没有人按平均来用：晚上 9 点是平均的 ${sig(PEAK_FACTOR, 2)} 倍，每秒 ${qps(th.peak)}。容量、带宽、数据库都要按峰值算，存储按一年的累计算。`

  return (
    <Lab
      title="把「500 万人用」写成数字"
      hint="拖日活、每人每天看几张图，以及晚上 8 点推送后两分钟内打开 App 的人。图是仿真的一天（每分钟的平均每秒请求），虚线是估算用的日内曲线。"
      onReset={() => setS(INITIAL)}
    >
      <LabStage plain>
        <Plot
          height={220}
          x={{ min: 0, max: 24, label: "时刻", ticks: [0, 6, 12, 18, 24], format: (v) => `${Math.round(v)}:00` }}
          y={{ min: 0, max: yMax, label: "看图请求 (次/秒)", format: (v) => formatCount(v) }}
          series={[
            { points, label: "仿真（每分钟）", color: trace.request },
            { fn: (h) => profile.at(h * 3600), label: "日内曲线（估算）", color: trace.theory, dashed: true },
            { fn: () => th.avg, label: "平均", color: trace.capacity, dashed: true },
          ]}
          lines={d.push > 0 ? [{ x: PUSH_AT / 3600, label: "推送" }] : []}
        />
      </LabStage>
      <LabControls columns={3}>
        <SliderField label="日活" value={s.dau} onChange={(v) => setS((p) => ({ ...p, dau: v }))} min={1e4} max={1e8} log format={(v) => `${formatCount(v)} 人`} color={trace.request} />
        <SliderField label="每人每天看几张" value={s.views} onChange={(v) => setS((p) => ({ ...p, views: Math.round(v) }))} min={1} max={500} log format={(v) => `${Math.round(v)} 张`} color={trace.request} />
        <SliderField label="推送后两分钟内打开的人" value={s.push} onChange={(v) => setS((p) => ({ ...p, push: v }))} min={0} max={0.3} step={0.01} format={(v) => (v === 0 ? "不推送" : percent(v))} color={trace.latency} />
      </LabControls>
      <LabReadouts>
        <VsReadout label="平均每秒" sim={qps(sim.avg)} theory={qps(th.avgAll)} color={trace.request} />
        <VsReadout label="峰值（最忙的一分钟）" sim={qps(sim.peakMinute)} theory={qps(th.peak)} color={trace.error} note={`平均的 ${sig(th.factor, 2)} 倍`} />
        <Readout label="上传" value={qps(th.uploadsPeak)} sub={`峰值；平均 ${qps(th.uploadsAvg)}`} color={trace.latency} />
        <Readout label="一年新增存储" value={formatBytes(th.storagePerYear)} sub={`原图加缩略图 ${formatBytes(APP.uploadBytes)}，存 ${APP.copies} 份`} color={trace.capacity} />
        <Readout label="峰值下行带宽" value={formatSI(th.egressPeakBits, "bps")} sub={`每次看图 ${formatBytes(APP.viewBytes)}`} />
      </LabReadouts>
      <LabNote tone={d.push > 0.05 ? "warn" : "neutral"}>{note}</LabNote>
    </Lab>
  )
}
