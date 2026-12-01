import { YEAR_MINUTES, eventSlots, replicaSeed } from "@/widgets/estimation/slots"
import { APP, DAY_SHAPE, PEAK_FACTOR } from "./app"
import { WRITE_SHARE } from "./bottleneck"
import { simulateDay } from "./requirements"

/*
 * 拾光's monthly bill. Prices are illustrative (US dollars, the order of magnitude of public cloud list
 * prices in 2026, not any one provider's): what matters is the ratio between the lines.
 *
 * - App servers are sized hour by hour for the busiest minute of the hour at 70 % utilisation, about 1000
 *   requests a second each (the bottleneck lesson). Reserved ones cost less an hour but are paid for all 720
 *   hours of the month; on-demand ones cover what is above them.
 * - Database and cache: a fixed set (primary, two replicas, two cache nodes) for 5 million daily users,
 *   scaling with the users.
 * - Photos stay forever: object storage holds every month's uploads so far (one copy; the price includes
 *   the provider's own redundancy).
 * - Every view downloads a thumbnail through the CDN.
 *
 * Zones: with n ≥ 2 zones, each must carry the whole load when one is down, so the servers, database and
 * cache are n / (n − 1) times the one-zone size. Availability per zone a, a share β of failures hits every
 * zone at once; the service is down in a minute when such an event happens or when too many zones fail on
 * their own (both of 2, at least 2 of 3): the correlated-failure model of the estimation chapter.
 */

export const PRICE = {
  /** One app server, an hour. */
  onDemand: 0.4,
  reserved: 0.25,
  /** Database and cache for 5 million daily users, a month. */
  dataTier: 6000,
  /** Object storage, per GB a month. */
  storage: 0.02,
  /** CDN egress, per GB. */
  egress: 0.02,
}
export const SERVER_RPS = 1000
export const TARGET_UTIL = 0.7
export const HOURS = 720
export const ZONE_AVAILABILITY = 0.999
export const ZONE_BETA = 0.03

export interface CostSettings {
  dau: number
  /** App servers bought reserved. */
  reserved: number
  zones: 1 | 2 | 3
  /** Months since launch: how many months of photos the storage holds. */
  month: number
}

export const zoneFactor = (zones: number) => (zones === 1 ? 1 : zones / (zones - 1))
const serversFor = (rps: number, zones: number) => Math.max(1, Math.ceil((rps * (1 + WRITE_SHARE) * zoneFactor(zones)) / (SERVER_RPS * TARGET_UTIL)))

/** Servers needed each hour of the day, from the smooth daily curve (its highest point in the hour). */
export function serversTheory(s: CostSettings) {
  const avg = (s.dau * APP.viewsPerUser) / 86_400
  return DAY_SHAPE.map((_, h) => {
    // the curve is straight between hour centres, so its highest point in [h, h + 1) is at an end or the centre
    const at = (x: number) => DAY_SHAPE[((x % 24) + 24) % 24]
    const peak = Math.max(at(h), (at(h - 1) + at(h)) / 2, (at(h) + at(h + 1)) / 2)
    return serversFor(avg * peak, s.zones)
  })
}

/** Servers needed each hour of one simulated day: the busiest minute of the hour. */
export function serversSim(s: CostSettings) {
  const day = simulateDay({ dau: s.dau, views: APP.viewsPerUser, push: 0 })
  return Array.from({ length: 24 }, (_, h) => {
    let peak = 0
    for (let m = h * 60; m < (h + 1) * 60; m++) peak = Math.max(peak, day.perMinute[m])
    return serversFor(peak, s.zones)
  })
}

/** A month of app servers: `reserved` all month, on-demand for whatever the hour needs above them. */
export function serverCost(hourly: number[], reserved: number) {
  let onDemandHours = 0
  for (const n of hourly) onDemandHours += Math.max(0, n - reserved)
  return reserved * HOURS * PRICE.reserved + onDemandHours * 30 * PRICE.onDemand
}

export function bill(s: CostSettings, hourly = serversTheory(s)) {
  const servers = serverCost(hourly, s.reserved)
  const dataTier = PRICE.dataTier * (s.dau / APP.dau) * zoneFactor(s.zones)
  const storedGB = (s.dau * APP.uploadsPerUser * 30 * s.month * APP.uploadBytes) / 1e9
  const storage = storedGB * PRICE.storage
  const viewsPerMonth = s.dau * APP.viewsPerUser * 30
  const egress = ((viewsPerMonth * APP.viewBytes) / 1e9) * PRICE.egress
  const total = servers + dataTier + storage + egress
  return { servers, dataTier, storage, egress, total, perMillion: (total / viewsPerMonth) * 1e6, peakServers: Math.max(...hourly) }
}

/** The cheapest number of reserved servers: reserve one more while it is busy at least reserved/onDemand of the hours. */
export function bestReserved(hourly: number[]) {
  let best = 0
  let cost = serverCost(hourly, 0)
  for (let k = 1; k <= Math.max(...hourly); k++) {
    const c = serverCost(hourly, k)
    if (c < cost - 1e-9) {
      cost = c
      best = k
    }
  }
  return best
}

/** Yearly unavailability of the service (theory): common events, or too many zones down on their own. */
export function zoneTheory(zones: number, a = ZONE_AVAILABILITY, beta = ZONE_BETA) {
  const u = 1 - a
  const common = beta * u
  const q = (1 - beta) * u
  const own = zones === 1 ? q : zones === 2 ? q * q : 3 * q * q - 2 * q * q * q
  return common + (1 - common) * own
}

/** Down minutes over `years` simulated years. */
export function simulateZones(zones: number, years = 10, a = ZONE_AVAILABILITY, beta = ZONE_BETA, seed = 23) {
  const slots = YEAR_MINUTES * years
  const u = 1 - a
  const common = new Set(eventSlots(beta * u, slots, replicaSeed(seed, 9, 0)))
  const count = new Map<number, number>()
  for (let z = 0; z < zones; z++) for (const m of eventSlots((1 - beta) * u, slots, replicaSeed(seed, 0, z + 1))) count.set(m, (count.get(m) ?? 0) + 1)
  const need = zones === 1 ? 1 : 2
  let down = common.size
  for (const [m, c] of count) if (c >= need && !common.has(m)) down++
  return { unavailability: down / slots, downPerYear: down / years }
}

export { PEAK_FACTOR }
