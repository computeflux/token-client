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
import { Card, CardContent } from "@/components/ui/card";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import {
  Item,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from "@/components/ui/item";
import { Spinner } from "@/components/ui/spinner";
import { type ErrorLogEntry, useErrorLog } from "@/contexts/ErrorLogContext";
import { AlertTriangleIcon, InboxIcon, RefreshCwIcon, Trash2Icon } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

/** 阶段 → 语义 Badge variant（不使用原始 Tailwind 颜色） */
const stageVariant: Record<string, "secondary" | "destructive" | "warning" | "outline"> = {
  start: "warning",
  health: "warning",
  request: "outline",
  response: "destructive",
  upstream: "destructive",
  gateway: "secondary",
};

function formatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString();
}

export default function ErrorLog() {
  const { t } = useTranslation();
  const { entries, loading, refresh, clear } = useErrorLog();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [clearing, setClearing] = useState(false);

  const handleClear = async () => {
    setClearing(true);
    try {
      await clear();
      toast.success(t("errorLog.cleared"));
      setConfirmOpen(false);
    } catch {
      toast.error(t("errorLog.clearFailed"));
    } finally {
      setClearing(false);
    }
  };

  const stageLabel = (stage: string) => t(`errorLog.stages.${stage}`, { defaultValue: stage });

  return (
    <Page>
      <PageHeader title={t("errorLog.title")} description={t("errorLog.description")}>
        <Badge variant="secondary" className="tabular-nums">
          {t("errorLog.count", { count: entries.length })}
        </Badge>
        <Button variant="outline" size="sm" disabled={loading} onClick={refresh}>
          {loading ? (
            <Spinner data-icon="inline-start" />
          ) : (
            <RefreshCwIcon data-icon="inline-start" />
          )}
          {t("dashboard.refresh")}
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={entries.length === 0}
          onClick={() => setConfirmOpen(true)}
        >
          <Trash2Icon data-icon="inline-start" />
          {t("errorLog.clear")}
        </Button>
      </PageHeader>

      {/* List */}
      {entries.length === 0 ? (
        <Empty className="border border-dashed bg-muted/30">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <InboxIcon />
            </EmptyMedia>
            <EmptyTitle>{t("errorLog.empty")}</EmptyTitle>
          </EmptyHeader>
        </Empty>
      ) : (
        <Card size="sm">
          <CardContent>
            <ItemGroup className="gap-2">
              {entries.map((e) => (
                <ErrorRow key={e.id} entry={e} stageLabel={stageLabel} />
              ))}
            </ItemGroup>
          </CardContent>
        </Card>
      )}

      {/* 清空确认 */}
      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent size="sm">
          <AlertDialogHeader>
            <AlertDialogMedia className="bg-destructive/10 text-destructive">
              <Trash2Icon />
            </AlertDialogMedia>
            <AlertDialogTitle>{t("errorLog.clearConfirm")}</AlertDialogTitle>
            <AlertDialogDescription>{t("errorLog.clearDescription")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel variant="ghost" disabled={clearing}>
              {t("common.cancel")}
            </AlertDialogCancel>
            <AlertDialogAction variant="destructive" disabled={clearing} onClick={handleClear}>
              {clearing ? (
                <Spinner data-icon="inline-start" />
              ) : (
                <Trash2Icon data-icon="inline-start" />
              )}
              {t("errorLog.clear")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Page>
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
    <Item variant="outline" size="sm">
      <ItemMedia variant="icon" className="text-destructive">
        <AlertTriangleIcon />
      </ItemMedia>
      <ItemContent className="gap-1.5">
        <ItemTitle className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-normal text-muted-foreground tabular-nums">
            {formatTime(entry.time)}
          </span>
          <Badge variant={stageVariant[entry.stage] ?? "outline"}>{stageLabel(entry.stage)}</Badge>
          {entry.statusCode ? <Badge variant="destructive">{entry.statusCode}</Badge> : null}
          {entry.model ? (
            <span className="text-xs font-medium text-foreground">
              {entry.provider ? `${entry.provider}/` : ""}
              {entry.model}
            </span>
          ) : null}
        </ItemTitle>
        <ItemDescription className="font-mono text-xs break-all">{entry.message}</ItemDescription>
      </ItemContent>
    </Item>
  );
}
