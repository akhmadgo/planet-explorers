# Planet racers

A 3D racing game on other worlds that runs in the browser. Race, fly and walk on Mars, the Moon, Titan and Europa, with an Earth desert to compare and Proxima b to explore. Each world has its own gravity and air.

**[Play now in your browser](https://akhmadgo.github.io/planet-racers/)**. Nothing to install. Best in Chrome on a computer.

Looking for car racing? That is a game of its own now: [Fast Racing](https://github.com/akhmadgo/fast-racing).

[![Title screen: a buggy on Mars and a row of planets to choose from](docs/title.jpg)](https://akhmadgo.github.io/planet-racers/)

- **Races:** 20 events with a quad bike, a desert buggy and a drone: races, time trials, long jumps, deliveries and precise landings. Computer rivals use the same physics as you.
- **Race friends:** open a room, send the link, and race up to five friends live. No account.
- **Story:** 13 missions on five worlds, about a small crew and the robots that work with them.
- **Tour:** walk through a robot factory with a group, then watch a rocket launch.
- **Explore:** walk, drive or fly anywhere. Visit a farm, bases, mines and ships.
- **Travel:** fly between planets, or jump to another star.

| | |
|---|---|
| ![Buggies racing on the Moon](docs/moon-race.jpg) <br> Racing at the Apollo 17 landing site | ![A quad bike on orange-stained ice with Jupiter in the sky](docs/europa.jpg) <br> Ice ridges on Europa, under Jupiter |
| ![A drone race with the controller in hand](docs/drone-race.jpg) <br> Flying a drone in thin Mars air | ![A robot waving in a greenhouse](docs/farm.jpg) <br> The Mars farm |
| ![A tour group in the factory](docs/factory.jpg) <br> The robot factory tour | ![A lander taking off from the Moon](docs/launch.jpg) <br> A launch from the Moon |
| ![A buggy on Titan](docs/titan.jpg) <br> Titan | ![A ship in front of a wormhole](docs/jump.jpg) <br> The jump to Proxima (fiction) |

## Play it on your computer

You need [Node.js](https://nodejs.org) 20 or newer and a browser with WebGL 2. The first load needs the internet, because three.js and the font come from a CDN.

```sh
git clone https://github.com/akhmadgo/planet-racers.git
cd planet-racers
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
| Proxima b | Invented | Estimated | Invented |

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
- In the Titan quad race, the two slowest rivals can hold each other up on a dune for about 8 seconds.
- Europa's cracks and ice blocks are smaller than the real ones, so that they can be driven. Its ground is made by a program, because nobody has mapped it closely enough.
- The full tour takes about 34 minutes on foot. Use **Skip the walk** to shorten it.

## Licence

The code is under the [MIT licence](LICENSE). Terrain data and other material are listed in [CREDITS.md](CREDITS.md). The game was built with Claude Code.
