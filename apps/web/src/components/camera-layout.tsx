import { ArrowClockwiseIcon } from "@phosphor-icons/react/ArrowClockwise";
import { Button } from "@workspace/ui/components/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card";
import { useState } from "react";

import { fieldClass, labelClass } from "@/components/plate";
import type { Demo } from "@/lib/demo";
import { analysisFile, reanalyze } from "@/lib/demo";

const ROLES = ["front", "rear", "side", "overhead"] as const;

export const CameraLayout = ({ demo }: { demo: Demo }) => {
  const { analysis } = demo;
  const { views } = analysis.layout.rig;
  const editable = demo.source === "backend";
  const [roles, setRoles] = useState<Record<string, string>>(() =>
    Object.fromEntries(views.map((view) => [view.name, view.role]))
  );
  const [drawHand, setDrawHand] = useState(analysis.report.draw_hand);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const changed =
    drawHand !== analysis.report.draw_hand ||
    views.some((view) => roles[view.name] !== view.role);
  const runAgain = async () => {
    setBusy(true);
    setError(null);
    try {
      await reanalyze(analysis.id, roles, drawHand);
      window.location.reload();
    } catch (error_) {
      setError(error_ instanceof Error ? error_.message : "Reanalysis failed.");
      setBusy(false);
    }
  };

  return (
    <Card aria-labelledby="camera-heading">
      <CardHeader>
        <CardTitle
          id="camera-heading"
          meta="Dashed boxes mark the tracked archer in each view"
        >
          Camera layout
        </CardTitle>
      </CardHeader>
      <CardContent className="grid gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <div className="bg-plate-shade relative self-start overflow-hidden">
          <img
            alt="Four camera mosaic showing the detected archer in each view"
            className="w-full"
            height={864}
            src={analysisFile(demo, "preview.jpg")}
            width={1152}
          />
          <span
            aria-hidden="true"
            className="absolute inset-y-0 left-1/2 w-px bg-white/40"
          />
          <span
            aria-hidden="true"
            className="absolute inset-x-0 top-1/2 h-px bg-white/40"
          />
          {views.map((view) => {
            const [row, column] = view.origin;
            const [x0, y0, x1, y1] = view.roi;
            return (
              <div key={view.name}>
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute border-2 border-dashed border-[oklch(0.84_0.15_86)]"
                  style={{
                    left: `${(column + x0) * 50}%`,
                    top: `${(row + y0) * 50}%`,
                    width: `${(x1 - x0) * 50}%`,
                    height: `${(y1 - y0) * 50}%`,
                  }}
                />
                <span
                  className="caption absolute bg-[oklch(0.2_0.04_262/0.85)] px-2 py-1 text-white"
                  style={{ left: `${column * 50}%`, top: `${row * 50}%` }}
                >
                  {view.role}
                </span>
              </div>
            );
          })}
        </div>
        <div className="space-y-5">
          <p className="text-muted-foreground max-w-[60ch] text-sm">
            Camera roles decide which body signals feed each step boundary.
            {editable
              ? " Correct a role or the draw hand, then reanalyse. Saved pose and hand motion are reused."
              : " These roles were detected for the sample and cannot be changed here."}
          </p>
          <div className="overflow-x-auto border">
            <table className="w-full min-w-[22rem] text-left text-sm">
              <caption className="sr-only">
                Detected camera roles and tracking coverage
              </caption>
              <thead className="text-muted-foreground bg-muted/60">
                <tr className="caption">
                  <th className="px-3 py-2 font-semibold" scope="col">
                    Tile
                  </th>
                  <th className="px-3 py-2 font-semibold" scope="col">
                    Role
                  </th>
                  <th
                    className="px-3 py-2 text-right font-semibold"
                    scope="col"
                  >
                    Tracked
                  </th>
                </tr>
              </thead>
              <tbody>
                {views.map((view) => {
                  const tracked = Math.round(
                    (analysis.report.tracking[view.name] ?? 0) * 100
                  );
                  return (
                    <tr className="border-t" key={view.name}>
                      <td className="px-3 py-2 font-medium tabular-nums">
                        {view.name}
                      </td>
                      <td className="px-3 py-1.5 capitalize">
                        {editable ? (
                          <label>
                            <span className="sr-only">
                              Role for {view.name}
                            </span>
                            <select
                              className={`${fieldClass} w-auto py-1`}
                              onChange={(event) =>
                                setRoles((current) => ({
                                  ...current,
                                  [view.name]: event.target.value,
                                }))
                              }
                              value={roles[view.name]}
                            >
                              {ROLES.map((role) => (
                                <option key={role} value={role}>
                                  {role.charAt(0).toUpperCase() + role.slice(1)}
                                </option>
                              ))}
                            </select>
                          </label>
                        ) : (
                          view.role
                        )}
                      </td>
                      <td className="px-3 py-2">
                        <span className="flex items-center justify-end gap-2 tabular-nums">
                          <span
                            aria-hidden="true"
                            className="bg-muted h-1 w-14"
                          >
                            <span
                              className="bg-primary block h-full"
                              style={{ width: `${tracked}%` }}
                            />
                          </span>
                          {tracked}%
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {editable && (
            <div className="flex flex-wrap items-end gap-3 border-t pt-5">
              <div>
                <label className={labelClass} htmlFor="reanalyse-hand">
                  Draw hand
                </label>
                <select
                  className={`${fieldClass} w-36`}
                  id="reanalyse-hand"
                  onChange={(event) =>
                    setDrawHand(event.target.value as "R" | "L")
                  }
                  value={drawHand}
                >
                  <option value="R">Right</option>
                  <option value="L">Left</option>
                </select>
              </div>
              <Button
                disabled={busy || !changed}
                onClick={() => void runAgain()}
                type="button"
              >
                <ArrowClockwiseIcon aria-hidden="true" />
                {busy ? "Starting…" : "Reanalyse with changes"}
              </Button>
              {!changed && (
                <p className="text-muted-foreground w-full text-xs">
                  Change a role or the draw hand to enable reanalysis.
                </p>
              )}
            </div>
          )}
          {Boolean(error) && (
            <p aria-live="polite" className="text-destructive text-sm">
              {error}
            </p>
          )}
        </div>
      </CardContent>
    </Card>
  );
};
