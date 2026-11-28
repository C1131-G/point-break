import { Button as ButtonPrimitive } from "@base-ui/react/button";
import type { VariantProps } from "class-variance-authority";
import { cva } from "class-variance-authority";
import { cn } from "cn";

const buttonVariants = cva(
  "group/button focus-visible:outline-ring aria-invalid:border-destructive inline-flex shrink-0 items-center justify-center rounded-sm border border-transparent text-sm font-semibold whitespace-nowrap transition-[background-color,border-color,color] duration-150 ease-out outline-none select-none focus-visible:outline-2 focus-visible:outline-offset-2 disabled:pointer-events-none disabled:opacity-45 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default:
          "bg-primary text-primary-foreground hover:bg-[color-mix(in_oklch,var(--primary),var(--foreground)_18%)] active:bg-[color-mix(in_oklch,var(--primary),var(--foreground)_28%)]",
        outline:
          "border-input bg-card text-foreground hover:border-rule-strong hover:bg-muted aria-pressed:border-rule-strong aria-pressed:bg-secondary",
        secondary:
          "bg-accent text-accent-foreground hover:bg-[color-mix(in_oklch,var(--accent),black_8%)]",
        ghost:
          "text-foreground hover:bg-muted aria-expanded:bg-muted aria-pressed:bg-muted",
        destructive:
          "border-destructive/50 text-destructive hover:bg-destructive hover:text-white",
        link: "text-primary dark:text-foreground underline underline-offset-4 hover:decoration-2",
      },
      size: {
        default: "h-9 gap-2 px-3.5",
        xs: "h-6 gap-1 px-2 text-xs [&_svg:not([class*='size-'])]:size-3",
        sm: "h-8 gap-1.5 px-2.5 text-[0.8125rem]",
        lg: "h-11 gap-2 px-5",
        icon: "size-9",
        "icon-xs": "size-6 [&_svg:not([class*='size-'])]:size-3",
        "icon-sm": "size-8",
        "icon-lg": "size-11",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
);

const Button = ({
  className,
  variant = "default",
  size = "default",
  ...props
}: ButtonPrimitive.Props & VariantProps<typeof buttonVariants>) => (
  <ButtonPrimitive
    className={cn(buttonVariants({ variant, size, className }))}
    data-slot="button"
    {...props}
  />
);

export { Button, buttonVariants };
