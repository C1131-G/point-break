import { createFileRoute, Link } from "@tanstack/react-router";
import { Button, buttonVariants } from "@workspace/ui/components/button";
import { Card, CardContent, CardHeader } from "@workspace/ui/components/card";
import { useEffect, useRef, useState } from "react";

import { CameraLayout } from "@/components/camera-layout";
import { ClockViews } from "@/components/clock-views";
import { SignalCharts } from "@/components/signal-charts";
import { VideoReview } from "@/components/video-review";
import {
  analysisFile,
  formatSeconds,
  getLiveAnalysis,
  hasBundledSample,
  loadDemo,
  loadLiveAnalysis,
  loadSignals,
} from "@/lib/demo";

const CompletedAnalysisPage = ({
  demo,
  signals,
}: {
  demo: Awaited<ReturnType<typeof loadDemo>>;
  signals: Awaited<ReturnType<typeof loadSignals>>;
}) => {
  const { analysis, config } = demo;
  const { report } = analysis;
  const [shotIndex, setShotIndex] = useState(0);
  const [frame, setFrame] = useState(0);
  const seekRef = useRef<((frame: number) => void) | null>(null);
  const { [shotIndex]: shot } = report.shots;
  const current = shot.steps.find(
    (step) => frame >= step.start_frame && frame <= step.end_frame
  );
  const observed = new Map(shot.steps.map((step) => [step.step, step]));
  const { release } = shot.events_s;
  const draw = shot.events_s.anchor - shot.events_s.draw_onset;
  const raise = shot.steps.some((step) => step.step === "Pre-draw")
    ? shot.events_s.release - shot.events_s.raise_onset
    : undefined;

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link
            className="text-primary text-sm font-medium underline-offset-4 hover:underline"
            to="/"
          >
            ← All analyses
          </Link>
          <p className="text-primary mt-5 text-xs font-semibold">
            COMPLETED ANALYSIS
          </p>
          <h1 className="mt-1 font-serif text-4xl tracking-tight">
            {analysis.name}
          </h1>
          <p className="text-muted-foreground mt-2 text-sm">
            {report.video} · {report.width} × {report.height} ·{" "}
            {report.fps.toFixed(2)} fps · {report.frames} frames
          </p>
        </div>
        <a
          className={buttonVariants({ variant: "outline", size: "sm" })}
          download
          href={analysisFile(demo, "phases.json")}
        >
          Download results
        </a>
      </div>

      {Boolean(report.warning) && (
        <output className="rounded-md border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
          {report.warning}
        </output>
      )}

      {report.shots.length > 1 && (
        <fieldset className="flex flex-wrap gap-2">
          <legend className="sr-only">Choose shot</legend>
          {report.shots.map((item, index) => (
            <Button
              aria-pressed={index === shotIndex}
              key={item.shot}
              onClick={() => {
                setShotIndex(index);
                seekRef.current?.(item.start_frame);
              }}
              size="sm"
              type="button"
              variant={index === shotIndex ? "default" : "outline"}
            >
              Shot {item.shot}
            </Button>
          ))}
        </fieldset>
      )}

      <section
        aria-label="Shot summary"
        className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5"
      >
        <Metric
          detail={`Frame ${shot.events.release}`}
          label="Release"
          value={formatSeconds(release)}
        />
        <Metric
          detail="Anchor to release"
          label="Aiming hold"
          value={formatSeconds(shot.hold_s)}
        />
        <Metric
          detail="Onset to anchor"
          label="Draw"
          value={formatSeconds(draw)}
        />
        <Metric
          detail={
            raise === undefined
              ? "Started before the clip"
              : "Pre-draw to release"
          }
          label="Raise to release"
          value={formatSeconds(raise)}
        />
        <Metric
          detail="Four camera views"
          label="Archer"
          value={report.draw_hand === "R" ? "Right handed" : "Left handed"}
        />
      </section>

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_19rem]">
        <VideoReview
          demo={demo}
          frame={frame}
          onFrame={setFrame}
          seekRef={seekRef}
          shot={shot}
        />
        <div className="space-y-5">
          <Card>
            <CardHeader>
              <div>
                <p className="text-primary text-xs font-semibold">
                  CURRENT FRAME
                </p>
                <h2 className="mt-1 font-serif text-2xl">
                  {current?.step ?? "Outside shot"}
                </h2>
              </div>
            </CardHeader>
            <CardContent>
              {current ? (
                <>
                  <p className="text-muted-foreground text-sm">
                    {current.macro} ·{" "}
                    {formatSeconds((frame - current.start_frame) / report.fps)}{" "}
                    of {formatSeconds(current.duration_s)}
                  </p>
                  <progress
                    aria-label="Current phase progress"
                    className="accent-primary mt-4 w-full"
                    max={current.end_frame - current.start_frame + 1}
                    value={frame - current.start_frame + 1}
                  />
                </>
              ) : (
                <p className="text-muted-foreground text-sm">
                  Seek to a detected phase to inspect it.
                </p>
              )}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <div>
                <p className="text-primary text-xs font-semibold">
                  PHASE NAVIGATION
                </p>
                <h2 className="mt-1 font-serif text-2xl">Shot cycle</h2>
              </div>
            </CardHeader>
            <CardContent className="p-2">
              <ol>
                {config.steps.map((name, index) => {
                  const step = observed.get(name);
                  return (
                    <li key={name}>
                      <button
                        aria-current={
                          current?.step === name ? "step" : undefined
                        }
                        className="enabled:hover:bg-muted aria-[current=step]:bg-primary/10 flex w-full items-center gap-3 rounded-md px-3 py-2 text-left text-sm disabled:opacity-50"
                        disabled={!step}
                        onClick={() =>
                          step && seekRef.current?.(step.start_frame)
                        }
                        type="button"
                      >
                        <span
                          className="grid size-7 shrink-0 place-items-center rounded-md text-xs font-semibold text-white"
                          style={{ background: config.colors[name] }}
                        >
                          {index + 1}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block font-medium">{name}</span>
                          <span className="text-muted-foreground block text-xs tabular-nums">
                            {step
                              ? `${step.start_s.toFixed(2)}–${step.end_s.toFixed(2)} s`
                              : "Not observed"}
                          </span>
                        </span>
                        <span className="text-muted-foreground text-xs tabular-nums">
                          {step ? formatSeconds(step.duration_s) : "—"}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ol>
            </CardContent>
          </Card>
        </div>
      </div>

      <section aria-labelledby="keyframes-title" className="space-y-4">
        <div>
          <p className="text-primary text-xs font-semibold">VISUAL LANDMARKS</p>
          <h2 className="mt-1 font-serif text-3xl" id="keyframes-title">
            Key frames
          </h2>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {shot.steps.map((step) => {
            const index = config.steps.indexOf(step.step);
            const target =
              step.step === "Release"
                ? step.start_frame
                : Math.floor((step.start_frame + step.end_frame) / 2);
            return (
              <button
                className="border-border bg-card hover:border-primary overflow-hidden rounded-lg border text-left"
                key={step.step}
                onClick={() => seekRef.current?.(target)}
                type="button"
              >
                <img
                  alt={`${step.step} key frame`}
                  className="aspect-[4/3] w-full object-cover"
                  height={540}
                  loading="lazy"
                  src={analysisFile(demo, `thumbs/s${shot.shot}_${index}.jpg`)}
                  width={720}
                />
                <span className="flex items-center gap-2 p-3 text-sm font-medium">
                  <span
                    className="size-2.5 rounded-full"
                    style={{ background: config.colors[step.step] }}
                  />
                  {step.step}
                  <span className="text-muted-foreground ml-auto text-xs tabular-nums">
                    {(target / report.fps).toFixed(2)} s
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <ClockViews demo={demo} />
      <SignalCharts
        demo={demo}
        frame={frame}
        onSeek={(next) => seekRef.current?.(next)}
        shot={shot}
        signals={signals}
      />

      <div className="grid items-start gap-5 xl:grid-cols-2">
        <Card aria-labelledby="phase-table-title">
          <CardHeader>
            <div>
              <p className="text-primary text-xs font-semibold">
                DETECTION DETAILS
              </p>
              <h2 className="mt-1 font-serif text-2xl" id="phase-table-title">
                Phase table
              </h2>
            </div>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[33rem] text-left text-sm">
                <caption className="sr-only">
                  Start time, frame, duration and confidence for each shot step
                </caption>
                <thead className="text-muted-foreground text-xs">
                  <tr>
                    <th className="pb-3" scope="col">
                      Step
                    </th>
                    <th className="pb-3" scope="col">
                      Phase
                    </th>
                    <th className="pb-3 text-right" scope="col">
                      Start
                    </th>
                    <th className="pb-3 text-right" scope="col">
                      Frame
                    </th>
                    <th className="pb-3 text-right" scope="col">
                      Duration
                    </th>
                    <th className="pb-3 text-right" scope="col">
                      Confidence
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {config.steps.map((name) => {
                    const step = observed.get(name);
                    return (
                      <tr className="border-border border-t" key={name}>
                        <th className="py-2 font-medium" scope="row">
                          {name}
                        </th>
                        <td>{step?.macro ?? "—"}</td>
                        <td className="text-right tabular-nums">
                          {step ? formatSeconds(step.start_s) : "—"}
                        </td>
                        <td className="text-right tabular-nums">
                          {step?.start_frame ?? "—"}
                        </td>
                        <td className="text-right tabular-nums">
                          {step
                            ? formatSeconds(step.duration_s)
                            : "Not observed"}
                        </td>
                        <td className="text-right capitalize">
                          {shot.confidence[name] ?? "—"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="mt-5 flex flex-wrap gap-2">
              <a
                className={buttonVariants({ variant: "outline", size: "sm" })}
                download
                href={analysisFile(demo, "frames.csv")}
              >
                Frames · CSV
              </a>
              <a
                className={buttonVariants({ variant: "outline", size: "sm" })}
                download
                href={analysisFile(demo, "phases.json")}
              >
                Phases · JSON
              </a>
              <a
                className={buttonVariants({ variant: "outline", size: "sm" })}
                download
                href={analysisFile(demo, "labeled.mp4")}
              >
                Annotated video
              </a>
              <a
                className={buttonVariants({ variant: "outline", size: "sm" })}
                download
                href={analysisFile(demo, "timeline.png")}
              >
                Timeline image
              </a>
            </div>
          </CardContent>
        </Card>
        <Card aria-labelledby="notes-title">
          <CardHeader>
            <div>
              <p className="text-primary text-xs font-semibold">
                HOW IT WAS FOUND
              </p>
              <h2 className="mt-1 font-serif text-2xl" id="notes-title">
                Boundary notes
              </h2>
            </div>
          </CardHeader>
          <CardContent>
            <dl className="space-y-4 text-sm">
              {Object.entries(shot.notes).map(([name, note]) => (
                <div key={name}>
                  <dt className="font-semibold capitalize">
                    {name.replaceAll("_", " ")}
                  </dt>
                  <dd className="text-muted-foreground mt-1">{note}</dd>
                </div>
              ))}
            </dl>
          </CardContent>
        </Card>
      </div>

      <CameraLayout demo={demo} />
    </div>
  );
};

const Metric = ({
  label,
  value,
  detail,
}: {
  label: string;
  value: string;
  detail: string;
}) => (
  <Card className="px-4 py-4">
    <p className="text-muted-foreground text-xs font-semibold tracking-wide uppercase">
      {label}
    </p>
    <p className="mt-2 text-xl font-semibold tabular-nums">{value}</p>
    <p className="text-muted-foreground mt-1 text-xs">{detail}</p>
  </Card>
);

const readAnalysisState = async (id: string) => {
  const detail = await getLiveAnalysis(id);
  const message =
    detail.status === "error"
      ? (detail.error ?? "Analysis failed.")
      : `${detail.stage} · ${Math.round(detail.progress * 100)}%`;
  if (detail.status === "done") {
    return { message, complete: await loadLiveAnalysis(id) };
  }
  return { message, complete: null };
};

const AnalysisPage = () => {
  const { analysisId } = Route.useParams();
  const sample = Route.useLoaderData();
  const [data, setData] = useState<{
    demo: Awaited<ReturnType<typeof loadDemo>>;
    signals: Awaited<ReturnType<typeof loadSignals>>;
  } | null>(sample);
  const [status, setStatus] = useState("Loading analysis…");
  useEffect(() => {
    if (sample) {
      return;
    }
    let active = true;
    const refresh = async () => {
      try {
        const result = await readAnalysisState(analysisId);
        if (!active) {
          return;
        }
        setStatus(result.message);
        if (result.complete) {
          setData(result.complete);
        }
      } catch (error) {
        if (active) {
          setStatus(
            error instanceof Error ? error.message : "Could not load analysis."
          );
        }
      }
    };
    void refresh();
    const timer = window.setInterval(() => {
      if (!data) {
        void refresh();
      }
    }, 1500);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [analysisId, sample, data]);
  if (!data) {
    return (
      <div className="mx-auto max-w-2xl py-16">
        <h1 className="font-serif text-3xl">Analysis progress</h1>
        <p aria-live="polite" className="text-muted-foreground mt-4">
          {status}
        </p>
        <Link className="text-primary mt-6 inline-block underline" to="/">
          Back to analyses
        </Link>
      </div>
    );
  }
  if (data.demo.analysis.report.shots.length === 0) {
    return (
      <div>
        <h1 className="font-serif text-3xl">No complete shot found</h1>
        <p className="mt-3">{data.demo.analysis.report.warning}</p>
        <Link className="text-primary mt-5 inline-block underline" to="/">
          Back to analyses
        </Link>
      </div>
    );
  }
  return <CompletedAnalysisPage demo={data.demo} signals={data.signals} />;
};

export const Route = createFileRoute("/analyses/$analysisId")({
  loader: async ({ params }) => {
    if (!(await hasBundledSample())) {
      return null;
    }
    const demo = await loadDemo();
    if (params.analysisId === demo.analysis.id) {
      return { demo, signals: await loadSignals() };
    }
    return null;
  },
  component: AnalysisPage,
});
