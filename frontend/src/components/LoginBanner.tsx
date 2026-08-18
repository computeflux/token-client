import { useAuth } from "@/contexts/AuthContext";
import { Link2, X } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

// LoginBanner 未登录时的软提示横幅（登录非必须，仅算力共享需要登录）
export default function LoginBanner() {
  const { t } = useTranslation();
  const { loggedIn, loading, startLogin } = useAuth();
  const [dismissed, setDismissed] = useState(false);

  if (loggedIn || dismissed) return null;

  const handleLogin = async () => {
    try {
      await startLogin("");
      toast.info(t("loginGuard.loginOpened"), { duration: 5000 });
    } catch (err) {
      toast.error(`Failed: ${String(err)}`);
    }
  };

  return (
    <div className="mb-4 px-4 py-2.5 rounded-xl border border-border bg-secondary/40 flex items-center justify-between gap-3">
      <p className="text-xs text-muted-foreground">{t("loginBanner.notLoggedIn")}</p>
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={handleLogin}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-full bg-primary text-primary-foreground hover:bg-primary/90 transition-colors disabled:opacity-50"
        >
          <Link2 size={12} />
          {t("loginBanner.login")}
        </button>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label={t("common.close")}
          className="p-1.5 rounded-full text-muted-foreground/50 hover:text-muted-foreground hover:bg-accent transition-colors"
        >
          <X size={12} />
        </button>
      </div>
    </div>
  );
}
