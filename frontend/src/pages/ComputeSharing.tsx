import { StatCard } from "@/components/dashboard";
import { useModels } from "@/contexts/ModelsContext";
import { useNavigation } from "@/contexts/NavigationContext";
import { cn } from "@/lib/utils";
import { ChevronDown, ChevronRight, Cpu, Globe, RefreshCw, Server } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { GetGatewayStatus } from "../../bindings/token-wails/app";

interface GatewayStatusShape {
  connected: boolean;
  address: string;
  reconnecting: boolean;
  modelCount: number;
}

export default function ComputeSharing() {
  const { t } = useTranslation();
  const { setCurrentPage } = useNavigation();
  const { models, refresh, runningProxies, proxyAvailable, selectModel } = useModels();
  const [refreshing, setRefreshing] = useState(false);
  const [gatewayStatus, setGatewayStatus] = useState<GatewayStatusShape | null>(null);
  // 模型列表默认折叠
  const [modelsExpanded, setModelsExpanded] = useState(false);

  // 页面内轮询网关/分享状态（仅在算力共享页显示，不再全局 toast）
  useEffect(() => {
    let mounted = true;
    const poll = async () => {
      try {
        const status = (await GetGatewayStatus()) as unknown as GatewayStatusShape;
        if (mounted) setGatewayStatus(status);
      } catch {
        // ignore
      }
    };
    poll();
    const interval = setInterval(poll, 5000);
    return () => {
      mounted = false;
      clearInterval(interval);
    };
  }, []);

  const handleRefresh = async () => {
    setRefreshing(true);
    await refresh();
    setRefreshing(false);
  };

  const handleSelectModel = (model: (typeof models)[number]) => {
    selectModel(model);
    setCurrentPage("model-detail");
  };

  const sharing = gatewayStatus?.modelCount ?? 0;
  const connected = !!gatewayStatus?.connected;

  return (
    <div className="px-6 py-2 pb-10 max-w-4xl mx-auto">
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-lg font-medium text-foreground">{t("computeSharingPage.title")}</h2>
        <button
          type="button"
          onClick={handleRefresh}
          disabled={refreshing}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-full border border-border hover:bg-accent transition-colors disabled:opacity-50"
        >
          <RefreshCw size={12} className={refreshing ? "animate-spin" : ""} />
          {t("dashboard.refresh")}
        </button>
      </div>

      {/* 网关 / 分享状态条（仅在算力共享页显示） */}
      <StatCard padding="md" className="mb-6">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-secondary flex items-center justify-center">
              <Server size={18} className="text-muted-foreground" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-medium text-foreground">
                {t("computeSharingPage.shareStatus")}
              </div>
              <div className="flex items-center gap-3 mt-0.5 text-xs text-muted-foreground">
                <span
                  className={cn(
                    "inline-flex items-center gap-1 font-medium",
                    sharing > 0 ? "text-emerald-400" : "",
                  )}
                >
                  <span
                    className={cn(
                      "w-1.5 h-1.5 rounded-full",
                      sharing > 0 ? "bg-emerald-400" : "bg-foreground/25",
                    )}
                  />
                  {t("computeSharingPage.sharedModels", { count: sharing })}
                </span>
                <span
                  className={cn(
                    "inline-flex items-center gap-1",
                    connected ? "text-emerald-400" : "text-amber-400",
                  )}
                >
                  <span
                    className={cn(
                      "w-1.5 h-1.5 rounded-full",
                      connected ? "bg-emerald-400" : "bg-amber-400",
                    )}
                  />
                  {connected ? t("dashboard.connected") : t("computeSharingPage.gatewayIdle")}
                </span>
              </div>
            </div>
          </div>
          {sharing === 0 && (
            <span className="text-[10px] text-muted-foreground text-right shrink-0 max-w-[180px]">
              {t("computeSharingPage.noShareHint")}
            </span>
          )}
        </div>
      </StatCard>

      {/* 模型列表：配置好厂商 key 后在此选中模型使用（默认折叠） */}
      <section>
        <button
          type="button"
          onClick={() => setModelsExpanded((v) => !v)}
          className="w-full flex items-center justify-between mb-1 group"
        >
          <span className="flex items-center gap-2 text-sm font-medium text-foreground">
            <span className="transition-transform">
              {modelsExpanded ? (
                <ChevronDown size={15} className="text-muted-foreground" />
              ) : (
                <ChevronRight size={15} className="text-muted-foreground" />
              )}
            </span>
            {t("computeSharingPage.modelsTitle")}
          </span>
          <span className="text-xs text-muted-foreground">
            {t("dashboard.modelCount", { count: models.length })}
          </span>
        </button>
        <p className="text-xs text-muted-foreground mb-3 pl-6">
          {t("computeSharingPage.modelsHint")}
        </p>
        {modelsExpanded &&
          (models.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border px-4 py-8 text-center">
              <p className="text-xs text-muted-foreground">{t("dashboard.modelListEmpty")}</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              {models.map((model) => {
                const isRunning = runningProxies.has(model.name);
                const isAvailable = proxyAvailable.has(model.name);
                return (
                  <button
                    type="button"
                    key={model.id}
                    onClick={() => handleSelectModel(model)}
                    className="text-left rounded-xl border border-border bg-secondary/20 p-3 transition-colors hover:border-foreground/20"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <div className="w-8 h-8 rounded-lg bg-secondary flex items-center justify-center shrink-0">
                          {model.uri ? <Globe size={14} /> : <Cpu size={14} />}
                        </div>
                        <div className="min-w-0">
                          <h4 className="text-xs font-semibold text-foreground truncate">
                            {model.providerName ? (
                              <span className="text-muted-foreground font-normal">
                                {model.providerName}/{" "}
                              </span>
                            ) : null}
                            {model.displayName}
                          </h4>
                          <span className="text-[10px] text-muted-foreground">
                            {model.isActive ? model.source : "inactive"}
                          </span>
                        </div>
                      </div>
                      <span className="flex items-center gap-1.5 shrink-0">
                        <span
                          className={cn(
                            "status-dot",
                            !model.isActive
                              ? "bg-foreground/25"
                              : isRunning && isAvailable
                                ? "bg-emerald-400 glow-emerald"
                                : isRunning
                                  ? "bg-red-400 glow-red"
                                  : "bg-foreground/15",
                          )}
                        />
                        <ChevronRight size={13} className="text-muted-foreground/40" />
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          ))}
      </section>
    </div>
  );
}
