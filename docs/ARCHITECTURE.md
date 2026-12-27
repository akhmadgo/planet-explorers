# Architecture

Plain JavaScript with no bundler and no framework. `index.html` loads the scripts in order. Each file adds what it makes to one global object, `G`. `js/main.js` loads three.js from a CDN and sets `G.THREE`.

Game logic does not touch the page or three.js, so it also runs in Node. That is how most tests work. Drawing code is kept in separate functions or files.

## Conventions

- SI units: metres, seconds, kilograms, radians.
- `x` is east, `y` is up, `z` is south. Yaw 0 faces north (`-z`), and positive yaw turns left.
- The map is a square of 1536 x 1536 height samples, 2 m apart, centred on `0, 0`. You can drive where `|x|` and `|z|` are under 1480.
- Randomness in game logic comes from `G.rng(seed)`, so runs repeat.
- The game may run in a sandboxed frame: no `alert`, and `localStorage` only inside `try`.

## Files in `js/`

| File | What it does |
|---|---|
| `main.js` | Owns the loop: loads a world, steps physics, draws, passes results to the menus |
| `pace.js` | Keeps the picture smooth: how many dots are drawn, less work on a busy computer, everything made ready behind the loading screen |
| `explore.js` | Walking, getting on and off vehicles, crashes and repairs, and running a mission in a world |
| `util.js` | Seeded random numbers and small helpers |
| `worlds.js` | Settings and sources for each world. Reads heights and returns ground, slope, surface and rocks |
| `terrain.js` | Draws the ground, sky, rocks and shrubs |
| `ground.js` | Quad and buggy physics, and the common vehicle interface |
| `crash.js` | Collisions between vehicles, damage per part, words for hits. Load after `ground.js` |
| `sim.js` | Drone physics |
| `models.js`, `fx.js` | Vehicle models. Dust, bursts and tyre tracks |
| `walker.js` | Walking physics, crowds, astronaut and people |
| `europa.js` | Europa, a world made in code: heights, colours, sky, Jupiter and its events |
| `events.js`, `race.js` | The list of races. Timing, medals, rivals and saved career |
| `net.js` | Racing friends online. See [ONLINE.md](ONLINE.md) |
| `course.js` | Draws gates, rings and landing pads |
| `missions.js`, `story.js` | Mission scripts and the engine that runs them, the tour and story progress |
| `sites.js`, `robots.js` | Buildings, their facts and action spots. Helper robots |
| `mining.js`, `factory.js`, `ships.js` | Mines, the robot factory, ships and launches |
| `travel.js` | Trip numbers and the travel films |
| `ui.js`, `audio.js` | Menus, on-screen information and input. Sound, all made in code |
| `cameras.js`, `pad.js` | Cameras. The handheld drone controller |

## How a frame works

1. `main.js` adds the time since the last frame to a counter.
2. It takes as many 1/120 s physics steps as fit.
3. It draws every vehicle where it is at this exact moment: the newest step plus the part of a step that has passed since (`G.ahead`). Motion is smooth on any screen and nothing is shown late.

Races step every vehicle, then `race.js`. Exploring calls `ex.step(dt, input)` and `ex.frame(dt, camera)` on the object from `G.makeExplore`. That object adds buildings and mines to the world's ground and rocks, and puts everything back in `dispose()`.

## Keeping it smooth

A picture has 16 ms. Aim for 10 ms on the graphics chip and 5 ms of script on a new laptop, so that a busy or older one still keeps up.

- **Nothing new while playing.** Buildings, the mine, the factory, people and robots are made when a place loads (`ready()` in `sites.js`, `mining.js` and `factory.js`) and are then only shown and hidden. `G.warm` draws all hidden things once behind the loading screen. A light that comes, goes or is hidden makes three.js build all shaders again; leave it in the scene and change its brightness.
- **Every picture goes through `paint` in `main.js`**: races, walking, drones and the space travel film. What lies on top (the drone's controller) is drawn in its `over` function.
- **Draw order:** things first (`renderOrder` 0), the near ground at 7, the far ground at 8, the sky at 9 and above, on the far plane.
- **Size:** `pace.js` alone decides it. Read `G.dots`, not the size of the canvas, and never call `setPixelRatio`. Points multiply their size by `G.dots.k`.
- **In code that runs every picture:** no new arrays, vectors or closures, no `getComputedStyle` (use `G.inks()`), no canvas drawing that could be done less often.
- `G.thrift` is 1 or 2 when the script is too slow. Drawing may then do less. Game logic must never read it.

## Saved progress

Kept in the browser's `localStorage` under `planetgame.v1` (races), `planetgame.settings`, `planetgame.story.v1` and `planetgame.places.v1`. Keep old saves working if you change a format. Results of races that are no longer here stay in the save and are not counted. Links to them open the `moved` screen in `js/ui.js`, which points to Fast Racing.

## Adding things

**A race.** Add an entry to `js/events.js`. The top of that file explains the fields. Keep the course 80 m from buildings. Then run `node tests/race.test.cjs`. By default it reads the last commit, so commit first or use `RACE_LIVE=1 node tests/race.test.cjs`. `tests/race.search.cjs` helps to find routes and `tests/race.medals.cjs` helps to set medal times.

**A mission.** Add an entry to `js/missions.js`. It is a list of steps such as `goto`, `talk`, `use`, `carry`, `drive`, `fly`, `choice` and `travel`. Steps name action spots from `js/sites.js`, for example `mars-farm.beds`. Then run `node tests/story.test.cjs`, which plays it with the real physics.

**A world.** Add settings to `G.WORLDS` in `js/worlds.js`, a look in `js/terrain.js`, and four files in `data/<world>/`: `height.png`, `height-far.png`, `ground.jpg` and `ground-far.jpg`. Heights are stored in the PNG's colour channels; see the reader in `js/worlds.js`. A world can also be made in code without files: `js/europa.js` shows how. Then run `node tests/worlds.test.cjs`.

**A fact.** Label it `measured`, `plausible` or `fiction`. Measured facts need a link.

## Tests

| Command | What it covers |
|---|---|
| `npm test` | Game logic in Node: worlds, vehicles, walking, races, places, mines, ships, travel, story, crashes |
| `node tests/net.browser.cjs shots/net` | Three browsers race each other through the real connection service |
| `npm run verify` | Independent physics checks. It reads files from the last commit |
| `node tests/hands.cjs` | Real key presses and touch in Chrome |
| `node tests/missions.cjs shots/m e1 m1` | Plays missions in Chrome, jumping between markers |
| `node tests/play.cjs shots/p moon-buggy` | Plays races in Chrome with the autopilot |
| `node tests/ui.test.cjs`, `node tests/ui.world.cjs` | Menus and on-screen information |

Browser tests start Chrome with Mac graphics settings (`--use-angle=metal`). On Windows or Linux, remove that flag.
