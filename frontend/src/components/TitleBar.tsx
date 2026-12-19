import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAuth } from "@/contexts/AuthContext";
import { useNavigation } from "@/contexts/NavigationContext";
import { Window } from "@wailsio/runtime";
import { LogOutIcon, MinusIcon, XIcon } from "lucide-react";
import type React from "react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { GetPlatform } from "../../bindings/token-wails/app/app.js";

const pageKeys: Record<string, string> = {
  dashboard: "titleBar.dashboard",
  models: "titleBar.models",
  "model-detail": "titleBar.modelDetail",
  "error-log": "sidebar.errorLog",
  "smart-routing": "sidebar.smartRouting",
  "compute-sharing": "sidebar.computeSharing",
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
  const [isMacOS, setIsMacOS] = useState(false);

  useEffect(() => {
    GetPlatform().then((p) => setIsMacOS(p === "darwin"));
  }, []);

  const handleLogout = async () => {
    try {
      await logout();
      toast.success(t("titleBar.logoutSuccess"));
    } catch {
      toast.error(t("titleBar.logoutFailed"));
    }
  };

  return (
    <header
      className="flex h-12 shrink-0 items-center justify-between gap-3 border-b bg-background pr-2 pl-5"
      style={{ "--wails-draggable": "drag" } as React.CSSProperties}
    >
      <h1 className="min-w-0 truncate text-lg font-semibold tracking-tight">{title}</h1>
      <div
        className="flex shrink-0 items-center gap-1"
        style={{ "--wails-draggable": "no-drag" } as React.CSSProperties}
      >
        {loggedIn && user ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm" className="max-w-40 truncate">
                {user.username || t("titleBar.userFallback")}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuGroup>
                <DropdownMenuLabel className="truncate">
                  {user.username || t("titleBar.userFallback")}
                </DropdownMenuLabel>
                {user.address && (
                  <DropdownMenuLabel className="truncate text-xs font-normal text-muted-foreground">
                    {user.address}
                  </DropdownMenuLabel>
                )}
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                <DropdownMenuItem variant="destructive" disabled={loading} onClick={handleLogout}>
                  <LogOutIcon />
                  {t("titleBar.logout")}
                </DropdownMenuItem>
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}

        {!isMacOS && (
          <>
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={() => Window.Minimise()}
              aria-label="Minimize"
            >
              <MinusIcon />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={() => Window.Hide()}
              aria-label="Close to tray"
            >
              <XIcon />
            </Button>
          </>
        )}
      </div>
    </header>
  );
};

export default TitleBar;
