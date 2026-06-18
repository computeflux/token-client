import { useState, useEffect } from "react";
import { useModels } from "@/contexts/ModelsContext";
import { useNavigation } from "@/contexts/NavigationContext";
import { StatCard } from "@/components/dashboard";
import {
  Loader2,
  Cpu,
  Globe,
  Play,
  Square,
  Link2,
  ChevronLeft,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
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

export default function ModelDetail() {
  const {
    selectedModel,
    selectModel,
    refreshRunningProxies,
    runningProxies,
    proxyAvailable,
  } = useModels();
  const { setCurrentPage } = useNavigation();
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

  const handleBack = () => {
    selectModel(null);
    setCurrentPage("dashboard");
  };

  if (!m) {
    return (
      <div className="flex justify-center py-20">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground/50" />
      </div>
    );
  }

  const current = backends[activeTab];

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
    <div className="mx-auto px-6 py-2 max-w-3xl">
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
                    <span className="text-muted-foreground font-medium">
                      {m.providerName}
                    </span>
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
            </div>
          </div>
          <div className="text-right shrink-0">
            <div className="text-xs text-muted-foreground">
              {formatContextLength(m.contextLength)} context
            </div>
            <div className="text-[11px] text-muted-foreground/60 mt-1">
              ${formatPrice(m.inPrice / 10000)} / $
              {formatPrice(m.outPrice / 10000)}
            </div>
          </div>
        </div>
      </StatCard>

      {/* Backend config card */}
      <StatCard padding="lg">
        <div className="flex items-center gap-2 mb-5">
          <Link2 size={16} className="text-muted-foreground" />
          <span className="text-sm font-medium text-foreground">后端配置</span>
        </div>

        {/* Segment tabs */}
        <div className="segment-control mb-6 w-full">
          {BACKENDS.map((bt) => (
            <button
              key={bt.key}
              type="button"
              onClick={() => {
                if (!forwardingActive) setActiveTab(bt.key);
              }}
              disabled={forwardingActive && activeTab !== bt.key}
              data-active={activeTab === bt.key}
              className="segment-control-item flex-1 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {bt.label}
              {m && runningProxies.has(m.name) && activeTab === bt.key && (
                <span className="ml-1.5 w-1.5 h-1.5 rounded-full bg-emerald-400 inline-block align-middle" />
              )}
            </button>
          ))}
        </div>

        {/* Header + toggle */}
        <div className="flex items-center justify-between mb-5">
          <div className="text-sm font-medium text-foreground">
            {BACKENDS.find((b) => b.key === activeTab)?.label} 后端
          </div>
          <button
            type="button"
            onClick={async () => {
              const newEnabled = !current.enabled;
              if (newEnabled) {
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
              if (newEnabled && m && !runningProxies.has(m.name)) {
                updateBackend(activeTab, { enabled: false });
                toast.error("Model unreachable, forwarding not started");
              }
            }}
            disabled={saving}
            className={cn(
              "inline-flex items-center gap-1.5 px-4 py-2 text-xs rounded-xl border transition-colors",
              m && runningProxies.has(m.name) && proxyAvailable.has(m.name)
                ? "border-emerald-500/30 text-emerald-400 bg-emerald-500/5 hover:bg-emerald-500/10"
                : m && runningProxies.has(m.name)
                  ? "border-red-500/30 text-red-400 bg-red-500/5 hover:bg-red-500/10"
                  : "border-border text-muted-foreground hover:border-foreground/20 hover:text-foreground",
            )}
          >
            {m && runningProxies.has(m.name) && proxyAvailable.has(m.name) ? (
              <>
                <Square size={12} /> 停止转发
              </>
            ) : m && runningProxies.has(m.name) ? (
              <>
                <Loader2 size={12} className="animate-spin" /> 重连中
              </>
            ) : (
              <>
                <Play size={12} /> 开始转发
              </>
            )}
          </button>
        </div>

        {/* URL input */}
        <label className="text-[11px] font-medium text-muted-foreground mb-1.5 block uppercase tracking-wider">
          Local URL
        </label>
        <div className="flex gap-2">
          <Input
            value={current.url}
            onChange={(e) => updateBackend(activeTab, { url: e.target.value })}
            placeholder="http://localhost:11434"
            className="h-10 text-sm font-mono bg-secondary/50 border-border"
            disabled={saving}
          />
          <button
            type="button"
            onClick={() => handleSave(activeTab, current.url, current.enabled)}
            disabled={saving}
            className="px-5 py-0 text-xs rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 transition-colors disabled:opacity-50 shrink-0"
          >
            {saving ? "..." : "保存"}
          </button>
        </div>

        {/* Status */}
        <div className="mt-5 flex items-center gap-2 text-xs">
          {(() => {
            const isRunning = m ? runningProxies.has(m.name) : false;
            const isAvailable = m ? proxyAvailable.has(m.name) : false;
            return current.enabled && isRunning && isAvailable ? (
              <>
                <span className="status-dot status-dot-pulse bg-emerald-400" />
                <span className="text-muted-foreground">
                  正在转发 {m?.displayName || m?.name} → {current.url}
                </span>
              </>
            ) : current.enabled && isRunning ? (
              <>
                <span className="status-dot status-dot-pulse bg-amber-400" />
                <span className="text-muted-foreground">
                  代理运行中，模型不可达
                </span>
              </>
            ) : current.enabled ? (
              <>
                <Loader2
                  size={12}
                  className="animate-spin text-muted-foreground"
                />
                <span className="text-muted-foreground">启动代理中...</span>
              </>
            ) : (
              <>
                <span className="status-dot bg-foreground/15" />
                <span className="text-muted-foreground">转发已禁用</span>
              </>
            );
          })()}
        </div>
      </StatCard>
    </div>
  );
}
