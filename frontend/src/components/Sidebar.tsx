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
import { useEffect, useLayoutEffect, useRef, useState } from "react";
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

const SIDEBAR_MIN_WIDTH = 184;
const SIDEBAR_MAX_WIDTH = 240;

const Sidebar: React.FC = () => {
  const { t } = useTranslation();
  const { currentPage, setCurrentPage } = useNavigation();
  const { unreadCount } = useErrorLog();

  const [isMacOS, setIsMacOS] = useState(false);
  const [preventSleep, setPreventSleepState] = useState(true);
  const [version, setVersion] = useState("dev");
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState<number | null>(null);
  const rowRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const navRef = useRef<HTMLElement | null>(null);

  const measureItems = [
    ...NAV_ITEMS.map((item) => ({
      key: item.key,
      icon: item.icon,
      label: t(item.labelKey),
    })),
    { key: "error-log", icon: AlertTriangleIcon, label: t("sidebar.errorLog") },
  ];
  const measureKey = measureItems.map((item) => `${item.key}:${item.label}`).join("\u0000");

  useEffect(() => {
    GetPlatform().then((p) => setIsMacOS(p === "darwin"));
    GetPreventSleep().then(setPreventSleepState);
    GetCurrentVersion().then(setVersion);
  }, []);

  // 根据当前语言最长导航文案动态微调侧栏宽度，避免英文/日文/德文截断，中文等略窄。
  // biome-ignore lint/correctness/useExhaustiveDependencies: measureKey 触发语言变化后的重新测量
  useLayoutEffect(() => {
    const updateWidth = () => {
      const maxRowWidth = Math.max(
        0,
        ...rowRefs.current.map((el) => (el ? el.getBoundingClientRect().width : 0)),
      );
      if (maxRowWidth <= 0) return;
      const navStyle = navRef.current ? getComputedStyle(navRef.current) : null;
      const navPadding = navStyle
        ? Number.parseFloat(navStyle.paddingLeft) + Number.parseFloat(navStyle.paddingRight)
        : 16;
      const nextWidth = Math.min(
        SIDEBAR_MAX_WIDTH,
        Math.max(SIDEBAR_MIN_WIDTH, Math.ceil(maxRowWidth + navPadding)),
      );
      setSidebarWidth(nextWidth);
    };
    updateWidth();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(updateWidth);
    for (const el of rowRefs.current) {
      if (el) observer.observe(el);
    }
    return () => observer.disconnect();
  }, [measureKey]);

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
    <aside
      className="relative flex w-50 shrink-0 flex-col bg-sidebar text-sidebar-foreground"
      style={sidebarWidth ? { width: sidebarWidth } : undefined}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none invisible absolute top-0 left-0 flex w-max flex-col items-start"
      >
        {measureItems.map((item, index) => {
          const Icon = item.icon;
          return (
            <Button
              key={item.key}
              ref={(el) => {
                rowRefs.current[index] = el;
              }}
              variant="ghost"
              tabIndex={-1}
              className="h-9 justify-start gap-2 rounded-xl px-2 font-medium"
            >
              <Icon />
              <span className="truncate">{item.label}</span>
            </Button>
          );
        })}
      </div>
      {isMacOS ? (
        <div className="shrink-0" style={{ "--wails-draggable": "drag" } as React.CSSProperties}>
          <div className="flex h-7 items-center px-4 mt-2">
            <TrafficLights />
          </div>
          <div className="flex h-9 min-w-0 items-center gap-2 mt-2 px-4 pb-1">
            <Logo className="size-6 shrink-0" />
            <span className="truncate text-base font-semibold tracking-tight">Token Client</span>
          </div>
        </div>
      ) : (
        <div
          className="flex h-14 shrink-0 items-center gap-2.5 px-4 mt-1"
          style={{ "--wails-draggable": "drag" } as React.CSSProperties}
        >
          <Logo className="size-6 shrink-0" />
          <span className="truncate text-base font-semibold tracking-tight">Token Client</span>
        </div>
      )}

      <nav
        ref={navRef}
        className="flex flex-1 flex-col gap-1 overflow-y-auto py-3 px-2"
        aria-label="Main"
      >
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = currentPage === item.page;
          return (
            <Button
              key={item.key}
              variant="ghost"
              className={cn(
                "h-9 w-full justify-start gap-2 rounded-xl px-2 font-medium",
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
            "h-9 w-full justify-start gap-2 rounded-xl px-2 font-medium",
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
        <div className="flex items-center justify-between gap-2 rounded-lg border border-sidebar-foreground/15 bg-sidebar-foreground/10 px-2.5 py-2">
          <span className="min-w-0 flex-1 truncate font-mono text-xs font-medium leading-tight text-sidebar-foreground">
            v{version}
          </span>
          {version !== "dev" && (
            <Button
              variant="ghost"
              size="sm"
              className="h-6 shrink-0 gap-1 rounded-md px-1.5 text-xs font-medium text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground dark:hover:bg-sidebar-accent has-[>svg]:px-1.5"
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
