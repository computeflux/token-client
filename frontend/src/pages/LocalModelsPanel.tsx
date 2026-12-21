import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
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
import { CpuIcon, PlusIcon, SearchIcon, Trash2Icon } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import {
  GetLocalModels,
  RemoveLocalModel,
  SaveLocalModel,
  ScanLocalModels,
} from "../../bindings/token-wails/app/app.js";

interface LocalModelItem {
  name?: string;
  backend?: string;
  url?: string;
  enabled?: boolean;
  running?: boolean;
  available?: boolean;
}

interface ScannedModel {
  name: string;
  id?: string;
  backend: string;
  baseURL: string;
  ownedBy?: string;
}

interface ScanEndpoint {
  baseURL?: string;
  backend?: string;
  error?: string;
}

interface ScanResult {
  ok?: boolean;
  models?: ScannedModel[];
  endpoints?: ScanEndpoint[];
  error?: string;
}

const SCAN_BACKENDS = [
  "auto",
  "ollama",
  "vllm",
  "llamacpp",
  "lmstudio",
  "sglang",
  "openai-compatible",
] as const;

const SKELETON_ROWS = [0, 1, 2];

function normalizeURL(url: string | undefined): string {
  return (url || "").trim().replace(/\/+$/, "");
}

function backendLabel(backend: string | undefined, t: (key: string) => string): string {
  switch (backend) {
    case "auto":
      return t("providers.localBackendAuto");
    case "ollama":
      return "Ollama";
    case "vllm":
      return "vLLM";
    case "llamacpp":
      return "llama.cpp";
    case "lmstudio":
      return "LM Studio";
    case "sglang":
      return "SGLang";
    case "openai-compatible":
      return t("providers.localBackendOpenAICompatible");
    default:
      return backend || "—";
  }
}

export default function LocalModelsPanel() {
  const { t } = useTranslation();
  const [models, setModels] = useState<LocalModelItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [scanBackend, setScanBackend] = useState<string>("auto");
  const [scanAddress, setScanAddress] = useState("127.0.0.1");
  const [scanning, setScanning] = useState(false);
  const [scanResult, setScanResult] = useState<ScanResult | null>(null);
  const [addingKey, setAddingKey] = useState<string | null>(null);
  const [removingName, setRemovingName] = useState<string | null>(null);
  const tr = t as unknown as (key: string) => string;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const list = (await GetLocalModels()) as unknown as LocalModelItem[];
      setModels(list || []);
    } catch (err) {
      toast.error(String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const runScan = useCallback(
    async (backend: string, addressInput: string) => {
      setScanning(true);
      setScanResult(null);
      try {
        const address = addressInput.trim() || "127.0.0.1";
        const result = (await ScanLocalModels(backend, address)) as unknown as ScanResult;
        setScanResult(result || { ok: false, models: [] });
      } catch (err) {
        toast.error(t("providers.localScanFailed", { error: String(err) }));
      } finally {
        setScanning(false);
      }
    },
    [t],
  );

  const openAddDialog = () => {
    setScanBackend("auto");
    setScanAddress("127.0.0.1");
    setScanResult(null);
    setDialogOpen(true);
    // 打开添加弹窗时默认自动扫描本机
    runScan("auto", "127.0.0.1");
  };

  const handleScan = () => {
    if (scanning) return;
    runScan(scanBackend, scanAddress);
  };

  const modelKey = (m: ScannedModel) => `${m.name}|${m.backend}|${normalizeURL(m.baseURL)}`;

  const isAdded = (m: ScannedModel) =>
    models.some(
      (x) =>
        x.name === m.name &&
        x.backend === m.backend &&
        normalizeURL(x.url) === normalizeURL(m.baseURL),
    );

  const handleAdd = async (m: ScannedModel) => {
    const key = modelKey(m);
    setAddingKey(key);
    try {
      const result = (await SaveLocalModel(
        m.name,
        m.backend || "openai-compatible",
        m.baseURL,
      )) as unknown as { ok?: boolean; error?: string };
      if (result?.ok === false) {
        toast.error(result.error || "save failed");
      } else {
        toast.success(t("providers.localAddedToast", { name: m.name }));
        await load();
      }
    } catch (err) {
      toast.error(String(err));
    } finally {
      setAddingKey(null);
    }
  };

  const handleRemove = async (m: LocalModelItem) => {
    const name = m.name || "";
    if (!name) return;
    setRemovingName(name);
    try {
      const result = (await RemoveLocalModel(name, m.backend || "")) as unknown as {
        ok?: boolean;
        error?: string;
      };
      if (result?.ok === false) {
        toast.error(result.error || "remove failed");
      } else {
        toast.success(t("providers.localRemovedToast", { name }));
        await load();
      }
    } catch (err) {
      toast.error(String(err));
    } finally {
      setRemovingName(null);
    }
  };

  const scannedModels = scanResult?.models ?? [];
  const scanErrors =
    scanResult?.endpoints?.filter((e) => e?.error && !scannedModels.some((m) => m.baseURL === e.baseURL)) ??
    [];

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="text-sm font-medium">{t("providers.localTitle")}</span>
          <span className="text-xs text-muted-foreground">{t("providers.localDescription")}</span>
        </div>
        <Button size="sm" className="shrink-0" onClick={openAddDialog}>
          <PlusIcon data-icon="inline-start" />
          {t("providers.localAddButton")}
        </Button>
      </div>

      {loading ? (
        <div className="flex flex-col overflow-hidden rounded-2xl bg-card ring-1 ring-foreground/5 dark:ring-foreground/10">
          {SKELETON_ROWS.map((row) => (
            <div
              key={row}
              className="flex items-center gap-3 border-b border-border/60 px-4 py-2.5 last:border-b-0"
            >
              <Skeleton className="size-8 shrink-0 rounded-xl" />
              <div className="flex flex-1 flex-col gap-1.5">
                <Skeleton className="h-4 w-40" />
                <Skeleton className="h-3 w-64" />
              </div>
            </div>
          ))}
        </div>
      ) : models.length === 0 ? (
        <Empty className="border border-dashed bg-muted/30">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <CpuIcon />
            </EmptyMedia>
            <EmptyTitle>{t("providers.localEmpty")}</EmptyTitle>
            <EmptyDescription>{t("providers.localDescription")}</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button onClick={openAddDialog}>
              <PlusIcon data-icon="inline-start" />
              {t("providers.localAddButton")}
            </Button>
          </EmptyContent>
        </Empty>
      ) : (
        <div className="flex flex-col overflow-hidden rounded-2xl bg-card text-sm text-card-foreground ring-1 ring-foreground/5 dark:ring-foreground/10">
          {models.map((m) => {
            const name = m.name || "";
            const backend = m.backend || "";
            const key = `${name}|${backend}|${normalizeURL(m.url)}`;
            return (
              <div
                key={key}
                className="flex items-center gap-3 border-b border-border/60 px-4 py-2.5 transition-colors last:border-b-0 hover:bg-muted/40"
              >
                <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground [&_svg]:size-4">
                  <CpuIcon />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="truncate font-medium text-foreground">{name}</span>
                    <Badge variant="secondary" className="shrink-0 text-[10px]">
                      {backendLabel(backend, tr)}
                    </Badge>
                  </div>
                  <div className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                    <span className="truncate font-mono">{m.url || "—"}</span>
                  </div>
                </div>
                {m.running ? (
                  <Badge variant="success" className="shrink-0 border-none bg-[none] text-[10px]">
                    {t("providers.localRunning")}
                  </Badge>
                ) : (
                  <Badge variant="secondary" className="shrink-0 text-[10px]">
                    {t("providers.localConfigured")}
                  </Badge>
                )}
                <Button
                  variant="outline"
                  size="sm"
                  aria-label={t("providers.localRemove")}
                  disabled={removingName === name}
                  onClick={() => handleRemove(m)}
                >
                  {removingName === name ? (
                    <Spinner data-icon="inline-start" />
                  ) : (
                    <Trash2Icon data-icon="inline-start" />
                  )}
                </Button>
              </div>
            );
          })}
        </div>
      )}

      <Dialog
        open={dialogOpen}
        onOpenChange={(open) => {
          if (!scanning) setDialogOpen(open);
        }}
      >
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{t("providers.localAddTitle")}</DialogTitle>
            <DialogDescription>{t("providers.localAddDescription")}</DialogDescription>
          </DialogHeader>

          <FieldGroup>
            <div className="grid gap-4 @md:grid-cols-[minmax(0,180px)_minmax(0,1fr)]">
              <Field>
                <FieldLabel htmlFor="local-scan-backend">{t("providers.localBackend")}</FieldLabel>
                <Select
                  value={scanBackend}
                  onValueChange={setScanBackend}
                  disabled={scanning}
                >
                  <SelectTrigger id="local-scan-backend" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {SCAN_BACKENDS.map((backend) => (
                        <SelectItem key={backend} value={backend}>
                          {backendLabel(backend, tr)}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
              <Field>
                <FieldLabel htmlFor="local-scan-address">{t("providers.localAddress")}</FieldLabel>
                <Input
                  id="local-scan-address"
                  value={scanAddress}
                  onChange={(e) => setScanAddress(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleScan();
                    }
                  }}
                  placeholder={t("providers.localAddressPlaceholder")}
                  className="font-mono"
                  disabled={scanning}
                />
              </Field>
            </div>
            <FieldDescription>{t("providers.localAddressHint")}</FieldDescription>

            <div className="flex items-center justify-end">
              <Button onClick={handleScan} disabled={scanning}>
                {scanning ? (
                  <Spinner data-icon="inline-start" />
                ) : (
                  <SearchIcon data-icon="inline-start" />
                )}
                {scanning ? t("providers.localScanning") : t("providers.localScanButton")}
              </Button>
            </div>

            {scanResult && (
              <div className="flex flex-col gap-2 rounded-xl border border-border/60 p-3">
                {scannedModels.length === 0 ? (
                  <div className="flex flex-col gap-1 text-xs text-muted-foreground">
                    <span>{scanResult.error || t("providers.localScanEmpty")}</span>
                    {scanErrors.slice(0, 3).map((ep, idx) => (
                      <span
                        key={ep.baseURL || String(idx)}
                        className="truncate font-mono text-[11px]"
                      >
                        {ep.baseURL}: {ep.error}
                      </span>
                    ))}
                  </div>
                ) : (
                  <>
                    <div className="text-xs text-muted-foreground">
                      {t("providers.localFound", { count: scannedModels.length })}
                    </div>
                    <div className="flex max-h-80 flex-col overflow-y-auto rounded-lg border border-border/60">
                      {scannedModels.map((m) => {
                        const key = modelKey(m);
                        const added = isAdded(m);
                        return (
                          <div
                            key={key}
                            className="flex items-center gap-2 border-b border-border/60 px-3 py-2 last:border-b-0"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="truncate text-sm font-medium">{m.name}</div>
                              <div className="truncate font-mono text-xs text-muted-foreground">
                                {backendLabel(m.backend, tr)} · {m.baseURL}
                              </div>
                            </div>
                            <Button
                              size="sm"
                              variant={added ? "secondary" : "outline"}
                              disabled={added || addingKey === key}
                              onClick={() => handleAdd(m)}
                            >
                              {addingKey === key ? (
                                <Spinner data-icon="inline-start" />
                              ) : added ? (
                                t("providers.localAdded")
                              ) : (
                                t("providers.localAdd")
                              )}
                            </Button>
                          </div>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>
            )}
          </FieldGroup>

          <DialogFooter>
            <Button
              variant="outline"
              disabled={scanning}
              onClick={() => setDialogOpen(false)}
            >
              {t("common.close")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
