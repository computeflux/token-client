import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/contexts/AuthContext";
import { isLocalPage } from "@/lib/localNetwork";
import { KeyRoundIcon } from "lucide-react";
import type React from "react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

// 关闭弹窗后记住，避免每次刷新都重复弹出；仍可通过登录横幅重新打开
const DISMISS_KEY = "token-client:api-key-dialog-dismissed";

// ServerApiKeyDialog：server 模式从非本机/局域网地址访问时，dapp 跳转登录不可用，
// 弹出 API Key 登录弹窗。可关闭，关闭后不影响其他功能。
const ServerApiKeyDialog: React.FC = () => {
  const { t } = useTranslation();
  const {
    serverMode,
    loggedIn,
    apiKeyDialogOpen,
    openApiKeyDialog,
    closeApiKeyDialog,
    loginWithApiKey,
    loading,
  } = useAuth();
  const [apiKey, setApiKey] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!serverMode || loggedIn) return;
    if (isLocalPage()) return;
    if (typeof window !== "undefined" && window.localStorage.getItem(DISMISS_KEY) === "1") return;
    openApiKeyDialog();
  }, [serverMode, loggedIn, openApiKeyDialog]);

  useEffect(() => {
    if (loggedIn) {
      setApiKey("");
      setError(null);
    }
  }, [loggedIn]);

  const handleDismiss = () => {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(DISMISS_KEY, "1");
    }
    setError(null);
    closeApiKeyDialog();
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = apiKey.trim();
    if (!trimmed) {
      setError(t("apiKeyLogin.required"));
      return;
    }
    setError(null);
    const result = await loginWithApiKey(trimmed);
    if (result.ok) {
      toast.success(t("apiKeyLogin.success"));
      setApiKey("");
      return;
    }
    setError(result.error || t("apiKeyLogin.invalid"));
  };

  return (
    <Dialog
      open={apiKeyDialogOpen && serverMode && !loggedIn}
      onOpenChange={(open) => {
        if (open) {
          openApiKeyDialog();
        } else {
          handleDismiss();
        }
      }}
    >
      <DialogContent className="sm:max-w-md">
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <KeyRoundIcon className="size-4" />
              {t("apiKeyLogin.title")}
            </DialogTitle>
            <DialogDescription>{t("apiKeyLogin.description")}</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            <Label htmlFor="server-api-key">{t("apiKeyLogin.label")}</Label>
            <Input
              id="server-api-key"
              type="password"
              autoComplete="off"
              placeholder={t("apiKeyLogin.placeholder")}
              value={apiKey}
              onChange={(event) => setApiKey(event.target.value)}
              disabled={loading}
            />
            <p className="text-xs text-muted-foreground">{t("apiKeyLogin.hint")}</p>
          </div>
          {error ? <p className="text-xs text-destructive">{error}</p> : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={handleDismiss} disabled={loading}>
              {t("apiKeyLogin.skip")}
            </Button>
            <Button type="submit" disabled={loading || !apiKey.trim()}>
              {loading ? t("apiKeyLogin.submitting") : t("apiKeyLogin.submit")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

export default ServerApiKeyDialog;
