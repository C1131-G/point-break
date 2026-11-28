export interface Step {
  duration_s: number;
  end_frame: number;
  end_s: number;
  macro: string;
  start_frame: number;
  start_s: number;
  step: string;
}

export interface Shot {
  confidence: Record<string, "high" | "medium" | "low">;
  end_frame: number;
  events: Record<string, number>;
  events_s: Record<string, number>;
  hold_s: number;
  notes: Record<string, string>;
  shot: number;
  start_frame: number;
  steps: Step[];
}

export interface Report {
  draw_hand: "R" | "L";
  duration_s: number;
  fps: number;
  frames: number;
  height: number;
  layout: Record<
    string,
    { role: string; detected: string; tile: [number, number] }
  >;
  shots: Shot[];
  tracking: Record<string, number>;
  video: string;
  warning?: string;
  width: number;
}

export interface ClockParam {
  files?: { png: string; tif: string; preview: string };
  frame?: number;
  id: string;
  legend?: string[];
  name: string;
  notes?: string[];
  phase: string;
  shot: number;
  status: "ok" | "no_camera" | "error";
  time_s?: number;
  what: string;
}

export interface ClockView {
  clock: number;
  label: string;
  params: ClockParam[];
  tile: string | null;
  view: string;
}

export interface Demo {
  analysis: {
    id: string;
    name: string;
    created: string;
    status: "done";
    duration_s: number;
    shots: number;
    hold_s: number;
    draw_hand: "R" | "L";
    thumb: string;
    report: Report;
    layout: {
      rig: {
        views: {
          name: string;
          origin: [number, number];
          roi: [number, number, number, number];
          role: string;
        }[];
      };
    };
    clock_views: { clocks: ClockView[]; camera_notes: Record<string, string> };
  };
  config: { steps: string[]; colors: Record<string, string> };
  source?: "backend";
}

export type Signals = Record<string, (number | null)[]>;

export interface AnalysisSummary {
  created: string;
  draw_hand?: "R" | "L";
  duration_s?: number;
  error?: string | null;
  hold_s?: number;
  id: string;
  name: string;
  progress: number;
  shots?: number;
  stage: string;
  status: "queued" | "running" | "done" | "error";
  thumb?: string;
}

interface BackendDetail extends AnalysisSummary {
  clock_views?: Demo["analysis"]["clock_views"];
  layout?: Demo["analysis"]["layout"];
  report?: Report;
}

const apiJson = async <T>(url: string, init?: RequestInit): Promise<T> => {
  const response = await fetch(url, init);
  if (!response.ok) {
    const message = await response.text();
    throw new Error(message || `Request failed (${response.status}).`);
  }
  return response.json() as Promise<T>;
};

export const listLiveAnalyses = () =>
  apiJson<AnalysisSummary[]>("/api/analyses");
export const getLiveAnalysis = (id: string) =>
  apiJson<BackendDetail>(`/api/analyses/${encodeURIComponent(id)}`);
export const uploadAnalysis = (form: FormData) =>
  apiJson<AnalysisSummary>("/api/analyses", { method: "POST", body: form });
export const deleteAnalysis = (id: string) =>
  apiJson<{ deleted: string }>(`/api/analyses/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
export const reanalyze = (
  id: string,
  roles: Record<string, string>,
  drawHand: "R" | "L"
) =>
  apiJson<AnalysisSummary>(
    `/api/analyses/${encodeURIComponent(id)}/reanalyze`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ roles, draw_hand: drawHand }),
    }
  );

export const loadLiveAnalysis = async (id: string) => {
  const detail = await getLiveAnalysis(id);
  if (detail.status !== "done" || !detail.report || !detail.layout) {
    throw new Error("Analysis is not complete.");
  }
  const [config, signals] = await Promise.all([
    apiJson<Demo["config"]>("/api/config"),
    apiJson<Signals>(`/api/analyses/${encodeURIComponent(id)}/signals`),
  ]);
  const analysis: Demo["analysis"] = {
    ...detail,
    status: "done",
    duration_s: detail.report.duration_s,
    shots: detail.report.shots.length,
    hold_s: detail.report.shots[0]?.hold_s ?? 0,
    draw_hand: detail.report.draw_hand,
    thumb: detail.thumb ?? "preview.jpg",
    report: detail.report,
    layout: detail.layout,
    clock_views: detail.clock_views ?? { clocks: [], camera_notes: {} },
  };
  return {
    demo: { analysis, config, source: "backend" } satisfies Demo,
    signals,
  };
};

let demoPromise: Promise<Demo> | undefined;
const CLOCK_ZIP = /^clock_views\/(?<clock>\d{2})_oclock\.zip$/u;

export const loadDemo = () => {
  demoPromise ??= fetch("/demo/analysis.json").then((response) => {
    if (!response.ok) {
      throw new Error("The bundled analysis could not be loaded.");
    }
    return response.json() as Promise<Demo>;
  });
  return demoPromise;
};

export const loadSignals = async () => {
  const response = await fetch("/demo/signals.json");
  if (!response.ok) {
    throw new Error("The bundled signals could not be loaded.");
  }
  return response.json() as Promise<Signals>;
};

export const hasBundledSample = async () => {
  try {
    const response = await fetch("/demo/files/preview.jpg", {
      method: "HEAD",
      headers: { Accept: "image/jpeg" },
    });
    return (
      response.ok &&
      response.headers.get("content-type")?.startsWith("image/jpeg") === true
    );
  } catch {
    return false;
  }
};

export const demoFile = (path: string) => `/demo/files/${path}`;
export const analysisFile = (demo: Demo, path: string) => {
  if (demo.source !== "backend") {
    return demoFile(path);
  }
  const base = `/api/analyses/${encodeURIComponent(demo.analysis.id)}`;
  const clockZip = CLOCK_ZIP.exec(path);
  if (clockZip?.groups) {
    return `${base}/clock_views/${Number(clockZip.groups.clock)}.zip`;
  }
  return `${base}/files/${path}`;
};
export const formatSeconds = (value: number | undefined, digits = 2) =>
  value === undefined ? "—" : `${value.toFixed(digits)} s`;
