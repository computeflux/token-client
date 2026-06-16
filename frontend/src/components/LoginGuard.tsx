import { useAuth } from "@/contexts/AuthContext";
import { Loader2, Link2, ExternalLink, X } from "lucide-react";
import { useState } from "react";
import { useEffect } from "react";
import { toast } from "sonner";
import { Window, Application } from "@wailsio/runtime";
import { useModels } from "@/contexts/ModelsContext";

export default function LoginGuard({
  children,
}: {
  children: React.ReactNode;
}) {
  const { loggedIn, loading, startLogin } = useAuth();
  const { refresh } = useModels();
  const [browserOpened, setBrowserOpened] = useState(false);
  const [callbackStatus, setCallbackStatus] = useState<
    null | "waiting" | "success" | "error"
  >(null);
  const [elapsed, setElapsed] = useState(0);

  // 打开浏览器后计时
  useEffect(() => {
    if (!browserOpened) return;
    setCallbackStatus("waiting");
    setElapsed(0);
    const interval = setInterval(() => {
      setElapsed((t) => t + 1);
    }, 1000);
    return () => clearInterval(interval);
  }, [browserOpened]);

  // 如果已登录成功，状态更新
  useEffect(() => {
    if (loggedIn && callbackStatus === "waiting") {
      setCallbackStatus("success");
    }
  }, [loggedIn, callbackStatus]);
  useEffect(() => {
    if (loggedIn) refresh();
  }, [loggedIn]);

  const handleConnect = async () => {
    try {
      await startLogin("");
      setBrowserOpened(true);
      toast.info("已打开浏览器登录页面", { duration: 5000 });
    } catch (err) {
      toast.error("Failed: " + String(err));
    }
  };

  if (loading) {
    return (
      <div className="h-screen flex items-center justify-center bg-background">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground/40" />
      </div>
    );
  }

  if (!loggedIn) {
    return (
      <div
        className="h-screen flex flex-col items-center justify-center bg-background gap-6 relative"
        style={{ "--wails-draggable": "drag" } as React.CSSProperties}
      >
        <button
          onClick={() => Application.Quit()}
          className="absolute top-4 right-4 p-2 rounded-md text-muted-foreground/40 hover:text-destructive hover:bg-destructive/10 transition-colors"
          style={{ "--wails-draggable": "no-drag" } as React.CSSProperties}
        >
          <X size={16} />
        </button>
        <div className="text-center">
          <p className="text-sm text-muted-foreground/50">Token Client</p>
        </div>
        <button
          onClick={handleConnect}
          className="inline-flex items-center gap-2 px-6 py-2.5 rounded-lg bg-foreground text-background text-sm font-medium hover:bg-foreground/90 transition-colors"
        >
          <Link2 size={16} />
          连接到DAPP
        </button>
        {callbackStatus === "waiting" && (
          <div className="text-xs text-muted-foreground/50">
            Waiting for callback... ({elapsed}s)
          </div>
        )}
        {callbackStatus === "success" && (
          <div className="text-xs text-emerald-400">
            ✓ Callback received, logging in...
          </div>
        )}
        {callbackStatus === "error" && (
          <div className="text-xs text-red-400">✗ Callback failed</div>
        )}
        {browserOpened && (
          <div className="flex items-center gap-2 px-4 py-2 rounded-md bg-amber-500/10 border border-amber-500/20 animate-pulse">
            <ExternalLink size={14} className="text-amber-400" />
            <span className="text-xs text-amber-400 font-medium">
              请在浏览器中完成登录
            </span>
          </div>
        )}
      </div>
    );
  }

  return <>{children}</>;
}
