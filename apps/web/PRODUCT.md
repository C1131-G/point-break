# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Archery coaches at the Sanjeeva Singh Archery Institute Trust (SSAIT). A coach loads an archer's four-camera recording, waits for the analysis, then studies the shot cycle to give the archer specific feedback.

## Product Purpose

SSAIT Archery Analysis is an offline desktop tool that turns one four-camera (front, side, rear, overhead) recurve recording into a detected shot cycle: eight steps grouped in four phases, with timings, body signals, key frames, and Kinovea clock-view reference images. Success is a coach finding the moment that matters in a shot quickly and trusting the timing enough to coach from it.

## Positioning

The analysis runs locally from a single mosaic recording, uses the Lee & Hwang (2025) phase model, and exports clock views that follow the SSAIT Kinovea Shot-Cycle Parameter Guide v1.0. It is an institute's own coaching instrument, not a consumer sports app.

## Operating Context

- Used both at the range on a laptop between ends (quick checks, bright light) and at a desk after a session (longer, frame-by-frame review).
- Workflow: upload one or more recordings, wait in the queue (up to two process together), open a finished analysis, scrub video and phases, read signals, download CSV, JSON, annotated video, timeline, and clock-view PNG/TIFF/ZIP files.
- Coaches can correct camera roles and draw hand, then reanalyse.
- Electron on Windows x64; the browser preview has no analysis engine.

## Capabilities and Constraints

- Eight steps: Stance, Nocking, Hook & Grip, Pre-draw, Full draw, Aiming & Expansion, Release, Follow-through. Their colors come from the engine config and must be kept.
- Metrics: release time, aiming hold, draw, raise to release, draw hand, tracking coverage per camera, per-step confidence (high, medium, low), boundary notes.
- Four signals: draw length, hand to face, bow arm elevation, release motion.
- Settings: theme (System, Light, Dark) and GitHub release update checks.

## Brand Commitments

- Keep the SSAIT logo (`public/ssait-logo.png`) and the name "SSAIT Archery Analysis".
- Keep the engine's eight phase colors.
- Keep System, Light, and Dark themes.
- Footer credits: Sanjeeva Singh Archery Institute Trust, Lee & Hwang (2025), SSAIT Kinovea Shot-Cycle Parameter Guide v1.0.

## Evidence on Hand

- Bundled sample analysis "Aryan 1" (`public/demo/analysis.json`, `public/demo/signals.json`); its media lives locally under `public/demo/files/` and is ignored by Git, so the sample card can be absent.
- No testimonials, customer lists, or benchmarks exist; do not invent them.

## Product Principles

1. The shot is the subject: video, phases, and timing come before decoration.
2. Every number is traceable to a frame the coach can jump to.
3. Readable at a glance at the range, precise enough for a desk review.
4. Local and honest: say clearly what the engine did not observe.
