import Modal from "@/components/Modal";
import { StatCard } from "@/components/dashboard";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import {
  Check,
  ChevronDown,
  ChevronUp,
  FlaskConical,
  Loader2,
  Minus,
  Plus,
  RefreshCw,
  Route,
  Save,
  Server,
  Trash2,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import {
  AddRoute,
  AddRouteModel,
  GetRelayStatus,
  GetRoutes,
  GetRoutingAddableModels,
  GetRoutingPolicies,
  RemoveRoute,
  RemoveRouteModel,
  SetRoutePolicy,
  SetRouteSemantics,
  SetRouteTargetExamples,
  SetRouteTargetPriority,
  SetRouteTargetProfile,
  SetRouteTargetWeight,
  TestSemanticRoute,
  ToggleRelay,
} from "../../bindings/token-wails/app/app.js";

interface RouteSemanticConfig {
  backend: string;
  baseURL: string;
  model: string;
  apiKey: string;
}

interface RouteInfo {
  routeName: string;
  policy: string;
  targets: string[];
  semantic: RouteSemanticConfig;
  targetExamples?: Record<string, string[]>; // modelName -> 该模型在语义策略下的示例话语
  targetMeta?: Record<string, RouteTargetMeta>; // modelName -> 该模型在路由中的优先级 / 角色
}

interface RouteTargetMeta {
  model: string;
  priority: number; // 优先级，越小越靠前
  weight: number; // 权重，越大承担请求越多（weighted 策略按比例分配）
  role: string; // 语义路由中的角色（旧版字段）
  complexity?: string[]; // 承接难度档位（easy/medium/hard，多选）
  capabilities?: string[]; // 专长标签（code/tech-design/...，多选）
}

interface RoutingAddableModel {
  modelName: string;
  providerName: string;
  providerType: number;
}

// ── 路由画像：每类路由的展示与配置界面 ────────────────────
type RouteKind =
  | "profile" // 智能路由（画像）：难度 × 专长 两维判定
  | "priority"
  | "weighted"
  | "roundrobin"
  | "random";

function resolveRouteKind(r: {
  policy: string;
  semantic?: { backend?: string; preset?: string };
}): RouteKind {
  if (r.policy === "semantic") return "profile";
  if (r.policy === "weighted" || r.policy === "roundrobin" || r.policy === "random") {
    return r.policy;
  }
  return "priority";
}

// 仅展示用：去掉模型名的厂商前缀（openai:gpt-4o → gpt-4o）。
// 只在“添加模型”弹窗右侧列表使用（左侧栏已展示厂商名）；其他展示处保持原名。
function stripModelPrefix(name: string): string {
  const i = name.indexOf(":");
  return i >= 0 ? name.slice(i + 1) : name;
}

// ── 难度档位与专长标签（与后端 semanticrouter 保持一致）──
const TIERS = ["easy", "medium", "hard"] as const;
const TIER_TONE: Record<string, string> = {
  easy: "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
  medium: "border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400",
  hard: "border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-400",
};

const CAPABILITIES = [
  "code",
  "tech-design",
  "test",
  "writing",
  "image",
  "video",
  "web-search",
] as const;

interface RelayStatus {
  running: boolean;
  port: number;
  uptimeSec: number;
  requestCount: number;
}

interface Result {
  ok?: boolean;
  error?: string;
}

export default function SmartRouting() {
  const { t } = useTranslation();
  const [routes, setRoutes] = useState<RouteInfo[]>([]);
  const [policies, setPolicies] = useState<string[]>(["priority"]);
  const [relay, setRelay] = useState<RelayStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [toggling, setToggling] = useState(false);

  // 添加路由
  const [showAddRoute, setShowAddRoute] = useState(false);
  const [newRouteName, setNewRouteName] = useState("");
  const [creatingRoute, setCreatingRoute] = useState(false);

  // 添加模型弹窗（为某条路由添加）—— 左右结构
  const [showAddModel, setShowAddModel] = useState(false);
  const [modelRoute, setModelRoute] = useState<string | null>(null);
  const [addable, setAddable] = useState<RoutingAddableModel[]>([]);
  const [addableLoading, setAddableLoading] = useState(false);
  const [selectedProvider, setSelectedProvider] = useState<number | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [confirmDeleteRoute, setConfirmDeleteRoute] = useState<string | null>(null);
  const [confirmRemoveTarget, setConfirmRemoveTarget] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [listResult, policyResult, relayResult] = await Promise.all([
        GetRoutes(),
        GetRoutingPolicies(),
        GetRelayStatus(),
      ]);
      setRoutes((listResult || []) as RouteInfo[]);
      setPolicies(policyResult || ["priority"]);
      setRelay(relayResult as unknown as RelayStatus);
    } catch (err) {
      toast.error(String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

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

  const createRoute = async () => {
    if (!newRouteName.trim()) {
      toast.error(t("smartRouting.routeNameRequired"));
      return;
    }
    setCreatingRoute(true);
    try {
      const result = (await AddRoute(newRouteName.trim())) as unknown as Result;
      if (!result?.ok) {
        toast.error(String(result?.error || "create failed"));
      } else {
        toast.success(t("smartRouting.routeCreated"));
        setShowAddRoute(false);
        setNewRouteName("");
        load();
      }
    } catch (err) {
      toast.error(String(err));
    } finally {
      setCreatingRoute(false);
    }
  };

  const deleteRoute = async (routeName: string) => {
    if (confirmDeleteRoute !== routeName) {
      setConfirmDeleteRoute(routeName);
      setTimeout(() => {
        setConfirmDeleteRoute((cur) => (cur === routeName ? null : cur));
      }, 3000);
      return;
    }
    try {
      const result = (await RemoveRoute(routeName)) as unknown as Result;
      if (!result?.ok) {
        toast.error(String(result?.error || "delete failed"));
      } else {
        toast.success(t("smartRouting.routeRemoved"));
        load();
      }
    } catch (err) {
      toast.error(String(err));
    } finally {
      setConfirmDeleteRoute(null);
    }
  };

  const openAddModel = async (routeName: string) => {
    setModelRoute(routeName);
    setShowAddModel(true);
    setAddableLoading(true);
    try {
      const list = (await GetRoutingAddableModels(routeName)) as RoutingAddableModel[];
      setAddable(list || []);
      setSelectedProvider(list && list.length > 0 ? list[0].providerType : null);
    } catch (err) {
      toast.error(String(err));
    } finally {
      setAddableLoading(false);
    }
  };

  const addModelToRoute = async (routeName: string, modelName: string) => {
    setAdding(modelName);
    try {
      const result = (await AddRouteModel(routeName, modelName)) as unknown as Result;
      if (!result?.ok) {
        toast.error(String(result?.error || "add failed"));
      } else {
        toast.success(t("smartRouting.added"));
        load();
      }
    } catch (err) {
      toast.error(String(err));
    } finally {
      setAdding(null);
    }
  };

  const removeModelFromRoute = async (routeName: string, modelName: string) => {
    const targetKey = `${routeName}\u0000${modelName}`;
    if (confirmRemoveTarget !== targetKey) {
      setConfirmRemoveTarget(targetKey);
      setTimeout(() => {
        setConfirmRemoveTarget((cur) => (cur === targetKey ? null : cur));
      }, 3000);
      return;
    }
    setRemoving(modelName);
    try {
      const result = (await RemoveRouteModel(routeName, modelName)) as unknown as Result;
      if (!result?.ok) {
        toast.error(String(result?.error || "remove failed"));
      } else {
        load();
      }
    } catch (err) {
      toast.error(String(err));
    } finally {
      setRemoving(null);
      setConfirmRemoveTarget(null);
    }
  };

  // 绑定模型配置：优先级（上下移排序）/ 角色（语义路由）均即时生效
  const [busyTarget, setBusyTarget] = useState<string | null>(null); // key: `${routeName}\u0000${model}`

  // 上移/下移模型：列表顺序即优先级（越靠上越优先），调整后即时保存
  const moveTarget = async (routeName: string, modelName: string, dir: -1 | 1) => {
    const r = routes.find((x) => x.routeName === routeName);
    if (!r) return;
    const idx = r.targets.indexOf(modelName);
    const newIdx = idx + dir;
    if (idx < 0 || newIdx < 0 || newIdx >= r.targets.length) return;
    setBusyTarget(`${routeName}\u0000${modelName}`);
    const targets = [...r.targets];
    [targets[idx], targets[newIdx]] = [targets[newIdx], targets[idx]];
    const targetMeta: Record<string, RouteTargetMeta> = {};
    for (let i = 0; i < targets.length; i++) {
      const m = targets[i];
      targetMeta[m] = {
        model: m,
        priority: i,
        weight: r.targetMeta?.[m]?.weight ?? 1,
        role: r.targetMeta?.[m]?.role ?? "",
      };
    }
    // 乐观更新 UI
    setRoutes((prev) =>
      prev.map((x) => (x.routeName === routeName ? { ...x, targets, targetMeta } : x)),
    );
    try {
      for (let i = 0; i < targets.length; i++) {
        const res = (await SetRouteTargetPriority(routeName, targets[i], i)) as unknown as Result;
        if (!res?.ok) toast.error(String(res?.error || "priority save failed"));
      }
    } catch (err) {
      toast.error(String(err));
      load();
    } finally {
      setBusyTarget(null);
    }
  };

  // 设置绑定模型在 weighted 策略下的权重（即时保存）
  const saveWeight = async (routeName: string, model: string, weight: number) => {
    const w = Math.max(0, Math.floor(weight || 0));
    setBusyTarget(`${routeName}\u0000${model}`);
    try {
      const res = (await SetRouteTargetWeight(routeName, model, w)) as unknown as Result;
      if (!res?.ok) {
        toast.error(String(res?.error || "weight save failed"));
        return;
      }
      setRoutes((prev) =>
        prev.map((r) =>
          r.routeName === routeName
            ? {
                ...r,
                targetMeta: {
                  ...(r.targetMeta || {}),
                  [model]: {
                    model,
                    priority: r.targetMeta?.[model]?.priority ?? 0,
                    weight: w,
                    role: r.targetMeta?.[model]?.role ?? "",
                  },
                },
              }
            : r,
        ),
      );
    } catch (err) {
      toast.error(String(err));
    } finally {
      setBusyTarget(null);
    }
  };

  const setPolicy = async (routeName: string, policy: string) => {
    try {
      const result = (await SetRoutePolicy(routeName, policy)) as unknown as Result;
      if (!result?.ok) {
        toast.error(String(result?.error || "save failed"));
      } else {
        setRoutes((prev) => prev.map((r) => (r.routeName === routeName ? { ...r, policy } : r)));
      }
    } catch (err) {
      toast.error(String(err));
    }
  };

  // ── 语义配置（后端 / 示例话语 / 阈值 / 关键词）──
  const [semanticModalRoute, setSemanticModalRoute] = useState<string | null>(null); // 当前打开语义配置 modal 的路由
  const [semanticDraft, setSemanticDraft] = useState<
    Record<
      string,
      {
        backend: string;
        preset: string;
        baseURL: string;
        model: string;
        apiKey: string;
      }
    >
  >({});
  const [savingSemantic, setSavingSemantic] = useState<string | null>(null);
  const [semanticSavedFlash, setSemanticSavedFlash] = useState<string | null>(null);
  const [semanticTimer, setSemanticTimer] = useState<Record<string, ReturnType<typeof setTimeout>>>(
    {},
  );

  // 语义策略：每个绑定模型的路由画像（承接难度/专长）与示例话语
  const [profileDraft, setProfileDraft] = useState<
    Record<string, { complexity: string[]; capabilities: string[] }>
  >({}); // `${routeName}\u0000${model}` -> 画像
  const [modelExamplesDraft, setModelExamplesDraft] = useState<Record<string, string>>({}); // `${routeName}\u0000${model}` -> 文本

  // 语义测试
  const [testRoute, setTestRoute] = useState<string | null>(null);
  const [testText, setTestText] = useState("");
  const [testResult, setTestResult] = useState<{
    route: string;
    score: number;
    threshold: number;
    margin?: number;
    reason: string;
    difficulty?: string;
    confidence?: number;
    scores?: { model: string; score: number; similarity: number; bonus: number; fit: number }[];
  } | null>(null);
  const [testing, setTesting] = useState(false);

  const openSemanticModal = (routeName: string) => {
    const r = routes.find((x) => x.routeName === routeName);
    const sem = r?.semantic || { backend: "", baseURL: "", model: "", apiKey: "" };
    setSemanticDraft((prev) => ({
      ...prev,
      [routeName]: {
        backend: sem.backend || "onnx", // 默认内嵌 ONNX
        preset: "",
        baseURL: sem.baseURL || "",
        model: sem.model || "",
        apiKey: sem.apiKey || "",
      },
    }));
    // 初始化每个绑定模型的路由画像草稿（承接难度 + 专长 + 示例话语）
    const nextProfile: Record<string, { complexity: string[]; capabilities: string[] }> = {};
    const nextDraft: Record<string, string> = {};
    for (const model of r?.targets || []) {
      const meta = r?.targetMeta?.[model];
      nextProfile[`${routeName}\u0000${model}`] = {
        complexity: [...(meta?.complexity ?? [])],
        capabilities: [...(meta?.capabilities ?? [])],
      };
      const examples = r?.targetExamples?.[model] || [];
      nextDraft[`${routeName}\u0000${model}`] = examples.join("\n");
    }
    setProfileDraft((prev) => ({ ...prev, ...nextProfile }));
    setModelExamplesDraft((prev) => ({ ...prev, ...nextDraft }));
    setTestRoute(routeName);
    setSemanticModalRoute(routeName);
    setTestResult(null);
  };

  const updateSemanticDraft = (
    routeName: string,
    patch: Partial<{
      backend: string;
      preset: string;
      baseURL: string;
      model: string;
      apiKey: string;
    }>,
  ) => {
    setSemanticDraft((prev) => ({ ...prev, [routeName]: { ...prev[routeName], ...patch } }));
  };

  // 切换某模型的承接难度/专长（多选 toggle）
  const toggleProfile = (
    routeName: string,
    model: string,
    field: "complexity" | "capabilities",
    value: string,
  ) => {
    const key = `${routeName}\u0000${model}`;
    setProfileDraft((prev) => {
      const cur = prev[key] ?? { complexity: [], capabilities: [] };
      const list = cur[field];
      const next = list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
      return { ...prev, [key]: { ...cur, [field]: next } };
    });
  };

  const saveSemantic = async (routeName: string) => {
    const d = semanticDraft[routeName];
    if (!d) return;
    setSavingSemantic(routeName);
    try {
      // 1) 判定引擎：内嵌 ONNX（默认）或 OpenAI 兼容端点
      const backend = d.backend === "openai" ? "openai" : "onnx";
      const res = (await SetRouteSemantics(
        routeName,
        backend,
        d.baseURL.trim(),
        d.model.trim(),
        d.apiKey.trim(),
      )) as unknown as Result;
      if (!res?.ok) {
        toast.error(String(res?.error || "save failed"));
        return;
      }

      // 2) 每个绑定模型：承接难度 + 专长
      const route = routes.find((r) => r.routeName === routeName);
      for (const model of route?.targets ?? []) {
        const key = `${routeName}\u0000${model}`;
        const p = profileDraft[key] ?? { complexity: [], capabilities: [] };
        const examples = (modelExamplesDraft[key] || "")
          .split(/\n+/)
          .map((s) => s.trim())
          .filter(Boolean);
        const r1 = (await SetRouteTargetProfile(
          routeName,
          model,
          p.capabilities,
          p.complexity,
        )) as unknown as Result;
        if (!r1?.ok) {
          toast.error(String(r1?.error || `profile save failed: ${model}`));
          return;
        }
        const r2 = (await SetRouteTargetExamples(routeName, model, examples)) as unknown as Result;
        if (!r2?.ok) {
          toast.error(String(r2?.error || `examples save failed: ${model}`));
          return;
        }
      }

      // 3) 选语义后端即启用 semantic 策略
      const pr = (await SetRoutePolicy(routeName, "semantic")) as unknown as Result;
      if (!pr?.ok) toast.error(String(pr?.error || "enable semantic policy failed"));
      setRoutes((prev) =>
        prev.map((r) =>
          r.routeName === routeName
            ? {
                ...r,
                policy: "semantic",
                semantic: {
                  backend,
                  baseURL: backend === "openai" ? d.baseURL.trim() : "",
                  model: backend === "openai" ? d.model.trim() : "",
                  apiKey: backend === "openai" ? d.apiKey.trim() : "",
                },
              }
            : r,
        ),
      );
      setSemanticSavedFlash(routeName);
      if (semanticTimer[routeName]) clearTimeout(semanticTimer[routeName]);
      const timer = setTimeout(() => setSemanticSavedFlash(null), 1800);
      setSemanticTimer((prev) => ({ ...prev, [routeName]: timer }));
    } catch (err) {
      toast.error(String(err));
    } finally {
      setSavingSemantic(null);
    }
  };

  const runSemanticTest = async () => {
    if (!testText.trim() || !testRoute) return;
    setTesting(true);
    try {
      const res = (await TestSemanticRoute(testRoute, testText)) as unknown as {
        ok?: boolean;
        route?: string;
        score?: number;
        threshold?: number;
        margin?: number;
        reason?: string;
        error?: string;
        difficulty?: string;
        confidence?: number;
        scores?: {
          model: string;
          score: number;
          similarity: number;
          bonus: number;
          fit: number;
        }[];
      };
      if (!res?.ok) {
        toast.error(String(res?.error || "test failed"));
      } else {
        setTestResult({
          route: String(res.route || ""),
          score: Number(res.score ?? 0),
          threshold: Number(res.threshold ?? 0),
          margin: res.margin !== undefined ? Number(res.margin) : undefined,
          reason: String(res.reason || ""),
          difficulty: res.difficulty ? String(res.difficulty) : undefined,
          confidence: res.confidence !== undefined ? Number(res.confidence) : undefined,
          scores: Array.isArray(res.scores)
            ? (res.scores as {
                model: string;
                score: number;
                similarity: number;
                bonus: number;
                fit: number;
              }[])
            : undefined,
        });
      }
    } catch (err) {
      toast.error(String(err));
    } finally {
      setTesting(false);
    }
  };

  // 按 provider 分组可添加模型（弹窗左右结构）
  const addableByProvider: Record<number, RoutingAddableModel[]> = {};
  for (const item of addable) {
    if (!addableByProvider[item.providerType]) {
      addableByProvider[item.providerType] = [];
    }
    addableByProvider[item.providerType].push(item);
  }
  const addableProviders = Object.entries(addableByProvider).map(([key, items]) => ({
    providerType: Number(key),
    providerName: items[0].providerName,
    count: items.length,
  }));

  return (
    <div className="px-4 py-2 pb-10 mx-auto">
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-lg font-medium text-foreground flex items-center gap-2">
          <Route size={16} className="text-muted-foreground" />
          {t("smartRouting.title")}
        </h2>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowAddRoute(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-full bg-primary text-primary-foreground hover:bg-primary/90 transition-colors"
          >
            <Plus size={12} />
            {t("smartRouting.addRoute")}
          </button>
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
      </div>

      {/* Relay 状态卡 */}
      <StatCard padding="sm" className="mb-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="rounded-xl bg-secondary flex items-center justify-center">
              <Server size={30} className="text-muted-foreground" />
            </div>
            <div className="min-w-0">
              <div className="text-sm leading-none font-medium text-foreground">
                {t("smartRouting.relayEntry")}
              </div>
              <div className="flex items-center gap-3 mt-0.5 text-xs text-muted-foreground">
                <span className="font-mono">127.0.0.1:{relay?.port ?? 18080}</span>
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

      {/* 路由列表 */}
      {loading ? (
        <div className="flex justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground/50" />
        </div>
      ) : routes.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border px-3 py-12 text-center">
          <p className="text-sm text-muted-foreground mb-4">{t("smartRouting.noModels")}</p>
          <button
            type="button"
            onClick={() => setShowAddRoute(true)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 transition-colors"
          >
            <Plus size={15} />
            {t("smartRouting.addRoute")}
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {routes.map((r) => {
            const kind = resolveRouteKind(r);
            const isSmart = kind === "profile";
            return (
            <StatCard key={r.routeName} padding="md">
              {/* 路由头：入口名 + 类型徽标 + 智能路由设置 / 删除 */}
              <div className="flex items-center justify-between gap-2 mb-3">
                <div className="flex items-center gap-2 min-w-0">
                  <h3 className="text-sm font-semibold text-foreground truncate">{r.routeName}</h3>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {isSmart && (
                    <button
                      type="button"
                      onClick={() => openSemanticModal(r.routeName)}
                      className="inline-flex items-center gap-1 px-2 py-1 text-[10px] rounded-lg border border-border text-muted-foreground hover:text-foreground hover:border-foreground/30 transition-colors"
                    >
                      {t("smartRouting.semanticConfig")}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => deleteRoute(r.routeName)}
                    className={cn(
                      "inline-flex items-center gap-1 px-2 py-1 text-[10px] rounded-lg border transition-colors",
                      confirmDeleteRoute === r.routeName
                        ? "border-destructive/50 text-destructive hover:bg-destructive/10"
                        : "border-border text-muted-foreground hover:text-destructive hover:border-destructive/40",
                    )}
                  >
                    <Trash2 size={11} />
                    {confirmDeleteRoute === r.routeName
                      ? t("smartRouting.removeRouteConfirm")
                      : t("smartRouting.removeRouteShort")}
                  </button>
                </div>
              </div>

              {/* 策略/形态：普通调度策略与智能路由都保留策略下拉（优先级/轮询/随机/权重）；智能路由附加形态提示 */}
              <div className="mb-4">
                <label
                  htmlFor={`route-policy-${r.routeName}`}
                  className="text-[11px] font-medium text-muted-foreground mb-1 block uppercase tracking-wider"
                >
                  {t("modelDetail.routingPolicy")}
                </label>
                <Select value={r.policy || "priority"} onValueChange={(v) => setPolicy(r.routeName, v)}>
                  <SelectTrigger
                    id={`route-policy-${r.routeName}`}
                    className="h-9 w-full sm:w-52 bg-secondary/50 border-border"
                  >
                    <SelectValue placeholder={t("modelDetail.routingPolicy")} />
                  </SelectTrigger>
                  <SelectContent>
                    {policies.map((p) => (
                      <SelectItem key={p} value={p}>
                        {t(`modelDetail.policy_${p}`)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {/* 绑定的目标模型：不同形态的差异化展示 */}
              <div className="space-y-1.5">
                {r.targets.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-border px-4 py-5 text-center text-xs text-muted-foreground">
                    {t("smartRouting.routeNoModels")}
                  </div>
                ) : (
                  <>
                    <p className="text-[10px] text-muted-foreground">
                      {r.policy === "weighted"
                        ? t("smartRouting.weightHint")
                        : r.policy === "semantic"
                          ? t("smartRouting.profileHint")
                          : t("smartRouting.priorityHint")}
                    </p>
                    {r.targets.map((modelName, i) => {
                      const meta = r.targetMeta?.[modelName];
                      const busy = busyTarget === `${r.routeName}\u0000${modelName}`;
                      const isFirst = i === 0;
                      const isLast = i === r.targets.length - 1;
                      const exampleCount = r.targetExamples?.[modelName]?.length ?? 0;
                      return (
                        <div
                          key={modelName}
                          className="rounded-lg border border-border bg-secondary/20 px-2 py-1.5"
                        >
                          <div className="flex items-center gap-1.5">
                            {/* ↑↓ 排序 = 优先级 */}
                            <div className="flex flex-col shrink-0 -my-1">
                              <button
                                type="button"
                                onClick={() => moveTarget(r.routeName, modelName, -1)}
                                disabled={busy || isFirst}
                                aria-label={t("smartRouting.priorityUp")}
                                className="text-muted-foreground/60 hover:text-foreground disabled:opacity-20 p-0.5 rounded transition-colors"
                              >
                                <ChevronUp size={12} />
                              </button>
                              <button
                                type="button"
                                onClick={() => moveTarget(r.routeName, modelName, 1)}
                                disabled={busy || isLast}
                                aria-label={t("smartRouting.priorityDown")}
                                className="text-muted-foreground/60 hover:text-foreground disabled:opacity-20 p-0.5 rounded transition-colors"
                              >
                                <ChevronDown size={12} />
                              </button>
                            </div>
                            <span className="w-4 shrink-0 text-right text-[10px] text-muted-foreground/60 tabular-nums">
                              {busy ? <Loader2 size={10} className="animate-spin inline" /> : i + 1}
                            </span>
                            <span className="min-w-0 flex-1 text-xs font-medium text-foreground truncate">
                              {modelName}
                            </span>
                            <button
                              type="button"
                              onClick={() => removeModelFromRoute(r.routeName, modelName)}
                              disabled={removing === modelName || busy}
                              aria-label={t("smartRouting.remove")}
                              className={cn(
                                "shrink-0 px-1.5 py-0.5 rounded-md text-[10px] border transition-colors disabled:opacity-40 flex items-center gap-1",
                                confirmRemoveTarget === `${r.routeName}\u0000${modelName}`
                                  ? "border-destructive/50 text-destructive bg-destructive/10"
                                  : "border-transparent text-muted-foreground/60 hover:text-destructive hover:bg-destructive/10 hover:border-destructive/20",
                              )}
                            >
                              <Trash2 size={11} />
                              {confirmRemoveTarget === `${r.routeName}\u0000${modelName}` && (
                                <span>{t("smartRouting.removeConfirm")}</span>
                              )}
                            </button>
                          </div>

                          {/* 智能路由：画像摘要（承接难度 + 专长） */}
                          {kind === "profile" && (
                            <div className="mt-1.5 flex flex-wrap items-center gap-1">
                              {(meta?.complexity ?? []).length === 0 ? (
                                <span className="px-1.5 py-0.5 rounded-md border border-border bg-secondary/40 text-[10px] text-muted-foreground">
                                  {t("smartRouting.tierAll")}
                                </span>
                              ) : (
                                meta?.complexity?.map((tier) => (
                                  <span
                                    key={tier}
                                    className={cn(
                                      "px-1.5 py-0.5 rounded-md border text-[10px] font-medium",
                                      TIER_TONE[tier] ??
                                        "border-border bg-secondary/40 text-muted-foreground",
                                    )}
                                  >
                                    {t(`smartRouting.tier_${tier}`)}
                                  </span>
                                ))
                              )}
                              {(meta?.capabilities ?? []).map((cap) => (
                                <span
                                  key={cap}
                                  className="px-1.5 py-0.5 rounded-md border border-violet-500/30 bg-violet-500/10 text-violet-600 dark:text-violet-400 text-[10px]"
                                >
                                  {t(`smartRouting.cap_${cap}`)}
                                </span>
                              ))}
                              {exampleCount > 0 && (
                                <span className="text-[10px] text-muted-foreground">
                                  {t("smartRouting.examplesCount")} {exampleCount}
                                </span>
                              )}
                            </div>
                          )}

                          {/* 权重：weighted 策略下该模型承担请求的比例 */}
                          {r.policy === "weighted" && (
                            <div className="mt-1.5 flex items-center gap-1.5">
                              <span className="shrink-0 text-[10px] text-muted-foreground uppercase tracking-wider">
                                {t("smartRouting.weight")}
                              </span>
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() =>
                                    saveWeight(r.routeName, modelName, (meta?.weight ?? 1) - 10)
                                  }
                                  disabled={busy || (meta?.weight ?? 1) <= 0}
                                  aria-label={t("smartRouting.weightDecrease")}
                                  className="h-7 w-7 grid place-items-center rounded-md border border-border text-muted-foreground hover:text-foreground disabled:opacity-20 transition-colors"
                                >
                                  <Minus size={12} />
                                </button>
                                <span className="w-12 text-center text-xs font-mono font-semibold text-foreground tabular-nums">
                                  {busy ? (
                                    <Loader2 size={12} className="animate-spin inline" />
                                  ) : (
                                    (meta?.weight ?? 1)
                                  )}
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    saveWeight(r.routeName, modelName, (meta?.weight ?? 1) + 10)
                                  }
                                  disabled={busy || (meta?.weight ?? 1) >= 100}
                                  aria-label={t("smartRouting.weightIncrease")}
                                  className="h-7 w-7 grid place-items-center rounded-md border border-border text-muted-foreground hover:text-foreground disabled:opacity-20 transition-colors"
                                >
                                  <Plus size={12} />
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </>
                )}
              </div>

              {/* 卡内：添加模型 */}
              <button
                type="button"
                onClick={() => openAddModel(r.routeName)}
                className="mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg bg-foreground/5 border border-foreground/10 hover:bg-foreground/10 transition-colors"
              >
                <Plus size={12} />
                {t("smartRouting.addModel")}
              </button>

              <Modal
                open={semanticModalRoute === r.routeName}
                title={`${t("smartRouting.semanticConfig")} — ${r.routeName}`}
                onClose={() => {
                  setSemanticModalRoute(null);
                  // 退出智能路由设置时刷新当前页：让模型画像（难度/专长）与示例数等
                  // 已保存到后端的配置立即反映到路由卡片上
                  load();
                }}
                width="max-h-[90vh]"
              >
                <div className="space-y-2 overflow-y-auto flex-1">
                  {/* ① 判定引擎：优先内嵌 ONNX，可选 OpenAI 兼容端点 */}
                  <div className="rounded-xl border border-border/60 bg-secondary/20 p-3 space-y-2">
                    <div className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider">
                      {t("smartRouting.engineLabel")}
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {(
                        [
                          ["onnx", t("smartRouting.backend_onnx")],
                          ["openai", t("smartRouting.backend_openai")],
                        ] as const
                      ).map(([bk, label]) => {
                        const dNow = semanticDraft[r.routeName];
                        const active = (dNow?.backend || "onnx") === bk;
                        return (
                          <button
                            key={bk}
                            type="button"
                            onClick={() => updateSemanticDraft(r.routeName, { backend: bk })}
                            className={cn(
                              "px-2 py-2 text-xs rounded-lg border transition-colors",
                              active
                                ? "border-primary/50 bg-primary/10 text-foreground font-medium"
                                : "border-border text-muted-foreground hover:bg-accent",
                            )}
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>
                    <p className="text-[10px] text-muted-foreground leading-relaxed">
                      {(semanticDraft[r.routeName]?.backend || "onnx") === "onnx"
                        ? t("smartRouting.engineOnnxDesc")
                        : t("smartRouting.engineOpenaiDesc")}
                    </p>
                    {(semanticDraft[r.routeName]?.backend || "") === "openai" && (
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label
                            htmlFor={`route-sem-base-${r.routeName}`}
                            className="text-[11px] font-medium text-muted-foreground mb-1 block"
                          >
                            {t("smartRouting.baseURL")}
                          </label>
                          <input
                            id={`route-sem-base-${r.routeName}`}
                            value={semanticDraft[r.routeName]?.baseURL ?? ""}
                            onChange={(e) =>
                              updateSemanticDraft(r.routeName, { baseURL: e.target.value })
                            }
                            placeholder="https://api.openai.com/v1"
                            className="h-9 w-full text-sm font-mono bg-secondary/50 border border-border rounded-lg px-3"
                          />
                        </div>
                        <div>
                          <label
                            htmlFor={`route-sem-model-${r.routeName}`}
                            className="text-[11px] font-medium text-muted-foreground mb-1 block"
                          >
                            {t("smartRouting.model")}
                          </label>
                          <input
                            id={`route-sem-model-${r.routeName}`}
                            value={semanticDraft[r.routeName]?.model ?? ""}
                            onChange={(e) =>
                              updateSemanticDraft(r.routeName, { model: e.target.value })
                            }
                            placeholder="text-embedding-3-small"
                            className="h-9 w-full text-sm font-mono bg-secondary/50 border border-border rounded-lg px-3"
                          />
                        </div>
                        <div className="col-span-2">
                          <label
                            htmlFor={`route-sem-key-${r.routeName}`}
                            className="text-[11px] font-medium text-muted-foreground mb-1 block"
                          >
                            {t("modelDetail.apiKey")}
                          </label>
                          <input
                            id={`route-sem-key-${r.routeName}`}
                            type="password"
                            value={semanticDraft[r.routeName]?.apiKey ?? ""}
                            onChange={(e) =>
                              updateSemanticDraft(r.routeName, { apiKey: e.target.value })
                            }
                            className="h-9 w-full text-sm font-mono bg-secondary/50 border border-border rounded-lg px-3"
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  {/* ② 判定说明 */}
                  <div className="rounded-xl border border-sky-500/20 bg-sky-500/5 px-3 py-2">
                    <p className="text-[11px] text-muted-foreground leading-relaxed">
                      {t("smartRouting.profileExplain")}
                    </p>
                  </div>

                  {/* ③ 每个绑定模型的画像：承接难度 + 专长（多选） */}
                  <div className="space-y-2">
                    <div className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider">
                      {t("smartRouting.modelProfiles")}
                    </div>
                    {r.targets.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-border px-4 py-4 text-center text-[11px] text-muted-foreground">
                        {t("smartRouting.routeNoModels")}
                      </div>
                    ) : (
                      r.targets.map((modelName) => {
                        const key = `${r.routeName}\u0000${modelName}`;
                        const pf =
                          profileDraft[key] ?? { complexity: [], capabilities: [] };
                        return (
                          <div
                            key={modelName}
                            className="rounded-xl border border-border/60 bg-secondary/20 p-3 space-y-2"
                          >
                            <div className="text-xs font-semibold text-foreground truncate">
                              {modelName}
                            </div>

                            {/* 承接难度 */}
                            <div>
                              <div className="text-[10px] text-muted-foreground mb-1">
                                {t("smartRouting.profileTierLabel")}
                              </div>
                              <div className="flex flex-wrap gap-1.5">
                                {TIERS.map((tier) => {
                                  const on = pf.complexity.includes(tier);
                                  return (
                                    <button
                                      key={tier}
                                      type="button"
                                      onClick={() =>
                                        toggleProfile(r.routeName, modelName, "complexity", tier)
                                      }
                                      className={cn(
                                        "px-2.5 py-1 text-[11px] rounded-full border transition-colors",
                                        on
                                          ? cn(TIER_TONE[tier], "font-medium")
                                          : "border-border text-muted-foreground hover:bg-accent",
                                      )}
                                    >
                                      {t(`smartRouting.tier_${tier}`)}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>

                            {/* 专长（多选） */}
                            <div>
                              <div className="text-[10px] text-muted-foreground mb-1">
                                {t("smartRouting.profileCapLabel")}
                              </div>
                              <div className="flex flex-wrap gap-1.5">
                                {CAPABILITIES.map((cap) => {
                                  const on = pf.capabilities.includes(cap);
                                  return (
                                    <button
                                      key={cap}
                                      type="button"
                                      onClick={() =>
                                        toggleProfile(r.routeName, modelName, "capabilities", cap)
                                      }
                                      className={cn(
                                        "px-2.5 py-1 text-[11px] rounded-full border transition-colors",
                                        on
                                          ? "border-violet-500/50 bg-violet-500/10 text-violet-600 dark:text-violet-400 font-medium"
                                          : "border-border text-muted-foreground hover:bg-accent",
                                      )}
                                    >
                                      {t(`smartRouting.cap_${cap}`)}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>

                            {/* 自定义示例（可选） */}
                            <div>
                              <div className="text-[10px] text-muted-foreground mb-1">
                                {t("smartRouting.profileExamplesLabel")}
                              </div>
                              <textarea
                                rows={2}
                                value={modelExamplesDraft[key] ?? ""}
                                onChange={(e) =>
                                  setModelExamplesDraft((prev) => ({
                                    ...prev,
                                    [key]: e.target.value,
                                  }))
                                }
                                placeholder={t("smartRouting.examplesPlaceholder")}
                                className="w-full text-sm font-mono bg-secondary/50 border border-border rounded-lg px-3 py-2 leading-relaxed resize-y"
                              />
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>

                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => saveSemantic(r.routeName)}
                      disabled={savingSemantic === r.routeName}
                      className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg bg-foreground/5 border border-foreground/10 hover:bg-foreground/10 transition-colors disabled:opacity-40"
                    >
                      {savingSemantic === r.routeName ? (
                        <Loader2 size={12} className="animate-spin" />
                      ) : (
                        <Save size={12} />
                      )}
                      {semanticSavedFlash === r.routeName ? (
                        <>
                          <Check size={12} className="text-emerald-400" />
                          {t("common.saved")}
                        </>
                      ) : (
                        t("common.save")
                      )}
                    </button>
                  </div>

                  {/* 语义测试：试一试 */}
                  <div className="rounded-xl border border-border/60 bg-secondary/20 p-3">
                    <label
                      htmlFor={`route-test-${r.routeName}`}
                      className="text-[11px] font-medium text-muted-foreground mb-1 block uppercase tracking-wider"
                    >
                      {t("smartRouting.testLabel")}
                    </label>
                    <div className="flex gap-2">
                      <input
                        id={`route-test-${r.routeName}`}
                        value={testText}
                        onChange={(e) => setTestText(e.target.value)}
                        onKeyDown={(e) => e.key === "Enter" && runSemanticTest()}
                        placeholder={t("smartRouting.testPlaceholder")}
                        className="h-9 flex-1 text-sm bg-secondary/50 border border-border rounded-lg px-3"
                      />
                      <button
                        type="button"
                        onClick={runSemanticTest}
                        disabled={testing || !testText.trim()}
                        className="shrink-0 inline-flex items-center gap-1.5 px-3 h-9 text-xs rounded-lg bg-foreground/5 border border-foreground/10 hover:bg-foreground/10 transition-colors disabled:opacity-40"
                      >
                        {testing ? (
                          <Loader2 size={12} className="animate-spin" />
                        ) : (
                          <FlaskConical size={12} />
                        )}
                        {t("smartRouting.testBtn")}
                      </button>
                    </div>
                    {testResult && (
                      <div className="mt-2 text-[11px] font-mono">
                        {testResult.route ? (
                          <span className="text-emerald-400">
                            → {testResult.route} · {testResult.score.toFixed(3)} / 阈值{" "}
                            {testResult.threshold.toFixed(2)}
                            {testResult.margin !== undefined
                              ? ` · 差距 ${testResult.margin.toFixed(3)}`
                              : ""}
                          </span>
                        ) : (
                          <span className="text-yellow-400">
                            ✗ {t("smartRouting.testNoMatch")}
                            {testResult.reason ? ` (${testResult.reason})` : ""}
                          </span>
                        )}
                      </div>
                    )}
                    {/* 各模型符合度：展示每个候选模型的综合分（命中模型高亮） */}
                    {testResult?.scores && testResult.scores.length > 0 && (
                      <div className="mt-2 space-y-1">
                        <div className="text-[10px] text-muted-foreground uppercase tracking-wider">
                          {t("smartRouting.fitTitle")}
                          {testResult.difficulty
                            ? ` · ${t(`smartRouting.diff_${testResult.difficulty}`)}`
                            : ""}
                        </div>
                        {testResult.scores.map((s) => {
                          const isWinner = s.model === testResult.route;
                          const pct = Math.min(100, Math.max(2, s.score * 100));
                          return (
                            <div key={s.model} className="flex items-center gap-2">
                              <span
                                className={cn(
                                  "w-1/2 shrink-0 truncate text-[10px]",
                                  isWinner
                                    ? "text-emerald-400 font-semibold"
                                    : "text-muted-foreground",
                                )}
                              >
                                {s.model}
                              </span>
                              <div className="h-1.5 flex-1 rounded-full bg-secondary/60 overflow-hidden">
                                <div
                                  className={cn(
                                    "h-full rounded-full",
                                    isWinner ? "bg-emerald-400" : "bg-foreground/25",
                                  )}
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                              <span
                                className={cn(
                                  "w-12 shrink-0 text-right text-[10px] tabular-nums",
                                  isWinner ? "text-emerald-400 font-medium" : "text-muted-foreground",
                                )}
                              >
                                {s.score.toFixed(2)}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              </Modal>
            </StatCard>
            );
          })}
        </div>
      )}

      {/* 添加路由弹窗 */}
      <Modal
        open={showAddRoute}
        title={t("smartRouting.addRouteTitle")}
        onClose={() => setShowAddRoute(false)}
      >
        <div className="space-y-4">
          <div>
            <label
              htmlFor="new-route-name"
              className="text-[11px] font-medium text-muted-foreground mb-1.5 block uppercase tracking-wider"
            >
              {t("smartRouting.routeName")}
            </label>
            <Input
              id="new-route-name"
              value={newRouteName}
              onChange={(e) => setNewRouteName(e.target.value)}
              placeholder="chat / code / assistant"
              className="h-10 text-sm bg-secondary/50 border-border"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAddRoute(false)}
              className="px-4 py-2 rounded-lg border border-border text-xs font-medium hover:bg-accent transition-colors"
            >
              {t("common.cancel")}
            </button>
            <button
              type="button"
              onClick={createRoute}
              disabled={creatingRoute || !newRouteName.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-medium hover:bg-primary/90 transition-colors disabled:opacity-40"
            >
              {creatingRoute ? <Loader2 size={12} className="animate-spin" /> : <Plus size={12} />}
              {t("common.save")}
            </button>
          </div>
        </div>
      </Modal>

      {/* 添加模型弹窗：左右结构（左 provider / 右模型）*/}
      <Modal
        open={showAddModel}
        title={`${t("smartRouting.addTitle")}${modelRoute ? ` — ${modelRoute}` : ""}`}
        onClose={() => setShowAddModel(false)}
      >
        <p className="text-xs text-muted-foreground mb-3">{t("smartRouting.addHint")}</p>
        {addableLoading ? (
          <div className="flex justify-center py-10">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground/50" />
          </div>
        ) : addable.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border px-4 py-8 text-center">
            <p className="text-xs text-muted-foreground">{t("smartRouting.addEmpty")}</p>
          </div>
        ) : (
          <div className="grid grid-cols-[140px_1fr] gap-3 max-h-[55vh]">
            {/* 左：provider 列表 */}
            <div className="space-y-1 overflow-y-auto pr-1 border-r border-border/50">
              {addableProviders.map((prov) => (
                <button
                  key={prov.providerType}
                  type="button"
                  onClick={() => setSelectedProvider(prov.providerType)}
                  className={cn(
                    "w-full text-left px-2.5 py-2 rounded-lg text-xs font-medium transition-colors",
                    selectedProvider === prov.providerType
                      ? "bg-sidebar-primary/15 text-sidebar-primary"
                      : "text-muted-foreground hover:bg-accent",
                  )}
                >
                  <span className="block truncate">{prov.providerName}</span>
                  <span className="block text-[10px] text-muted-foreground/70 mt-0.5">
                    {prov.count} {t("smartRouting.modelCount")}
                  </span>
                </button>
              ))}
            </div>
            {/* 右：选中 provider 的模型列表 */}
            <div className="space-y-1.5 overflow-y-auto pl-1">
              {(addableByProvider[selectedProvider ?? -1] || []).length === 0 ? (
                <div className="flex items-center justify-center h-24 rounded-xl border border-dashed border-border text-[11px] text-muted-foreground">
                  {t("smartRouting.selectProviderHint")}
                </div>
              ) : (
                (addableByProvider[selectedProvider ?? -1] || []).map((item) => (
                  <div
                    key={item.modelName}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-border bg-secondary/20"
                  >
                    <span className="min-w-0 text-xs font-medium text-foreground truncate">
                      {stripModelPrefix(item.modelName)}
                    </span>
                    <button
                      type="button"
                      onClick={() => modelRoute && addModelToRoute(modelRoute, item.modelName)}
                      disabled={adding === item.modelName || !modelRoute}
                      className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 text-[11px] rounded-lg bg-foreground/5 border border-foreground/10 hover:bg-foreground/10 transition-colors disabled:opacity-40"
                    >
                      {adding === item.modelName ? (
                        <Loader2 size={12} className="animate-spin" />
                      ) : (
                        <Plus size={12} />
                      )}
                      {t("smartRouting.add")}
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
