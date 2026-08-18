import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { Check, KeyRound, Loader2, RefreshCw, Save } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { GetProviderKeys, SaveProviderKey } from "../../bindings/token-wails/app";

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
  const [saving, setSaving] = useState<string | null>(null); // 正在保存的 providerType
  const [savedFlash, setSavedFlash] = useState<string | null>(null); // 刚保存成功的提示
  const [draft, setDraft] = useState<Record<number, { baseURL: string; apiKey: string }>>({});
  const timerRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const list = (await GetProviderKeys()) as ProviderKeyItem[];
      setProviders(list || []);
      const d: Record<number, { baseURL: string; apiKey: string }> = {};
      for (const p of list || []) {
        d[p.providerType] = { baseURL: p.baseURL || "", apiKey: p.apiKey || "" };
      }
      setDraft(d);
    } catch (err) {
      toast.error(String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const updateDraft = (
    providerType: number,
    patch: Partial<{ baseURL: string; apiKey: string }>,
  ) => {
    setDraft((prev) => ({ ...prev, [providerType]: { ...prev[providerType], ...patch } }));
  };

  const save = async (providerType: number) => {
    const d = draft[providerType];
    if (!d) return;
    setSaving(String(providerType));
    try {
      const result = (await SaveProviderKey(
        providerType,
        d.baseURL.trim(),
        d.apiKey.trim(),
      )) as unknown as SaveResult;
      if (!result?.ok) {
        toast.error(String(result?.error || "save failed"));
      } else {
        // 更新 providers 列表（保存 baseURL/apiKey 到展示项）
        setProviders((prev) =>
          prev.map((p) =>
            p.providerType === providerType ? { ...p, baseURL: d.baseURL, apiKey: d.apiKey } : p,
          ),
        );
        setSavedFlash(String(providerType));
        if (timerRef.current[String(providerType)]) {
          clearTimeout(timerRef.current[String(providerType)]);
        }
        timerRef.current[String(providerType)] = setTimeout(() => setSavedFlash(null), 1800);
      }
    } catch (err) {
      toast.error(String(err));
    } finally {
      setSaving(null);
    }
  };

  const hasKey = (p: ProviderKeyItem) => !!(draft[p.providerType]?.apiKey || "");

  return (
    <div className="px-6 py-2 pb-10 max-w-4xl mx-auto">
      <div className="flex items-center justify-between mb-2">
        <h2 className="text-lg font-medium text-foreground flex items-center gap-2">
          <KeyRound size={16} className="text-muted-foreground" />
          {t("providers.title")}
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
      <p className="text-xs text-muted-foreground mb-5">{t("providers.description")}</p>

      {loading ? (
        <div className="flex justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground/50" />
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {providers.map((p) => {
            const d = draft[p.providerType] || { baseURL: "", apiKey: "" };
            const configured = hasKey(p);
            const isSaving = saving === String(p.providerType);
            const isFlash = savedFlash === String(p.providerType);
            return (
              <div
                key={p.providerType}
                className="rounded-2xl border border-border bg-secondary/20 p-4 transition-colors"
              >
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-sm font-semibold text-foreground truncate">{p.name}</span>
                    <span
                      className={cn(
                        "inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-medium border",
                        configured
                          ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/20"
                          : "bg-foreground/5 text-muted-foreground border-foreground/10",
                      )}
                    >
                      <span
                        className={cn(
                          "w-1 h-1 rounded-full",
                          configured ? "bg-emerald-400" : "bg-foreground/25",
                        )}
                      />
                      {configured ? t("providers.keyConfigured") : t("providers.keyMissing")}
                    </span>
                  </div>
                  {isFlash && (
                    <span className="inline-flex items-center gap-1 text-[10px] text-emerald-400 shrink-0">
                      <Check size={11} />
                      {t("providers.saved")}
                    </span>
                  )}
                </div>

                <label
                  htmlFor={`provider-base-${p.providerType}`}
                  className="text-[11px] font-medium text-muted-foreground mb-1 block uppercase tracking-wider"
                >
                  {t("modelDetail.providerBaseURL")}
                </label>
                <Input
                  id={`provider-base-${p.providerType}`}
                  value={d.baseURL}
                  onChange={(e) => updateDraft(p.providerType, { baseURL: e.target.value })}
                  placeholder={p.baseURL || "https://api.example.com"}
                  className="h-9 text-sm font-mono bg-secondary/50 border-border mb-2"
                />

                <label
                  htmlFor={`provider-key-${p.providerType}`}
                  className="text-[11px] font-medium text-muted-foreground mb-1 block uppercase tracking-wider"
                >
                  {t("modelDetail.apiKey")}
                </label>
                <div className="flex gap-2">
                  <Input
                    id={`provider-key-${p.providerType}`}
                    type="password"
                    value={d.apiKey}
                    onChange={(e) => updateDraft(p.providerType, { apiKey: e.target.value })}
                    placeholder="sk-..."
                    className="h-9 text-sm font-mono bg-secondary/50 border-border"
                  />
                  <button
                    type="button"
                    onClick={() => save(p.providerType)}
                    disabled={isSaving}
                    className="shrink-0 inline-flex items-center gap-1.5 px-3 h-9 rounded-lg bg-foreground/5 border border-foreground/10 text-xs font-medium hover:bg-foreground/10 transition-colors disabled:opacity-40"
                  >
                    {isSaving ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />}
                    {t("common.save")}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
