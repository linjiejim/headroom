import { hash32, normalQuantile, rng, dist } from "@/lab"

/*
 * Where a logged-in user's session lives, and what that costs when machines come and go. U users with
 * heavy-tailed activity (lognormal, cv 1.5: a few users send most requests) on N servers:
 *
 * - "local": the session is in the memory of the server the user logged in on, and the balancer spreads
 *   requests evenly. A request finds the session only if it lands on that one server: 1/N of the time.
 * - "sticky": the balancer pins each user to a server by hashing the user id (hash mod N, like ip_hash).
 *   Works until N changes: a server that dies takes its users' sessions with it, and adding one moves
 *   every user whose hash mod N ≠ hash mod (N + 1), about N/(N + 1) of them. Load follows users, so a
 *   few heavy users make one server busier than the rest.
 * - "store": sessions live in a shared store (Redis, a database) that every server reads. Any server can
 *   take any request; the price is one more round trip per request, and a store that must not go down.
 */

export type SessionMode = "local" | "sticky" | "store"
export type SessionEvent = "normal" | "down" | "add"

export const USERS = 1200
/** Spread of activity between users: the coefficient of variation of their request rates. */
export const ACTIVITY_CV = 1.5

/** Each user's share of all requests, seeded: the same users on every load. */
export const ACTIVITY: Float64Array = (() => {
  const r = rng(41)
  const d = dist.lognormal(1, ACTIVITY_CV)
  const w = Float64Array.from({ length: USERS }, () => d.sample(r))
  const total = w.reduce((a, b) => a + b, 0)
  return w.map((x) => x / total)
})()

const home = (u: number, n: number) => hash32(u, 0, 5) % n

export interface Row {
  /** Users whose session this server holds, and how many of them lose it in this event. */
  users: number
  lost: number
  /** Share of all requests this server takes. */
  load: number
  /** Users the balancer moved here from another server (they log in again here). */
  arrived: number
  down?: boolean
  added?: boolean
}

export interface SessionOutcome {
  rows: Row[]
  /** Users who have to log in again. */
  lost: number
  /** Share of requests that land on a server without their session, in normal operation. */
  missShare: number
  /** Busiest server over the average. */
  busiest: number
}

/** The servers after the event, simulated user by user. */
export function sessions(mode: SessionMode, n: number, event: SessionEvent): SessionOutcome {
  const after = event === "add" ? n + 1 : n
  const rows: Row[] = Array.from({ length: after }, (_, k) => ({ users: 0, lost: 0, load: 0, arrived: 0, down: event === "down" && k === 0, added: event === "add" && k === n }))
  let lost = 0
  for (let u = 0; u < USERS; u++) {
    const was = home(u, n)
    if (mode === "store") {
      // whoever logged them in, the session is in the store; requests go round-robin
      rows[was].users++
      continue
    }
    if (mode === "local") {
      rows[was].users++
      if (event === "down" && was === 0) {
        rows[was].lost++
        lost++
      }
      continue
    }
    // sticky: the balancer hashes the user id over the servers that are up
    if (event === "add") {
      const now = home(u, after)
      if (now !== was) {
        rows[was].lost++
        rows[now].arrived++
        lost++
      }
      rows[was].users++
      rows[now].load += ACTIVITY[u]
    } else if (event === "down" && was === 0) {
      rows[0].users++
      rows[0].lost++
      lost++
      // the balancer sends them to the next server up; they log in again there
      const next = 1 + (hash32(u, 1, 5) % (n - 1))
      rows[next].load += ACTIVITY[u]
      rows[next].arrived++
    } else {
      rows[was].users++
      rows[was].load += ACTIVITY[u]
    }
  }
  const up = rows.filter((r) => !r.down)
  if (mode !== "sticky") for (const r of up) r.load = 1 / up.length
  const busiest = Math.max(...up.map((r) => r.load)) * up.length
  return { rows, lost, missShare: mode === "local" ? (n - 1) / n : 0, busiest }
}

/** Expected maximum of n standard normals (Blom's approximation), for the busiest of n servers. */
export function expectedMaxNormal(n: number) {
  return n <= 1 ? 0 : normalQuantile((n - 0.375) / (n + 0.25))
}

/**
 * Theory for the same events. Lost users: U/N when one of N dies, U·N/(N + 1) when one is added to a
 * hash mod N. Load per server under sticky: the sum of U/N users' shares, coefficient of variation
 * √(N(1 + cv²)/U); the busiest of N is about 1 + that × E[max of N normals].
 */
export function sessionsTheory(mode: SessionMode, n: number, event: SessionEvent) {
  const lost = mode === "store" ? 0 : event === "down" ? USERS / n : event === "add" && mode === "sticky" ? (USERS * n) / (n + 1) : 0
  const servers = event === "down" ? n - 1 : event === "add" ? n + 1 : n
  const cv = Math.sqrt((servers * (1 + ACTIVITY_CV ** 2)) / USERS)
  return { lost, busiest: mode === "sticky" ? 1 + cv * expectedMaxNormal(servers) : 1, missShare: mode === "local" ? (n - 1) / n : 0 }
}
