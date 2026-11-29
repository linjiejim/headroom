import { ACCOUNT_APP, loadApps, originOf, type App } from "./apps.ts"
import { DUMMY_PASSWORD_HASH, hashPassword, pkceChallenge, randomHex, randomToken, sha256Hex, verifyPassword } from "./crypto.ts"
import { continuePage, errorPage, homePage, signInPage, type AuthorizeContext } from "./html.ts"
import {
  toPublicUser,
  type D1DatabaseLike,
  type D1PreparedStatementLike,
  type Env,
  type ProgressDoc,
  type UserRow,
} from "./types.ts"
import { MAX_ITEMS, sanitizeDoneMap, sanitizeProgressChanges, validatePassword, validateUsername } from "./validation.ts"

/*
 * Jim's account service. Two faces:
 *
 * - Account center (HTML, same-origin forms, HttpOnly cookie session, app = "account"). The only place a
 *   password is ever typed. A site sends the visitor to GET /authorize; once signed in (or already signed in:
 *   one click on "continue"), the visitor is sent back to the site with a one-time code in the URL fragment.
 * - Site API (/v1, JSON, CORS for registered origins, Bearer token). The site exchanges the code plus its PKCE
 *   verifier for a session of its own app, then reads and writes that app's progress only.
 *
 * Sites are registered in wrangler.toml [vars.APPS]; see worker/README.md.
 */

const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 30 // 30 days, renewed once half is used
const CODE_TTL_MS = 1000 * 60 // 1 minute
const MAX_BODY_BYTES = 16 * 1024

export interface RequestOptions {
  now?: () => number
}

interface Ctx {
  request: Request
  url: URL
  db: D1DatabaseLike
  apps: Map<string, App>
  now: number
}

// ---------------------------------------------------------------- responses

const HTML_HEADERS: Record<string, string> = {
  "Content-Type": "text/html; charset=utf-8",
  "Cache-Control": "no-store",
  // no script on these pages; inline <style> only
  "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
  "X-Frame-Options": "DENY",
  "X-Content-Type-Options": "nosniff",
  // same-origin, not no-referrer: with no-referrer browsers send `Origin: null` on our own form posts
  "Referrer-Policy": "same-origin",
}

function html(body: string, status = 200, cookies: string[] = []): Response {
  const headers = new Headers(HTML_HEADERS)
  for (const c of cookies) headers.append("Set-Cookie", c)
  return new Response(body, { status, headers })
}

function redirect(location: string, cookies: string[] = []): Response {
  const headers = new Headers({ Location: location, "Cache-Control": "no-store", "Referrer-Policy": "same-origin" })
  for (const c of cookies) headers.append("Set-Cookie", c)
  return new Response(null, { status: 303, headers })
}

function json(data: unknown, status: number, cors: Record<string, string>): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...cors },
  })
}

function corsHeaders(c: Ctx): Record<string, string> {
  const headers: Record<string, string> = {
    Vary: "Origin",
    "Access-Control-Allow-Methods": "GET, POST, PATCH, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Max-Age": "86400",
  }
  const origin = c.request.headers.get("Origin")
  if (origin && [...c.apps.values()].some((a) => a.origins.includes(origin))) {
    headers["Access-Control-Allow-Origin"] = origin
  }
  return headers
}

// ---------------------------------------------------------------- request helpers

function clientIp(request: Request): string {
  return request.headers.get("CF-Connecting-IP") ?? request.headers.get("X-Forwarded-For")?.split(",")[0]?.trim() ?? "local"
}

function isUniqueConstraintError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err)
  return /UNIQUE constraint failed|SQLITE_CONSTRAINT/i.test(msg)
}

async function readText(request: Request): Promise<string | null> {
  const len = Number(request.headers.get("Content-Length") ?? "0")
  if (Number.isFinite(len) && len > MAX_BODY_BYTES) return null
  const text = await request.text()
  return text.length > MAX_BODY_BYTES ? null : text
}

async function readForm(request: Request): Promise<URLSearchParams | null> {
  const text = await readText(request)
  return text === null ? null : new URLSearchParams(text)
}

async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  const text = await readText(request)
  if (text === null) return null
  if (!text) return {}
  try {
    const parsed = JSON.parse(text) as unknown
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null
  } catch {
    return null
  }
}

/** Account center forms only accept posts from their own pages (login CSRF, password-change CSRF). */
function fromOwnPage(c: Ctx): boolean {
  const origin = c.request.headers.get("Origin")
  if (origin) return origin === c.url.origin
  return c.request.headers.get("Sec-Fetch-Site") === "same-origin"
}

async function checkRateLimit(c: Ctx, bucket: string, limit: number, ttlSec: number): Promise<boolean> {
  const resetAt = c.now + ttlSec * 1000
  // expired buckets are dropped as we go, so one row per IP + username does not pile up forever
  const [, upsert] = await c.db.batch<{ count: number }>([
    c.db.prepare("DELETE FROM rate_limits WHERE reset_at <= ?").bind(c.now),
    c.db
      .prepare(
        `INSERT INTO rate_limits (bucket, count, reset_at) VALUES (?, 1, ?)
         ON CONFLICT(bucket) DO UPDATE SET
           count = CASE WHEN reset_at <= ? THEN 1 ELSE count + 1 END,
           reset_at = CASE WHEN reset_at <= ? THEN excluded.reset_at ELSE reset_at END
         RETURNING count`,
      )
      .bind(bucket, resetAt, c.now, c.now),
  ])
  return (upsert?.results[0]?.count ?? 1) <= limit
}

// ---------------------------------------------------------------- sessions

async function createSession(c: Ctx, userId: string, app: string): Promise<string> {
  const token = randomHex(32)
  await c.db.batch([
    c.db.prepare("DELETE FROM sessions WHERE expires_at <= ?").bind(c.now),
    c.db
      .prepare("INSERT INTO sessions (token_hash, user_id, app, created_at, expires_at) VALUES (?, ?, ?, ?, ?)")
      .bind(await sha256Hex(token), userId, app, c.now, c.now + SESSION_TTL_MS),
  ])
  return token
}

interface Session {
  tokenHash: string
  app: string
  expiresAt: number
  user: UserRow
}

async function findSession(c: Ctx, token: string): Promise<Session | null> {
  const tokenHash = await sha256Hex(token)
  const row = await c.db
    .prepare(
      `SELECT s.app, s.expires_at, u.id, u.username, u.password_hash, u.created_at, u.updated_at
       FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.expires_at > ?`,
    )
    .bind(tokenHash, c.now)
    .first<UserRow & { app: string; expires_at: number }>()
  if (!row) return null
  const { app, expires_at, ...user } = row
  return { tokenHash, app, expiresAt: expires_at, user }
}

/** Once half the lifetime is used, start a fresh 30 days: active users never get signed out. */
async function renewIfHalfUsed(c: Ctx, s: Session): Promise<boolean> {
  if (s.expiresAt - c.now >= SESSION_TTL_MS / 2) return false
  await c.db.prepare("UPDATE sessions SET expires_at = ? WHERE token_hash = ?").bind(c.now + SESSION_TTL_MS, s.tokenHash).run()
  return true
}

function cookieName(c: Ctx): string {
  // __Host- needs Secure, which plain-http local dev cannot set
  return c.url.protocol === "https:" ? "__Host-account" : "account_session"
}

function sessionCookie(c: Ctx, token: string, maxAgeMs: number): string {
  const secure = c.url.protocol === "https:" ? "; Secure" : ""
  return `${cookieName(c)}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(maxAgeMs / 1000)}${secure}`
}

function readCookie(c: Ctx): string | null {
  const header = c.request.headers.get("Cookie") ?? ""
  const name = cookieName(c)
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=")
    if (k === name) {
      const value = v.join("=")
      return /^[a-f0-9]{64}$/.test(value) ? value : null
    }
  }
  return null
}

/** The account center's own session, from its cookie. */
async function accountSession(c: Ctx): Promise<{ session: Session; cookies: string[] } | null> {
  const token = readCookie(c)
  if (!token) return null
  const session = await findSession(c, token)
  if (!session || session.app !== ACCOUNT_APP) return null
  const cookies = (await renewIfHalfUsed(c, session)) ? [sessionCookie(c, token, SESSION_TTL_MS)] : []
  return { session, cookies }
}

/** A site's session, from its Bearer token. Account center sessions never work here. */
async function siteSession(c: Ctx): Promise<Session | null> {
  const match = (c.request.headers.get("Authorization") ?? "").match(/^Bearer\s+([a-f0-9]{64})$/)
  if (!match) return null
  const session = await findSession(c, match[1])
  return session && c.apps.has(session.app) ? session : null
}

// ---------------------------------------------------------------- users

async function findUserByName(c: Ctx, usernameLower: string): Promise<UserRow | null> {
  return c.db
    .prepare("SELECT id, username, password_hash, created_at, updated_at FROM users WHERE username_lower = ?")
    .bind(usernameLower)
    .first<UserRow>()
}

type Outcome = { ok: true; user: UserRow } | { ok: false; status: number; error: string }

async function passwordLogin(c: Ctx, form: URLSearchParams): Promise<Outcome> {
  const username = (form.get("username") ?? "").trim()
  const password = form.get("password") ?? ""
  if (!username || !password) return { ok: false, status: 400, error: "请输入用户名和密码" }
  if (!(await checkRateLimit(c, `login:${clientIp(c.request)}:${username.toLowerCase()}`, 10, 300))) {
    return { ok: false, status: 429, error: "登录尝试过于频繁，请 5 分钟后再试" }
  }
  const user = await findUserByName(c, username.toLowerCase())
  if (!user || !user.password_hash) {
    // same PBKDF2 work either way, so a missing username does not stand out by latency
    await verifyPassword(password, DUMMY_PASSWORD_HASH)
    return { ok: false, status: 401, error: "用户名或密码不正确" }
  }
  if (!(await verifyPassword(password, user.password_hash))) {
    return { ok: false, status: 401, error: "用户名或密码不正确" }
  }
  return { ok: true, user }
}

async function registerUser(c: Ctx, form: URLSearchParams): Promise<Outcome> {
  if (!(await checkRateLimit(c, `reg:${clientIp(c.request)}`, 10, 600))) {
    return { ok: false, status: 429, error: "注册过于频繁，请稍后再试" }
  }
  const u = validateUsername(form.get("username"))
  if (!u.ok) return { ok: false, status: 400, error: u.error }
  const p = validatePassword(form.get("password"))
  if (!p.ok) return { ok: false, status: 400, error: p.error }
  if (form.get("confirm") !== p.value) return { ok: false, status: 400, error: "两次输入的密码不一致" }

  const user: UserRow = {
    id: crypto.randomUUID(),
    username: u.display,
    password_hash: await hashPassword(p.value),
    created_at: c.now,
    updated_at: c.now,
  }
  try {
    await c.db
      .prepare(
        "INSERT INTO users (id, username, username_lower, password_hash, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .bind(user.id, user.username, u.key, user.password_hash, c.now, c.now)
      .run()
  } catch (err) {
    if (isUniqueConstraintError(err)) return { ok: false, status: 409, error: "这个用户名已经被注册了" }
    throw err
  }
  return { ok: true, user }
}

// ---------------------------------------------------------------- account center

type Parsed<T> = { ok: true; value: T } | { ok: false; error: string }

/** Validates a site's sign-in request. Anything off is refused with a page, never a redirect. */
function parseAuthorize(c: Ctx, p: URLSearchParams): Parsed<AuthorizeContext> {
  const app = c.apps.get(p.get("app") ?? "")
  if (!app) return { ok: false, error: "这个站点没有登记，不能用账号中心登录。" }
  const redirectUri = p.get("redirect_uri") ?? ""
  let target: URL | null = null
  try {
    target = redirectUri.length <= 512 ? new URL(redirectUri) : null
  } catch {
    target = null
  }
  if (!target || target.hash || !app.origins.includes(originOf(redirectUri) ?? "")) {
    return { ok: false, error: `回跳地址不属于 ${app.name}，已拦下。请回到站点重新点登录。` }
  }
  const state = p.get("state") ?? ""
  const codeChallenge = p.get("code_challenge") ?? ""
  if (
    !/^[A-Za-z0-9_-]{16,128}$/.test(state) ||
    !/^[A-Za-z0-9_-]{43}$/.test(codeChallenge) ||
    p.get("code_challenge_method") !== "S256"
  ) {
    return { ok: false, error: "登录链接不完整，请回到站点重新点登录。" }
  }
  return { ok: true, value: { app, redirectUri, state, codeChallenge } }
}

/** Hands the site a one-time code (in the fragment, so it never reaches a server log or Referer). */
async function sendCodeToSite(c: Ctx, ctx: AuthorizeContext, userId: string, cookies: string[]): Promise<Response> {
  const code = randomToken(32)
  await c.db.batch([
    c.db.prepare("DELETE FROM auth_codes WHERE expires_at <= ?").bind(c.now),
    c.db
      .prepare(
        "INSERT INTO auth_codes (code_hash, user_id, app, redirect_uri, code_challenge, expires_at) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .bind(await sha256Hex(code), userId, ctx.app.id, ctx.redirectUri, ctx.codeChallenge, c.now + CODE_TTL_MS),
  ])
  const target = new URL(ctx.redirectUri)
  target.hash = new URLSearchParams({ acct_code: code, acct_state: ctx.state }).toString()
  return redirect(target.toString(), cookies)
}

async function signInAccountCenter(c: Ctx, userId: string): Promise<string> {
  return sessionCookie(c, await createSession(c, userId, ACCOUNT_APP), SESSION_TTL_MS)
}

async function revokeAccountSession(c: Ctx): Promise<void> {
  const token = readCookie(c)
  if (token) {
    await c.db.prepare("DELETE FROM sessions WHERE token_hash = ? AND app = ?").bind(await sha256Hex(token), ACCOUNT_APP).run()
  }
}

async function handleAccountCenter(c: Ctx, path: string): Promise<Response> {
  const method = c.request.method
  const forbidden = () => html(errorPage("请求来源不对", "这个表单只能从账号中心的页面提交。请刷新页面再试。"), 403)
  const tooLarge = () => html(errorPage("请求过大", "请刷新页面再试。"), 413)

  if (method === "GET" && path === "/") {
    const s = await accountSession(c)
    if (s) return html(homePage({ username: s.session.user.username ?? "" }), 200, s.cookies)
    return html(signInPage({ mode: "login" }))
  }

  if (method === "GET" && path === "/authorize") {
    const parsed = parseAuthorize(c, c.url.searchParams)
    if (!parsed.ok) return html(errorPage("登录链接无效", parsed.error), 400)
    const s = await accountSession(c)
    if (s) return html(continuePage(parsed.value, s.session.user.username ?? ""), 200, s.cookies)
    const mode = c.url.searchParams.get("mode") === "register" ? "register" : "login"
    return html(signInPage({ ctx: parsed.value, mode }))
  }

  if (method === "POST" && path === "/authorize") {
    if (!fromOwnPage(c)) return forbidden()
    const form = await readForm(c.request)
    if (!form) return tooLarge()
    const parsed = parseAuthorize(c, form)
    if (!parsed.ok) return html(errorPage("登录链接无效", parsed.error), 400)
    const ctx = parsed.value
    const action = form.get("action")

    if (action === "continue") {
      const s = await accountSession(c)
      if (!s) return html(signInPage({ ctx, mode: "login", error: "账号中心的登录已过期，请重新登录" }), 401)
      return sendCodeToSite(c, ctx, s.session.user.id, s.cookies)
    }
    if (action === "switch") {
      await revokeAccountSession(c)
      return html(signInPage({ ctx, mode: "login" }), 200, [sessionCookie(c, "", 0)])
    }
    if (action === "login" || action === "register") {
      const result = action === "login" ? await passwordLogin(c, form) : await registerUser(c, form)
      if (!result.ok) {
        const page = signInPage({ ctx, mode: action, error: result.error, username: form.get("username") ?? "" })
        return html(page, result.status)
      }
      await revokeAccountSession(c)
      return sendCodeToSite(c, ctx, result.user.id, [await signInAccountCenter(c, result.user.id)])
    }
    return html(errorPage("登录链接无效", "请回到站点重新点登录。"), 400)
  }

  if (method === "POST" && path === "/login") {
    if (!fromOwnPage(c)) return forbidden()
    const form = await readForm(c.request)
    if (!form) return tooLarge()
    const result = await passwordLogin(c, form)
    if (!result.ok) {
      return html(signInPage({ mode: "login", error: result.error, username: form.get("username") ?? "" }), result.status)
    }
    await revokeAccountSession(c)
    return redirect("/", [await signInAccountCenter(c, result.user.id)])
  }

  if (method === "POST" && path === "/password") {
    if (!fromOwnPage(c)) return forbidden()
    const s = await accountSession(c)
    if (!s) return html(signInPage({ mode: "login", error: "登录已过期，请重新登录" }), 401)
    const form = await readForm(c.request)
    if (!form) return tooLarge()
    const user = s.session.user
    const page = (status: number, opts: { error?: string; notice?: string }) =>
      html(homePage({ username: user.username ?? "", ...opts }), status, s.cookies)

    if (!(await checkRateLimit(c, `pw:${user.id}`, 10, 600))) return page(429, { error: "尝试过于频繁，请稍后再试" })
    const next = validatePassword(form.get("password"))
    if (!next.ok) return page(400, { error: next.error })
    if (form.get("confirm") !== next.value) return page(400, { error: "两次输入的新密码不一致" })
    if (!user.password_hash || !(await verifyPassword(form.get("current") ?? "", user.password_hash))) {
      return page(401, { error: "当前密码不正确" })
    }
    // every other session on every site ends: a password change is often a reaction to a leaked one
    await c.db.batch([
      c.db
        .prepare("UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?")
        .bind(await hashPassword(next.value), c.now, user.id),
      c.db.prepare("DELETE FROM sessions WHERE user_id = ? AND token_hash != ?").bind(user.id, s.session.tokenHash),
    ])
    return page(200, { notice: "密码已更新。其他设备上的登录已失效，需要重新登录。" })
  }

  if (method === "POST" && path === "/logout") {
    if (!fromOwnPage(c)) return forbidden()
    await revokeAccountSession(c)
    return redirect("/", [sessionCookie(c, "", 0)])
  }

  // Sites send the visitor here when they sign out, so the account center does not stay signed in behind them
  // (on a shared computer the next person would otherwise get "continue as ..."). Only returns to a registered
  // origin of the named site; a forged link can at worst sign someone out.
  if (method === "GET" && path === "/logout") {
    await revokeAccountSession(c)
    const app = c.apps.get(c.url.searchParams.get("app") ?? "")
    const returnTo = c.url.searchParams.get("return_to") ?? ""
    if (app && app.origins.includes(originOf(returnTo) ?? "")) return redirect(returnTo, [sessionCookie(c, "", 0)])
    return html(signInPage({ mode: "login", notice: "已退出账号中心" }), 200, [sessionCookie(c, "", 0)])
  }

  return html(errorPage("页面不存在", "地址可能输错了。"), 404)
}

// ---------------------------------------------------------------- site API

async function readProgress(c: Ctx, userId: string, app: string): Promise<ProgressDoc> {
  const res = await c.db
    .prepare("SELECT item_key, completed_at FROM progress WHERE user_id = ? AND app = ?")
    .bind(userId, app)
    .all<{ item_key: string; completed_at: number }>()
  const done: Record<string, number> = {}
  let updatedAt = 0
  for (const r of res.results) {
    done[r.item_key] = r.completed_at
    if (r.completed_at > updatedAt) updatedAt = r.completed_at
  }
  return { done, updatedAt }
}

async function handleApi(c: Ctx, path: string): Promise<Response> {
  const cors = corsHeaders(c)
  const method = c.request.method
  if (method === "OPTIONS") return new Response(null, { status: 204, headers: cors })

  // ---------- exchange a sign-in code for a site session ----------
  if (method === "POST" && path === "/v1/token") {
    const body = await readJson(c.request)
    if (!body) return json({ error: "请求格式不正确" }, 400, cors)
    const app = c.apps.get(typeof body.app === "string" ? body.app : "")
    if (!app) return json({ error: "这个站点没有登记" }, 400, cors)
    const origin = c.request.headers.get("Origin")
    if (origin && !app.origins.includes(origin)) return json({ error: "请求来源不属于这个站点" }, 403, cors)

    const code = typeof body.code === "string" ? body.code : ""
    const verifier = typeof body.code_verifier === "string" ? body.code_verifier : ""
    const redirectUri = typeof body.redirect_uri === "string" ? body.redirect_uri : ""
    const invalid = () => json({ error: "登录凭证无效或已过期，请重新登录" }, 400, cors)
    if (!/^[A-Za-z0-9_-]{43}$/.test(code) || !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) return invalid()

    // consumed whatever happens next: a code that leaked cannot be retried
    const row = await c.db
      .prepare("DELETE FROM auth_codes WHERE code_hash = ? AND expires_at > ? RETURNING user_id, app, redirect_uri, code_challenge")
      .bind(await sha256Hex(code), c.now)
      .first<{ user_id: string; app: string; redirect_uri: string; code_challenge: string }>()
    if (!row || row.app !== app.id || row.redirect_uri !== redirectUri || row.code_challenge !== (await pkceChallenge(verifier))) {
      return invalid()
    }

    const user = await c.db
      .prepare("SELECT id, username, password_hash, created_at, updated_at FROM users WHERE id = ?")
      .bind(row.user_id)
      .first<UserRow>()
    if (!user) return invalid()
    const token = await createSession(c, user.id, app.id)
    return json({ token, user: toPublicUser(user), progress: await readProgress(c, user.id, app.id) }, 200, cors)
  }

  const s = await siteSession(c)
  if (!s) return json({ error: "未登录或登录已过期" }, 401, cors)

  if (method === "GET" && path === "/v1/me") {
    await renewIfHalfUsed(c, s)
    return json({ user: toPublicUser(s.user), app: s.app, progress: await readProgress(c, s.user.id, s.app) }, 200, cors)
  }

  if (method === "POST" && path === "/v1/logout") {
    await c.db.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(s.tokenHash).run()
    return json({ ok: true }, 200, cors)
  }

  if (method === "GET" && path === "/v1/progress") {
    return json(await readProgress(c, s.user.id, s.app), 200, cors)
  }

  // ---------- union merge: a device's guest progress, on first sign-in ----------
  if (method === "POST" && path === "/v1/progress/merge") {
    const body = await readJson(c.request)
    if (!body) return json({ error: "请求格式不正确" }, 400, cors)
    const incoming = sanitizeDoneMap(body.done, c.now)
    const current = await readProgress(c, s.user.id, s.app)
    let count = Object.keys(current.done).length
    const stmts: D1PreparedStatementLike[] = []
    for (const [k, v] of Object.entries(incoming)) {
      if (!(k in current.done)) {
        if (count >= MAX_ITEMS) break
        count++
        stmts.push(
          c.db
            .prepare(
              `INSERT INTO progress (user_id, app, item_key, completed_at) VALUES (?, ?, ?, ?)
               ON CONFLICT(user_id, app, item_key) DO UPDATE SET completed_at = MIN(completed_at, excluded.completed_at)`,
            )
            .bind(s.user.id, s.app, k, v),
        )
      } else if (v < current.done[k]) {
        stmts.push(
          c.db
            .prepare("UPDATE progress SET completed_at = ? WHERE user_id = ? AND app = ? AND item_key = ? AND completed_at > ?")
            .bind(v, s.user.id, s.app, k, v),
        )
      }
    }
    if (stmts.length === 0) return json(current, 200, cors)
    await c.db.batch(stmts)
    return json(await readProgress(c, s.user.id, s.app), 200, cors)
  }

  // ---------- explicit changes: set or clear individual items ----------
  if (method === "PATCH" && path === "/v1/progress") {
    const body = await readJson(c.request)
    const changes = body ? sanitizeProgressChanges(body.changes, c.now) : null
    if (!changes) return json({ error: "缺少有效的进度变更" }, 400, cors)
    const current = await readProgress(c, s.user.id, s.app)
    let count = Object.keys(current.done).length
    const stmts: D1PreparedStatementLike[] = []
    for (const [k, v] of Object.entries(changes)) {
      if (v === null) {
        if (k in current.done) {
          count--
          stmts.push(
            c.db.prepare("DELETE FROM progress WHERE user_id = ? AND app = ? AND item_key = ?").bind(s.user.id, s.app, k),
          )
        }
      } else if (current.done[k] !== v) {
        if (!(k in current.done)) {
          if (count >= MAX_ITEMS) continue
          count++
        }
        stmts.push(
          c.db
            .prepare(
              `INSERT INTO progress (user_id, app, item_key, completed_at) VALUES (?, ?, ?, ?)
               ON CONFLICT(user_id, app, item_key) DO UPDATE SET completed_at = excluded.completed_at`,
            )
            .bind(s.user.id, s.app, k, v),
        )
      }
    }
    if (stmts.length === 0) return json(current, 200, cors)
    await c.db.batch(stmts)
    return json(await readProgress(c, s.user.id, s.app), 200, cors)
  }

  return json({ error: "Not Found" }, 404, cors)
}

// ---------------------------------------------------------------- entry

export async function handleRequest(request: Request, env: Env, opts: RequestOptions = {}): Promise<Response> {
  const url = new URL(request.url)
  const c: Ctx = {
    request,
    url,
    db: env.DB,
    apps: loadApps(env.APPS),
    now: (opts.now ?? Date.now)(),
  }
  const path = url.pathname.replace(/\/+$/, "") || "/"
  if (path === "/health") return json({ ok: true }, 200, corsHeaders(c))
  if (path === "/v1" || path.startsWith("/v1/")) return handleApi(c, path)
  return handleAccountCenter(c, path)
}
