import { LogOut, Loader2, Minus, X, User, ChevronDown } from "lucide-react";
import type React from "react";
import { useState, useRef, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { Window } from "@wailsio/runtime";
import { useAuth } from "@/contexts/AuthContext";
import { useNavigation } from "@/contexts/NavigationContext";
import { GetPlatform } from "../../bindings/token-wails/app";
import { toast } from "sonner";

const pageKeys: Record<string, string> = {
  dashboard: "titleBar.dashboard",
  models: "titleBar.models",
  "model-detail": "titleBar.modelDetail",
  claude: "titleBar.claude",
  chatgpt: "titleBar.chatgpt",
  ollama: "titleBar.ollama",
};

const TitleBar: React.FC = () => {
  const { t } = useTranslation();
  const { currentPage } = useNavigation();
  const titleKey = pageKeys[currentPage];
  const title = titleKey ? t(titleKey) : "Token Client";
  const { loggedIn, user, loading, logout } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const [isMacOS, setIsMacOS] = useState(false);

  useEffect(() => {
    GetPlatform().then((p) => setIsMacOS(p === "darwin"));
  }, []);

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

  const handleLogout = async () => {
    setMenuOpen(false);
    try {
      await logout();
      toast.success(t("titleBar.logoutSuccess"));
    } catch {
      toast.error(t("titleBar.logoutFailed"));
    }
  };

  return (
    <div
      className="h-13 flex items-center justify-between px-2 select-none cursor-pointer"
      style={{ "--wails-draggable": "drag" } as React.CSSProperties}
    >
      <span className="text-lg text-muted-foreground pl-2.5">{title}</span>
      <div
        className="flex items-center h-full gap-1"
        style={{ "--wails-draggable": "no-drag" } as React.CSSProperties}
      >
        {loggedIn && user ? (
          <div className="relative" ref={menuRef}>
            <div
              onClick={() => setMenuOpen(!menuOpen)}
              className="inline-flex bg-red items-center gap-1.5 px-2 py-2 text-xs rounded-md text-muted-foreground hover:bg-accent transition-colors"
            >
              <span className="max-w-20 truncate leading-[1.3]">
                {user.username || t("titleBar.userFallback")}
              </span>
              {/*<ChevronDown size={10} className={menuOpen ? "rotate-180" : ""} />*/}
            </div>

            {menuOpen && (
              <div className="absolute right-0 top-full mt-1 w-48 bg-popover border border-border rounded-md shadow-lg z-50">
                <div className="px-3 py-2 border-b border-border">
                  <p className="text-sm font-medium text-foreground truncate">
                    {user.username || t("titleBar.userFallback")}
                  </p>
                  {user.address && (
                    <p className="text-xs text-muted-foreground truncate">
                      {user.address}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={handleLogout}
                  disabled={loading}
                  className="w-full flex items-center gap-1.5 px-3 py-2 text-xs text-destructive hover:bg-destructive/10 transition-colors disabled:opacity-50"
                >
                  {loading ? (
                    <Loader2 size={12} className="animate-spin" />
                  ) : (
                    <LogOut size={12} />
                  )}
                  {t("titleBar.logout")}
                </button>
              </div>
            )}
          </div>
        ) : null}

        {!isMacOS && (
          <>
            <span className="w-px h-5 bg-border mx-1" />
            <button
              type="button"
              onClick={() => Window.Minimise()}
              className="h-8 px-2.5 hover:bg-accent/60 transition-colors"
              aria-label="Minimize"
            >
              <Minus size={14} />
            </button>
            <button
              type="button"
              onClick={() => Window.Hide()}
              className="h-8 px-2.5 hover:bg-destructive/20 hover:text-destructive-foreground transition-colors"
              aria-label="Close to tray"
            >
              <X size={14} />
            </button>
          </>
        )}
      </div>
    </div>
  );
};

export default TitleBar;
