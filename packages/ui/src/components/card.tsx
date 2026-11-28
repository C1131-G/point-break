import { cn } from "@workspace/ui/lib/utils";
import type { ComponentProps } from "react";

const Card = ({ className, ...props }: ComponentProps<"section">) => (
  <section
    className={cn(
      "border-border bg-card text-card-foreground rounded-lg border",
      className
    )}
    data-slot="card"
    {...props}
  />
);

const CardHeader = ({ className, ...props }: ComponentProps<"div">) => (
  <div
    className={cn(
      "border-border flex flex-wrap items-start justify-between gap-3 border-b px-5 py-4",
      className
    )}
    {...props}
  />
);

const CardContent = ({ className, ...props }: ComponentProps<"div">) => (
  <div className={cn("px-5 py-5", className)} {...props} />
);

export { Card, CardContent, CardHeader };
