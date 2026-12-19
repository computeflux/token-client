import LoginBanner from "@/components/LoginBanner";
import { Page, PageHeader } from "@/components/Page";
import { StatTile } from "@/components/StatTile";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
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
import {
  CpuIcon,
  ExternalLinkIcon,
  GlobeIcon,
  RefreshCwIcon,
  SearchIcon,
  ServerIcon,
  Share2Icon,
  XIcon,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { GetGatewayStatus } from "../../bindings/token-wails/app/app.js";

// 链上激活页面地址
const ACTIVATE_URL = "https://test.computeflux.ai/dashboard";
// DApp 模型共享承接页
const DAPP_SHARE_URL = "https://test.computeflux.ai/share-model";
// ComputeFlux 自身模型不允许再共享（避免网关循环调用）
const COMPUTEFLUX_PROVIDER_TYPE = 65535;
const PAGE_SIZE = 30;
type SourceFilter = "all" | "gateway" | "provider" | "local";
type ScopeFilter = "shared" | "all";
const SOURCE_FILTERS: { key: SourceFilter; labelKey: string }[] = [
  { key: "all", labelKey: "computeSharingPage.sourceAll" },
  { key: "gateway", labelKey: "computeSharingPage.sourceGateway" },
  { key: "provider", labelKey: "computeSharingPage.sourceProvider" },
  { key: "local", labelKey: "computeSharingPage.sourceLocal" },
];
const MODALITY_MASK: Record<string, number> = {
  Text: 0x01,
  Image: 0x02,
  File: 0x04,
  Audio: 0x08,
  Video: 0x10,
};

function isComputeFluxModel(model: ModelItem): boolean {
  return (
    model.providerType === COMPUTEFLUX_PROVIDER_TYPE ||
    model.providerName === "ComputeFlux" ||
    model.name.toLowerCase().startsWith("computeflux:")
  );
}

function modalitiesMask(model: ModelItem): number {
  const mask = model.inputModalities.reduce((acc, m) => acc | (MODALITY_MASK[m] ?? 0), 0);
  return mask || 0x01;
}

/** 链上价格单位为 1e-6 USD → 转换为表单使用的 USD 字符串 */
function priceToUsd(raw: number): string {
  if (!Number.isFinite(raw) || raw <= 0) return "";
  return String(Number((raw / 1_000_000).toFixed(6)));
}

function buildShareUrl(model: ModelItem): string {
  const url = new URL(DAPP_SHARE_URL);
  const sp = url.searchParams;
  sp.set("name", model.name);
  if (model.displayName && model.displayName !== model.name) {
    sp.set("displayName", model.displayName);
  }
  if (model.providerName) sp.set("providerName", model.providerName);
  if (model.modelID && model.modelID !== model.name) sp.set("upstreamName", model.modelID);
  if (model.source) sp.set("source", model.source);
  const colon = model.name.indexOf(":");
  if (colon > 0) sp.set("provider", model.name.slice(0, colon));
  else if (model.providerType > 0) sp.set("providerType", String(model.providerType));
  if (model.contextLength > 0) sp.set("contextLength", String(model.contextLength));
  sp.set("modalities", String(modalitiesMask(model)));
  const inPrice = priceToUsd(model.inPrice);
  const cachedPrice = priceToUsd(model.cachedPrice);
  const outPrice = priceToUsd(model.outPrice);
  if (inPrice) sp.set("inPrice", inPrice);
  if (cachedPrice) sp.set("cachedPrice", cachedPrice);
  if (outPrice) sp.set("outPrice", outPrice);
  if (model.uri) sp.set("uri", model.uri);
  return url.toString();
}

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
  // 列表筛选（默认只看已分享，模型较多时避免一屏铺开）
  const [query, setQuery] = useState("");
  const [scopeFilter, setScopeFilter] = useState<ScopeFilter>("shared");
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>("all");
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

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

  const handleShareToDapp = (model: ModelItem) => {
    Browser.OpenURL(buildShareUrl(model));
    toast.info(t("computeSharingPage.shareToDappHint"));
  };

  const sharing = gatewayStatus?.modelCount ?? 0;
  const connected = !!gatewayStatus?.connected;

  // 算力共享可分享除 ComputeFlux 以外的任意模型（网关 / 厂商 key / 本地），避免循环调用
  const shareableModels = useMemo(() => models.filter((m) => !isComputeFluxModel(m)), [models]);

  // 已分享：代理运行中或已可用（注册到网关隧道）
  const sharedModels = useMemo(
    () => shareableModels.filter((m) => runningProxies.has(m.name) || proxyAvailable.has(m.name)),
    [shareableModels, runningProxies, proxyAvailable],
  );

  const scopedModels = scopeFilter === "shared" ? sharedModels : shareableModels;

  const sourceCounts = useMemo<Record<SourceFilter, number>>(() => {
    const counts: Record<SourceFilter, number> = {
      all: scopedModels.length,
      gateway: 0,
      provider: 0,
      local: 0,
    };
    for (const m of scopedModels) {
      if (m.source === "gateway") counts.gateway++;
      else if (m.source === "provider") counts.provider++;
      else if (m.source === "local") counts.local++;
    }
    return counts;
  }, [scopedModels]);

  const filteredModels = useMemo(() => {
    const q = query.trim().toLowerCase();
    return scopedModels
      .filter((m) => sourceFilter === "all" || m.source === sourceFilter)
      .filter((m) => {
        if (!q) return true;
        return [m.name, m.displayName, m.providerName, m.modelID].some((v) =>
          (v || "").toLowerCase().includes(q),
        );
      })
      .sort((a, b) => {
        const aShared = runningProxies.has(a.name) || proxyAvailable.has(a.name) ? 0 : 1;
        const bShared = runningProxies.has(b.name) || proxyAvailable.has(b.name) ? 0 : 1;
        if (aShared !== bShared) return aShared - bShared;
        const aActive = a.isActive ? 0 : 1;
        const bActive = b.isActive ? 0 : 1;
        if (aActive !== bActive) return aActive - bActive;
        return a.name.localeCompare(b.name);
      });
  }, [scopedModels, sourceFilter, query, runningProxies, proxyAvailable]);

  const visibleModels = filteredModels.slice(0, visibleCount);
  const hasActiveFilters = query.trim() !== "" || sourceFilter !== "all";
  const clearFilters = () => {
    setQuery("");
    setSourceFilter("all");
    setVisibleCount(PAGE_SIZE);
  };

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

      <LoginBanner />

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
          <Badge variant={connected ? "success" : "warning"} className="border-none bg-[none]">
            {connected ? t("dashboard.connected") : t("computeSharingPage.gatewayIdle")}
          </Badge>
        </ItemActions>
      </Item>

      {/* 搜索 / 筛选工具栏 */}
      {shareableModels.length > 0 && (
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-2 @xl/page:flex-row @xl/page:items-center">
            <div className="flex shrink-0 items-center gap-1.5">
              <Button
                size="sm"
                variant={scopeFilter === "shared" ? "secondary" : "ghost"}
                aria-pressed={scopeFilter === "shared"}
                onClick={() => {
                  setScopeFilter("shared");
                  setVisibleCount(PAGE_SIZE);
                }}
              >
                <Share2Icon data-icon="inline-start" />
                {t("computeSharingPage.scopeShared")}
                <span className="font-mono text-xs text-muted-foreground">
                  {sharedModels.length}
                </span>
              </Button>
              <Button
                size="sm"
                variant={scopeFilter === "all" ? "secondary" : "ghost"}
                aria-pressed={scopeFilter === "all"}
                onClick={() => {
                  setScopeFilter("all");
                  setVisibleCount(PAGE_SIZE);
                }}
              >
                <CpuIcon data-icon="inline-start" />
                {t("computeSharingPage.scopeAll")}
                <span className="font-mono text-xs text-muted-foreground">
                  {shareableModels.length}
                </span>
              </Button>
            </div>
            <div className="relative min-w-0 flex-1">
              <SearchIcon className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setVisibleCount(PAGE_SIZE);
                }}
                placeholder={t("computeSharingPage.searchPlaceholder")}
                className="pl-8 pr-8"
              />
              {query && (
                <button
                  type="button"
                  aria-label={t("computeSharingPage.clearSearch")}
                  onClick={() => {
                    setQuery("");
                    setVisibleCount(PAGE_SIZE);
                  }}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                >
                  <XIcon className="size-3.5" />
                </button>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {SOURCE_FILTERS.map(({ key, labelKey }) => (
                <Button
                  key={key}
                  size="sm"
                  variant={sourceFilter === key ? "secondary" : "ghost"}
                  aria-pressed={sourceFilter === key}
                  onClick={() => {
                    setSourceFilter(key);
                    setVisibleCount(PAGE_SIZE);
                  }}
                >
                  {t(labelKey)}
                  <span className="font-mono text-xs text-muted-foreground">
                    {sourceCounts[key]}
                  </span>
                </Button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span>
                {t("computeSharingPage.resultCount", {
                  shown: visibleModels.length,
                  total: filteredModels.length,
                })}
              </span>
              {hasActiveFilters && (
                <Button size="sm" variant="ghost" onClick={clearFilters}>
                  <XIcon data-icon="inline-start" />
                  {t("computeSharingPage.clearFilters")}
                </Button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 模型列表：默认仅展示已分享模型，可切换全部；紧凑列表展示更多模型 */}
      {shareableModels.length === 0 ? (
        <Empty className="border border-dashed bg-muted/30">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <CpuIcon />
            </EmptyMedia>
            <EmptyTitle>{t("dashboard.modelListEmpty")}</EmptyTitle>
            <EmptyDescription>{t("computeSharingPage.noShareHint")}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : scopeFilter === "shared" && sharedModels.length === 0 ? (
        <Empty className="border border-dashed bg-muted/30">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Share2Icon />
            </EmptyMedia>
            <EmptyTitle>{t("computeSharingPage.noSharedTitle")}</EmptyTitle>
            <EmptyDescription>{t("computeSharingPage.noSharedDescription")}</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setScopeFilter("all");
                setVisibleCount(PAGE_SIZE);
              }}
            >
              {t("computeSharingPage.browseAll")}
            </Button>
          </EmptyContent>
        </Empty>
      ) : filteredModels.length === 0 ? (
        <Empty className="border border-dashed bg-muted/30">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <SearchIcon />
            </EmptyMedia>
            <EmptyTitle>{t("computeSharingPage.noResultsTitle")}</EmptyTitle>
            <EmptyDescription>{t("computeSharingPage.noResultsDescription")}</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button variant="outline" size="sm" onClick={clearFilters}>
              {t("computeSharingPage.clearFilters")}
            </Button>
          </EmptyContent>
        </Empty>
      ) : (
        <>
          <div className="flex flex-col overflow-hidden rounded-2xl bg-card text-sm text-card-foreground ring-1 ring-foreground/5 dark:ring-foreground/10">
            {visibleModels.map((model) => {
              const isRunning = runningProxies.has(model.name);
              const isAvailable = proxyAvailable.has(model.name);
              const shared = isRunning || isAvailable;
              const title = `${model.providerName ? `${model.providerName}/ ` : ""}${model.displayName}`;
              return (
                <div
                  key={`${model.source}:${model.name}`}
                  className="relative flex items-center gap-3 border-b border-border/60 px-4 py-2.5 transition-colors last:border-b-0 hover:bg-muted/40"
                >
                  <button
                    type="button"
                    className="absolute inset-0 z-10 outline-none focus-visible:ring-3 focus-visible:ring-inset focus-visible:ring-ring/30"
                    aria-label={title}
                    onClick={() => setDetailModel(model)}
                  />
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground [&_svg]:size-4">
                    {model.uri ? <GlobeIcon /> : <CpuIcon />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="truncate font-medium text-foreground">
                        {model.providerName && (
                          <span className="font-normal text-muted-foreground">
                            {model.providerName}/{" "}
                          </span>
                        )}
                        {model.displayName}
                      </span>
                      {shared && (
                        <Badge variant="success" className="border-none bg-[none] text-[10px]">
                          {t("computeSharingPage.shareOn")}
                        </Badge>
                      )}
                    </div>
                    <div className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                      <span>{model.isActive ? model.source : "inactive"}</span>
                      <span aria-hidden>·</span>
                      <span>{formatContextLength(model.contextLength)}</span>
                      <span aria-hidden>·</span>
                      <span className="font-mono">
                        {`$${formatPrice(model.inPrice / 10000)} / $${formatPrice(model.outPrice / 10000)}`}
                      </span>
                    </div>
                  </div>
                  <span
                    className={cn(
                      "size-2 shrink-0 rounded-full",
                      statusDotClass(model.isActive, isRunning, isAvailable),
                    )}
                    aria-hidden
                  />
                  <Button
                    variant="outline"
                    size="sm"
                    className="relative z-20 shrink-0"
                    aria-label={t("computeSharingPage.shareToDapp")}
                    onClick={() => handleShareToDapp(model)}
                  >
                    <Share2Icon data-icon="inline-start" />
                    <span className="hidden @md/page:inline">
                      {t("computeSharingPage.shareToDapp")}
                    </span>
                  </Button>
                </div>
              );
            })}
          </div>
          {filteredModels.length > visibleModels.length && (
            <div className="flex justify-center">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
              >
                {t("computeSharingPage.loadMore", {
                  count: filteredModels.length - visibleModels.length,
                })}
              </Button>
            </div>
          )}
        </>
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
                <Button variant="outline" onClick={() => handleShareToDapp(detailModel)}>
                  <Share2Icon data-icon="inline-start" />
                  {t("computeSharingPage.shareToDapp")}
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
