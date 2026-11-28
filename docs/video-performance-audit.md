# Video processing audit

Measured on 28 November 2026 on Windows with an Intel i5-8365U (4 cores, 8 logical processors) and 16 GB RAM. Timings are wall clock seconds from one local run per case, so they indicate direction rather than a guaranteed result on other recordings or computers.

## Findings

The Python engine previously ran one analysis at a time. Each uncached four-camera job created four pose tracker processes. Rendering wrote an `mp4v` intermediate file and then transcoded it to H.264. Each tracker also decodes the source independently, and hand motion and rendering read it again.

| Case | Before | After | Change |
| --- | --: | --: | --: |
| Cached 1,001-frame recording, annotated video stage | 59.9 s | 43.5 s | 27% faster |
| Cached 1,001-frame recording, complete pipeline | 102.3 s | 84.1 s | 18% faster |
| Two uncached 60-frame videos submitted together | 58.4 s with four pose processes per job | 52.0 s with two per job | 11% faster batch completion |
| One uncached 60-frame video | 32.9 s with four pose processes | 34.6 s with two | 5% slower in this run |

The full recording was `Aryan_1.mp4` at 2880 × 2160 and 30.03 fps. Its saved layout, pose, and hand-motion caches were copied into fresh output directories for the before and after runs. Both reports detected one shot and their JSON contents matched exactly. The new annotated video contained all 1,001 frames and OpenCV could read it. The 60-frame input was a 1440 × 1080 short clip; it has no full shot, so it validates throughput and job scheduling rather than shot accuracy.

## Changes

- Annotated frames stream directly into FFmpeg's H.264 encoder. The intermediate `mp4v` encode and second full-file read are removed when FFmpeg is available. The old path remains as a fallback when the FFmpeg executable is unavailable.
- The backend starts two analysis workers by default. Each job uses two pose processes on this 8-logical-processor computer; both limits can be adjusted with `ARCHERY_MAX_JOBS` and `ARCHERY_POSE_WORKERS`.
- The library accepts several files in one selection. Uploads are sent in groups of two and every analysis appears separately in the saved analyses list.

The two-worker queue was checked with two independent jobs. Both entered `running` on separate worker threads within 3 milliseconds and completed. TypeScript typecheck, Ultracite, Python compile, and Git diff checks passed.

## Limits and next work

Two full uncached recordings were not timed together. On this computer, concurrent jobs improve batch completion but can make each individual job slower. The full recording's cached clock-view stage still took about 40 seconds and generates large PNG and TIFF files. A future change to clock-view output or frame decoding should be measured against visual output before adoption. Process one job at a time with `ARCHERY_MAX_JOBS=1` if memory is tight or single-video latency matters more than batch throughput.
