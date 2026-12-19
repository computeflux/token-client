import { Page, PageHeader } from "@/components/Page";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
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
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from "@/components/ui/item";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useNavigation } from "@/contexts/NavigationContext";
import { cn } from "@/lib/utils";
import {
  ChevronDownIcon,
  ChevronUpIcon,
  CircleAlertIcon,
  CircleCheckIcon,
  FlaskConicalIcon,
  MinusIcon,
  PackageOpenIcon,
  PlusIcon,
  RefreshCwIcon,
  RouteIcon,
  SaveIcon,
  ServerIcon,
  SettingsIcon,
  Trash2Icon,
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
const TIER_VARIANT: Record<string, "success" | "warning" | "destructive"> = {
  easy: "success",
  medium: "warning",
  hard: "destructive",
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

// 绑定模型的唯一键（路由名 + 模型名），用于草稿 / 忙碌状态的索引
const targetKeyOf = (routeName: string, modelName: string) => `${routeName}\u0000${modelName}`;

export default function SmartRouting() {
  const { t } = useTranslation();
  const { setCurrentPage } = useNavigation();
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

  // 删除确认（AlertDialog）
  const [removeRouteTarget, setRemoveRouteTarget] = useState<string | null>(null);
  const [deletingRoute, setDeletingRoute] = useState(false);
  const [removeTargetModel, setRemoveTargetModel] = useState<{
    routeName: string;
    modelName: string;
  } | null>(null);
  const [removingModel, setRemovingModel] = useState(false);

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

  const confirmRemoveRoute = async () => {
    if (!removeRouteTarget) return;
    setDeletingRoute(true);
    try {
      const result = (await RemoveRoute(removeRouteTarget)) as unknown as Result;
      if (!result?.ok) {
        toast.error(String(result?.error || "delete failed"));
      } else {
        toast.success(t("smartRouting.routeRemoved"));
        await load();
      }
    } catch (err) {
      toast.error(String(err));
    } finally {
      setDeletingRoute(false);
      setRemoveRouteTarget(null);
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

  // 跳转到模型配置页（配置厂商 Key 后即可在弹窗中选中模型）
  const goToModelConfig = () => {
    setShowAddModel(false);
    setCurrentPage("models");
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

  const confirmRemoveModel = async () => {
    if (!removeTargetModel) return;
    const { routeName, modelName } = removeTargetModel;
    setRemovingModel(true);
    try {
      const result = (await RemoveRouteModel(routeName, modelName)) as unknown as Result;
      if (!result?.ok) {
        toast.error(String(result?.error || "remove failed"));
      } else {
        await load();
      }
    } catch (err) {
      toast.error(String(err));
    } finally {
      setRemovingModel(false);
      setRemoveTargetModel(null);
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

  // 设置某模型的承接难度 / 专长（ToggleGroup 多选，整体替换）
  const setProfileField = (
    routeName: string,
    model: string,
    field: "complexity" | "capabilities",
    values: string[],
  ) => {
    const key = targetKeyOf(routeName, model);
    setProfileDraft((prev) => ({
      ...prev,
      [key]: { ...(prev[key] ?? { complexity: [], capabilities: [] }), [field]: values },
    }));
  };

  const closeSemanticDialog = () => {
    setSemanticModalRoute(null);
    // 退出智能路由设置时刷新当前页：让模型画像（难度/专长）与示例数等
    // 已保存到后端的配置立即反映到路由卡片上
    load();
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

  // 智能路由设置弹窗：当前正在配置的路由
  const semDraft = semanticModalRoute ? semanticDraft[semanticModalRoute] : undefined;
  const semBackend = semDraft?.backend || "onnx";
  const semanticTargets = routes.find((r) => r.routeName === semanticModalRoute)?.targets ?? [];

  return (
    <Page>
      <PageHeader title={t("smartRouting.title")} description={t("smartRouting.description")}>
        <Button variant="outline" size="sm" onClick={load} disabled={loading}>
          {loading ? (
            <Spinner data-icon="inline-start" />
          ) : (
            <RefreshCwIcon data-icon="inline-start" />
          )}
          {t("dashboard.refresh")}
        </Button>
        <Button size="sm" onClick={() => setShowAddRoute(true)}>
          <PlusIcon data-icon="inline-start" />
          {t("smartRouting.addRoute")}
        </Button>
      </PageHeader>

      {/* Relay 状态 */}
      <Item variant="outline">
        <ItemMedia variant="icon">
          <ServerIcon />
        </ItemMedia>
        <ItemContent>
          <ItemTitle>{t("smartRouting.relayEntry")}</ItemTitle>
          <ItemDescription className="font-mono text-xs">
            127.0.0.1:{relay?.port ?? 18080} · {t("smartRouting.requests")}{" "}
            {relay?.requestCount ?? 0}
          </ItemDescription>
        </ItemContent>
        <ItemActions>
          <Badge
            variant={relay?.running ? "success" : "secondary"}
            className="justify-center rounded-2xl px-3 text-sm font-medium border-none bg-[none]"
          >
            {relay?.running ? t("smartRouting.relayRunning") : t("smartRouting.relayStopped")}
          </Badge>
          <Button
            variant={relay?.running ? "destructive" : "outline"}
            size="sm"
            className="w-32 justify-center"
            onClick={toggleRelay}
            disabled={toggling}
          >
            {toggling ? <Spinner data-icon="inline-start" /> : null}
            {relay?.running ? t("smartRouting.stop") : t("smartRouting.start")}
          </Button>
        </ItemActions>
      </Item>

      {/* 路由列表 */}
      {loading ? (
        <div className="flex flex-col gap-4">
          <Skeleton className="h-44" />
          <Skeleton className="h-44" />
        </div>
      ) : routes.length === 0 ? (
        <Empty className="border border-dashed bg-muted/30">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <RouteIcon />
            </EmptyMedia>
            <EmptyTitle>{t("smartRouting.noModels")}</EmptyTitle>
          </EmptyHeader>
          <EmptyContent>
            <Button onClick={() => setShowAddRoute(true)}>
              <PlusIcon data-icon="inline-start" />
              {t("smartRouting.addRoute")}
            </Button>
          </EmptyContent>
        </Empty>
      ) : (
        <div className="flex flex-col gap-4">
          {routes.map((r) => {
            const kind = resolveRouteKind(r);
            const isSmart = kind === "profile";
            return (
              <Card key={r.routeName}>
                <CardHeader>
                  <CardTitle className="flex min-w-0 items-center gap-2">
                    <span className="truncate">{r.routeName}</span>
                    <Badge variant="secondary">{t(`smartRouting.kind_${kind}`)}</Badge>
                  </CardTitle>
                  <CardDescription>
                    {r.policy === "weighted"
                      ? t("smartRouting.weightHint")
                      : kind === "profile"
                        ? t("smartRouting.profileHint")
                        : t("smartRouting.priorityHint")}
                  </CardDescription>
                  <CardAction className="flex items-center gap-2">
                    {isSmart && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => openSemanticModal(r.routeName)}
                      >
                        {t("smartRouting.semanticConfig")}
                      </Button>
                    )}
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setRemoveRouteTarget(r.routeName)}
                    >
                      <Trash2Icon data-icon="inline-start" />
                      {t("smartRouting.removeRouteShort")}
                    </Button>
                  </CardAction>
                </CardHeader>

                <CardContent className="flex flex-col gap-4">
                  {/* 调度策略 */}
                  <div className="flex flex-wrap items-end justify-between gap-3">
                    <Field className="max-w-56">
                      <FieldLabel htmlFor={`route-policy-${r.routeName}`}>
                        {t("modelDetail.routingPolicy")}
                      </FieldLabel>
                      <Select
                        value={r.policy || "priority"}
                        onValueChange={(v) => setPolicy(r.routeName, v)}
                      >
                        <SelectTrigger id={`route-policy-${r.routeName}`} className="w-full">
                          <SelectValue placeholder={t("modelDetail.routingPolicy")} />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectGroup>
                            {policies.map((p) => (
                              <SelectItem key={p} value={p}>
                                {t(`modelDetail.policy_${p}`)}
                              </SelectItem>
                            ))}
                          </SelectGroup>
                        </SelectContent>
                      </Select>
                    </Field>
                    <Badge variant="outline" className="font-mono font-normal tabular-nums">
                      {r.targets.length} {t("smartRouting.modelCount")}
                    </Badge>
                  </div>

                  {/* 绑定的目标模型 */}
                  {r.targets.length === 0 ? (
                    <Empty className="border border-dashed bg-muted/30 py-8">
                      <EmptyHeader>
                        <EmptyDescription>{t("smartRouting.routeNoModels")}</EmptyDescription>
                      </EmptyHeader>
                    </Empty>
                  ) : (
                    <ItemGroup className="gap-2">
                      {r.targets.map((modelName, i) => {
                        const meta = r.targetMeta?.[modelName];
                        const busy = busyTarget === targetKeyOf(r.routeName, modelName);
                        const isFirst = i === 0;
                        const isLast = i === r.targets.length - 1;
                        const exampleCount = r.targetExamples?.[modelName]?.length ?? 0;
                        const weight = meta?.weight ?? 1;
                        return (
                          <Item key={modelName} variant="outline" size="sm">
                            {/* ↑↓ 排序 = 优先级 */}
                            <div className="flex shrink-0 items-center gap-0.5">
                              <Button
                                variant="ghost"
                                size="icon"
                                onClick={() => moveTarget(r.routeName, modelName, -1)}
                                disabled={busy || isFirst}
                                aria-label={t("smartRouting.priorityUp")}
                              >
                                <ChevronUpIcon />
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon"
                                onClick={() => moveTarget(r.routeName, modelName, 1)}
                                disabled={busy || isLast}
                                aria-label={t("smartRouting.priorityDown")}
                              >
                                <ChevronDownIcon />
                              </Button>
                            </div>

                            <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-muted font-mono text-xs text-muted-foreground tabular-nums">
                              {busy ? <Spinner className="size-3" /> : i + 1}
                            </span>

                            <ItemContent className="min-w-0">
                              <ItemTitle className="w-full truncate">{modelName}</ItemTitle>

                              {/* 智能路由：画像摘要（承接难度 + 专长） */}
                              {kind === "profile" && (
                                <div className="flex flex-wrap items-center gap-1">
                                  {(meta?.complexity ?? []).length === 0 ? (
                                    <Badge variant="outline">{t("smartRouting.tierAll")}</Badge>
                                  ) : (
                                    meta?.complexity?.map((tier) => (
                                      <Badge key={tier} variant={TIER_VARIANT[tier] ?? "secondary"}>
                                        {t(`smartRouting.tier_${tier}`)}
                                      </Badge>
                                    ))
                                  )}
                                  {(meta?.capabilities ?? []).map((cap) => (
                                    <Badge key={cap} variant="secondary">
                                      {t(`smartRouting.cap_${cap}`)}
                                    </Badge>
                                  ))}
                                  {exampleCount > 0 && (
                                    <span className="text-xs text-muted-foreground">
                                      {t("smartRouting.examplesCount", { count: exampleCount })}
                                    </span>
                                  )}
                                </div>
                              )}
                            </ItemContent>

                            <ItemActions>
                              {/* 权重：weighted 策略下该模型承担请求的比例 */}
                              {r.policy === "weighted" && (
                                <div className="flex items-center gap-1">
                                  <Button
                                    variant="outline"
                                    size="icon"
                                    onClick={() => saveWeight(r.routeName, modelName, weight - 10)}
                                    disabled={busy || weight <= 0}
                                    aria-label={t("smartRouting.weightDecrease")}
                                  >
                                    <MinusIcon />
                                  </Button>
                                  <span className="w-10 text-center font-mono text-xs font-semibold tabular-nums">
                                    {weight}
                                  </span>
                                  <Button
                                    variant="outline"
                                    size="icon"
                                    onClick={() => saveWeight(r.routeName, modelName, weight + 10)}
                                    disabled={busy || weight >= 100}
                                    aria-label={t("smartRouting.weightIncrease")}
                                  >
                                    <PlusIcon />
                                  </Button>
                                </div>
                              )}

                              <Button
                                variant="ghost"
                                size="icon"
                                onClick={() =>
                                  setRemoveTargetModel({
                                    routeName: r.routeName,
                                    modelName,
                                  })
                                }
                                disabled={removingModel || busy}
                                aria-label={t("smartRouting.remove")}
                                className="text-muted-foreground hover:text-destructive"
                              >
                                <Trash2Icon />
                              </Button>
                            </ItemActions>
                          </Item>
                        );
                      })}
                    </ItemGroup>
                  )}
                </CardContent>

                <CardFooter>
                  <Button variant="outline" size="sm" onClick={() => openAddModel(r.routeName)}>
                    <PlusIcon data-icon="inline-start" />
                    {t("smartRouting.addModel")}
                  </Button>
                </CardFooter>
              </Card>
            );
          })}
        </div>
      )}

      {/* 智能路由设置弹窗 */}
      <Dialog
        open={semanticModalRoute !== null}
        onOpenChange={(open) => {
          if (!open) closeSemanticDialog();
        }}
      >
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {t("smartRouting.semanticConfig")}
              {semanticModalRoute ? ` — ${semanticModalRoute}` : ""}
            </DialogTitle>
            <DialogDescription>{t("smartRouting.profileHint")}</DialogDescription>
          </DialogHeader>

          <div className="flex max-h-[60vh] flex-col gap-4 overflow-y-auto pr-1">
            {/* 判定引擎：优先内嵌 ONNX，可选 OpenAI 兼容端点 */}
            <FieldSet className="gap-2">
              <FieldLegend variant="label">{t("smartRouting.engineLabel")}</FieldLegend>
              <ToggleGroup
                type="single"
                variant="outline"
                size="sm"
                spacing={1}
                value={semBackend}
                onValueChange={(value) => {
                  if (!value || !semanticModalRoute) return;
                  updateSemanticDraft(semanticModalRoute, { backend: value });
                }}
                className="w-full"
              >
                <ToggleGroupItem value="onnx" className="flex-1">
                  {t("smartRouting.backend_onnx")}
                </ToggleGroupItem>
                <ToggleGroupItem value="openai" className="flex-1">
                  {t("smartRouting.backend_openai")}
                </ToggleGroupItem>
              </ToggleGroup>
              <FieldDescription>
                {semBackend === "onnx"
                  ? t("smartRouting.engineOnnxDesc")
                  : t("smartRouting.engineOpenaiDesc")}
              </FieldDescription>
            </FieldSet>

            {semBackend === "openai" && (
              <FieldGroup className="grid grid-cols-2 gap-4">
                <Field>
                  <FieldLabel htmlFor="route-sem-base">{t("smartRouting.baseURL")}</FieldLabel>
                  <Input
                    id="route-sem-base"
                    value={semDraft?.baseURL ?? ""}
                    onChange={(e) =>
                      semanticModalRoute &&
                      updateSemanticDraft(semanticModalRoute, { baseURL: e.target.value })
                    }
                    placeholder="https://api.openai.com/v1"
                    className="font-mono"
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="route-sem-model">{t("smartRouting.model")}</FieldLabel>
                  <Input
                    id="route-sem-model"
                    value={semDraft?.model ?? ""}
                    onChange={(e) =>
                      semanticModalRoute &&
                      updateSemanticDraft(semanticModalRoute, { model: e.target.value })
                    }
                    placeholder="text-embedding-3-small"
                    className="font-mono"
                  />
                </Field>
                <Field className="col-span-2">
                  <FieldLabel htmlFor="route-sem-key">{t("modelDetail.apiKey")}</FieldLabel>
                  <Input
                    id="route-sem-key"
                    type="password"
                    value={semDraft?.apiKey ?? ""}
                    onChange={(e) =>
                      semanticModalRoute &&
                      updateSemanticDraft(semanticModalRoute, { apiKey: e.target.value })
                    }
                    className="font-mono"
                  />
                </Field>
              </FieldGroup>
            )}

            {/* 判定说明 */}
            <Alert>
              <CircleAlertIcon />
              <AlertDescription>{t("smartRouting.profileExplain")}</AlertDescription>
            </Alert>

            {/* 每个绑定模型的画像：承接难度 + 专长（多选） */}
            <FieldSet className="gap-2">
              <FieldLegend variant="label">{t("smartRouting.modelProfiles")}</FieldLegend>

              {semanticTargets.length === 0 ? (
                <Empty className="border py-8">
                  <EmptyHeader>
                    <EmptyDescription>{t("smartRouting.routeNoModels")}</EmptyDescription>
                  </EmptyHeader>
                </Empty>
              ) : (
                <div className="flex flex-col gap-3">
                  {semanticTargets.map((modelName) => {
                    const key = targetKeyOf(semanticModalRoute ?? "", modelName);
                    const pf = profileDraft[key] ?? { complexity: [], capabilities: [] };
                    return (
                      <Card key={modelName} size="sm">
                        <CardHeader>
                          <CardTitle className="truncate">{modelName}</CardTitle>
                        </CardHeader>
                        <CardContent className="flex flex-col gap-3">
                          {/* 承接难度 */}
                          <FieldSet className="gap-2">
                            <FieldLegend variant="label">
                              {t("smartRouting.profileTierLabel")}
                            </FieldLegend>
                            <ToggleGroup
                              type="multiple"
                              variant="outline"
                              size="sm"
                              spacing={1}
                              value={pf.complexity}
                              onValueChange={(value) =>
                                setProfileField(
                                  semanticModalRoute ?? "",
                                  modelName,
                                  "complexity",
                                  value,
                                )
                              }
                            >
                              {TIERS.map((tier) => (
                                <ToggleGroupItem key={tier} value={tier}>
                                  {t(`smartRouting.tier_${tier}`)}
                                </ToggleGroupItem>
                              ))}
                            </ToggleGroup>
                          </FieldSet>

                          {/* 专长（多选） */}
                          <FieldSet className="gap-2">
                            <FieldLegend variant="label">
                              {t("smartRouting.profileCapLabel")}
                            </FieldLegend>
                            <ToggleGroup
                              type="multiple"
                              variant="outline"
                              size="sm"
                              spacing={1}
                              value={pf.capabilities}
                              onValueChange={(value) =>
                                setProfileField(
                                  semanticModalRoute ?? "",
                                  modelName,
                                  "capabilities",
                                  value,
                                )
                              }
                              className="flex-wrap"
                            >
                              {CAPABILITIES.map((cap) => (
                                <ToggleGroupItem key={cap} value={cap}>
                                  {t(`smartRouting.cap_${cap}`)}
                                </ToggleGroupItem>
                              ))}
                            </ToggleGroup>
                          </FieldSet>

                          {/* 自定义示例（可选） */}
                          <Field>
                            <FieldLabel htmlFor={`route-sem-ex-${key.replaceAll("\u0000", "-")}`}>
                              {t("smartRouting.profileExamplesLabel")}
                            </FieldLabel>
                            <Textarea
                              id={`route-sem-ex-${key.replaceAll("\u0000", "-")}`}
                              value={modelExamplesDraft[key] ?? ""}
                              onChange={(e) =>
                                setModelExamplesDraft((prev) => ({
                                  ...prev,
                                  [key]: e.target.value,
                                }))
                              }
                              placeholder={t("smartRouting.examplesPlaceholder")}
                              className="font-mono"
                            />
                          </Field>
                        </CardContent>
                      </Card>
                    );
                  })}
                </div>
              )}
            </FieldSet>

            {/* 语义测试：试一试 */}
            <Field>
              <FieldLabel htmlFor="route-test">{t("smartRouting.testLabel")}</FieldLabel>
              <div className="flex gap-2">
                <Input
                  id="route-test"
                  value={testText}
                  onChange={(e) => setTestText(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && runSemanticTest()}
                  placeholder={t("smartRouting.testPlaceholder")}
                  className="flex-1"
                />
                <Button
                  variant="outline"
                  className="shrink-0"
                  onClick={runSemanticTest}
                  disabled={testing || !testText.trim()}
                >
                  {testing ? (
                    <Spinner data-icon="inline-start" />
                  ) : (
                    <FlaskConicalIcon data-icon="inline-start" />
                  )}
                  {t("smartRouting.testBtn")}
                </Button>
              </div>

              {testResult &&
                (testResult.route ? (
                  <Alert>
                    <CircleCheckIcon />
                    <AlertDescription className="font-mono text-xs">
                      {`→ ${testResult.route} · ${testResult.score.toFixed(3)} / ${t(
                        "smartRouting.threshold",
                      )} ${testResult.threshold.toFixed(2)}`}
                    </AlertDescription>
                  </Alert>
                ) : (
                  <Alert variant="destructive">
                    <CircleAlertIcon />
                    <AlertDescription className="font-mono text-xs">
                      {`${t("smartRouting.testNoMatch")}${
                        testResult.reason ? ` (${testResult.reason})` : ""
                      }`}
                    </AlertDescription>
                  </Alert>
                ))}

              {/* 各模型符合度：展示每个候选模型的综合分（命中模型高亮） */}
              {testResult?.scores && testResult.scores.length > 0 && (
                <div className="flex flex-col gap-1.5">
                  <div className="text-xs text-muted-foreground">
                    {t("smartRouting.fitTitle")}
                    {testResult.difficulty
                      ? ` · ${t(`smartRouting.diff_${testResult.difficulty}`)}`
                      : ""}
                  </div>
                  {testResult.scores.map((s) => {
                    const isWinner = s.model === testResult.route;
                    return (
                      <div key={s.model} className="flex items-center gap-2">
                        <span
                          className={cn(
                            "w-1/2 shrink-0 truncate text-xs",
                            isWinner ? "font-medium text-success" : "text-muted-foreground",
                          )}
                        >
                          {s.model}
                        </span>
                        <Progress
                          value={Math.min(100, Math.max(2, s.score * 100))}
                          className={cn(
                            "flex-1",
                            isWinner && "[&>[data-slot=progress-indicator]]:bg-success",
                          )}
                        />
                        <span
                          className={cn(
                            "w-12 shrink-0 text-right text-xs tabular-nums",
                            isWinner ? "font-medium text-success" : "text-muted-foreground",
                          )}
                        >
                          {s.score.toFixed(2)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </Field>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={closeSemanticDialog}>
              {t("common.close")}
            </Button>
            <Button
              disabled={savingSemantic === semanticModalRoute}
              onClick={() => semanticModalRoute && saveSemantic(semanticModalRoute)}
            >
              {savingSemantic === semanticModalRoute ? (
                <Spinner data-icon="inline-start" />
              ) : semanticSavedFlash === semanticModalRoute ? (
                <CircleCheckIcon data-icon="inline-start" />
              ) : (
                <SaveIcon data-icon="inline-start" />
              )}
              {semanticSavedFlash === semanticModalRoute ? t("common.saved") : t("common.save")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 添加路由弹窗 */}
      <Dialog open={showAddRoute} onOpenChange={setShowAddRoute}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("smartRouting.addRouteTitle")}</DialogTitle>
            <DialogDescription>{t("smartRouting.routeNameHint")}</DialogDescription>
          </DialogHeader>

          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="new-route-name">{t("smartRouting.routeName")}</FieldLabel>
              <Input
                id="new-route-name"
                value={newRouteName}
                onChange={(e) => setNewRouteName(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && createRoute()}
                placeholder="chat / code / assistant"
              />
            </Field>
          </FieldGroup>

          <DialogFooter>
            <Button variant="outline" onClick={() => setShowAddRoute(false)}>
              {t("common.cancel")}
            </Button>
            <Button disabled={creatingRoute || !newRouteName.trim()} onClick={createRoute}>
              {creatingRoute ? (
                <Spinner data-icon="inline-start" />
              ) : (
                <PlusIcon data-icon="inline-start" />
              )}
              {t("common.save")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 添加模型弹窗：左右结构（左 provider / 右模型） */}
      <Dialog open={showAddModel} onOpenChange={setShowAddModel}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {t("smartRouting.addTitle")}
              {modelRoute ? ` — ${modelRoute}` : ""}
            </DialogTitle>
            <DialogDescription>{t("smartRouting.addHint")}</DialogDescription>
          </DialogHeader>

          {addableLoading ? (
            <div className="flex flex-col gap-2 py-2">
              <Skeleton className="h-10" />
              <Skeleton className="h-10" />
              <Skeleton className="h-10" />
              <Skeleton className="h-10" />
            </div>
          ) : addable.length === 0 ? (
            <Empty className="border border-dashed bg-muted/30 py-10">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <PackageOpenIcon />
                </EmptyMedia>
                <EmptyDescription>{t("smartRouting.addEmpty")}</EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <div className="grid max-h-[55vh] grid-cols-[160px_1fr] gap-4">
              {/* 左：provider 列表 */}
              <div className="flex flex-col gap-1 overflow-y-auto border-r pr-3">
                {addableProviders.map((prov) => (
                  <Button
                    key={prov.providerType}
                    variant={selectedProvider === prov.providerType ? "secondary" : "ghost"}
                    className="w-full justify-start"
                    onClick={() => setSelectedProvider(prov.providerType)}
                  >
                    <span className="truncate">{prov.providerName}</span>
                    <span className="ml-auto text-xs text-muted-foreground">
                      {prov.count} {t("smartRouting.modelCount")}
                    </span>
                  </Button>
                ))}
              </div>

              {/* 右：选中 provider 的模型列表 */}
              <div className="flex flex-col gap-2 overflow-y-auto pl-1">
                {(addableByProvider[selectedProvider ?? -1] || []).length === 0 ? (
                  <Empty className="border py-10">
                    <EmptyHeader>
                      <EmptyDescription>{t("smartRouting.selectProviderHint")}</EmptyDescription>
                    </EmptyHeader>
                  </Empty>
                ) : (
                  <ItemGroup className="gap-2">
                    {(addableByProvider[selectedProvider ?? -1] || []).map((item) => (
                      <Item key={item.modelName} variant="outline" size="sm">
                        <ItemContent className="min-w-0">
                          <ItemTitle className="w-full truncate">
                            {stripModelPrefix(item.modelName)}
                          </ItemTitle>
                        </ItemContent>
                        <ItemActions>
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={adding === item.modelName || !modelRoute}
                            onClick={() =>
                              modelRoute && addModelToRoute(modelRoute, item.modelName)
                            }
                          >
                            {adding === item.modelName ? (
                              <Spinner data-icon="inline-start" />
                            ) : (
                              <PlusIcon data-icon="inline-start" />
                            )}
                            {t("smartRouting.add")}
                          </Button>
                        </ItemActions>
                      </Item>
                    ))}
                  </ItemGroup>
                )}
              </div>
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" size="sm" onClick={goToModelConfig}>
              <SettingsIcon data-icon="inline-start" />
              {t("sidebar.models")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 删除路由确认 */}
      <AlertDialog
        open={removeRouteTarget !== null}
        onOpenChange={(open) => {
          if (!open && !deletingRoute) setRemoveRouteTarget(null);
        }}
      >
        <AlertDialogContent size="sm">
          <AlertDialogHeader>
            <AlertDialogMedia className="bg-destructive/10 text-destructive">
              <Trash2Icon />
            </AlertDialogMedia>
            <AlertDialogTitle>{t("smartRouting.removeRouteTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {removeRouteTarget
                ? `${removeRouteTarget} — ${t("smartRouting.removeRouteDescription")}`
                : t("smartRouting.removeRouteDescription")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel variant="ghost" disabled={deletingRoute}>
              {t("common.cancel")}
            </AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={deletingRoute}
              onClick={confirmRemoveRoute}
            >
              {deletingRoute ? (
                <Spinner data-icon="inline-start" />
              ) : (
                <Trash2Icon data-icon="inline-start" />
              )}
              {t("smartRouting.removeRouteShort")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* 移除绑定模型确认 */}
      <AlertDialog
        open={removeTargetModel !== null}
        onOpenChange={(open) => {
          if (!open && !removingModel) setRemoveTargetModel(null);
        }}
      >
        <AlertDialogContent size="sm">
          <AlertDialogHeader>
            <AlertDialogMedia className="bg-destructive/10 text-destructive">
              <Trash2Icon />
            </AlertDialogMedia>
            <AlertDialogTitle>{t("smartRouting.removeModelTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {removeTargetModel
                ? `${removeTargetModel.routeName} / ${removeTargetModel.modelName} — ${t(
                    "smartRouting.removeModelDescription",
                  )}`
                : t("smartRouting.removeModelDescription")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel variant="ghost" disabled={removingModel}>
              {t("common.cancel")}
            </AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={removingModel}
              onClick={confirmRemoveModel}
            >
              {removingModel ? (
                <Spinner data-icon="inline-start" />
              ) : (
                <Trash2Icon data-icon="inline-start" />
              )}
              {t("smartRouting.remove")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Page>
  );
}
