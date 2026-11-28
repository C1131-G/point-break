import { Button } from "@workspace/ui/components/button";
import { Card, CardContent, CardHeader } from "@workspace/ui/components/card";
import { useEffect, useRef, useState } from "react";

import type { Demo, Shot } from "@/lib/demo";
import { analysisFile, formatSeconds } from "@/lib/demo";

interface VideoReviewProps {
  demo: Demo;
  frame: number;
  onFrame: (frame: number) => void;
  seekRef: React.MutableRefObject<((frame: number) => void) | null>;
  shot: Shot;
}

export const VideoReview = ({
  demo,
  shot,
  frame,
  onFrame,
  seekRef,
}: VideoReviewProps) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [rate, setRate] = useState(1);
  const { fps, frames } = demo.analysis.report;

  useEffect(() => {
    seekRef.current = (next: number) => {
      const video = videoRef.current;
      if (!video) {
        return;
      }
      const clamped = Math.max(0, Math.min(frames - 1, next));
      video.currentTime = (clamped + 0.5) / fps;
      onFrame(clamped);
    };
    return () => {
      seekRef.current = null;
    };
  }, [fps, frames, onFrame, seekRef]);

  useEffect(() => {
    let animation = 0;
    const tick = () => {
      const video = videoRef.current;
      if (video) {
        onFrame(Math.min(frames - 1, Math.floor(video.currentTime * fps)));
      }
      animation = requestAnimationFrame(tick);
    };
    animation = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(animation);
  }, [fps, frames, onFrame]);

  const seek = (next: number) => seekRef.current?.(next);
  const toggle = () => {
    const video = videoRef.current;
    if (!video) {
      return;
    }
    if (video.paused) {
      void video.play();
    } else {
      video.pause();
    }
  };
  const movePhase = (direction: -1 | 1) => {
    const starts = shot.steps.map((step) => step.start_frame);
    const next =
      direction === 1
        ? starts.find((start) => start > frame)
        : starts.toReversed().find((start) => start < frame);
    if (next !== undefined) {
      seek(next);
    }
  };

  return (
    <Card className="overflow-hidden">
      <CardHeader>
        <div>
          <p className="text-primary text-xs font-semibold">
            ANNOTATED RECORDING
          </p>
          <h2 className="mt-1 font-serif text-2xl">Frame by frame review</h2>
        </div>
        <span className="text-muted-foreground text-sm tabular-nums">
          {fps.toFixed(2)} fps · {frames} frames
        </span>
      </CardHeader>
      <div className="bg-slate-950">
        <video
          aria-label="Annotated four camera archery recording"
          className="mx-auto block max-h-[70vh] w-full"
          controls
          onEnded={() => setPlaying(false)}
          onPause={() => setPlaying(false)}
          onPlay={() => setPlaying(true)}
          playsInline
          preload="metadata"
          ref={videoRef}
          src={analysisFile(
            demo,
            demo.source === "backend" ? "labeled.mp4" : "labeled.webm"
          )}
        />
      </div>
      <CardContent className="space-y-5">
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={toggle} size="sm" type="button">
            {playing ? "Pause" : "Play"}
          </Button>
          <Button
            onClick={() => {
              videoRef.current?.pause();
              seek(frame - 1);
            }}
            size="sm"
            type="button"
            variant="outline"
          >
            −1 frame
          </Button>
          <Button
            onClick={() => {
              videoRef.current?.pause();
              seek(frame + 1);
            }}
            size="sm"
            type="button"
            variant="outline"
          >
            +1 frame
          </Button>
          <Button
            onClick={() => movePhase(-1)}
            size="sm"
            type="button"
            variant="outline"
          >
            Previous phase
          </Button>
          <Button
            onClick={() => movePhase(1)}
            size="sm"
            type="button"
            variant="outline"
          >
            Next phase
          </Button>
          <Button
            onClick={() => seek(shot.events.release)}
            size="sm"
            type="button"
            variant="secondary"
          >
            Go to release
          </Button>
          <span className="text-muted-foreground ml-auto text-sm tabular-nums">
            {formatSeconds(frame / fps)} · frame {frame}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <label className="text-sm font-medium" htmlFor="playback-speed">
            Playback speed
          </label>
          <select
            className="border-input bg-background rounded-md border px-2 py-1.5 text-sm"
            id="playback-speed"
            onChange={(event) => {
              const next = Number(event.target.value);
              setRate(next);
              if (videoRef.current) {
                videoRef.current.playbackRate = next;
              }
            }}
            value={rate}
          >
            <option value={0.25}>0.25×</option>
            <option value={0.5}>0.5×</option>
            <option value={1}>1×</option>
          </select>
          <Button
            onClick={() => void videoRef.current?.requestFullscreen?.()}
            size="sm"
            type="button"
            variant="outline"
          >
            Full screen
          </Button>
        </div>
        <PhaseTimeline demo={demo} frame={frame} onSeek={seek} shot={shot} />
      </CardContent>
    </Card>
  );
};

const PhaseTimeline = ({
  demo,
  shot,
  frame,
  onSeek,
}: {
  demo: Demo;
  shot: Shot;
  frame: number;
  onSeek: (frame: number) => void;
}) => {
  const { fps, frames } = demo.analysis.report;
  return (
    <div>
      <div className="text-muted-foreground mb-2 flex justify-between text-xs">
        <span>Shot phases</span>
        <span>Click a phase or use the seek bar</span>
      </div>
      <fieldset className="flex h-10 min-w-0 overflow-hidden rounded-md">
        <legend className="sr-only">Detected phases</legend>
        {shot.steps.map((step) => (
          <button
            aria-label={`Jump to ${step.step}, ${formatSeconds(step.start_s)}`}
            className="min-w-1 border-r border-white/50 text-center text-xs font-semibold text-white last:border-0 hover:brightness-90"
            key={step.step}
            onClick={() => onSeek(step.start_frame)}
            style={{
              background: demo.config.colors[step.step],
              width: `${((step.end_frame - step.start_frame + 1) / frames) * 100}%`,
            }}
            title={step.step}
            type="button"
          >
            <span className="hidden truncate px-1 xl:block">{step.step}</span>
          </button>
        ))}
      </fieldset>
      <label className="sr-only" htmlFor="frame-seek">
        Seek to frame
      </label>
      <input
        aria-valuetext={`Frame ${frame}, ${formatSeconds(frame / fps)}`}
        className="accent-primary mt-2 w-full"
        id="frame-seek"
        max={frames - 1}
        min={0}
        onChange={(event) => onSeek(Number(event.target.value))}
        type="range"
        value={frame}
      />
      <div className="text-muted-foreground flex justify-between text-xs tabular-nums">
        <span>0.0 s</span>
        <span>{formatSeconds(frames / fps, 1)}</span>
      </div>
    </div>
  );
};
