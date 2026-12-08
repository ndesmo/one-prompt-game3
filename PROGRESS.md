# PROGRESS.md

## Where things stand

**Milestones reached: Playable, The look.** Working on **Complete** (then Polished).

- The game is STORMVANE, a hover racer; the concept draw is in `DESIGN.md`.
- Public page: https://ndesmo.github.io/one-prompt-game3/
- Owner issue with milestone notes: #1.

## Tools checked (one real call each, session 1)

| Tool | Result |
|------|--------|
| Blender MCP `execute_blender_code` | works (Blender 5.3) |
| Blender MCP `generate_3d` | **fails**: no 3D generator is switched on in the add-on. Working without it. |
| Blender MCP `search_assets` (Poly Haven) | works |
| Local image generation (FLUX.1 schnell) | works, ~40 s an image after a 40 s warm-up |
| Playwright (own script, headless Chromium with GPU) | works |

## How to check things quickly

All of these start their own local server, close the browser and exit.

- `node tools/shot.mjs <name> "<query>" [ticks] [w] [h]` saves `.playwright-mcp/<name>.png`.
  Query parameters: `test=1` (time only moves when stepped), `heat=1..3`, `lap=1..3`,
  `s=0..1` (place on the lap), `go=1` (skip title), `auto=1` (autopilot), `nointro=1`,
  `state=results|ending`, `cam=top|orbit`, `env=dusk|squall|tempest|dawn`, `touch=1`,
  `q=low|high`, `mute=1`, `seed=N`.
- `node tools/sheet.mjs out.png a.png b.png …` makes a contact sheet to look at many frames at once.
- `node tools/simcheck.mjs` — all three heats on autopilot, no browser (~2 s): times, wall hits.
- `node tools/playthrough.mjs` — title → three heats → ending with real key events (~26 s).
- `node tools/touchcheck.mjs` — phone-size (844×390) run with real touch events; tilt with a simulated sensor (~25 s).
- `node tools/nancheck.mjs "<query>" [frames]` — looks for black frames (overflow into the bloom).
- `node tools/audiocheck.mjs` — measures the signal level of the sound output during a race.
- `node tools/realtime.mjs` — runs in real time and reports frame rate and console errors.
- `node tools/public.mjs` — the same on the deployed page.

## What works

- One 4.0 km circuit, three heats (dusk, squall, tempest night), five rivals, points, a dawn ending.
- Sky, rock, wet track, rain, sparks, lightning, turbines, arch, lit bridge, skiff model from Blender.
- Synthesised sound and music. Title with trackside cameras, heat intro fly-over, results, pause, minimap.
- Keyboard, gamepad (untested on a real pad), touch (slide or tilt).

## Things learned the hard way

- A single overflowing specular highlight in the half-float buffer becomes a black rectangle after
  bloom. There is now a clamp pass before the bloom; `nancheck.mjs` finds any that return.
- `smoothstep(a, b, x)` with a > b gives 0 on this GPU path; write `1.0 - smoothstep(lo, hi, x)`.
- `patch` is a reserved word in GLSL.
- HUD/menus are sized in `vh`; phones in landscape get `zoom: 1.4` through a media query.

## What is weak (my opinion, from frames)

- The far scenery (mesa, distant buttes) is plain; the sky is fair but not striking.
- Tilt steering has only been run with a simulated sensor.
- Rival skiffs can still overlap each other; contact is a simple push.

## Next

1. Second fresh-player review on the public build; fix what it finds.
2. Polished: the ten weakest things, again.
