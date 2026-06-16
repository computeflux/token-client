import { ModeToggle } from "@/components/mode-toggle";
import { useNavigation } from "@/contexts/NavigationContext";
import { useModels } from "@/contexts/ModelsContext";
import { Cpu, Loader2, Wifi, WifiOff, Loader } from "lucide-react";
import type React from "react";
import { useState, useEffect } from "react";
import Logo from "@/components/Logo";
import { cn } from "@/lib/utils";
import { GetGatewayStatus } from "../../bindings/token-wails/app";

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

  const handleModelClick = (model: (typeof models)[number]) => {
    selectModel(model);
    setCurrentPage("models");
  };

  return (
    <aside className="bg-background text-foreground flex flex-col border-r border-border w-56 shrink-0">
      <div
        className="flex items-center gap-2 p-3 border-b border-border h-13"
        style={{ "--wails-draggable": "drag" } as React.CSSProperties}
      >
        <Logo className="w-6 h-6 shrink-0" />
        <span className="text-sm font-extrabold tracking-tight">
          &nbsp;TOKEN<span className="text-muted-foreground"> CLIENT</span>
        </span>
      </div>

      <nav className="flex-1 flex flex-col overflow-hidden">
        {/* Models header */}
        <div className="p-2.5 pb-0">
          <button
            type="button"
            onClick={() => {
              selectModel(null);
              setCurrentPage("models");
            }}
            style={{ "--wails-draggable": "no-drag" } as React.CSSProperties}
            className={cn(
              "w-full flex items-center gap-2.5 px-3 py-2 rounded-md text-sm font-medium transition-colors",
              currentPage === "models" && !selectedModel
                ? "bg-accent text-foreground"
                : currentPage === "models" && selectedModel
                  ? "bg-accent/30 text-muted-foreground"
                  : "text-muted-foreground/60 hover:bg-accent/30 hover:text-muted-foreground",
            )}
          >
            <Cpu size={16} />
            <span>Models</span>
          </button>
        </div>

        {/* Tree */}
        <div className="flex-1 overflow-y-auto pb-2.5">
          {loading ? (
            <div className="flex justify-center py-8">
              <Loader2
                size={14}
                className="animate-spin text-muted-foreground"
              />
            </div>
          ) : (
            <div className="ml-5.75 border-l border-border">
              <div className="space-y-0 relative">
                {models.map((model, i) => {
                  const isLast = i === models.length - 1;
                  return (
                    <div key={model.id} className="relative">
                      {isLast && (
                        <span
                          className="absolute bottom-0 w-1 bg-background"
                          style={{ left: "-2px", top: "calc(50% + 1px)" }}
                        />
                      )}
                      <button
                        type="button"
                        onClick={() => handleModelClick(model)}
                        style={
                          {
                            "--wails-draggable": "no-drag",
                          } as React.CSSProperties
                        }
                        className={cn(
                          "w-full flex items-center gap-2 pl-4 pr-2.5 py-1.5 text-sm transition-all duration-100 text-left",
                          selectedModel?.id === model.id
                            ? "text-foreground font-medium"
                            : "text-foreground/70 hover:text-foreground",
                          i == 0 ? "pt-4" : "",
                        )}
                        title={model.displayName || model.name}
                      >
                        <span className="flex items-center shrink-0 -ml-4 -m-2">
                          <span className="w-2.5 h-px bg-border" />
                        </span>
                        <span
                          className={cn(
                            "w-1.75 h-1.75 rounded-full shrink-0",
                            runningProxies.has(model.name) &&
                              proxyAvailable.has(model.name)
                              ? "bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.5)]"
                              : runningProxies.has(model.name)
                                ? "bg-red-400 shadow-[0_0_6px_rgba(248,113,113,0.5)]"
                                : "bg-foreground/20",
                          )}
                        />
                        <span className="truncate flex-1 -translate-y-0.5">
                          {model.providerName ? (
                            <>
                              <span className="text-current/40 font-normal">
                                {model.providerName}
                              </span>
                              <span className="text-current/15 mx-0.5">/</span>
                            </>
                          ) : null}
                          {model.displayName.charAt(0).toUpperCase() +
                            model.displayName.slice(1)}
                        </span>
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </nav>

      <div className="py-2 px-4 border-t border-border flex items-center justify-between shrink-0">
        {gatewayStatus ? (
          <div
            className="flex items-center gap-1.5 text-sm text-muted-foreground"
            title={`Gateway: ${gatewayStatus.address}`}
          >
            {gatewayStatus.reconnecting ? (
              <Loader size={18} className="animate-spin text-yellow-400" />
            ) : gatewayStatus.connected ? (
              <Wifi size={18} className="text-emerald-400" />
            ) : (
              <WifiOff size={18} className="text-red-400" />
            )}
            <span>
              {gatewayStatus.reconnecting
                ? "Reconnecting"
                : gatewayStatus.connected
                  ? "Connected"
                  : "Offline"}
            </span>
          </div>
        ) : null}
        <ModeToggle />
      </div>
    </aside>
  );
};

export default Sidebar;
