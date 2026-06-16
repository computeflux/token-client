import { useState, useEffect, useCallback } from "react";
import { useModels } from "@/contexts/ModelsContext";
import {
  Loader2,
  Cpu,
  Globe,
  Play,
  Square,
  Link2,
  RefreshCw,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import {
  GetModelBackendConfig,
  SetModelBackend,
  CheckModelBackend,
} from "../../bindings/token-wails/app";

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
] as const;

interface BackendState {
  url: string;
  enabled: boolean;
  localURL?: string;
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

// ── Model Detail ───────────────────────────────────────────

function ModelDetail() {
  const {
    selectedModel,
    selectModel,
    refreshRunningProxies,
    runningProxies,
    proxyAvailable,
  } = useModels();
  const m = selectedModel;
  const [activeTab, setActiveTab] = useState<string>("ollama");
  const [backends, setBackends] = useState<Record<string, BackendState>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!m) return;
    (async () => {
      try {
        const cfg = await GetModelBackendConfig(m.name);
        const state: Record<string, BackendState> = {};
        let activeBackend = "";
        for (const bt of BACKENDS) {
          const bc = cfg.backends?.[bt.key];
          state[bt.key] = {
            url: bc?.url || `http://localhost:${bt.defaultPort}`,
            enabled: bc?.enabled || false,
          };
          if (bc?.enabled) activeBackend = bt.key;
        }
        setBackends(state);
        if (activeBackend) setActiveTab(activeBackend);
      } catch {
        const state: Record<string, BackendState> = {};
        for (const bt of BACKENDS) {
          state[bt.key] = {
            url: `http://localhost:${bt.defaultPort}`,
            enabled: false,
          };
        }
        setBackends(state);
      }
    })();
  }, [m]);

  // 是否有后端正在转发
  const forwardingActive = m ? runningProxies.has(m.name) : false;

  const handleSave = async (backend: string, url: string, enabled: boolean) => {
    if (!m) return;
    setSaving(true);
    try {
      const result: any = await SetModelBackend(m.name, backend, url, enabled);
      if (enabled && result?.localURL) {
        setBackends((prev) => ({
          ...prev,
          [backend]: { ...prev[backend], localURL: result.localURL },
        }));
      }
      toast.success(`${BACKENDS.find((b) => b.key === backend)?.label} saved`);
    } catch (err) {
      toast.error("Save failed: " + String(err));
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

  if (!m) return null;

  const current = backends[activeTab];

  // 如果当前 tab 数据未加载，显示 loading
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
    <div className="mx-auto px-6 py-6 max-w-3xl">
      <button
        onClick={() => selectModel(null)}
        className="text-xs text-muted-foreground hover:text-foreground mb-4 flex items-center gap-1"
      >
        ← Back to all models
      </button>

      {/* Model info card */}
      <div
        className={`rounded-xl border p-5 mb-4 ${
          m.isActive
            ? "border-foreground/12 bg-background"
            : "border-foreground/6 bg-muted/20"
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-lg bg-foreground/5 flex items-center justify-center">
              {m.uri ? <Globe size={22} /> : <Cpu size={22} />}
            </div>
            <div>
              <h2 className="text-sm font-bold text-foreground">
                {m.providerName ? (
                  <>
                    <span className="text-foreground/60 font-medium">
                      {m.providerName}
                    </span>
                    <span className="text-foreground/30 mx-1">/</span>
                  </>
                ) : null}
                {m.displayName || m.name}
              </h2>
              {m.inputModalities.length > 0 && (
                <div className="flex items-center gap-1 mt-1.5">
                  {m.inputModalities.map((mod) => (
                    <span
                      key={mod}
                      className={`inline-flex items-center px-1.5 py-0.5 rounded-lg text-[10px] font-medium border ${
                        modalityColors[mod] ||
                        "bg-foreground/5 text-muted-foreground border-foreground/10"
                      }`}
                    >
                      {mod}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
          <div className="text-right shrink-0">
            <div className="text-[11px] text-muted-foreground/60">
              {formatContextLength(m.contextLength)} context
            </div>
            <div className="text-[10px] text-muted-foreground/40 mt-0.5">
              ${formatPrice(m.inPrice / 10000)} / $
              {formatPrice(m.outPrice / 10000)}
            </div>
          </div>
        </div>
      </div>

      {/* Backend tabs */}
      <div className="rounded-xl border border-foreground/12 bg-background overflow-hidden">
        {/* Tabs */}
        <div className="flex border-b border-foreground/8">
          {BACKENDS.map((bt) => (
            <button
              key={bt.key}
              onClick={() => {
                if (!forwardingActive) setActiveTab(bt.key);
              }}
              disabled={forwardingActive && activeTab !== bt.key}
              className={`flex-1 px-3 py-2.5 text-xs font-medium transition-colors relative ${
                forwardingActive && activeTab !== bt.key
                  ? "opacity-30 cursor-not-allowed"
                  : activeTab === bt.key
                    ? "text-foreground"
                    : "text-muted-foreground/50 hover:text-muted-foreground"
              }`}
            >
              {bt.label}
              {m && runningProxies.has(m.name) && (
                <span className="ml-1.5 w-1.5 h-1.5 rounded-full bg-emerald-400 inline-block align-middle" />
              )}
              {activeTab === bt.key && (
                <span className="absolute bottom-0 left-3 right-3 h-0.5 bg-foreground rounded-full" />
              )}
            </button>
          ))}
        </div>

        {/* Tab content */}
        {current && (
          <div className="p-5">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <Link2 size={14} className="text-muted-foreground" />
                <span className="text-sm font-medium text-foreground">
                  {BACKENDS.find((b) => b.key === activeTab)?.label} Backend
                </span>
              </div>
              <button
                onClick={async () => {
                  const newEnabled = !current.enabled;
                  if (newEnabled) {
                    // 先检查目标模型是否可用
                    const check = await CheckModelBackend(
                      m.name,
                      activeTab,
                      current.url,
                    );
                    if (!check.ok) {
                      toast.error(check.message || "Model not available");
                      return;
                    }
                    toast.success(check.message);
                  }
                  updateBackend(activeTab, { enabled: newEnabled });
                  await handleSave(activeTab, current.url, newEnabled);
                  await refreshRunningProxies();
                  // 如果保存启用但代理实际未启动，回滚前端状态
                  if (newEnabled && m && !runningProxies.has(m.name)) {
                    updateBackend(activeTab, { enabled: false });
                    toast.error("Model unreachable, forwarding not started");
                  }
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-md border transition-colors ${
                  m && runningProxies.has(m.name) && proxyAvailable.has(m.name)
                    ? "border-emerald-500/30 text-emerald-400 bg-emerald-500/5"
                    : m && runningProxies.has(m.name)
                      ? "border-red-500/30 text-red-400 bg-red-500/5"
                      : "border-border text-muted-foreground hover:border-foreground/20"
                }`}
              >
                {m &&
                runningProxies.has(m.name) &&
                proxyAvailable.has(m.name) ? (
                  <>
                    <Square size={12} /> Stop Forwarding
                  </>
                ) : m && runningProxies.has(m.name) ? (
                  <>
                    <Loader2 size={12} className="animate-spin" /> Reconnecting
                    for Forwarding
                  </>
                ) : (
                  <>
                    <Play size={12} /> Start Forwarding
                  </>
                )}
              </button>
            </div>

            {/* URL input */}
            <label className="text-[11px] font-medium text-muted-foreground/60 mb-1.5 block uppercase tracking-wider">
              Local URL
            </label>
            <div className="flex gap-2">
              <Input
                value={current.url}
                onChange={(e) =>
                  updateBackend(activeTab, { url: e.target.value })
                }
                placeholder="http://localhost:11434"
                className="h-9 text-sm font-mono"
                disabled={saving}
              />
              <button
                onClick={() =>
                  handleSave(activeTab, current.url, current.enabled)
                }
                disabled={saving}
                className="px-4 py-0 text-xs rounded-md bg-foreground text-background hover:bg-foreground/90 transition-colors disabled:opacity-50 shrink-0"
              >
                {saving ? "..." : "Save"}
              </button>
            </div>

            {/* Status */}
            <div className="mt-4 flex items-center gap-2 text-xs">
              {(() => {
                const isRunning = m ? runningProxies.has(m.name) : false;
                const isAvailable = m ? proxyAvailable.has(m.name) : false;
                return current.enabled && isRunning && isAvailable ? (
                  <>
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.4)]" />
                    <span className="text-muted-foreground/60">
                      Forwarding {m?.displayName || m?.name} → {current.url}
                    </span>
                  </>
                ) : current.enabled && isRunning ? (
                  <>
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shadow-[0_0_6px_rgba(251,191,36,0.4)]" />
                    <span className="text-muted-foreground/60">
                      Proxy running, model unreachable
                    </span>
                  </>
                ) : current.enabled ? (
                  <>
                    <Loader2
                      size={12}
                      className="animate-spin text-muted-foreground"
                    />
                    <span className="text-muted-foreground/60">
                      Starting proxy...
                    </span>
                  </>
                ) : (
                  <>
                    <span className="w-1.5 h-1.5 rounded-full bg-foreground/15" />
                    <span className="text-muted-foreground/60">
                      Forwarding disabled
                    </span>
                  </>
                );
              })()}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ── Model List ─────────────────────────────────────────────

function ModelList() {
  const { models, selectModel, refresh } = useModels();
  const [refreshing, setRefreshing] = useState(false);

  const handleRefresh = async () => {
    setRefreshing(true);
    await refresh();
    setRefreshing(false);
  };

  return (
    <div className="mx-auto px-6 py-6">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-lg font-semibold text-foreground">Models</h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            {models.length} model{models.length !== 1 ? "s" : ""} available
          </p>
        </div>
        <button
          onClick={handleRefresh}
          disabled={refreshing}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-md border border-border hover:bg-accent transition-colors disabled:opacity-50"
        >
          <RefreshCw size={12} className={refreshing ? "animate-spin" : ""} />
          Refresh
        </button>
      </div>

      <div className="space-y-2">
        {models.map((model) => (
          <button
            key={model.id}
            onClick={() => selectModel(model)}
            className={`w-full text-left rounded-xl border p-4 transition-all duration-200 hover:border-foreground/20 hover:shadow-sm ${
              model.isActive
                ? "border-foreground/12 bg-background"
                : "border-foreground/6 bg-muted/20 opacity-60"
            }`}
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-foreground/5 flex items-center justify-center shrink-0">
                  {model.uri ? <Globe size={14} /> : <Cpu size={14} />}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <h3 className="text-[13px] font-semibold text-foreground leading-tight">
                      {model.providerName ? (
                        <>
                          <span className="text-foreground/70 font-medium">
                            {model.providerName}
                          </span>
                          <span className="text-foreground/40 mx-0.5">/</span>
                        </>
                      ) : null}
                      <span className="font-semibold">{model.displayName}</span>
                    </h3>
                    {model.inputModalities.length > 0 &&
                      model.inputModalities.map((mod) => (
                        <span
                          key={mod}
                          className={`inline-flex items-center px-1.5 py-0.5 rounded-lg text-[10px] font-medium border ${
                            modalityColors[mod] ||
                            "bg-foreground/5 text-muted-foreground border-foreground/10"
                          }`}
                        >
                          {mod}
                        </span>
                      ))}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <div className="text-right">
                  <p className="text-[11px] font-medium text-foreground/80 tabular-nums">
                    {formatContextLength(model.contextLength)}
                  </p>
                  <p className="text-[10px] text-muted-foreground/50">
                    context
                  </p>
                </div>
                <span className="text-foreground/10">|</span>
                <div className="text-right">
                  <p className="text-[11px] font-medium text-foreground/80 tabular-nums">
                    {model.inPrice > 0
                      ? `$${formatPrice(model.inPrice / 10000)}`
                      : "—"}
                  </p>
                  <p className="text-[10px] text-muted-foreground/50">/M in</p>
                </div>
              </div>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}

// ── Main ───────────────────────────────────────────────────

export default function ModelsSection() {
  const { loading, error, selectedModel } = useModels();

  if (loading) {
    return (
      <div className="flex justify-center py-16">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="mx-auto px-6 py-6">
        <div className="rounded-lg border border-dashed border-destructive/50 px-4 py-10 text-center">
          <p className="text-sm text-destructive">Failed to load models</p>
          <p className="text-xs text-muted-foreground mt-1 font-mono">
            {error}
          </p>
        </div>
      </div>
    );
  }

  return selectedModel ? <ModelDetail /> : <ModelList />;
}
