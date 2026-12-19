import { cn } from "@/lib/utils";
import type * as React from "react";

/**
 * Muted inner tile from the shadcn showcase cards: uppercase label on top,
 * tabular value below. Used for compact stats inside cards and dialogs.
 */
function StatTile({
  label,
  value,
  className,
  valueClassName,
  ...props
}: React.ComponentProps<"div"> & {
  label: React.ReactNode;
  value: React.ReactNode;
  valueClassName?: string;
}) {
  return (
    <div
      data-slot="stat-tile"
      className={cn("flex min-w-0 flex-col gap-1 rounded-xl bg-muted p-4", className)}
      {...props}
    >
      <span className="font-heading text-xs font-medium tracking-wider text-muted-foreground uppercase">
        {label}
      </span>
      <span
        className={cn(
          "truncate font-heading text-lg font-semibold tracking-tight tabular-nums",
          valueClassName,
        )}
      >
        {value}
      </span>
    </div>
  );
}

export { StatTile };
