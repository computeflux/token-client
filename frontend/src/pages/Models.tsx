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
import { Check, Edit2, KeyRound, Loader2, Plus, Save, Trash2 } from "lucide-react";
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

const FALLBACK_SPECS: ProviderSpec[] = [
  { ID: 1, Name: "OpenAI", DefaultBaseURL: "https://api.openai.com" },
  { ID: 2, Name: "Anthropic", DefaultBaseURL: "https://api.anthropic.com" },
  { ID: 3, Name: "Google", DefaultBaseURL: "https://generativelanguage.googleapis.com" },
  { ID: 4, Name: "DeepSeek", DefaultBaseURL: "https://api.deepseek.com" },
  { ID: 5, Name: "Mistral", DefaultBaseURL: "https://api.mistral.ai" },
  { ID: 6, Name: "Cohere", DefaultBaseURL: "https://api.cohere.com" },
  { ID: 7, Name: "Meta", DefaultBaseURL: "" },
  { ID: 8, Name: "xAI", DefaultBaseURL: "https://api.x.ai" },
  { ID: 9, Name: "Groq", DefaultBaseURL: "https://api.groq.com/openai" },
  { ID: 10, Name: "Together", DefaultBaseURL: "https://api.together.xyz" },
  { ID: 11, Name: "Fireworks", DefaultBaseURL: "https://api.fireworks.ai/inference" },
  { ID: 12, Name: "Azure", DefaultBaseURL: "" },
  { ID: 13, Name: "Perplexity", DefaultBaseURL: "https://api.perplexity.ai" },
  { ID: 14, Name: "Baidu", DefaultBaseURL: "https://qianfan.baidubce.com" },
  { ID: 15, Name: "Zhipu", DefaultBaseURL: "https://open.bigmodel.cn/api/paas" },
  { ID: 16, Name: "Doubao", DefaultBaseURL: "https://ark.cn-beijing.volces.com/api" },
  { ID: 17, Name: "Moonshot", DefaultBaseURL: "https://api.moonshot.cn" },
  { ID: 18, Name: "Yi", DefaultBaseURL: "https://api.lingyiwanwu.com" },
  { ID: 19, Name: "Baichuan", DefaultBaseURL: "https://api.baichuan-ai.com" },
  { ID: 20, Name: "SenseTime", DefaultBaseURL: "" },
  { ID: 21, Name: "MiniMax", DefaultBaseURL: "https://api.minimaxi.com" },
];

function maskApiKey(key: string): string {
  if (!key) return "";
  if (key.length <= 8) return "••••••••";
  return `${key.slice(0, 4)}...${key.slice(-4)}`;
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

  const [draftId, setDraftId] = useState("");
  const [draftType, setDraftType] = useState<number | "">("");
  const [draftLabel, setDraftLabel] = useState("");
  const [draftBase, setDraftBase] = useState("");
  const [draftKey, setDraftKey] = useState("");

  // 删除确认（二次点击确认，按唯一 id）
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);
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
    setShowModal(true);
  };

  const openEdit = (item: ProviderKeyItem) => {
    setIsEditing(true);
    setDraftId(item.id);
    setDraftType(item.providerType);
    setDraftLabel(item.label || "");
    setDraftBase(item.baseURL || "");
    setDraftKey(item.apiKey || "");
    setShowModal(true);
  };

  const handleTypeChange = (value: number) => {
    setDraftType(value);
    const spec = providerList.find((x) => x.ID === value);
    if (spec) {
      setDraftBase(spec.DefaultBaseURL || "");
    }
  };

  const save = async () => {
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

  const handleRemove = async (id: string) => {
    // 二次点击确认
    if (confirmRemove !== id) {
      setConfirmRemove(id);
      setTimeout(() => {
        setConfirmRemove((cur) => (cur === id ? null : cur));
      }, 3000);
      return;
    }
    setRemoving(true);
    try {
      const result = (await RemoveProviderKey(id)) as unknown as SaveResult;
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
        <div>
          <h2 className="text-lg font-medium text-foreground flex items-center gap-2">
            <KeyRound size={16} className="text-muted-foreground" />
            {t("providers.title")}
          </h2>
          <p className="text-xs text-muted-foreground mt-0.5">{t("providers.description")}</p>
        </div>
        <button
          type="button"
          onClick={openAdd}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-full bg-primary text-primary-foreground hover:bg-primary/90 transition-colors shrink-0"
        >
          <Plus size={12} />
          {t("providers.addButton")}
        </button>
      </div>

      {loading ? (
        <div className="flex justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground/50" />
        </div>
      ) : keys.length === 0 ? (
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
          {keys.map((p) => (
            <div
              key={p.id}
              className="rounded-2xl bg-card border border-border/40 px-3.5 py-3 transition-colors flex flex-col justify-between gap-2.5 shadow-sm"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0 flex-wrap">
                  <span className="text-sm font-semibold text-foreground truncate">{p.name}</span>
                  {p.label && (
                    <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-primary/10 text-primary truncate max-w-[120px]">
                      {p.label}
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-medium bg-emerald-500/10 text-emerald-400 shrink-0">
                    <span className="w-1 h-1 rounded-full bg-emerald-400" />
                    {t("providers.keyConfigured")}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => openEdit(p)}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[10px] rounded-lg border border-border text-muted-foreground hover:text-foreground hover:bg-accent transition-colors"
                    title={t("providers.edit")}
                  >
                    <Edit2 size={11} />
                    {t("providers.edit")}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemove(p.id)}
                    disabled={removing}
                    className={cn(
                      "inline-flex items-center gap-1 px-2 py-1 text-[10px] rounded-lg border transition-colors disabled:opacity-40",
                      confirmRemove === p.id
                        ? "border-destructive/50 text-destructive hover:bg-destructive/10"
                        : "border-border text-muted-foreground hover:text-destructive hover:border-destructive/40",
                    )}
                  >
                    <Trash2 size={11} />
                    {confirmRemove === p.id ? t("providers.removeConfirm") : t("providers.remove")}
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between text-[11px] text-muted-foreground font-mono bg-secondary/30 rounded-lg px-2 py-1 gap-2">
                <span className="truncate">{maskApiKey(p.apiKey)}</span>
                <span className="truncate text-[10px] opacity-70 shrink-0">
                  {p.baseURL ? new URL(p.baseURL).hostname || p.baseURL : ""}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* 添加 / 编辑 Provider Key 弹窗 */}
      <Modal
        open={showModal}
        title={isEditing ? t("providers.editTitle") : t("providers.addTitle")}
        onClose={() => setShowModal(false)}
      >
        <div className="space-y-4">
          <div>
            <label
              htmlFor="provider-type-select"
              className="text-[11px] font-medium text-muted-foreground mb-1.5 block uppercase tracking-wider"
            >
              {t("providers.selectProvider")}
            </label>
            <Select
              value={draftType === "" ? undefined : String(draftType)}
              onValueChange={(v) => handleTypeChange(Number(v))}
              disabled={isEditing}
            >
              <SelectTrigger
                id="provider-type-select"
                className="h-10 w-full bg-secondary/50 border-border"
              >
                <SelectValue placeholder={t("providers.chooseType")} />
              </SelectTrigger>
              <SelectContent>
                {providerList.map((p) => (
                  <SelectItem key={p.ID} value={String(p.ID)}>
                    {p.Name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div>
            <label
              htmlFor="provider-label-input"
              className="text-[11px] font-medium text-muted-foreground mb-1.5 block uppercase tracking-wider"
            >
              {t("providers.label")}
            </label>
            <Input
              id="provider-label-input"
              value={draftLabel}
              onChange={(e) => setDraftLabel(e.target.value)}
              placeholder={t("providers.labelPlaceholder")}
              className="h-10 text-sm bg-secondary/50 border-border"
            />
          </div>

          <div>
            <label
              htmlFor="provider-base-input"
              className="text-[11px] font-medium text-muted-foreground mb-1.5 block uppercase tracking-wider"
            >
              {t("modelDetail.providerBaseURL")}
            </label>
            <Input
              id="provider-base-input"
              value={draftBase}
              onChange={(e) => setDraftBase(e.target.value)}
              placeholder="https://api.openai.com"
              className="h-10 text-sm font-mono bg-secondary/50 border-border"
            />
          </div>

          <div>
            <label
              htmlFor="provider-key-input"
              className="text-[11px] font-medium text-muted-foreground mb-1.5 block uppercase tracking-wider"
            >
              {t("modelDetail.apiKey")}
            </label>
            <Input
              id="provider-key-input"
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
              onClick={() => setShowModal(false)}
              className="px-4 py-2 rounded-lg border border-border text-xs font-medium hover:bg-accent transition-colors"
            >
              {t("common.cancel")}
            </button>
            <button
              type="button"
              onClick={save}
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
