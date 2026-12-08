# PROGRESS.md

## Where things stand

**Milestone: Playable reached** (session 1). Working toward **The look**.

- The game is STORMVANE, a hover racer; the concept draw is in `DESIGN.md`.
- Public page: https://ndesmo.github.io/one-prompt-game3/

## Tools checked (one real call each, session 1)

| Tool | Result |
|------|--------|
| Blender MCP `execute_blender_code` | works (Blender 5.3) |
| Blender MCP `generate_3d` | **fails**: no 3D generator is switched on in the add-on. Working without it. |
| Blender MCP `search_assets` (Poly Haven) | works |
| Local image generation (FLUX.1 schnell) | works, ~40 s an image after a 40 s warm-up |
| Playwright (own script, headless Chromium with GPU) | works |

## How to check things quickly

- `node tools/shot.mjs <name> "<query>" [ticks]` saves `.playwright-mcp/<name>.png` in ~2 s.
  Query parameters: `heat=1..3`, `lap=1..3`, `s=0..1` (place on the lap), `auto=1` (autopilot),
  `state=results|ending`, `cam=top|orbit`, `fast=N`, `seed=N`.
- `node tools/simcheck.mjs` runs all three heats on autopilot without a browser (~2 s).
- `node tools/playthrough.mjs` plays title → three heats → ending with real key events (~15 s).
  Add `--shots` to save frames along the way.

## What works

- Grey-box circuit (4.0 km), physics, five rivals, laps, positions, boost pads, arc gates,
  three heats with points, results and ending screens, title with a demo race behind it.

## What is weak

- Everything visual is placeholder. No sound. No touch controls yet.
- Difficulty is untuned (the playthrough bot wins every heat).

## Next

1. The look: sky and storm, canyon rock, track surface, the skiff model from Blender, turbines.
2. Sound.
3. Complete: title, intros, ending sequence, touch.
