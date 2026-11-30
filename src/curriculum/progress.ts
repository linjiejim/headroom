import * as React from "react"
import { SITE } from "../site/site.config"
import { LESSONS, type Chapter } from "./curriculum"
import { isWritten } from "./written"

/*
 * Which lessons the learner has finished. Kept in localStorage on this device;
 * when signed in, src/auth/store.ts hands it to jim-learn's client, which mirrors
 * changes to the account center and merges across devices without delaying local
 * interaction. Lesson keys ("queueing/utilization") are the account's keys as they are.
 */
const KEY = `${SITE.storageKey}:done`

export type DoneMap = Record<string, number>

let cache: DoneMap | null = null
let cacheRaw: string | null = null
const listeners = new Set<() => void>()
const changeListeners = new Set<(key: string, value: number | null) => void>()

function read(): DoneMap {
  let raw: string | null = null
  try {
    raw = localStorage.getItem(KEY)
  } catch {
    return cache ?? {}
  }
  if (cache && raw === cacheRaw) return cache
  cacheRaw = raw
  try {
    const parsed = JSON.parse(raw ?? "{}")
    cache = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as DoneMap) : {}
  } catch {
    cache = {}
  }
  return cache
}

function write(next: DoneMap) {
  const serialized = JSON.stringify(next)
  cache = next
  cacheRaw = serialized
  try {
    localStorage.setItem(KEY, serialized)
  } catch {
    // storage full or blocked: progress just lasts for this visit
  }
  listeners.forEach((l) => l())
}

function subscribe(cb: () => void) {
  listeners.add(cb)
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY || e.key === null) {
      cache = null
      cacheRaw = null
      cb()
    }
  }
  window.addEventListener("storage", onStorage)
  return () => {
    listeners.delete(cb)
    window.removeEventListener("storage", onStorage)
  }
}

export function setLessonDone(key: string, done: boolean) {
  const next = { ...read() }
  const value = done ? Date.now() : null
  if (value !== null) next[key] = value
  else delete next[key]
  write(next)
  changeListeners.forEach((l) => l(key, value))
}

export function readDoneSnapshot(): DoneMap {
  return { ...read() }
}

/** Replace local progress from the server without re-emitting local change events. */
export function replaceProgress(done: DoneMap) {
  write({ ...done })
}

export function onLocalProgressChange(cb: (key: string, value: number | null) => void) {
  changeListeners.add(cb)
  return () => {
    changeListeners.delete(cb)
  }
}

export function useProgress() {
  const done = React.useSyncExternalStore(subscribe, read, read)
  return React.useMemo(() => {
    const isDone = (key: string) => key in done
    const total = LESSONS.length
    const count = LESSONS.filter((l) => isDone(l.key)).length
    const chapterCount = (chapter: Chapter) => chapter.lessons.filter((l) => isDone(`${chapter.id}/${l.slug}`)).length
    const written = LESSONS.filter((l) => isWritten(l.key))
    /** The first unfinished lesson that has its text, in course order; the first lesson when everything is done. */
    const next = written.find((l) => !isDone(l.key)) ?? written[0] ?? LESSONS[0]
    return { isDone, count, total, written: written.length, chapterCount, next, started: count > 0 }
  }, [done])
}
