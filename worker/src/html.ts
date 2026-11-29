import type { App } from "./apps.ts"

/**
 * Account center pages: plain server-rendered HTML, no script. Every value that came from a request or the
 * database goes through esc().
 */

export function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
}

/** A validated sign-in request from a site (GET /authorize query or the hidden fields of its forms). */
export interface AuthorizeContext {
  app: App
  redirectUri: string
  state: string
  codeChallenge: string
}

export function authorizeQuery(ctx: AuthorizeContext, extra: Record<string, string> = {}): string {
  return new URLSearchParams({
    app: ctx.app.id,
    redirect_uri: ctx.redirectUri,
    state: ctx.state,
    code_challenge: ctx.codeChallenge,
    code_challenge_method: "S256",
    ...extra,
  }).toString()
}

const CSS = `
:root{color-scheme:light dark;--fg:#1f1f1f;--muted:#6b6b6b;--border:#e3e3e3;--bg:#fff;--sunken:#f7f7f5;--accent:#191919;--on-accent:#fff;--danger:#c4302b;--ok:#2f7d4f}
@media (prefers-color-scheme:dark){:root{--fg:#ececec;--muted:#a0a0a0;--border:#363636;--bg:#191919;--sunken:#232323;--accent:#ececec;--on-accent:#191919;--danger:#ff7a70;--ok:#6fcf97}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif}
main{max-width:380px;margin:10vh auto 48px;padding:0 20px}
.brand{font-size:13px;color:var(--muted);margin:0 0 20px}
h1{font-size:22px;line-height:1.3;margin:0 0 6px}
h2{font-size:15px;margin:32px 0 4px}
p{margin:0 0 16px;color:var(--muted)}
p strong{color:var(--fg)}
label{display:block;font-size:13px;font-weight:500;margin:14px 0 6px}
input{width:100%;height:40px;padding:0 10px;border:1px solid var(--border);border-radius:6px;background:var(--bg);color:var(--fg);font:inherit}
input:focus{outline:2px solid var(--accent);outline-offset:-1px}
.hint{font-size:12px;color:var(--muted);margin:4px 0 0}
button{width:100%;height:40px;margin-top:20px;border:0;border-radius:6px;background:var(--accent);color:var(--on-accent);font:inherit;font-weight:500;cursor:pointer}
button.secondary{background:transparent;color:var(--fg);border:1px solid var(--border);margin-top:10px}
.alert{padding:10px 12px;border-radius:6px;font-size:14px;margin:0 0 12px;background:var(--sunken)}
.alert.error{color:var(--danger)}
.alert.ok{color:var(--ok)}
.links{display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px 16px;margin-top:20px;font-size:13px}
a{color:var(--fg);text-underline-offset:3px}
.note{font-size:12px;color:var(--muted);margin:12px 0 0}
`

function layout(title: string, body: string): string {
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">
<title>${esc(title)} · 账号中心</title>
<style>${CSS}</style>
</head>
<body><main>
<p class="brand">账号中心</p>
${body}
</main></body>
</html>`
}

function alerts(opts: { error?: string; notice?: string }): string {
  return (
    (opts.error ? `<p class="alert error" role="alert">${esc(opts.error)}</p>` : "") +
    (opts.notice ? `<p class="alert ok" role="status">${esc(opts.notice)}</p>` : "")
  )
}

function hiddenFields(ctx: AuthorizeContext): string {
  const fields: Record<string, string> = {
    app: ctx.app.id,
    redirect_uri: ctx.redirectUri,
    state: ctx.state,
    code_challenge: ctx.codeChallenge,
    code_challenge_method: "S256",
  }
  return Object.entries(fields)
    .map(([k, v]) => `<input type="hidden" name="${k}" value="${esc(v)}">`)
    .join("")
}

function backLink(ctx: AuthorizeContext): string {
  return `<a href="${esc(ctx.redirectUri)}">返回 ${esc(ctx.app.name)}</a>`
}

export function signInPage(opts: {
  ctx?: AuthorizeContext
  mode: "login" | "register"
  error?: string
  notice?: string
  username?: string
}): string {
  const { ctx, mode } = opts
  const username = esc(opts.username ?? "")
  const register = mode === "register" && ctx
  const title = register ? "注册" : "登录"
  const lead = ctx
    ? `${register ? "注册" : "登录"}后，<strong>${esc(ctx.app.name)}</strong> 的学习进度会保存在账号里，换设备或清缓存也不会丢。`
    : "登录后可以修改密码。"
  const form = `<form method="post" action="${ctx ? "/authorize" : "/login"}">
${ctx ? hiddenFields(ctx) : ""}<input type="hidden" name="action" value="${register ? "register" : "login"}">
<label for="username">用户名</label>
<input id="username" name="username" autocomplete="username" autocapitalize="none" spellcheck="false" required maxlength="24" value="${username}">
${register ? `<p class="hint">3–24 位字母、数字、下划线或连字符</p>` : ""}
<label for="password">密码</label>
<input id="password" name="password" type="password" autocomplete="${register ? "new-password" : "current-password"}" required maxlength="128">
${
  register
    ? `<p class="hint">至少 8 位</p>
<label for="confirm">确认密码</label>
<input id="confirm" name="confirm" type="password" autocomplete="new-password" required maxlength="128">
<p class="note">账号不绑定邮箱，忘记密码无法找回，建议让浏览器或密码管理器记住它。</p>`
    : ""
}
<button type="submit">${register ? "创建账号" : "登录"}</button>
</form>`
  const links = ctx
    ? `<div class="links">${
        register
          ? `<a href="/authorize?${esc(authorizeQuery(ctx))}">已有账号？登录</a>`
          : `<a href="/authorize?${esc(authorizeQuery(ctx, { mode: "register" }))}">没有账号？注册</a>`
      }${backLink(ctx)}</div>`
    : `<p class="note">还没有账号？在课程页面点「登录同步进度」就能注册。</p>`
  return layout(title, `<h1>${title}</h1>\n<p>${lead}</p>\n${alerts(opts)}${form}\n${links}`)
}

export function continuePage(ctx: AuthorizeContext, username: string): string {
  const name = esc(username)
  return layout(
    `继续使用 ${ctx.app.name}`,
    `<h1>继续使用 ${esc(ctx.app.name)}</h1>
<p>账号中心已登录：<strong>${name}</strong></p>
<form method="post" action="/authorize">${hiddenFields(ctx)}<input type="hidden" name="action" value="continue">
<button type="submit">以 ${name} 继续</button></form>
<form method="post" action="/authorize">${hiddenFields(ctx)}<input type="hidden" name="action" value="switch">
<button type="submit" class="secondary">换个账号</button></form>
<div class="links">${backLink(ctx)}</div>`,
  )
}

export function homePage(opts: { username: string; error?: string; notice?: string }): string {
  return layout(
    "账号中心",
    `<h1>账号中心</h1>
<p>当前账号：<strong>${esc(opts.username)}</strong></p>
${alerts(opts)}<h2>修改密码</h2>
<form method="post" action="/password">
<input type="text" name="username" value="${esc(opts.username)}" autocomplete="username" hidden>
<label for="current">当前密码</label>
<input id="current" name="current" type="password" autocomplete="current-password" required maxlength="128">
<label for="password">新密码</label>
<input id="password" name="password" type="password" autocomplete="new-password" required maxlength="128">
<p class="hint">至少 8 位</p>
<label for="confirm">确认新密码</label>
<input id="confirm" name="confirm" type="password" autocomplete="new-password" required maxlength="128">
<button type="submit">更新密码</button>
<p class="note">更新后，其他设备上的登录都会失效，需要重新登录。</p>
</form>
<h2>退出</h2>
<form method="post" action="/logout"><button type="submit" class="secondary">退出账号中心</button></form>`,
  )
}

export function errorPage(title: string, message: string): string {
  return layout(title, `<h1>${esc(title)}</h1>\n<p>${esc(message)}</p>`)
}
