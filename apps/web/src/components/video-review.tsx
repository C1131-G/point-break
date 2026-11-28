import { CaretLeftIcon } from "@phosphor-icons/react/CaretLeft";
import { CaretRightIcon } from "@phosphor-icons/react/CaretRight";
import { CornersOutIcon } from "@phosphor-icons/react/CornersOut";
import { PauseIcon } from "@phosphor-icons/react/Pause";
import { PlayIcon } from "@phosphor-icons/react/Play";
import { SkipBackIcon } from "@phosphor-icons/react/SkipBack";
import { SkipForwardIcon } from "@phosphor-icons/react/SkipForward";
import { Button } from "@workspace/ui/components/button";
import { Card, CardHeader, CardTitle } from "@workspace/ui/components/card";
import { useEffect, useRef, useState } from "react";

import { inkOn } from "@/components/plate";
import type { Demo, Shot } from "@/lib/demo";
import { analysisFile, formatSeconds } from "@/lib/demo";

const SPEEDS = [0.25, 0.5, 1] as const;

interface VideoReviewProps {
  demo: Demo;
  frame: number;
  onFrame: (frame: number) => void;
  seekRef: React.MutableRefObject<((frame: number) => void) | null>;
  shot: Shot;
}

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
  const position = (value: number) =>
    `${(value / Math.max(1, frames - 1)) * 100}%`;
  return (
    <div className="px-4 pt-1 pb-4">
      <div className="relative">
        <fieldset className="bg-muted relative flex h-11 min-w-0">
          <legend className="sr-only">Detected steps, select to jump</legend>
          {shot.steps.map((step) => {
            const color = demo.config.colors[step.step] ?? "#888888";
            return (
              <button
                aria-label={`Jump to ${step.step}, ${formatSeconds(step.start_s)}`}
                className="absolute inset-y-0 min-w-1 overflow-hidden border-r border-[var(--card)] text-left text-[0.6875rem] leading-none font-semibold transition-[filter] last:border-0 hover:brightness-110"
                key={step.step}
                onClick={() => onSeek(step.start_frame)}
                style={{
                  background: color,
                  color: inkOn(color),
                  left: position(step.start_frame),
                  width: `${((step.end_frame - step.start_frame + 1) / frames) * 100}%`,
                }}
                title={step.step}
                type="button"
              >
                <span className="hidden truncate px-1.5 lg:block">
                  {step.step}
                </span>
              </button>
            );
          })}
        </fieldset>
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -top-1.5 -bottom-1.5 w-0.5 -translate-x-1/2 bg-[var(--foreground)] shadow-[0_0_0_1.5px_var(--card)]"
          style={{ left: position(frame) }}
        >
          <span className="bg-accent absolute -top-1 left-1/2 size-2.5 -translate-x-1/2 rotate-45 border border-[var(--foreground)]" />
        </span>
      </div>
      <label className="sr-only" htmlFor="frame-seek">
        Seek to frame
      </label>
      <input
        aria-valuetext={`Frame ${frame}, ${formatSeconds(frame / fps)}`}
        className="mt-3 w-full"
        id="frame-seek"
        max={frames - 1}
        min={0}
        onChange={(event) => onSeek(Number(event.target.value))}
        type="range"
        value={frame}
      />
      <div className="text-muted-foreground mt-0.5 flex justify-between text-xs tabular-nums">
        <span>0.0 s</span>
        <span>{formatSeconds(frames / fps, 1)}</span>
      </div>
    </div>
  );
};

export const VideoReview = ({
  demo,
  shot,
  frame,
  onFrame,
  seekRef,
}: VideoReviewProps) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [rate, setRate] = useState<number>(1);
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
  const stepFrame = (direction: -1 | 1) => {
    videoRef.current?.pause();
    seek(frame + direction);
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
  const changeRate = (next: number) => {
    setRate(next);
    if (videoRef.current) {
      videoRef.current.playbackRate = next;
    }
  };

  return (
    <Card aria-labelledby="review-heading" className="overflow-hidden">
      <CardHeader>
        <CardTitle
          id="review-heading"
          meta={`${fps.toFixed(2)} fps · ${frames} frames`}
        >
          Annotated recording
        </CardTitle>
      </CardHeader>
      <div className="bg-plate-shade">
        <video
          aria-label="Annotated four camera archery recording"
          className="mx-auto block max-h-[68vh] w-full"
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
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
        <div className="flex items-center gap-1">
          <Button
            aria-label={playing ? "Pause" : "Play"}
            onClick={toggle}
            size="icon"
            type="button"
          >
            {playing ? (
              <PauseIcon aria-hidden="true" weight="fill" />
            ) : (
              <PlayIcon aria-hidden="true" weight="fill" />
            )}
          </Button>
          <Button
            aria-label="Previous frame"
            onClick={() => stepFrame(-1)}
            size="icon"
            title="Previous frame"
            type="button"
            variant="outline"
          >
            <CaretLeftIcon aria-hidden="true" />
          </Button>
          <Button
            aria-label="Next frame"
            onClick={() => stepFrame(1)}
            size="icon"
            title="Next frame"
            type="button"
            variant="outline"
          >
            <CaretRightIcon aria-hidden="true" />
          </Button>
        </div>
        <div className="flex items-center gap-1">
          <Button onClick={() => movePhase(-1)} type="button" variant="outline">
            <SkipBackIcon aria-hidden="true" />
            Step
          </Button>
          <Button onClick={() => movePhase(1)} type="button" variant="outline">
            Step
            <SkipForwardIcon aria-hidden="true" />
          </Button>
        </div>
        <Button
          onClick={() => seek(shot.events.release)}
          type="button"
          variant="secondary"
        >
          Go to release
        </Button>
        <div className="ml-auto flex items-center gap-2">
          <fieldset className="flex border">
            <legend className="sr-only">Playback speed</legend>
            {SPEEDS.map((speed) => (
              <button
                aria-pressed={rate === speed}
                className="aria-pressed:bg-primary aria-pressed:text-primary-foreground hover:bg-muted h-9 border-r px-2.5 text-sm font-medium tabular-nums transition-colors last:border-0"
                key={speed}
                onClick={() => changeRate(speed)}
                type="button"
              >
                {speed}×
              </button>
            ))}
          </fieldset>
          <Button
            aria-label="Full screen"
            onClick={() => void videoRef.current?.requestFullscreen?.()}
            size="icon"
            title="Full screen"
            type="button"
            variant="ghost"
          >
            <CornersOutIcon aria-hidden="true" />
          </Button>
        </div>
      </div>
      <PhaseTimeline demo={demo} frame={frame} onSeek={seek} shot={shot} />
    </Card>
  );
};
