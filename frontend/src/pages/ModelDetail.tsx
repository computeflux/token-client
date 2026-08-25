import { StatCard } from "@/components/dashboard";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useModels } from "@/contexts/ModelsContext";
import { useNavigation } from "@/contexts/NavigationContext";
import { cn } from "@/lib/utils";
import { Browser } from "@wailsio/runtime";
import { ChevronLeft, Cpu, ExternalLink, Globe, Link2, Loader2, Play, Square } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import {
  CheckModelBackend,
  GetAvailableProviders,
  GetModelBackendConfig,
  SetModelBackend,
} from "../../bindings/token-wails/app/app.js";

// 链上激活页面地址
const ACTIVATE_URL = "https://test.computeflux.ai/dashboard";

const modalityColors: Record<string, string> = {
  Text: "bg-blue-500/10 text-blue-400 border-blue-500/20",
  Image: "bg-purple-500/10 text-purple-400 border-purple-500/20",
  File: "bg-amber-500/10 text-amber-400 border-amber-500/20",
  Audio: "bg-emerald-500/10 text-emerald-400 border-emerald-500/20",
  Video: "bg-rose-500/10 text-rose-400 border-rose-500/20",
};

const BACKENDS = [
  { key: "ollama", label: "Ollama", defaultPort: "11434" },
  { key: "vllm", label: "vLLM", defaultPort: "8000" },
  { key: "lmstudio", label: "LM Studio", defaultPort: "1234" },
  { key: "llamacpp", label: "llama.cpp", defaultPort: "8080" },
  { key: "commercial", label: "Forwarding", defaultPort: "" },
] as const;

// 厂家选项：先静态兜底（老配置），运行时用 GetAvailableProviders 动态刷新
// （后端 ProviderRegistry 新增厂家会自动出现在这里，无需改前端代码）
const PROVIDER_OPTIONS: { value: number; label: string }[] = [
  { value: 1, label: "OpenAI" },
  { value: 2, label: "Claude" },
  { value: 3, label: "Gemini" },
  { value: 4, label: "DeepSeek" },
  { value: 5, label: "Mistral" },
  { value: 6, label: "Cohere" },
  { value: 7, label: "Meta" },
  { value: 8, label: "xAI" },
  { value: 9, label: "Groq" },
  { value: 10, label: "Together" },
  { value: 11, label: "Fireworks" },
  { value: 12, label: "Azure" },
  { value: 13, label: "Perplexity" },
  { value: 14, label: "Baidu" },
  { value: 15, label: "Zhipu" },
  { value: 16, label: "Doubao" },
  { value: 17, label: "Moonshot" },
  { value: 18, label: "Yi" },
  { value: 19, label: "Baichuan" },
  { value: 20, label: "SenseTime" },
  { value: 21, label: "MiniMax" },
] as const;

interface BackendState {
  url: string;
  enabled: boolean;
  localURL?: string;
  providerType?: number;
  apiKey?: string;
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

function formatDuration(totalSeconds: number) {
  const h = Math.floor(totalSeconds / 3600)
    .toString()
    .padStart(2, "0");
  const m = Math.floor((totalSeconds % 3600) / 60)
    .toString()
    .padStart(2, "0");
  const s = (totalSeconds % 60).toString().padStart(2, "0");
  return `${h}:${m}:${s}`;
}

export default function ModelDetail() {
  const { t } = useTranslation();
  const {
    selectedModel,
    selectModel,
    refreshRunningProxies,
    runningProxies,
    proxyAvailable,
    forwardingStartTimes,
  } = useModels();
  const { setCurrentPage } = useNavigation();
  const m = selectedModel;
  const [activeTab, setActiveTab] = useState<string>("ollama");
  const [backends, setBackends] = useState<Record<string, BackendState>>({});
  const [savedUrls, setSavedUrls] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [providerOptions, setProviderOptions] =
    useState<{ value: number; label: string }[]>(PROVIDER_OPTIONS);

  // Drag-to-scroll state for backend tabs
  const tabsRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const dragRef = useRef<{
    isDragging: boolean;
    startX: number;
    scrollLeft: number;
    moved: boolean;
  }>({
    isDragging: false,
    startX: 0,
    scrollLeft: 0,
    moved: false,
  });

  // Scroll active backend tab into view, keeping adjacent tabs visible
  useEffect(() => {
    const container = tabsRef.current;
    const el = tabRefs.current[activeTab];
    if (!container || !el) return;

    const containerRect = container.getBoundingClientRect();
    const elRect = el.getBoundingClientRect();
    const target =
      container.scrollLeft +
      elRect.left -
      containerRect.left -
      (containerRect.width - elRect.width) / 2;
    const maxScroll = container.scrollWidth - container.clientWidth;
    container.scrollTo({
      left: Math.max(0, Math.min(target, maxScroll)),
      behavior: "smooth",
    });
  }, [activeTab]);

  // 运行时拉取厂家列表：后端 ProviderRegistry 新增厂家后自动出现
  useEffect(() => {
    (async () => {
      try {
        const specs = (await GetAvailableProviders()) as { ID: number; Name: string }[];
        if (!specs?.length) return;
        const merged = new Map<number, string>();
        for (const s of specs) merged.set(s.ID, s.Name);
        for (const o of PROVIDER_OPTIONS) if (!merged.has(o.value)) merged.set(o.value, o.label);
        setProviderOptions([...merged.entries()].map(([value, label]) => ({ value, label })));
      } catch {
        // 拉取失败时保留静态兜底列表
      }
    })();
  }, []);

  // Forwarding timer
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, []);

  const elapsed = m ? Math.floor((now - (forwardingStartTimes[m.name] || now)) / 1000) : 0;

  useEffect(() => {
    if (!m) return;
    (async () => {
      try {
        const cfg = await GetModelBackendConfig(m.name);
        const state: Record<string, BackendState> = {};
        let activeBackend = "";
        for (const bt of BACKENDS) {
          const bc = cfg.backends?.[bt.key];
          const isCommercial = bt.key === "commercial";
          state[bt.key] = {
            url:
              bc?.url ||
              (isCommercial ? "https://api.openai.com" : `http://localhost:${bt.defaultPort}`),
            enabled: bc?.enabled || false,
            providerType: bc?.providerType || 1,
            apiKey: bc?.apiKey || "",
          };
          if (bc?.enabled) activeBackend = bt.key;
        }
        setBackends(state);
        const urls: Record<string, string> = {};
        for (const bt of BACKENDS) {
          urls[bt.key] = state[bt.key]?.url || `http://localhost:${bt.defaultPort}`;
        }
        setSavedUrls(urls);

        if (activeBackend) setActiveTab(activeBackend);
      } catch {
        const state: Record<string, BackendState> = {};
        const urls: Record<string, string> = {};
        for (const bt of BACKENDS) {
          const isCommercial = bt.key === "commercial";
          state[bt.key] = {
            url: isCommercial ? "https://api.openai.com" : `http://localhost:${bt.defaultPort}`,
            enabled: false,
            providerType: 1,
            apiKey: "",
          };
          urls[bt.key] = isCommercial
            ? "https://api.openai.com"
            : `http://localhost:${bt.defaultPort}`;
        }
        setBackends(state);
        setSavedUrls(urls);
      }
    })();
  }, [m]);

  const forwardingActive = m ? runningProxies.has(m.name) : false;
  const forwardingAvailable = m ? proxyAvailable.has(m.name) : false;

  const handleSave = async (backend: string, url: string, enabled: boolean) => {
    if (!m) return { running: false, error: "" };
    setSaving(true);
    try {
      const isCommercial = backend === "commercial";
      const providerType = isCommercial ? current?.providerType || 1 : 0;
      const apiKey = isCommercial ? current?.apiKey || "" : "";
      const result: any = await SetModelBackend(
        m.name,
        backend,
        url,
        enabled,
        providerType,
        apiKey,
      );
      if (enabled && result?.localURL) {
        setBackends((prev) => ({
          ...prev,
          [backend]: { ...prev[backend], localURL: result.localURL },
        }));
      }
      setSavedUrls((prev) => ({ ...prev, [backend]: url }));
      return {
        running: !!result?.running,
        error: result?.error || "",
      };
    } catch (err) {
      toast.error("Save failed: " + String(err));
      return { running: false, error: String(err) };
    } finally {
      setSaving(false);
    }
  };

  const updateBackend = (key: string, patch: Partial<BackendState>) => {
    setBackends((prev) => ({
      ...prev,
      [key]: { ...prev[key], ...patch },
    }));
  };

  const handleBack = () => {
    selectModel(null);
    setCurrentPage("dashboard");
  };

  const handleToggleForwarding = async () => {
    if (!m || !current) return;
    const newEnabled = !current.enabled;

    if (newEnabled && activeTab !== "commercial") {
      const check = await CheckModelBackend(m.name, activeTab, current.url);
      if (!check.ok) {
        toast.error(check.message || "Model not available");
        return;
      }
      toast.success(check.message);
    }

    updateBackend(activeTab, { enabled: newEnabled });
    const result = await handleSave(activeTab, current.url, newEnabled);
    await refreshRunningProxies();

    if (newEnabled && !result.running) {
      updateBackend(activeTab, { enabled: false });
      toast.error(result.error || "Model unreachable, forwarding not started");
    }
  };

  if (!m) {
    return (
      <div className="flex justify-center py-20">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground/50" />
      </div>
    );
  }

  const current = backends[activeTab];
  const isRunning = forwardingActive && current?.enabled;

  if (!current) {
    return (
      <div className="mx-auto px-6 py-6 max-w-3xl">
        <div className="flex justify-center py-16">
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto px-6 py-4 max-w-3xl">
      {/* Model info card */}
      <StatCard padding="lg" className="mb-5">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="w-14 h-14 rounded-2xl bg-secondary flex items-center justify-center">
              {m.uri ? <Globe size={26} /> : <Cpu size={26} />}
            </div>
            <div>
              <h2 className="text-lg font-bold text-foreground">
                {m.providerName ? (
                  <>
                    <span className="text-muted-foreground font-medium">{m.providerName}</span>
                    <span className="text-muted-foreground/30 mx-1">/</span>
                  </>
                ) : null}
                {m.displayName || m.name}
              </h2>
              {m.inputModalities.length > 0 && (
                <div className="flex items-center gap-1.5 mt-2">
                  {m.inputModalities.map((mod) => (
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
              {/* 未激活提示 */}
              {!m.isActive && (
                <div className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-foreground/30 shrink-0" />
                  {t("dashboard.modelNotActive")}
                </div>
              )}
            </div>
          </div>
          <div className="text-right shrink-0">
            <div className="text-xs text-muted-foreground">
              {formatContextLength(m.contextLength)} context
            </div>
            <div className="text-[11px] text-muted-foreground/60 mt-1">
              ${formatPrice(m.inPrice / 10000)} / ${formatPrice(m.outPrice / 10000)}
            </div>
          </div>
        </div>

        {/* 未激活：前往链上激活 */}
        {!m.isActive && (
          <button
            type="button"
            onClick={() => Browser.OpenURL(ACTIVATE_URL)}
            className="mt-4 w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs rounded-lg bg-foreground/5 text-foreground border border-foreground/10 hover:bg-foreground/10 transition-colors"
          >
            <ExternalLink size={12} />
            {t("dashboard.activateModel")}
          </button>
        )}
      </StatCard>

      {/* Floating forwarding control */}
      <div className="fixed bottom-3 right-3 z-40">
        <button
          type="button"
          onClick={handleToggleForwarding}
          disabled={saving}
          className="inline-flex items-center gap-2 px-4 py-3 rounded-lg bg-primary/95 text-primary-foreground shadow-lg transition-colors disabled:opacity-50"
        >
          {forwardingActive && forwardingAvailable ? (
            <>
              <Square size={14} />
              <span className="text-sm font-medium tabular-nums">{formatDuration(elapsed)}</span>
            </>
          ) : forwardingActive ? (
            <span className="text-sm font-medium">{t("modelDetail.reconnecting")}</span>
          ) : current.enabled ? (
            <span className="text-sm font-medium">{t("modelDetail.starting")}</span>
          ) : (
            <Play size={16} />
          )}
        </button>
      </div>

      {/* Backend config card */}
      <StatCard padding="lg">
        <div className="flex items-center gap-2 mb-5">
          <Link2 size={16} className="text-muted-foreground" />
          <span className="text-sm font-medium text-foreground">
            {t("modelDetail.backendConfig")}
          </span>
        </div>

        {/* Segment tabs */}
        <div
          ref={tabsRef}
          className="segment-control mb-6 w-full cursor-grab"
          onMouseDown={(e) => {
            if (!tabsRef.current) return;
            dragRef.current = {
              isDragging: true,
              startX: e.pageX - tabsRef.current.offsetLeft,
              scrollLeft: tabsRef.current.scrollLeft,
              moved: false,
            };
            tabsRef.current.style.cursor = "grabbing";
          }}
          onMouseMove={(e) => {
            if (!dragRef.current.isDragging || !tabsRef.current) return;
            const x = e.pageX - tabsRef.current.offsetLeft;
            const walk = x - dragRef.current.startX;
            if (Math.abs(walk) > 3) dragRef.current.moved = true;
            tabsRef.current.scrollLeft = dragRef.current.scrollLeft - walk;
          }}
          onMouseUp={() => {
            dragRef.current.isDragging = false;
          }}
          onMouseLeave={() => {
            dragRef.current.isDragging = false;
          }}
          onTouchStart={(e) => {
            if (!tabsRef.current) return;
            dragRef.current = {
              isDragging: true,
              startX: e.touches[0].pageX - tabsRef.current.offsetLeft,
              scrollLeft: tabsRef.current.scrollLeft,
              moved: false,
            };
          }}
          onTouchMove={(e) => {
            if (!dragRef.current.isDragging || !tabsRef.current) return;
            const x = e.touches[0].pageX - tabsRef.current.offsetLeft;
            const walk = x - dragRef.current.startX;
            if (Math.abs(walk) > 3) dragRef.current.moved = true;
            tabsRef.current.scrollLeft = dragRef.current.scrollLeft - walk;
          }}
          onTouchEnd={() => {
            dragRef.current.isDragging = false;
          }}
        >
          {BACKENDS.map((bt) => (
            <button
              ref={(el) => {
                tabRefs.current[bt.key] = el;
              }}
              key={bt.key}
              type="button"
              onClick={() => {
                if (dragRef.current.moved) return;
                if (!forwardingActive) setActiveTab(bt.key);
              }}
              disabled={forwardingActive && activeTab !== bt.key}
              data-active={activeTab === bt.key}
              className="segment-control-item py-2 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {bt.key === "commercial" ? t("modelDetail.commercial") : bt.label}
              {m && runningProxies.has(m.name) && activeTab === bt.key && (
                <span className="ml-1.5 w-1.5 h-1.5 rounded-lg bg-emerald-400 inline-block align-middle" />
              )}
            </button>
          ))}
        </div>

        {/* Backend header */}
        <div className="flex items-center justify-between mb-5">
          <div className="text-sm font-medium text-foreground">
            {t("modelDetail.backendSuffix", {
              backend:
                activeTab === "commercial"
                  ? t("modelDetail.commercial")
                  : BACKENDS.find((b) => b.key === activeTab)?.label,
            })}
          </div>
        </div>

        {/* URL input */}
        <label className="text-[11px] font-medium text-muted-foreground mb-1.5 block uppercase tracking-wider">
          {activeTab === "commercial" ? t("modelDetail.providerBaseURL") : "Local URL"}
        </label>
        <Input
          value={current.url}
          onChange={(e) => updateBackend(activeTab, { url: e.target.value })}
          onBlur={() => {
            if (current.url !== savedUrls[activeTab]) {
              handleSave(activeTab, current.url, current.enabled);
            }
          }}
          placeholder={
            activeTab === "commercial" ? "https://api.openai.com" : "http://localhost:11434"
          }
          aria-label={activeTab === "commercial" ? t("modelDetail.providerBaseURL") : "Local URL"}
          className="h-10 text-sm font-mono bg-secondary/50 border-border"
          disabled={saving || isRunning}
        />

        {/* Commercial provider options */}
        {activeTab === "commercial" && (
          <div className="mt-4 space-y-4">
            <div>
              <label className="text-[11px] font-medium text-muted-foreground mb-1.5 block uppercase tracking-wider">
                {t("modelDetail.provider")}
              </label>
              <Select
                value={String(current.providerType)}
                onValueChange={(v) =>
                  updateBackend(activeTab, {
                    providerType: Number(v),
                  })
                }
                disabled={isRunning}
              >
                <SelectTrigger
                  aria-label={t("modelDetail.provider")}
                  className="h-10 w-full bg-secondary/50 border-border"
                >
                  <SelectValue placeholder={t("modelDetail.provider")} />
                </SelectTrigger>
                <SelectContent>
                  {providerOptions.map((opt) => (
                    <SelectItem key={opt.value} value={String(opt.value)}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="text-[11px] font-medium text-muted-foreground mb-1.5 block uppercase tracking-wider">
                {t("modelDetail.apiKey")}
              </label>
              <Input
                type="password"
                value={current.apiKey || ""}
                onChange={(e) => updateBackend(activeTab, { apiKey: e.target.value })}
                onBlur={() => handleSave(activeTab, current.url, current.enabled)}
                placeholder={t("modelDetail.apiKeyPlaceholder")}
                aria-label={t("modelDetail.apiKey")}
                className="h-10 text-sm font-mono bg-secondary/50 border-border"
                disabled={saving || isRunning}
              />
            </div>
          </div>
        )}

        {/* Status */}
        <div className="mt-5 flex items-center gap-2 text-xs">
          {forwardingActive && forwardingAvailable ? (
            <>
              <span className="status-dot status-dot-pulse bg-emerald-400" />
              <span className="text-muted-foreground">
                {t("modelDetail.forwardingTo", {
                  name: m.displayName || m.name,
                  url: current.url,
                })}
              </span>
            </>
          ) : forwardingActive ? (
            <>
              <span className="status-dot status-dot-pulse bg-amber-400" />
              <span className="text-muted-foreground">
                {t("modelDetail.proxyRunningUnavailable")}
              </span>
            </>
          ) : current.enabled ? (
            <>
              <Loader2 size={12} className="animate-spin text-muted-foreground" />
              <span className="text-muted-foreground">{t("modelDetail.startingProxy")}</span>
            </>
          ) : (
            <>
              <span className="status-dot bg-foreground/15" />
              <span className="text-muted-foreground">{t("modelDetail.forwardingDisabled")}</span>
            </>
          )}
        </div>
      </StatCard>
    </div>
  );
}
