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
import { Item, ItemActions, ItemContent, ItemMedia, ItemTitle } from "@/components/ui/item";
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
  Link2Icon,
  PlusIcon,
  RefreshCwIcon,
  SearchIcon,
  SquareIcon,
  XIcon,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import {
  GetAllModels,
  GetModelBackendConfig,
  SetModelBackend,
  StopModelProxy,
} from "../../bindings/token-wails/app/app.js";

// 链上激活页面地址
const ACTIVATE_URL = "https://test.computeflux.ai/dashboard";
// DApp 新建模型页（new=1 自动打开新建模型弹窗，type=edge 预选个人/边缘模型）
const DAPP_CREATE_MODEL_URL = "https://test.computeflux.ai/dashboard/models?new=1&type=edge";
// ComputeFlux 自身模型不允许再共享（避免网关循环调用）
const COMPUTEFLUX_PROVIDER_TYPE = 65535;
const PAGE_SIZE = 30;
const BACKEND_KEYS = [
  "ollama",
  "vllm",
  "lmstudio",
  "llamacpp",
  "sglang",
  "openai-compatible",
  "commercial",
] as const;

type LocalBackend = {
  key: (typeof BACKEND_KEYS)[number];
  url: string;
  enabled: boolean;
  providerType: number;
  apiKey: string;
};

async function findModelBackend(modelName: string): Promise<LocalBackend | null> {
  const cfg = (await GetModelBackendConfig(modelName)) as unknown as {
    backends?: Record<
      string,
      { url?: string; enabled?: boolean; providerType?: number; apiKey?: string }
    >;
  };
  const backends = cfg?.backends ?? {};
  const entries = BACKEND_KEYS.flatMap((key) => {
    const backend = backends[key];
    const url = (backend?.url || "").trim();
    if (!backend || !url) return [];
    return [
      {
        key,
        url,
        enabled: !!backend.enabled,
        providerType: backend.providerType || 0,
        apiKey: backend.apiKey || "",
      },
    ];
  });
  return entries.find((entry) => entry.enabled) ?? entries[0] ?? null;
}

function isComputeFluxModel(model: ModelItem): boolean {
  return (
    model.providerType === COMPUTEFLUX_PROVIDER_TYPE ||
    model.providerName === "ComputeFlux" ||
    model.name.toLowerCase().startsWith("computeflux:")
  );
}

function modelIdentifiers(model: ModelItem): string[] {
  const values = new Set<string>();
  for (const raw of [model.name, model.displayName, model.modelID]) {
    const value = (raw || "").trim().toLowerCase();
    if (!value) continue;
    values.add(value);
    const colon = value.indexOf(":");
    if (colon >= 0 && colon < value.length - 1) {
      values.add(value.slice(colon + 1));
    }
  }
  return [...values];
}

function channelModelName(model: ModelItem): string {
  return (model.upstreamName || model.name || "").trim().toLowerCase();
}

function matchesChannelModelName(gatewayModel: ModelItem, candidate: ModelItem): boolean {
  const credential = channelModelName(gatewayModel);
  if (!credential) return false;
  return modelIdentifiers(candidate).includes(credential);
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
  const { models, refresh, refreshRunningProxies, runningProxies, proxyAvailable, selectModel } =
    useModels();
  const [refreshing, setRefreshing] = useState(false);
  // 模型详情弹窗：当前展示的模型
  const [detailModel, setDetailModel] = useState<ModelItem | null>(null);
  // 绑定同名模型弹窗
  const [bindTarget, setBindTarget] = useState<ModelItem | null>(null);
  const [allModels, setAllModels] = useState<ModelItem[]>([]);
  const [bindCandidatesLoading, setBindCandidatesLoading] = useState(false);
  const [binding, setBinding] = useState(false);
  const [stopping, setStopping] = useState<string | null>(null);
  // 列表筛选
  const [query, setQuery] = useState("");
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  useEffect(() => {
    if (!bindTarget) return;
    let mounted = true;
    setAllModels([]);
    setBindCandidatesLoading(true);
    GetAllModels()
      .then((list) => {
        if (mounted) setAllModels((list as unknown as ModelItem[]) || []);
      })
      .catch(() => {
        if (mounted) setAllModels([]);
      })
      .finally(() => {
        if (mounted) setBindCandidatesLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [bindTarget]);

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

  const handleCreateModel = () => {
    Browser.OpenURL(DAPP_CREATE_MODEL_URL);
  };

  const openBindDialog = (model: ModelItem) => {
    setDetailModel(null);
    setBindTarget(model);
  };

  // 算力共享页只展示 DApp 已注册的边缘（Edge）模型
  const edgeModels = useMemo(
    () =>
      models.filter((m) => m.source === "gateway" && m.modelType === 1 && !isComputeFluxModel(m)),
    [models],
  );

  const bindCandidates = useMemo(() => {
    if (!bindTarget) return [];
    const targetIsGateway = bindTarget.source === "gateway";
    return allModels.filter((m) => {
      if (isComputeFluxModel(m)) return false;
      if (targetIsGateway) {
        if (m.source === "gateway") return false;
        return matchesChannelModelName(bindTarget, m);
      }
      if (m.source !== "gateway") return false;
      return matchesChannelModelName(m, bindTarget);
    });
  }, [allModels, bindTarget]);

  const handleBind = async (candidate: ModelItem) => {
    if (!bindTarget || binding) return;
    const targetIsGateway = bindTarget.source === "gateway";
    const gatewayModel = targetIsGateway ? bindTarget : candidate;
    const sourceModel = targetIsGateway ? candidate : bindTarget;
    if (gatewayModel.source !== "gateway" || sourceModel.source === "gateway") {
      toast.error(t("computeSharingPage.bindFailed"));
      return;
    }
    setBinding(true);
    try {
      let result: { error?: string; running?: boolean } | undefined;
      if (sourceModel.source === "provider") {
        const providerType = sourceModel.providerType > 0 ? sourceModel.providerType : 1;
        result = (await SetModelBackend(
          gatewayModel.name,
          "commercial",
          sourceModel.uri || "",
          true,
          providerType,
          "",
        )) as { error?: string; running?: boolean };
      } else {
        const backend = await findModelBackend(sourceModel.name);
        if (!backend) {
          toast.error(t("computeSharingPage.bindMissingBackend"));
          return;
        }
        result = (await SetModelBackend(
          gatewayModel.name,
          backend.key,
          backend.url,
          true,
          backend.providerType,
          backend.apiKey,
        )) as { error?: string; running?: boolean };
      }
      if (result?.error) {
        toast.error(result.error);
        return;
      }
      toast.success(
        t("computeSharingPage.bindSuccess", {
          name: gatewayModel.displayName || gatewayModel.name,
        }),
      );
      setBindTarget(null);
      await Promise.all([refreshRunningProxies(), refresh()]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setBinding(false);
    }
  };

  const handleStop = async (model: ModelItem) => {
    if (stopping) return;
    setStopping(model.name);
    try {
      const cfg = (await GetModelBackendConfig(model.name)) as unknown as {
        backends?: Record<
          string,
          { url?: string; enabled?: boolean; providerType?: number; apiKey?: string }
        >;
      };
      const backends = cfg?.backends ?? {};
      const enabledEntries = Object.entries(backends).filter(([, backend]) => backend?.enabled);
      if (enabledEntries.length === 0) {
        await StopModelProxy(model.name);
      } else {
        for (const [backendKey, backend] of enabledEntries) {
          await SetModelBackend(
            model.name,
            backendKey as Parameters<typeof SetModelBackend>[1],
            backend.url || "",
            false,
            backend.providerType || 0,
            backend.apiKey || "",
          );
        }
      }
      toast.success(t("computeSharingPage.stopSuccess", { name: model.displayName || model.name }));
      setDetailModel(null);
      await Promise.all([refreshRunningProxies(), refresh()]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setStopping(null);
    }
  };

  const filteredModels = useMemo(() => {
    const q = query.trim().toLowerCase();
    return edgeModels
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
  }, [edgeModels, query, runningProxies, proxyAvailable]);

  const visibleModels = filteredModels.slice(0, visibleCount);
  const clearFilters = () => {
    setQuery("");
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
        <Button size="sm" onClick={handleCreateModel}>
          <PlusIcon data-icon="inline-start" />
          {t("computeSharingPage.createModel")}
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

      <LoginBanner />

      {/* 搜索工具栏 */}
      {edgeModels.length > 0 && (
        <div className="flex flex-col gap-2 @xl/page:flex-row @xl/page:items-center">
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
                onClick={clearFilters}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              >
                <XIcon className="size-3.5" />
              </button>
            )}
          </div>
          <span className="shrink-0 text-xs text-muted-foreground">
            {t("computeSharingPage.resultCount", {
              shown: visibleModels.length,
              total: filteredModels.length,
            })}
          </span>
        </div>
      )}

      {/* 模型列表：只展示 DApp 已注册的边缘（Edge）模型；紧凑列表展示更多模型 */}
      {edgeModels.length === 0 ? (
        <Empty className="border border-dashed bg-muted/30">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <CpuIcon />
            </EmptyMedia>
            <EmptyTitle>{t("dashboard.modelListEmpty")}</EmptyTitle>
            <EmptyDescription>{t("computeSharingPage.noShareHint")}</EmptyDescription>
          </EmptyHeader>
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
                    aria-label={t("computeSharingPage.bind")}
                    onClick={() => openBindDialog(model)}
                  >
                    <Link2Icon data-icon="inline-start" />
                    <span className="hidden @md/page:inline">{t("computeSharingPage.bind")}</span>
                  </Button>
                  {shared && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="relative z-20 shrink-0"
                      aria-label={t("computeSharingPage.stop")}
                      disabled={stopping === model.name}
                      onClick={() => handleStop(model)}
                    >
                      {stopping === model.name ? (
                        <Spinner data-icon="inline-start" />
                      ) : (
                        <SquareIcon data-icon="inline-start" />
                      )}
                      <span className="hidden @md/page:inline">{t("computeSharingPage.stop")}</span>
                    </Button>
                  )}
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
                {(dmRunning || dmAvailable) && (
                  <Button
                    variant="outline"
                    disabled={stopping === detailModel.name}
                    onClick={() => handleStop(detailModel)}
                  >
                    {stopping === detailModel.name ? (
                      <Spinner data-icon="inline-start" />
                    ) : (
                      <SquareIcon data-icon="inline-start" />
                    )}
                    {t("computeSharingPage.stop")}
                  </Button>
                )}
                <Button variant="outline" onClick={() => openBindDialog(detailModel)}>
                  <Link2Icon data-icon="inline-start" />
                  {t("computeSharingPage.bind")}
                </Button>
                <Button onClick={() => goToModelDetail(detailModel)}>
                  {t("computeSharingPage.enterDetail")}
                </Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* 绑定同名模型弹窗：选择全部模型中的同名模型完成转发 */}
      <Dialog
        open={bindTarget !== null}
        onOpenChange={(open) => {
          if (!open && !binding) setBindTarget(null);
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{t("computeSharingPage.bindTitle")}</DialogTitle>
            <DialogDescription>
              {t("computeSharingPage.bindDescription", {
                name: bindTarget
                  ? `${bindTarget.providerName ? `${bindTarget.providerName}/` : ""}${bindTarget.displayName || bindTarget.name}`
                  : "",
              })}
            </DialogDescription>
          </DialogHeader>

          {bindTarget && (
            <div className="flex flex-col gap-3">
              <div className="flex flex-col gap-1 rounded-xl border border-border/60 bg-muted/30 px-3 py-2">
                <span className="truncate text-sm font-medium">
                  {bindTarget.displayName || bindTarget.name}
                </span>
                <span className="truncate font-mono text-xs text-muted-foreground">
                  {bindTarget.name}
                </span>
              </div>

              {bindCandidatesLoading ? (
                <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
                  <Spinner />
                  {t("computeSharingPage.bindLoading")}
                </div>
              ) : bindCandidates.length === 0 ? (
                <Empty className="border border-dashed bg-muted/30">
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <CpuIcon />
                    </EmptyMedia>
                    <EmptyTitle>{t("computeSharingPage.bindEmptyTitle")}</EmptyTitle>
                    <EmptyDescription>
                      {t("computeSharingPage.bindEmptyDescription")}
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              ) : (
                <div className="flex max-h-80 flex-col overflow-y-auto rounded-2xl bg-card text-sm ring-1 ring-foreground/5 dark:ring-foreground/10">
                  {bindCandidates.map((candidate) => {
                    const candidateTitle = candidate.providerName
                      ? `${candidate.providerName} / ${candidate.displayName || candidate.name}`
                      : candidate.displayName || candidate.name;
                    const sourceLabel =
                      candidate.source === "gateway"
                        ? t("computeSharingPage.bindSourceGateway")
                        : candidate.source === "provider"
                          ? candidate.providerName || t("computeSharingPage.bindSourceProvider")
                          : t("computeSharingPage.bindSourceLocal");
                    return (
                      <div
                        key={`${candidate.source}:${candidate.name}`}
                        className="flex items-center gap-3 border-b border-border/60 px-3 py-2.5 last:border-b-0"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex min-w-0 items-center gap-2">
                            <span className="truncate font-medium text-foreground">
                              {candidateTitle}
                            </span>
                            {sourceLabel && (
                              <Badge variant="outline" className="shrink-0 text-[10px]">
                                {sourceLabel}
                              </Badge>
                            )}
                          </div>
                          <div className="mt-0.5 truncate font-mono text-xs text-muted-foreground">
                            {candidate.name}
                          </div>
                        </div>
                        <Button
                          size="sm"
                          className="shrink-0"
                          disabled={binding}
                          onClick={() => handleBind(candidate)}
                        >
                          {binding ? (
                            <Spinner data-icon="inline-start" />
                          ) : (
                            <Link2Icon data-icon="inline-start" />
                          )}
                          {t("computeSharingPage.bind")}
                        </Button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" disabled={binding} onClick={() => setBindTarget(null)}>
              {t("common.close")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Page>
  );
}
