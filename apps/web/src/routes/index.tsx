import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Button, buttonVariants } from "@workspace/ui/components/button";
import { Card, CardContent, CardHeader } from "@workspace/ui/components/card";
import { useEffect, useState } from "react";

import type { AnalysisSummary } from "@/lib/demo";
import {
  deleteAnalysis,
  demoFile,
  formatSeconds,
  hasBundledSample,
  listLiveAnalyses,
  loadDemo,
  uploadAnalysis,
} from "@/lib/demo";

const Library = () => {
  const { analysis, config, sampleAvailable } = Route.useLoaderData();
  const { 0: shot } = analysis.report.shots;
  const navigate = useNavigate();
  const [live, setLive] = useState<AnalysisSummary[]>([]);
  const [available, setAvailable] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploaded, setUploaded] = useState<string | null>(null);
  const [selectedCount, setSelectedCount] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    const refresh = async () => {
      try {
        const results = await listLiveAnalyses();
        if (active) {
          setLive(results);
          setAvailable(true);
        }
      } catch {
        if (active) {
          setAvailable(false);
        }
      }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 2500);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);
  const upload = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    setUploading(true);
    setError(null);
    setUploaded(null);
    try {
      const form = new FormData(formElement);
      const files = form
        .getAll("file")
        .filter(
          (value): value is File => value instanceof File && value.size > 0
        );
      const name = String(form.get("name") ?? "").trim();
      const drawHand = String(form.get("draw_hand") ?? "");
      const submitted: AnalysisSummary[] = [];
      const failures: string[] = [];
      const uploadBatch = async (start: number): Promise<void> => {
        if (start >= files.length) {
          return;
        }
        const batch = files.slice(start, start + 2);
        const results = await Promise.allSettled(
          batch.map((file) => {
            const uploadForm = new FormData();
            uploadForm.set("file", file);
            uploadForm.set("name", files.length === 1 ? name : "");
            uploadForm.set("draw_hand", drawHand);
            return uploadAnalysis(uploadForm);
          })
        );
        for (const [offset, result] of results.entries()) {
          if (result.status === "fulfilled") {
            submitted.push(result.value);
          } else {
            failures.push(
              `${batch[offset]?.name ?? "Recording"}: ${result.reason instanceof Error ? result.reason.message : "Upload failed"}`
            );
          }
        }
        await uploadBatch(start + 2);
      };
      await uploadBatch(0);
      if (failures.length > 0) {
        setError(failures.join(" "));
      }
      if (submitted.length === 1 && files.length === 1) {
        await navigate({
          to: "/analyses/$analysisId",
          params: { analysisId: submitted[0].id },
        });
      } else if (submitted.length > 0) {
        setLive(await listLiveAnalyses());
        setUploaded(
          `${submitted.length} recording${submitted.length === 1 ? "" : "s"} added to the analysis queue.`
        );
        formElement.reset();
        setSelectedCount(0);
      }
    } catch (error_) {
      setError(error_ instanceof Error ? error_.message : "Upload failed.");
    } finally {
      setUploading(false);
    }
  };
  const remove = async (id: string) => {
    try {
      await deleteAnalysis(id);
      setLive((current) => current.filter((item) => item.id !== id));
      setDeleteId(null);
    } catch (error_) {
      setError(error_ instanceof Error ? error_.message : "Delete failed.");
    }
  };

  let uploadLabel = "Upload and analyse";
  if (uploading) {
    uploadLabel = "Uploading…";
  } else if (selectedCount > 1) {
    uploadLabel = `Upload ${selectedCount} recordings`;
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-5">
        <div>
          <p className="text-primary mb-2 text-sm font-semibold">
            ARCHERY / ANALYSIS LIBRARY
          </p>
          <h1 className="font-serif text-4xl tracking-tight sm:text-5xl">
            Understand every shot.
          </h1>
          <p className="text-muted-foreground mt-3 max-w-2xl">
            Review the eight steps of a recurve shot with synchronized video,
            phase timing, body signals, and camera specific reference views.
          </p>
        </div>
        <span className="border-border bg-card text-muted-foreground rounded-md border px-3 py-2 text-sm">
          Saved analyses and sample
        </span>
      </div>

      {sampleAvailable && (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1.5fr)_minmax(19rem,0.7fr)]">
          <Card className="overflow-hidden">
            <div className="relative aspect-[16/7] bg-slate-900">
              <img
                alt="Aryan at full draw in a four camera recording"
                className="size-full object-cover"
                height={540}
                src={demoFile(analysis.thumb)}
                width={720}
              />
              <span className="absolute bottom-4 left-4 rounded-full bg-slate-950/85 px-3 py-1 text-xs font-medium text-white">
                Completed analysis · bundled demo
              </span>
            </div>
            <CardContent className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="text-muted-foreground text-sm">
                  Featured recording
                </p>
                <h2 className="mt-1 font-serif text-3xl">{analysis.name}</h2>
                <p className="text-muted-foreground mt-2 text-sm">
                  {formatSeconds(analysis.duration_s, 1)} clip ·{" "}
                  {analysis.shots} shot · {formatSeconds(analysis.hold_s, 1)}{" "}
                  aiming · {analysis.draw_hand === "R" ? "Right" : "Left"}{" "}
                  handed
                </p>
                <p className="text-muted-foreground mt-1 text-xs">
                  Saved {new Date(analysis.created).toLocaleDateString()}
                </p>
              </div>
              <Link
                className={buttonVariants({ variant: "default" })}
                params={{ analysisId: analysis.id }}
                to="/analyses/$analysisId"
              >
                Open analysis <span aria-hidden="true">↗</span>
              </Link>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div>
                <p className="text-primary text-xs font-semibold">SHOT MODEL</p>
                <h2 className="mt-1 font-serif text-2xl">
                  Eight steps, four phases
                </h2>
              </div>
            </CardHeader>
            <CardContent>
              <ol className="space-y-3">
                {config.steps.map((step, index) => {
                  const found = shot.steps.find((item) => item.step === step);
                  return (
                    <li className="flex items-center gap-3 text-sm" key={step}>
                      <span
                        className="grid size-7 shrink-0 place-items-center rounded-md text-xs font-semibold text-white"
                        style={{ background: config.colors[step] }}
                      >
                        {index + 1}
                      </span>
                      <span>{step}</span>
                      <span className="text-muted-foreground ml-auto text-xs tabular-nums">
                        {found
                          ? formatSeconds(found.duration_s)
                          : "Not observed"}
                      </span>
                    </li>
                  );
                })}
              </ol>
            </CardContent>
          </Card>
        </div>
      )}

      <Card>
        <CardHeader>
          <h2 className="font-serif text-2xl">Analyse a recording</h2>
        </CardHeader>
        <CardContent>
          <form
            className="grid gap-4 sm:grid-cols-2"
            onSubmit={(event) => void upload(event)}
          >
            <label className="text-sm font-medium">
              Recording name{" "}
              {selectedCount > 1 && "(used for one recording only)"}
              <input
                className="border-input bg-background mt-2 w-full rounded-md border px-3 py-2"
                name="name"
                type="text"
              />
            </label>
            <label className="text-sm font-medium">
              Draw hand
              <select
                className="border-input bg-background mt-2 w-full rounded-md border px-3 py-2"
                name="draw_hand"
              >
                <option value="">Detect automatically</option>
                <option value="R">Right</option>
                <option value="L">Left</option>
              </select>
            </label>
            <label className="text-sm font-medium sm:col-span-2">
              Four camera recording
              <input
                accept=".mp4,.mov,.avi,.mkv,.m4v"
                className="border-input bg-background mt-2 w-full rounded-md border px-3 py-2"
                name="file"
                multiple
                onChange={(event) =>
                  setSelectedCount(event.currentTarget.files?.length ?? 0)
                }
                required
                type="file"
              />
            </label>
            <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
              <Button disabled={!available || uploading} type="submit">
                {uploadLabel}
              </Button>
              {!available && (
                <span className="text-muted-foreground text-sm">
                  Analysis engine is available in the desktop app.
                </span>
              )}
            </div>
          </form>
          {Boolean(error) && (
            <p aria-live="polite" className="text-destructive mt-3 text-sm">
              {error}
            </p>
          )}
          {uploaded && (
            <p
              aria-live="polite"
              className="text-muted-foreground mt-3 text-sm"
            >
              {uploaded}
            </p>
          )}
        </CardContent>
      </Card>
      {live.length > 0 && (
        <section aria-labelledby="saved-heading" className="space-y-4">
          <h2 className="font-serif text-3xl" id="saved-heading">
            Saved analyses
          </h2>
          <ul className="grid gap-3 md:grid-cols-2">
            {live.map((item) => (
              <li
                className="border-border bg-card flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4"
                key={item.id}
              >
                <div>
                  <h3 className="font-semibold">{item.name}</h3>
                  <p className="text-muted-foreground mt-1 text-sm">
                    {item.status === "done"
                      ? `${item.shots ?? 0} shot(s) · ${formatSeconds(item.duration_s, 1)}`
                      : `${item.stage} · ${Math.round(item.progress * 100)}%`}
                  </p>
                </div>
                <div className="flex gap-2">
                  <Link
                    className={buttonVariants({
                      variant: "outline",
                      size: "sm",
                    })}
                    params={{ analysisId: item.id }}
                    to="/analyses/$analysisId"
                  >
                    {item.status === "done" ? "Open" : "View progress"}
                  </Link>
                  <Button
                    disabled={item.status === "running"}
                    onClick={() =>
                      deleteId === item.id
                        ? void remove(item.id)
                        : setDeleteId(item.id)
                    }
                    size="sm"
                    type="button"
                    variant="ghost"
                  >
                    {deleteId === item.id ? "Confirm delete" : "Delete"}
                  </Button>
                  {deleteId === item.id && (
                    <Button
                      onClick={() => setDeleteId(null)}
                      size="sm"
                      type="button"
                      variant="ghost"
                    >
                      Cancel
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
};

export const Route = createFileRoute("/")({
  loader: async () => ({
    ...(await loadDemo()),
    sampleAvailable: await hasBundledSample(),
  }),
  component: Library,
});
