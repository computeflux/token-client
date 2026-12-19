import LoginBanner from "@/components/LoginBanner";
import { Page, PageHeader } from "@/components/Page";
import { TrafficChart } from "@/components/TrafficChart";
import type { TrafficStats } from "@/components/TrafficChart";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { useErrorLog } from "@/contexts/ErrorLogContext";
import { useModels } from "@/contexts/ModelsContext";
import { useNavigation } from "@/contexts/NavigationContext";
import { cn } from "@/lib/utils";
import {
  ActivityIcon,
  AlertTriangleIcon,
  CpuIcon,
  DownloadIcon,
  RefreshCwIcon,
  ServerIcon,
  Share2Icon,
} from "lucide-react";
import { type ReactNode, useCallback, useEffect, useState } from "react";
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

function StatCard({
  label,
  icon,
  value,
  meta,
}: {
  label: string;
  icon: ReactNode;
  value: ReactNode;
  meta?: ReactNode;
}) {
  return (
    <Card size="sm">
      <CardHeader>
        <CardDescription className="font-heading text-xs font-medium tracking-wider text-muted-foreground uppercase">
          {label}
        </CardDescription>
        <CardAction>
          <span className="flex size-9 items-center justify-center rounded-xl bg-muted text-muted-foreground [&_svg]:size-4">
            {icon}
          </span>
        </CardAction>
        <CardTitle className="font-heading text-3xl font-semibold tracking-tight tabular-nums">
          {value}
        </CardTitle>
      </CardHeader>
      {meta ? (
        <CardContent className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          {meta}
        </CardContent>
      ) : null}
    </Card>
  );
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

  const handleTrafficStats = useCallback((next: TrafficStats) => {
    setTrafficStats(next);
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

  const connected = !!gatewayStatus?.connected;
  const computeEnabled = !!stats?.computeSharing.enabled;

  return (
    <Page>
      <PageHeader
        title={t("sidebar.dashboard")}
        description={t("dashboard.description")}
        eyebrow={
          <Badge variant="outline" className="gap-1.5 font-mono text-xs font-normal">
            <span
              className={cn("size-1.5 rounded-full", connected ? "bg-success" : "bg-warning")}
              aria-hidden
            />
            <span>{connected ? t("dashboard.connected") : t("dashboard.disconnected")}</span>
            <span aria-hidden>·</span>
            <span>v{appVersion}</span>
          </Badge>
        }
      >
        {appVersion !== "dev" && (
          <Button variant="outline" size="sm" disabled={checkingUpdate} onClick={handleCheckUpdate}>
            {checkingUpdate ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <DownloadIcon data-icon="inline-start" />
            )}
            {t("dashboard.checkUpdate")}
          </Button>
        )}
        <Button variant="outline" size="sm" onClick={() => setCurrentPage("error-log")}>
          <AlertTriangleIcon data-icon="inline-start" />
          {t("sidebar.errorLog")}
          {unreadCount > 0 && (
            <Badge variant="destructive">{unreadCount > 99 ? "99+" : unreadCount}</Badge>
          )}
        </Button>
        <Button variant="outline" size="sm" disabled={refreshing} onClick={handleRefresh}>
          {refreshing ? (
            <Spinner data-icon="inline-start" />
          ) : (
            <RefreshCwIcon data-icon="inline-start" />
          )}
          {t("dashboard.refresh")}
        </Button>
      </PageHeader>

      {/* 未登录软提示横幅 */}
      <LoginBanner />

      {/* Activity line chart（置顶） */}
      <Card>
        <CardHeader>
          <CardTitle>{t("dashboard.forwardingActivity")}</CardTitle>
          <CardDescription>
            {t("dashboard.currentRequests", { count: trafficStats.latestRequests })}
          </CardDescription>
          <CardAction>
            <Badge variant="secondary" className="font-mono font-normal tabular-nums">
              {t("dashboard.totalRequests", { count: trafficStats.totalRequests })}
            </Badge>
          </CardAction>
        </CardHeader>
        <TrafficChart
          className="aspect-[1/0.35] max-h-64 min-h-32 w-full"
          onStats={handleTrafficStats}
        />
      </Card>

      {/* Stats row */}
      {stats ? (
        <div className="grid grid-cols-1 gap-3 @md/page:grid-cols-2 @3xl/page:grid-cols-4">
          <StatCard
            label={t("dashboard.availableModels")}
            icon={<CpuIcon />}
            value={
              <>
                {stats.availableModels}
                <span className="text-base font-normal text-muted-foreground">
                  {" "}
                  / {stats.totalModels}
                </span>
              </>
            }
            meta={
              <Badge variant="secondary">
                {t("dashboard.activeModels", { count: stats.activeModels })}
              </Badge>
            }
          />

          <StatCard
            label={t("dashboard.runningModels")}
            icon={<ActivityIcon />}
            value={stats.runningProxies}
            meta={t("dashboard.forwardingActivity")}
          />

          <StatCard
            label={t("dashboard.gateway")}
            icon={<ServerIcon />}
            value={
              <span className="flex items-center gap-2 text-base font-semibold tracking-tight">
                <span
                  className={cn("size-2 rounded-full", connected ? "bg-success" : "bg-warning")}
                  aria-hidden
                />
                {connected ? t("dashboard.connected") : t("dashboard.disconnected")}
              </span>
            }
            meta={
              connected
                ? t("dashboard.gatewayModels", { count: gatewayStatus?.modelCount ?? 0 })
                : undefined
            }
          />

          <StatCard
            label={t("dashboard.computeSharing")}
            icon={<Share2Icon />}
            value={
              <span className="flex items-center gap-2 text-base font-semibold tracking-tight">
                <span
                  className={cn(
                    "size-2 rounded-full",
                    computeEnabled ? "bg-success" : "bg-muted-foreground/40",
                  )}
                  aria-hidden
                />
                {computeEnabled ? t("dashboard.computeOn") : t("dashboard.computeOff")}
              </span>
            }
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 @md/page:grid-cols-2 @3xl/page:grid-cols-4">
          <Skeleton className="h-32" />
          <Skeleton className="h-32" />
          <Skeleton className="h-32" />
          <Skeleton className="h-32" />
        </div>
      )}
    </Page>
  );
}
