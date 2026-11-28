import { Button, buttonVariants } from "@workspace/ui/components/button";
import { Card, CardContent } from "@workspace/ui/components/card";
import { useEffect, useRef, useState } from "react";

import type { ClockParam, Demo } from "@/lib/demo";
import { analysisFile } from "@/lib/demo";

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

  return (
    <section aria-labelledby="clock-heading" className="space-y-4">
      <div>
        <p className="text-primary text-xs font-semibold">REFERENCE VIEWS</p>
        <h2 className="mt-1 font-serif text-3xl" id="clock-heading">
          Kinovea clock views
        </h2>
        <p className="text-muted-foreground mt-1 text-sm">
          Camera specific reference geometry from the SSAIT shot cycle guide.
        </p>
      </div>
      <Card>
        <CardContent className="grid items-center gap-6 md:grid-cols-[13rem_minmax(0,1fr)]">
          <fieldset className="border-border bg-muted/40 relative mx-auto size-48 rounded-full border">
            <legend className="sr-only">
              Camera positions around the archer
            </legend>
            <div className="border-border absolute inset-6 rounded-full border border-dashed" />
            <span className="text-primary absolute top-3 right-5 text-[10px] font-semibold uppercase">
              Target
            </span>
            <span className="bg-primary/10 text-primary absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full px-3 py-1 text-xs font-medium">
              Archer
            </span>
            {clocks.map((clock) => {
              const position = {
                3: "right-0 top-1/2 -translate-y-1/2 translate-x-1/3",
                6: "bottom-0 left-1/2 -translate-x-1/2 translate-y-1/3",
                9: "left-0 top-1/2 -translate-x-1/3 -translate-y-1/2",
                12: "top-0 left-1/2 -translate-x-1/2 -translate-y-1/3",
              }[clock.clock as 3 | 6 | 9 | 12];
              return (
                <button
                  aria-label={`${clock.label}: ${clock.view}`}
                  aria-pressed={clock.clock === selected}
                  className={`absolute grid size-10 place-items-center rounded-full border text-sm font-semibold shadow-sm ${position} ${clock.clock === selected ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-primary"}`}
                  key={clock.clock}
                  onClick={() => setSelected(clock.clock)}
                  type="button"
                >
                  {clock.clock}
                </button>
              );
            })}
          </fieldset>
          <div className="space-y-5">
            <fieldset className="flex flex-wrap gap-2">
              <legend className="sr-only">Camera clock position</legend>
              {clocks.map((clock) => (
                <Button
                  aria-pressed={clock.clock === selected}
                  key={clock.clock}
                  onClick={() => setSelected(clock.clock)}
                  size="sm"
                  type="button"
                  variant={clock.clock === selected ? "default" : "outline"}
                >
                  {clock.label}
                </Button>
              ))}
            </fieldset>
            <div className="border-border flex flex-wrap items-end justify-between gap-3 border-t pt-4">
              <div>
                <h3 className="font-semibold">{active.view}</h3>
                <p className="text-muted-foreground mt-1 text-sm">
                  {active.tile ? `Camera ${active.tile}` : "No camera"} ·{" "}
                  {active.params.length} parameters
                </p>
                <p className="text-muted-foreground mt-1 text-xs">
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
                  Download this clock · ZIP
                </a>
              )}
            </div>
            {Object.entries(cameraNotes).length > 0 && (
              <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
                {Object.entries(cameraNotes).map(([camera, note]) => (
                  <p key={camera}>
                    {camera}: {note}
                  </p>
                ))}
              </div>
            )}
          </div>
        </CardContent>
      </Card>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {active.params.map((param) => (
          <Card className="overflow-hidden" key={`${param.id}-${param.shot}`}>
            {param.files ? (
              <button
                aria-label={`Enlarge ${param.id}: ${param.name}`}
                className="block w-full bg-slate-900"
                onClick={() => setZoom(param)}
                type="button"
              >
                <img
                  alt={`${param.id}: ${param.name}`}
                  className="aspect-[12/11] w-full object-cover"
                  height={1320}
                  loading="lazy"
                  src={analysisFile(demo, param.files.preview)}
                  width={1440}
                />
              </button>
            ) : (
              <div className="bg-muted text-muted-foreground grid aspect-[12/11] place-items-center text-sm">
                {param.status === "no_camera"
                  ? "No camera at this position"
                  : "Image unavailable"}
              </div>
            )}
            <CardContent className="space-y-3">
              <div>
                <span className="bg-primary/10 text-primary rounded px-2 py-1 text-xs font-semibold">
                  {param.id}
                </span>
                <h4 className="mt-2 leading-snug font-semibold">
                  {param.name}
                </h4>
                <p className="text-muted-foreground mt-1 text-xs">
                  {param.phase} ·{" "}
                  {param.frame === undefined
                    ? "No frame"
                    : `frame ${param.frame}${param.time_s === undefined ? "" : ` · ${param.time_s.toFixed(2)} s`}`}
                </p>
              </div>
              <p className="text-muted-foreground text-sm">{param.what}</p>
              {param.notes?.map((note) => (
                <p
                  className="rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-900"
                  key={note}
                >
                  {note}
                </p>
              ))}
              {param.files ? (
                <div className="flex gap-2 pt-1">
                  <a
                    className={buttonVariants({
                      variant: "outline",
                      size: "sm",
                    })}
                    download
                    href={analysisFile(demo, param.files.png)}
                  >
                    PNG
                  </a>
                  <a
                    className={buttonVariants({
                      variant: "outline",
                      size: "sm",
                    })}
                    download
                    href={analysisFile(demo, param.files.tif)}
                  >
                    TIFF
                  </a>
                </div>
              ) : null}
            </CardContent>
          </Card>
        ))}
      </div>
      <dialog
        aria-label={zoom ? `${zoom.id}: ${zoom.name}` : "Clock image"}
        className="bg-card text-foreground m-auto max-h-[92vh] max-w-[92vw] rounded-lg p-4 shadow-2xl backdrop:bg-slate-950/85"
        onClose={() => setZoom(null)}
        ref={dialog}
      >
        {zoom?.files ? (
          <div>
            <div className="mb-3 flex items-center justify-between gap-4">
              <h3 className="font-semibold">
                {zoom.id} · {zoom.name}
              </h3>
              <Button
                onClick={() => dialog.current?.close()}
                size="sm"
                type="button"
                variant="outline"
              >
                Close
              </Button>
            </div>
            <img
              alt={`${zoom.id}: ${zoom.name} full size`}
              className="mx-auto max-h-[78vh] max-w-full object-contain"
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
