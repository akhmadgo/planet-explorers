<h1><img src="docs/banner.jpg" alt="Planet Explorers. Walk, drive and fly on other worlds. Each has its own gravity and air." width="100%"></h1>

A 3D game about exploring other worlds. Explore Mars, the Moon, Titan, Europa and Proxima b, with an Earth desert to compare: walk, drive, and fly where there is air. Each world has its own gravity and air, so the same jump, landing or cloud of dust is different everywhere.

[![Watch the trailer: a buggy in mid-jump over Europa with Jupiter behind it](docs/trailer.jpg)](https://akhmadgo.github.io/planet-explorers/data/site/trailer.mp4)

**[Watch the trailer](https://akhmadgo.github.io/planet-explorers/data/site/trailer.mp4)** (50 seconds). Filmed in the game with extra cameras, finer light and more dust. Two shots, marked "Cinematic render", are staged for the film: the launch in the desert and the ship landing on Mars. In the game you visit that ship on the ground.

**[Play now in your browser](https://akhmadgo.github.io/planet-explorers/)**. Nothing to install. Best in Chrome on a computer.

- **Explore:** go anywhere on maps 3 km wide. Walk and drive on Mars, the Moon, Titan, Proxima b and Earth, and fly a drone on all of them but the Moon, which has no air. Europa is for driving only. Visit a farm, bases, mines and ships. Mars, the Moon and the Earth desert use measured ground.
- **Travel:** fly between planets, or jump to another star.
- **Story:** 13 missions on five worlds, about a small crew and the robots that work with them.
- **Tour:** walk through a robot factory with a group, then watch a rocket launch.
- **Race:** 20 events with a quad bike, a desert buggy and a drone: races, time trials, long jumps, deliveries and precise landings. Computer rivals use the same physics as you.
- **Race friends:** open a room, send the link, and race up to five friends live. No account.

| | |
|---|---|
| ![A robot waving in a greenhouse](docs/farm.jpg) <br> The Mars farm | ![A lander taking off from the Moon](docs/launch.jpg) <br> A launch from the Moon |
| ![Buggies on the starting grid on ice, with Jupiter in the sky](docs/europa.jpg) <br> Between two ice ridges on Europa | ![A buggy on Titan](docs/titan.jpg) <br> Titan |
| ![A drone race with the controller in hand](docs/drone-race.jpg) <br> Flying a drone in thin Mars air | ![Buggies racing on the Moon](docs/moon-race.jpg) <br> The Apollo 17 landing site |
| ![A tour group in the factory](docs/factory.jpg) <br> The robot factory tour | ![A ship in front of a wormhole](docs/jump.jpg) <br> The jump to Proxima (fiction) |

The picture at the top is the game's own scene, filmed with an extra camera, finer light and more falling ice than the live game shows. The eight pictures above are the live game.

Looking for car racing? That is a game of its own now: [Fast Racing](https://github.com/akhmadgo/fast-racing).

## Play it on your computer

You need [Node.js](https://nodejs.org) 20 or newer and a browser with WebGL 2. The first load needs the internet, because three.js and the font come from a CDN.

```sh
git clone https://github.com/akhmadgo/planet-explorers.git
cd planet-explorers
npm start
```

Open http://127.0.0.1:8080. There is no build step. Opening `index.html` as a file does not work, because browsers block the terrain files.

It has been tested in Chrome on a Mac. Safari, Firefox and real phones are untested.

## Race your friends

1. Choose **Race friends** on the title screen, type your name and press **Make a room**.
2. Press **Copy link** and send it. Up to five friends can open it and join.
3. Pick the race, the laps (where the course is a loop) and the number of computer drivers, then press **Start**.

The computers in a room connect directly to each other, so the people in it can see your internet address. Only race with people you know. Some work and school networks block these connections. [docs/ONLINE.md](docs/ONLINE.md) explains how it works.

## Controls

| | Quad and buggy | Drone | On foot |
|---|---|---|---|
| `W` `S` | Go, brake and reverse | Forward, back | Walk |
| `A` `D` | Steer | Left, right | Step sideways |
| Arrow keys | | Up, down, turn | Look around (or drag the mouse) |
| `Space` | Handbrake | Up | Jump |
| `Shift` | | Down | Run |
| `Q` `E` | Lean | | |
| `R` | Back on wheels | Recover (races only) | Get up |
| `M` / `X` | | Manual or assisted / cut motors | |
| `F` | Get off | Put the controller away | Use, talk, get on |

`C` changes the camera, `N` is sound, `I` opens facts about the place, `H` hides the help bar and `Esc` pauses. There are touch buttons on phones.

**Flying.** Let go of the keys and the drone brakes and holds its place. The camera follows behind it, so `W` is always away from you. In pilot view you stand still and watch, and the keys still match what you see.

**Crashes.** In races, press `R` to carry on. In missions and exploring, it depends on how hard you hit:

| Damage | What you do |
|---|---|
| Fell over | Press `R`. For a drone, walk to it and press `F` |
| Damaged | Walk to it, press `F` and stay close for 8 seconds |
| Beyond repair | In a mission you start the step again with a new one. When exploring, press `F` beside it to call for a new one |

## What is real and what is not

| World | Ground | Gravity | Air |
|---|---|---|---|
| Mars, Jezero crater | Measured | 3.716 m/s² | Worked out from measurements |
| Moon, Apollo 17 site | Measured | 1.627 m/s² | None |
| Earth, Imperial Sand Dunes | Measured | 9.795 m/s² | Worked out from measurements |
| Titan | Generated | 1.354 m/s² | From the Huygens probe |
| Europa | Generated, with published ridge sizes | 1.315 m/s² | None |
| Proxima b | Invented | 10.05 m/s², estimated | Invented |

The game marks facts as measured, plausible or fiction, and lists its sources under **Real numbers** on the title screen. [docs/REALISM.md](docs/REALISM.md) explains the physics, how it was checked and where it is weak.

## Working on the code

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): how the parts fit together, and how to add a race, a mission or a world.
- [docs/REALISM.md](docs/REALISM.md): physics, accuracy and known errors.
- [CREDITS.md](CREDITS.md): terrain data and libraries.

```sh
npm install           # only needed for tests
npm test              # game logic, no browser, about 2 minutes
npm run verify        # physics against published numbers (needs the git checkout)
npm run test:browser  # controls and all missions in Chrome
npm run shots         # retake the pictures above
```

Every mission and race is open from the start. To earn them with medals instead, set `G.ALL_OPEN` to `false` in `js/main.js`.

## Known problems

- On Titan and the Moon, the gas can do nothing for up to about 2.4 seconds while a vehicle is still drifting slowly sideways.
- Holding the brake while sliding sideways may put the vehicle in reverse. This was found by reading the code.
- You can walk under ships, and drones can fly through roofs.
- Racing friends has been tested with several browsers on one computer, not yet between two homes.
- Race difficulty was set with computer drivers, not people.
- Europa's cracks and ice blocks are smaller than the real ones, so that they can be driven. Its ground is made by a program, because nobody has mapped it closely enough.
- The full tour takes about 34 minutes on foot. Use **Skip the walk** to shorten it.

## Licence

The code is under the [MIT licence](LICENSE). Terrain data and other material are listed in [CREDITS.md](CREDITS.md). The game was built with Claude Code.
