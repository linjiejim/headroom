import { rate } from "@/lab/sim"

/*
 * 拾光, the photo-sharing app the method chapter designs from requirements to a bill. Every lesson in the
 * chapter starts from these numbers, so a reader can follow one system all the way through.
 *
 * The daily shape is an experience value for a consumer app in one time zone: quiet before dawn, a lunch
 * bump, the evening peak around 21:00. Hourly points, normalised so the day averages 1.
 */

export const APP = {
  dau: 5_000_000,
  /** Photos a user looks at a day (each view fetches a thumbnail). */
  viewsPerUser: 60,
  /** Photos a user uploads a day. */
  uploadsPerUser: 0.2,
  /** Likes a user gives a day. */
  likesPerUser: 5,
  /** What one view downloads: a thumbnail, about 100 KB. */
  viewBytes: 100_000,
  /** An upload: the original plus its thumbnails, about 2.3 MB. */
  uploadBytes: 2_300_000,
  /** Copies of every photo the storage keeps. */
  copies: 3,
}

const HOURLY = [0.9, 0.6, 0.35, 0.22, 0.18, 0.2, 0.35, 0.7, 1.0, 1.05, 1.05, 1.15, 1.45, 1.35, 1.0, 0.95, 1.0, 1.1, 1.25, 1.5, 1.75, 1.9, 1.7, 1.3]
const MEAN = HOURLY.reduce((a, b) => a + b, 0) / HOURLY.length
/** Relative traffic at each hour, mean 1. */
export const DAY_SHAPE = HOURLY.map((h) => h / MEAN)
/** The day's busiest hour over its average: the peak factor without events. */
export const PEAK_FACTOR = Math.max(...DAY_SHAPE)

/** A day of traffic at `mean` per second, as a rate profile over 0 … 86 400 s (straight lines between the hours). */
export function dayProfile(mean: number) {
  const pts: [number, number][] = DAY_SHAPE.map((h, i) => [i * 3600 + 1800, h * mean])
  pts.unshift([0, ((DAY_SHAPE[0] + DAY_SHAPE[23]) / 2) * mean])
  pts.push([86_400, ((DAY_SHAPE[0] + DAY_SHAPE[23]) / 2) * mean])
  return rate.curve(pts)
}

export const DAY = 86_400
