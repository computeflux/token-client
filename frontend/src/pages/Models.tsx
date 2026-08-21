import Modal from "@/components/Modal";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { Check, KeyRound, Loader2, Plus, Save, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import {
  GetProviderKeys,
  RemoveProviderKey,
  SaveProviderKey,
} from "../../bindings/token-wails/app/app.js";

interface ProviderKeyItem {
  providerType: number;
  name: string;
  baseURL: string;
  apiKey: string;
}

interface SaveResult {
  ok?: boolean;
  error?: string;
}

export default function Models() {
  const { t } = useTranslation();
  const [providers, setProviders] = useState<ProviderKeyItem[]>([]);
  const [loading, setLoading] = useState(false);

  // 添加弹窗
  const [showAdd, setShowAdd] = useState(false);
  const [saving, setSaving] = useState(false);
  const [draftType, setDraftType] = useState<number | "">("");
  const [draftBase, setDraftBase] = useState("");
  const [draftKey, setDraftKey] = useState("");

  // 删除确认（二次点击确认）
  const [confirmRemove, setConfirmRemove] = useState<number | null>(null);
  const [removing, setRemoving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const list = (await GetProviderKeys()) as ProviderKeyItem[];
      setProviders(list || []);
    } catch (err) {
      toast.error(String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // 已配置 key 的厂商（providerType 0=Local 不参与厂商 key 配置）
  const configured = providers.filter((p) => p.providerType !== 0 && p.apiKey);

  // 可添加的厂商：未配置 key 的（providerType 0=Local 排除）
  const availableForAdd = providers.filter((p) => p.providerType !== 0 && !p.apiKey);

  const openAdd = () => {
    setDraftType("");
    setDraftBase("");
    setDraftKey("");
    setShowAdd(true);
  };

  const handleTypeChange = (value: number) => {
    setDraftType(value);
    // 切换厂商自动切换服务商基础地址（始终覆盖为该厂商默认地址）
    const p = providers.find((x) => x.providerType === value);
    setDraftBase(p?.baseURL || "");
  };

  const saveNew = async () => {
    if (draftType === "") {
      toast.error(t("providers.selectProviderHint"));
      return;
    }
    if (!draftKey.trim()) {
      toast.error(t("providers.keyRequired"));
      return;
    }
    setSaving(true);
    try {
      const result = (await SaveProviderKey(
        draftType as number,
        draftBase.trim(),
        draftKey.trim(),
      )) as unknown as SaveResult;
      if (!result?.ok) {
        toast.error(String(result?.error || "save failed"));
      } else {
        toast.success(t("providers.saved"));
        setShowAdd(false);
        await load();
      }
    } catch (err) {
      toast.error(String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleRemove = async (providerType: number) => {
    // 二次点击确认
    if (confirmRemove !== providerType) {
      setConfirmRemove(providerType);
      setTimeout(() => {
        setConfirmRemove((cur) => (cur === providerType ? null : cur));
      }, 3000);
      return;
    }
    setRemoving(true);
    try {
      const result = (await RemoveProviderKey(providerType)) as unknown as SaveResult;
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
      setConfirmRemove(null);
    }
  };

  return (
    <div className="px-4 py-2 pb-10 max-w-3xl mx-auto">
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-lg font-medium text-foreground flex items-center gap-2">
          <KeyRound size={16} className="text-muted-foreground" />
          {t("providers.title")}
        </h2>
        <button
          type="button"
          onClick={openAdd}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-full bg-primary text-primary-foreground hover:bg-primary/90 transition-colors"
        >
          <Plus size={12} />
          {t("providers.addButton")}
        </button>
      </div>

      {loading ? (
        <div className="flex justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground/50" />
        </div>
      ) : configured.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border px-4 py-12 text-center">
          <p className="text-sm text-muted-foreground mb-4">{t("providers.empty")}</p>
          <button
            type="button"
            onClick={openAdd}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 transition-colors"
          >
            <Plus size={15} />
            {t("providers.addButton")}
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {configured.map((p) => (
            <div
              key={p.providerType}
              className="rounded-2xl bg-card px-3 py-3 transition-colors"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-sm font-semibold text-foreground truncate">{p.name}</span>
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-medium  bg-emerald-500/10 text-emerald-400 ">
                    <span className="w-1 h-1 rounded-full bg-emerald-400" />
                    {t("providers.keyConfigured")}
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-[10px] text-muted-foreground font-mono">
                    {p.baseURL ? new URL(p.baseURL).hostname : ""}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleRemove(p.providerType)}
                    disabled={removing}
                    className={cn(
                      "inline-flex items-center gap-1 px-2 py-1 text-[10px] rounded-lg border transition-colors disabled:opacity-40",
                      confirmRemove === p.providerType
                        ? "border-destructive/50 text-destructive hover:bg-destructive/10"
                        : "border-border text-muted-foreground hover:text-destructive hover:border-destructive/40",
                    )}
                  >
                    <Trash2 size={11} />
                    {confirmRemove === p.providerType
                      ? t("providers.removeConfirm")
                      : t("providers.remove")}
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* 添加 Provider 弹窗 */}
      <Modal open={showAdd} title={t("providers.addTitle")} onClose={() => setShowAdd(false)}>
        <div className="space-y-4">
          <div>
            <label
              htmlFor="add-provider-type"
              className="text-[11px] font-medium text-muted-foreground mb-1.5 block uppercase tracking-wider"
            >
              {t("providers.selectProvider")}
            </label>
            <Select
              value={draftType === "" ? undefined : String(draftType)}
              onValueChange={(v) => handleTypeChange(Number(v))}
              disabled={availableForAdd.length === 0}
            >
              <SelectTrigger
                id="add-provider-type"
                className="h-10 w-full bg-secondary/50 border-border"
              >
                <SelectValue placeholder={t("providers.chooseType")} />
              </SelectTrigger>
              <SelectContent>
                {availableForAdd.map((p) => (
                  <SelectItem key={p.providerType} value={String(p.providerType)}>
                    {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {availableForAdd.length === 0 && (
              <p className="text-[10px] text-muted-foreground mt-1">
                {t("providers.allConfigured")}
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="add-provider-base"
              className="text-[11px] font-medium text-muted-foreground mb-1.5 block uppercase tracking-wider"
            >
              {t("modelDetail.providerBaseURL")}
            </label>
            <Input
              id="add-provider-base"
              value={draftBase}
              onChange={(e) => setDraftBase(e.target.value)}
              placeholder="https://api.openai.com"
              className="h-10 text-sm font-mono bg-secondary/50 border-border"
            />
          </div>

          <div>
            <label
              htmlFor="add-provider-key"
              className="text-[11px] font-medium text-muted-foreground mb-1.5 block uppercase tracking-wider"
            >
              {t("modelDetail.apiKey")}
            </label>
            <Input
              id="add-provider-key"
              type="password"
              value={draftKey}
              onChange={(e) => setDraftKey(e.target.value)}
              placeholder="sk-..."
              className="h-10 text-sm font-mono bg-secondary/50 border-border"
            />
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setShowAdd(false)}
              className="px-4 py-2 rounded-lg border border-border text-xs font-medium hover:bg-accent transition-colors"
            >
              {t("common.cancel")}
            </button>
            <button
              type="button"
              onClick={saveNew}
              disabled={saving || draftType === ""}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-medium hover:bg-primary/90 transition-colors disabled:opacity-40"
            >
              {saving ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />}
              {t("common.save")}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
