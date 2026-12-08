# STORMVANE

An arcade hover racer. Three heats through a canyon wind farm as a storm comes in: dusk, a
squall, then a night tempest, and first light when it is over. One circuit, five rivals, about
ten minutes from the title to the ending.

Play it: https://ndesmo.github.io/one-prompt-game3/

The whole game was made by an AI from a single prompt (`PROMPT.md`). How the idea was chosen
and what was decided along the way is in `DESIGN.md`.

## How to play

| | Keyboard | Phone (landscape) |
|---|---|---|
| Accelerate | W or ↑ | automatic |
| Steer | A D or ← → | tilt the phone, or slide your left thumb |
| Airbrake (tight bends) | Shift | left thumb (tilt mode) or upper right (touch mode) |
| Boost | Space | right thumb |
| Pause | Esc or P | the button at the top |
| Restart heat | R | pause, then Restart |

Fly through the amber arc gates to fill the charge bar, spend it with boost on the straights,
and ride the blue pads. Touching the rails costs speed. Points for each heat are 10, 7, 5, 3, 2, 1;
the highest total after three heats takes the cup.

## Run it yourself

```
npm install
npm run dev      # local server
npm run build    # static site in dist/
```

## What was checked, and how

- **By script, every change:** a full playthrough from the title to the ending using real key
  events (`node tools/playthrough.mjs`), and a phone-size run using real touch events
  (`node tools/touchcheck.mjs`).
- **By script:** the deployed page loads with no console errors and holds 60 frames a second in
  a headless browser on the development laptop (`node tools/public.mjs`).
- **By script:** no black frames over stretches of the night heat (`node tools/nancheck.mjs`).
- **Two outside reviews:** a fresh reviewer that saw only the running game played it twice during development; its lists of weak points were worked through (see the owner issue).
- **Seen in frames only:** how each section looks in each weather; the title, results and ending
  screens; the phone layout at 844×390.
- **Not checked on real hardware:** a real phone (tilt steering has only run against a simulated
  sensor), a real gamepad, Safari or Firefox. Sound was never listened to: a script confirms it runs, is not silent and does not clip (`node tools/audiocheck.mjs`), nothing more.

## What is weak

- Distant scenery is plain.
- The camera passes very close to gate rings and to rivals alongside.
- Rival contact is a simple push; skiffs can overlap for a moment.
- Difficulty was tuned against scripts, not people: a simple script wins the first heat and loses the last by several seconds. Whether that feels right to a person is untested.

## Layout

- `src/` — the game (Three.js, no other runtime dependencies).
- `tools/` — check scripts; `tools/blender/build_skiff.py` builds the skiff model in Blender.
- `public/` — the model and three textures (sources in `ASSETS.md`).
