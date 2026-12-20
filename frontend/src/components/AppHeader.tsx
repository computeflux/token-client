import { LanguageMenu } from "@/components/LanguageMenu";
import { ThemeMenu } from "@/components/ThemeMenu";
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
import { Window } from "@wailsio/runtime";
import { LogOutIcon, MinusIcon, XIcon } from "lucide-react";
import type React from "react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { GetPlatform } from "../../bindings/token-wails/app/app.js";

const noDrag = { "--wails-draggable": "no-drag" } as React.CSSProperties;

const AppHeader: React.FC = () => {
  const { t } = useTranslation();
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
      className="sticky top-0 z-50 flex h-14 shrink-0 text-sidebar-foreground backdrop-blur"
      style={{ "--wails-draggable": "drag" } as React.CSSProperties}
    >
      <div className="mx-auto flex h-full w-full max-w-5xl items-center gap-2 px-2">
        <div className="flex min-w-0 flex-1 items-center gap-2" />

        <div className="flex shrink-0 items-center gap-1" style={noDrag}>
          <LanguageMenu />
          <ThemeMenu />

          {loggedIn && user ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  className="max-w-28 truncate hover:bg-sidebar-accent hover:text-sidebar-accent-foreground dark:hover:bg-sidebar-accent"
                >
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
                className="hover:bg-sidebar-accent hover:text-sidebar-accent-foreground dark:hover:bg-sidebar-accent"
                onClick={() => Window.Minimise()}
                aria-label="Minimize"
              >
                <MinusIcon />
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                className="hover:bg-sidebar-accent hover:text-sidebar-accent-foreground dark:hover:bg-sidebar-accent"
                onClick={() => Window.Hide()}
                aria-label="Close to tray"
              >
                <XIcon />
              </Button>
            </>
          )}
        </div>
      </div>
    </header>
  );
};

export default AppHeader;
