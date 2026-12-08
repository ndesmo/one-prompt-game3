# DESIGN.md

## 1. Choosing the concept

The procedure from `PROMPT.md`, step by step. Scores are 1–5 for **L**ook (how impressive it
can look with the tools I have), **F**eel (how good it can feel to control), **S**ure (how sure
I am of finishing it at quality) and **U**nderstood (how instantly a player gets it).

Ruled out by the owner and so not listed: anything by the sea or on water, downhill sled or
cart runs, flying mail delivery.

| # | Genre | Idea | L | F | S | U | Total |
|---|-------|------|---|---|---|---|-------|
| 1 | Arcade racer | Night street race through a rain-slick neon mountain city | 5 | 4 | 3 | 5 | 17 |
| 2 | Arcade racer | Hover racer through a storm-lit canyon of giant wind turbines | 5 | 4 | 4 | 5 | **18** |
| 3 | Arcade racer | Kart race around a toy-strewn attic | 3 | 4 | 3 | 5 | 15 |
| 4 | Rally / off-road | Desert rally stages at golden hour, drifting on dust against ghost times | 5 | 5 | 4 | 5 | **19** |
| 5 | Rally / off-road | Snow-forest night rally by headlight | 4 | 4 | 4 | 5 | 17 |
| 6 | Rally / off-road | Monster truck over a scrapyard | 3 | 3 | 3 | 4 | 13 |
| 7 | First-person shooter | Clear rogue robots out of an overgrown greenhouse station | 4 | 4 | 3 | 5 | 16 |
| 8 | First-person shooter | Wave arena against clockwork drones in a cathedral | 4 | 4 | 3 | 5 | 16 |
| 9 | Action-adventure | Lantern-bearer climbing a ruined mountain monastery, fighting shades | 4 | 3 | 2 | 4 | 13 |
| 10 | Action-adventure | Robot gardener restoring a terraced ruin | 4 | 3 | 2 | 3 | 12 |
| 11 | 3D platformer | Small robot climbing a clock tower of moving gears | 4 | 4 | 3 | 5 | 16 |
| 12 | 3D platformer | Fox collect-athon over autumn floating islands | 4 | 3 | 2 | 5 | 14 |
| 13 | Space combat | Dogfight defending a convoy inside a gas giant's rings | 5 | 4 | 4 | 5 | **18** |
| 14 | Space combat | Attack run along the hull of a derelict megaship | 5 | 4 | 3 | 5 | 17 |
| 15 | Space combat | Escort for asteroid miners | 4 | 3 | 4 | 4 | 15 |
| 16 | Rail shooter | Gunship on rails through a crystal cavern | 5 | 3 | 4 | 4 | 16 |
| 17 | Rail shooter | Train-top turret against raiders on desert bikes | 4 | 3 | 3 | 4 | 14 |
| 18 | Runner | Rooftop courier sprint through a monsoon city | 4 | 3 | 3 | 5 | 15 |
| 19 | Runner | Hoverboard through a data tunnel | 3 | 4 | 5 | 4 | 16 |
| 20 | Vehicular combat | Tank duels in a foundry arena, ending in a boss | 4 | 4 | 4 | 5 | 17 |
| 21 | Vehicular combat | Buggy convoy chase across salt flats | 4 | 4 | 3 | 4 | 15 |
| 22 | Stealth | Museum night heist as a small drone | 4 | 3 | 3 | 4 | 14 |
| 23 | Stealth | Slipping past guards in a walled garden | 3 | 3 | 2 | 4 | 12 |
| 24 | First-person horror | Abandoned observatory with something in the dark | 4 | 3 | 3 | 4 | 14 |
| 25 | First-person horror | Mine descent with a failing lamp | 4 | 3 | 3 | 4 | 14 |
| 26 | Tower defence | Holding a canyon pass with built turrets | 3 | 2 | 4 | 4 | 13 |
| 27 | Arcade flight | Stunt biplane ring course through mesa arches at sunset | 5 | 4 | 4 | 5 | **18** |
| 28 | Arcade flight | Glider riding thermals over terraced highlands | 5 | 3 | 4 | 3 | 15 |
| 29 | Arcade flight | Crop-duster fighting brush fires | 4 | 3 | 3 | 3 | 13 |
| 30 | Mech combat | Walker mech holding a dust-storm outpost against a swarm | 4 | 3 | 3 | 4 | 14 |
| 31 | Marble roller | Glass marble through a brass orrery course | 5 | 4 | 4 | 5 | **18** |
| 32 | Marble roller | Boulder through a jungle temple | 4 | 4 | 4 | 5 | 17 |
| 33 | Sports | Minigolf on a rooftop garden | 4 | 3 | 4 | 5 | 16 |
| 34 | Sports | Skate-park trick lines | 3 | 3 | 2 | 5 | 13 |
| 35 | Top-down shooter | Tiny drone clearing bugs from a server room | 3 | 4 | 4 | 4 | 15 |
| 36 | Top-down shooter | Hover tank surviving nights in a neon wheat field | 4 | 4 | 4 | 4 | 16 |
| 37 | Motorbike | Night highway ride weaving through traffic toward dawn | 4 | 4 | 4 | 5 | 17 |

**Top five** (ties kept in table order):

1. Desert rally at golden hour (19)
2. Hover racer through a storm-lit canyon of giant wind turbines (18)
3. Dogfight in a gas giant's rings (18)
4. Stunt biplane ring course (18)
5. Glass marble through a brass orrery (18)

**The draw.** Command: `node -e "console.log(1+require('crypto').randomInt(5))"` — it printed
**2**. The game is the hover racer.

## 2. The game: STORMVANE

**Genre, played straight:** an arcade hover racer. Accelerate, steer, airbrake into corners,
hit boost pads, beat the other pilots over three laps. Anyone who has played a racing game
knows what to do within five seconds.

**The setting is where it is its own.** Vane Canyon is a red-rock gorge that was turned into a
wind farm generations ago: turbines the size of cathedrals stand on the rims and inside the
gorge, and the track is the old service line that threads between them. Once a year, when the
first storm of the season comes through, the line crews race their maintenance skiffs along it
for the Stormvane Cup. The player flies skiff No. 7.

### Minute to minute

- **Title → Heat 1, "Dusk".** Low sun under an approaching wall of cloud, dry air, long
  shadows. Six skiffs on the grid, a countdown, three laps (~1 minute each). The rivals are
  beatable; this is where the player learns the line.
- **Heat 2, "Squall".** The storm front is overhead: rain, wet reflective track, turbines
  spinning hard, distant lightning. Rivals are faster.
- **Heat 3, "Tempest".** Night. The canyon is lit by the track's edge lights, the skiffs'
  engines and lightning strikes on the turbine masts. Rivals are fastest; the cup is decided
  here.
- **Ending.** Points from the three heats decide the cup. The storm breaks, first light comes
  up over the rim, and the final standings are shown over a slow camera pass of the player's
  skiff. Winning the cup and not winning it give different closing lines, but both are an
  ending.

The core loop inside a lap: carry speed through corners with the airbrake, line up boost pads,
fill the capacitor by passing through **arc gates** (charged rings strung between lightning
masts) and spend it on the straights, slipstream rivals, avoid the walls (wall contact scrubs
speed and throws sparks).

One circuit, about 4 km, with distinct sections so a lap has rhythm: the start straight on the
canyon floor, a narrow slot of S-bends, a climb onto the open mesa top through the turbine
field, a rock-arch tunnel, a bridge across a side chasm, and a fast descent back to the line.

### What should make it striking

- **The sky and the storm.** A shader sky with moving cloud layers that changes heat to heat;
  lightning that actually lights the canyon for a few frames, with thunder after it.
- **Scale.** Turbine blades far bigger than the skiff sweeping over the track; canyon walls
  that tower above it.
- **Speed.** A chase camera that breathes with speed, engine trails, rain streaks, track edge
  lights streaming past, a wet track that mirrors them.
- **The skiff.** The thing on screen all the time, so it gets a proper Blender model: bevelled
  hull panels, several materials, painted detail, glowing engines, a number.
- **Sound.** A synthesised engine whose pitch follows speed, wind, rain, thunder, and a
  driving synth score that builds across the three heats. All generated in code.

### Controls

- Keyboard: `W`/`↑` accelerate, `S`/`↓` brake, `A`/`D` or `←`/`→` steer, `Shift` airbrake
  (tighter turn, bleeds a little speed), `Space` boost, `R` reset to track, `Esc` pause.
- Gamepad: stick steer, triggers accelerate/brake, `A` boost, `B`/bumper airbrake.
- Touch (phone, landscape): the skiff accelerates by itself; **tilt the phone to steer** (or
  drag the left half of the screen if tilt is refused); two big thumb zones, left = airbrake,
  right = boost.

### What I am leaving out

- More than one circuit. One circuit in three weathers, not three circuits.
- Weapons, pickups other than boost charge, damage models, upgrades, a garage.
- Multiplayer, ghosts, leaderboards, a save system beyond best lap times in local storage.
- Animated pilots or characters: the skiffs are the characters.
- Jumps and shortcuts, unless the core race is already good.

### Technical choices

- Three.js + Vite, built to `dist/` with relative URLs, deployed by the existing workflow.
- The simulation runs in track coordinates (distance along the line, offset across it,
  heading relative to it) at a fixed 120 Hz with a seeded random generator. That makes it
  deterministic, makes rivals and positions cheap, and means nothing can fall through the
  world.
- Test hooks through URL parameters (`?heat=3&lap=3&s=0.8&auto=1` and so on) so any moment of
  the game can be put on screen in seconds.
- One automated playthrough that drives the whole cup to the ending with real key events.

## 3. Decisions made along the way

- **Simulation in track coordinates.** Every craft is a point (distance along, offset across,
  heading) on the centre line. It makes rivals, ranking, wrong-way detection and the rails
  simple and exact, at the cost of no jumps and no leaving the road. For an arcade racer on a
  walled circuit that was the right trade.
- **Forgiving rails.** The first version stopped you dead on contact. Now a hard hit costs at
  most a fifth of your speed and scraping costs a little each second, with sparks and sound.
- **Rivals use the same physics** and a mild rubber band (they ease off up to 4% when far
  ahead, push 3% when behind). After the first outside review said they were no contest,
  their pace was raised: the first heat is winnable while learning, the last needs a clean run.
- **One circuit, three weathers** rather than three circuits: the same corners at dusk, in rain
  and at night gave more for the time than new geometry would have.
- **The skiff is built by a Blender script** (`tools/blender/build_skiff.py`). The 3D generator
  in the Blender add-on was not switched on, so nothing was generated; rock, ground and hull
  textures came from the local image model (prompts and seeds in `ASSETS.md`).
- **All sound is synthesised** in the browser (engine, wind, rain, thunder, effects, music), so
  there are no audio files to load or license.
- **Phone controls**: the skiff accelerates by itself. Tilt to steer with airbrake under the
  left thumb and boost under the right, or slide the left thumb to steer. Menus scale up on
  short screens. Lower render scale on touch devices.
- **Black-screen bug**: found by the outside reviewer; traced to one overflowing highlight
  spread by the bloom. Fixed with a clamp before the bloom and a check tool.
