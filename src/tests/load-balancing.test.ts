/**
 * The models behind the load-balancing chapter agree with the formulas the lessons quote.
 */
import { describe, expect, it } from "vitest"
import { autoscale, safeTarget } from "@/widgets/load-balancing/autoscale"
import { balance, balanceTheory } from "@/widgets/load-balancing/balancing"
import { healthTheory, simulateHealth } from "@/widgets/load-balancing/health"
import { USERS, sessions, sessionsTheory } from "@/widgets/load-balancing/sessions"

describe("sessions", () => {
  it("a dead server takes U/N sessions; adding one to hash mod N moves about N/(N + 1)", () => {
    for (const n of [4, 8]) {
      expect(Math.abs(sessions("sticky", n, "down").lost - USERS / n)).toBeLessThan(4 * Math.sqrt(USERS / n))
      expect(Math.abs(sessions("sticky", n, "add").lost / USERS - n / (n + 1))).toBeLessThan(0.04)
      expect(sessions("store", n, "down").lost).toBe(0)
      expect(sessionsTheory("local", n, "normal").missShare).toBeCloseTo((n - 1) / n, 12)
    }
  })
})

describe("balancing", () => {
  it("random routing is M/M/1 per server, round-robin is E_N/M/1", () => {
    for (const s of ["random", "round-robin"] as const) {
      const run = balance(s, 0, 0.7, 100_000)
      const th = balanceTheory(s, 0, 0.7)!
      expect(Math.abs(run.stats.meanW - th.mean) / th.mean).toBeLessThan(0.05)
      expect(Math.abs(run.stats.p99 - th.p99) / th.p99).toBeLessThan(0.06)
    }
  })

  it("a half-speed server under an even split is unstable past 1/1.8 of the cluster; looking at queues fixes it", () => {
    expect(balanceTheory("round-robin", 2, 0.5)!.stable).toBe(true)
    expect(balanceTheory("round-robin", 2, 0.6)!.stable).toBe(false)
    const two = balance("two-choices", 2, 0.7)
    expect(two.stats.p99).toBeLessThan(1)
  })
})

describe("health checks", () => {
  it("detection takes (F − ½)·I and false removals follow (1 − q)·q^F per probe", () => {
    for (const s of [
      { interval: 10, fails: 3, q: 0.01 },
      { interval: 2, fails: 2, q: 0.02 },
      { interval: 1, fails: 1, q: 0.01 },
    ]) {
      const sim = simulateHealth(s)
      const th = healthTheory(s)
      expect(Math.abs(sim.detect - th.detect)).toBeLessThan(0.1 * s.interval)
      expect(Math.abs(sim.errorsPerHour - th.errorsPerHour) / th.errorsPerHour).toBeLessThan(0.06)
      if (th.falsePerDay > 20) expect(Math.abs(sim.falsePerDay - th.falsePerDay)).toBeLessThan(4 * Math.sqrt(th.falsePerDay))
    }
  })
})

describe("autoscaling", () => {
  it("below the safe target nothing queues; above it the queue follows the fluid model", () => {
    expect(safeTarget(180)).toBeCloseTo(0.5, 2)
    const safe = autoscale({ target: 0.45, startup: 180, cold: false })
    expect(safe.maxFluid).toBe(0)
    expect(safe.timedOutShare).toBeLessThan(0.002)
    const late = autoscale({ target: 0.8, startup: 180, cold: false })
    expect(late.maxFluid).toBeGreaterThan(2000)
    expect(Math.abs(late.maxQueued - late.maxFluid) / late.maxFluid).toBeLessThan(0.15)
    expect(late.serverHours).toBeLessThan(late.staticHours)
  })
})
