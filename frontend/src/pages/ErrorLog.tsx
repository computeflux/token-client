import { type ErrorLogEntry, useErrorLog } from "@/contexts/ErrorLogContext";
import { cn } from "@/lib/utils";
import { AlertTriangle, Inbox, Loader2, RefreshCw, Trash2 } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

const stageStyles: Record<string, string> = {
  start: "bg-amber-500/10 text-amber-400 border-amber-500/20",
  health: "bg-amber-500/10 text-amber-400 border-amber-500/20",
  request: "bg-blue-500/10 text-blue-400 border-blue-500/20",
  response: "bg-red-500/10 text-red-400 border-red-500/20",
  upstream: "bg-rose-500/10 text-rose-400 border-rose-500/20",
  gateway: "bg-purple-500/10 text-purple-400 border-purple-500/20",
};

function formatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString();
}

export default function ErrorLog() {
  const { t } = useTranslation();
  const { entries, loading, refresh, clear } = useErrorLog();
  const [confirmClear, setConfirmClear] = useState(false);

  const handleClear = async () => {
    if (!confirmClear) {
      setConfirmClear(true);
      setTimeout(() => {
        setConfirmClear(false);
      }, 3000);
      return;
    }
    try {
      await clear();
      toast.success(t("errorLog.cleared"));
    } catch {
      toast.error(t("errorLog.clearFailed"));
    } finally {
      setConfirmClear(false);
    }
  };

  const stageLabel = (stage: string) => t(`errorLog.stages.${stage}`, { defaultValue: stage });

  return (
    <div className="px-6 py-2 pb-10 max-w-6xl mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <AlertTriangle size={18} className="text-red-400" />
          <h1 className="text-lg font-medium text-foreground">{t("errorLog.title")}</h1>
          {entries.length > 0 && (
            <span className="text-xs text-muted-foreground">
              {t("errorLog.count", { count: entries.length })}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={refresh}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-full border border-border hover:bg-accent transition-colors disabled:opacity-50"
          >
            <RefreshCw size={12} className={loading ? "animate-spin" : ""} />
            {t("dashboard.refresh")}
          </button>
          <button
            type="button"
            onClick={handleClear}
            disabled={entries.length === 0}
            className={cn(
              "inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-full border transition-colors disabled:opacity-50",
              confirmClear
                ? "border-destructive/50 text-destructive hover:bg-destructive/10"
                : "border-border text-muted-foreground hover:bg-accent hover:text-foreground",
            )}
          >
            <Trash2 size={12} />
            {confirmClear ? t("errorLog.clearConfirm") : t("errorLog.clear")}
          </button>
        </div>
      </div>

      {/* List */}
      {entries.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border px-4 py-16 text-center">
          <Inbox size={32} className="mx-auto text-muted-foreground/40 mb-3" />
          <p className="text-sm text-muted-foreground">{t("errorLog.empty")}</p>
        </div>
      ) : (
        <div className="space-y-2">
          {entries.map((e) => (
            <ErrorRow key={e.id} entry={e} stageLabel={stageLabel} />
          ))}
        </div>
      )}
    </div>
  );
}

function ErrorRow({
  entry,
  stageLabel,
}: {
  entry: ErrorLogEntry;
  stageLabel: (stage: string) => string;
}) {
  return (
    <div className="rounded-xl border border-border/70 bg-card p-3.5">
      <div className="flex items-center gap-2 flex-wrap">
        <span className="text-xs text-muted-foreground tabular-nums">{formatTime(entry.time)}</span>
        <span
          className={cn(
            "inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-medium border",
            stageStyles[entry.stage] ||
              "bg-foreground/5 text-muted-foreground border-foreground/10",
          )}
        >
          {stageLabel(entry.stage)}
        </span>
        {entry.statusCode ? (
          <span className="inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-medium border border-red-500/20 bg-red-500/10 text-red-400">
            {entry.statusCode}
          </span>
        ) : null}
        {entry.model ? (
          <span className="text-xs font-medium text-foreground/80">
            {entry.provider ? `${entry.provider}/` : ""}
            {entry.model}
          </span>
        ) : null}
      </div>
      <p className="mt-1.5 text-xs text-muted-foreground font-mono break-all leading-relaxed">
        {entry.message}
      </p>
    </div>
  );
}
