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
import { AlertTriangleIcon, CpuIcon, RefreshCwIcon, RouteIcon, Share2Icon } from "lucide-react";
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
  { key: "models", page: "models", icon: CpuIcon, labelKey: "sidebar.models" },
  {
    key: "smart-routing",
    page: "smart-routing",
    icon: RouteIcon,
    labelKey: "sidebar.smartRouting",
  },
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
      {isMacOS ? (
        <div
          className="flex shrink-0 flex-col gap-2 px-4 pt-3 pb-2"
          style={{ "--wails-draggable": "drag" } as React.CSSProperties}
        >
          <TrafficLights />
          <div className="flex items-center gap-2.5">
            <Logo className="size-6 shrink-0" />
            <span className="truncate text-base font-semibold tracking-tight">Token Client</span>
          </div>
        </div>
      ) : (
        <div
          className="flex h-14 shrink-0 items-center gap-2.5 px-4"
          style={{ "--wails-draggable": "drag" } as React.CSSProperties}
        >
          <Logo className="size-6 shrink-0" />
          <span className="truncate text-base font-semibold tracking-tight">Token Client</span>
        </div>
      )}

      <nav className="flex flex-1 flex-col gap-1 overflow-y-auto p-3" aria-label="Main">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = currentPage === item.page;
          return (
            <Button
              key={item.key}
              variant="ghost"
              className={cn(
                "h-9 w-full justify-start gap-2.5 rounded-xl px-3 font-medium",
                active
                  ? "bg-sidebar-accent text-sidebar-accent-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground dark:bg-sidebar-accent dark:text-sidebar-accent-foreground dark:hover:bg-sidebar-accent"
                  : "hover:bg-sidebar-accent hover:text-sidebar-accent-foreground dark:hover:bg-sidebar-accent",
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
          variant="ghost"
          className={cn(
            "h-9 w-full justify-start gap-2.5 rounded-xl px-3 font-medium",
            currentPage === "error-log"
              ? "bg-sidebar-accent text-sidebar-accent-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground dark:bg-sidebar-accent dark:text-sidebar-accent-foreground dark:hover:bg-sidebar-accent"
              : "hover:bg-sidebar-accent hover:text-sidebar-accent-foreground dark:hover:bg-sidebar-accent",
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
          <Field
            orientation="horizontal"
            className="gap-2 rounded-lg border border-sidebar-foreground/15 bg-sidebar-foreground/10 px-2.5 py-2"
          >
            <FieldLabel
              htmlFor="prevent-sleep"
              className="min-w-0 flex-1 text-xs font-medium leading-tight text-sidebar-foreground"
            >
              {t("system.preventSleep")}
            </FieldLabel>
            <Switch
              id="prevent-sleep"
              checked={preventSleep}
              onCheckedChange={handleSleepToggle}
              className="data-[state=checked]:bg-sidebar-accent data-[state=unchecked]:bg-sidebar-foreground/25 dark:data-[state=checked]:bg-sidebar-accent dark:data-[state=unchecked]:bg-sidebar-foreground/25"
              thumbClassName="bg-sidebar-foreground data-[state=checked]:bg-sidebar-accent-foreground data-[state=unchecked]:bg-sidebar-foreground dark:data-[state=checked]:bg-sidebar-accent-foreground dark:data-[state=unchecked]:bg-sidebar-foreground"
            />
          </Field>
        )}
        <div className="flex items-center justify-between gap-2">
          <Badge
            variant="outline"
            className="h-6 rounded-md border-sidebar-border/60 px-1.5 font-mono text-[11px] font-normal text-sidebar-foreground/70"
          >
            v{version}
          </Badge>
          {version !== "dev" && (
            <Button
              variant="ghost"
              size="sm"
              className="h-6 shrink-0 gap-1 rounded-md px-1.5 text-[11px] font-normal text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground dark:hover:bg-sidebar-accent has-[>svg]:px-1.5"
              disabled={checkingUpdate}
              onClick={handleCheckUpdate}
            >
              {checkingUpdate ? (
                <Spinner className="size-3" />
              ) : (
                <RefreshCwIcon className="size-3" />
              )}
              <span className="truncate">{t("dashboard.checkUpdate")}</span>
            </Button>
          )}
        </div>
      </div>
    </aside>
  );
};

export default Sidebar;
