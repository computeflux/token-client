import {
  LogIn,
  LogOut,
  Loader2,
  Minus,
  X,
  User,
  ChevronDown,
} from "lucide-react";
import type React from "react";
import { useState, useRef, useEffect } from "react";
import { WindowMinimise, WindowHide } from "../../wailsjs/runtime/runtime";
import { useAuth } from "@/contexts/AuthContext";
import { useNavigation } from "@/contexts/NavigationContext";
import { toast } from "sonner";

const pageTitles: Record<string, string> = {
  models: "Models",
  claude: "Claude - API Keys",
  chatgpt: "ChatGPT - API Keys",
  ollama: "Ollama - Models",
};

const TitleBar: React.FC = () => {
  const { currentPage } = useNavigation();
  const title = pageTitles[currentPage] || "Token Client";
  const { loggedIn, user, loading, startLogin, logout } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    if (menuOpen) {
      document.addEventListener("mousedown", handler);
    }
    return () => document.removeEventListener("mousedown", handler);
  }, [menuOpen]);

  const handleLogin = async () => {
    try {
      const loginURL = await window.go.main.App.GetLoginURL();
      await startLogin(loginURL);
      toast.info("已打开浏览器登录页面");
    } catch (err) {
      toast.error("打开登录页面失败: " + String(err));
    }
  };

  const handleLogout = async () => {
    setMenuOpen(false);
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
        {loggedIn && user ? (
          <div className="relative" ref={menuRef}>
            <button
              onClick={() => setMenuOpen(!menuOpen)}
              className="inline-flex items-center gap-1.5 px-2 py-1 text-xs rounded-md text-muted-foreground hover:bg-accent transition-colors"
            >
              {user.logo ? (
                <img
                  src={user.logo}
                  alt="logo"
                  className="w-5 h-5 rounded-full object-cover"
                />
              ) : (
                <span className="w-5 h-5 rounded-full bg-primary/10 flex items-center justify-center">
                  <User size={10} className="text-primary" />
                </span>
              )}
              <span className="max-w-[80px] truncate">
                {user.username || "用户"}
              </span>
              <ChevronDown size={10} className={menuOpen ? "rotate-180" : ""} />
            </button>

            {menuOpen && (
              <div className="absolute right-0 top-full mt-1 w-48 bg-popover border border-border rounded-md shadow-lg z-50">
                <div className="px-3 py-2 border-b border-border">
                  <p className="text-sm font-medium text-foreground truncate">
                    {user.username || "用户"}
                  </p>
                  {user.address && (
                    <p className="text-xs text-muted-foreground truncate">
                      {user.address}
                    </p>
                  )}
                </div>
                <button
                  onClick={handleLogout}
                  disabled={loading}
                  className="w-full flex items-center gap-1.5 px-3 py-2 text-xs text-destructive hover:bg-destructive/10 transition-colors disabled:opacity-50"
                >
                  {loading ? (
                    <Loader2 size={12} className="animate-spin" />
                  ) : (
                    <LogOut size={12} />
                  )}
                  登出
                </button>
              </div>
            )}
          </div>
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
