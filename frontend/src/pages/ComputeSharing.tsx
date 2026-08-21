import Modal from "@/components/Modal";
import { StatCard } from "@/components/dashboard";
import { type ModelItem, useModels } from "@/contexts/ModelsContext";
import { useNavigation } from "@/contexts/NavigationContext";
import { cn } from "@/lib/utils";
import { Browser } from "@wailsio/runtime";
import { ChevronRight, Cpu, ExternalLink, Globe, RefreshCw, Server } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { GetGatewayStatus } from "../../bindings/token-wails/app/app.js";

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

  const handleSelectModel = (model: ModelItem) => {
    // 改为弹出模型详情弹窗，不再直接跳转详情页
    setDetailModel(model);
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
    <div className="px-4 py-2 pb-10 max-w-4xl mx-auto">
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
      <StatCard padding="sm" className="mb-6">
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
        </div>
      </StatCard>

      {/* 模型列表：只显示网关接口返回的模型 */}
      <section>
        {gatewayModels.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border px-4 py-8 text-center">
              <p className="text-xs text-muted-foreground">{t("dashboard.modelListEmpty")}</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              {gatewayModels.map((model) => {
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
          )}
      </section>

      {/* 模型详情弹窗：点击模型卡片弹出 */}
      <Modal
        open={!!detailModel}
        title={t("computeSharingPage.modelDetailTitle")}
        onClose={() => setDetailModel(null)}
        width="max-w-md"
      >
        {detailModel && (
          <div className="space-y-4">
            {/* 名称 + 状态 */}
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-secondary flex items-center justify-center shrink-0">
                  {detailModel.uri ? <Globe size={18} /> : <Cpu size={18} />}
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold text-foreground truncate">
                    {detailModel.providerName ? (
                      <span className="text-muted-foreground font-normal">
                        {detailModel.providerName}/{" "}
                      </span>
                    ) : null}
                    {detailModel.displayName}
                  </h3>
                  <span className="text-[10px] text-muted-foreground">
                    {detailModel.isActive ? detailModel.source : "inactive"}
                  </span>
                </div>
              </div>
              <span className="shrink-0">
                <span
                  className={cn(
                    "status-dot",
                    !detailModel.isActive
                      ? "bg-foreground/25"
                      : dmRunning && dmAvailable
                        ? "bg-emerald-400 glow-emerald"
                        : dmRunning
                          ? "bg-red-400 glow-red"
                          : "bg-foreground/15",
                  )}
                />
              </span>
            </div>

            {/* 模态标签 */}
            {detailModel.inputModalities.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {detailModel.inputModalities.map((mod) => (
                  <span
                    key={mod}
                    className={cn(
                      "inline-flex items-center px-2 py-0.5 rounded-lg text-[10px] font-medium border",
                      modalityColors[mod] ||
                        "bg-foreground/5 text-muted-foreground border-foreground/10",
                    )}
                  >
                    {mod}
                  </span>
                ))}
              </div>
            )}

            {/* context + 价格 */}
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-xl border border-border/60 bg-secondary/20 px-3 py-2">
                <div className="text-[10px] text-muted-foreground uppercase tracking-wider">
                  {t("computeSharingPage.context")}
                </div>
                <div className="text-sm font-medium text-foreground mt-0.5">
                  {formatContextLength(detailModel.contextLength)}
                </div>
              </div>
              <div className="rounded-xl border border-border/60 bg-secondary/20 px-3 py-2">
                <div className="text-[10px] text-muted-foreground uppercase tracking-wider">
                  {t("computeSharingPage.price")}
                </div>
                <div className="text-sm font-medium text-foreground mt-0.5">
                  ${formatPrice(detailModel.inPrice / 10000)} / $
                  {formatPrice(detailModel.outPrice / 10000)}
                </div>
              </div>
            </div>

            {/* 未激活提示 */}
            {!detailModel.isActive && (
              <button
                type="button"
                onClick={() => Browser.OpenURL(ACTIVATE_URL)}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs rounded-lg bg-foreground/5 text-foreground border border-foreground/10 hover:bg-foreground/10 transition-colors"
              >
                <ExternalLink size={12} />
                {t("dashboard.activateModel")}
              </button>
            )}

            {/* 底部操作 */}
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setDetailModel(null)}
                className="px-4 py-2 rounded-lg border border-border text-xs font-medium hover:bg-accent transition-colors"
              >
                {t("common.close")}
              </button>
              <button
                type="button"
                onClick={() => goToModelDetail(detailModel)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-medium hover:bg-primary/90 transition-colors"
              >
                {t("computeSharingPage.enterDetail")}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
