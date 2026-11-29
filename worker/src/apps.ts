import type { AppEntry, Env } from "./types.ts"

/** A site that signs in through the account center (see [vars.APPS] in wrangler.toml). */
export interface App {
  id: string
  name: string
  origins: string[]
}

/** The account center's own sessions use this app id; no site may take it. */
export const ACCOUNT_APP = "account"
const APP_ID_RE = /^[a-z][a-z0-9-]{1,31}$/

export function originOf(raw: string): string | null {
  try {
    const u = new URL(raw)
    return u.protocol === "https:" || u.protocol === "http:" ? u.origin : null
  } catch {
    return null
  }
}

/** Parses the site registry. Malformed entries are dropped rather than failing every request. */
export function loadApps(raw: Env["APPS"]): Map<string, App> {
  let entries: Record<string, AppEntry> = {}
  if (typeof raw === "string") {
    try {
      entries = JSON.parse(raw) as Record<string, AppEntry>
    } catch {
      entries = {}
    }
  } else if (raw && typeof raw === "object") {
    entries = raw
  }
  const apps = new Map<string, App>()
  for (const [id, entry] of Object.entries(entries)) {
    if (!APP_ID_RE.test(id) || id === ACCOUNT_APP || !entry || typeof entry !== "object") continue
    const origins = (Array.isArray(entry.origins) ? entry.origins : [])
      .map((o) => (typeof o === "string" ? originOf(o) : null))
      .filter((o): o is string => o !== null)
    if (origins.length === 0) continue
    apps.set(id, { id, name: typeof entry.name === "string" && entry.name.trim() ? entry.name.trim() : id, origins })
  }
  return apps
}
