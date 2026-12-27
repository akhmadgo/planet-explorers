# Realism: physics and accuracy

All physics uses SI units and a fixed step of 1/120 s, whatever the frame rate. Frames longer than 100 ms slow the game down.

## What is simulated

- **Quad and buggy** (`js/ground.js`): a rigid body with suspension, four tyres, motor torque and power limits, a leaning rider, and soft ground that adds drag and takes away grip. The rider's suit adds mass that depends on the world.
- **Drone** (`js/sim.js`): a 1.8 kg helicopter with two rotors on one shaft. Lift depends on air density. It cannot fly on the Moon, so no drone is offered there.
- **Crash damage** (`G.crashLevel` in `js/explore.js`): decided by the speed of the hit. A drone is beyond repair above 7 m/s, a quad above 16.5 m/s and a buggy above 19.5 m/s. These limits, and the 8-second repair, are choices made for the game.
- **Walking** (`js/walker.js`): step length, speed, jumps and slipping follow gravity, suit mass and slope.
- **Ships** (`js/ships.js`): launches use thrust, falling mass, gravity and air.
- **Mines** (`js/mining.js`): dug soil is really removed from the ground, and mass and energy are tracked.

## How it was checked

`verify/` holds a separate set of checks written without reusing the game's own tests. All 903 rows pass. A few results:

| Checked | Expected | Game |
|---|---|---|
| Moon heights against the NASA survey | survey data | typically within 5.5 cm |
| Jump at 18 m/s on the Moon | 132.75 m | 132.75 m |
| Astronaut's jump on the Moon | 0.42 m, 1.45 s | 0.42 m, 1.43 s |
| Gravity on Mars, Earth and Titan | 3.716 / 9.795 / 1.354 m/s² | within 0.02% |
| Game clock on 50 to 240 Hz screens | 60 s | within 0.014% |
| Flight path of the drone over 15 s | finer time step | within 0.065% |
| Driving path | finer time step | within 1% |

A pass means the result is inside a tolerance. Some tolerances are wide.

## Where it is weak

- **Soft sand on Earth:** drag is 31 to 35% lower and quad grip 23% higher than a reference soil model. That model is uncertain by 25 to 50%.
- **Buggy, 0 to 50 mph on Earth:** 4.7 s, against 5.3 s in one published road test.
- **Tyre grip, drag and softness** are estimates on every world.
- **Titan's soil strength** has never been measured. Titan's ground is generated, using published sizes for its dunes.
- **Proxima b:** nobody has seen its surface or knows if it has air. Its gravity is an estimate from its minimum mass.
- **The Mars map** sits about 0.5 m from its true position.
- **Not simulated:** the gyroscopic effect of spinning wheels, and drag from stopped rotor blades.

## What is fiction

The jump to another star, the ring that opens it, the interstellar ship, the bases, crews and robots, the Mars clay patch and both Titan mine deposits. Repairs, digging and charging run much faster than in real life. Trips ignore the wait for planets to line up.
