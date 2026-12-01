import { dist, mmc, networkStats, simulateNetwork, type NetworkStation } from "@/lab"
import { APP } from "./app"

/*
 * 拾光's read path at peak, as a network of queues. A view goes through the app servers, then the cache (if
 * there is one); a miss reads the database, from a replica if there are any, else from the primary. Writes
 * (uploads and likes, (0.2 + 5)/60 ≈ 8.7% of the views) go through the app servers to the primary. Images
 * leave through the data centre's outbound link, or mostly through a CDN.
 *
 * Capacities are round experience values: an app server handles about 1000 views a second (8 workers,
 * 8 ms each), a database node 1600 queries (8 workers, 5 ms), one cache node 50 000 (20 μs).
 *
 * Theory: with Poisson arrivals and exponential service this is a Jackson network, so each station is an
 * M/M/c of its own and a view's mean time is W_app + W_cache + (1 − hit)·W_db.
 */

export const APP_WORKERS = 8
export const APP_SERVICE = 0.008
export const DB_WORKERS = 8
export const DB_SERVICE = 0.005
export const CACHE_SERVICE = 0.00002
export const WRITE_SHARE = (APP.uploadsPerUser + APP.likesPerUser) / APP.viewsPerUser
export const LINK_BPS = 10e9
export const CDN_HIT = 0.95

export interface PathSettings {
  /** Peak views a second. */
  traffic: number
  /** App servers. */
  app: number
  /** Cache hit rate; 0 = no cache. */
  hit: number
  /** Read replicas; 0 = reads go to the primary. */
  replicas: number
  cdn: boolean
}

export type StationId = "app" | "cache" | "primary" | "replicas" | "link"

export interface StationLoad {
  id: StationId
  rho: number
  /** Views a second at which this station reaches 100%. */
  capacity: number
}

/** Load on every station at `traffic` views a second. */
export function stationLoads(s: PathSettings): StationLoad[] {
  const v = s.traffic
  const w = v * WRITE_SHARE
  const miss = 1 - s.hit
  const appCap = (s.app * APP_WORKERS) / APP_SERVICE
  const dbCap = DB_WORKERS / DB_SERVICE
  const primaryPerView = WRITE_SHARE + (s.replicas ? 0 : miss)
  const linkPerView = APP.viewBytes * 8 * (s.cdn ? 1 - CDN_HIT : 1)
  const out: StationLoad[] = [{ id: "app", rho: (v + w) / appCap, capacity: appCap / (1 + WRITE_SHARE) }]
  if (s.hit > 0) out.push({ id: "cache", rho: v * CACHE_SERVICE, capacity: 1 / CACHE_SERVICE })
  out.push({ id: "primary", rho: (v * primaryPerView) / dbCap, capacity: dbCap / primaryPerView })
  if (s.replicas) out.push({ id: "replicas", rho: (v * miss) / (s.replicas * dbCap), capacity: miss > 0 ? (s.replicas * dbCap) / miss : Infinity })
  out.push({ id: "link", rho: (v * linkPerView) / LINK_BPS, capacity: LINK_BPS / linkPerView })
  return out
}

export function bottleneckOf(loads: StationLoad[]) {
  return loads.reduce((a, b) => (b.capacity < a.capacity ? b : a))
}

/** Mean time of one view (Jackson network), seconds; Infinity when a station on its path is full. */
export function viewTimeTheory(s: PathSettings) {
  const v = s.traffic
  const w = v * WRITE_SHARE
  const miss = 1 - s.hit
  const app = mmc(v + w, APP_SERVICE, s.app * APP_WORKERS)
  let W = app.W
  if (s.hit > 0) W += mmc(v, CACHE_SERVICE, 1).W
  if (miss > 0) {
    const db = s.replicas ? mmc((v * miss) / s.replicas, DB_SERVICE, DB_WORKERS) : mmc(v * miss + w, DB_SERVICE, DB_WORKERS)
    W += miss * db.W
  }
  return W
}

/** Mean time of one write: app servers, then the primary. */
export function writeTimeTheory(s: PathSettings) {
  const v = s.traffic
  const w = v * WRITE_SHARE
  const app = mmc(v + w, APP_SERVICE, s.app * APP_WORKERS)
  const primary = mmc(w + (s.replicas ? 0 : v * (1 - s.hit)), DB_SERVICE, DB_WORKERS)
  return app.W + primary.W
}

/** The same path, simulated: stations app 0, cache 1, primary 2, replicas 3 … */
export function simulatePath(s: PathSettings, seed = 7) {
  const stations: NetworkStation[] = [
    { servers: s.app * APP_WORKERS, service: dist.exponential(APP_SERVICE) },
    { servers: 1, service: dist.exponential(CACHE_SERVICE) },
    { servers: DB_WORKERS, service: dist.exponential(DB_SERVICE) },
    ...Array.from({ length: s.replicas }, () => ({ servers: DB_WORKERS, service: dist.exponential(DB_SERVICE) })),
  ]
  const writeOdds = WRITE_SHARE / (1 + WRITE_SHARE)
  const run = simulateNetwork({
    lambda: s.traffic * (1 + WRITE_SHARE),
    stations,
    seed,
    count: 50_000,
    route: (r) => {
      if (r() < writeOdds) return { path: [0, 2], kind: 1 }
      const path = [0]
      const hit = s.hit > 0 && r() < s.hit
      if (s.hit > 0) path.push(1)
      if (!hit) path.push(s.replicas ? 3 + Math.floor(r() * s.replicas) : 2)
      return { path, kind: 0 }
    },
  })
  return { view: networkStats(run, 0), write: networkStats(run, 1) }
}
