import Logo from "@/components/Logo";
import TrafficLights from "@/components/TrafficLights";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { useErrorLog } from "@/contexts/ErrorLogContext";
import { useNavigation } from "@/contexts/NavigationContext";
import { cn } from "@/lib/utils";
import { AlertTriangleIcon, CpuIcon, DownloadIcon, RouteIcon, Share2Icon } from "lucide-react";
import type React from "react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import {
  CheckForUpdates,
  GetCurrentVersion,
  GetPlatform,
  GetPreventSleep,
  SetPreventSleep,
} from "../../bindings/token-wails/app/app.js";

interface NavItem {
  key: string;
  page: "models" | "smart-routing" | "compute-sharing";
  icon: React.ElementType;
  labelKey: string;
}

const NAV_ITEMS: NavItem[] = [
  {
    key: "smart-routing",
    page: "smart-routing",
    icon: RouteIcon,
    labelKey: "sidebar.smartRouting",
  },
  { key: "models", page: "models", icon: CpuIcon, labelKey: "sidebar.models" },
  {
    key: "compute-sharing",
    page: "compute-sharing",
    icon: Share2Icon,
    labelKey: "sidebar.computeSharing",
  },
];

const Sidebar: React.FC = () => {
  const { t } = useTranslation();
  const { currentPage, setCurrentPage } = useNavigation();
  const { unreadCount } = useErrorLog();

  const [isMacOS, setIsMacOS] = useState(false);
  const [preventSleep, setPreventSleepState] = useState(true);
  const [version, setVersion] = useState("dev");
  const [checkingUpdate, setCheckingUpdate] = useState(false);

  useEffect(() => {
    GetPlatform().then((p) => setIsMacOS(p === "darwin"));
    GetPreventSleep().then(setPreventSleepState);
    GetCurrentVersion().then(setVersion);
  }, []);

  const handleSleepToggle = (enable: boolean) => {
    if (!enable) {
      // Warn when turning off
      toast.warning(t("system.sleepWarning"), { duration: 5000 });
    }
    SetPreventSleep(enable);
    setPreventSleepState(enable);
  };

  const handleCheckUpdate = async () => {
    setCheckingUpdate(true);
    try {
      const result = (await CheckForUpdates()) as { ok?: boolean; message?: string } | undefined;
      if (result && result.ok === false) {
        toast.info(String(result.message || ""));
      }
    } catch (err) {
      toast.error(String(err));
    } finally {
      setTimeout(() => setCheckingUpdate(false), 3000);
    }
  };

  return (
    <aside className="flex w-46 shrink-0 flex-col bg-sidebar text-sidebar-foreground">
      <div
        className="flex h-14 shrink-0 items-center gap-2.5 px-4"
        style={{ "--wails-draggable": "drag" } as React.CSSProperties}
      >
        {isMacOS && <TrafficLights />}
        <Logo className="size-5 shrink-0" />
        <span className="truncate text-sm font-semibold tracking-tight">Token Client</span>
      </div>

      <nav className="flex flex-1 flex-col gap-1 overflow-y-auto p-3" aria-label="Main">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = currentPage === item.page;
          return (
            <Button
              key={item.key}
              variant={active ? "secondary" : "ghost"}
              className={cn(
                "h-9 w-full justify-start gap-2.5 rounded-xl px-3 font-medium",
                !active &&
                  "hover:bg-sidebar-accent hover:text-sidebar-accent-foreground dark:hover:bg-sidebar-accent",
              )}
              aria-current={active ? "page" : undefined}
              onClick={() => setCurrentPage(item.page)}
            >
              <Icon />
              <span className="truncate">{t(item.labelKey)}</span>
            </Button>
          );
        })}

        <Button
          variant={currentPage === "error-log" ? "secondary" : "ghost"}
          className={cn(
            "h-9 w-full justify-start gap-2.5 rounded-xl px-3 font-medium",
            currentPage !== "error-log" &&
              "hover:bg-sidebar-accent hover:text-sidebar-accent-foreground dark:hover:bg-sidebar-accent",
          )}
          aria-current={currentPage === "error-log" ? "page" : undefined}
          onClick={() => setCurrentPage("error-log")}
        >
          <AlertTriangleIcon />
          <span className="truncate">{t("sidebar.errorLog")}</span>
          {unreadCount > 0 && (
            <Badge variant="destructive" className="ml-auto rounded-md">
              {unreadCount > 99 ? "99+" : unreadCount}
            </Badge>
          )}
        </Button>
      </nav>

      <div className="flex flex-col gap-2 p-3">
        {isMacOS && (
          <Field orientation="horizontal" className="gap-2">
            <FieldLabel htmlFor="prevent-sleep" className="min-w-0 flex-1 text-xs font-normal">
              {t("system.preventSleep")}
            </FieldLabel>
            <Switch
              id="prevent-sleep"
              size="sm"
              checked={preventSleep}
              onCheckedChange={handleSleepToggle}
            />
          </Field>
        )}
        {version !== "dev" && (
          <Button
            variant="ghost"
            size="sm"
            className={cn(
              "h-9 w-full justify-start gap-2.5 rounded-xl px-3 font-medium",
              "hover:bg-sidebar-accent hover:text-sidebar-accent-foreground dark:hover:bg-sidebar-accent",
            )}
            disabled={checkingUpdate}
            onClick={handleCheckUpdate}
          >
            {checkingUpdate ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <DownloadIcon data-icon="inline-start" />
            )}
            <span className="truncate">{t("dashboard.checkUpdate")}</span>
          </Button>
        )}
        <p className="text-xs text-muted-foreground tabular-nums">v{version}</p>
      </div>
    </aside>
  );
};

export default Sidebar;
