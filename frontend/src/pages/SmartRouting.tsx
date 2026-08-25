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
  ArrowDownUp,
  BookOpenText,
  Bot,
  ChevronDown,
  ChevronUp,
  Dices,
  Loader2,
  Minus,
  Plus,
  RefreshCw,
  Repeat,
  Route,
  Scale,
  Server,
  Trash2,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Check, FlaskConical, Save } from "lucide-react";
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
  SetRouteSemanticPreset,
  SetRouteSemantics,
  SetRouteTargetExamples,
  SetRouteTargetPriority,
  SetRouteTargetRole,
  SetRouteTargetWeight,
  TestSemanticRoute,
  ToggleRelay,
} from "../../bindings/token-wails/app/app.js";

interface RouteSemanticConfig {
  backend: string;
  preset: string;
  baseURL: string;
  model: string;
  apiKey: string;
}

interface RouteInfo {
  routeName: string;
  policy: string;
  targets: string[];
  semantic: RouteSemanticConfig;
  threshold: number;
  keywords: string[];
  targetExamples?: Record<string, string[]>; // modelName -> 该模型在语义策略下的示例话语
  targetMeta?: Record<string, RouteTargetMeta>; // modelName -> 该模型在路由中的优先级 / 角色
}

interface RouteTargetMeta {
  model: string;
  priority: number; // 优先级，越小越靠前
  weight: number; // 权重，越大承担请求越多（weighted 策略按比例分配）
  role: string; // 语义路由中的角色（复杂度等级 / 分类意图等）
}

interface RoutingAddableModel {
  modelName: string;
  providerName: string;
  providerType: number;
}

// 语义路由中可选的角色（value 为稳定 ID，展示文案走 i18n）
const ROLE_OPTIONS = [
  "dev",
  "review",
  "translate",
  "summarize",
  "qa",
  "creative",
  "other",
] as const;

// ── 路由形态：每类路由有完全不同的展示与配置界面 ──────────────
type RouteKind =
  | "category" // 智能路由·语义·预设分类：意图↔模型按序对应
  | "semantic-custom" // 智能路由·语义·自定义：每模型示例话语
  | "priority"
  | "weighted"
  | "roundrobin"
  | "random";

function resolveRouteKind(r: {
  policy: string;
  semantic?: { backend?: string; preset?: string };
}): RouteKind {
  if (r.policy === "semantic") {
    const backend = r.semantic?.backend ?? "";
    if (backend === "preset") return "category"; // 预设分类（含遗留 complexity 预设）
    return "semantic-custom"; // 空后端运行时也走内嵌 ONNX，默认即自定义语义
  }
  if (r.policy === "weighted" || r.policy === "roundrobin" || r.policy === "random") {
    return r.policy;
  }
  return "priority";
}

const KIND_META: Record<
  RouteKind,
  { icon: LucideIcon; labelKey: string; hintKey?: string; tone: string }
> = {
  category: {
    icon: BookOpenText,
    labelKey: "kind_category",
    hintKey: "kindHint_category",
    tone: "border-sky-500/30 bg-sky-500/10 text-sky-600 dark:text-sky-400",
  },
  "semantic-custom": {
    icon: Bot,
    labelKey: "kind_semantic_custom",
    hintKey: "kindHint_semantic_custom",
    tone: "border-violet-500/30 bg-violet-500/10 text-violet-600 dark:text-violet-400",
  },
  priority: {
    icon: ArrowDownUp,
    labelKey: "kind_priority",
    tone: "border-border bg-secondary text-muted-foreground",
  },
  weighted: {
    icon: Scale,
    labelKey: "kind_weighted",
    tone: "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
  },
  roundrobin: {
    icon: Repeat,
    labelKey: "kind_roundrobin",
    tone: "border-border bg-secondary text-muted-foreground",
  },
  random: {
    icon: Dices,
    labelKey: "kind_random",
    tone: "border-border bg-secondary text-muted-foreground",
  },
};

// 分类预设的意图清单（key 后缀，顺序与后端 CategoryPresets 严格一致）
const CATEGORY_PRESETS = ["category:dev", "category:general", "category:writing"] as const;
const CATEGORY_INTENTS: Record<string, string[]> = {
  "category:dev": ["dev_1", "dev_2", "dev_3", "dev_4"],
  "category:general": ["general_1", "general_2", "general_3", "general_4"],
  "category:writing": ["writing_1", "writing_2", "writing_3"],
};

function categoryIntents(preset: string): string[] {
  return CATEGORY_INTENTS[preset] ?? CATEGORY_INTENTS["category:dev"];
}

// 弹窗草稿形态：预设分类（免手写）或 自定义示例（每模型话语）
type DraftKind = "category" | "custom";

function draftKindOf(d: { backend: string; preset: string }): DraftKind {
  if (d.backend === "preset") return "category";
  return "custom"; // 空后端/onnx/lexical/openai/ollama → 自定义示例，默认使用内嵌 ONNX
}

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

  // 设置绑定模型在语义路由中的角色（即时保存）
  const saveRole = async (routeName: string, model: string, role: string) => {
    setBusyTarget(`${routeName}\u0000${model}`);
    try {
      const roleTrim = role.trim();
      const res = (await SetRouteTargetRole(routeName, model, roleTrim)) as unknown as Result;
      if (!res?.ok) {
        toast.error(String(res?.error || "role save failed"));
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
                    weight: r.targetMeta?.[model]?.weight ?? 1,
                    role: roleTrim,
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
        threshold: string;
        keywords: string;
      }
    >
  >({});
  const [savingSemantic, setSavingSemantic] = useState<string | null>(null);
  const [semanticSavedFlash, setSemanticSavedFlash] = useState<string | null>(null);
  const [semanticTimer, setSemanticTimer] = useState<Record<string, ReturnType<typeof setTimeout>>>(
    {},
  );

  // 语义策略：每个绑定模型各自的示例话语
  const [modelExamplesDraft, setModelExamplesDraft] = useState<Record<string, string>>({}); // `${routeName}\u0000${model}` -> 文本
  const [savingModelExamples, setSavingModelExamples] = useState<string | null>(null);

  // 语义测试
  const [testRoute, setTestRoute] = useState<string | null>(null);
  const [testText, setTestText] = useState("");
  const [testResult, setTestResult] = useState<{
    route: string;
    score: number;
    threshold: number;
    margin?: number;
    reason: string;
  } | null>(null);
  const [testing, setTesting] = useState(false);

  const openSemanticModal = (routeName: string) => {
    const r = routes.find((x) => x.routeName === routeName);
    const sem = r?.semantic || { backend: "", preset: "", baseURL: "", model: "", apiKey: "" };
    setSemanticDraft((prev) => ({
      ...prev,
      [routeName]: {
        backend: sem.backend || "onnx", // 默认内嵌 ONNX
        preset: sem.preset || "category:dev",
        baseURL: sem.baseURL || "",
        model: sem.model || "",
        apiKey: sem.apiKey || "",
        threshold: String(r?.threshold || 0.25),
        keywords: (r?.keywords || []).join(", "),
      },
    }));
    // 初始化每个绑定模型的示例草稿
    const nextDraft: Record<string, string> = {};
    for (const model of r?.targets || []) {
      const examples = r?.targetExamples?.[model] || [];
      nextDraft[`${routeName}\u0000${model}`] = examples.join("\n");
    }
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
      threshold: string;
      keywords: string;
    }>,
  ) => {
    setSemanticDraft((prev) => ({ ...prev, [routeName]: { ...prev[routeName], ...patch } }));
  };

  // 语义路由内的子标签：预设分类（免手写）↔ 自定义示例（每模型话语）
  const switchSemanticSub = (routeName: string, sub: "category" | "custom") => {
    const cur = semanticDraft[routeName];
    if (!cur) return;
    const k = draftKindOf(cur);
    if (k === sub) return;
    if (sub === "category") {
      updateSemanticDraft(routeName, {
        backend: "preset",
        preset: cur.preset.startsWith("category:") ? cur.preset : "category:dev",
      });
    } else {
      updateSemanticDraft(routeName, {
        backend: cur.backend === "preset" || cur.backend === "" ? "onnx" : cur.backend,
      });
    }
  };

  const saveSemantic = async (routeName: string) => {
    const d = semanticDraft[routeName];
    if (!d) return;
    setSavingSemantic(routeName);
    try {
      const isPreset = d.backend === "preset";
      // onnx / lexical / openai / ollama 全部原样传后端（不做过归一化）
      const backend = isPreset ? "preset" : d.backend || "onnx";
      const keywords = d.keywords
        .split(/[,\n]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const threshold = Math.min(1, Math.max(0, Number(d.threshold) || 0.25));
      let result;
      if (isPreset) {
        result = (await SetRouteSemanticPreset(
          routeName,
          d.preset || "category:dev",
          true,
        )) as unknown as Result;
      } else {
        result = (await SetRouteSemantics(
          routeName,
          backend,
          d.baseURL.trim(),
          d.model.trim(),
          d.apiKey.trim(),
          threshold,
          keywords,
        )) as unknown as Result;
      }
      if (!result?.ok) {
        toast.error(String(result?.error || "save failed"));
        return;
      }
      // 选语义后端即启用 semantic 策略（开箱即用）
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
                  preset: isPreset ? d.preset || "category:dev" : "",
                  baseURL: isPreset ? "" : d.baseURL.trim(),
                  model: isPreset ? "" : d.model.trim(),
                  apiKey: isPreset ? "" : d.apiKey.trim(),
                },
                threshold: isPreset ? r.threshold : threshold,
                keywords: isPreset ? r.keywords : keywords,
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

  // 保存某个绑定模型的示例话语（语义策略下该模型处理哪些请求）
  const saveModelExamples = async (routeName: string, model: string) => {
    const key = `${routeName}\u0000${model}`;
    const examples = (modelExamplesDraft[key] || "")
      .split(/\n+/)
      .map((s) => s.trim())
      .filter(Boolean);
    setSavingModelExamples(model);
    try {
      const result = (await SetRouteTargetExamples(
        routeName,
        model,
        examples,
      )) as unknown as Result;
      if (!result?.ok) {
        toast.error(String(result?.error || "save failed"));
      } else {
        setRoutes((prev) =>
          prev.map((r) =>
            r.routeName === routeName
              ? {
                  ...r,
                  targetExamples: {
                    ...(r as RouteInfo).targetExamples,
                    [model]: examples,
                  },
                }
              : r,
          ),
        );
        toast.success(t("common.saved"));
      }
    } catch (err) {
      toast.error(String(err));
    } finally {
      setSavingModelExamples(null);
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
            const kindMeta = KIND_META[kind];
            const KindIcon = kindMeta.icon;
            const isSmart = kind === "category" || kind === "semantic-custom";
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
                    {t(
                      kind === "category"
                        ? "smartRouting.routeNoModelsCategory"
                        : "smartRouting.routeNoModels",
                    )}
                  </div>
                ) : (
                  <>
                    <p className="text-[10px] text-muted-foreground">
                      {kind === "category"
                        ? t("smartRouting.categoryOrderHint")
                        : r.policy === "weighted"
                          ? t("smartRouting.weightHint")
                          : t("smartRouting.priorityHint")}
                    </p>
                    {r.targets.map((modelName, i) => {
                      const meta = r.targetMeta?.[modelName];
                      const role = meta?.role ?? "";
                      const busy = busyTarget === `${r.routeName}\u0000${modelName}`;
                      const isFirst = i === 0;
                      const isLast = i === r.targets.length - 1;
                      // 分类路由：位置决定意图
                      const intents = categoryIntents(r.semantic?.preset || "category:dev");
                      const intentKey = intents[i % intents.length];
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

                          {/* 分类路由：意图标签（位置对应内置意图） */}
                          {kind === "category" && (
                            <div className="mt-1.5 flex items-center gap-1.5">
                              <span className="px-1.5 py-0.5 rounded-md border border-sky-500/30 bg-sky-500/10 text-sky-600 dark:text-sky-400 text-[10px] font-medium">
                                {t("smartRouting.intentPrefix")} ·{" "}
                                {t(`smartRouting.intent_${intentKey}`)}
                              </span>
                              {exampleCount > 0 && (
                                <span className="text-[10px] text-muted-foreground">
                                  {exampleCount} {t("smartRouting.examplesCount")}
                                </span>
                              )}
                            </div>
                          )}

                          {/* 角色：自定义语义路由下该模型负责的任务 */}
                          {kind === "semantic-custom" && (
                            <div className="mt-1.5 flex items-center gap-1.5">
                              <span className="shrink-0 text-[10px] text-muted-foreground uppercase tracking-wider">
                                {t("smartRouting.role")}
                              </span>
                              <Select
                                value={role}
                                onValueChange={(v) => saveRole(r.routeName, modelName, v)}
                                disabled={busy}
                              >
                                <SelectTrigger className="h-7 flex-1 bg-secondary/50 border-border text-xs">
                                  <SelectValue placeholder={t("smartRouting.rolePlaceholder")} />
                                </SelectTrigger>
                                <SelectContent>
                                  {ROLE_OPTIONS.map((rv) => (
                                    <SelectItem key={rv} value={rv}>
                                      {t(`smartRouting.role_${rv}`)}
                                    </SelectItem>
                                  ))}
                                  {role && !(ROLE_OPTIONS as readonly string[]).includes(role) && (
                                    <SelectItem value={role}>{role}</SelectItem>
                                  )}
                                </SelectContent>
                              </Select>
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
                onClose={() => setSemanticModalRoute(null)}
                width="max-h-[90vh]"
              >
                <div className="space-y-2 overflow-y-auto flex-1">
                  {/* 语义路由：预设分类（免手写）/ 自定义示例（每模型话语），布局保持不变 */}
                  <div>
                    {(() => {
                      const dNow = semanticDraft[r.routeName];
                      const sub = dNow ? draftKindOf(dNow) : "custom";
                      return (
                        <div className="flex gap-1.5">
                          {(
                            [
                              ["custom", t("smartRouting.subtab_custom")], // LLM 路由（默认，置前）
                              ["category", t("smartRouting.subtab_category")],
                            ] as const
                          ).map(([subKey, label]) => (
                            <button
                              key={subKey}
                              type="button"
                              onClick={() => switchSemanticSub(r.routeName, subKey)}
                              className={cn(
                                "px-2.5 py-1 text-[11px] rounded-full border transition-colors",
                                sub === subKey
                                  ? "border-foreground/40 bg-foreground/10 text-foreground font-medium"
                                  : "border-border text-muted-foreground hover:bg-accent",
                              )}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                      );
                    })()}
                  </div>

                  {(() => {
                    const d = semanticDraft[r.routeName];
                    if (!d) return null;
                    const modalKind = draftKindOf(d);

                    /* ── 分类路由：预设芯片 + 意图↔模型映射表 ── */
                    if (modalKind === "category") {
                      const legacyComplexity = d.preset !== "" && !d.preset.startsWith("category:");
                      const curPreset = d.preset.startsWith("category:") ? d.preset : "category:dev";
                      const intents = categoryIntents(curPreset);
                      return (
                        <div className="space-y-2">
                          <div className="flex flex-wrap gap-1.5">
                            {CATEGORY_PRESETS.map((pid) => (
                              <button
                                key={pid}
                                type="button"
                                onClick={() => updateSemanticDraft(r.routeName, { preset: pid })}
                                className={cn(
                                  "px-3 py-1.5 text-xs rounded-lg border transition-colors",
                                  (!legacyComplexity && curPreset === pid) ||
                                    (legacyComplexity && pid === "category:dev")
                                    ? "border-sky-500/50 bg-sky-500/10 text-sky-600 dark:text-sky-400 font-medium"
                                    : "border-border text-muted-foreground hover:bg-accent",
                                )}
                              >
                                {t(`smartRouting.preset_${pid.replace(":", "_")}`)}
                              </button>
                            ))}
                          </div>
                          {legacyComplexity ? (
                            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3">
                              <p className="text-[11px] text-amber-600 dark:text-amber-400">
                                {t("smartRouting.legacyComplexityNote")}
                              </p>
                            </div>
                          ) : (
                            <div className="rounded-xl border border-border/60 bg-secondary/20 p-3 space-y-1.5">
                            <div className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider">
                              {t("smartRouting.catMapTitle")}
                            </div>
                            {r.targets.length === 0 ? (
                              <p className="text-[11px] text-muted-foreground">
                                {t("smartRouting.routeNoModelsCategory")}
                              </p>
                            ) : (
                              r.targets.map((m, i) => (
                                <div key={m} className="flex items-center gap-2 text-xs">
                                  <span className="w-4 text-right text-[10px] text-muted-foreground tabular-nums shrink-0">
                                    {i + 1}
                                  </span>
                                  <span className="px-1.5 py-0.5 rounded-md border border-sky-500/30 bg-sky-500/10 text-sky-600 dark:text-sky-400 text-[10px] font-medium shrink-0">
                                    {t(`smartRouting.intent_${intents[i % intents.length]}`)}
                                  </span>
                                  <span className="min-w-0 flex-1 truncate font-medium text-foreground">
                                    {m}
                                  </span>
                                </div>
                              ))
                            )}
                            <p className="text-[10px] text-muted-foreground pt-1">
                              {t("smartRouting.catAutofillNote")}
                            </p>
                          </div>
                          )}
                          <p className="text-[10px] text-muted-foreground">
                            {t("smartRouting.categoryOrderHint")}
                          </p>
                        </div>
                      );
                    }

                    /* ── 自定义语义：后端选择 + 每模型示例话语 + 阈值/关键词 ── */
                    return (
                      <>
                        <div>
                          <label
                            htmlFor={`route-sem-backend-${r.routeName}`}
                            className="text-[11px] font-medium text-muted-foreground mb-1 block uppercase tracking-wider"
                          >
                            {t("smartRouting.semBackend")}
                          </label>
                          <Select
                            value={d.backend || "onnx"}
                            onValueChange={(v) => updateSemanticDraft(r.routeName, { backend: v })}
                          >
                            <SelectTrigger
                              id={`route-sem-backend-${r.routeName}`}
                              className="h-9 w-full bg-secondary/50 border-border"
                            >
                              <SelectValue placeholder={t("smartRouting.semBackend")} />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="onnx">{t("smartRouting.backend_onnx")}</SelectItem>
                              <SelectItem value="lexical">
                                {t("smartRouting.backend_lexical")}
                              </SelectItem>
                              <SelectItem value="openai">
                                {t("smartRouting.backend_openai")}
                              </SelectItem>
                              <SelectItem value="ollama">
                                {t("smartRouting.backend_ollama")}
                              </SelectItem>
                            </SelectContent>
                          </Select>
                          <p className="text-[10px] text-muted-foreground mt-1">
                            {d.backend === "lexical"
                              ? t("smartRouting.backend_lexicalDesc")
                              : d.backend === "ollama"
                                ? t("smartRouting.backend_ollamaDesc")
                                : d.backend === "openai"
                                  ? t("smartRouting.backend_openaiDesc")
                                  : t("smartRouting.backend_onnxDesc")}
                          </p>
                        </div>

                        {(d.backend === "ollama" || d.backend === "openai") && (
                          <div className="grid grid-cols-2 gap-3">
                            <div>
                              <label
                                htmlFor={`route-sem-base-${r.routeName}`}
                                className="text-[11px] font-medium text-muted-foreground mb-1 block uppercase tracking-wider"
                              >
                                {t("smartRouting.baseURL")}
                              </label>
                              <input
                                id={`route-sem-base-${r.routeName}`}
                                value={d.baseURL ?? ""}
                                onChange={(e) =>
                                  updateSemanticDraft(r.routeName, { baseURL: e.target.value })
                                }
                                placeholder="http://127.0.0.1:11434/v1"
                                className="h-9 w-full text-sm font-mono bg-secondary/50 border border-border rounded-lg px-3"
                              />
                            </div>
                            <div>
                              <label
                                htmlFor={`route-sem-model-${r.routeName}`}
                                className="text-[11px] font-medium text-muted-foreground mb-1 block uppercase tracking-wider"
                              >
                                {t("smartRouting.model")}
                              </label>
                              <input
                                id={`route-sem-model-${r.routeName}`}
                                value={d.model ?? ""}
                                onChange={(e) =>
                                  updateSemanticDraft(r.routeName, { model: e.target.value })
                                }
                                placeholder="nomic-embed-text"
                                className="h-9 w-full text-sm font-mono bg-secondary/50 border border-border rounded-lg px-3"
                              />
                            </div>
                          </div>
                        )}

                        {d.backend === "openai" && (
                          <div>
                            <label
                              htmlFor={`route-sem-key-${r.routeName}`}
                              className="text-[11px] font-medium text-muted-foreground mb-1 block uppercase tracking-wider"
                            >
                              {t("modelDetail.apiKey")}
                            </label>
                            <input
                              id={`route-sem-key-${r.routeName}`}
                              type="password"
                              value={d.apiKey ?? ""}
                              onChange={(e) =>
                                updateSemanticDraft(r.routeName, { apiKey: e.target.value })
                              }
                              className="h-9 w-full text-sm font-mono bg-secondary/50 border border-border rounded-lg px-3"
                            />
                          </div>
                        )}

                        <div>
                          <label className="text-[11px] font-medium text-muted-foreground mb-2 block uppercase tracking-wider">
                            {t("smartRouting.modelExamples")}
                          </label>
                          {r.targets.length === 0 ? (
                            <div className="rounded-xl border border-dashed border-border px-4 py-4 text-center text-[11px] text-muted-foreground">
                              {t("smartRouting.routeNoModels")}
                            </div>
                          ) : (
                            <div className="space-y-3">
                              {r.targets.map((modelName) => {
                                const key = `${r.routeName}\u0000${modelName}`;
                                const isSaving = savingModelExamples === modelName;
                                return (
                                  <div
                                    key={modelName}
                                    className="rounded-xl border border-border/60 bg-secondary/20 p-3"
                                  >
                                    <div className="flex items-center justify-between mb-1.5">
                                      <span className="text-xs font-semibold text-foreground truncate">
                                        {modelName}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => saveModelExamples(r.routeName, modelName)}
                                        disabled={isSaving}
                                        className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 text-[11px] rounded-lg bg-foreground/5 border border-foreground/10 hover:bg-foreground/10 transition-colors disabled:opacity-40"
                                      >
                                        {isSaving ? (
                                          <Loader2 size={11} className="animate-spin" />
                                        ) : (
                                          <Save size={11} />
                                        )}
                                        {t("common.save")}
                                      </button>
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
                                );
                              })}
                            </div>
                          )}
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label
                              htmlFor={`route-threshold-${r.routeName}`}
                              className="text-[11px] font-medium text-muted-foreground mb-1 block uppercase tracking-wider"
                            >
                              {t("smartRouting.threshold")}
                            </label>
                            <input
                              id={`route-threshold-${r.routeName}`}
                              type="number"
                              min={0}
                              max={1}
                              step={0.05}
                              value={d.threshold ?? "0.25"}
                              onChange={(e) =>
                                updateSemanticDraft(r.routeName, { threshold: e.target.value })
                              }
                              className="h-9 w-full text-sm font-mono bg-secondary/50 border border-border rounded-lg px-3"
                            />
                          </div>
                          <div>
                            <label
                              htmlFor={`route-keywords-${r.routeName}`}
                              className="text-[11px] font-medium text-muted-foreground mb-1 block uppercase tracking-wider"
                            >
                              {t("smartRouting.keywords")}
                            </label>
                            <input
                              id={`route-keywords-${r.routeName}`}
                              value={d.keywords ?? ""}
                              onChange={(e) =>
                                updateSemanticDraft(r.routeName, { keywords: e.target.value })
                              }
                              placeholder="golang, rust, 代码"
                              className="h-9 w-full text-sm font-mono bg-secondary/50 border border-border rounded-lg px-3"
                            />
                          </div>
                        </div>
                      </>
                    );
                  })()}


                  <div className="flex items-center justify-between gap-2">
                    <div className="text-[11px] text-muted-foreground">
                      {t("smartRouting.semanticHint")}
                    </div>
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
                      {item.modelName}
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
