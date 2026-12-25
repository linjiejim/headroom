/*
 * npm run minutes [-- --write]
 *
 * How long a lesson takes, worked out from what is in it, and compared with `minutes` in src/curriculum/curriculum.ts.
 * `--write` puts the worked-out numbers into the catalogue; src/tests/length.test.ts fails while the two differ.
 *
 *   minutes = the film's length + characters to read ÷ 260 + 2 per experiment (5 in a case study), rounded
 *
 * - Characters to read: the Chinese characters of the text, tables included, and of each question with its options and
 *   explanation. Left out: headings and <Deeper> (closed until asked for).
 * - 260 characters a minute: Chinese college students reading aloud topped out at 259.5 ± 38.2 (Wang, Lin & Guo 2019,
 *   Brain and Behavior, doi 10.1002/brb3.1216, n = 30). Silent reading is faster, but this is text to stop and think over.
 * - 2 minutes an experiment is a rule of thumb, not a measurement: it has two or three sliders. A case study stops two to
 *   four times for a decision, and the AI review has nine claims to judge, hence 5.
 *
 * Descent works its minutes out the same way (its scripts/minutes.ts).
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { LESSONS } from "../src/curriculum/curriculum.ts"

const CHARS_PER_MINUTE = 260
const PER_EXPERIMENT = 2
const PER_CASE = 5

const ROOT = path.resolve(import.meta.dirname, "..")
const CATALOGUE = path.join(ROOT, "src/curriculum/curriculum.ts")
const han = (s: string) => s.match(/\p{Script=Han}/gu)?.length ?? 0

/** What is in one lesson's MDX, in Chinese characters. */
export function measure(mdx: string) {
  let s = mdx.replace(/^import .*$/gm, "").replace(/^<Deeper[\s\S]*?^<\/Deeper>/gm, "")
  let questions = 0
  s = s.replace(/^<(?:Quiz|Predict|Guess)\b[\s\S]*?^\/>/gm, (m) => ((questions += han(m)), ""))
  return { text: han(s.replace(/^#+ .*$/gm, "")), questions }
}

/** How many experiments a lesson places: components of its own that draw a <Lab>. */
export function experiments(mdx: string): number {
  const files = new Map([...mdx.matchAll(/^import \{ (\w+) \} from "@\/(widgets\/[^"]+)"/gm)].map(([, name, file]) => [name, file]))
  return [...mdx.matchAll(/^<([A-Z]\w*)/gm)].filter(([, name]) => {
    const file = path.join(ROOT, "src", `${files.get(name)}.tsx`)
    return existsSync(file) && /<Lab[\s>]/.test(readFileSync(file, "utf8"))
  }).length
}

/** One lesson, by key ("queueing/utilization"). */
export function lessonMinutes(key: string) {
  const mdx = readFileSync(path.join(ROOT, `src/content/${key}.mdx`), "utf8")
  const timing = path.join(ROOT, `src/films/${key}/timing.json`)
  const film = existsSync(timing) ? (JSON.parse(readFileSync(timing, "utf8")) as { duration: number }).duration / 60 : 0
  const { text, questions } = measure(mdx)
  const labs = experiments(mdx)
  return { key, text, questions, film, labs, minutes: Math.round(film + (text + questions) / CHARS_PER_MINUTE + labs * (key.startsWith("cases/") ? PER_CASE : PER_EXPERIMENT)) }
}

export const allMinutes = () => LESSONS.map((l) => ({ ...lessonMinutes(l.key), listed: l.lesson.minutes }))

if (import.meta.main) {
  const rows = allMinutes()
  if (process.argv.includes("--write")) {
    let src = readFileSync(CATALOGUE, "utf8")
    for (const r of rows) {
      const line = new RegExp(`(\\{ slug: "${r.key.split("/")[1]}", .*?minutes: )\\d+`)
      if (!line.test(src)) throw new Error(`curriculum.ts has no one-line entry for ${r.key}`)
      src = src.replace(line, `$1${r.minutes}`)
    }
    writeFileSync(CATALOGUE, src)
  }
  for (const r of rows) console.log(`${r.key.padEnd(32)} ${String(r.minutes).padStart(2)} 分钟  片子 ${r.film.toFixed(1)}  正文 ${r.text}  题目 ${r.questions}  实验 ${r.labs}${r.minutes === r.listed ? "" : `  （目录里原是 ${r.listed}）`}`)
  const all = rows.map((r) => r.minutes).sort((a, b) => a - b)
  const sum = all.reduce((a, c) => a + c, 0)
  console.log(`\n${rows.length} 节，合计 ${sum} 分钟，约 ${(sum / 60).toFixed(1)} 小时；一节中位数 ${all[all.length >> 1]} 分钟，最短 ${all[0]}，最长 ${all.at(-1)}`)
}
