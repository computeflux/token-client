import { ModeToggle } from "@/components/mode-toggle";
import { useNavigation } from "@/contexts/NavigationContext";
import { useModels } from "@/contexts/ModelsContext";
import { LayoutDashboard, Loader2, Wifi, WifiOff, Loader } from "lucide-react";
import type React from "react";
import { useState, useEffect } from "react";
import Logo from "@/components/Logo";
import TrafficLights from "@/components/TrafficLights";
import { cn } from "@/lib/utils";
import { GetGatewayStatus, GetPlatform } from "../../bindings/token-wails/app";

const Sidebar: React.FC = () => {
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

  useEffect(() => {
    GetPlatform().then((p) => setIsMacOS(p === "darwin"));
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
        "bg-sidebar text-sidebar-foreground flex flex-col w-46 shrink-0",
        isMacOS && "pt-3",
      )}
    >
      {/* macOS traffic light buttons */}
      {isMacOS && (
        <div className="px-4 py-1.5">
          <TrafficLights />
        </div>
      )}
      {/* Logo */}
      <div
        className="flex items-center gap-2.5 px-4 h-13"
        style={{ "--wails-draggable": "drag" } as React.CSSProperties}
      >
        <Logo className="w-7 h-7 shrink-0" />
        <span className="text-sm font-bold tracking-tight">
          TOKEN<span className="text-sidebar-foreground/50"> CLIENT</span>
        </span>
      </div>

      {/* Dashboard nav */}
      <nav className="px-3 pt-2">
        <button
          type="button"
          onClick={handleDashboard}
          style={{ "--wails-draggable": "no-drag" } as React.CSSProperties}
          className={cn(
            "w-full flex items-center gap-3 px-3 py-2 rounded-xl text-sm font-medium transition-colors",
            currentPage === "dashboard" && !selectedModel
              ? "bg-sidebar-primary/15 text-sidebar-primary"
              : "text-sidebar-foreground/60 hover:bg-sidebar-accent hover:text-sidebar-foreground",
          )}
        >
          <LayoutDashboard size={18} />
          <span>仪表盘</span>
        </button>
      </nav>

      {/* Models list */}
      <div className="flex-1 flex flex-col min-h-0 mt-5 px-3">
        <div className="flex items-center justify-between px-3 mb-2">
          <span className="text-[11px] font-semibold text-sidebar-foreground/35 uppercase tracking-wider">
            Models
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
                    ? "bg-sidebar-primary/15 text-sidebar-foreground"
                    : "text-sidebar-foreground hover:bg-sidebar-accent/50 hover:text-sidebar-foreground/90",
                )}
              >
                {/* Model name */}
                <span className="truncate flex-1 text-sm">
                  {model.providerName && (
                    <span className="text-current/40 font-normal">
                      {model.providerName}/
                    </span>
                  )}
                  <span
                    className={cn(
                      "font-medium",
                      active && "text-sidebar-foreground",
                    )}
                  >
                    {model.displayName.charAt(0).toUpperCase() +
                      model.displayName.slice(1)}
                  </span>
                </span>

                {/* Running indicator text */}
                {isRunning && isAvailable && (
                  <span className="text-[10px] font-medium text-emerald-400 shrink-0">
                    转发中
                  </span>
                )}
                {isRunning && !isAvailable && (
                  <span className="text-[10px] font-medium text-red-400 shrink-0">
                    异常
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Bottom status + theme */}
      {/*<div className="py-3 px-4 border-t border-sidebar-border flex items-center justify-between shrink-0">
        {gatewayStatus ? (
          <div
            className="flex items-center gap-1.5 text-xs text-sidebar-foreground/60"
            title={`Gateway: ${gatewayStatus.address}`}
          >
            {gatewayStatus.reconnecting ? (
              <Loader size={16} className="animate-spin text-amber-400" />
            ) : gatewayStatus.connected ? (
              <Wifi size={16} className="text-emerald-400" />
            ) : (
              <WifiOff size={16} className="text-red-400" />
            )}
            <span>
              {gatewayStatus.reconnecting
                ? "Reconnecting"
                : gatewayStatus.connected
                  ? "Connected"
                  : "Offline"}
            </span>
          </div>
        ) : (
          <span />
        )}
        <ModeToggle />
      </div>*/}
    </aside>
  );
};

export default Sidebar;
