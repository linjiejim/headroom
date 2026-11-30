/*
 * Every word the optional account shows, in both languages: the same meaning as Ohmwork and Turnery (the reference
 * table is jim-learn's docs/consistency.md). The site is Chinese only for now, so ACCOUNT_TEXT.zh is what shows;
 * when an English version comes, pick by locale here and the account follows.
 */
const zh = {
  /** Sidebar entry for a guest. */
  signIn: "登录同步进度",
  /** The lesson footer's sign-in line for a guest: the link, then the rest of the sentence. */
  lessonSignIn: "登录",
  lessonSignInRest: "后可以保存学习进度",
  offline: "离线",
  learner: "学习者",
  title: "账号与进度同步",
  current: (name: string) => `当前账号：${name}`,
  progress: (done: number, total: number) => `已学 ${done} / ${total} 课`,
  syncing: "正在同步…",
  synced: "已与云端同步",
  offlineLong: "暂时连不上，联网后自动补传",
  syncNow: "立即同步",
  changePassword: "修改密码请到账号中心。",
  accountCenter: "账号中心",
  signOut: "退出登录",
  storageBlocked: "浏览器禁止了本地存储，无法登录",
  signedInSynced: "已登录，学习进度已同步",
  signedInPending: "已登录，本地进度稍后自动上传",
  linkExpired: "这个登录链接已失效，请重新登录",
  unreachable: "连不上账号中心，检查网络后重试",
  signInFailed: "登录失败，请重新登录",
  expiredSaved: "登录已过期，进度留在这台设备上",
  expired: "登录已过期，请重新登录",
  progressSynced: "学习进度已同步",
  syncFailed: "同步失败，检查网络后重试",
  signedOut: "已退出登录，进度留在这台设备上",
}

const en: typeof zh = {
  signIn: "Sign in to sync progress",
  lessonSignIn: "Sign in",
  lessonSignInRest: " to save your progress",
  offline: "Offline",
  learner: "Learner",
  title: "Account and progress sync",
  current: (name) => `Signed in as ${name}`,
  progress: (done, total) => `${done} of ${total} lessons done`,
  syncing: "Syncing…",
  synced: "Synced",
  offlineLong: "Offline for now. Changes upload when you're back online.",
  syncNow: "Sync now",
  changePassword: "Change your password in the account center.",
  accountCenter: "Account center",
  signOut: "Sign out",
  storageBlocked: "Your browser blocks local storage, so you can't sign in.",
  signedInSynced: "Signed in. Your progress is synced.",
  signedInPending: "Signed in. Progress on this device will upload shortly.",
  linkExpired: "This sign-in link has expired. Sign in again.",
  unreachable: "Can't reach the account center. Check your connection and try again.",
  signInFailed: "Sign-in failed. Try again.",
  expiredSaved: "Your sign-in expired. Progress stays on this device.",
  expired: "Your sign-in expired. Sign in again.",
  progressSynced: "Progress synced",
  syncFailed: "Sync failed. Check your connection and try again.",
  signedOut: "Signed out. Progress stays on this device.",
}

export const ACCOUNT_TEXT = { zh, en }

/** What the account says on this site. */
export const accountText = ACCOUNT_TEXT.zh
