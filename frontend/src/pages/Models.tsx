import LoginBanner from "@/components/LoginBanner";
import { Page, PageHeader } from "@/components/Page";
import { StatTile } from "@/components/StatTile";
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
      <PageHeader title={t("providers.title")} description={t("providers.description")}>
        <Button size="sm" onClick={openAdd}>
          <PlusIcon data-icon="inline-start" />
          {t("providers.addButton")}
        </Button>
      </PageHeader>

      <LoginBanner />

      {loading ? (
        <div className="grid grid-cols-1 gap-3 @xl/page:grid-cols-2">
          <Skeleton className="h-64" />
          <Skeleton className="h-64" />
          <Skeleton className="h-64" />
          <Skeleton className="h-64" />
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
        <div className="grid grid-cols-1 gap-3 @xl/page:grid-cols-2">
          {keys.map((p) => (
            <Card key={p.id} size="sm">
              <CardHeader>
                <CardTitle className="flex min-w-0 items-center gap-2.5">
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground [&_svg]:size-4">
                    <KeyRoundIcon />
                  </span>
                  <span className="truncate">{p.name}</span>
                </CardTitle>
                <CardAction>
                  <Badge variant="success">{t("providers.keyConfigured")}</Badge>
                </CardAction>
              </CardHeader>
              <CardContent className="flex flex-col gap-2">
                <div className="flex h-5 items-center">
                  {p.label ? <Badge variant="secondary">{p.label}</Badge> : null}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <StatTile
                    label={t("modelDetail.providerBaseURL")}
                    value={hostOf(p.baseURL) || "—"}
                    valueClassName="font-mono text-xs font-medium"
                  />
                  <StatTile
                    label={t("modelDetail.apiKey")}
                    value={maskApiKey(p.apiKey)}
                    valueClassName="font-mono text-xs font-medium"
                  />
                </div>
              </CardContent>
              <CardFooter className="mt-auto justify-end gap-2 border-t">
                <Button variant="outline" size="sm" onClick={() => openEdit(p)}>
                  <PencilIcon data-icon="inline-start" />
                  {t("providers.edit")}
                </Button>
                <Button variant="outline" size="sm" onClick={() => setRemoveTarget(p)}>
                  <Trash2Icon data-icon="inline-start" />
                  {t("providers.remove")}
                </Button>
              </CardFooter>
            </Card>
          ))}
        </div>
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
