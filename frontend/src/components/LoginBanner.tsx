import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { isLocalPage } from "@/lib/localNetwork";
import { Link2Icon, XIcon } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

// LoginBanner 未登录时的软提示横幅（登录非必须，仅算力共享页需要登录，故只在 ComputeSharing 展示）
export default function LoginBanner() {
  const { t } = useTranslation();
  const { loggedIn, loading, startLogin, serverMode, openApiKeyDialog } = useAuth();
  const [dismissed, setDismissed] = useState(false);

  if (loggedIn || dismissed) return null;

  const handleLogin = async () => {
    if (serverMode && !isLocalPage()) {
      openApiKeyDialog();
      return;
    }
    try {
      const redirecting = await startLogin("");
      if (!redirecting) {
        toast.info(t("loginGuard.loginOpened"), { duration: 5000 });
      }
    } catch (err) {
      toast.error(`Failed: ${String(err)}`);
    }
  };

  return (
    <Alert className="items-center [&>svg]:translate-y-0">
      <Link2Icon />
      <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-sm text-muted-foreground">{t("loginBanner.notLoggedIn")}</span>
        <div className="flex shrink-0 items-center gap-1">
          <Button size="sm" variant="outline" disabled={loading} onClick={handleLogin}>
            <Link2Icon data-icon="inline-start" />
            {t("loginBanner.login")}
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t("common.close")}
            onClick={() => setDismissed(true)}
          >
            <XIcon />
          </Button>
        </div>
      </AlertDescription>
    </Alert>
  );
}
