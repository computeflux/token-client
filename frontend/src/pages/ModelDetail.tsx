import { useState, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { useModels } from "@/contexts/ModelsContext";
import { useNavigation } from "@/contexts/NavigationContext";
import { StatCard } from "@/components/dashboard";
import {
  Loader2,
  Cpu,
  Globe,
  Link2,
  ChevronLeft,
  Play,
  Square,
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

  // Forwarding timer
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, []);

  const elapsed = m
    ? Math.floor((now - (forwardingStartTimes[m.name] || now)) / 1000)
    : 0;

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
        const urls: Record<string, string> = {};
        for (const bt of BACKENDS) {
          urls[bt.key] =
            state[bt.key]?.url || `http://localhost:${bt.defaultPort}`;
        }
        setSavedUrls(urls);
        if (activeBackend) setActiveTab(activeBackend);
      } catch {
        const state: Record<string, BackendState> = {};
        const urls: Record<string, string> = {};
        for (const bt of BACKENDS) {
          state[bt.key] = {
            url: `http://localhost:${bt.defaultPort}`,
            enabled: false,
          };
          urls[bt.key] = `http://localhost:${bt.defaultPort}`;
        }
        setBackends(state);
        setSavedUrls(urls);
      }
    })();
  }, [m]);

  const forwardingActive = m ? runningProxies.has(m.name) : false;
  const forwardingAvailable = m ? proxyAvailable.has(m.name) : false;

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
      setSavedUrls((prev) => ({ ...prev, [backend]: url }));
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

  const handleToggleForwarding = async () => {
    if (!m || !current) return;
    const newEnabled = !current.enabled;

    if (newEnabled) {
      const check = await CheckModelBackend(m.name, activeTab, current.url);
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

      {/* Floating forwarding control */}
      <div className="fixed bottom-3 right-3 z-40">
        <button
          type="button"
          onClick={handleToggleForwarding}
          disabled={saving}
          className="inline-flex items-center gap-2 px-4 py-3 rounded-lg bg-primary/80 text-primary-foreground shadow-lg transition-colors disabled:opacity-50"
        >
          {forwardingActive && forwardingAvailable ? (
            <>
              <Square size={14} />
              <span className="text-sm font-medium tabular-nums">
                {formatDuration(elapsed)}
              </span>
            </>
          ) : forwardingActive ? (
            <span className="text-sm font-medium">
              {t("modelDetail.reconnecting")}
            </span>
          ) : current.enabled ? (
            <span className="text-sm font-medium">
              {t("modelDetail.starting")}
            </span>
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
              className="segment-control-item py-2 flex-1 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {bt.label}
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
              backend: BACKENDS.find((b) => b.key === activeTab)?.label,
            })}
          </div>
        </div>

        {/* URL input */}
        <label className="text-[11px] font-medium text-muted-foreground mb-1.5 block uppercase tracking-wider">
          Local URL
        </label>
        <Input
          value={current.url}
          onChange={(e) => updateBackend(activeTab, { url: e.target.value })}
          onBlur={() => {
            if (current.url !== savedUrls[activeTab]) {
              handleSave(activeTab, current.url, current.enabled);
            }
          }}
          placeholder="http://localhost:11434"
          className="h-10 text-sm font-mono bg-secondary/50 border-border"
          disabled={saving}
        />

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
              <Loader2
                size={12}
                className="animate-spin text-muted-foreground"
              />
              <span className="text-muted-foreground">
                {t("modelDetail.startingProxy")}
              </span>
            </>
          ) : (
            <>
              <span className="status-dot bg-foreground/15" />
              <span className="text-muted-foreground">
                {t("modelDetail.forwardingDisabled")}
              </span>
            </>
          )}
        </div>
      </StatCard>
    </div>
  );
}
