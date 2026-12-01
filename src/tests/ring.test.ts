/**
 * Hash-mod-N and the consistent-hashing ring: how many keys move when a node joins or leaves, and how
 * evenly the ring spreads them, against the closed forms the lesson quotes.
 */
import { describe, expect, it } from "vitest"
import { hash01, hashRing, keyPosition, modNode, movedShare, ringSpread, ringTheory } from "@/lab"

const KEYS = 100_000

describe("hashing", () => {
  it("spreads keys evenly over [0, 1)", () => {
    const bins = new Array(50).fill(0)
    for (let k = 0; k < KEYS; k++) bins[Math.floor(hash01(k) * 50)]++
    // chi-square with 49 degrees of freedom stays well under 100
    const e = KEYS / 50
    expect(bins.reduce((s, b) => s + (b - e) ** 2 / e, 0)).toBeLessThan(100)
    expect(keyPosition(7)).toBe(keyPosition(7))
  })
})

describe("consistent hashing", () => {
  it("the shares of the ring add up to 1", () => {
    const ring = hashRing(7, 30)
    expect(ring.shares.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12)
    expect(ring.pos.length).toBe(210)
  })

  it("adding a node moves only the keys it takes over, about 1/(N+1); mod-N moves about N/(N+1)", () => {
    for (const n of [4, 10]) {
      const a = hashRing(n, 200)
      const b = hashRing(n + 1, 200)
      for (let k = 0; k < 5000; k++) if (a.node(k) !== b.node(k)) expect(b.node(k)).toBe(n)
      const moved = movedShare(a.node, b.node, KEYS)
      expect(Math.abs(moved - b.shares[n])).toBeLessThan(0.005)
      expect(Math.abs(moved - ringTheory.ringMoved(n))).toBeLessThan(0.03)
      const mod = movedShare((k) => modNode(k, n), (k) => modNode(k, n + 1), KEYS)
      expect(Math.abs(mod - ringTheory.modMoved(n))).toBeLessThan(0.005)
    }
  })

  it("removing a node hands only its own keys to the next points clockwise", () => {
    const all = hashRing([0, 1, 2, 3, 4], 100)
    const without = hashRing([0, 1, 3, 4], 100)
    for (let k = 0; k < 5000; k++) if (all.node(k) !== 2) expect(without.node(k)).toBe(all.node(k))
    expect(Math.abs(movedShare(all.node, without.node, KEYS) - all.shares[2])).toBeLessThan(0.005)
  })

  it("the spread of the shares falls like 1/√v", () => {
    for (const v of [1, 10, 100]) {
      let cv = 0
      for (let seed = 1; seed <= 5; seed++) cv += ringSpread(hashRing(200, v, seed).shares).cv / 5
      expect(Math.abs(cv - ringTheory.shareCv(200, v)) / ringTheory.shareCv(200, v)).toBeLessThan(0.08)
    }
    expect(ringTheory.shareCv(200, 100)).toBeCloseTo(0.1, 2)
  })
})
