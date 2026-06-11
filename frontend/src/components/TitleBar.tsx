import { LogIn, LogOut, Loader2, Minus, X } from "lucide-react";
import type React from "react";
import { WindowMinimise, WindowHide } from "../../wailsjs/runtime/runtime";
import { useAuth } from "@/contexts/AuthContext";
import { useNavigation } from "@/contexts/NavigationContext";
import { toast } from "sonner";

const pageTitles: Record<string, string> = {
  welcome: "Token Client",
  claude: "Claude - API Keys",
  chatgpt: "ChatGPT - API Keys",
  ollama: "Ollama - Models",
};

const TitleBar: React.FC = () => {
  const { currentPage } = useNavigation();
  const title = pageTitles[currentPage] || "Token Client";
  const { loggedIn, loading, startLogin, logout } = useAuth();

  const handleLogin = async () => {
    try {
      await startLogin("https://test.computeflux.ai/login");
      toast.info("已打开浏览器登录页面");
    } catch (err) {
      toast.error("打开登录页面失败: " + String(err));
    }
  };

  const handleLogout = async () => {
    try {
      await logout();
      toast.success("已登出");
    } catch {
      toast.error("登出失败");
    }
  };

  return (
    <div
      className="h-[52px] flex items-center justify-between px-3 border-b border-border select-none"
      style={{ "--wails-draggable": "drag" } as React.CSSProperties}
    >
      <span className="text-sm text-muted-foreground pl-2">{title}</span>
      <div
        className="flex items-center h-full gap-1"
        style={{ "--wails-draggable": "no-drag" } as React.CSSProperties}
      >
        {/* Auth */}
        {loggedIn ? (
          <button
            onClick={handleLogout}
            disabled={loading}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded-md text-muted-foreground hover:bg-destructive/10 hover:text-destructive transition-colors disabled:opacity-50"
          >
            {loading ? (
              <Loader2 size={12} className="animate-spin" />
            ) : (
              <LogOut size={12} />
            )}
            登出
          </button>
        ) : (
          <button
            onClick={handleLogin}
            disabled={loading}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded-md text-muted-foreground hover:bg-primary/10 hover:text-primary transition-colors disabled:opacity-50"
          >
            {loading ? (
              <Loader2 size={12} className="animate-spin" />
            ) : (
              <LogIn size={12} />
            )}
            登录
          </button>
        )}

        {/* Separator */}
        <span className="w-px h-5 bg-border mx-1" />

        <button
          onClick={WindowMinimise}
          className="h-full px-3 hover:bg-accent transition-colors"
          aria-label="Minimize"
        >
          <Minus size={14} />
        </button>
        <button
          onClick={WindowHide}
          className="h-full px-3 hover:bg-destructive hover:text-destructive-foreground transition-colors"
          aria-label="Close to tray"
        >
          <X size={14} />
        </button>
      </div>
    </div>
  );
};

export default TitleBar;
