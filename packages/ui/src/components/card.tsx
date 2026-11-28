import { cn } from "@workspace/ui/lib/utils";
import type { ComponentProps, ReactNode } from "react";

/* A plate: one ruled frame on the page. Elevation is the rule, never a shadow. */
const Card = ({ className, ...props }: ComponentProps<"section">) => (
  <section
    className={cn("bg-card text-card-foreground border", className)}
    data-slot="card"
    {...props}
  />
);

const CardHeader = ({ className, ...props }: ComponentProps<"div">) => (
  <div
    className={cn(
      "flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b px-4 py-3",
      className
    )}
    {...props}
  />
);

const CardTitle = ({
  className,
  meta,
  children,
  ...props
}: ComponentProps<"h2"> & { meta?: ReactNode }) => (
  <>
    <h2
      className={cn("text-base font-semibold tracking-tight", className)}
      {...props}
    >
      {children}
    </h2>
    {meta ? (
      <span className="text-muted-foreground text-xs tabular-nums">{meta}</span>
    ) : null}
  </>
);

const CardContent = ({ className, ...props }: ComponentProps<"div">) => (
  <div className={cn("p-4", className)} {...props} />
);

export { Card, CardContent, CardHeader, CardTitle };
