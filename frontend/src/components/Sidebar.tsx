import { useNavigation } from "@/contexts/NavigationContext";
import { useModels } from "@/contexts/ModelsContext";
import { LayoutDashboard, Loader2, Wifi, WifiOff, Loader } from "lucide-react";
import type React from "react";
import { useState, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import Logo from "@/components/Logo";
import TrafficLights from "@/components/TrafficLights";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { cn } from "@/lib/utils";
import {
  GetGatewayStatus,
  GetPlatform,
  GetCurrentVersion,
  SetPreventSleep,
  GetPreventSleep,
} from "../../bindings/token-wails/app";

const Sidebar: React.FC = () => {
  const { t } = useTranslation();
  const { currentPage, setCurrentPage } = useNavigation();
  const {
    models,
    loading,
    selectedModel,
    selectModel,
    runningProxies,
    proxyAvailable,
  } = useModels();

  const [gatewayStatus, setGatewayStatus] = useState<{
    connected: boolean;
    address: string;
    reconnecting: boolean;
    modelCount: number;
  } | null>(null);
  const [isMacOS, setIsMacOS] = useState(false);
  const [preventSleep, setPreventSleepState] = useState(true);
  const [version, setVersion] = useState("dev");

  useEffect(() => {
    GetPlatform().then((p) => setIsMacOS(p === "darwin"));
    GetPreventSleep().then(setPreventSleepState);
    GetCurrentVersion().then(setVersion);
  }, []);

  useEffect(() => {
    let mounted = true;
    const poll = async () => {
      try {
        const status = await GetGatewayStatus();
        if (mounted) setGatewayStatus(status);
      } catch {
        // ignore errors
      }
    };
    poll();
    const interval = setInterval(poll, 5000);
    return () => {
      mounted = false;
      clearInterval(interval);
    };
  }, []);

  const handleSleepToggle = (enable: boolean) => {
    if (!enable) {
      // Warn when turning off
      toast.warning(t("system.sleepWarning"), { duration: 5000 });
    }
    SetPreventSleep(enable);
    setPreventSleepState(enable);
  };
  useEffect(() => {
    if (!gatewayStatus) return;
    const id = "gateway-toast";
    if (!gatewayStatus.connected || gatewayStatus.reconnecting) {
      toast.loading(t("gateway.reconnecting"), { id });
    } else {
      toast.dismiss(id);
    }
  }, [gatewayStatus, t]);

  const handleDashboard = () => {
    selectModel(null);
    setCurrentPage("dashboard");
  };

  const handleModelClick = (model: (typeof models)[number]) => {
    selectModel(model);
    setCurrentPage("model-detail");
  };

  return (
    <aside
      className={cn(
        "bg-sidebar text-sidebar-foreground flex flex-col w-48 shrink-0",
        isMacOS && "pt-3",
      )}
    >
      {/* macOS traffic light buttons */}
      {isMacOS && (
        <div
          className="px-4 py-1.5"
          style={{ "--wails-draggable": "drag" } as React.CSSProperties}
        >
          <TrafficLights />
        </div>
      )}
      {/* Logo */}
      <div
        className="flex items-center gap-2.5 px-4 h-13"
        style={{ "--wails-draggable": "drag" } as React.CSSProperties}
      >
        <Logo className="w-6 h-6 shrink-0" />
        <span className="text-sm font-bold tracking-tight">
          TOKEN<span className="text-sidebar-foreground/50"> CLIENT</span>
        </span>
      </div>

          {/* Dashboard nav */}
      <nav className="px-3 pt-2 pb-0">
        <button
          type="button"
          onClick={handleDashboard}
          style={{ "--wails-draggable": "no-drag" } as React.CSSProperties}
          className={cn(
            "w-full flex items-center text-sidebar-primary/80 gap-3 px-3 py-2 rounded-xl text-sm font-medium transition-colors",
            currentPage === "dashboard" && !selectedModel
              ? "bg-sidebar-primary/15 text-sidebar-primary"
              : "hover:bg-sidebar-accent",
          )}
        >
          {/*<LayoutDashboard size={18} />*/}
          <span>{t("sidebar.dashboard")}</span>
        </button>
      </nav>

      {/* Models list */}
      <div className="flex-1 flex flex-col min-h-0 mt-4 px-3">
        <div className="flex items-center justify-between px-3 mb-1">
          <span className="text-[11px] font-semibold text-sidebar-foreground/35 uppercase tracking-wider">
            {t("sidebar.models")}
          </span>
          {loading && (
            <Loader2
              size={12}
              className="animate-spin text-sidebar-foreground/35"
            />
          )}
        </div>
        <div className="flex-1 overflow-y-auto -mx-1.5 px-1.5 pb-2 space-y-1">
          {models.map((model) => {
            const isRunning = runningProxies.has(model.name);
            const isAvailable = proxyAvailable.has(model.name);
            const active = selectedModel?.id === model.id;
            return (
              <button
                key={model.id}
                type="button"
                onClick={() => handleModelClick(model)}
                style={
                  { "--wails-draggable": "no-drag" } as React.CSSProperties
                }
                className={cn(
                  "group relative w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left transition-all duration-200",
                  active
                    ? "bg-sidebar-primary/15 text-sidebar-primary"
                    : "hover:bg-sidebar-accent text-sidebar-primary/80",
                )}
              >
                {/* Model name */}
                <span className="truncate flex-1 text-sm">
                  {model.providerName && (
                    <span className="text-current/40 font-normal">
                      {model.providerName}/
                    </span>
                  )}
                  <span className={cn("font-medium")}>
                    {model.displayName.charAt(0).toUpperCase() +
                      model.displayName.slice(1)}
                  </span>
                </span>

                {/* Running indicator */}
                {isRunning && isAvailable && (
                  <span className="status-dot status-dot-pulse bg-sidebar-primary shrink-0" />
                )}
                {isRunning && !isAvailable && (
                  <span className="status-dot status-dot-pulse bg-amber-400 shrink-0" />
                )}
              </button>
            );
          })}
        </div>
      </div>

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
        <span className="text-[10px] text-sidebar-foreground/30 select-none">
          v{version}
        </span>
      </div>
    </aside>
  );
};

export default Sidebar;
