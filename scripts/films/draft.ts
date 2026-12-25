/*
 * npm run films:draft src/films/<chapter>/<lesson> [more dirs…]
 *
 * A film without its voice yet: writes timing.json from film.json with every time *estimated* from the text, and an
 * audio.mp3 of silence just as long, so the player (whose clock is the audio element) plays the picture and the
 * captions as they will run once the voice is recorded. No network, nothing paid for.
 *
 * The estimate was fitted by Descent on its voiced films, in the same voice at the same speed (Sincere_Adult, 1.0):
 * 0.171 s a spoken character, 0.518 s a comma-like pause, 0.587 s a sentence end, less 0.303 s a line; the error is
 * about 0.6 s rms a line. A beat is placed inside its line by character position, with the pauses at the commas,
 * the way `jim-learn-films build` places it when it can't find the voice's pauses. timing.json says `"draft": true`,
 * and the player's page tells the reader the voice is still to come.
 *
 * Recording the voice later is `npx jim-learn-films build <dir>` (docs/AUTHORING.md): it overwrites both files, every
 * time moves a little, and the stage follows because it only reads beats. Look at the frames again. A film that has
 * a voice is never overwritten by this script.
 *
 * Needs ffmpeg for the silence. Same checks as the real build: ids and beat names unique, each beat's words found.
 */
import { execFileSync } from "node:child_process"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"

const PER_CHAR = 0.171
const PER_PAUSE = 0.518
const PER_END = 0.587
const CONST = -0.303
const PAUSES = "，、：；,;:"
const ENDS = "。！？!?"
const PUNCT = PAUSES + ENDS + "."

interface Line {
  id: string
  text: string
  caption?: string
  beats?: Record<string, string | number>
  gapAfter?: number
}
interface Script {
  lead?: number
  gap?: number
  tail?: number
  lines: Line[]
}

/** Spoken weight of a piece of text: a Han character or a digit is one, a Latin word about a third of its letters. */
function spoken(s: string): number {
  let n = 0
  for (const word of s.match(/[A-Za-z]+/g) ?? []) n += Math.max(1, word.length / 3)
  for (const ch of s.replace(/[A-Za-z]+/g, "")) if (!PUNCT.includes(ch) && !/\s/.test(ch)) n += 1
  return n
}

interface Clause {
  a: number
  b: number
  t0: number
  t1: number
  n: number
}

/** The line cut at its punctuation, each clause timed by its characters with the pauses between them. */
function clauses(text: string): { cl: Clause[]; dur: number } {
  const parts: [number, number][] = []
  let start = 0
  for (let i = 0; i < text.length; i++) {
    if (PUNCT.includes(text[i])) {
      parts.push([start, i + 1])
      start = i + 1
    }
  }
  if (start < text.length) parts.push([start, text.length])
  const cl: Clause[] = []
  let t = 0
  for (const [a, b] of parts) {
    const n = spoken(text.slice(a, b))
    const t1 = t + n * PER_CHAR
    cl.push({ a, b, t0: t, t1, n })
    const last = text[b - 1]
    t = t1 + (PAUSES.includes(last) ? PER_PAUSE : ENDS.includes(last) ? PER_END : 0)
  }
  // the fitted length of the whole line; the clauses are stretched (or squeezed) to it
  const fitted = Math.max(0.6, t + CONST)
  const k = t > 0 ? fitted / t : 1
  for (const c of cl) {
    c.t0 *= k
    c.t1 *= k
  }
  return { cl, dur: fitted }
}

/** When the character at `idx` is spoken: inside its clause, by the spoken weight before it. */
function timeOf(cl: Clause[], text: string, idx: number): number {
  for (const c of cl) {
    if (c.a <= idx && idx < c.b) return c.t0 + (c.t1 - c.t0) * Math.min(1, spoken(text.slice(c.a, idx)) / Math.max(1, c.n))
  }
  return cl[cl.length - 1].t1
}

/** The most characters a caption shows at once, unless one clause alone is longer. */
const CAPTION_MAX = 26

/** A sentence as captions: its clauses joined while they fit, each piece timed by the spoken clauses it covers. */
function captionPieces(text: string, spokenClauses: Clause[]): { t0: number; t1: number; text: string }[] {
  const parts = text.match(/[^，；：]+[，；：]?/g) ?? [text]
  const t0 = spokenClauses[0].t0
  const t1 = spokenClauses[spokenClauses.length - 1].t1
  const total = parts.reduce((n, p) => n + p.length, 0)
  // the caption may be written differently from what is spoken (0.03 for 零点零三): same commas, same times; else by length
  const own = spokenClauses.length === parts.length
  let before = 0
  const timed = parts.map((p, i) => {
    const a = own ? spokenClauses[i].t0 : t0 + ((t1 - t0) * before) / total
    before += p.length
    return { t0: a, t1: own ? spokenClauses[i].t1 : t0 + ((t1 - t0) * before) / total, text: p }
  })
  const out: { t0: number; t1: number; text: string }[] = []
  // the fewest pieces that fit, filled evenly, so a long sentence doesn't leave a two-character tail
  const goal = Math.min(CAPTION_MAX, Math.ceil(total / Math.ceil(total / CAPTION_MAX)) + 4)
  for (const p of timed) {
    const last = out[out.length - 1]
    if (last && [...(last.text + p.text)].length <= goal) {
      last.text += p.text
      last.t1 = p.t1
    } else out.push({ ...p })
  }
  // a piece stays up until the next one starts: the pause at a comma is reading time
  for (let i = 0; i + 1 < out.length; i++) out[i].t1 = out[i + 1].t0
  return out
}

const r3 = (x: number) => Math.round(x * 1000) / 1000

/** A film whose timing.json has no `draft` flag was voiced: a draft would replace the recording with silence. */
function voiced(dir: string): boolean {
  const p = path.join(dir, "timing.json")
  return existsSync(p) && (JSON.parse(readFileSync(p, "utf8")) as { draft?: boolean }).draft !== true
}

function draft(dir: string) {
  if (voiced(dir)) {
    console.error(`${path.relative(process.cwd(), dir)}: 这段有真配音，不能用草稿覆盖。改了旁白要用 npx jim-learn-films build 重新配音。`)
    process.exit(1)
  }
  const film = JSON.parse(readFileSync(path.join(dir, "film.json"), "utf8")) as Script
  const gap = film.gap ?? 0.45
  let t = film.lead ?? 0.8
  const lines: { id: string; text: string; start: number; end: number }[] = []
  const beats: Record<string, number> = {}
  const captions: { start: number; end: number; text: string }[] = []
  for (const line of film.lines) {
    const { cl, dur } = clauses(line.text)
    const start = t
    if (line.id in beats) throw new Error(`'${line.id}' is used twice: line ids and beat names share one namespace`)
    lines.push({ id: line.id, text: line.text, start: r3(start), end: r3(start + dur) })
    beats[line.id] = r3(start)
    let cursor = 0
    for (const [name, at] of Object.entries(line.beats ?? {})) {
      let bt: number
      if (typeof at === "number") bt = at
      else {
        const idx = line.text.indexOf(at, cursor)
        if (idx < 0) throw new Error(`beat ${name}: '${at}' not found in '${line.text}' after position ${cursor}`)
        cursor = idx + at.length
        bt = timeOf(cl, line.text, idx)
      }
      if (name in beats) throw new Error(`beat '${name}' is used twice: line ids and beat names share one namespace`)
      beats[name] = r3(start + bt)
    }
    // the film is watched without a voice for now, so a caption is what the reader reads:
    // one sentence, and a long sentence cut at its commas into pieces short enough to take in beside the picture
    const shown = (line.caption ?? line.text).match(/[^。！？!?]+[。！？!?]?/g) ?? []
    const sentences: Clause[][] = [[]]
    cl.forEach((c, i) => {
      sentences[sentences.length - 1].push(c)
      if (ENDS.includes(line.text[c.b - 1]) && i < cl.length - 1) sentences.push([])
    })
    const push = (a: number, b: number, text: string) => captions.push({ start: r3(start + a), end: r3(start + b), text: text.trim() })
    if (shown.length === sentences.length) shown.forEach((text, i) => captionPieces(text, sentences[i]).forEach((p) => push(p.t0, p.t1, p.text)))
    else push(cl[0].t0, cl[cl.length - 1].t1, shown.join(""))
    t = start + dur + (line.gapAfter ?? gap)
  }
  const duration = film.lines.length ? t - gap + (film.tail ?? 1.5) : t
  const timing = { draft: true, duration: r3(duration), lines, beats, captions }
  writeFileSync(path.join(dir, "timing.json"), JSON.stringify(timing, null, 1) + "\n")
  // silence as long as the film: 8 kHz mono at 8 kb/s, about 1 KB a second
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "anullsrc=r=8000:cl=mono", "-t", duration.toFixed(3), "-c:a", "libmp3lame", "-b:a", "8k", path.join(dir, "audio.mp3")])
  const m = Math.floor(duration / 60)
  const s = Math.round(duration % 60)
  console.log(`${path.relative(process.cwd(), dir)}: draft ${m}:${String(s).padStart(2, "0")} (${duration.toFixed(1)} s), ${lines.length} lines, ${Object.keys(beats).length} beats, no voice`)
}

const dirs = process.argv.slice(2)
if (!dirs.length) {
  console.error("用法：npm run films:draft src/films/<章>/<课> [更多目录…]")
  process.exit(2)
}
for (const d of dirs) draft(path.resolve(d))
