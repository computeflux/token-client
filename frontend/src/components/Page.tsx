import { cn } from "@/lib/utils";
import type * as React from "react";

/** Centred content column shared by every page. */
function Page({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="page"
      className={cn(
        "mx-auto @container/page flex w-full max-w-5xl flex-col gap-6 px-6 py-8",
        className,
      )}
      {...props}
    />
  );
}

/** Heading block at the top of a page: optional eyebrow, title, description, and right-hand actions. */
function PageHeader({
  title,
  description,
  eyebrow,
  className,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  title: React.ReactNode;
  description?: React.ReactNode;
  eyebrow?: React.ReactNode;
}) {
  return (
    <div data-slot="page-header" className={cn("flex flex-col gap-3", className)} {...props}>
      {eyebrow ? <div className="flex w-fit items-center gap-2">{eyebrow}</div> : null}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1.5">
          <h1 className="font-heading text-2xl font-semibold tracking-tight text-balance text-primary sm:text-3xl">
            {title}
          </h1>
          {description ? (
            <p className="max-w-2xl text-sm text-pretty text-muted-foreground sm:text-base">
              {description}
            </p>
          ) : null}
        </div>
        {children ? (
          <div className="flex shrink-0 flex-wrap items-center gap-2">{children}</div>
        ) : null}
      </div>
    </div>
  );
}

export { Page, PageHeader };
