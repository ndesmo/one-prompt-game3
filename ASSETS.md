# ASSETS.md

Everything in the game is either written in code, built by a script in this repository, or
generated on the owner's machine. Nothing is taken from a third party except the libraries
listed at the end.

## Models

| File | How it was made |
|------|-----------------|
| `public/models/skiff.glb` | Built in Blender by `tools/blender/build_skiff.py` (lofted hull, nacelles, wings, vanes; ~13.8k triangles). Rebuild by running the script in Blender with `REPO` set to the repository folder. |

Turbines, rails, lamps, the bridge, the rock arch and the terrain are generated in code at
load time (`src/world.js`, `src/terrain.js`).

## Textures generated with the local image model (FLUX.1 [schnell], Apache-2.0)

Converted to greyscale detail maps by `tools/tex.mjs`; colour comes from shaders.

| File | Prompt | Seed |
|------|--------|------|
| `public/tex/rock.jpg` | flat photographic texture of a red sandstone cliff face, horizontal sedimentary strata layers, fine cracks and weathered pitting, even diffuse overcast lighting, no strong shadows, no sky, fills the whole frame, straight-on orthographic view | 12 |
| `public/tex/ground.jpg` | overhead photograph looking straight down at rough desert ground, red-brown dirt densely scattered with gravel, sharp small stones and cracked dry earth, high contrast detail, even diffuse lighting, fills the whole frame | 22 |
| `public/tex/hull.jpg` | flat photographic texture of a worn painted aircraft metal panel in pale grey, fine scratches, small paint chips along edges, faint streaks of grime, rows of small rivets, even diffuse lighting, no shadows, straight-on view, fills the whole frame (centre crop) | 41 |

Other textures (track surface, strata colours, signs, numbers, glows) are drawn on a canvas in
code (`src/materials.js`, `src/world.js`, `src/skiff.js`).

## Sound

All sound and music is synthesised at run time with WebAudio (`src/audio.js`). No audio files.

## Libraries

| Library | Licence |
|---------|---------|
| three.js | MIT |
| Vite (build only) | MIT |
| Playwright, sharp (tools only) | Apache-2.0 |
