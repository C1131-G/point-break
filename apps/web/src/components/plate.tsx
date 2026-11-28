import { cn } from "@workspace/ui/lib/utils";
import type { CSSProperties, ReactNode } from "react";

const HEX_COLOR = /^#(?<hex>[\da-f]{6})$/iu;
const LUMINANCE_THRESHOLD = 0.42;
const DARK_INK = "#141b2b";
const LIGHT_INK = "#ffffff";

const channel = (value: number) => {
  const scaled = value / 255;
  return scaled <= 0.03928 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4;
};

/* Picks dark or white numerals so every engine phase colour stays legible. */
export const inkOn = (background: string) => {
  const hex = HEX_COLOR.exec(background)?.groups?.hex;
  if (!hex) {
    return LIGHT_INK;
  }
  const [red, green, blue] = [0, 2, 4].map((start) =>
    channel(Number.parseInt(hex.slice(start, start + 2), 16))
  );
  const luminance = 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  return luminance > LUMINANCE_THRESHOLD ? DARK_INK : LIGHT_INK;
};

export const PhaseNumber = ({
  color,
  index,
  muted = false,
  className,
}: {
  color: string;
  index: number;
  muted?: boolean;
  className?: string;
}) => (
  <span
    aria-hidden="true"
    className={cn(
      "grid size-7 shrink-0 place-items-center text-xs font-bold tabular-nums",
      muted && "text-muted-foreground border border-dashed bg-transparent",
      className
    )}
    style={muted ? undefined : { background: color, color: inkOn(color) }}
  >
    {index + 1}
  </span>
);

const CONFIDENCE_FILL = {
  high: "bg-current",
  medium: "bg-[linear-gradient(90deg,currentColor_50%,transparent_50%)]",
  low: "bg-transparent",
} as const;

/* State is a mark in a fixed cell: filled high, half medium, hollow low. */
export const ConfidenceMark = ({
  level,
}: {
  level: "high" | "medium" | "low" | undefined;
}) => {
  if (!level) {
    return <span className="text-muted-foreground">—</span>;
  }
  return (
    <span className="inline-flex items-center gap-1.5 capitalize">
      <span
        aria-hidden="true"
        className={cn("size-2.5 border border-current", CONFIDENCE_FILL[level])}
      />
      {level}
    </span>
  );
};

const STAMP_TONE = {
  queued: "text-muted-foreground border-current",
  running: "text-primary border-current dark:text-accent",
  error: "text-destructive border-current",
  done: "text-foreground border-border",
} as const;

export const StatusStamp = ({
  status,
  children,
}: {
  status: keyof typeof STAMP_TONE;
  children: ReactNode;
}) => (
  <span
    className={cn(
      "caption inline-flex items-center gap-1.5 border px-1.5 py-0.5",
      STAMP_TONE[status]
    )}
  >
    {status === "running" && (
      <span
        aria-hidden="true"
        className="size-1.5 animate-pulse rounded-full bg-current motion-reduce:animate-none"
      />
    )}
    {children}
  </span>
);

export const PageHeading = ({
  title,
  meta,
  actions,
  back,
}: {
  title: ReactNode;
  meta?: ReactNode;
  actions?: ReactNode;
  back?: ReactNode;
}) => (
  <header className="border-rule-strong flex flex-wrap items-end justify-between gap-x-6 gap-y-4 border-b-2 pb-4">
    <div className="min-w-0">
      {back}
      <h1 className="text-3xl font-semibold tracking-[-0.025em] [font-stretch:92%] sm:text-4xl">
        {title}
      </h1>
      {meta ? (
        <p className="text-muted-foreground mt-2 text-sm tabular-nums">
          {meta}
        </p>
      ) : null}
    </div>
    {actions ? (
      <div className="flex flex-wrap items-center gap-2">{actions}</div>
    ) : null}
  </header>
);

export const SectionHeading = ({
  id,
  title,
  detail,
  aside,
}: {
  id: string;
  title: string;
  detail?: ReactNode;
  aside?: ReactNode;
}) => (
  <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2 border-b pb-2.5">
    <div>
      <h2
        className="text-xl font-semibold tracking-tight [font-stretch:92%]"
        id={id}
      >
        {title}
      </h2>
      {detail ? (
        <p className="text-muted-foreground mt-1 max-w-[70ch] text-sm">
          {detail}
        </p>
      ) : null}
    </div>
    {aside}
  </div>
);

export const fieldClass =
  "border-input bg-card text-foreground hover:border-rule-strong/60 focus-visible:outline-ring block w-full rounded-sm border px-3 py-2 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-1";

export const labelClass = "caption text-muted-foreground mb-1.5 block";

/* Native <progress> drawn as a flat ruled bar; the colour arrives as --bar. */
export const Meter = ({
  label,
  value,
  color = "var(--accent)",
  className,
}: {
  label: string;
  value: number;
  color?: string;
  className?: string;
}) => (
  <progress
    aria-label={label}
    className={cn(
      "bg-muted block h-1.5 w-full appearance-none overflow-hidden border-0 [&::-moz-progress-bar]:bg-[var(--bar)] [&::-webkit-progress-bar]:bg-transparent [&::-webkit-progress-value]:bg-[var(--bar)] [&::-webkit-progress-value]:transition-[width] [&::-webkit-progress-value]:duration-500",
      className
    )}
    max={100}
    style={{ "--bar": color } as CSSProperties}
    value={Math.max(0, Math.min(100, value))}
  />
);
