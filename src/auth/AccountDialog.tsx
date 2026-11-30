import { Cloud, CloudOff, ExternalLink, LogOut, RefreshCw } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader } from "@/components/ui/dialog"
import { useProgress } from "@/curriculum/progress"
import { accountCenterUrl } from "./api"
import { accountText } from "./text"
import { closeAccountDialog, displayName, signOut, syncNow, useAuth } from "./store"

export function AccountDialog() {
  const auth = useAuth()
  const progress = useProgress()
  const user = auth.user
  const open = auth.dialog === "account" && user !== null
  if (!user) return null

  const t = accountText
  const syncLabel = auth.syncState === "syncing" ? t.syncing : auth.syncState === "offline" ? t.offlineLong : t.synced

  return (
    <Dialog open={open} onOpenChange={(v) => !v && closeAccountDialog()}>
      <DialogContent size="sm">
        <DialogHeader title={t.title} description={t.current(displayName(user))} />
        <DialogBody className="flex flex-col gap-4">
          <div className="flex items-center justify-between gap-3 rounded-lg border bg-sunken px-3.5 py-3">
            <div className="min-w-0">
              <div className="tabular text-body font-medium">
                {t.progress(progress.count, progress.total)}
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
              {t.syncNow}
            </Button>
          </div>

          <div className="flex items-center justify-between gap-3 rounded-lg border px-3.5 py-3">
            <p className="min-w-0 text-caption text-muted-foreground">
              {t.changePassword}
            </p>
            <Button asChild variant="ghost" size="sm">
              <a href={accountCenterUrl()} target="_blank" rel="noreferrer">
                {t.accountCenter}
                <ExternalLink />
              </a>
            </Button>
          </div>
        </DialogBody>
        <DialogFooter className="border-t">
          <Button type="button" variant="ghost" onClick={() => void signOut()}>
            <LogOut />
            {t.signOut}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
