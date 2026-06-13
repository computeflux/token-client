import { useAuth } from "@/contexts/AuthContext";
import { Loader2, Link2, ExternalLink, X } from "lucide-react";
import { useState } from "react";
import { useEffect } from "react";
import { toast } from "sonner";
import { Quit } from "../../wailsjs/runtime/runtime";
import { useModels } from "@/contexts/ModelsContext";

export default function LoginGuard({
  children,
}: {
  children: React.ReactNode;
}) {
  const { loggedIn, loading, startLogin } = useAuth();
  const { refresh } = useModels();
  const [browserOpened, setBrowserOpened] = useState(false);

  // 登录成功后刷新模型列表
  useEffect(() => {
    if (loggedIn) refresh();
  }, [loggedIn]);

  const handleConnect = async () => {
    try {
      const loginURL = await window.go.main.App.GetLoginURL();
      await startLogin(loginURL);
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
          onClick={Quit}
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
