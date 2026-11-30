import * as React from "react"
import { createAccountClient, type AccountClient, type AccountNotice, type AccountState, type PublicUser } from "jim-learn"
import { notify } from "@/components/ui/toast"
import { SITE } from "@/site/site.config"
import { onLocalProgressChange, readDoneSnapshot, replaceProgress } from "@/curriculum/progress"
import { getAccountBase, getAppId, isSyncEnabled } from "./api"
import { accountText } from "./text"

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
  return user.username || accountText.learner
}

function tell(notice: AccountNotice) {
  const t = accountText
  switch (notice.type) {
    case "storage-blocked":
      return notify.error(t.storageBlocked)
    case "signed-in":
      return notify.success(notice.synced ? t.signedInSynced : t.signedInPending)
    case "link-expired":
      return notify.error(t.linkExpired)
    case "sign-in-failed":
      // the account center's own error text is Chinese only: say it in this page's words instead
      return notify.error(notice.error.status === 0 ? t.unreachable : t.signInFailed)
    case "session-expired":
      return notify.warning(notice.during === "sync" ? t.expiredSaved : t.expired)
    case "synced":
      return notify.success(t.progressSynced)
    case "sync-failed":
      return notify.error(t.syncFailed)
    case "signed-out-offline":
      return notify.info(t.signedOut)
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
