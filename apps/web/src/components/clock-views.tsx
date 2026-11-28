import { DownloadSimpleIcon } from "@phosphor-icons/react/DownloadSimple";
import { MagnifyingGlassPlusIcon } from "@phosphor-icons/react/MagnifyingGlassPlus";
import { XIcon } from "@phosphor-icons/react/X";
import { Button, buttonVariants } from "@workspace/ui/components/button";
import { useEffect, useRef, useState } from "react";

import { SectionHeading } from "@/components/plate";
import type { ClockParam, Demo } from "@/lib/demo";
import { analysisFile } from "@/lib/demo";

const DIAL_POSITION: Record<number, string> = {
  3: "right-0 top-1/2 -translate-y-1/2 translate-x-1/2",
  6: "bottom-0 left-1/2 -translate-x-1/2 translate-y-1/2",
  9: "left-0 top-1/2 -translate-x-1/2 -translate-y-1/2",
  12: "top-0 left-1/2 -translate-x-1/2 -translate-y-1/2",
};

const describeFrame = (param: ClockParam) => {
  if (param.frame === undefined) {
    return "No frame";
  }
  const time =
    param.time_s === undefined ? "" : ` · ${param.time_s.toFixed(2)} s`;
  return `Frame ${param.frame}${time}`;
};

const ParamFigure = ({
  demo,
  param,
  onZoom,
}: {
  demo: Demo;
  param: ClockParam;
  onZoom: () => void;
}) => (
  <article className="flex flex-col border-r border-b">
    {param.files ? (
      <button
        aria-label={`Enlarge ${param.id}: ${param.name}`}
        className="group bg-plate-shade relative block w-full overflow-hidden"
        onClick={onZoom}
        type="button"
      >
        <img
          alt={`${param.id}: ${param.name}`}
          className="aspect-[12/11] w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.02]"
          height={1320}
          loading="lazy"
          src={analysisFile(demo, param.files.preview)}
          width={1440}
        />
        <span className="bg-card/90 text-foreground absolute right-2 bottom-2 grid size-8 place-items-center opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
          <MagnifyingGlassPlusIcon aria-hidden="true" className="size-4" />
        </span>
      </button>
    ) : (
      <div className="text-muted-foreground grid aspect-[12/11] place-items-center border-b border-dashed px-6 text-center text-sm">
        {param.status === "no_camera"
          ? "No camera at this clock position"
          : "Image could not be produced"}
      </div>
    )}
    <div className="flex flex-1 flex-col gap-2 p-4">
      <div className="flex items-baseline gap-2">
        <span className="bg-primary text-primary-foreground px-1.5 py-0.5 text-xs font-bold tabular-nums">
          {param.id}
        </span>
        <span className="text-muted-foreground text-xs tabular-nums">
          {param.phase} · {describeFrame(param)}
        </span>
      </div>
      <h4 className="leading-snug font-semibold">{param.name}</h4>
      <p className="text-muted-foreground text-sm">{param.what}</p>
      {param.notes?.map((note) => (
        <p
          className="bg-warning text-warning-foreground px-3 py-2 text-xs"
          key={note}
        >
          {note}
        </p>
      ))}
      {param.files ? (
        <div className="mt-auto flex gap-2 pt-2">
          <a
            className={buttonVariants({ variant: "outline", size: "sm" })}
            download
            href={analysisFile(demo, param.files.png)}
          >
            <DownloadSimpleIcon aria-hidden="true" />
            PNG
          </a>
          <a
            className={buttonVariants({ variant: "outline", size: "sm" })}
            download
            href={analysisFile(demo, param.files.tif)}
          >
            <DownloadSimpleIcon aria-hidden="true" />
            TIFF
          </a>
        </div>
      ) : null}
    </div>
  </article>
);

export const ClockViews = ({ demo }: { demo: Demo }) => {
  const { clocks, camera_notes: cameraNotes } = demo.analysis.clock_views;
  const [selected, setSelected] = useState(clocks[0]?.clock ?? 3);
  const [zoom, setZoom] = useState<ClockParam | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const active = clocks.find((clock) => clock.clock === selected) ?? clocks[0];

  useEffect(() => {
    if (zoom) {
      dialog.current?.showModal();
    } else {
      dialog.current?.close();
    }
  }, [zoom]);

  if (!active) {
    return null;
  }

  const notes = Object.entries(cameraNotes);

  return (
    <section aria-labelledby="clock-heading" className="space-y-4">
      <SectionHeading
        detail="Camera specific reference geometry from the SSAIT Kinovea Shot-Cycle Parameter Guide."
        id="clock-heading"
        title="Kinovea clock views"
      />
      <div className="bg-card grid items-center gap-8 border p-5 md:grid-cols-[13rem_minmax(0,1fr)]">
        <fieldset className="relative mx-auto size-44">
          <legend className="sr-only">
            Camera positions around the archer
          </legend>
          <span
            aria-hidden="true"
            className="absolute inset-0 rounded-full border"
          />
          <span
            aria-hidden="true"
            className="absolute inset-7 rounded-full border border-dashed"
          />
          <span
            aria-hidden="true"
            className="bg-border absolute inset-x-0 top-1/2 h-px"
          />
          <span
            aria-hidden="true"
            className="bg-border absolute inset-y-0 left-1/2 w-px"
          />
          <span className="caption bg-card text-muted-foreground absolute top-1/2 left-1/2 -translate-1/2 px-1.5 py-0.5">
            Archer
          </span>
          {clocks.map((clock) => (
            <button
              aria-label={`${clock.label}: ${clock.view}`}
              aria-pressed={clock.clock === selected}
              className={`absolute grid size-10 place-items-center border text-sm font-bold tabular-nums transition-colors ${DIAL_POSITION[clock.clock] ?? ""} ${clock.clock === selected ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:border-rule-strong"}`}
              key={clock.clock}
              onClick={() => setSelected(clock.clock)}
              type="button"
            >
              {clock.clock}
            </button>
          ))}
        </fieldset>
        <div className="min-w-0 space-y-4">
          <fieldset className="flex flex-wrap border-b">
            <legend className="sr-only">Camera clock position</legend>
            {clocks.map((clock) => (
              <button
                aria-pressed={clock.clock === selected}
                className="text-muted-foreground hover:text-foreground aria-pressed:text-foreground aria-pressed:after:bg-accent relative px-3 py-2 text-sm font-medium transition-colors after:absolute after:inset-x-3 after:-bottom-px after:h-0.5"
                key={clock.clock}
                onClick={() => setSelected(clock.clock)}
                type="button"
              >
                {clock.label}
              </button>
            ))}
          </fieldset>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h3 className="text-lg font-semibold">{active.view}</h3>
              <p className="text-muted-foreground mt-0.5 text-sm tabular-nums">
                {active.tile ? `Camera ${active.tile}` : "No camera"} ·{" "}
                {active.params.length} parameter
                {active.params.length === 1 ? "" : "s"}:{" "}
                {active.params.map((param) => param.id).join(", ")}
              </p>
            </div>
            {Boolean(active.tile) && (
              <a
                className={buttonVariants({ variant: "outline", size: "sm" })}
                download
                href={analysisFile(
                  demo,
                  `clock_views/${String(active.clock).padStart(2, "0")}_oclock.zip`
                )}
              >
                <DownloadSimpleIcon aria-hidden="true" />
                All {active.clock} o’clock images · ZIP
              </a>
            )}
          </div>
          {notes.length > 0 && (
            <div className="bg-warning text-warning-foreground space-y-1 px-3 py-2.5 text-xs">
              {notes.map(([camera, note]) => (
                <p key={camera}>
                  <span className="font-semibold">{camera}:</span> {note}
                </p>
              ))}
            </div>
          )}
        </div>
      </div>
      <div className="bg-card grid border-t border-l md:grid-cols-2 xl:grid-cols-3">
        {active.params.map((param) => (
          <ParamFigure
            demo={demo}
            key={`${param.id}-${param.shot}`}
            onZoom={() => setZoom(param)}
            param={param}
          />
        ))}
      </div>
      <dialog
        aria-label={zoom ? `${zoom.id}: ${zoom.name}` : "Clock image"}
        className="bg-card text-foreground m-auto max-h-[94vh] max-w-[94vw] border p-0"
        onClose={() => setZoom(null)}
        ref={dialog}
      >
        {zoom?.files ? (
          <div>
            <div className="flex items-center justify-between gap-4 border-b px-4 py-2.5">
              <h3 className="font-semibold">
                <span className="tabular-nums">{zoom.id}</span> · {zoom.name}
              </h3>
              <Button
                aria-label="Close image"
                onClick={() => dialog.current?.close()}
                size="icon-sm"
                type="button"
                variant="ghost"
              >
                <XIcon aria-hidden="true" />
              </Button>
            </div>
            <img
              alt={`${zoom.id}: ${zoom.name} full size`}
              className="bg-plate-shade mx-auto max-h-[82vh] max-w-full object-contain"
              height={2640}
              src={analysisFile(demo, zoom.files.png)}
              width={2880}
            />
          </div>
        ) : null}
      </dialog>
    </section>
  );
};
