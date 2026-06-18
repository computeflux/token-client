import { useState, useEffect } from "react";
import { useModels } from "@/contexts/ModelsContext";
import { useNavigation } from "@/contexts/NavigationContext";
import { StatCard, Sparkline } from "@/components/dashboard";
import { Loader2, Cpu, Globe, RefreshCw, Activity, Pause } from "lucide-react";
import { cn } from "@/lib/utils";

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

function useUptime() {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const start = Date.now();
    const interval = setInterval(() => {
      setSeconds(Math.floor((Date.now() - start) / 1000));
    }, 1000);
    return () => clearInterval(interval);
  }, []);
  return seconds;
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

export default function Dashboard() {
  const {
    models,
    loading,
    error,
    refresh,
    runningProxies,
    proxyAvailable,
    selectModel,
  } = useModels();
  const { setCurrentPage } = useNavigation();
  const uptime = useUptime();
  const [refreshing, setRefreshing] = useState(false);

  const handleRefresh = async () => {
    setRefreshing(true);
    await refresh();
    setRefreshing(false);
  };

  const handleSelectModel = (model: (typeof models)[number]) => {
    selectModel(model);
    setCurrentPage("model-detail");
  };

  const trafficData = Array.from({ length: 24 }, (_, i) => {
    const base = 20 + Math.sin(i * 0.8) * 15;
    return Math.max(5, base + (i % 5) * 6);
  });

  if (loading) {
    return (
      <div className="flex justify-center py-20">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground/50" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="mx-auto px-6 py-6">
        <div className="rounded-2xl border border-dashed border-destructive/50 px-4 py-12 text-center">
          <p className="text-sm text-destructive">Failed to load models</p>
          <p className="text-xs text-muted-foreground mt-1 font-mono">
            {error}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="px-6 py-2 pb-10 max-w-6xl mx-auto">
      {/* Refresh */}
      <div className="flex justify-end mb-4">
        <button
          type="button"
          onClick={handleRefresh}
          disabled={refreshing}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-full border border-border hover:bg-accent transition-colors disabled:opacity-50"
        >
          <RefreshCw size={12} className={refreshing ? "animate-spin" : ""} />
          刷新
        </button>
      </div>

      {/* Activity line chart */}
      <StatCard className="min-h-[220px] p-0 flex flex-col mb-6">
        <div className="flex items-center p-4 justify-between mb-4">
          <div className="flex items-center gap-2 text-sm font-medium text-foreground">
            <Activity size={16} className="text-muted-foreground" />
            转发活动
          </div>
          <div className="flex items-center gap-4 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1">↑ 0 B/s</span>
            <span className="inline-flex items-center gap-1">↓ 0 B/s</span>
          </div>
        </div>
        <div className="flex-1 min-h-0 flex items-end">
          <Sparkline
            data={trafficData}
            stroke="oklch(0.9 0 0)"
            fill="oklch(0.9 0 0)"
            className="h-full"
          />
        </div>
      </StatCard>

      {/* Floating uptime card */}
      <div className="fixed bottom-6 right-6 z-40">
        <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-primary text-primary-foreground shadow-lg">
          <Pause size={14} />
          <span className="text-sm font-medium tabular-nums">
            {formatDuration(uptime)}
          </span>
        </div>
      </div>

      {/* Models grid */}
      <div>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-medium text-foreground">模型列表</h2>
          <span className="text-xs text-muted-foreground">
            共 {models.length} 个模型
          </span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {models.map((model) => {
            const isRunning = runningProxies.has(model.name);
            const isAvailable = proxyAvailable.has(model.name);
            return (
              <button
                type="button"
                key={model.id}
                onClick={() => handleSelectModel(model)}
                className={cn(
                  "dashboard-card text-left p-4 transition-all duration-200 hover:border-foreground/20 group",
                  !model.isActive && "opacity-60",
                )}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-secondary flex items-center justify-center shrink-0">
                      {model.uri ? <Globe size={18} /> : <Cpu size={18} />}
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-sm font-semibold text-foreground truncate">
                        {model.providerName ? (
                          <>
                            <span className="text-muted-foreground font-normal">
                              {model.providerName}
                            </span>
                            <span className="text-muted-foreground/40 mx-0.5">
                              /
                            </span>
                          </>
                        ) : null}
                        {model.displayName}
                      </h3>
                      <div className="flex items-center gap-1 mt-1">
                        {model.inputModalities.slice(0, 3).map((mod) => (
                          <span
                            key={mod}
                            className={cn(
                              "inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-medium border",
                              modalityColors[mod] ||
                                "bg-foreground/5 text-muted-foreground border-foreground/10",
                            )}
                          >
                            {mod}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                  <span
                    className={cn(
                      "status-dot shrink-0 mt-1.5",
                      isRunning && isAvailable
                        ? "bg-emerald-400 glow-emerald"
                        : isRunning
                          ? "bg-red-400 glow-red"
                          : "bg-foreground/15",
                    )}
                  />
                </div>
                <div className="mt-4 pt-3 border-t border-border/50 flex items-center justify-between text-xs text-muted-foreground">
                  <span>
                    {formatContextLength(model.contextLength)} context
                  </span>
                  <span>
                    {model.inPrice > 0
                      ? `$${formatPrice(model.inPrice / 10000)} /M`
                      : "—"}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
