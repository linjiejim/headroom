/**
 * Shardwork's sign-in and progress sync against the real account service (worker/, in-memory SQLite):
 * login button and lesson prompt, the round trip to the account center, guest progress merge, sync,
 * refusing return codes this tab did not ask for, sign-out.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { MemoryRouter, Route, Routes } from "react-router-dom"
import { TooltipProvider } from "@/components/ui/tooltip"
import { Toaster } from "@/components/ui/toast"
import { setAccountBaseForTest } from "@/auth/api"
import { resetAuthForTest, setExternalNavigatorForTest } from "@/auth/store"
import { setLessonDone } from "@/curriculum/progress"
import { LessonPage } from "@/site/LessonPage"
import { Shell } from "@/site/Shell"
import { createSqliteD1 } from "../../worker/sqlite-d1.mjs"
import { handleRequest } from "../../worker/src/app"
import { pkceChallenge, randomToken } from "../../worker/src/crypto"
import type { Env } from "../../worker/src/types"

const ACCOUNT = "https://account.test"
const closers: (() => void)[] = []
/** Requests to the account service still running; teardown waits for them (see afterEach). */
let inFlight = 0

function installAccountService(opts: { patchDelayMs?: number } = {}) {
  const { db, close } = createSqliteD1(":memory:")
  closers.push(close)
  const env: Env = { DB: db, APPS: { shardwork: { name: "Shardwork", origins: [window.location.origin] } } }

  // paths listed here fail like a dropped connection; PATCH can be slowed down so requests would overlap
  const offline = new Set<string>()
  const patches = { inFlight: 0, maxInFlight: 0 }
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    inFlight++
    try {
      const req = new Request(input, init)
      // what the browser adds to a cross-origin fetch
      req.headers.set("Origin", window.location.origin)
      if (offline.has(new URL(req.url).pathname)) throw new TypeError("Failed to fetch")
      if (req.method !== "PATCH") return await handleRequest(req, env)
      patches.inFlight++
      patches.maxInFlight = Math.max(patches.maxInFlight, patches.inFlight)
      try {
        if (opts.patchDelayMs) await new Promise((r) => setTimeout(r, opts.patchDelayMs))
        return await handleRequest(req, env)
      } finally {
        patches.inFlight--
      }
    } finally {
      inFlight--
    }
  })
  vi.stubGlobal("fetch", fetchMock)
  setAccountBaseForTest(ACCOUNT)

  // full-page navigations to the account center are captured instead of performed
  const navigations: string[] = []
  setExternalNavigatorForTest((url) => navigations.push(url))

  /** What the visitor does on the account center page for this sign-in request; returns where it sends them. */
  const accountCenter = async (authorizeUrl: string, form: Record<string, string>) => {
    const q = new URL(authorizeUrl).searchParams
    const fields = Object.fromEntries(
      ["app", "redirect_uri", "state", "code_challenge", "code_challenge_method"].map((k) => [k, q.get(k) ?? ""]),
    )
    const res = await handleRequest(
      new Request(`${ACCOUNT}/authorize`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", Origin: ACCOUNT },
        body: new URLSearchParams({ ...fields, ...form }).toString(),
      }),
      env,
    )
    expect(res.status).toBe(303)
    return new URL(res.headers.get("Location")!)
  }

  /** A token for this site without going through the UI (for tests about what happens after sign-in). */
  const issueToken = async (username: string) => {
    const verifier = randomToken(32)
    const redirectUri = `${window.location.origin}/`
    const authorize = `${ACCOUNT}/authorize?${new URLSearchParams({
      app: "shardwork",
      redirect_uri: redirectUri,
      state: randomToken(16),
      code_challenge: await pkceChallenge(verifier),
      code_challenge_method: "S256",
    })}`
    const back = await accountCenter(authorize, { action: "register", username, password: "pass123456", confirm: "pass123456" })
    const code = new URLSearchParams(back.hash.slice(1)).get("acct_code")!
    const res = await handleRequest(
      new Request(`${ACCOUNT}/v1/token`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: window.location.origin },
        body: JSON.stringify({ app: "shardwork", code, code_verifier: verifier, redirect_uri: redirectUri }),
      }),
      env,
    )
    return { ...((await res.json()) as { token: string; user: unknown }), back }
  }

  const serverDone = async (username: string) => {
    const r = await db
      .prepare(
        `SELECT p.item_key FROM progress p JOIN users u ON u.id = p.user_id
         WHERE u.username_lower = ? AND p.app = 'shardwork' ORDER BY p.item_key`,
      )
      .bind(username)
      .all<{ item_key: string }>()
    return r.results.map((x) => x.item_key)
  }

  return { db, env, offline, patches, navigations, accountCenter, issueToken, serverDone }
}

function renderApp(initialUrl = "/learn/queueing/utilization") {
  return render(
    <TooltipProvider>
      <MemoryRouter initialEntries={[initialUrl]}>
        <Routes>
          <Route element={<Shell />}>
            <Route index element={<div>home</div>} />
            <Route path="learn/:chapterId/:lessonSlug" element={<LessonPage />} />
          </Route>
        </Routes>
      </MemoryRouter>
      <Toaster />
    </TooltipProvider>,
  )
}

/** The browser coming back to a URL (same localStorage and sessionStorage, fresh app state). */
function loadPage(url: URL | string, route = "/learn/queueing/utilization") {
  const u = new URL(url, window.location.origin)
  window.history.replaceState(null, "", `${u.pathname}${u.search}${u.hash}`)
  cleanup()
  resetAuthForTest()
  return renderApp(route)
}

const localDone = () => Object.keys(JSON.parse(localStorage.getItem("shardwork:done") ?? "{}")).sort()

function signInBrowserAs(acc: { token: string; user: unknown }) {
  localStorage.setItem("shardwork:token", acc.token)
  localStorage.setItem("shardwork:user", JSON.stringify(acc.user))
}

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  window.history.replaceState(null, "", "/")
  setAccountBaseForTest(null)
  setExternalNavigatorForTest(null)
  resetAuthForTest()
})

afterEach(async () => {
  // A test may end while a request it started is still running (e.g. /v1/me after the cached user already
  // shows). Let it finish against this test's service: torn down first, it would fail and its late result
  // would land in the next test's freshly reset store.
  await waitFor(() => expect(inFlight).toBe(0))
  await new Promise((r) => setTimeout(r, 0))
  cleanup()
  vi.unstubAllGlobals()
  setAccountBaseForTest(null)
  setExternalNavigatorForTest(null)
  resetAuthForTest()
  while (closers.length > 0) closers.pop()?.()
})

describe("optional sign-in & cloud sync", () => {
  it("stays completely hidden when the account service is unconfigured", async () => {
    renderApp("/learn/queueing/utilization")
    expect(screen.queryByRole("button", { name: "登录同步进度" })).toBeNull()
    expect(screen.queryByText("后可以保存学习进度")).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "完成本课" }))
    expect(screen.queryByText("后可以保存学习进度")).toBeNull()
  })

  it("ends each lesson with one quiet line for guests, and nothing pops up on completion", async () => {
    const svc = installAccountService()
    renderApp("/learn/queueing/utilization")

    // there from the start, the same before and after 完成本课; no dialog, nothing to dismiss
    const line = (await screen.findByText("后可以保存学习进度")).closest("p")!
    expect(line.textContent).toBe("登录后可以保存学习进度")
    fireEvent.click(screen.getByRole("button", { name: "完成本课" }))
    expect(screen.queryByRole("dialog")).toBeNull()
    expect(screen.queryByRole("button", { name: "不再提示" })).toBeNull()
    expect(screen.getByText("后可以保存学习进度")).toBeTruthy()

    // its 登录 goes to the account center
    fireEvent.click(within(line).getByRole("button", { name: "登录" }))
    await waitFor(() => expect(svc.navigations).toHaveLength(1))
    expect(svc.navigations[0]).toContain(`${ACCOUNT}/authorize?`)

    // signed in, the line is gone
    signInBrowserAs(await svc.issueToken("reader"))
    loadPage("/learn/queueing/utilization")
    await waitFor(() => expect(screen.getByRole("button", { name: "reader" })).toBeTruthy())
    expect(screen.queryByText("后可以保存学习进度")).toBeNull()
  })

  it("signs in through the account center, merges this device's guest progress, and syncs toggles", async () => {
    const svc = installAccountService()
    setLessonDone("request-life/anatomy", true)
    renderApp("/learn/queueing/utilization")

    // the site never shows a password field: it hands over to the account center
    fireEvent.click(await screen.findByRole("button", { name: "登录同步进度" }))
    await waitFor(() => expect(svc.navigations).toHaveLength(1))
    const authorize = new URL(svc.navigations[0])
    expect(`${authorize.origin}${authorize.pathname}`).toBe(`${ACCOUNT}/authorize`)
    expect(authorize.searchParams.get("app")).toBe("shardwork")
    expect(authorize.searchParams.get("redirect_uri")).toBe(`${window.location.origin}/`)
    expect(authorize.searchParams.get("code_challenge_method")).toBe("S256")
    expect(document.querySelector('input[type="password"]')).toBeNull()

    const back = await svc.accountCenter(svc.navigations[0], {
      action: "register",
      username: "alice_ee",
      password: "pass123456",
      confirm: "pass123456",
    })
    loadPage(back)

    await waitFor(() => expect(screen.getByRole("button", { name: "alice_ee" })).toBeTruthy())
    expect(window.location.hash).toBe("")
    await waitFor(async () => expect(await svc.serverDone("alice_ee")).toEqual(["request-life/anatomy"]))

    fireEvent.click(screen.getByRole("button", { name: "完成本课" }))
    await waitFor(async () => expect(await svc.serverDone("alice_ee")).toContain("queueing/utilization"))
    fireEvent.click(screen.getByRole("button", { name: "标记为未学" }))
    await waitFor(async () => expect(await svc.serverDone("alice_ee")).not.toContain("queueing/utilization"))
  })

  it("drops a return code this tab did not ask for, so nobody can sign this browser into their account", async () => {
    const svc = installAccountService()
    // someone else's valid code, e.g. sent in a link
    const { back } = await svc.issueToken("attacker")
    const exchanges = () => vi.mocked(fetch).mock.calls.filter(([u]) => String(u).endsWith("/v1/token")).length

    loadPage(back)
    await screen.findByText("这个登录链接已失效，请重新登录")
    expect(window.location.hash).toBe("")
    expect(screen.getByRole("button", { name: "登录同步进度" })).toBeTruthy()
    expect(exchanges()).toBe(0)

    // same with a sign-in pending in this tab but a different state
    fireEvent.click(screen.getByRole("button", { name: "登录同步进度" }))
    await waitFor(() => expect(svc.navigations).toHaveLength(1))
    loadPage(back)
    await waitFor(() => expect(screen.getAllByText("这个登录链接已失效，请重新登录").length).toBeGreaterThan(0))
    // refused in the browser, before the server's PKCE check would also refuse it
    expect(exchanges()).toBe(0)
    expect(localStorage.getItem("shardwork:token")).toBeNull()
  })

  it("keeps guest progress when the first merge fails, and uploads it on the next load", async () => {
    const svc = installAccountService()
    setLessonDone("request-life/anatomy", true)
    setLessonDone("request-life/latency-numbers", true)
    renderApp("/learn/queueing/utilization")

    fireEvent.click(await screen.findByRole("button", { name: "登录同步进度" }))
    await waitFor(() => expect(svc.navigations).toHaveLength(1))
    const back = await svc.accountCenter(svc.navigations[0], {
      action: "register",
      username: "flaky_net",
      password: "pass123456",
      confirm: "pass123456",
    })

    // back from the account center, the connection drops before the local progress is merged
    svc.offline.add("/v1/progress/merge")
    loadPage(back)
    await waitFor(() => expect(screen.getByRole("button", { name: /flaky_net/ })).toBeTruthy())
    await screen.findByText("已登录，本地进度稍后自动上传")
    expect(await svc.serverDone("flaky_net")).toEqual([])
    expect(localDone()).toEqual(["request-life/anatomy", "request-life/latency-numbers"])

    // next visit, connection back: the queued lessons go up instead of being overwritten by the empty server copy
    svc.offline.clear()
    loadPage("/learn/queueing/utilization")
    await waitFor(async () =>
      expect(await svc.serverDone("flaky_net")).toEqual(["request-life/anatomy", "request-life/latency-numbers"]),
    )
    expect(localDone()).toEqual(["request-life/anatomy", "request-life/latency-numbers"])
    expect(localStorage.getItem("shardwork:progress-pending")).toBeNull()
  })

  it("sends one progress update at a time and ends with the server matching the last click", async () => {
    const svc = installAccountService({ patchDelayMs: 40 })
    signInBrowserAs(await svc.issueToken("fast_clicker"))
    renderApp("/learn/queueing/utilization")
    await waitFor(() => expect(screen.getByRole("button", { name: "fast_clicker" })).toBeTruthy())

    // done, undone, done, undone, done: each click lands while the previous update is still on the wire
    for (let i = 0; i < 5; i++) {
      act(() => setLessonDone("queueing/utilization", i % 2 === 0))
      await new Promise((r) => setTimeout(r, 15))
    }
    await waitFor(() => expect(localStorage.getItem("shardwork:progress-pending")).toBeNull(), { timeout: 2000 })
    expect(svc.patches.maxInFlight).toBe(1)
    expect(await svc.serverDone("fast_clicker")).toEqual(["queueing/utilization"])
    expect(localDone()).toEqual(["queueing/utilization"])
  })

  it("signs out here and passes through the account center to sign out there too", async () => {
    const svc = installAccountService()
    const acc = await svc.issueToken("leaving")
    signInBrowserAs(acc)
    renderApp("/learn/queueing/utilization")

    fireEvent.click(await screen.findByRole("button", { name: "leaving" }))
    const dialog = await screen.findByRole("dialog")
    expect(within(dialog).getByRole("link", { name: /账号中心/ }).getAttribute("href")).toBe(`${ACCOUNT}/`)
    fireEvent.click(within(dialog).getByRole("button", { name: "退出登录" }))

    await waitFor(() => expect(svc.navigations).toHaveLength(1))
    const out = new URL(svc.navigations[0])
    expect(`${out.origin}${out.pathname}`).toBe(`${ACCOUNT}/logout`)
    expect(out.searchParams.get("app")).toBe("shardwork")
    expect(out.searchParams.get("return_to")).toBe(window.location.href)
    expect(localStorage.getItem("shardwork:token")).toBeNull()
    // the site token is revoked on the server
    const me = await handleRequest(new Request(`${ACCOUNT}/v1/me`, { headers: { Authorization: `Bearer ${acc.token}` } }), svc.env)
    expect(me.status).toBe(401)
  })

  it("leaves normal section anchors alone", async () => {
    installAccountService()
    window.history.replaceState(null, "", "/#section-ohm")
    renderApp("/")
    await waitFor(() => expect(screen.getByRole("button", { name: "登录同步进度" })).toBeTruthy())
    expect(window.location.hash).toBe("#section-ohm")
  })
})
