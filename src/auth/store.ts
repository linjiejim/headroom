import * as React from "react"
import { notify } from "@/components/ui/toast"
import { SITE } from "@/site/site.config"
import {
  onLocalProgressChange,
  readDoneSnapshot,
  readPendingChanges,
  readProgressOwner,
  replaceProgress,
  writePendingChanges,
  type PendingChanges,
} from "@/curriculum/progress"
import {
  accountLogoutUrl,
  ApiError,
  authorizeUrl,
  exchangeCode,
  fetchMe,
  isSyncEnabled,
  logout,
  mergeProgress,
  patchProgress,
  pkceChallenge,
  randomUrlSafe,
  type ProgressPayload,
  type PublicUser,
} from "./api"

/*
 * Optional sign-in through Jim's shared account center, and progress sync for this site.
 * Signing in leaves the page for the account center and comes back with #acct_code; see startLogin and initAuth.
 */

const TOKEN_KEY = `${SITE.storageKey}:token`
const USER_KEY = `${SITE.storageKey}:user`
/** sessionStorage: survives the round trip to the account center in this tab, and nowhere else. */
const PENDING_LOGIN_KEY = `${SITE.storageKey}:pending-login`
const PENDING_LOGIN_TTL_MS = 1000 * 60 * 15

export type AuthStatus = "disabled" | "loading" | "guest" | "authenticated"
export type SyncState = "idle" | "syncing" | "synced" | "offline"

export interface AuthState {
  status: AuthStatus
  user: PublicUser | null
  syncState: SyncState
  dialog: "none" | "account"
}

const initialState = (): AuthState => ({
  status: isSyncEnabled() ? "loading" : "disabled",
  user: null,
  syncState: "idle",
  dialog: "none",
})

let state: AuthState = initialState()
const listeners = new Set<() => void>()
let initialized = false
let teardownListeners: (() => void) | null = null

function emit(patch: Partial<AuthState>) {
  state = { ...state, ...patch }
  listeners.forEach((l) => l())
}

function readToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY)
  } catch {
    return null
  }
}

function writeSession(token: string | null, user: PublicUser | null) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token)
    else localStorage.removeItem(TOKEN_KEY)
    if (user) localStorage.setItem(USER_KEY, JSON.stringify(user))
    else localStorage.removeItem(USER_KEY)
  } catch {
    // ignore storage errors
  }
}

function readCachedUser(): PublicUser | null {
  try {
    const raw = localStorage.getItem(USER_KEY)
    return raw ? (JSON.parse(raw) as PublicUser) : null
  } catch {
    return null
  }
}

export function displayName(user: PublicUser): string {
  return user.username || "学习者"
}

// ---------------------------------------------------------------- the round trip to the account center

interface PendingLogin {
  state: string
  verifier: string
  redirectUri: string
  createdAt: number
}

/** Reads and forgets the sign-in this tab started; a code is only ever exchanged once. */
function takePendingLogin(): PendingLogin | null {
  try {
    const raw = sessionStorage.getItem(PENDING_LOGIN_KEY)
    sessionStorage.removeItem(PENDING_LOGIN_KEY)
    if (!raw) return null
    const p = JSON.parse(raw) as PendingLogin
    return Date.now() - p.createdAt < PENDING_LOGIN_TTL_MS ? p : null
  } catch {
    return null
  }
}

/** Only the account center's return hash; section anchors (#heading) stay untouched. */
function parseReturnHash(hash: string): { code: string; state: string } | null {
  const raw = hash.startsWith("#") ? hash.slice(1) : hash
  if (!raw.includes("acct_code=")) return null
  const params = new URLSearchParams(raw)
  const code = params.get("acct_code")
  const returnedState = params.get("acct_state")
  return code && returnedState ? { code, state: returnedState } : null
}

let navigateExternal: (url: string) => void = (url) => {
  window.location.assign(url)
}

/** Tests observe full-page navigations without jsdom trying to perform them. */
export function setExternalNavigatorForTest(fn: ((url: string) => void) | null) {
  navigateExternal = fn ?? ((url) => window.location.assign(url))
}

/** Leaves for the account center; it sends the visitor back to this page with a one-time code. */
export async function startLogin() {
  const verifier = randomUrlSafe(32)
  const loginState = randomUrlSafe(24)
  const redirectUri = window.location.origin + window.location.pathname + window.location.search
  try {
    const pending: PendingLogin = { state: loginState, verifier, redirectUri, createdAt: Date.now() }
    sessionStorage.setItem(PENDING_LOGIN_KEY, JSON.stringify(pending))
  } catch {
    notify.error("浏览器禁止了本地存储，无法登录")
    return
  }
  navigateExternal(authorizeUrl({ redirectUri, state: loginState, codeChallenge: await pkceChallenge(verifier) }))
}

// ---------------------------------------------------------------- signing in and syncing

/** Returns false when local progress could not be merged yet and is queued for the next flush. */
async function applySignedIn(token: string, user: PublicUser, serverProgress: ProgressPayload): Promise<boolean> {
  const previous = readToken()
  if (previous && previous !== token) void logout(previous).catch(() => {})
  writeSession(token, user)
  const localDone = readDoneSnapshot()
  const owner = readProgressOwner()
  const shouldMergeLocal =
    Object.keys(localDone).length > 0 && (owner === null || owner === "guest" || owner === user.id)

  let finalProgress = serverProgress
  const unsynced: PendingChanges = {}
  if (shouldMergeLocal) {
    try {
      finalProgress = await mergeProgress(token, localDone)
    } catch {
      // Keep the union locally and queue what the server lacks. Without the queue the next
      // /v1/me would replace local progress with the server's and the lessons would be gone.
      for (const [k, v] of Object.entries(localDone)) {
        if (!(k in serverProgress.done)) unsynced[k] = v
      }
      finalProgress = {
        done: { ...serverProgress.done, ...localDone },
        updatedAt: Date.now(),
      }
    }
  }
  writePendingChanges(unsynced)
  replaceProgress(finalProgress.done, user.id)
  const synced = Object.keys(unsynced).length === 0
  emit({ status: "authenticated", user, syncState: synced ? "synced" : "offline", dialog: "none" })
  return synced
}

function signedInMessage(synced: boolean) {
  return synced ? "已登录，学习进度已同步" : "已登录，本地进度稍后自动上传"
}

let flushPromise: Promise<boolean> | null = null

/** One flush at a time: callers during a flush share it, and its loop picks up changes made meanwhile. */
function flushPending(): Promise<boolean> {
  flushPromise ??= runFlush().finally(() => {
    flushPromise = null
  })
  return flushPromise
}

async function runFlush(): Promise<boolean> {
  const token = readToken()
  if (!token || state.status !== "authenticated") return false
  try {
    for (;;) {
      const pending = readPendingChanges()
      const keys = Object.keys(pending)
      if (keys.length === 0) return true

      emit({ syncState: "syncing" })
      const res = await patchProgress(token, pending)
      // signed out or switched account while the request was in flight: its result is not ours to apply
      if (readToken() !== token) return false

      // Remove only keys whose values didn't change again while the request was in flight
      const latest = readPendingChanges()
      for (const k of keys) {
        if (latest[k] === pending[k]) delete latest[k]
      }
      writePendingChanges(latest)
      if (Object.keys(latest).length === 0) {
        if (state.user) replaceProgress(res.done, state.user.id)
        emit({ syncState: "synced" })
        return true
      }
    }
  } catch (err) {
    if (readToken() !== token) return false
    if (err instanceof ApiError && err.status === 401) {
      writeSession(null, null)
      writePendingChanges({})
      emit({ status: "guest", user: null, syncState: "idle" })
      notify.warning("登录状态已过期，进度已保存在本地")
      return false
    }
    emit({ syncState: "offline" })
    return false
  }
}

function attachRuntimeListeners() {
  if (teardownListeners) return
  const offLocal = onLocalProgressChange((key, value) => {
    if (state.status !== "authenticated" || !readToken()) return
    const pending = readPendingChanges()
    pending[key] = value
    writePendingChanges(pending)
    void flushPending()
  })
  const onOnline = () => {
    if (state.status === "authenticated") void flushPending()
  }
  window.addEventListener("online", onOnline)
  teardownListeners = () => {
    offLocal()
    window.removeEventListener("online", onOnline)
  }
}

export async function initAuth() {
  if (initialized) return
  initialized = true

  if (!isSyncEnabled()) {
    emit({ status: "disabled", user: null, syncState: "idle" })
    return
  }

  attachRuntimeListeners()

  const returned = parseReturnHash(window.location.hash)
  if (returned) {
    window.history.replaceState(null, "", window.location.pathname + window.location.search)
    const pending = takePendingLogin()
    // A code this tab did not ask for (an old link, or someone else's code planted in a link) is dropped:
    // exchanging it would sign this browser into someone else's account.
    if (!pending || pending.state !== returned.state) {
      notify.error("这个登录链接已失效，请重新登录")
    } else {
      try {
        const res = await exchangeCode(returned.code, pending.verifier, pending.redirectUri)
        notify.success(signedInMessage(await applySignedIn(res.token, res.user, res.progress)))
        return
      } catch (err) {
        notify.error(err instanceof Error ? err.message : "登录失败，请重新登录")
      }
    }
  }

  const token = readToken()
  if (!token) {
    emit({ status: "guest", user: null, syncState: "idle" })
    return
  }

  const cached = readCachedUser()
  if (cached) emit({ status: "authenticated", user: cached, syncState: "syncing" })

  try {
    const me = await fetchMe(token)
    writeSession(token, me.user)
    emit({ status: "authenticated", user: me.user, syncState: "syncing" })

    const pending = readPendingChanges()
    if (Object.keys(pending).length > 0 && readProgressOwner() === me.user.id) {
      await flushPending()
    } else {
      replaceProgress(me.progress.done, me.user.id)
      emit({ syncState: "synced" })
    }
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) {
      writeSession(null, null)
      writePendingChanges({})
      emit({ status: "guest", user: null, syncState: "idle" })
    } else if (cached) {
      emit({ status: "authenticated", user: cached, syncState: "offline" })
    } else {
      emit({ status: "guest", user: null, syncState: "offline" })
    }
  }
}

export function openAccountDialog() {
  emit({ dialog: "account" })
}

export function closeAccountDialog() {
  emit({ dialog: "none" })
}

export async function syncNow() {
  const token = readToken()
  if (!token || state.status !== "authenticated") return
  emit({ syncState: "syncing" })
  try {
    if (Object.keys(readPendingChanges()).length > 0) {
      const ok = await flushPending()
      if (!ok) return
    }
    const me = await fetchMe(token)
    writeSession(token, me.user)
    replaceProgress(me.progress.done, me.user.id)
    emit({ user: me.user, syncState: "synced" })
    notify.success("学习进度已同步")
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) {
      writeSession(null, null)
      writePendingChanges({})
      emit({ status: "guest", user: null, syncState: "idle", dialog: "none" })
      notify.warning("登录状态已过期，请重新登录")
    } else {
      emit({ syncState: "offline" })
      notify.error("同步失败，请检查网络后重试")
    }
  }
}

/**
 * Signs out here, then passes through the account center so it does not stay signed in behind us (on a shared
 * computer the next person would otherwise get "continue as ..."). Offline, only this site signs out.
 */
export async function signOut() {
  const token = readToken()
  writeSession(null, null)
  writePendingChanges({})
  emit({ status: "guest", user: null, syncState: "idle", dialog: "none" })
  let reachable = false
  if (token) {
    try {
      await logout(token)
      reachable = true
    } catch (err) {
      reachable = err instanceof ApiError && err.status !== 0
    }
  }
  if (reachable) navigateExternal(accountLogoutUrl(window.location.href))
  else notify.info("已退出登录，本地进度仍保留")
}

export function resetAuthForTest() {
  teardownListeners?.()
  teardownListeners = null
  initialized = false
  flushPromise = null
  state = initialState()
  listeners.forEach((l) => l())
}

function subscribe(cb: () => void) {
  listeners.add(cb)
  return () => {
    listeners.delete(cb)
  }
}

function getSnapshot() {
  return state
}

export function useAuth(): AuthState {
  return React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}
