import { ArrowRightIcon } from "@phosphor-icons/react/ArrowRight";
import { TrashIcon } from "@phosphor-icons/react/Trash";
import { UploadSimpleIcon } from "@phosphor-icons/react/UploadSimple";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Button, buttonVariants } from "@workspace/ui/components/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card";
import { useEffect, useState } from "react";

import {
  fieldClass,
  labelClass,
  PageHeading,
  PhaseNumber,
  SectionHeading,
  StatusStamp,
} from "@/components/plate";
import type { AnalysisSummary, Demo } from "@/lib/demo";
import {
  deleteAnalysis,
  demoFile,
  formatSeconds,
  hasBundledSample,
  listLiveAnalyses,
  loadDemo,
  uploadAnalysis,
} from "@/lib/demo";

const POLL_MS = 2500;
const UPLOAD_BATCH = 2;

const HAND_LABEL = { R: "Right handed", L: "Left handed" } as const;

const handLabel = (hand: "R" | "L" | undefined) =>
  hand ? HAND_LABEL[hand] : undefined;

const SamplePlate = ({ demo }: { demo: Demo }) => {
  const { analysis, config } = demo;
  const { 0: shot } = analysis.report.shots;
  const observed = new Map(shot?.steps.map((step) => [step.step, step]));
  return (
    <Card aria-labelledby="sample-title">
      <CardHeader className="items-center">
        <div className="min-w-0">
          <CardTitle
            className="text-lg"
            id="sample-title"
            meta={[
              "Sample analysis",
              `${formatSeconds(analysis.duration_s, 1)} clip`,
              `${formatSeconds(analysis.hold_s, 2)} aiming hold`,
              handLabel(analysis.draw_hand),
            ]
              .filter(Boolean)
              .join(" · ")}
          >
            {analysis.name}
          </CardTitle>
        </div>
        <Link
          className={buttonVariants({ size: "sm" })}
          params={{ analysisId: analysis.id }}
          to="/analyses/$analysisId"
        >
          Open analysis
          <ArrowRightIcon aria-hidden="true" />
        </Link>
      </CardHeader>
      <ol className="grid grid-cols-2 gap-px bg-[var(--border)] sm:grid-cols-4 xl:grid-cols-8">
        {config.steps.map((name, index) => {
          const step = observed.get(name);
          const color = config.colors[name] ?? "#888888";
          return (
            <li className="bg-card flex flex-col" key={name}>
              {step ? (
                <img
                  alt={`Figure ${index + 1}, ${name}`}
                  className="bg-plate-shade aspect-[4/3] w-full object-cover"
                  height={540}
                  loading="lazy"
                  src={demoFile(`thumbs/s${shot?.shot ?? 1}_${index}.jpg`)}
                  width={720}
                />
              ) : (
                <div className="text-muted-foreground grid aspect-[4/3] place-items-center border-b border-dashed text-xs">
                  Not observed
                </div>
              )}
              <span
                aria-hidden="true"
                className="h-1 w-full"
                style={{ background: step ? color : "transparent" }}
              />
              <div className="flex items-start gap-2 p-2.5">
                <PhaseNumber color={color} index={index} muted={!step} />
                <div className="min-w-0 leading-tight">
                  <p className="truncate text-[0.8125rem] font-semibold">
                    {name}
                  </p>
                  <p className="text-muted-foreground text-xs tabular-nums">
                    {step ? formatSeconds(step.duration_s) : "—"}
                  </p>
                </div>
              </div>
            </li>
          );
        })}
      </ol>
    </Card>
  );
};

const SavedRow = ({
  item,
  confirming,
  onAskDelete,
  onCancel,
  onDelete,
}: {
  item: AnalysisSummary;
  confirming: boolean;
  onAskDelete: () => void;
  onCancel: () => void;
  onDelete: () => void;
}) => {
  const percent = Math.round(item.progress * 100);
  const created = new Date(item.created);
  const details = [
    item.status === "done" &&
      `${item.shots ?? 0} shot${item.shots === 1 ? "" : "s"}`,
    item.status === "done" && formatSeconds(item.duration_s, 1),
    item.status === "done" &&
      item.hold_s !== undefined &&
      `${formatSeconds(item.hold_s)} hold`,
    handLabel(item.draw_hand),
    Number.isNaN(created.getTime()) ? undefined : created.toLocaleDateString(),
  ].filter(Boolean);

  let stamp = <StatusStamp status="done">Ready</StatusStamp>;
  if (item.status === "queued") {
    stamp = <StatusStamp status="queued">Queued</StatusStamp>;
  } else if (item.status === "running") {
    stamp = <StatusStamp status="running">Analysing {percent}%</StatusStamp>;
  } else if (item.status === "error") {
    stamp = <StatusStamp status="error">Failed</StatusStamp>;
  }

  return (
    <li className="bg-card relative grid gap-x-4 gap-y-2 px-4 py-3.5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h3 className="truncate font-semibold">
            <Link
              className="hover:underline"
              params={{ analysisId: item.id }}
              to="/analyses/$analysisId"
            >
              {item.name}
            </Link>
          </h3>
          {stamp}
        </div>
        <p className="text-muted-foreground mt-1 text-sm tabular-nums">
          {item.status === "running" || item.status === "queued"
            ? item.stage
            : details.join(" · ")}
          {item.status === "error" && item.error ? (
            <span className="text-destructive block">{item.error}</span>
          ) : null}
        </p>
      </div>
      <div className="flex items-center gap-1.5">
        {confirming ? (
          <>
            <span className="text-sm font-medium">Delete for good?</span>
            <Button
              onClick={onDelete}
              size="sm"
              type="button"
              variant="destructive"
            >
              Delete
            </Button>
            <Button onClick={onCancel} size="sm" type="button" variant="ghost">
              Keep
            </Button>
          </>
        ) : (
          <>
            <Link
              className={buttonVariants({ variant: "outline", size: "sm" })}
              params={{ analysisId: item.id }}
              to="/analyses/$analysisId"
            >
              {item.status === "done" ? "Open" : "View progress"}
            </Link>
            <Button
              aria-label={`Delete ${item.name}`}
              disabled={item.status === "running"}
              onClick={onAskDelete}
              size="icon-sm"
              type="button"
              variant="ghost"
            >
              <TrashIcon aria-hidden="true" />
            </Button>
          </>
        )}
      </div>
      {item.status === "running" && (
        <span
          aria-hidden="true"
          className="bg-accent absolute bottom-0 left-0 h-0.5 transition-[width] duration-500 ease-out"
          style={{ width: `${percent}%` }}
        />
      )}
    </li>
  );
};

const Library = () => {
  const { demo, sampleAvailable } = Route.useLoaderData();
  const navigate = useNavigate();
  const [live, setLive] = useState<AnalysisSummary[]>([]);
  const [available, setAvailable] = useState(false);
  const [checked, setChecked] = useState(false);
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
      } finally {
        if (active) {
          setChecked(true);
        }
      }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), POLL_MS);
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
        const batch = files.slice(start, start + UPLOAD_BATCH);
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
        await uploadBatch(start + UPLOAD_BATCH);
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

  const working = live.filter(
    (item) => item.status === "running" || item.status === "queued"
  ).length;
  let headingMeta = "Checking the analysis engine…";
  if (checked && available) {
    headingMeta = `${live.length} saved ${live.length === 1 ? "analysis" : "analyses"}${working > 0 ? ` · ${working} in progress` : ""}`;
  } else if (checked) {
    headingMeta =
      "Browser preview · the analysis engine runs in the desktop app";
  }

  let savedBody: React.ReactNode = (
    <ul aria-busy="true" className="grid gap-px border bg-[var(--border)]">
      {[0, 1, 2].map((row) => (
        <li className="bg-card h-[4.25rem] px-4 py-3.5" key={row}>
          <span className="bg-muted block h-4 w-40 animate-pulse motion-reduce:animate-none" />
          <span className="bg-muted mt-2 block h-3 w-64 animate-pulse motion-reduce:animate-none" />
        </li>
      ))}
    </ul>
  );
  if (checked && live.length > 0) {
    savedBody = (
      <ul className="grid gap-px border bg-[var(--border)]">
        {live.map((item) => (
          <SavedRow
            confirming={deleteId === item.id}
            item={item}
            key={item.id}
            onAskDelete={() => setDeleteId(item.id)}
            onCancel={() => setDeleteId(null)}
            onDelete={() => void remove(item.id)}
          />
        ))}
      </ul>
    );
  } else if (checked) {
    savedBody = (
      <div className="border border-dashed px-5 py-8">
        <p className="font-semibold">
          {available
            ? "No saved analyses yet"
            : "Saved analyses live in the desktop app"}
        </p>
        <p className="text-muted-foreground mt-1 max-w-[60ch] text-sm">
          {available
            ? "Add a four-camera recording with the form. It appears here while it is analysed, and opens once the shot cycle is detected."
            : "Open SSAIT Archery Analysis on Windows to upload recordings, keep results, and reanalyse them. The sample shot above works here."}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-10">
      <PageHeading meta={headingMeta} title="Shot-cycle library" />

      {sampleAvailable && <SamplePlate demo={demo} />}

      <div className="grid items-start gap-x-8 gap-y-10 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <section aria-labelledby="saved-heading" className="space-y-4">
          <SectionHeading id="saved-heading" title="Saved analyses" />
          {savedBody}
        </section>

        <Card aria-labelledby="upload-heading" className="lg:sticky lg:top-6">
          <CardHeader>
            <CardTitle id="upload-heading">Analyse recordings</CardTitle>
          </CardHeader>
          <CardContent>
            <form
              className="space-y-4"
              onSubmit={(event) => void upload(event)}
            >
              <div>
                <label className={labelClass} htmlFor="upload-file">
                  Four-camera recording
                </label>
                <input
                  accept=".mp4,.mov,.avi,.mkv,.m4v"
                  className="border-input bg-muted/60 hover:border-rule-strong/60 focus-visible:outline-ring file:bg-primary file:text-primary-foreground block w-full cursor-pointer border border-dashed px-3 py-3 text-sm transition-colors file:mr-3 file:cursor-pointer file:border-0 file:px-3 file:py-1.5 file:text-sm file:font-semibold focus-visible:outline-2 focus-visible:outline-offset-1"
                  id="upload-file"
                  multiple
                  name="file"
                  onChange={(event) =>
                    setSelectedCount(event.currentTarget.files?.length ?? 0)
                  }
                  required
                  type="file"
                />
                <p className="text-muted-foreground mt-1.5 text-xs">
                  MP4, MOV, AVI, MKV or M4V. Select several to queue them; two
                  analyse at a time.
                </p>
              </div>
              <div>
                <label className={labelClass} htmlFor="upload-name">
                  Recording name
                </label>
                <input
                  className={fieldClass}
                  disabled={selectedCount > 1}
                  id="upload-name"
                  name="name"
                  placeholder={
                    selectedCount > 1
                      ? "Uses each file name"
                      : "e.g. Aryan, 70 m, end 3"
                  }
                  type="text"
                />
              </div>
              <div>
                <label className={labelClass} htmlFor="upload-hand">
                  Draw hand
                </label>
                <select
                  className={fieldClass}
                  id="upload-hand"
                  name="draw_hand"
                >
                  <option value="">Detect automatically</option>
                  <option value="R">Right</option>
                  <option value="L">Left</option>
                </select>
              </div>
              <Button
                className="w-full"
                disabled={!available || uploading}
                size="lg"
                type="submit"
              >
                <UploadSimpleIcon aria-hidden="true" />
                {uploadLabel}
              </Button>
              {checked && !available && (
                <p className="text-muted-foreground text-sm">
                  Uploading needs the desktop app, where the analysis engine
                  runs.
                </p>
              )}
            </form>
            <div aria-live="polite">
              {Boolean(error) && (
                <p className="text-destructive mt-3 text-sm">{error}</p>
              )}
              {uploaded && <p className="mt-3 text-sm">{uploaded}</p>}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
};

export const Route = createFileRoute("/")({
  loader: async () => ({
    demo: await loadDemo(),
    sampleAvailable: await hasBundledSample(),
  }),
  component: Library,
});
