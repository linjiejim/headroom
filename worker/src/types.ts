/**
 * Minimal subset of Cloudflare D1Database used by this worker.
 * Kept self-contained so tests and local Node SQLite servers need no runtime deps.
 */
export interface D1Meta {
  changes?: number
}

export interface D1Result<T = Record<string, unknown>> {
  results: T[]
  success: boolean
  meta: D1Meta
}

export interface D1PreparedStatementLike {
  bind(...values: unknown[]): D1PreparedStatementLike
  first<T = Record<string, unknown>>(): Promise<T | null>
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>
  run(): Promise<D1Result<never>>
}

export interface D1DatabaseLike {
  prepare(query: string): D1PreparedStatementLike
  batch<T = Record<string, unknown>>(statements: D1PreparedStatementLike[]): Promise<D1Result<T>[]>
}

/** One site that signs in through the account center. */
export interface AppEntry {
  /** Shown on the account center pages, e.g. "Ohmwork". */
  name: string
  /** Origins allowed to receive sign-in codes and call /v1 for this site. */
  origins: string[]
}

export interface Env {
  DB: D1DatabaseLike
  /** Site registry, keyed by app id. A JSON object from wrangler.toml [vars.APPS], or a JSON string. */
  APPS?: string | Record<string, AppEntry>
}

export interface UserRow {
  id: string
  username: string | null
  password_hash: string | null
  created_at: number
  updated_at: number
}

export interface PublicUser {
  id: string
  username: string | null
  createdAt: number
}

export interface ProgressDoc {
  done: Record<string, number>
  updatedAt: number
}

export function toPublicUser(row: UserRow): PublicUser {
  return { id: row.id, username: row.username, createdAt: row.created_at }
}
