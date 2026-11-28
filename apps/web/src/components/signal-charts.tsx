import { Card, CardContent, CardHeader } from "@workspace/ui/components/card";
import { useMemo, useState } from "react";

import { SectionHeading } from "@/components/plate";
import type { Demo, Shot, Signals } from "@/lib/demo";

const SERIES = [
  {
    key: "draw_length_sw",
    title: "Draw length",
    detail: "Draw hand to bow hand · shoulder widths",
    unit: "SW",
    color: "var(--chart-1)",
  },
  {
    key: "draw_hand_face_sw",
    title: "Hand to face",
    detail: "Anchor proximity · shoulder widths",
    unit: "SW",
    color: "var(--chart-2)",
  },
  {
    key: "bow_arm_elev_deg",
    title: "Bow arm elevation",
    detail: "Trunk to bow arm angle",
    unit: "°",
    color: "var(--chart-3)",
  },
  {
    key: "draw_hand_pixel_energy_z",
    title: "Release motion",
    detail: "Draw hand pixel change · robust z score",
    unit: "z",
    color: "var(--chart-4)",
  },
] as const;

interface ChartProps {
  demo: Demo;
  frame: number;
  onSeek: (frame: number) => void;
  shot: Shot;
  signals: Signals;
}

export const SignalCharts = ({
  demo,
  shot,
  signals,
  frame,
  onSeek,
}: ChartProps) => (
  <section aria-labelledby="signals-title" className="space-y-4">
    <SectionHeading
      aside={
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
          <span className="sr-only">Phase legend:</span>
          {shot.steps.map((step) => (
            <span className="inline-flex items-center gap-1.5" key={step.step}>
              <span
                aria-hidden="true"
                className="size-2.5"
                style={{ background: demo.config.colors[step.step] }}
              />
              {step.step}
            </span>
          ))}
        </div>
      }
      detail="Body signals on one shared time axis with the step bands behind them. Select a chart to jump to that frame."
      id="signals-title"
      title="Signals across the shot"
    />
    <div className="grid gap-px border bg-[var(--border)] lg:grid-cols-2">
      {SERIES.map((spec) => (
        <SignalChart
          key={spec.key}
          {...{ demo, shot, signals, frame, onSeek, spec }}
        />
      ))}
    </div>
  </section>
);

const SignalChart = ({
  demo,
  shot,
  signals,
  frame,
  onSeek,
  spec,
}: ChartProps & { spec: (typeof SERIES)[number] }) => {
  const [hover, setHover] = useState<number | null>(null);
  const values = useMemo(() => signals[spec.key] ?? [], [signals, spec.key]);
  const count = values.length;
  const chart = useMemo(() => {
    const valid = values
      .filter(
        (value): value is number => value !== null && Number.isFinite(value)
      )
      .toSorted((a, b) => a - b);
    let low = valid[Math.floor(valid.length * 0.005)] ?? 0;
    let high = valid[Math.ceil(valid.length * 0.995) - 1] ?? 1;
    const pad = (high - low) * 0.08 || 1;
    low -= pad;
    high += pad;
    const x = (index: number) => 42 + (index / Math.max(1, count - 1)) * 536;
    const y = (value: number) =>
      12 +
      (1 - (Math.min(high, Math.max(low, value)) - low) / (high - low)) * 110;
    let path = "";
    let active = false;
    for (const [index, value] of values.entries()) {
      if (value === null || !Number.isFinite(value)) {
        active = false;
        continue;
      }
      path += `${active ? "L" : "M"}${x(index).toFixed(1)},${y(value).toFixed(1)}`;
      active = true;
    }
    return { low, high, x, y, path };
  }, [values, count]);

  const point = hover ?? frame;
  const current = values[point];
  const phase = shot.steps.find(
    (step) => point >= step.start_frame && point <= step.end_frame
  );
  const seekFromPointer = (clientX: number, left: number, width: number) => {
    const relative = Math.max(0, Math.min(1, (clientX - left) / width));
    return Math.round(relative * Math.max(0, count - 1));
  };

  return (
    <Card className="border-0">
      <CardHeader className="items-start border-0 pb-0">
        <div className="flex items-start gap-2.5">
          <span
            aria-hidden="true"
            className="mt-2 h-0.5 w-4 shrink-0"
            style={{ background: spec.color }}
          />
          <div>
            <h3 className="font-semibold">{spec.title}</h3>
            <p className="text-muted-foreground text-xs">{spec.detail}</p>
          </div>
        </div>
        <span className="text-xl font-semibold tracking-tight [font-stretch:90%] tabular-nums">
          {current === null || current === undefined ? "—" : current.toFixed(2)}{" "}
          {spec.unit}
        </span>
      </CardHeader>
      <CardContent className="pt-2">
        <button
          aria-label={`${spec.title} chart. Use arrow keys to seek by one second; press Enter to seek to the selected frame.`}
          className="w-full cursor-crosshair text-left"
          onClick={(event) => {
            const bounds = event.currentTarget.getBoundingClientRect();
            onSeek(
              event.detail === 0
                ? point
                : seekFromPointer(event.clientX, bounds.left, bounds.width)
            );
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
              event.preventDefault();
              onSeek(
                Math.max(
                  0,
                  Math.min(
                    count - 1,
                    frame +
                      (event.key === "ArrowRight" ? 1 : -1) *
                        Math.round(demo.analysis.report.fps)
                  )
                )
              );
            }
          }}
          onPointerLeave={() => setHover(null)}
          onPointerMove={(event) => {
            const bounds = event.currentTarget.getBoundingClientRect();
            setHover(seekFromPointer(event.clientX, bounds.left, bounds.width));
          }}
          type="button"
        >
          <svg
            aria-label={`${spec.title} from ${chart.low.toFixed(1)} to ${chart.high.toFixed(1)} ${spec.unit}`}
            className="block w-full"
            role="img"
            viewBox="0 0 600 150"
          >
            {shot.steps.map((step) => (
              <rect
                fill={demo.config.colors[step.step]}
                height="112"
                key={step.step}
                opacity="0.16"
                width={Math.max(
                  0,
                  chart.x(step.end_frame + 1) - chart.x(step.start_frame)
                )}
                x={chart.x(step.start_frame)}
                y="10"
              />
            ))}
            {[0, 0.5, 1].map((fraction) => (
              <g key={fraction}>
                <line
                  opacity="0.14"
                  stroke="currentColor"
                  x1="42"
                  x2="578"
                  y1={12 + fraction * 110}
                  y2={12 + fraction * 110}
                />
                <text
                  fill="currentColor"
                  fontSize="10"
                  opacity="0.6"
                  textAnchor="end"
                  x="38"
                  y={16 + fraction * 110}
                >
                  {(chart.high - fraction * (chart.high - chart.low)).toFixed(
                    1
                  )}
                </text>
              </g>
            ))}
            <path
              d={chart.path}
              fill="none"
              style={{ stroke: spec.color }}
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="2"
            />
            <line
              stroke="currentColor"
              strokeWidth="1.5"
              x1={chart.x(point)}
              x2={chart.x(point)}
              y1="8"
              y2="123"
            />
            <rect
              height="7"
              stroke="currentColor"
              style={{ fill: "var(--accent)" }}
              transform={`rotate(45 ${chart.x(point)} 8)`}
              width="7"
              x={chart.x(point) - 3.5}
              y="4.5"
            />
            <text
              fill="currentColor"
              fontSize="10"
              opacity="0.6"
              x="42"
              y="143"
            >
              0 s
            </text>
            <text
              fill="currentColor"
              fontSize="10"
              opacity="0.6"
              textAnchor="end"
              x="578"
              y="143"
            >
              {demo.analysis.report.duration_s.toFixed(1)} s
            </text>
          </svg>
        </button>
        <p className="text-muted-foreground mt-2 text-xs tabular-nums">
          {(point / demo.analysis.report.fps).toFixed(2)} s · frame {point}
          {phase ? ` · ${phase.step}` : ""}
        </p>
      </CardContent>
    </Card>
  );
};
