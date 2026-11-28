import { ArrowLeftIcon } from "@phosphor-icons/react/ArrowLeft";
import { DownloadSimpleIcon } from "@phosphor-icons/react/DownloadSimple";
import { WarningIcon } from "@phosphor-icons/react/Warning";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Button, buttonVariants } from "@workspace/ui/components/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card";
import { useEffect, useRef, useState } from "react";

import { CameraLayout } from "@/components/camera-layout";
import { ClockViews } from "@/components/clock-views";
import {
  ConfidenceMark,
  Meter,
  PageHeading,
  PhaseNumber,
  SectionHeading,
  StatusStamp,
} from "@/components/plate";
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

const POLL_MS = 1500;

const BackLink = () => (
  <Link
    className="text-muted-foreground hover:text-foreground mb-3 inline-flex items-center gap-1.5 text-sm font-medium"
    to="/"
  >
    <ArrowLeftIcon aria-hidden="true" className="size-4" />
    Library
  </Link>
);

const Readout = ({
  label,
  value,
  detail,
}: {
  label: string;
  value: string;
  detail: string;
}) => (
  <div className="border-r border-b px-4 py-3">
    <dt className="caption text-muted-foreground">{label}</dt>
    <dd className="mt-1 text-2xl font-semibold tracking-tight [font-stretch:90%] tabular-nums">
      {value}
    </dd>
    <dd className="text-muted-foreground text-xs">{detail}</dd>
  </div>
);

const DownloadLink = ({
  href,
  children,
}: {
  href: string;
  children: string;
}) => (
  <a
    className={buttonVariants({ variant: "outline", size: "sm" })}
    download
    href={href}
  >
    <DownloadSimpleIcon aria-hidden="true" />
    {children}
  </a>
);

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
  const currentIndex = current ? config.steps.indexOf(current.step) : -1;
  const currentColor = current
    ? (config.colors[current.step] ?? "#888888")
    : undefined;
  const observed = new Map(shot.steps.map((step) => [step.step, step]));
  const { release } = shot.events_s;
  const draw = shot.events_s.anchor - shot.events_s.draw_onset;
  const raise = shot.steps.some((step) => step.step === "Pre-draw")
    ? shot.events_s.release - shot.events_s.raise_onset
    : undefined;
  const stepProgress = current
    ? (frame - current.start_frame + 1) /
      (current.end_frame - current.start_frame + 1)
    : 0;

  return (
    <div className="space-y-10">
      <PageHeading
        actions={
          <DownloadLink href={analysisFile(demo, "phases.json")}>
            Phases JSON
          </DownloadLink>
        }
        back={<BackLink />}
        meta={`${report.video} · ${report.width} × ${report.height} · ${report.fps.toFixed(2)} fps · ${report.frames} frames`}
        title={analysis.name}
      />

      {Boolean(report.warning) && (
        <output className="bg-warning text-warning-foreground flex gap-3 border border-current/25 p-4 text-sm">
          <WarningIcon aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
          {report.warning}
        </output>
      )}

      {report.shots.length > 1 && (
        <fieldset className="flex flex-wrap items-center gap-2">
          <legend className="caption text-muted-foreground mb-2">Shot</legend>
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

      <section aria-label="Shot summary">
        <dl className="bg-card grid grid-cols-2 border-t border-l sm:grid-cols-3 lg:grid-cols-5">
          <Readout
            detail={`Frame ${shot.events.release}`}
            label="Release"
            value={formatSeconds(release)}
          />
          <Readout
            detail="Anchor to release"
            label="Aiming hold"
            value={formatSeconds(shot.hold_s)}
          />
          <Readout
            detail="Onset to anchor"
            label="Draw"
            value={formatSeconds(draw)}
          />
          <Readout
            detail={
              raise === undefined
                ? "Raise began before the clip"
                : "Pre-draw to release"
            }
            label="Raise to release"
            value={formatSeconds(raise)}
          />
          <Readout
            detail="Four camera views"
            label="Archer"
            value={report.draw_hand === "R" ? "Right hand" : "Left hand"}
          />
        </dl>
      </section>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <VideoReview
          demo={demo}
          frame={frame}
          onFrame={setFrame}
          seekRef={seekRef}
          shot={shot}
        />
        <div className="grid gap-6 sm:grid-cols-2 xl:sticky xl:top-6 xl:grid-cols-1">
          <Card aria-labelledby="now-heading">
            <div className="px-4 pt-4 pb-3">
              <h2 className="caption text-muted-foreground" id="now-heading">
                Playhead
              </h2>
              <p className="mt-1 text-5xl font-semibold tracking-[-0.03em] [font-stretch:85%] tabular-nums">
                {(frame / report.fps).toFixed(2)}
                <span className="text-muted-foreground ml-1 text-2xl">s</span>
              </p>
              <p className="text-muted-foreground text-sm tabular-nums">
                Frame {frame} of {report.frames - 1}
              </p>
            </div>
            <div className="border-t px-4 py-3">
              {current && currentColor ? (
                <>
                  <div className="flex items-center gap-2.5">
                    <PhaseNumber color={currentColor} index={currentIndex} />
                    <div className="min-w-0 leading-tight">
                      <p className="truncate font-semibold">{current.step}</p>
                      <p className="text-muted-foreground text-xs tabular-nums">
                        {current.macro} ·{" "}
                        {formatSeconds(
                          (frame - current.start_frame) / report.fps
                        )}{" "}
                        of {formatSeconds(current.duration_s)}
                      </p>
                    </div>
                  </div>
                  <Meter
                    className="mt-3"
                    color={currentColor}
                    label="Progress through the current step"
                    value={stepProgress * 100}
                  />
                </>
              ) : (
                <p className="text-muted-foreground text-sm">
                  Outside the detected shot. Choose a step to jump in.
                </p>
              )}
            </div>
          </Card>
          <Card aria-labelledby="cycle-heading">
            <CardHeader>
              <CardTitle id="cycle-heading" meta="Select to seek">
                Shot cycle
              </CardTitle>
            </CardHeader>
            <ol className="py-1">
              {config.steps.map((name, index) => {
                const step = observed.get(name);
                const isCurrent = current?.step === name;
                return (
                  <li key={name}>
                    <button
                      aria-current={isCurrent ? "step" : undefined}
                      className="enabled:hover:bg-muted aria-[current=step]:bg-secondary relative flex w-full items-center gap-3 px-4 py-2 text-left text-sm transition-colors disabled:cursor-not-allowed"
                      disabled={!step}
                      onClick={() =>
                        step && seekRef.current?.(step.start_frame)
                      }
                      type="button"
                    >
                      {isCurrent && (
                        <span
                          aria-hidden="true"
                          className="bg-accent absolute inset-y-0 left-0 w-0.5"
                        />
                      )}
                      <PhaseNumber
                        color={config.colors[name] ?? "#888888"}
                        index={index}
                        muted={!step}
                      />
                      <span className="min-w-0 flex-1">
                        <span
                          className={`block truncate font-medium ${step ? "" : "text-muted-foreground"}`}
                        >
                          {name}
                        </span>
                        <span className="text-muted-foreground block text-xs tabular-nums">
                          {step
                            ? `${step.start_s.toFixed(2)}–${step.end_s.toFixed(2)} s`
                            : "Not observed"}
                        </span>
                      </span>
                      <span className="text-xs font-medium tabular-nums">
                        {step ? formatSeconds(step.duration_s) : "—"}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </Card>
        </div>
      </div>

      <section aria-labelledby="keyframes-title" className="space-y-4">
        <SectionHeading
          detail="One figure per detected step. Select a figure to move the playhead there."
          id="keyframes-title"
          title="Key frames"
        />
        <ol className="bg-card grid grid-cols-2 border-t border-l sm:grid-cols-4">
          {shot.steps.map((step) => {
            const index = config.steps.indexOf(step.step);
            const color = config.colors[step.step] ?? "#888888";
            const target =
              step.step === "Release"
                ? step.start_frame
                : Math.floor((step.start_frame + step.end_frame) / 2);
            return (
              <li className="border-r border-b" key={step.step}>
                <button
                  className="group block w-full text-left"
                  onClick={() => seekRef.current?.(target)}
                  type="button"
                >
                  <span className="bg-plate-shade block overflow-hidden">
                    <img
                      alt={`${step.step} key frame`}
                      className="aspect-[4/3] w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03]"
                      height={540}
                      loading="lazy"
                      src={analysisFile(
                        demo,
                        `thumbs/s${shot.shot}_${index}.jpg`
                      )}
                      width={720}
                    />
                  </span>
                  <span
                    aria-hidden="true"
                    className="block h-1"
                    style={{ background: color }}
                  />
                  <span className="flex items-center gap-2.5 p-2.5 text-sm">
                    <PhaseNumber color={color} index={index} />
                    <span className="min-w-0 flex-1 truncate font-semibold group-hover:underline">
                      {step.step}
                    </span>
                    <span className="text-muted-foreground text-xs tabular-nums">
                      {(target / report.fps).toFixed(2)} s
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </section>

      <SignalCharts
        demo={demo}
        frame={frame}
        onSeek={(next) => seekRef.current?.(next)}
        shot={shot}
        signals={signals}
      />

      <ClockViews demo={demo} />

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Card aria-labelledby="phase-table-title">
          <CardHeader>
            <CardTitle id="phase-table-title" meta={`Shot ${shot.shot}`}>
              Phase table
            </CardTitle>
          </CardHeader>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[36rem] text-left text-sm">
              <caption className="sr-only">
                Start time, frame, duration and confidence for each shot step
              </caption>
              <thead className="text-muted-foreground">
                <tr className="caption border-b">
                  <th className="px-4 py-2 font-semibold" scope="col">
                    Step
                  </th>
                  <th className="px-2 py-2 font-semibold" scope="col">
                    Phase
                  </th>
                  <th
                    className="px-2 py-2 text-right font-semibold"
                    scope="col"
                  >
                    Start
                  </th>
                  <th
                    className="px-2 py-2 text-right font-semibold"
                    scope="col"
                  >
                    Frame
                  </th>
                  <th
                    className="px-2 py-2 text-right font-semibold"
                    scope="col"
                  >
                    Duration
                  </th>
                  <th className="px-4 py-2 font-semibold" scope="col">
                    Confidence
                  </th>
                </tr>
              </thead>
              <tbody>
                {config.steps.map((name, index) => {
                  const step = observed.get(name);
                  return (
                    <tr
                      className="hover:bg-muted/60 border-b last:border-0"
                      key={name}
                    >
                      <th className="px-4 py-2 font-medium" scope="row">
                        <span className="flex items-center gap-2.5">
                          <PhaseNumber
                            className="size-5 text-[0.625rem]"
                            color={config.colors[name] ?? "#888888"}
                            index={index}
                            muted={!step}
                          />
                          {name}
                        </span>
                      </th>
                      <td className="text-muted-foreground px-2">
                        {step?.macro ?? "—"}
                      </td>
                      <td className="px-2 text-right tabular-nums">
                        {step ? formatSeconds(step.start_s) : "—"}
                      </td>
                      <td className="px-2 text-right tabular-nums">
                        {step?.start_frame ?? "—"}
                      </td>
                      <td className="px-2 text-right tabular-nums">
                        {step ? (
                          formatSeconds(step.duration_s)
                        ) : (
                          <span className="text-muted-foreground">
                            Not observed
                          </span>
                        )}
                      </td>
                      <td className="px-4">
                        <ConfidenceMark level={shot.confidence[name]} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap gap-2 border-t p-4">
            <DownloadLink href={analysisFile(demo, "frames.csv")}>
              Frames CSV
            </DownloadLink>
            <DownloadLink href={analysisFile(demo, "phases.json")}>
              Phases JSON
            </DownloadLink>
            <DownloadLink href={analysisFile(demo, "labeled.mp4")}>
              Annotated video
            </DownloadLink>
            <DownloadLink href={analysisFile(demo, "timeline.png")}>
              Timeline image
            </DownloadLink>
          </div>
        </Card>
        <Card aria-labelledby="notes-title">
          <CardHeader>
            <CardTitle id="notes-title" meta="How each boundary was found">
              Boundary notes
            </CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="divide-y text-sm">
              {Object.entries(shot.notes).map(([name, note]) => (
                <div className="py-3 first:pt-0 last:pb-0" key={name}>
                  <dt className="font-semibold capitalize">
                    {name.replaceAll("_", " ")}
                  </dt>
                  <dd className="text-muted-foreground mt-0.5 max-w-[70ch]">
                    {note}
                  </dd>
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

const readAnalysisState = async (id: string) => {
  const detail = await getLiveAnalysis(id);
  const message =
    detail.status === "error"
      ? (detail.error ?? "Analysis failed.")
      : `${detail.stage} · ${Math.round(detail.progress * 100)}%`;
  if (detail.status === "done") {
    return { message, detail, complete: await loadLiveAnalysis(id) };
  }
  return { message, detail, complete: null };
};

type Progress = Awaited<ReturnType<typeof readAnalysisState>>["detail"];

const ProgressPlate = ({
  progress,
  status,
}: {
  progress: Progress | null;
  status: string;
}) => {
  const percent = Math.round((progress?.progress ?? 0) * 100);
  const failed = progress?.status === "error";
  let stamp = <StatusStamp status="queued">Loading</StatusStamp>;
  if (failed) {
    stamp = <StatusStamp status="error">Failed</StatusStamp>;
  } else if (progress?.status === "running") {
    stamp = <StatusStamp status="running">Analysing {percent}%</StatusStamp>;
  } else if (progress?.status === "queued") {
    stamp = <StatusStamp status="queued">Queued</StatusStamp>;
  }
  return (
    <div className="mx-auto max-w-2xl space-y-8 py-6">
      <PageHeading back={<BackLink />} title={progress?.name ?? "Analysis"} />
      <Card>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            {stamp}
            <span className="text-muted-foreground text-sm tabular-nums">
              {failed ? "" : `${percent}%`}
            </span>
          </div>
          <Meter
            className="h-2"
            color={failed ? "var(--destructive)" : "var(--accent)"}
            label="Analysis progress"
            value={failed ? 100 : percent}
          />
          <p
            aria-live="polite"
            className={
              failed
                ? "text-destructive text-sm"
                : "text-muted-foreground text-sm"
            }
          >
            {status}
          </p>
          {!failed && (
            <p className="text-muted-foreground border-t pt-4 text-sm">
              Pose, hand motion and phase detection run on this computer. This
              page opens the results as soon as the shot cycle is ready; you can
              go back to the library meanwhile.
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
};

const AnalysisPage = () => {
  const { analysisId } = Route.useParams();
  const sample = Route.useLoaderData();
  const [data, setData] = useState<{
    demo: Awaited<ReturnType<typeof loadDemo>>;
    signals: Awaited<ReturnType<typeof loadSignals>>;
  } | null>(sample);
  const [status, setStatus] = useState("Loading analysis…");
  const [progress, setProgress] = useState<Progress | null>(null);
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
        setProgress(result.detail);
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
    }, POLL_MS);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [analysisId, sample, data]);
  if (!data) {
    return <ProgressPlate progress={progress} status={status} />;
  }
  if (data.demo.analysis.report.shots.length === 0) {
    return (
      <div className="mx-auto max-w-2xl space-y-6 py-6">
        <PageHeading back={<BackLink />} title={data.demo.analysis.name} />
        <div className="border border-dashed p-6">
          <p className="font-semibold">No complete shot found</p>
          <p className="text-muted-foreground mt-1 text-sm">
            {data.demo.analysis.report.warning ??
              "The engine could not find a full draw and release in this recording."}
          </p>
        </div>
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
