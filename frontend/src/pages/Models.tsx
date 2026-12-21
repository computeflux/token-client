import { Page, PageHeader } from "@/components/Page";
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
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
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
import { KeyRoundIcon, PencilIcon, PlusIcon, SaveIcon, Trash2Icon } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import {
  GetAvailableProviders,
  GetProviderKeys,
  RemoveProviderKey,
  SaveProviderKey,
} from "../../bindings/token-wails/app/app.js";
import LocalModelsPanel from "./LocalModelsPanel";

interface ProviderSpec {
  ID: number;
  Name: string;
  DefaultBaseURL: string;
}

interface ProviderKeyItem {
  id: string;
  providerType: number;
  name: string;
  label?: string;
  baseURL: string;
  apiKey: string;
  createdAt?: number;
}

interface SaveResult {
  ok?: boolean;
  error?: string;
  id?: string;
}

const FALLBACK_SPECS: ProviderSpec[] = [];
const PAGE_SIZE = 30;
const SKELETON_ROWS = [0, 1, 2, 3, 4, 5];

function maskApiKey(key: string): string {
  if (!key) return "";
  if (key.length <= 8) return "••••••••";
  return `${key.slice(0, 4)}...${key.slice(-4)}`;
}

function hostOf(url: string): string {
  if (!url) return "";
  try {
    return new URL(url).hostname || url;
  } catch {
    return url;
  }
}

export default function Models() {
  const { t } = useTranslation();
  const [providerList, setProviderList] = useState<ProviderSpec[]>(FALLBACK_SPECS);
  const [keys, setKeys] = useState<ProviderKeyItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [modelKind, setModelKind] = useState<"provider" | "local">("provider");

  // 弹窗状态（添加 / 编辑）
  const [showModal, setShowModal] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<{ type?: boolean; key?: boolean }>({});

  const [draftId, setDraftId] = useState("");
  const [draftType, setDraftType] = useState<number | "">("");
  const [draftLabel, setDraftLabel] = useState("");
  const [draftBase, setDraftBase] = useState("");
  const [draftKey, setDraftKey] = useState("");

  // 删除确认
  const [removeTarget, setRemoveTarget] = useState<ProviderKeyItem | null>(null);
  const [removing, setRemoving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      // 1. 获取可用厂商列表
      try {
        const specs = (await GetAvailableProviders()) as ProviderSpec[];
        if (specs && specs.length > 0) {
          setProviderList(specs);
        }
      } catch {
        // 使用 fallback
      }

      // 2. 获取已配置的 key 列表
      const list = (await GetProviderKeys()) as ProviderKeyItem[];
      setKeys(list || []);
    } catch (err) {
      toast.error(String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const openAdd = () => {
    setIsEditing(false);
    setDraftId("");
    setDraftType("");
    setDraftLabel("");
    setDraftBase("");
    setDraftKey("");
    setFieldErrors({});
    setShowModal(true);
  };

  const openEdit = (item: ProviderKeyItem) => {
    setIsEditing(true);
    setDraftId(item.id);
    setDraftType(item.providerType);
    setDraftLabel(item.label || "");
    setDraftBase(item.baseURL || "");
    setDraftKey(item.apiKey || "");
    setFieldErrors({});
    setShowModal(true);
  };

  const handleTypeChange = (value: string) => {
    const next = Number(value);
    setDraftType(next);
    setFieldErrors((prev) => ({ ...prev, type: false }));
    const spec = providerList.find((x) => x.ID === next);
    if (spec) {
      setDraftBase(spec.DefaultBaseURL || "");
    }
  };

  const save = async () => {
    const errors = { type: draftType === "", key: !draftKey.trim() };
    setFieldErrors(errors);
    if (errors.type || errors.key) return;

    setSaving(true);
    try {
      const result = (await SaveProviderKey(
        draftId,
        draftType as number,
        draftLabel.trim(),
        draftBase.trim(),
        draftKey.trim(),
      )) as unknown as SaveResult;
      if (!result?.ok) {
        toast.error(String(result?.error || "save failed"));
      } else {
        toast.success(t("providers.saved"));
        setShowModal(false);
        await load();
      }
    } catch (err) {
      toast.error(String(err));
    } finally {
      setSaving(false);
    }
  };

  const visibleKeys = keys.slice(0, visibleCount);

  const confirmRemove = async () => {
    if (!removeTarget) return;
    setRemoving(true);
    try {
      const result = (await RemoveProviderKey(removeTarget.id)) as unknown as SaveResult;
      if (!result?.ok) {
        toast.error(String(result?.error || "remove failed"));
      } else {
        toast.success(t("providers.removed"));
        await load();
      }
    } catch (err) {
      toast.error(String(err));
    } finally {
      setRemoving(false);
      setRemoveTarget(null);
    }
  };

  return (
    <Page>
      <PageHeader
        title={t("providers.configTitle")}
        description={t("providers.configDescription")}
      />

      <ToggleGroup
        type="single"
        variant="outline"
        size="sm"
        value={modelKind}
        onValueChange={(value) => {
          if (value === "provider" || value === "local") setModelKind(value);
        }}
        className="self-start"
      >
        <ToggleGroupItem value="provider">{t("providers.tabProvider")}</ToggleGroupItem>
        <ToggleGroupItem value="local">{t("providers.tabLocal")}</ToggleGroupItem>
      </ToggleGroup>

      {modelKind === "provider" ? (
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-3">
            <span className="min-w-0 text-xs text-muted-foreground">
              {t("providers.description")}
            </span>
            <Button size="sm" className="shrink-0" onClick={openAdd}>
              <PlusIcon data-icon="inline-start" />
              {t("providers.addButton")}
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
          ) : keys.length === 0 ? (
            <Empty className="border border-dashed bg-muted/30">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <KeyRoundIcon />
                </EmptyMedia>
                <EmptyTitle>{t("providers.empty")}</EmptyTitle>
                <EmptyDescription>{t("providers.description")}</EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                <Button onClick={openAdd}>
                  <PlusIcon data-icon="inline-start" />
                  {t("providers.addButton")}
                </Button>
              </EmptyContent>
            </Empty>
          ) : (
            <div className="flex flex-col gap-3">
              {/* 紧凑列表展示，和算力共享页样式一致，一屏可展示更多配置 */}
              <div className="flex flex-col overflow-hidden rounded-2xl bg-card text-sm text-card-foreground ring-1 ring-foreground/5 dark:ring-foreground/10">
                {visibleKeys.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center gap-3 border-b border-border/60 px-4 py-2.5 transition-colors last:border-b-0 hover:bg-muted/40"
                  >
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground [&_svg]:size-4">
                      <KeyRoundIcon />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="truncate font-medium text-foreground">{p.name}</span>
                        {p.label ? (
                          <Badge variant="secondary" className="shrink-0 text-[10px]">
                            {p.label}
                          </Badge>
                        ) : null}
                      </div>
                      <div className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                        <span className="truncate font-mono">{hostOf(p.baseURL) || "—"}</span>
                        <span aria-hidden>·</span>
                        <span className="font-mono">{maskApiKey(p.apiKey)}</span>
                      </div>
                    </div>
                    <Badge variant="success" className="shrink-0 border-none bg-[none] text-[10px]">
                      {t("providers.keyConfigured")}
                    </Badge>
                    <div className="flex shrink-0 items-center gap-1">
                      <Button
                        variant="outline"
                        size="sm"
                        aria-label={t("providers.edit")}
                        onClick={() => openEdit(p)}
                      >
                        <PencilIcon data-icon="inline-start" />
                        <span className="hidden @md/page:inline">{t("providers.edit")}</span>
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        aria-label={t("providers.remove")}
                        onClick={() => setRemoveTarget(p)}
                      >
                        <Trash2Icon data-icon="inline-start" />
                        <span className="hidden @md/page:inline">{t("providers.remove")}</span>
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
              {keys.length > visibleKeys.length && (
                <div className="flex justify-center">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
                  >
                    {t("providers.loadMore", { count: keys.length - visibleKeys.length })}
                  </Button>
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        <LocalModelsPanel />
      )}

      {/* 添加 / 编辑 Provider Key 弹窗 */}
      <Dialog open={showModal} onOpenChange={setShowModal}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {isEditing ? t("providers.editTitle") : t("providers.addTitle")}
            </DialogTitle>
            <DialogDescription>{t("providers.description")}</DialogDescription>
          </DialogHeader>

          <FieldGroup>
            <Field data-invalid={fieldErrors.type || undefined}>
              <FieldLabel htmlFor="provider-type-select">
                {t("providers.selectProvider")}
              </FieldLabel>
              <Select
                value={draftType === "" ? undefined : String(draftType)}
                onValueChange={handleTypeChange}
                disabled={isEditing}
              >
                <SelectTrigger
                  id="provider-type-select"
                  className="w-full"
                  aria-invalid={fieldErrors.type || undefined}
                >
                  <SelectValue placeholder={t("providers.chooseType")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {providerList.map((p) => (
                      <SelectItem key={p.ID} value={String(p.ID)}>
                        {p.Name}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
              {fieldErrors.type && <FieldError>{t("providers.selectProviderHint")}</FieldError>}
            </Field>

            <Field>
              <FieldLabel htmlFor="provider-label-input">{t("providers.label")}</FieldLabel>
              <Input
                id="provider-label-input"
                value={draftLabel}
                onChange={(e) => setDraftLabel(e.target.value)}
                placeholder={t("providers.labelPlaceholder")}
              />
            </Field>

            <Field>
              <FieldLabel htmlFor="provider-base-input">
                {t("modelDetail.providerBaseURL")}
              </FieldLabel>
              <Input
                id="provider-base-input"
                value={draftBase}
                onChange={(e) => setDraftBase(e.target.value)}
                placeholder="https://api.openai.com"
                className="font-mono"
              />
            </Field>

            <Field data-invalid={fieldErrors.key || undefined}>
              <FieldLabel htmlFor="provider-key-input">{t("modelDetail.apiKey")}</FieldLabel>
              <Input
                id="provider-key-input"
                type="password"
                value={draftKey}
                onChange={(e) => {
                  setDraftKey(e.target.value);
                  if (e.target.value.trim()) {
                    setFieldErrors((prev) => ({ ...prev, key: false }));
                  }
                }}
                placeholder="sk-..."
                aria-invalid={fieldErrors.key || undefined}
                className="font-mono"
              />
              {fieldErrors.key ? (
                <FieldError>{t("providers.keyRequired")}</FieldError>
              ) : (
                <FieldDescription>{t("modelDetail.apiKeyPlaceholder")}</FieldDescription>
              )}
            </Field>
          </FieldGroup>

          <DialogFooter>
            <Button variant="outline" onClick={() => setShowModal(false)}>
              {t("common.cancel")}
            </Button>
            <Button disabled={saving} onClick={save}>
              {saving ? (
                <Spinner data-icon="inline-start" />
              ) : (
                <SaveIcon data-icon="inline-start" />
              )}
              {t("common.save")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 删除确认 */}
      <AlertDialog
        open={removeTarget !== null}
        onOpenChange={(open) => {
          if (!open && !removing) setRemoveTarget(null);
        }}
      >
        <AlertDialogContent size="sm">
          <AlertDialogHeader>
            <AlertDialogMedia className="bg-destructive/10 text-destructive">
              <Trash2Icon />
            </AlertDialogMedia>
            <AlertDialogTitle>{t("providers.removeTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {removeTarget
                ? `${removeTarget.name} — ${t("providers.removeDescription")}`
                : t("providers.removeDescription")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel variant="ghost" disabled={removing}>
              {t("common.cancel")}
            </AlertDialogCancel>
            <AlertDialogAction variant="destructive" disabled={removing} onClick={confirmRemove}>
              {removing ? (
                <Spinner data-icon="inline-start" />
              ) : (
                <Trash2Icon data-icon="inline-start" />
              )}
              {t("providers.remove")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Page>
  );
}
