import { useState, useCallback, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { useErrorLog } from "@/contexts/ErrorLogContext";
import { useModels } from "@/contexts/ModelsContext";
import { useNavigation } from "@/contexts/NavigationContext";
import { StatCard } from "@/components/dashboard";
import { TrafficChart } from "@/components/TrafficChart";
import type { TrafficStats } from "@/components/TrafficChart";
import {
  AlertTriangle,
  Download,
  ExternalLink,
  Loader2,
  Cpu,
  Globe,
  RefreshCw,
  Activity,
} from "lucide-react";
import { Browser } from "@wailsio/runtime";
import { CheckForUpdates, GetCurrentVersion } from "../../bindings/token-wails/app";
import { cn } from "@/lib/utils";

// 链上激活页面地址
const ACTIVATE_URL = "https://test.computeflux.ai/dashboard";

const modalityColors: Record<string, string> = {
  Text: "bg-blue-500/10 text-blue-400 border-blue-500/20",
  Image: "bg-purple-500/10 text-purple-400 border-purple-500/20",
  File: "bg-amber-500/10 text-amber-400 border-amber-500/20",
  Audio: "bg-emerald-500/10 text-emerald-400 border-emerald-500/20",
  Video: "bg-rose-500/10 text-rose-400 border-rose-500/20",
};

function formatContextLength(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(0)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(0)}K`;
  if (n > 0) return `${n}`;
  return "—";
}

function formatPrice(n: number): string {
  if (n === 0) return "—";
  if (n < 0.01) return n.toFixed(4);
  if (n < 1) return n.toFixed(2);
  return n.toFixed(0);
}

export default function Dashboard() {
  const { t } = useTranslation();
  const {
    models,
    loading,
    error,
    refresh,
    runningProxies,
    proxyAvailable,
    selectModel,
  } = useModels();
  const { setCurrentPage } = useNavigation();
  const { unreadCount } = useErrorLog();
  const [refreshing, setRefreshing] = useState(false);
  const [appVersion, setAppVersion] = useState("dev");
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [trafficStats, setTrafficStats] = useState<TrafficStats>({
    latestRequests: 0,
    totalRequests: 0,
  });

  const handleTrafficStats = useCallback((stats: TrafficStats) => {
    setTrafficStats(stats);
  }, []);

  const handleRefresh = async () => {
    setRefreshing(true);
    await refresh();
    setRefreshing(false);
  };

  // 当前版本（用于判断是否显示检查更新入口）
  useEffect(() => {
    GetCurrentVersion().then(setAppVersion);
  }, []);

  const handleCheckUpdate = () => {
    setCheckingUpdate(true);
    CheckForUpdates().finally(() => {
      // 内置更新窗口由 wails updater 管理，稍后恢复按钮状态
      setTimeout(() => setCheckingUpdate(false), 3000);
    });
  };

  const handleSelectModel = (model: (typeof models)[number]) => {
    selectModel(model);
    setCurrentPage("model-detail");
  };

  if (loading) {
    return (
      <div className="flex justify-center py-20">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground/50" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="mx-auto px-6 py-6">
        <div className="rounded-2xl border border-dashed border-destructive/50 px-4 py-12 text-center">
          <p className="text-sm text-destructive">
            {t("dashboard.loadFailed")}
          </p>
          <p className="text-xs text-muted-foreground mt-1 font-mono">
            {error}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="px-6 py-2 pb-10 max-w-6xl mx-auto">
      {/* Refresh / Error log / Update */}
      <div className="flex justify-end mb-4 gap-2">
        {appVersion !== "dev" && (
          <button
            type="button"
            onClick={handleCheckUpdate}
            disabled={checkingUpdate}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-full border border-border hover:bg-accent transition-colors disabled:opacity-50"
          >
            <Download
              size={12}
              className={checkingUpdate ? "animate-pulse" : ""}
            />
            {t("dashboard.checkUpdate")}
          </button>
        )}
        <button
          type="button"
          onClick={() => setCurrentPage("error-log")}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-full border border-border hover:bg-accent transition-colors"
        >
          <AlertTriangle
            size={12}
            className={unreadCount > 0 ? "text-red-400" : "text-muted-foreground"}
          />
          {t("sidebar.errorLog")}
          {unreadCount > 0 && (
            <span className="inline-flex items-center justify-center min-w-[16px] h-4 px-1 rounded-full bg-red-500/90 text-white text-[10px] font-semibold tabular-nums">
              {unreadCount > 99 ? "99+" : unreadCount}
            </span>
          )}
        </button>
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

      {/* Activity line chart */}
      <StatCard className="p-0 flex flex-col mb-6">
        <div className="flex items-center p-4 justify-between mb-0">
          <div className="flex items-center gap-2 text-sm font-medium text-foreground">
            <Activity size={16} className="text-muted-foreground" />
            {t("dashboard.forwardingActivity")}
          </div>
          <div className="flex items-center gap-4 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              {t("dashboard.currentRequests", {
                count: trafficStats.latestRequests,
              })}
            </span>
          </div>
        </div>
        <div className="flex-1 flex flex-col">
          <TrafficChart
            className="h-full min-w-0"
            onStats={handleTrafficStats}
          />
        </div>
      </StatCard>

      {/* Models grid */}
      <div>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-medium text-foreground">
            {t("dashboard.modelList")}
          </h2>
          <span className="text-xs text-muted-foreground">
            {t("dashboard.modelCount", { count: models.length })}
          </span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {models.map((model) => {
            const isRunning = runningProxies.has(model.name);
            const isAvailable = proxyAvailable.has(model.name);
            return (
              <button
                type="button"
                key={model.id}
                onClick={() => handleSelectModel(model)}
                className={cn(
                  "dashboard-card text-left p-4 transition-all duration-200 hover:border-foreground/20 group",
                  !model.isActive && "opacity-90",
                )}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-secondary flex items-center justify-center shrink-0">
                      {model.uri ? <Globe size={18} /> : <Cpu size={18} />}
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-sm font-semibold text-foreground truncate">
                        {model.providerName ? (
                          <>
                            <span className="text-muted-foreground font-normal">
                              {model.providerName}
                            </span>
                            <span className="text-muted-foreground/40 mx-0.5">
                              /
                            </span>
                          </>
                        ) : null}
                        {model.displayName}
                      </h3>
                      <div className="flex items-center gap-1 mt-1">
                        {model.inputModalities.slice(0, 3).map((mod) => (
                          <span
                            key={mod}
                            className={cn(
                              "inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-medium border",
                              modalityColors[mod] ||
                                "bg-foreground/5 text-muted-foreground border-foreground/10",
                            )}
                          >
                            {mod}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                  <span
                    className={cn(
                      "status-dot shrink-0 mt-1.5",
                      !model.isActive
                        ? "bg-foreground/25"
                        : isRunning && isAvailable
                          ? "bg-emerald-400 glow-emerald"
                          : isRunning
                            ? "bg-red-400 glow-red"
                            : "bg-foreground/15",
                    )}
                  />
                </div>
                {!model.isActive ? (
                  <div className="mt-4 pt-3 border-t border-border/50">
                    <p className="text-xs text-muted-foreground mb-2">
                      {t("dashboard.modelNotActive")}
                    </p>
                    <span
                      role="button"
                      tabIndex={0}
                      onClick={(e) => {
                        e.stopPropagation();
                        Browser.OpenURL(ACTIVATE_URL);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.stopPropagation();
                          Browser.OpenURL(ACTIVATE_URL);
                        }
                      }}
                      className="inline-flex items-center justify-center gap-1.5 w-full px-3 py-1.5 text-xs rounded-lg bg-foreground/5 text-foreground border border-foreground/10 hover:bg-foreground/10 transition-colors"
                    >
                      <ExternalLink size={12} />
                      {t("dashboard.activateModel")}
                    </span>
                  </div>
                ) : (
                  <div className="mt-4 pt-3 border-t border-border/50 flex items-center justify-between text-xs text-muted-foreground">
                    <span>
                      {formatContextLength(model.contextLength)} context
                    </span>
                    <span>
                      {model.inPrice > 0
                        ? `$${formatPrice(model.inPrice / 10000)} /M`
                        : "—"}
                    </span>
                  </div>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
