import * as React from "react"
import { createAccountClient, type AccountClient, type AccountNotice, type AccountState, type PublicUser } from "jim-learn"
import { notify } from "@/components/ui/toast"
import { SITE } from "@/site/site.config"
import { onLocalProgressChange, readDoneSnapshot, replaceProgress } from "@/curriculum/progress"
import { getAccountBase, getAppId, isSyncEnabled } from "./api"

/*
 * Optional sign-in through Jim's shared account center, and progress sync for this site. The sign-in round trip,
 * the session, merging and the upload queue are jim-learn's client core; this file gives it this course's progress and
 * words, and keeps the account dialog's open state. Storage keys are `${SITE.storageKey}:token` and so on.
 */

export type { PublicUser }
export type AuthStatus = AccountState["status"]
export type SyncState = AccountState["syncState"]

export interface AuthState extends AccountState {
  dialog: "none" | "account"
}

const initialState = (): AuthState => ({
  status: isSyncEnabled() ? "loading" : "disabled",
  user: null,
  syncState: "idle",
  dialog: "none",
})

let state: AuthState = initialState()
let dialog: AuthState["dialog"] = "none"
let client: AccountClient | null = null
const listeners = new Set<() => void>()

function publish() {
  if (client) {
    const s = client.getState()
    // the dialog is about a signed-in account: it closes when there is none
    if (s.status !== "authenticated") dialog = "none"
    state = { ...s, dialog }
  } else {
    state = { ...state, dialog }
  }
  listeners.forEach((l) => l())
}

export function displayName(user: PublicUser): string {
  return user.username || "学习者"
}

function tell(notice: AccountNotice) {
  switch (notice.type) {
    case "storage-blocked":
      return notify.error("浏览器禁止了本地存储，无法登录")
    case "signed-in":
      return notify.success(notice.synced ? "已登录，学习进度已同步" : "已登录，本地进度稍后自动上传")
    case "link-expired":
      return notify.error("这个登录链接已失效，请重新登录")
    case "sign-in-failed":
      return notify.error(
        notice.error.status === 0 ? "无法连接到账号服务，请检查网络后重试" : (notice.error.serverMessage ?? "登录失败，请重新登录"),
      )
    case "session-expired":
      return notify.warning(notice.during === "sync" ? "登录状态已过期，进度已保存在本地" : "登录状态已过期，请重新登录")
    case "synced":
      return notify.success("学习进度已同步")
    case "sync-failed":
      return notify.error("同步失败，请检查网络后重试")
    case "signed-out-offline":
      return notify.info("已退出登录，本地进度仍保留")
  }
}

let navigateExternal: (url: string) => void = (url) => {
  window.location.assign(url)
}

/** Tests observe full-page navigations without jsdom trying to perform them. */
export function setExternalNavigatorForTest(fn: ((url: string) => void) | null) {
  navigateExternal = fn ?? ((url) => window.location.assign(url))
}

/** Made on first use, so a test can point it at its account service first. */
function account(): AccountClient {
  if (!client) {
    const c = createAccountClient({
      base: getAccountBase(),
      app: getAppId(),
      storagePrefix: SITE.storageKey,
      progress: { read: readDoneSnapshot, replace: replaceProgress, onChange: onLocalProgressChange },
      onNotice: tell,
      navigate: (url) => navigateExternal(url),
    })
    c.subscribe(publish)
    client = c
  }
  return client
}

/** Once per page: finish a sign-in coming back from the account center (#acct_code), or restore the session. */
export function initAuth() {
  return account().init()
}

/** Leaves for the account center; it sends the visitor back to this page with a one-time code. */
export function startLogin() {
  return account().startLogin()
}

export function syncNow() {
  return account().syncNow()
}

/** Signs out here and on the account center (offline: here only). */
export function signOut() {
  return account().signOut()
}

export function openAccountDialog() {
  dialog = "account"
  publish()
}

export function closeAccountDialog() {
  dialog = "none"
  publish()
}

export function resetAuthForTest() {
  client?.dispose()
  client = null
  dialog = "none"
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
