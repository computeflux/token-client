import { Page, PageHeader } from "@/components/Page";
import { StatTile } from "@/components/StatTile";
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from "@/components/ui/item";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { type ModelItem, useModels } from "@/contexts/ModelsContext";
import { useNavigation } from "@/contexts/NavigationContext";
import { cn } from "@/lib/utils";
import { Browser } from "@wailsio/runtime";
import { CpuIcon, ExternalLinkIcon, GlobeIcon, RefreshCwIcon, ServerIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { GetGatewayStatus } from "../../bindings/token-wails/app/app.js";

// 链上激活页面地址
const ACTIVATE_URL = "https://test.computeflux.ai/dashboard";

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

interface GatewayStatusShape {
  connected: boolean;
  address: string;
  reconnecting: boolean;
  modelCount: number;
}

/** 运行状态 → 语义色点（不使用原始 Tailwind 颜色） */
function statusDotClass(active: boolean, running: boolean, available: boolean): string {
  if (!active) return "bg-muted-foreground/30";
  if (running && available) return "bg-success";
  if (running) return "bg-destructive";
  return "bg-muted-foreground/30";
}

export default function ComputeSharing() {
  const { t } = useTranslation();
  const { setCurrentPage } = useNavigation();
  const { models, refresh, runningProxies, proxyAvailable, selectModel } = useModels();
  const [refreshing, setRefreshing] = useState(false);
  const [gatewayStatus, setGatewayStatus] = useState<GatewayStatusShape | null>(null);
  // 模型详情弹窗：当前展示的模型
  const [detailModel, setDetailModel] = useState<ModelItem | null>(null);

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

  // 从弹窗进入完整模型详情配置页
  const goToModelDetail = (model: ModelItem) => {
    setDetailModel(null);
    selectModel(model);
    setCurrentPage("model-detail");
  };

  const sharing = gatewayStatus?.modelCount ?? 0;
  const connected = !!gatewayStatus?.connected;

  // 算力共享只显示网关接口返回的模型（过滤掉本地 / 厂商 key 拉取的模型）
  const gatewayModels = models.filter((m) => m.source === "gateway");

  // 详情弹窗模型的运行状态
  const dmRunning = detailModel ? runningProxies.has(detailModel.name) : false;
  const dmAvailable = detailModel ? proxyAvailable.has(detailModel.name) : false;

  return (
    <Page>
      <PageHeader
        title={t("computeSharingPage.title")}
        description={t("computeSharingPage.description")}
      >
        <Button variant="outline" size="sm" disabled={refreshing} onClick={handleRefresh}>
          {refreshing ? (
            <Spinner data-icon="inline-start" />
          ) : (
            <RefreshCwIcon data-icon="inline-start" />
          )}
          {t("dashboard.refresh")}
        </Button>
      </PageHeader>

      {/* 网关 / 分享状态条（仅在算力共享页显示） */}
      <Item variant="outline">
        <ItemMedia variant="icon">
          <ServerIcon />
        </ItemMedia>
        <ItemContent>
          <ItemTitle>{t("computeSharingPage.shareStatus")}</ItemTitle>
          <ItemDescription>
            {t("computeSharingPage.sharedModels", { count: sharing })}
          </ItemDescription>
        </ItemContent>
        <ItemActions>
          <Badge variant={connected ? "success" : "warning"}>
            {connected ? t("dashboard.connected") : t("computeSharingPage.gatewayIdle")}
          </Badge>
        </ItemActions>
      </Item>

      {/* 模型列表：只显示网关接口返回的模型 */}
      {gatewayModels.length === 0 ? (
        <Empty className="border border-dashed bg-muted/30">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <CpuIcon />
            </EmptyMedia>
            <EmptyTitle>{t("dashboard.modelListEmpty")}</EmptyTitle>
            <EmptyDescription>{t("computeSharingPage.noShareHint")}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="grid grid-cols-1 gap-3 @xl/page:grid-cols-2 @3xl/page:grid-cols-3">
          {gatewayModels.map((model) => {
            const isRunning = runningProxies.has(model.name);
            const isAvailable = proxyAvailable.has(model.name);
            const title = `${model.providerName ? `${model.providerName}/ ` : ""}${model.displayName}`;
            return (
              <Card
                key={model.id}
                size="sm"
                className="relative transition-colors hover:ring-foreground/15"
              >
                <button
                  type="button"
                  className="absolute inset-0 z-10 rounded-[inherit] outline-none focus-visible:ring-3 focus-visible:ring-ring/30"
                  aria-label={title}
                  onClick={() => setDetailModel(model)}
                />
                <CardHeader>
                  <CardTitle className="flex min-w-0 items-center gap-2.5">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground [&_svg]:size-4">
                      {model.uri ? <GlobeIcon /> : <CpuIcon />}
                    </span>
                    <span className="truncate">
                      {model.providerName && (
                        <span className="font-normal text-muted-foreground">
                          {model.providerName}/{" "}
                        </span>
                      )}
                      {model.displayName}
                    </span>
                  </CardTitle>
                  <CardDescription className="pl-11 text-xs">
                    {model.isActive ? model.source : "inactive"}
                  </CardDescription>
                  <CardAction>
                    <span
                      className={cn(
                        "mt-1 flex size-2 rounded-full",
                        statusDotClass(model.isActive, isRunning, isAvailable),
                      )}
                      aria-hidden
                    />
                  </CardAction>
                </CardHeader>
                <CardContent className="grid grid-cols-2 gap-2">
                  <StatTile
                    label={t("computeSharingPage.context")}
                    value={formatContextLength(model.contextLength)}
                  />
                  <StatTile
                    label={t("computeSharingPage.price")}
                    value={`$${formatPrice(model.inPrice / 10000)} / $${formatPrice(model.outPrice / 10000)}`}
                    valueClassName="font-mono text-xs font-medium"
                  />
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* 模型详情弹窗：点击模型卡片弹出 */}
      <Dialog open={detailModel !== null} onOpenChange={(open) => !open && setDetailModel(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("computeSharingPage.modelDetailTitle")}</DialogTitle>
            <DialogDescription>
              {detailModel
                ? `${detailModel.providerName ? `${detailModel.providerName}/ ` : ""}${detailModel.displayName}`
                : ""}
            </DialogDescription>
          </DialogHeader>

          {detailModel && (
            <div className="flex flex-col gap-4">
              {/* 名称 + 状态 */}
              <Item variant="muted" size="sm">
                <ItemMedia variant="icon">
                  {detailModel.uri ? <GlobeIcon /> : <CpuIcon />}
                </ItemMedia>
                <ItemContent>
                  <ItemTitle className="truncate">{detailModel.displayName}</ItemTitle>
                  <ItemDescription className="text-xs">
                    {detailModel.isActive ? detailModel.source : "inactive"}
                  </ItemDescription>
                </ItemContent>
                <ItemActions>
                  <span
                    className={cn(
                      "size-2 shrink-0 rounded-full",
                      statusDotClass(detailModel.isActive, dmRunning, dmAvailable),
                    )}
                    aria-hidden
                  />
                </ItemActions>
              </Item>

              {/* 模态标签 */}
              {detailModel.inputModalities.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {detailModel.inputModalities.map((mod) => (
                    <Badge key={mod} variant="secondary">
                      {mod}
                    </Badge>
                  ))}
                </div>
              )}

              {/* context + 价格 */}
              <div className="grid grid-cols-2 gap-2">
                <StatTile
                  label={t("computeSharingPage.context")}
                  value={formatContextLength(detailModel.contextLength)}
                />
                <StatTile
                  label={t("computeSharingPage.price")}
                  value={`$${formatPrice(detailModel.inPrice / 10000)} / $${formatPrice(detailModel.outPrice / 10000)}`}
                  valueClassName="font-mono text-sm font-medium"
                />
              </div>

              {/* 未激活提示 */}
              {!detailModel.isActive && (
                <Button
                  variant="outline"
                  className="w-full"
                  onClick={() => Browser.OpenURL(ACTIVATE_URL)}
                >
                  <ExternalLinkIcon data-icon="inline-start" />
                  {t("dashboard.activateModel")}
                </Button>
              )}

              <DialogFooter>
                <Button variant="outline" onClick={() => setDetailModel(null)}>
                  {t("common.close")}
                </Button>
                <Button onClick={() => goToModelDetail(detailModel)}>
                  {t("computeSharingPage.enterDetail")}
                </Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </Page>
  );
}
