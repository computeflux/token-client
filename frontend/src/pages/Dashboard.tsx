import LoginBanner from "@/components/LoginBanner";
import { TrafficChart } from "@/components/TrafficChart";
import type { TrafficStats } from "@/components/TrafficChart";
import { StatCard } from "@/components/dashboard";
import { useErrorLog } from "@/contexts/ErrorLogContext";
import { useModels } from "@/contexts/ModelsContext";
import { useNavigation } from "@/contexts/NavigationContext";
import { cn } from "@/lib/utils";
import { Activity, AlertTriangle, Download, Loader2, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  CheckForUpdates,
  GetCurrentVersion,
  GetDashboardStats,
  GetGatewayStatus,
} from "../../bindings/token-wails/app/app.js";

interface DashboardStatsShape {
  totalModels: number;
  activeModels: number;
  runningProxies: number;
  availableModels: number;
  computeSharing: {
    enabled: boolean;
    relayRunning: boolean;
    miningActive: boolean;
    earningsToday: number;
  };
}

interface GatewayStatusShape {
  connected: boolean;
  address: string;
  reconnecting: boolean;
  modelCount: number;
}

export default function Dashboard() {
  const { t } = useTranslation();
  const { refresh } = useModels();
  const { setCurrentPage } = useNavigation();
  const { unreadCount } = useErrorLog();
  const [refreshing, setRefreshing] = useState(false);
  const [appVersion, setAppVersion] = useState("dev");
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [trafficStats, setTrafficStats] = useState<TrafficStats>({
    latestRequests: 0,
    totalRequests: 0,
  });
  const [stats, setStats] = useState<DashboardStatsShape | null>(null);
  const [gatewayStatus, setGatewayStatus] = useState<GatewayStatusShape | null>(null);

  const handleTrafficStats = useCallback((stats: TrafficStats) => {
    setTrafficStats(stats);
  }, []);

  // 仪表盘统计 + 网关状态：15s 轮询兜底
  useEffect(() => {
    let mounted = true;
    const load = async () => {
      try {
        const [s, gs] = await Promise.all([GetDashboardStats(), GetGatewayStatus()]);
        if (mounted) {
          setStats(s as unknown as DashboardStatsShape);
          setGatewayStatus(gs as unknown as GatewayStatusShape);
        }
      } catch {
        // ignore
      }
    };
    load();
    const interval = setInterval(load, 15000);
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

  return (
    <div className="px-4 py-2 pb-4 max-w-6xl mx-auto">
      {/* 未登录软提示横幅 */}
      <LoginBanner />

      {/* Refresh / Error log / Update */}
      <div className="flex justify-end mb-4 gap-2">
        {appVersion !== "dev" && (
          <button
            type="button"
            onClick={handleCheckUpdate}
            disabled={checkingUpdate}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-full border border-border hover:bg-accent transition-colors disabled:opacity-50"
          >
            <Download size={12} className={checkingUpdate ? "animate-pulse" : ""} />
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
            <span className="inline-flex items-center justify-center min-w-4 h-4 px-1 rounded-full bg-red-500/90 text-white text-[10px] font-semibold tabular-nums">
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

      {/* Activity line chart（置顶） */}
      <StatCard className="p-0 flex flex-col mb-4">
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
          <TrafficChart className="h-full min-w-0" onStats={handleTrafficStats} />
        </div>
      </StatCard>

      {/* Stats row */}
      {stats && (
        <div className="grid grid-cols-2 xl:grid-cols-4 gap-4 mb-4">
          <StatCard padding="sm">
            <div className="flex flex-col">
              <span className="text-[11px] uppercase tracking-wider text-muted-foreground">
                {t("dashboard.availableModels")}
              </span>
              <span className="text-xl font-semibold mt-1 tabular-nums">
                {stats.availableModels}
                <span className="text-sm text-muted-foreground font-normal">
                  {" "}
                  / {stats.totalModels}
                </span>
              </span>
              <span className="text-xs text-muted-foreground mt-0.5">
                {t("dashboard.activeModels", { count: stats.activeModels })}
              </span>
            </div>
          </StatCard>
          <StatCard padding="sm">
            <div className="flex flex-col">
              <span className="text-[11px] uppercase tracking-wider text-muted-foreground">
                {t("dashboard.runningModels")}
              </span>
              <span className="text-xl font-semibold mt-1 tabular-nums">
                {stats.runningProxies}
              </span>
              <span className="text-xs text-muted-foreground mt-0.5">
                {t("dashboard.forwardingActivity")}
              </span>
            </div>
          </StatCard>
          <StatCard padding="sm">
            <div className="flex flex-col">
              <span className="text-[11px] uppercase tracking-wider text-muted-foreground">
                {t("dashboard.gateway")}
              </span>
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 text-sm font-medium mt-1",
                  gatewayStatus?.connected ? "text-emerald-400" : "text-amber-400",
                )}
              >
                <span
                  className={cn(
                    "w-1.5 h-1.5 rounded-full",
                    gatewayStatus?.connected ? "bg-emerald-400" : "bg-amber-400",
                  )}
                />
                {gatewayStatus?.connected ? t("dashboard.connected") : t("dashboard.disconnected")}
              </span>
              {gatewayStatus?.connected && (
                <span className="text-xs text-muted-foreground mt-0.5">
                  {t("dashboard.gatewayModels", {
                    count: gatewayStatus.modelCount,
                  })}
                </span>
              )}
            </div>
          </StatCard>
          <StatCard padding="sm">
            <div className="flex flex-col">
              <span className="text-[11px] uppercase tracking-wider text-muted-foreground">
                {t("dashboard.computeSharing")}
              </span>
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 text-sm font-medium mt-1",
                  stats.computeSharing.enabled ? "text-emerald-400" : "text-muted-foreground",
                )}
              >
                <span
                  className={cn(
                    "w-1.5 h-1.5 rounded-full",
                    stats.computeSharing.enabled ? "bg-emerald-400" : "bg-foreground/25",
                  )}
                />
                {stats.computeSharing.enabled
                  ? t("dashboard.computeOn")
                  : t("dashboard.computeOff")}
              </span>
            </div>
          </StatCard>
        </div>
      )}
    </div>
  );
}
