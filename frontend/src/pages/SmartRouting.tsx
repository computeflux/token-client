import { StatCard } from "@/components/dashboard";
import { cn } from "@/lib/utils";
import { ChevronDown, ChevronUp, Loader2, RefreshCw, Route, Server } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import {
  GetRelayStatus,
  GetRoutingOverview,
  GetRoutingPolicies,
  SetRoutingPolicy,
  ToggleRelay,
} from "../../bindings/token-wails/app";

interface RoutingModelInfo {
  modelName: string;
  enabledBackends: string[];
  policy: string;
  priority: string[];
}

interface RelayStatus {
  running: boolean;
  port: number;
  uptimeSec: number;
  requestCount: number;
}

const BACKEND_LABELS: Record<string, string> = {
  ollama: "Ollama",
  vllm: "vLLM",
  lmstudio: "LM Studio",
  llamacpp: "llama.cpp",
  commercial: "Forwarding",
};

function formatDuration(totalSeconds: number) {
  if (totalSeconds <= 0) return "—";
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = Math.floor(totalSeconds % 60);
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

export default function SmartRouting() {
  const { t } = useTranslation();
  const [models, setModels] = useState<RoutingModelInfo[]>([]);
  const [policies, setPolicies] = useState<string[]>(["priority"]);
  const [relay, setRelay] = useState<RelayStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [toggling, setToggling] = useState(false);
  // 本地优先级编辑状态：modelName -> 后端顺序
  const [priorityOrder, setPriorityOrder] = useState<Record<string, string[]>>({});
  const [policyState, setPolicyState] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [listResult, policyResult, relayResult] = await Promise.all([
        GetRoutingOverview(),
        GetRoutingPolicies(),
        GetRelayStatus(),
      ]);
      setModels((listResult || []) as RoutingModelInfo[]);
      setPolicies(policyResult || ["priority"]);
      setRelay(relayResult as unknown as RelayStatus);

      // 初始化本地编辑状态：已保存优先级优先，缺失的启用后端追加到末尾
      const po: Record<string, string[]> = {};
      const ps: Record<string, string> = {};
      for (const m of listResult || []) {
        const enabled = m.enabledBackends || [];
        const saved = (m.priority || []).filter((k) => enabled.includes(k));
        for (const k of enabled) if (!saved.includes(k)) saved.push(k);
        po[m.modelName] = saved;
        ps[m.modelName] = m.policy || "priority";
      }
      setPriorityOrder(po);
      setPolicyState(ps);
    } catch (err) {
      toast.error(String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const savePolicy = async (modelName: string, policy: string) => {
    try {
      const result = await SetRoutingPolicy(modelName, policy, priorityOrder[modelName] || []);
      if (!result?.ok) {
        toast.error(String(result?.error || "save failed"));
      }
    } catch (err) {
      toast.error(String(err));
    }
  };

  const setPolicy = (modelName: string, policy: string) => {
    setPolicyState((prev) => ({ ...prev, [modelName]: policy }));
    savePolicy(modelName, policy);
  };

  const movePriority = (modelName: string, idx: number, dir: -1 | 1) => {
    const next = [...(priorityOrder[modelName] || [])];
    const j = idx + dir;
    if (j < 0 || j >= next.length) return;
    [next[idx], next[j]] = [next[j], next[idx]];
    setPriorityOrder((prev) => ({ ...prev, [modelName]: next }));
    // 立即保存新顺序
    try {
      SetRoutingPolicy(modelName, policyState[modelName] || "priority", next).catch(() => {
        // 失败不阻塞 UI，刷新后仍为旧顺序
      });
    } catch {
      // ignore
    }
  };

  const toggleRelay = async () => {
    setToggling(true);
    try {
      const result = await ToggleRelay();
      setRelay(result as unknown as RelayStatus);
      load();
    } catch (err) {
      toast.error(String(err));
    } finally {
      setToggling(false);
    }
  };

  return (
    <div className="px-6 py-2 pb-10 max-w-4xl mx-auto">
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-lg font-medium text-foreground flex items-center gap-2">
          <Route size={16} className="text-muted-foreground" />
          {t("smartRouting.title")}
        </h2>
        <button
          type="button"
          onClick={load}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-full border border-border hover:bg-accent transition-colors disabled:opacity-50"
        >
          <RefreshCw size={12} className={loading ? "animate-spin" : ""} />
          {t("dashboard.refresh")}
        </button>
      </div>

      {/* Relay 状态卡 */}
      <StatCard padding="md" className="mb-6">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-secondary flex items-center justify-center">
              <Server size={18} className="text-muted-foreground" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-medium text-foreground">
                {t("smartRouting.relayEntry")}
              </div>
              <div className="flex items-center gap-3 mt-0.5 text-xs text-muted-foreground">
                <span className="font-mono">127.0.0.1:{relay?.port ?? 18080}</span>
                {relay?.running && (
                  <span>
                    {t("smartRouting.uptime")}: {formatDuration(relay.uptimeSec)}
                  </span>
                )}
                <span>
                  {t("smartRouting.requests")}: {relay?.requestCount ?? 0}
                </span>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <span
              className={cn(
                "inline-flex items-center gap-1.5 text-xs font-medium",
                relay?.running ? "text-emerald-400" : "text-muted-foreground",
              )}
            >
              <span
                className={cn(
                  "w-1.5 h-1.5 rounded-full",
                  relay?.running ? "bg-emerald-400" : "bg-foreground/25",
                )}
              />
              {relay?.running ? t("smartRouting.relayRunning") : t("smartRouting.relayStopped")}
            </span>
            <button
              type="button"
              onClick={toggleRelay}
              disabled={toggling}
              className={cn(
                "px-3 py-1.5 text-xs rounded-full border transition-colors disabled:opacity-50",
                relay?.running
                  ? "border-destructive/40 text-destructive hover:bg-destructive/10"
                  : "border-emerald-500/30 text-emerald-400 hover:bg-emerald-500/10",
              )}
            >
              {toggling ? (
                <Loader2 size={12} className="animate-spin" />
              ) : relay?.running ? (
                t("smartRouting.stop")
              ) : (
                t("smartRouting.start")
              )}
            </button>
          </div>
        </div>
      </StatCard>

      {loading ? (
        <div className="flex justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground/50" />
        </div>
      ) : models.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border px-4 py-12 text-center">
          <p className="text-sm text-muted-foreground">{t("smartRouting.noModels")}</p>
        </div>
      ) : (
        <div className="space-y-4">
          {models.map((m) => {
            const isRoutable = m.enabledBackends.length >= 2;
            const order = priorityOrder[m.modelName] || m.enabledBackends;
            return (
              <StatCard key={m.modelName} padding="md">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-sm font-semibold text-foreground truncate">{m.modelName}</h3>
                  {!isRoutable && (
                    <span className="text-[10px] text-amber-400">
                      {t("smartRouting.needTwoBackends")}
                    </span>
                  )}
                </div>

                {/* 后端 chips */}
                <div className="flex flex-wrap gap-1.5 mb-4">
                  {m.enabledBackends.map((bk) => (
                    <span
                      key={bk}
                      className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-medium border bg-foreground/5 text-muted-foreground border-foreground/10"
                    >
                      {BACKEND_LABELS[bk] || bk}
                    </span>
                  ))}
                </div>

                {/* 策略 + 优先级 */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor={`routing-policy-${m.modelName}`}
                      className="text-[11px] font-medium text-muted-foreground mb-1.5 block uppercase tracking-wider"
                    >
                      {t("modelDetail.routingPolicy")}
                    </label>
                    <select
                      id={`routing-policy-${m.modelName}`}
                      value={policyState[m.modelName] || "priority"}
                      onChange={(e) => setPolicy(m.modelName, e.target.value)}
                      disabled={!isRoutable}
                      className="h-10 w-full text-sm bg-secondary/50 border border-border rounded-lg px-3 disabled:opacity-40"
                    >
                      {policies.map((p) => (
                        <option key={p} value={p}>
                          {t(`modelDetail.policy_${p}`)}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <div className="text-[11px] font-medium text-muted-foreground mb-1.5 uppercase tracking-wider">
                      {t("modelDetail.routingPriority")}
                    </div>
                    <div className="space-y-1">
                      {order.map((key, idx) => (
                        <div
                          key={key}
                          className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-secondary/50 border border-border text-sm"
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            <span className="text-xs text-muted-foreground tabular-nums w-4">
                              {idx + 1}
                            </span>
                            <span className="truncate">{BACKEND_LABELS[key] || key}</span>
                          </span>
                          <span className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => movePriority(m.modelName, idx, -1)}
                              disabled={!isRoutable || idx === 0}
                              aria-label="Move up"
                              className="p-1 rounded-md text-muted-foreground hover:bg-accent hover:text-foreground transition-colors disabled:opacity-30"
                            >
                              <ChevronUp size={14} />
                            </button>
                            <button
                              type="button"
                              onClick={() => movePriority(m.modelName, idx, 1)}
                              disabled={!isRoutable || idx === order.length - 1}
                              aria-label="Move down"
                              className="p-1 rounded-md text-muted-foreground hover:bg-accent hover:text-foreground transition-colors disabled:opacity-30"
                            >
                              <ChevronDown size={14} />
                            </button>
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </StatCard>
            );
          })}
        </div>
      )}
    </div>
  );
}
