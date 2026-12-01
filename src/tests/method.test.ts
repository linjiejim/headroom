/**
 * The models behind the method chapter agree with the formulas the lessons quote.
 */
import { describe, expect, it } from "vitest"
import { BLIPS, budgetTheory, budgetUsed, detection, detectionTheory, falseAlarmsTheory, pages, simulateMonth } from "@/widgets/method/alerts"
import { PEAK_FACTOR } from "@/widgets/method/app"
import { bottleneckOf, simulatePath, stationLoads, viewTimeTheory, writeTimeTheory } from "@/widgets/method/bottleneck"
import { bestReserved, bill, serverCost, serversTheory, simulateZones, zoneTheory } from "@/widgets/method/cost"
import { counterTheory, simulateCounter } from "@/widgets/method/counter"
import { requirementsTheory, simulateDay } from "@/widgets/method/requirements"

const close = (a: number, b: number, rel: number) => expect(Math.abs(a - b) / Math.abs(b), `${a} vs ${b}`).toBeLessThan(rel)

describe("requirements", () => {
  it("a simulated day averages DAU × views / 86 400 and peaks at the daily curve's top, or at the push", () => {
    const plain = { dau: 5e6, views: 60, push: 0 }
    const day = simulateDay(plain)
    const th = requirementsTheory(plain)
    close(day.avg, th.avg, 0.01)
    close(th.avg, 3472, 0.001)
    close(day.peakMinute, th.peak, 0.02)
    close(th.factor, PEAK_FACTOR, 1e-9)
    const pushed = { ...plain, push: 0.1 }
    const pday = simulateDay(pushed)
    const pth = requirementsTheory(pushed)
    close(pday.peakMinute, pth.peak, 0.02)
    close(pday.avg, pth.avgAll, 0.01)
    expect(pth.factor).toBeGreaterThan(8)
  })
})

describe("hot row", () => {
  it("one row is M/D/1 below 500 a second and a fluid backlog above; sharding divides the rate; buffering loses λT/2 on average", () => {
    for (const likes of [100, 400, 1000]) {
      const s = { likes, mode: "row" as const, shards: 1, flush: 1 }
      close(simulateCounter(s).time, counterTheory(s).time, 0.1)
    }
    const sharded = { likes: 1000, mode: "sharded" as const, shards: 8, flush: 1 }
    expect(counterTheory(sharded).capacity).toBe(4000)
    close(simulateCounter(sharded).time, counterTheory(sharded).time, 0.05)
    const buffered = { likes: 1000, mode: "buffered" as const, shards: 1, flush: 2 }
    close(simulateCounter(buffered).lost, counterTheory(buffered).lostMean, 0.05)
    expect(counterTheory(buffered).dbWrites).toBe(0.5)
  })
})

describe("bottlenecks", () => {
  it("the read path's mean is the Jackson sum, and the first station to fill is the bottleneck", () => {
    for (const s of [
      { traffic: 1000, app: 8, hit: 0, replicas: 0, cdn: false },
      { traffic: 6600, app: 10, hit: 0.9, replicas: 2, cdn: false },
      { traffic: 15_000, app: 20, hit: 0.95, replicas: 2, cdn: true },
    ]) {
      const sim = simulatePath(s)
      close(sim.view.meanW, viewTimeTheory(s), 0.05)
      // writes are 8 % of the sample, about 3600 of them: noisier
      close(sim.write.meanW, writeTimeTheory(s), 0.12)
    }
    // the first version: the database is at 448 %, and at the push peak with replicas the primary still is, on writes alone
    const first = stationLoads({ traffic: 6600, app: 8, hit: 0, replicas: 0, cdn: false })
    expect(bottleneckOf(first).id).toBe("primary")
    close(bottleneckOf(first).rho, 4.48, 0.01)
    const push = { traffic: 30_000, app: 40, hit: 0.9, replicas: 4, cdn: true }
    expect(bottleneckOf(stationLoads(push)).id).toBe("primary")
    expect(Number.isFinite(viewTimeTheory(push))).toBe(true)
    expect(writeTimeTheory(push)).toBe(Infinity)
  })
})

describe("alerts", () => {
  it("a window average reaches θ after w·θ/e; a low threshold pages on blips, a high one misses the slow burn; burn rates catch both", () => {
    const month = simulateMonth()
    close(budgetUsed(month), budgetTheory().used, 0.02)
    close(budgetTheory().B, 0.533, 0.01)
    for (const s of [
      { mode: "threshold" as const, threshold: 0.005 },
      { mode: "threshold" as const, threshold: 0.01 },
      { mode: "burn" as const, threshold: 0.01 },
    ]) {
      const list = pages(month, s)
      for (const id of ["A", "B"]) {
        const sim = detection(list, id)
        const th = detectionTheory(s, id)
        if (Number.isFinite(th)) expect(Math.abs(sim - th)).toBeLessThan(Math.max(1.5, 0.1 * th))
        else expect(sim).toBe(Infinity)
      }
      expect(Math.abs(list.filter((p) => p.incident === null).length - falseAlarmsTheory(s))).toBeLessThanOrEqual(2)
    }
    expect(falseAlarmsTheory({ mode: "threshold", threshold: 0.01 })).toBeGreaterThan(BLIPS.length / 2)
    expect(falseAlarmsTheory({ mode: "burn", threshold: 0 })).toBe(0)
  })
})

describe("cost", () => {
  it("reserving for the peak costs more than on demand when the peak is above price ratio × average; extra zones buy nines up to the common-cause floor", () => {
    const s = { dau: 5e6, reserved: 0, zones: 1 as const, month: 12 }
    const hourly = serversTheory(s)
    const peak = Math.max(...hourly)
    expect(serverCost(hourly, peak)).toBeGreaterThan(serverCost(hourly, 0))
    const best = bestReserved(hourly)
    // the cheapest reserved count: the k-th server is busy at least 0.25 / 0.4 of the hours, the (k + 1)-th isn't
    expect(hourly.filter((n) => n >= best).length / 24).toBeGreaterThanOrEqual(0.625)
    expect(hourly.filter((n) => n >= best + 1).length / 24).toBeLessThan(0.625)
    const b = bill(s)
    expect(b.servers / b.total).toBeLessThan(0.06)
    close(b.egress, 18_000, 1e-9)
    for (const zones of [1, 2, 3]) close(simulateZones(zones).unavailability, zoneTheory(zones), zones === 1 ? 0.02 : 0.15)
    expect(zoneTheory(3)).toBeLessThan(0.001 * 0.04)
  })
})
