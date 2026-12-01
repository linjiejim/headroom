import { catVar } from "jim-learn/kit/lib"

/*
 * Colours carry meaning across the whole course, so a learner can read any
 * widget at a glance: request traffic is always blue, latency always orange,
 * errors and dropped requests always red. They come from the theme's
 * categorical pairs (data colours), never hex, so they hold up in dark mode.
 * Colour is never the only signal: series have legends, readouts have labels,
 * theory lines are dashed, errors carry a word.
 *
 * The shape of this file (a `trace` map + SERIES_COLORS + DEFAULT_SIGNAL) is shared
 * with the other courses in the series; the meanings are this course's own.
 * src/course.ts hands SERIES_COLORS and DEFAULT_SIGNAL to the kit's <Plot> and <Timing>.
 */
export const trace = {
  /** Request traffic: QPS, throughput, the dots moving along a pipe. */
  request: catVar("blue"),
  /** Latency and waiting: response-time curves, queue waits. */
  latency: catVar("orange"),
  /** Errors, drops, timeouts, wasted work. */
  error: catVar("red"),
  /** Within the SLO, a target met, a healthy node. */
  good: catVar("green"),
  /** Capacity and hard limits: what one machine can take, a queue's size, a budget line. */
  capacity: catVar("purple"),
  /** A second and third quantity when a plot compares several. */
  second: catVar("teal"),
  third: catVar("pink"),
  fourth: catVar("amber"),
  /** Theory curves (drawn dashed), reference lines, things in the background. */
  theory: "var(--muted-foreground)",
  ref: "var(--faint-foreground)",
} as const

/** Series colours in the order plots hand them out when a series names none. */
export const SERIES_COLORS = [trace.request, trace.latency, trace.second, trace.third, trace.fourth, trace.capacity, trace.error]

/** The colour <Timing> draws a signal in when it names none. Every course's colors.ts exports one. */
export const DEFAULT_SIGNAL = trace.request
