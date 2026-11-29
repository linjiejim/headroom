/*
 * Which lessons in curriculum.ts have their text yet. Vite resolves the glob when it builds: only the file
 * names end up here, no lesson is loaded. A lesson without its .mdx is listed as「编写中」, kept out of
 * "continue learning", and its page is kept out of search (vite.config.ts does the same check on disk).
 */
const files = import.meta.glob("/src/content/*/*.mdx")

export const WRITTEN: ReadonlySet<string> = new Set(Object.keys(files).map((p) => p.slice("/src/content/".length, -".mdx".length)))

export const isWritten = (key: string) => WRITTEN.has(key)
