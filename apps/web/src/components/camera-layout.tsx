import { Button } from "@workspace/ui/components/button";
import { Card, CardContent, CardHeader } from "@workspace/ui/components/card";
import { useState } from "react";

import type { Demo } from "@/lib/demo";
import { analysisFile, reanalyze } from "@/lib/demo";

export const CameraLayout = ({ demo }: { demo: Demo }) => {
  const { analysis } = demo;
  const { views } = analysis.layout.rig;
  const [roles, setRoles] = useState<Record<string, string>>(() =>
    Object.fromEntries(views.map((view) => [view.name, view.role]))
  );
  const [drawHand, setDrawHand] = useState(analysis.report.draw_hand);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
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
        <div>
          <p className="text-primary text-xs font-semibold">
            FOUR CAMERA MOSAIC
          </p>
          <h2 className="mt-1 font-serif text-2xl" id="camera-heading">
            Camera layout
          </h2>
        </div>
        <span className="text-muted-foreground text-xs">
          Yellow boxes mark the tracked archer regions
        </span>
      </CardHeader>
      <CardContent className="grid gap-6 lg:grid-cols-2">
        <div className="border-border relative overflow-hidden rounded-md border">
          <img
            alt="Four camera mosaic showing the detected archer in each view"
            className="w-full"
            height={864}
            src={analysisFile(demo, "preview.jpg")}
            width={1152}
          />
          {views.map((view) => {
            const [row, column] = view.origin;
            const [x0, y0, x1, y1] = view.roi;
            return (
              <div key={view.name}>
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute border-2 border-dashed border-amber-400"
                  style={{
                    left: `${(column + x0) * 50}%`,
                    top: `${(row + y0) * 50}%`,
                    width: `${(x1 - x0) * 50}%`,
                    height: `${(y1 - y0) * 50}%`,
                  }}
                />
                <span
                  className="absolute rounded-br bg-slate-950/80 px-2 py-1 text-xs font-medium text-white capitalize"
                  style={{ left: `${column * 50}%`, top: `${row * 50}%` }}
                >
                  {view.role}
                </span>
              </div>
            );
          })}
        </div>
        <div>
          <p className="text-muted-foreground mb-4 text-sm">
            The camera roles determine which body signals contribute to each
            phase boundary. These roles were detected in the saved result.
          </p>
          <div className="border-border overflow-x-auto rounded-md border">
            <table className="w-full min-w-[22rem] text-left text-sm">
              <caption className="sr-only">
                Detected camera roles and tracking coverage
              </caption>
              <thead className="bg-muted/50 text-muted-foreground text-xs">
                <tr>
                  <th className="px-3 py-2" scope="col">
                    Tile
                  </th>
                  <th className="px-3 py-2" scope="col">
                    Role
                  </th>
                  <th className="px-3 py-2 text-right" scope="col">
                    Tracked
                  </th>
                </tr>
              </thead>
              <tbody>
                {views.map((view) => (
                  <tr className="border-border border-t" key={view.name}>
                    <td className="px-3 py-2">{view.name}</td>
                    <td className="px-3 py-2 capitalize">
                      {demo.source === "backend" ? (
                        <label>
                          <span className="sr-only">Role for {view.name}</span>
                          <select
                            className="border-input bg-background rounded-md border px-2 py-1"
                            onChange={(event) =>
                              setRoles((current) => ({
                                ...current,
                                [view.name]: event.target.value,
                              }))
                            }
                            value={roles[view.name]}
                          >
                            <option value="front">Front</option>
                            <option value="rear">Rear</option>
                            <option value="side">Side</option>
                            <option value="overhead">Overhead</option>
                          </select>
                        </label>
                      ) : (
                        view.role
                      )}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {Math.round(
                        (analysis.report.tracking[view.name] ?? 0) * 100
                      )}
                      %
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="bg-muted/50 mt-5 rounded-md p-4 text-sm">
            <p className="font-medium">Reanalyse camera roles and draw hand</p>
            <p className="text-muted-foreground mt-1">
              Saved pose and hand motion are reused when available.
            </p>
            {demo.source === "backend" && (
              <label className="mt-3 block text-sm">
                Draw hand
                <select
                  className="border-input bg-background mt-1 block rounded-md border px-2 py-1"
                  onChange={(event) =>
                    setDrawHand(event.target.value as "R" | "L")
                  }
                  value={drawHand}
                >
                  <option value="R">Right</option>
                  <option value="L">Left</option>
                </select>
              </label>
            )}
            <Button
              className="mt-3"
              disabled={demo.source !== "backend" || busy}
              onClick={() => void runAgain()}
              size="sm"
              type="button"
            >
              {busy ? "Starting…" : "Change and reanalyse"}
            </Button>
            {Boolean(error) && (
              <p aria-live="polite" className="text-destructive mt-2">
                {error}
              </p>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
};
