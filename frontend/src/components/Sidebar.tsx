import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import Logo from "@/components/Logo";
import TrafficLights from "@/components/TrafficLights";
import { useNavigation } from "@/contexts/NavigationContext";
import { cn } from "@/lib/utils";
import { Cpu, LayoutDashboard, Route, Share2 } from "lucide-react";
import type React from "react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import {
  GetCurrentVersion,
  GetPlatform,
  GetPreventSleep,
  SetPreventSleep,
} from "../../bindings/token-wails/app/app.js";

interface NavItem {
  key: string;
  page: "dashboard" | "models" | "smart-routing" | "compute-sharing";
  icon: React.ElementType;
  labelKey: string;
}

const NAV_ITEMS: NavItem[] = [
  { key: "dashboard", page: "dashboard", icon: LayoutDashboard, labelKey: "sidebar.dashboard" },
  { key: "models", page: "models", icon: Cpu, labelKey: "sidebar.models" },
  { key: "smart-routing", page: "smart-routing", icon: Route, labelKey: "sidebar.smartRouting" },
  {
    key: "compute-sharing",
    page: "compute-sharing",
    icon: Share2,
    labelKey: "sidebar.computeSharing",
  },
];

const Sidebar: React.FC = () => {
  const { t } = useTranslation();
  const { currentPage, setCurrentPage } = useNavigation();

  const [isMacOS, setIsMacOS] = useState(false);
  const [preventSleep, setPreventSleepState] = useState(true);
  const [version, setVersion] = useState("dev");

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

  return (
    <aside
      className={cn(
        "bg-sidebar/97 select-none text-sidebar-foreground flex flex-col w-fit max-w-72 shrink-0",
      )}
    >
      {/* macOS traffic light buttons */}
      {isMacOS ? (
        <div
          className="px-4 pt-3.5 pb-1.5 cursor-pointer select-none"
          style={{ "--wails-draggable": "drag" } as React.CSSProperties}
        >
          <TrafficLights />
        </div>
      ) : (
        <div className="h-3"></div>
      )}

      {/* Logo */}
      <div
        className="flex bg-red items-center gap-1.5 pl-4 h-13 cursor-pointer select-none"
        style={{ "--wails-draggable": "drag" } as React.CSSProperties}
      >
        <Logo className="w-7 h-7 shrink-0" />
        <span className="text-sm font-bold select-none flex">
          TOKEN<span className="text-sidebar-foreground/50 block">&nbsp;CLIENT</span>
        </span>
      </div>

      {/* Main nav（仪表盘 / 模型 / 智能路由 / 算力共享） */}
      <nav className="flex-1 px-3 pt-4 space-y-1">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = currentPage === item.page;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => setCurrentPage(item.page)}
              style={{ "--wails-draggable": "no-drag" } as React.CSSProperties}
              className={cn(
                "w-full flex items-center text-sidebar-primary/80 gap-3 px-3 py-2 rounded-xl text-sm font-medium transition-colors",
                active ? "bg-sidebar-primary/15 text-sidebar-primary" : "hover:bg-sidebar-accent",
              )}
            >
              <Icon size={15} className="text-sidebar-foreground shrink-0" />
              <span className="whitespace-nowrap">{t(item.labelKey)}</span>
            </button>
          );
        })}
      </nav>

      {/* Sleep prevention toggle */}
      {isMacOS && (
        <div className="py-3 px-4 flex items-center justify-center shrink-0">
          <button
            type="button"
            onClick={() => handleSleepToggle(!preventSleep)}
            style={{ "--wails-draggable": "no-drag" } as React.CSSProperties}
            className={cn(
              "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-[10px] font-medium transition-colors",
              preventSleep
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
                : "border-sidebar-border bg-sidebar-accent/50 text-sidebar-foreground/50 hover:text-sidebar-foreground/70",
            )}
          >
            <span
              className={cn(
                "w-1.5 h-1.5 rounded-full shrink-0",
                preventSleep ? "bg-emerald-400" : "bg-sidebar-foreground/25",
              )}
            />
            {t("system.preventSleep")}
          </button>
        </div>
      )}

      <div className="pb-3 px-4 flex items-center justify-center shrink-0">
        <LanguageSwitcher />
      </div>
      {/* 版本号 */}
      <div className="pb-2 px-4 flex items-center justify-center shrink-0">
        <span className="text-[10px] text-sidebar-foreground/30 select-none">v{version}</span>
      </div>
    </aside>
  );
};

export default Sidebar;
