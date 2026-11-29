import { Cloud, CloudOff, ExternalLink, LogOut, RefreshCw } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader } from "@/components/ui/dialog"
import { useProgress } from "@/curriculum/progress"
import { accountCenterUrl } from "./api"
import { closeAccountDialog, displayName, signOut, syncNow, useAuth } from "./store"

export function AccountDialog() {
  const auth = useAuth()
  const progress = useProgress()
  const user = auth.user
  const open = auth.dialog === "account" && user !== null
  if (!user) return null

  const syncLabel =
    auth.syncState === "syncing"
      ? "正在同步…"
      : auth.syncState === "offline"
        ? "暂时连不上，联网后自动补传"
        : "已与云端同步"

  return (
    <Dialog open={open} onOpenChange={(v) => !v && closeAccountDialog()}>
      <DialogContent size="sm">
        <DialogHeader title="账号与进度同步" description={`当前账号：${displayName(user)}`} />
        <DialogBody className="flex flex-col gap-4">
          <div className="flex items-center justify-between gap-3 rounded-lg border bg-sunken px-3.5 py-3">
            <div className="min-w-0">
              <div className="tabular text-body font-medium">
                已学 {progress.count} / {progress.total} 课
              </div>
              <div className="mt-0.5 flex items-center gap-1.5 text-caption text-muted-foreground">
                {auth.syncState === "offline" ? (
                  <CloudOff className="size-3.5 text-warning" />
                ) : (
                  <Cloud className="size-3.5 text-success" />
                )}
                <span>{syncLabel}</span>
              </div>
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              loading={auth.syncState === "syncing"}
              onClick={() => void syncNow()}
            >
              <RefreshCw />
              立即同步
            </Button>
          </div>

          <div className="flex items-center justify-between gap-3 rounded-lg border px-3.5 py-3">
            <p className="min-w-0 text-caption text-muted-foreground">
              修改密码请到账号中心。
            </p>
            <Button asChild variant="ghost" size="sm">
              <a href={accountCenterUrl()} target="_blank" rel="noreferrer">
                账号中心
                <ExternalLink />
              </a>
            </Button>
          </div>
        </DialogBody>
        <DialogFooter className="border-t">
          <Button type="button" variant="ghost" onClick={() => void signOut()}>
            <LogOut />
            退出登录
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
