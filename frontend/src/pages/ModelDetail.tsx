import { Page, PageHeader } from "@/components/Page";
import { StatTile } from "@/components/StatTile";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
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
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useModels } from "@/contexts/ModelsContext";
import { useNavigation } from "@/contexts/NavigationContext";
import { Browser } from "@wailsio/runtime";
import {
  ArrowLeftIcon,
  CircleAlertIcon,
  CpuIcon,
  ExternalLinkIcon,
  GlobeIcon,
  PlayIcon,
  SquareIcon,
} from "lucide-react";
import { useEffect, useState } from "react";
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

const BACKENDS = [
  { key: "ollama", label: "Ollama", defaultPort: "11434" },
  { key: "vllm", label: "vLLM", defaultPort: "8000" },
  { key: "lmstudio", label: "LM Studio", defaultPort: "1234" },
  { key: "llamacpp", label: "llama.cpp", defaultPort: "8080" },
  { key: "sglang", label: "SGLang", defaultPort: "30000" },
  { key: "openai-compatible", label: "OpenAI Compatible", defaultPort: "8000" },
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
  const { setCurrentPage } = useNavigation();
  const {
    selectedModel,
    refreshRunningProxies,
    runningProxies,
    proxyAvailable,
    forwardingStartTimes,
    gatewayStatus,
  } = useModels();
  const m = selectedModel;
  const [activeTab, setActiveTab] = useState<string>("ollama");
  const [backends, setBackends] = useState<Record<string, BackendState>>({});
  const [savedUrls, setSavedUrls] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [providerOptions, setProviderOptions] =
    useState<{ value: number; label: string }[]>(PROVIDER_OPTIONS);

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
      const fallback = (): Record<string, BackendState> => {
        const state: Record<string, BackendState> = {};
        for (const bt of BACKENDS) {
          const isCommercial = bt.key === "commercial";
          state[bt.key] = {
            url: isCommercial ? "https://api.openai.com" : `http://localhost:${bt.defaultPort}`,
            enabled: false,
            providerType: 1,
            apiKey: "",
          };
        }
        return state;
      };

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
        const state = fallback();
        const urls: Record<string, string> = {};
        for (const bt of BACKENDS) {
          urls[bt.key] = state[bt.key].url;
        }
        setBackends(state);
        setSavedUrls(urls);
      }
    })();
  }, [m]);

  const forwardingActive = m ? runningProxies.has(m.name) : false;
  const forwardingAvailable = m ? proxyAvailable.has(m.name) : false;
  const gatewayDisconnected = !!gatewayStatus && !gatewayStatus.connected;
  const gatewayStatusText = gatewayStatus?.reconnecting
    ? t("modelDetail.reconnecting")
    : t("dashboard.disconnected");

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
      <Page className="max-w-3xl">
        <Skeleton className="h-32" />
        <Skeleton className="h-64" />
      </Page>
    );
  }

  const current = backends[activeTab];
  const isRunning = forwardingActive && current?.enabled;

  if (!current) {
    return (
      <Page className="max-w-3xl">
        <Skeleton className="h-64" />
      </Page>
    );
  }

  return (
    <Page className="max-w-3xl">
      <PageHeader
        title={t("titleBar.modelDetail")}
        description={t("modelDetail.description")}
        eyebrow={
          <Button
            variant="ghost"
            size="sm"
            className="-ml-2 w-fit"
            onClick={() => setCurrentPage("compute-sharing")}
          >
            <ArrowLeftIcon data-icon="inline-start" />
            {t("common.back")}
          </Button>
        }
      />

      {/* Model info card */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-3">
            <div className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground">
              {m.uri ? <GlobeIcon className="size-5" /> : <CpuIcon className="size-5" />}
            </div>
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <CardTitle className="truncate">
                {m.providerName && (
                  <>
                    <span className="font-normal text-muted-foreground">{m.providerName}</span>
                    <span className="mx-1 text-muted-foreground/40">/</span>
                  </>
                )}
                {m.displayName || m.name}
              </CardTitle>
              <CardDescription className="truncate font-mono text-xs">{m.name}</CardDescription>
            </div>
          </div>
        </CardHeader>

        <CardContent className="flex flex-col gap-3">
          <div className="grid grid-cols-2 gap-2">
            <StatTile
              label={t("computeSharingPage.context")}
              value={formatContextLength(m.contextLength)}
            />
            <StatTile
              label={t("computeSharingPage.price")}
              value={`$${formatPrice(m.inPrice / 10000)} / $${formatPrice(m.outPrice / 10000)}`}
              valueClassName="font-mono text-sm font-medium"
            />
          </div>

          {m.inputModalities.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {m.inputModalities.map((mod) => (
                <Badge key={mod} variant="outline">
                  {mod}
                </Badge>
              ))}
            </div>
          )}

          {/* 未激活提示 */}
          {!m.isActive && (
            <Alert>
              <CircleAlertIcon />
              <AlertTitle>{t("dashboard.modelNotActive")}</AlertTitle>
              <AlertDescription>
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-2"
                  onClick={() => Browser.OpenURL(ACTIVATE_URL)}
                >
                  <ExternalLinkIcon data-icon="inline-end" />
                  {t("dashboard.activateModel")}
                </Button>
              </AlertDescription>
            </Alert>
          )}
        </CardContent>
      </Card>

      {/* Floating forwarding control */}
      <div className="fixed right-6 bottom-6 z-40">
        <Button
          size="lg"
          className="rounded-4xl shadow-lg ring-1 ring-foreground/10"
          disabled={saving}
          onClick={handleToggleForwarding}
        >
          {forwardingActive && forwardingAvailable && !gatewayDisconnected ? (
            <>
              <SquareIcon data-icon="inline-start" />
              <span className="tabular-nums">{formatDuration(elapsed)}</span>
            </>
          ) : forwardingActive && gatewayDisconnected ? (
            gatewayStatusText
          ) : forwardingActive ? (
            t("modelDetail.reconnecting")
          ) : current.enabled ? (
            t("modelDetail.starting")
          ) : (
            <>
              <PlayIcon data-icon="inline-start" />
              {t("modelDetail.starting")}
            </>
          )}
        </Button>
      </div>

      {/* Backend config card */}
      <Card>
        <CardHeader>
          <CardTitle>{t("modelDetail.backendConfig")}</CardTitle>
          <CardDescription>
            {t("modelDetail.backendSuffix", {
              backend:
                activeTab === "commercial"
                  ? t("modelDetail.commercial")
                  : BACKENDS.find((b) => b.key === activeTab)?.label,
            })}
          </CardDescription>
        </CardHeader>

        <CardContent className="flex flex-col gap-4">
          {/* Backend selector（5 个选项 → ToggleGroup） */}
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            spacing={1}
            value={activeTab}
            onValueChange={(value) => {
              if (!value || forwardingActive) return;
              setActiveTab(value);
            }}
            className="w-full overflow-x-auto"
          >
            {BACKENDS.map((bt) => (
              <ToggleGroupItem
                key={bt.key}
                value={bt.key}
                disabled={forwardingActive && activeTab !== bt.key}
                className="flex-1"
              >
                {bt.key === "commercial" ? t("modelDetail.commercial") : bt.label}
                {m && runningProxies.has(m.name) && activeTab === bt.key && (
                  <span className="size-1.5 rounded-full bg-success" aria-hidden />
                )}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>

          {/* URL input */}
          <Field>
            <FieldLabel htmlFor="backend-url">
              {activeTab === "commercial" ? t("modelDetail.providerBaseURL") : "Local URL"}
            </FieldLabel>
            <Input
              id="backend-url"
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
              className="font-mono"
              disabled={saving || isRunning}
            />
          </Field>

          {/* Commercial provider options */}
          {activeTab === "commercial" && (
            <FieldGroup className="gap-4">
              <Field>
                <FieldLabel htmlFor="backend-provider">{t("modelDetail.provider")}</FieldLabel>
                <Select
                  value={String(current.providerType)}
                  onValueChange={(v) => updateBackend(activeTab, { providerType: Number(v) })}
                  disabled={isRunning}
                >
                  <SelectTrigger id="backend-provider" className="w-full">
                    <SelectValue placeholder={t("modelDetail.provider")} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {providerOptions.map((opt) => (
                        <SelectItem key={opt.value} value={String(opt.value)}>
                          {opt.label}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>

              <Field>
                <FieldLabel htmlFor="backend-api-key">{t("modelDetail.apiKey")}</FieldLabel>
                <Input
                  id="backend-api-key"
                  type="password"
                  value={current.apiKey || ""}
                  onChange={(e) => updateBackend(activeTab, { apiKey: e.target.value })}
                  onBlur={() => handleSave(activeTab, current.url, current.enabled)}
                  placeholder={t("modelDetail.apiKeyPlaceholder")}
                  className="font-mono"
                  disabled={saving || isRunning}
                />
              </Field>
            </FieldGroup>
          )}

          {/* Status */}
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            {forwardingActive && forwardingAvailable && !gatewayDisconnected ? (
              <>
                <span className="size-2 shrink-0 rounded-full bg-success" aria-hidden />
                <span>
                  {t("modelDetail.forwardingTo", {
                    name: m.displayName || m.name,
                    url: current.url,
                  })}
                </span>
              </>
            ) : forwardingActive && gatewayDisconnected ? (
              <>
                <span className="size-2 shrink-0 rounded-full bg-warning" aria-hidden />
                <span>{gatewayStatusText}</span>
              </>
            ) : forwardingActive ? (
              <>
                <span className="size-2 shrink-0 rounded-full bg-warning" aria-hidden />
                <span>{t("modelDetail.proxyRunningUnavailable")}</span>
              </>
            ) : current.enabled ? (
              <>
                <Spinner />
                <span>{t("modelDetail.startingProxy")}</span>
              </>
            ) : (
              <>
                <span className="size-2 shrink-0 rounded-full bg-muted-foreground/30" aria-hidden />
                <span>{t("modelDetail.forwardingDisabled")}</span>
              </>
            )}
          </div>
        </CardContent>

        <CardFooter className="justify-end">
          <Badge
            variant={
              isRunning && !gatewayDisconnected ? "success" : isRunning ? "warning" : "secondary"
            }
          >
            {isRunning && !gatewayDisconnected
              ? t("dashboard.connected")
              : isRunning
                ? gatewayStatusText
                : t("modelDetail.forwardingDisabled")}
          </Badge>
        </CardFooter>
      </Card>
    </Page>
  );
}
