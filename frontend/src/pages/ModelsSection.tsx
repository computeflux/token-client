import { useModels } from "@/contexts/ModelsContext";
import { Loader2, Cpu, Globe, Power, Pencil } from "lucide-react";

const modalityColors: Record<string, string> = {
  Text: "bg-blue-500/10 text-blue-400 border-blue-500/20",
  Image: "bg-purple-500/10 text-purple-400 border-purple-500/20",
  File: "bg-amber-500/10 text-amber-400 border-amber-500/20",
  Audio: "bg-emerald-500/10 text-emerald-400 border-emerald-500/20",
  Video: "bg-rose-500/10 text-rose-400 border-rose-500/20",
};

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

// ── Model Detail ───────────────────────────────────────────

function ModelDetail() {
  const { selectedModel, selectModel } = useModels();
  const m = selectedModel;
  if (!m) return null;

  return (
    <div className="mx-auto px-6 py-6 max-w-2xl">
      {/* Back + title */}
      <button
        onClick={() => selectModel(null)}
        className="text-xs text-muted-foreground hover:text-foreground mb-4 flex items-center gap-1"
      >
        ← Back to all models
      </button>

      {/* Hero card */}
      <div
        className={`rounded-xl border p-6 ${
          m.isActive
            ? "border-foreground/[0.12] bg-background"
            : "border-foreground/[0.06] bg-muted/20"
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-foreground/5 flex items-center justify-center">
              {m.uri ? <Globe size={18} /> : <Cpu size={18} />}
            </div>
            <div>
              <h2 className="text-base font-bold text-foreground">
                {m.providerName ? (
                  <>
                    <span className="text-foreground/60 font-medium">
                      {m.providerName}
                    </span>
                    <span className="text-foreground/30 mx-1">/</span>
                  </>
                ) : null}
                {m.displayName || m.name}
              </h2>
              {m.uri && (
                <p className="text-[11px] text-muted-foreground/60 font-mono mt-0.5">
                  {m.uri}
                </p>
              )}
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <span
              className={`w-2 h-2 rounded-full ${
                m.isActive
                  ? "bg-emerald-500 shadow-[0_0_6px_rgba(16,185,129,0.4)]"
                  : "bg-foreground/20"
              }`}
            />
            <span className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
              {m.isActive ? "Online" : "Offline"}
            </span>
          </div>
        </div>

        {/* Tags */}
        {m.inputModalities.length > 0 && (
          <div className="flex items-center gap-1 mt-4">
            {m.inputModalities.map((mod) => (
              <span
                key={mod}
                className={`inline-flex items-center px-2 py-0.5 rounded-[4px] text-[10px] font-medium border ${
                  modalityColors[mod] ||
                  "bg-foreground/5 text-muted-foreground border-foreground/10"
                }`}
              >
                {mod}
              </span>
            ))}
          </div>
        )}

        <div className="mt-4 pt-4 border-t border-foreground/[0.06]" />

        {/* Actions */}
        <div className="flex items-center gap-2 mb-4">
          <button className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-md border border-border hover:bg-accent transition-colors">
            <Pencil size={12} /> Edit
          </button>
          <button
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-md border transition-colors ${
              m.isActive
                ? "border-destructive/30 text-destructive hover:bg-destructive/10"
                : "border-emerald-500/30 text-emerald-400 hover:bg-emerald-500/10"
            }`}
          >
            <Power size={12} />
            {m.isActive ? "Deactivate" : "Activate"}
          </button>
        </div>

        {/* Stats grid */}
        <div className="grid grid-cols-3 gap-3">
          {[
            { label: "Context", value: formatContextLength(m.contextLength) },
            {
              label: "Input Price",
              value: m.inPrice > 0 ? `$${formatPrice(m.inPrice / 10000)}` : "—",
            },
            {
              label: "Output Price",
              value:
                m.outPrice > 0 ? `$${formatPrice(m.outPrice / 10000)}` : "—",
            },
            {
              label: "Cached Price",
              value:
                m.cachedPrice > 0
                  ? `$${formatPrice(m.cachedPrice / 10000)}`
                  : "—",
            },
            { label: "Model ID", value: m.modelID || "—" },
            { label: "Provider ID", value: String(m.providerID) },
          ].map(({ label, value }) => (
            <div key={label} className="rounded-lg bg-foreground/[0.03] p-3">
              <p className="text-[10px] text-muted-foreground/60 uppercase tracking-wider mb-0.5">
                {label}
              </p>
              <p className="text-sm font-medium text-foreground/80 tabular-nums truncate">
                {value}
              </p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ── Model List ─────────────────────────────────────────────

function ModelList() {
  const { models, selectModel } = useModels();

  return (
    <div className="mx-auto px-6 py-6">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-lg font-semibold text-foreground">Models</h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            {models.length} model{models.length !== 1 ? "s" : ""} available
          </p>
        </div>
      </div>

      <div className="space-y-2">
        {models.map((model) => (
          <button
            key={model.id}
            onClick={() => selectModel(model)}
            className={`w-full text-left rounded-xl border p-4 transition-all duration-200 hover:border-foreground/20 hover:shadow-sm ${
              model.isActive
                ? "border-foreground/[0.12] bg-background"
                : "border-foreground/[0.06] bg-muted/20 opacity-60"
            }`}
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-foreground/5 flex items-center justify-center shrink-0">
                  {model.uri ? <Globe size={14} /> : <Cpu size={14} />}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <h3 className="text-[13px] font-semibold text-foreground leading-tight">
                      {model.providerName ? (
                        <>
                          <span className="text-foreground/70 font-medium">
                            {model.providerName}
                          </span>
                          <span className="text-foreground/40 mx-0.5">/</span>
                        </>
                      ) : null}
                      <span className="font-semibold">{model.displayName}</span>
                    </h3>
                    {model.inputModalities.length > 0 &&
                      model.inputModalities.map((mod) => (
                        <span
                          key={mod}
                          className={`inline-flex items-center px-1.5 py-0.5 rounded-[4px] text-[10px] font-medium border ${
                            modalityColors[mod] ||
                            "bg-foreground/5 text-muted-foreground border-foreground/10"
                          }`}
                        >
                          {mod}
                        </span>
                      ))}
                  </div>
                  {model.uri && (
                    <p className="mt-0.5 text-[10px] text-muted-foreground/60 truncate font-mono leading-tight">
                      {model.uri}
                    </p>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <div className="text-right">
                  <p className="text-[11px] font-medium text-foreground/80 tabular-nums">
                    {formatContextLength(model.contextLength)}
                  </p>
                  <p className="text-[10px] text-muted-foreground/50">
                    context
                  </p>
                </div>
                <span className="text-foreground/[0.10]">|</span>
                <div className="text-right">
                  <p className="text-[11px] font-medium text-foreground/80 tabular-nums">
                    {model.inPrice > 0
                      ? `$${formatPrice(model.inPrice / 10000)}`
                      : "—"}
                  </p>
                  <p className="text-[10px] text-muted-foreground/50">/M in</p>
                </div>
                <span className="text-foreground/[0.10]">|</span>
                <div className="text-right">
                  <p className="text-[11px] font-medium text-foreground/80 tabular-nums">
                    {model.outPrice > 0
                      ? `$${formatPrice(model.outPrice / 10000)}`
                      : "—"}
                  </p>
                  <p className="text-[10px] text-muted-foreground/50">/M out</p>
                </div>
              </div>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}

// ── Main ───────────────────────────────────────────────────

export default function ModelsSection() {
  const { loading, error, selectedModel, refresh } = useModels();

  if (loading) {
    return (
      <div className="flex justify-center py-16">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="mx-auto px-6 py-6">
        <div className="rounded-lg border border-dashed border-destructive/50 px-4 py-10 text-center">
          <p className="text-sm text-destructive">Failed to load models</p>
          <p className="text-xs text-muted-foreground mt-1 font-mono">
            {error}
          </p>
        </div>
      </div>
    );
  }

  return selectedModel ? <ModelDetail /> : <ModelList />;
}
