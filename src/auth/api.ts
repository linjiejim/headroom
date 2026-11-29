import type { DoneMap, PendingChanges } from "@/curriculum/progress"

/*
 * Client for Jim's shared account service (worker/, https://account.jimlin.me). Passwords are only typed on
 * the account center; this site sends the visitor there, gets a one-time code back and exchanges it (with
 * its PKCE verifier) for a session of its own. See worker/README.md for the protocol.
 */

export interface PublicUser {
  id: string
  username: string | null
  createdAt: number
}

export interface ProgressPayload {
  done: DoneMap
  updatedAt: number
}

export interface SessionResponse {
  token: string
  user: PublicUser
  progress: ProgressPayload
}

export interface MeResponse {
  user: PublicUser
  app: string
  progress: ProgressPayload
}

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.name = "ApiError"
    this.status = status
  }
}

let accountBaseOverride: string | null = null

/** Tests point the client at an in-memory account service (pass "" to disable). */
export function setAccountBaseForTest(url: string | null) {
  accountBaseOverride = url
}

export function getAccountBase(): string {
  if (accountBaseOverride !== null) return accountBaseOverride.replace(/\/+$/, "")
  const configured = (import.meta.env.VITE_ACCOUNT_BASE as string | undefined)?.trim()
  if (configured) return configured.replace(/\/+$/, "")
  // `npm run dev` talks to `npm run dev:worker`. In tests, and in production builds without
  // VITE_ACCOUNT_BASE, sign-in is off and the site stays local-only.
  if (import.meta.env.DEV && import.meta.env.MODE !== "test") return "http://127.0.0.1:8787"
  return ""
}

/** This site's id in the account service's registry (worker/wrangler.toml [vars.APPS]). */
export function getAppId(): string {
  return (import.meta.env.VITE_ACCOUNT_APP as string | undefined)?.trim() || "ohmwork"
}

export function isSyncEnabled(): boolean {
  return getAccountBase().length > 0
}

async function requestJson<T>(path: string, opts: { method?: string; token?: string; body?: unknown } = {}): Promise<T> {
  const base = getAccountBase()
  if (!base) throw new ApiError(0, "账号服务未配置")
  const headers: Record<string, string> = {}
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`
  if (opts.body !== undefined) headers["Content-Type"] = "application/json"

  let res: Response
  try {
    res = await fetch(`${base}${path}`, {
      method: opts.method ?? "GET",
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    })
  } catch {
    throw new ApiError(0, "无法连接到账号服务，请检查网络后重试")
  }

  let data: unknown = null
  try {
    data = await res.json()
  } catch {
    data = null
  }
  if (!res.ok) {
    const msg =
      data && typeof data === "object" && "error" in data && typeof (data as { error: unknown }).error === "string"
        ? (data as { error: string }).error
        : `请求失败（${res.status}）`
    throw new ApiError(res.status, msg)
  }
  return data as T
}

// ---------------------------------------------------------------- PKCE

function base64Url(bytes: Uint8Array): string {
  let binary = ""
  for (const b of bytes) binary += String.fromCharCode(b)
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
}

export function randomUrlSafe(bytes = 32): string {
  const buf = new Uint8Array(bytes)
  crypto.getRandomValues(buf)
  return base64Url(buf)
}

export async function pkceChallenge(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))
  return base64Url(new Uint8Array(digest))
}

// ---------------------------------------------------------------- account center URLs

export function authorizeUrl(params: { redirectUri: string; state: string; codeChallenge: string }): string {
  const q = new URLSearchParams({
    app: getAppId(),
    redirect_uri: params.redirectUri,
    state: params.state,
    code_challenge: params.codeChallenge,
    code_challenge_method: "S256",
  })
  return `${getAccountBase()}/authorize?${q.toString()}`
}

export function accountCenterUrl(): string {
  return `${getAccountBase()}/`
}

export function accountLogoutUrl(returnTo: string): string {
  return `${getAccountBase()}/logout?${new URLSearchParams({ app: getAppId(), return_to: returnTo }).toString()}`
}

// ---------------------------------------------------------------- site API

export function exchangeCode(code: string, verifier: string, redirectUri: string): Promise<SessionResponse> {
  return requestJson<SessionResponse>("/v1/token", {
    method: "POST",
    body: { app: getAppId(), code, code_verifier: verifier, redirect_uri: redirectUri },
  })
}

export function fetchMe(token: string): Promise<MeResponse> {
  return requestJson<MeResponse>("/v1/me", { token })
}

export function logout(token: string): Promise<{ ok: boolean }> {
  return requestJson<{ ok: boolean }>("/v1/logout", { method: "POST", token })
}

export function mergeProgress(token: string, done: DoneMap): Promise<ProgressPayload> {
  return requestJson<ProgressPayload>("/v1/progress/merge", { method: "POST", token, body: { done } })
}

export function patchProgress(token: string, changes: PendingChanges): Promise<ProgressPayload> {
  return requestJson<ProgressPayload>("/v1/progress", { method: "PATCH", token, body: { changes } })
}
