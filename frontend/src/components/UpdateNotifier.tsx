import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { Events } from "@wailsio/runtime";
import { DownloadIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { CheckForUpdates } from "../../bindings/token-wails/app/app.js";

interface UpdateRelease {
  version?: string;
  name?: string;
  notes?: string;
}

/** 监听 updater 的 update-available 事件，提示用户有新版本可更新。 */
export default function UpdateNotifier() {
  const { t } = useTranslation();
  const [release, setRelease] = useState<UpdateRelease | null>(null);
  const [updating, setUpdating] = useState(false);
  // 用户确认更新后，updater 打开内置更新窗口时会再次 Check 并重新发出
  // update-available 事件，这里忽略该事件，避免主窗口对话框又被重新打开。
  const installRequestedRef = useRef(false);

  useEffect(() => {
    // @ts-ignore v3 custom event types
    const unlisten = Events.On("wails:updater:update-available", (event: unknown) => {
      if (installRequestedRef.current) return;
      const raw = event as { data?: UpdateRelease } | UpdateRelease | null;
      const data =
        raw && typeof raw === "object" && "data" in raw && (raw as { data?: UpdateRelease }).data
          ? (raw as { data?: UpdateRelease }).data
          : (raw as UpdateRelease | null);
      if (data && typeof data === "object" && "version" in data) {
        setRelease(data);
      }
    });
    return () => {
      if (typeof unlisten === "function") unlisten();
    };
  }, []);

  const handleUpdate = async () => {
    setUpdating(true);
    try {
      const result = (await CheckForUpdates()) as { ok?: boolean; message?: string } | undefined;
      if (result && result.ok === false) {
        installRequestedRef.current = false;
        toast.info(String(result.message || ""));
      } else {
        installRequestedRef.current = true;
        setRelease(null);
      }
    } catch (err) {
      installRequestedRef.current = false;
      toast.error(String(err));
    } finally {
      setUpdating(false);
    }
  };

  const versionLabel = release?.version ? `v${release.version}` : "";

  return (
    <Dialog open={release !== null} onOpenChange={(open) => !open && !updating && setRelease(null)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("update.availableTitle")}</DialogTitle>
          <DialogDescription>
            {t("update.availableDescription", { version: versionLabel })}
          </DialogDescription>
        </DialogHeader>
        {release?.notes ? (
          <div className="max-h-56 overflow-y-auto whitespace-pre-wrap rounded-xl border border-border/60 bg-muted/30 p-3 text-xs leading-relaxed text-muted-foreground">
            {release.notes}
          </div>
        ) : null}
        <DialogFooter>
          <Button variant="outline" disabled={updating} onClick={() => setRelease(null)}>
            {t("update.later")}
          </Button>
          <Button disabled={updating} onClick={handleUpdate}>
            {updating ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <DownloadIcon data-icon="inline-start" />
            )}
            {t("update.installNow")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
