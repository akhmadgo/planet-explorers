// Quad bike and buggy physics, plus the common Vehicle interface for the drone. No graphics: runs in Node.
// SI units. World axes: x east, y up, z south. Body axes: x right, y up, z back (forward is -z).
//
// Vehicle.x,y,z is a point fixed to the body, on the centre line at tyre-bottom height when standing on Earth: set
// model.position = (x,y,z) and model.quaternion = q. The centre of mass (cx,cy,cz) sits V.cg metres above it.
// pitch > 0 is nose up, roll > 0 is right side down, yaw > 0 is turned left. All vehicles, drone included.
//
// Tyres: brush-type model with a relaxation length. Each contact patch keeps a deflection (ux, uy); the force is
// surface.mu * load * f(slip), always inside the friction circle. Nothing in this file ever raises mu.
// Driver aids act only on the inputs: steering smoothing, steering range that narrows with speed, counter-steer,
// wheelspin, wheelie and brake-lock control (all off with the handbrake), hill hold. In flight a gyro unit turns the body.
{
globalThis.G ??= {};
const { sqrt, abs, min, max, hypot, sin, cos, atan, atan2, asin, exp, PI, sign } = Math;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v, KMH = 3.6, IN = 0.0254, LB = 0.45359;

const S = (label, url) => ({ label, url });
const LRV = S('NASA: Apollo Lunar Roving Vehicle', 'https://nssdc.gsfc.nasa.gov/planetary/lunar/apollo_lrv.html');
const LRV2 = S('NASA: Lunar Rover performance, pilot reports', 'https://www.nasa.gov/wp-content/uploads/static/history/alsj/WOTM/WOTM-LRVPerformance.html');

// ---------- vehicle data ----------
// The driver: a 75 kg person plus the suit for that world, the same figure as on foot (G.WALKER.facts). Without walker.js the same rule is used here.
const riderMass = e => e && G.WALKER?.facts ? G.WALKER.facts({ g: e.g, rho: e.rho }).mass : 75 + (!e ? 25 : (e.rho || 0) < 0.6 ? 96 : e.g < 6 ? 35 : 25);
// m0, cg0 and I0 are the vehicle without its driver. ride: height of the driver's centre of mass. reach: how far the driver's own weight moves.
// m, cg, I and shift are worked out from them for each world by specFor.
const SPEC = {
  quad: {
    m0: 184, cg0: 0.40, I0: [73, 95, 22], ride: 0.92, reach: [0.28, 0.25],   // kg, m, kg m2 as [pitch, yaw, roll]
    base: 50 * IN, zf: -0.66, tw: [1.062, 0.986],      // wheelbase; tread = 48.8 in overall minus tyre width
    R: [10.5 * IN, 10 * IN], wid: [7 * IN, 10 * IN], travel: [9.8 * IN, 11 * IN], sag: [0.075, 0.085],
    Iw: [0.42, 0.5], P: 36000, F0: 2700, vmax: 33, split: 0.42, brake: 1.25, bf: 0.58,
    CdA: 0.65, steer: 36 * PI / 180, rate: 2.6, gyro: 130, arb: 0.35,
    hard: 11, bump: 9, headHard: 4.5, batt: 9000 * 3600, radius: 1.0, circ: [0.6, 0.3], ch: 0.5,
    body: [[-.22, .25, -.35], [.22, .25, -.35], [-.22, .25, .35], [.22, .25, .35], [-.2, .42, -.84], [.2, .42, -.84], [-.2, .62, .8], [.2, .62, .8],
      [-.52, .3, 0], [.52, .3, 0], [-.42, 1.02, -.3], [.42, 1.02, -.3], [-.27, 1.25, .05], [.27, 1.25, .05], [0, 1.7, -.08]], head: 14,
    solid: [[0, .45, -.72, .16], [0, .5, .66, .18], [0, .45, 0, .24]]
  },
  buggy: {
    m0: 749, cg0: 0.60, I0: [768, 825, 319], ride: 0.75, reach: [0, 0],
    base: 90 * IN, zf: -1.22, tw: [1.397, 1.346],
    R: [14.5 * IN, 14.5 * IN], wid: [9 * IN, 11 * IN], travel: [16 * IN, 18 * IN], sag: [0.12, 0.13],
    Iw: [1.9, 2.2], P: 85000, F0: 8000, vmax: 36, split: 0.42, brake: 1.25, bf: 0.56,
    CdA: 1.25, steer: 32 * PI / 180, rate: 2.2, gyro: 900, arb: 0.35,
    hard: 13, bump: 11, headHard: 7, batt: 28000 * 3600, radius: 1.6, circ: [0.78, 0.68], ch: 0.6,
    body: [[-.5, .34, -.8], [.5, .34, -.8], [-.5, .34, .8], [.5, .34, .8], [-.35, .46, -1.45], [.35, .46, -1.45], [-.5, .62, 1.4], [.5, .62, 1.4],
      [-.76, .55, -.2], [.76, .55, -.2], [-.76, .6, .5], [.76, .6, .5], [-.5, 1.72, -.1], [.5, 1.72, -.1], [-.5, 1.72, .6], [.5, 1.72, .6]], head: 99,
    solid: [[-.3, .55, -1.2, .24], [.3, .55, -1.2, .24], [0, .65, 1.15, .3], [-.5, .6, 0, .26], [.5, .6, 0, .26]]
  }
};
const loaded = (B, e) => { const r = riderMass(e), m = B.m0 + r, cg = (B.m0 * B.cg0 + r * B.ride) / m, far = B.m0 * r / m * (B.ride - B.cg0) ** 2;   // far: parallel-axis part of pitch and roll
  // driver as a seated box 0.9 m tall, 0.5 m wide, 0.6 m deep: I = m (a^2 + b^2) / 12
  return { m, cg, rider: r, I: [B.I0[0] + far + r * 1.17 / 12, B.I0[1] + r * 0.61 / 12, B.I0[2] + far + r * 1.06 / 12], shift: B.reach.map(v => v * r / m) }; };
for (const V of Object.values(SPEC)) {                    // springs, dampers and sag are set for the driver in the light suit on Earth
  Object.assign(V, loaded(V)); V.mRef = V.m;
  V.zr = V.zf + V.base; const Nf = V.m * 9.81 * V.zr / V.base / 2, Nr = V.m * 9.81 / 2 - Nf; V.N0 = [Nf, Nr];
  V.k = [Nf / V.sag[0], Nr / V.sag[1]];
  V.c = [2 * sqrt(V.k[0] * Nf / 9.81), 2 * sqrt(V.k[1] * Nr / 9.81)];   // critical damping of one corner
}
const specFor = (kind, env) => ({ ...SPEC[kind], ...loaded(SPEC[kind], env) });

G.VEHICLES = {
  drone: { name: 'Drone', blurb: 'A 1.8 kg helicopter with two rotors, sized like the Mars helicopter Ingenuity.', mass: 1.8,
    specs: [['Mass', '1.8 kg'], ['Rotors', '2, each 1.21 m across'], ['Hover power on Mars', '350 W'], ['Top speed', '36 km/h'], ['Battery', '35.75 Wh']],
    sources: [S('NASA: Ingenuity landing press kit', 'https://www.jpl.nasa.gov/news/press_kits/ingenuity/')],
    estimates: ['Body and rotor drag', 'Largest tilt angle, 25 degrees, and up to 55 in the thick air of Titan', 'Induced power factor and motor efficiency', 'Rotor speed outside Mars'] },
  quad: { name: 'Quad bike', blurb: 'A light sport quad with a rider who leans. Electric motors, one per wheel.', mass: SPEC.quad.m,
    specs: [['Mass without rider', '184 kg'], ['Rider and suit', '171 kg on Mars and the Moon, 110 kg on Titan, 100 kg on Earth and Proxima b'], ['Wheelbase', '1.27 m'], ['Width', '1.24 m'], ['Tyres', '21 x 7 front, 20 x 10 rear, inches'], ['Suspension travel', '25 cm front, 28 cm rear'], ['Power', '36 kW']],
    sources: [S('Yamaha YFZ450R specifications: 405 lb, 50.0 in wheelbase, 48.8 in width, 9.8 and 11.0 in travel, tyre sizes', 'https://yamahamotorsports.com/models/26-yfz450r/specs'),
      S('Dirt Rider dyno test of a Yamaha 450 engine: 48.9 hp', 'https://dirtrider.com/story/tests/2021-yamaha-wr450f-dyno-test'), LRV, LRV2],
    estimates: ['Rider, 75 kg, and the masses of the lighter suits', 'Centre of mass height: 0.40 m without the rider, whose own is at 0.92 m, so 0.58 m on Earth and 0.65 m on Mars and the Moon', 'Moments of inertia, from box shapes', 'Electric drive to all four wheels: the real quad has a petrol engine and rear drive', 'Air drag area, 0.65 m2', 'Rolling drag above 3% of the weight is counted as soil pushed aside, which uses up grip', 'Spring and damper rates, from a 1.8 Hz ride', 'Top speed limit of the motors, 119 km/h', 'Driving aid: a gyro unit levels the quad in flight and turns the nose toward the direction of travel, 130 N m at most', 'Driving aids: steering that narrows with speed, counter-steer against spins, wheelspin, wheelie and brake-lock control, hill hold. They move only the controls and never add grip', 'Crash limits'] },
  buggy: { name: 'Desert buggy', blurb: 'A heavier buggy with a roll cage and long suspension travel. More stable, slower to turn.', mass: SPEC.buggy.m,
    specs: [['Mass without driver', '749 kg'], ['Driver and suit', '171 kg on Mars and the Moon, 110 kg on Titan, 100 kg on Earth and Proxima b'], ['Wheelbase', '2.29 m'], ['Width', '1.63 m'], ['Tyres', '29 x 9 front, 29 x 11 rear, inches'], ['Suspension travel', '41 cm front, 46 cm rear'], ['Power', '85 kW']],
    sources: [S('Polaris RZR XP 1000 specifications: 114 hp, 1,586 lb dry, tyre sizes', 'https://www.polaris.com/en-us/off-road/rzr/2026/models/rzr-xp/rzr-xp-1000-sport-sand-dune-specs/'),
      S('Polaris RZR XP 1000 owner manual: 90 in wheelbase, 64 in width', 'https://publications.polaris.com/owner/owners-manuals/0000846960.xml'), LRV, LRV2],
    estimates: ['Battery, 30 kg above the dry weight', 'Driver, 75 kg, and the masses of the lighter suits', 'Centre of mass height: 0.60 m without the driver, 0.62 to 0.63 m with one', 'Moments of inertia, from box shapes', 'Air drag area, 1.25 m2', 'Rolling drag above 3% of the weight is counted as soil pushed aside, which uses up grip', 'Spring and damper rates, from a 1.4 Hz ride', 'Top speed limit of the motors, 130 km/h', 'Driving aid: a gyro unit levels the buggy in flight and turns the nose toward the direction of travel, 900 N m at most', 'Driving aids: steering that narrows with speed, counter-steer against spins, wheelspin, wheelie and brake-lock control, hill hold. They move only the controls and never add grip', 'Crash limits'] }
};

// f(slip): rises to 1 at slip sp; a little is lost when sliding on hard ground, almost nothing in loose sand
// The wider rear tyres reach their peak at a smaller slip than the front ones, as on the real vehicles; the peak itself is the same.
const SPF = [1.12, 0.88], peak = (soft, rear) => (0.13 + 0.17 * soft) * (rear === undefined ? 1 : SPF[rear]);
const shape = (s, sp, soft) => s < sp ? s / sp * (2 - s / sp) : 1 - 0.22 * (1 - 0.8 * soft) * (s - sp) / (1 - sp);
// Rolling drag has two parts. Up to HYST (estimate, a tyre on hard ground) it is flexing rubber, a torque on the wheel. The rest is
// the wheel pressing a rut (Bekker: net pull = grip minus compaction resistance), a push of the ground that motor torque cannot cancel.
const HYST = 0.03;
const RELAX = 0.3;                                       // relaxation length, m, estimate (about one tyre radius)

const LX = [-1, 1, -1, 1], AX = [0, 0, 1, 1];            // wheels: front left, front right, rear left, rear right
const SUB = 1 / 240;
const T3 = [0, 0, 0];
G.freshHealth = () => ({ fwing: 1, rwing: 1, susp: [1, 1, 1, 1], body: 1 });      // 1 = intact, 0 = gone; js/crash.js wears it down

class Ground {
  constructor(kind, { data, env, seed = 1 }) {
    Object.assign(this, { kind, data, env, V: specFor(kind, env), rand: G.rng ? G.rng(seed) : Math.random });
    const V = this.V; this.radius = V.radius; this.mass = V.m; this.q = [0, 0, 0, 1]; this.near = []; this.input = {};
    this.wheels = LX.map((s, i) => ({ x: s * V.tw[AX[i]] / 2, y: V.R[AX[i]], z: AX[i] ? V.zr : V.zf, r: V.R[AX[i]], w: V.wid[AX[i]], front: !AX[i], spin: 0, omega: 0, steer: 0,
      travel: 0, contact: false, load: 0, slip: 0, comp: 0, ux: 0, uy: 0, mu: 0.6, roll: 0.05, soft: 0.5, gx: 0, gy: 0, gz: 0, vs: 0 }));
    this.reset(0, 0, 0);
  }
  reset(x, z, yaw = 0) {
    Object.assign(this, { vx: 0, vy: 0, vz: 0, ox: 0, oy: 0, oz: 0, state: 'ready', why: '', hit: null, energy: 1, damage: 0, rpm: 0, power: 0, slip: 0, speed: 0,
      airborne: false, airTime: 0, lastAir: 0, landings: 0, touch: 0, impact: 0, impacts: 0, steer: 0, leanX: 0, leanZ: 0, gas: 0, brake: 0, gear: 1, flipT: 0, dist: 0, contacts: 4, hold: false, health: G.freshHealth(), hits: [], rub: null, along: null, grind: null, held: 0, clock: 0 });
    this.place(x, z, yaw); return this;
  }
  place(x, z, yaw) {                                      // stand on the ground, springs already carrying the weight
    const V = this.V, e = V.base / 2, f = V.tw[0] / 2; this.nx = 1e9; this.wallAt = null; this.look(x, z);
    const s = -sin(yaw), c = -cos(yaw), g = (a, b) => this.floor(x + s * a - c * b, z + c * a + s * b, 1e9);
    let uf = [2 * e * s, g(e, 0) - g(-e, 0), 2 * e * c], ur = [-2 * f * c, g(0, f) - g(0, -f), 2 * f * s];
    let n = [ur[1] * uf[2] - ur[2] * uf[1], ur[2] * uf[0] - ur[0] * uf[2], ur[0] * uf[1] - ur[1] * uf[0]], L = hypot(...n); n = n.map(v => v / L);
    L = hypot(...uf); const b = uf.map(v => -v / L), r = [n[1] * b[2] - n[2] * b[1], n[2] * b[0] - n[0] * b[2], n[0] * b[1] - n[1] * b[0]];
    const y = (g(e, f) + g(e, -f) + g(-e, f) + g(-e, -f)) / 4, k = 1 - this.env.g * n[1] / 9.81 * V.m / V.mRef, tilt = (V.sag[1] - V.sag[0]) * k / V.base, up = V.sag[0] * k - tilt * V.zf;   // each axle at its own spring height
    L = hypot(1, tilt); this.q = quat(r, n.map((v, i) => (v - b[i] * tilt) / L), b.map((v, i) => (v + n[i] * tilt) / L)); this.basis();
    this.cx = x + n[0] * (V.cg + up); this.cz = z + n[2] * (V.cg + up); this.cy = max(y, g(0, 0) - 0.15) + n[1] * (V.cg + up);
    this.vx = this.vy = this.vz = this.ox = this.oy = this.oz = 0;
    for (const w of this.wheels) { w.omega = w.ux = w.uy = w.slip = 0; w.comp = V.sag[w.front ? 0 : 1] * this.env.g * n[1] / 9.81 * V.m / V.mRef; w.contact = true; }
    this.pose();
  }
  recover() {                                             // upright on the same spot, or beside the rock it landed on
    let x = this.x, z = this.z, yaw = this.yaw; this.nx = 1e9; this.look(x, z);
    for (let k = 0; k < 8; k++) for (const o of this.near) { const d = hypot(x - o.x, z - o.z), m = o.r + this.radius + 0.2; if (o.h > 0.15 && d < m) { const a = d > 0.01 ? 1 / d : 0; x = o.x + (a ? (x - o.x) * a : 1) * m; z = o.z + (z - o.z) * a * m; } }
    const H = (this.data.HALF || 1e9) - 40; x = clamp(x, -H, H); z = clamp(z, -H, H);
    Object.assign(this, { state: 'ready', why: '', hit: null, damage: min(this.damage, 0.4), flipT: 0, airTime: 0, airborne: false, steer: 0, gear: 1, leanX: 0, leanZ: 0, health: G.freshHealth(), rub: null, grind: null });
    this.place(x, z, yaw); return this;
  }
  look(x, z) {                                            // solid rocks close by, refreshed every 2 m
    if (hypot(x - this.nx, z - this.nz) < 2) return; this.nx = x; this.nz = z;
    this.near = (this.data.rocks ? this.data.rocks(x, z, 7) : []).map(o => ({ x: o.x, z: o.z, r: o.r, h: o.h ?? o.r, y: this.data.ground(o.x, o.z) + (o.h ?? o.r) }));
  }
  floor(x, z, y) {                                        // ground, with low rocks as bumps and the tops of big rocks that are below y
    let h = this.data.ground(x, z); const R = this.V.R[0];
    for (const o of this.near) { const dx = x - o.x, dz = z - o.z, d2 = dx * dx + dz * dz;
      if (o.h <= 0.6 * R) { const r = o.r + 0.5 * R, t = 1 - d2 / (r * r); if (t > 0) h += o.h * t * t; }
      else if (d2 < o.r * o.r && y > o.y - 0.12) h = max(h, o.y); }
    return h;
  }
  basis() { const [x, y, z, w] = this.q, m = this.M ||= new Float64Array(9);   // columns: right, up, back
    m[0] = 1 - 2 * (y * y + z * z); m[1] = 2 * (x * y + z * w); m[2] = 2 * (x * z - y * w);
    m[3] = 2 * (x * y - z * w); m[4] = 1 - 2 * (x * x + z * z); m[5] = 2 * (y * z + x * w);
    m[6] = 2 * (x * z + y * w); m[7] = 2 * (y * z - x * w); m[8] = 1 - 2 * (x * x + y * y); }
  pose() { const m = this.M, h = this.V.cg; this.x = this.cx - m[3] * h; this.y = this.cy - m[4] * h; this.z = this.cz - m[5] * h;
    this.yaw = hypot(m[6], m[8]) > 1e-6 ? atan2(m[6], m[8]) : this.yaw || 0; this.pitch = asin(clamp(-m[7], -1, 1)); this.roll = atan2(-m[1], m[4]);
    this.speed = hypot(this.vx, this.vy, this.vz); }
  // angular impulse (world) -> change of spin
  spinBy(tx, ty, tz) { const m = this.M, I = this.V.I, a = (tx * m[0] + ty * m[1] + tz * m[2]) / I[0], b = (tx * m[3] + ty * m[4] + tz * m[5]) / I[1], c = (tx * m[6] + ty * m[7] + tz * m[8]) / I[2];
    this.ox += a * m[0] + b * m[3] + c * m[6]; this.oy += a * m[1] + b * m[4] + c * m[7]; this.oz += a * m[2] + b * m[5] + c * m[8]; }
  push(jx, jy, jz, rx, ry, rz) { const i = 1 / this.V.m; this.vx += jx * i; this.vy += jy * i; this.vz += jz * i; this.spinBy(ry * jz - rz * jy, rz * jx - rx * jz, rx * jy - ry * jx); }
  // 1 / effective mass at offset r along n
  give(rx, ry, rz, nx, ny, nz) { const m = this.M, I = this.V.I, tx = ry * nz - rz * ny, ty = rz * nx - rx * nz, tz = rx * ny - ry * nx,
    a = tx * m[0] + ty * m[1] + tz * m[2], b = tx * m[3] + ty * m[4] + tz * m[5], c = tx * m[6] + ty * m[7] + tz * m[8]; return 1 / this.V.m + a * a / I[0] + b * b / I[1] + c * c / I[2]; }
  // kinetic + potential + springs + wheel spin; used by the tests
  mechanical() { const V = this.V, m = this.M, I = V.I, a = this.ox * m[0] + this.oy * m[1] + this.oz * m[2], b = this.ox * m[3] + this.oy * m[4] + this.oz * m[5], c = this.ox * m[6] + this.oy * m[7] + this.oz * m[8];
    let E = 0.5 * V.m * (this.vx ** 2 + this.vy ** 2 + this.vz ** 2) + 0.5 * (I[0] * a * a + I[1] * b * b + I[2] * c * c) + V.m * this.env.g * this.cy;
    this.wheels.forEach((w, i) => { const k = V.k[AX[i]], st = 0.75 * V.travel[AX[i]]; E += 0.5 * V.Iw[AX[i]] * w.omega ** 2 + (w.contact ? 0.5 * k * w.comp ** 2 + 0.5 * 7 * k * max(0, w.comp - st) ** 2 : 0); });
    for (const p of [0, 2]) { const A = this.wheels[p], B = this.wheels[p + 1]; E += 0.5 * V.arb * V.k[p / 2] * ((A.contact ? A.comp : 0) - (B.contact ? B.comp : 0)) ** 2; }
    return E; }

  step(dt, input) {
    const n = max(1, Math.ceil(dt / SUB - 1e-6)); this.aid(dt, input || {}); this.look(this.cx, this.cz); this.impact = 0; this.into = 0;
    for (const w of this.wheels) { const s = this.data.surface ? this.data.surface(w.gx || this.x, w.gz || this.z) : null; if (s) { w.mu = s.mu; w.roll = s.roll; w.soft = s.soft; } }
    if (this.data.surface) G.limp?.(this);
    for (let i = 0; i < n; i++) this.sub(dt / n);
    this.after(dt);
  }

  // ---------- input handling: smoothing and driver aids ----------
  aid(dt, u) {
    const V = this.V, m = this.M, e = this.env, off = this.state === 'crashed';
    const ff = -(this.vx * m[6] + this.vy * m[7] + this.vz * m[8]), side = this.vx * m[0] + this.vy * m[1] + this.vz * m[2]; this.vf = ff;
    let gas = off ? 0 : clamp(+u.gas || 0, 0, 1), brk = off ? 0 : clamp(+u.brake || 0, 0, 1); const st = off ? 0 : clamp(+u.steer || 0, -1, 1); this.hand = !off && !!u.handbrake;
    this.still = this.gear > 0 && brk > 0.05 && gas < 0.05 && ff < 0.4 && !this.airborne ? (this.still || 0) + dt : 0;   // brake held at a stop for a moment: reverse
    if (this.still > 0.25) this.gear = -1; else if (this.gear < 0 && (gas > 0.05 && ff > -0.4 || (brk < 0.05 && gas < 0.05))) this.gear = 1;
    if (this.gear < 0) [gas, brk] = [brk, gas];
    this.gas += (gas - this.gas) * min(1, dt / (gas > this.gas ? 0.12 : 0.04)); this.brake += (brk - this.brake) * min(1, dt / 0.05);
    let mu = 0, soft = 0; for (const w of this.wheels) { mu += w.mu / 4; soft += w.soft / 4; }
    // Steering range: narrows with speed to the tightest turn the ground can hold. Then a spin guard: the front tyres may
    // slip no further than their peak, and less and less, down to opposite lock, as the rear tyres slide. Off with the handbrake.
    const v2 = max(ff * ff, 0.01), lim = min(V.steer, atan(V.base * 0.92 * mu * e.g / v2) + 0.3 * peak(soft)), yr = this.ox * m[3] + this.oy * m[4] + this.oz * m[5];
    const beta = ff > 1 && !this.airborne ? atan2(side, ff) : 0; let want = st * lim, off2 = 0;
    // Yaw damping by steering: compare the turn rate with the one the driver asks for and steer against the difference.
    if (ff > 2 && !this.airborne && !this.hand) { const ask = -st * min(ff * Math.tan(lim) / V.base, 0.92 * mu * e.g / ff), k = 0.3 * sqrt(1.62 / max(e.g, 0.5)) * min(1, (ff - 2) / 4); want += k * (yr - ask); off2 = abs(yr - ask); this.gas = min(this.gas, clamp(1 - (abs(yr - ask) - 0.08) * 4, 0, 1)); }
    if (ff > 0.6 && !this.airborne && !this.hand) {
      const pf = atan2(side + yr * V.zf, ff), ar = -atan2(side + yr * V.zr, ff), F = peak(soft, 0), Q = peak(soft, 1), slack = max(0, 1.6 - ff) * 0.5;
      const A = F * clamp(0.85 - 1.6 * max(0, abs(ar) / Q - 0.75), -1.2, 0.85) + slack, B = F * 0.85 + slack; want = clamp(want, pf - (ar < 0 ? A : B), pf + (ar < 0 ? B : A));
      this.gas = min(this.gas, clamp(1 - (abs(beta) - 0.2) * 3, 0.1, 1));
    }
    want = clamp(want, -V.steer, V.steer); const rate = V.rate * (abs(want) < abs(this.steer) ? 1.6 : 1) * dt * (0.45 + 0.55 / (1 + abs(ff) / 12));
    this.steer += clamp(want - this.steer, -rate, rate);                         // > 0 is right
    this.turnIn = ff > 1.5 ? abs(st) : 0;                                           // while turning, the motors leave grip for the corner
    // Hill hold: comes on at a stop, and then stays on while the tyres spring back. Gas, flight or tyres that
    // really slide end it, and so does a shove to over 1.5 m/s: the spring-back stays below 0.8 m/s.
    let grip = false; for (const w of this.wheels) if (w.contact && hypot(w.ux, w.uy) < 0.9 * RELAX) grip = true;
    const slow = abs(ff) < 0.35 && abs(side) < 0.35; this.hold = !off && this.gas < 0.02 && !this.airborne && (slow || this.hold && grip && hypot(ff, side) < 1.5);
    this.lean = off ? 0 : clamp(+u.lean || 0, -1, 1);
    // Wheelie control: with the front wheels light, less motor torque as the nose rises from the ground (up: how far,
    // turn: how fast), and while the turn rate is off (off2), because light front wheels cannot steer.
    const [A, B, C, E4] = this.wheels, all = A.load + B.load + C.load + E4.load, light = 1 - clamp((A.load + B.load) / max(all, 1) / 0.12, 0, 1), n = C.contact ? C : E4;
    const up = -(m[6] * (n.nx || 0) + m[7] * (n.ny ?? 1) + m[8] * (n.nz || 0)), turn = this.ox * m[0] + this.oy * m[1] + this.oz * m[2];
    if (ff > -0.5 && this.gear > 0 && !this.hand && C.contact | E4.contact) this.gas = min(this.gas, 1 - light * clamp(5 * (up - 0.03) + 2.5 * turn + 8 * off2, 0, 1));
    // Rider weight goes toward the push of the ground: into turns and uphill on side slopes.
    const a = min(1, dt / 0.16), t = off ? 0 : clamp(1.5 * (this.loadX || 0) + 0.25 * st, -1, 1); this.leanX += (t - this.leanX) * a; this.leanZ += (this.lean - this.leanZ) * a;
    const E = max(0, this.energy); this.limp = E > 0 ? 1 : 0.15; if (this.damage > 0.5) this.limp *= 1 - 0.5 * (this.damage - 0.5) / 0.5;
  }

  // One step: move half a step, take the forces there, change the speed, move the other half. Exact for constant gravity,
  // second order for the springs.
  sub(dt) {
    this.turn(dt / 2);
    const V = this.V, m = this.M, e = this.env, W = this.wheels, g = e.g, ux = m[3], uy = m[4], uz = m[5];
    // rider weight shift moves the point the ground forces act about
    const sx = this.leanX * V.shift[0], sz = -this.leanZ * V.shift[1], ex = m[0] * sx + m[6] * sz, ey = m[1] * sx + m[7] * sz, ez = m[2] * sx + m[8] * sz;
    let Fx = 0, Fy = -V.m * g, Fz = 0, Tx = 0, Ty = 0, Tz = 0, Cx = 0, Cy = 0, Cz = 0, touch = 0, drive = 0; const e1 = 0.15;
    const hard = [];
    for (let i = 0; i < 4; i++) {                          // springs first: both sides are needed for the anti-roll bar
      const w = W[i], a = AX[i], R = V.R[a], bx = LX[i] * V.tw[a] / 2, by = R - V.sag[a] - V.cg, bz = a ? V.zr : V.zf;
      const wx = m[0] * bx + m[3] * by + m[6] * bz, wy = m[1] * bx + m[4] * by + m[7] * bz, wz = m[2] * bx + m[5] * by + m[8] * bz;
      const hx = this.cx + wx + ux * w.comp, hy = this.cy + wy + uy * w.comp, hz = this.cz + wz + uz * w.comp;
      const g1 = this.floor(hx + e1, hz, hy), g2 = this.floor(hx - e1, hz, hy), g3 = this.floor(hx, hz + e1, hy), g4 = this.floor(hx, hz - e1, hy);
      let nx = (g2 - g1) / (2 * e1), nz = (g4 - g3) / (2 * e1); const L = 1 / sqrt(1 + nx * nx + nz * nz), ny = L; nx *= L; nz *= L;
      const h = (g1 + g2 + g3 + g4) / 4, un = ux * nx + uy * ny + uz * nz; w.nx = nx; w.ny = ny; w.nz = nz; w.un = un;
      let x = un > 0.5 ? (R - ((this.cx + wx - hx) * nx + (this.cy + wy - h) * ny + (this.cz + wz - hz) * nz)) / un : -1;
      w.over = x - V.travel[a]; w.rate = 0;
      if (x > 0) { x = min(x, V.travel[a]); w.contact = true; }
      else { w.contact = false; x = max(0, w.comp - 2.5 * dt); w.ux = w.uy = 0; }
      w.comp = x; w.rx = wx + ux * x - nx * R; w.ry = wy + uy * x - ny * R; w.rz = wz + uz * x - nz * R;
      if (un <= 0.5) {                                      // on its side or upside down: the tyre is a rigid disc
        const ax = m[0] * nx + m[1] * ny + m[2] * nz, sd = sqrt(max(0, 1 - ax * ax)), re = R * sd + V.wid[a] / 2 * abs(ax); w.over = re - (hy - h) * ny;
        if (w.over > 0) { w.rx = wx + ux * x - nx * re; w.ry = wy + uy * x - ny * re; w.rz = wz + uz * x - nz * re; hard.push(w); } }
      w.gx = this.cx + w.rx; w.gy = this.cy + w.ry; w.gz = this.cz + w.rz;
    }
    for (let i = 0; i < 4; i++) {
      const w = W[i], a = AX[i], R = V.R[a]; let Tm = 0, Tb = 0, fx = 0, N = 0;
      // motor: constant torque, then constant power, then the speed limit
      const om = abs(w.omega), F0 = V.F0 * (a ? 1 - V.split : V.split) / 2, share = a ? 1 - V.split : V.split, vw = om * R, top = this.gear > 0 ? V.vmax : 5;
      if (this.gas > 0) { Tm = min(F0, V.P * share / 2 / max(vw, 0.5)) * R * this.gas * this.limp * clamp((top - vw * (w.omega * this.gear > 0 ? 1 : 0)) / (0.06 * top), 0, 1);
        const s = w.ux * this.gear > 0 ? hypot(w.ux, w.uy * 0.8) / RELAX : 0, sp = peak(w.soft, a); if (!this.hand && w.contact) Tm = min(Tm, (1.25 * w.mu + w.roll) * w.load * R + 0.02 * F0 * R * this.gas) * clamp(1 - (s - 0.8 * sp * (1 - 0.45 * this.turnIn)) * 9, 0, 1); else if (!w.contact) Tm *= 0.35; Tm *= this.gear; }
      Tb = this.brake * V.brake * V.m * 9.81 / 2 * (a ? 1 - V.bf : V.bf) * R;
      if (Tb && !this.hand && abs(this.vf) > 0.5) {       // brake-lock control, also while the wheel is off the ground
        const ls = w.contact ? -w.ux * sign(w.omega || this.vf) / RELAX : 1 - w.omega * R / this.vf; Tb = min(Tb, w.contact ? 1.25 * w.mu * w.load * R : Tb) * clamp(1 - (ls - peak(w.soft, a)) * 6, 0, 1); }
      if (this.hand && a) { Tb = V.brake * V.m * 9.81 / 2 * R; Tm = 0; } if (this.hold || this.state === 'crashed') Tb += V.m * 9.81 * 0.3 * R;
      const st = a ? 0 : this.steer ? atan(V.base / (V.base / Math.tan(this.steer) - LX[i] * V.tw[0] / 2)) : 0; w.steer = -st;   // Ackermann
      let Tr = Tb;
      if (w.contact) {
        const { nx, ny, nz, rx, ry, rz } = w, vx = this.vx + this.oy * rz - this.oz * ry, vy = this.vy + this.oz * rx - this.ox * rz, vz = this.vz + this.ox * ry - this.oy * rx;
        const k = V.k[a], c = V.c[a], o = W[i ^ 1], rate = -(vx * nx + vy * ny + vz * nz) / w.un, bs = max(0, w.comp - 0.75 * V.travel[a]);
        let Fs0 = this.airborne && (this.into = max(this.into, rate * w.un)), Fs = k * w.comp + 7 * k * bs + V.arb * k * (w.comp - (o.contact ? o.comp : 0)) + c * (rate > 0 ? 0.32 : 0.5) * rate + (bs > 0 ? c * 0.9 * rate : 0);
        N = clamp(Fs, 0, V.m * 9.81 * 12) / max(w.un, 0.5); touch++;
        if (w.over > 0) hard.push(w);
        // tyre axes on the ground plane
        const cs = cos(st), sn = sin(st); let fxw = -m[6] * cs + m[0] * sn, fyw = -m[7] * cs + m[1] * sn, fzw = -m[8] * cs + m[2] * sn;
        let d = fxw * nx + fyw * ny + fzw * nz; fxw -= d * nx; fyw -= d * ny; fzw -= d * nz; d = 1 / max(hypot(fxw, fyw, fzw), 1e-6); fxw *= d; fyw *= d; fzw *= d;
        const lx = fyw * nz - fzw * ny, ly = fzw * nx - fxw * nz, lz = fxw * ny - fyw * nx;             // right
        const vl = vx * fxw + vy * fyw + vz * fzw, vs = vx * lx + vy * ly + vz * lz, sl = w.omega * R - vl, Vr = max(abs(vl), abs(w.omega * R));
        // Rolling brings fresh rubber into the patch and wipes the deflection out. A locked wheel brings none: it stays elastic up to
        // 70% of the peak and slides from there on (elasto-plastic friction, Dupont 2002), so a parked vehicle does not creep.
        const sp = peak(w.soft, a), s0 = hypot(w.ux, w.uy) / RELAX, held = w.omega === 0;
        const q = 1 / (1 + max(min(Vr, 2 * abs(w.omega * R)), Vr * clamp((s0 / sp - 0.7) / 0.3, 0, 1)) * dt / RELAX); let ox = w.ux, oy = w.uy; w.ux = (ox + sl * dt) * q; w.uy = (oy - vs * dt) * q;
        let s = hypot(w.ux, w.uy) / RELAX; if (s > 1) { w.ux /= s; w.uy /= s; s = 1; }
        // Values above the peak stand for sliding, not for bent rubber. As a locked wheel stops sliding they fade within 0.02 s (estimate),
        // and only the elastic part springs back.
        if (held && s > sp) { const k = 1 - (1 - sp / s) * (1 - exp(-dt / 0.02)) * max(0, 1 - hypot(sl, vs) / 0.5); w.ux *= k; w.uy *= k; ox *= k; oy *= k; s *= k; }
        const lim = w.mu * N, f = s > 1e-9 ? lim * shape(s, sp, w.soft) / (s * RELAX) : lim * 2 / (sp * RELAX);
        const slow = (held ? 1.8 : max(0, 1 - Vr / 1.5) * 0.9) * sqrt(lim * 2 / (sp * RELAX) * V.m / 4);                 // carcass damping, matters only near rest
        fx = f * w.ux + slow * (w.ux - ox) / dt * (held ? 1 : 0.25); let fy = f * w.uy + slow * (w.uy - oy) / dt; const F = hypot(fx, fy); if (F > lim) { fx *= lim / F; fy *= lim / F; }
        Tr += N * R * min(w.roll, HYST);
        // Soil drag against the travel, on top of the friction circle; more when a slipping tyre digs in. A locked wheel makes no rut
        // by rolling: mu alone describes a dragged wheel. Near rest it fades, so that it can never push the vehicle backward.
        const soil = N * (max(0, w.roll - HYST) + 0.12 * w.soft * max(0, s - sp)), av = abs(vl), fs = -sign(vl) * min(soil * min(1, abs(w.omega * R) / max(av, 1e-6)), 0.3 * V.m / 4 / dt * av);
        const fl = fx + fs, X = fl * fxw + fy * lx + N * nx, Y = fl * fyw + fy * ly + N * ny, Z = fl * fzw + fy * lz + N * nz, qx = rx - ex, qy = ry - ey, qz = rz - ez;
        Fx += X; Fy += Y; Fz += Z; Tx += qy * Z - qz * Y; Ty += qz * X - qx * Z; Tz += qx * Y - qy * X; Cx += X; Cy += Y; Cz += Z;
        w.slip = clamp((s - 0.6 * sp) / (1.2 * sp), 0, 1); w.vs = hypot(sl, vs);
      } else { w.slip = 0; w.vs = 0; Tr += 0.4; }
      w.load = N; const I = V.Iw[a], o0 = w.omega; let o1 = o0 + (Tm - fx * R) / I * dt; const dr = Tr / I * dt; o1 = abs(o1) <= dr ? 0 : o1 - sign(o1) * dr;
      w.omega = clamp(o1, -250, 250); const re = I * (w.omega - o0) / dt * (w.contact ? 1 : 1); Tx += re * m[0]; Ty += re * m[1]; Tz += re * m[2];
      w.spin += w.omega * dt; drive += abs(Tm * w.omega); w.travel = w.comp / V.travel[a]; w.y = R - V.sag[a] + w.comp;
    }
    this.contacts = touch; this.power = drive;
    { const f = hypot(Cx, Cy, Cz) > 0.05 * V.m * g ? clamp((Cx * m[0] + Cy * m[1] + Cz * m[2]) / max(Cx * ux + Cy * uy + Cz * uz, 0.2 * V.m * g), -1, 1) : 0; this.loadX = (this.loadX || 0) + (f - (this.loadX || 0)) * min(1, dt / 0.1); }
    // air
    const wind = (e.wind || 0) * 0.67, ax = this.vx - wind, as = 0.5 * (e.rho || 0) * V.CdA * hypot(ax, this.vy, this.vz); Fx -= as * ax; Fy -= as * this.vy; Fz -= as * this.vz;
    if (!touch && this.state !== 'crashed' && this.airTime > 0.05) {        // flight: gyro unit turns the body level with the ground ahead, lean moves the nose
      const px = this.cx + this.vx * 0.6, pz = this.cz + this.vz * 0.6, d = 1.5, G0 = this.data.ground, sx1 = (G0(px + d, pz) - G0(px - d, pz)) / (2 * d), sz1 = (G0(px, pz + d) - G0(px, pz - d)) / (2 * d);
      const l = 0.7, tl = this.lean * 0.5; let nx = -sx1 * l - m[6] * tl, ny = 1, nz = -sz1 * l - m[8] * tl; const q = 1 / hypot(nx, ny, nz); nx *= q; ny *= q; nz *= q;
      // it also turns the nose toward the direction of travel, so the wheels land rolling straight
      const ahead = -(this.vx * m[6] + this.vz * m[8]), side = this.vx * m[0] + this.vz * m[2], y = ahead > 3 ? -atan2(side, ahead) * 9 : 0, wy = this.ox * ux + this.oy * uy + this.oz * uz, t = y - wy * (ahead > 3 ? 5.5 : 1.5) + wy * 3.2;
      let X = (uy * nz - uz * ny) * 5 - this.ox * 3.2 + ux * t, Y = (uz * nx - ux * nz) * 5 - this.oy * 3.2 + uy * t, Z = (ux * ny - uy * nx) * 5 - this.oz * 3.2 + uz * t; const I = V.I, k = hypot(X, Y, Z) * I[0], s = k > V.gyro ? V.gyro / k : 1;
      Tx += X * I[0] * s; Ty += Y * I[0] * s; Tz += Z * I[0] * s;
    }
    this.vx += Fx / V.m * dt; this.vy += Fy / V.m * dt; this.vz += Fz / V.m * dt; this.spinBy(Tx * dt, Ty * dt, Tz * dt);
    this.contact(hard, dt); this.rock(dt);
    this.turn(dt / 2);
  }
  turn(dt) {                                              // move, turn, and keep angular momentum while turning
    let m = this.M; const I = this.V.I, s = hypot(this.ox, this.oy, this.oz); if (s > 14) { const k = 14 / s; this.ox *= k; this.oy *= k; this.oz *= k; }
    const sp = hypot(this.vx, this.vy, this.vz); if (sp > 120) { const k = 120 / sp; this.vx *= k; this.vy *= k; this.vz *= k; }
    this.cx += this.vx * dt; this.cy += this.vy * dt; this.cz += this.vz * dt;
    const { ox, oy, oz } = this, a = (ox * m[0] + oy * m[1] + oz * m[2]) * I[0], b = (ox * m[3] + oy * m[4] + oz * m[5]) * I[1], c = (ox * m[6] + oy * m[7] + oz * m[8]) * I[2];
    const lx = a * m[0] + b * m[3] + c * m[6], ly = a * m[1] + b * m[4] + c * m[7], lz = a * m[2] + b * m[5] + c * m[8];
    const [x, y, z, w] = this.q, h = dt / 2; let X = x + h * (ox * w + oy * z - oz * y), Y = y + h * (oy * w + oz * x - ox * z), Z = z + h * (oz * w + ox * y - oy * x), Q = w - h * (ox * x + oy * y + oz * z);
    const l = 1 / hypot(X, Y, Z, Q); this.q[0] = X * l; this.q[1] = Y * l; this.q[2] = Z * l; this.q[3] = Q * l; this.basis(); m = this.M; this.ox = this.oy = this.oz = 0; this.spinBy(lx, ly, lz);
  }
  bang(v, limit, why) {                                   // damage from an impact; a hard one ends the run
    if (v > 0.8) { this.impact = max(this.impact, v); if (v > 1.5) this.impacts++; }
    if (this.state === 'crashed') return; const t = v / limit; if (t > 0.6) this.damage += (min(t, 1) - 0.6) * 0.9;
    if (t >= 1 || this.damage >= 1) this.crash(t >= 1 ? why : 'Too many hard hits. The suspension broke.', v);
  }
  crash(why, into = 0) { if (this.state === 'crashed') return; const v = hypot(this.vx, this.vy, this.vz);
    this.hit = { v: max(v, into), into, vx: this.vx, vy: this.vy, vz: this.vz, J: 0.5 * this.V.m * v * v, x: this.x, y: this.y, z: this.z }; this.state = 'crashed'; this.why = why; }
  contact(hard, dt) {                                     // frame, handlebars, cage, rider and bottomed wheels against the ground
    const V = this.V, m = this.M, P = this.P ||= []; let n = 0, rubV = 2; this.scrape = 0;
    const put = (rx, ry, rz, nx, ny, nz, pen, mu, kind) => { const p = P[n] ||= {}; n++; const vx = this.vx + this.oy * rz - this.oz * ry, vy = this.vy + this.oz * rx - this.ox * rz, vz = this.vz + this.ox * ry - this.oy * rx;
      Object.assign(p, { rx, ry, rz, nx, ny, nz, mu, kind, jn: 0, tx: 0, ty: 0, tz: 0, K: this.give(rx, ry, rz, nx, ny, nz), v0: -(vx * nx + vy * ny + vz * nz), bias: min(0.4, max(0, pen - 0.01) * 8) });
      if (kind === 1) { const s = hypot(vx + p.v0 * nx, vy + p.v0 * ny, vz + p.v0 * nz); if (s > rubV) { rubV = s; const g = this.grind ||= {}; g.t = this.clock; g.x = this.cx + rx; g.y = this.cy + ry; g.z = this.cz + rz; g.v = s; } } };
    for (const w of hard) put(w.rx, w.ry, w.rz, w.nx, w.ny, w.nz, w.over, w.un <= 0.5 ? 0.5 : 0, 0);
    const low = this.cy - this.data.ground(this.cx, this.cz);
    if (low < 2.6 || m[4] < 0.5 || this.contacts < 4 || true) for (let i = 0; i < V.body.length; i++) { const [a, b, c] = V.body[i], y = b - V.cg, rx = m[0] * a + m[3] * y + m[6] * c, ry = m[1] * a + m[4] * y + m[7] * c, rz = m[2] * a + m[5] * y + m[8] * c, X = this.cx + rx, Y = this.cy + ry, Z = this.cz + rz;
      if (ry > 0.4 && Y > this.cy && low > 0.4 && m[4] > 0.7) continue;
      const h = this.floor(X, Z, Y); if (Y > h) continue; const e = 0.2, gx = (this.floor(X - e, Z, Y) - this.floor(X + e, Z, Y)) / (2 * e), gz = (this.floor(X, Z - e, Y) - this.floor(X, Z + e, Y)) / (2 * e), L = 1 / hypot(gx, 1, gz);
      put(rx, ry, rz, gx * L, L, gz * L, (h - Y) * L, 0.55, i === V.head ? 2 : 1); }
    if (!n) return; let worst = 0, head = 0; for (let i = 0; i < n; i++) { const p = P[i]; if (p.kind === 2) head = max(head, p.v0); worst = max(worst, p.v0); if (p.kind) this.scrape = 1; }
    for (let it = 0; it < 6; it++) for (let i = 0; i < n; i++) { const p = P[i], { rx, ry, rz, nx, ny, nz } = p;
      let vx = this.vx + this.oy * rz - this.oz * ry, vy = this.vy + this.oz * rx - this.ox * rz, vz = this.vz + this.ox * ry - this.oy * rx, vn = vx * nx + vy * ny + vz * nz;
      const j = max(-p.jn, (p.bias - vn) / p.K); p.jn += j; this.push(j * nx, j * ny, j * nz, rx, ry, rz); if (!p.mu) continue;
      vx = this.vx + this.oy * rz - this.oz * ry; vy = this.vy + this.oz * rx - this.ox * rz; vz = this.vz + this.ox * ry - this.oy * rx; vn = vx * nx + vy * ny + vz * nz; vx -= vn * nx; vy -= vn * ny; vz -= vn * nz; const t = hypot(vx, vy, vz); if (t < 1e-6) continue;
      const kt = this.give(rx, ry, rz, vx / t, vy / t, vz / t); let X = p.tx - vx / kt, Y = p.ty - vy / kt, Z = p.tz - vz / kt; const l = hypot(X, Y, Z), M = p.mu * p.jn, k = l > M ? M / l : 1; X *= k; Y *= k; Z *= k;
      this.push(X - p.tx, Y - p.ty, Z - p.tz, rx, ry, rz); p.tx = X; p.ty = Y; p.tz = Z; }
    if (worst > 1.5) G.knock?.(this, 'ground', worst, -1, this.x, this.y, this.z);
    if (head > V.headHard) this.bang(max(head, V.hard * head / V.headHard), V.hard, `The rider hit the ground at ${(head * KMH).toFixed(0)} km/h.`);
    else this.bang(worst, V.hard, `Hit the ground at ${worst.toFixed(1)} m/s. The frame takes up to ${V.hard}.`);
  }
  rock(dt) {                                              // solid rocks: upright cylinders against spheres on the wheels and frame
    if (!this.near.length) return; const V = this.V, m = this.M, R0 = V.R[0];
    for (const o of this.near) { if (o.h <= 0.6 * R0) continue; const dx = this.cx - o.x, dz = this.cz - o.z, far = o.r + V.radius + 0.6; if (dx * dx + dz * dz > far * far || this.cy > o.y + 3) continue;
      for (let i = 0; i < 4 + V.solid.length; i++) { let a, b, c, r; if (i < 4) { const w = this.wheels[i]; a = w.x; b = w.y; c = w.z; r = w.r * 0.94; } else [a, b, c, r] = V.solid[i - 4]; b -= V.cg;
        const px = m[0] * a + m[3] * b + m[6] * c, py = m[1] * a + m[4] * b + m[7] * c, pz = m[2] * a + m[5] * b + m[8] * c, X = this.cx + px, Y = this.cy + py, Z = this.cz + pz;
        let qx = X - o.x, qz = Z - o.z; const d = hypot(qx, qz) || 1e-6, top = Y > o.y; let nx, ny, nz, pen;
        if (d < o.r) { if (top) { nx = 0; ny = 1; nz = 0; pen = o.y + r - Y; if (i < 4) continue; } else { nx = qx / d; nz = qz / d; ny = 0; pen = o.r - d + r; } }
        else { const hx = X - (o.x + qx / d * o.r), hz = Z - (o.z + qz / d * o.r), hy = top ? Y - o.y : 0, l = hypot(hx, hy, hz) || 1e-6; pen = r - l; nx = hx / l; ny = hy / l; nz = hz / l; }
        if (pen <= 0) continue; const rx = px - nx * r, ry = py - ny * r, rz = pz - nz * r; hitAt(this, null, rx, ry, rz, 0, 0, 0, nx, ny, nz, 0.4, 0.1);
        G.knock?.(this, 'rock', T3[0], i, X, Y, Z); this.bang(T3[0], V.bump, `Hit a rock at ${(T3[0] * KMH).toFixed(0)} km/h.`); const k = min(pen, 0.25) * 0.3; this.cx += nx * k; this.cy += ny * k; this.cz += nz * k; } }
  }
  after(dt) {
    this.clock += dt; if (this.held > 0) this.held--;
    const V = this.V, was = this.airborne; if (this.state === 'crashed') { this.gas = 0; }
    if (this.contacts === 0 && !this.scrape && !this.held) { this.airTime += dt; if (this.airTime > 0.06) this.airborne = true; }
    else { if (was) { this.lastAir = this.airTime; this.landings++; this.touch = this.into; this.bang(this.into, V.hard, `Landed at ${this.into.toFixed(1)} m/s. The suspension takes up to ${V.hard}.`); } this.airTime = 0; this.airborne = false; }
    this.energy = max(0, this.energy - (this.power / 0.85 + 60) * dt / V.batt); this.dist += hypot(this.vx, this.vz) * dt;
    let om = 0, s = 0; for (const w of this.wheels) { om = max(om, abs(w.omega) * w.r); s = max(s, w.slip * min(1, w.vs / 0.8)); } this.rpm = clamp(om / V.vmax, 0, 1); this.slip += (s - this.slip) * min(1, dt / 0.06);
    this.basis(); this.pose();
    if (this.state !== 'crashed') { this.state = this.speed > 0.15 || this.airborne ? 'moving' : 'ready';
      if (this.M[4] < 0.35 && this.contacts < 3 && this.speed < 2) { this.flipT += dt; if (this.flipT > 1.2) this.crash('Rolled over.'); } else this.flipT = max(0, this.flipT - dt);
      const H = (this.data.HALF || 1e9) - 6; if (abs(this.x) > H || abs(this.z) > H) this.crash('Left the mapped area.'); }
    if (!Number.isFinite(this.cx + this.cy + this.cz + this.q[0] + this.ox)) this.reset(0, 0, 0);
  }
}
// one impulse between a and b (b null: fixed object) at offsets r and s; n points toward a. T3[0] = closing speed
function hitAt(a, b, rx, ry, rz, sx, sy, sz, nx, ny, nz, mu, rest) {
  const vel = (c, x, y, z) => c ? [c.vx + (c.oy || 0) * z - (c.oz || 0) * y, c.vy + (c.oz || 0) * x - (c.ox || 0) * z, c.vz + (c.ox || 0) * y - (c.oy || 0) * x] : [0, 0, 0];
  const A = vel(a, rx, ry, rz), B = vel(b, sx, sy, sz), v = [A[0] - B[0], A[1] - B[1], A[2] - B[2]], vn = v[0] * nx + v[1] * ny + v[2] * nz; T3[0] = max(0, -vn); if (vn >= 0) return;
  const K = (c, x, y, z, i, j, k) => c ? c.give ? c.give(x, y, z, i, j, k) : 1 / c.mass : 0, P = (c, x, y, z, i, j, k) => { if (!c) return; if (c.push) c.push(i, j, k, x, y, z); else { c.vx += i / c.mass; c.vy += j / c.mass; c.vz += k / c.mass; } };
  const j = -(1 + (vn < -1 ? rest : 0)) * vn / (K(a, rx, ry, rz, nx, ny, nz) + K(b, sx, sy, sz, nx, ny, nz)); let tx = v[0] - vn * nx, ty = v[1] - vn * ny, tz = v[2] - vn * nz; const t = hypot(tx, ty, tz) || 1; tx /= t; ty /= t; tz /= t;
  const f = min(mu * j, t / (K(a, rx, ry, rz, tx, ty, tz) + K(b, sx, sy, sz, tx, ty, tz))); P(a, rx, ry, rz, j * nx - f * tx, j * ny - f * ty, j * nz - f * tz); P(b, sx, sy, sz, f * tx - j * nx, f * ty - j * ny, f * tz - j * nz);
}
function quat(X, Y, Z) { const t = X[0] + Y[1] + Z[2]; let q;
  if (t > 0) { const s = sqrt(t + 1) * 2; q = [(Y[2] - Z[1]) / s, (Z[0] - X[2]) / s, (X[1] - Y[0]) / s, s / 4]; }
  else if (X[0] > Y[1] && X[0] > Z[2]) { const s = sqrt(1 + X[0] - Y[1] - Z[2]) * 2; q = [s / 4, (Y[0] + X[1]) / s, (Z[0] + X[2]) / s, (Y[2] - Z[1]) / s]; }
  else if (Y[1] > Z[2]) { const s = sqrt(1 + Y[1] - X[0] - Z[2]) * 2; q = [(Y[0] + X[1]) / s, s / 4, (Z[1] + Y[2]) / s, (Z[0] - X[2]) / s]; }
  else { const s = sqrt(1 + Z[2] - X[0] - Y[1]) * 2; q = [(Z[0] + X[2]) / s, (Z[1] + Y[2]) / s, s / 4, (X[1] - Y[0]) / s]; }
  const l = hypot(...q); return q.map(v => v / l); }

// ---------- drone ----------
const NOAIR = 'There is no air here. The rotors spin, but they have nothing to push down, so the drone cannot lift off.';
class Drone {
  constructor({ data, env, seed = 1 }) {
    this.kind = 'drone'; this.data = data; this.env = env; this.mass = Sim.V.m; this.radius = 0.62; this.wheels = []; this.q = [0, 0, 0, 1]; this.near = []; this.nx = 1e9; this.nz = 0;
    this.craft = new Sim.Craft((x, z) => { let h = data.ground(x, z); for (const o of this.near) if (hypot(x - o.x, z - o.z) < o.r && this.craft?.y > o.y - 0.2) h = max(h, o.y); return h; }, Sim.envFor(env), G.rng ? G.rng(seed) : Math.random);
    this.reset(0, 0, 0);
  }
  look(x, z) { if (hypot(x - this.nx, z - this.nz) > 2) { this.nx = x; this.nz = z; this.near = (this.data.rocks ? this.data.rocks(x, z, 5) : []).map(o => ({ x: o.x, z: o.z, r: o.r, y: this.data.ground(o.x, o.z) + (o.h ?? o.r) })); } }
  reset(x, z, yaw = 0) { this.nx = 1e9; this.look(x, z); this.craft.y = 1e9; this.craft.reset(x, z, yaw); Object.assign(this, { airTime: 0, lastAir: 0, landings: 0, impact: 0, impacts: 0, damage: 0, touch: 0, slip: 0 }); this.pull(); return this; }
  recover() { const c = this.craft, E = c.E; let { x, z } = c; for (const o of this.near) { const d = hypot(x - o.x, z - o.z) || 0.01; if (d < o.r + 0.9) { x = o.x + (x - o.x) / d * (o.r + 0.9); z = o.z + (z - o.z) / d * (o.r + 0.9); } } this.reset(x, z, c.yaw); c.E = E; this.pull(); return this; }
  step(dt, u = {}) {
    const c = this.craft, n = v => clamp(+v || 0, -1, 1), was = c.state; this.impact = 0; this.look(c.x, c.z); this.shove();
    c.step(dt, { fwd: n(u.fwd), right: n(u.right), up: n(u.up), turn: n(u.turn), manual: !!u.manual });
    if (c.state === 'flying') { for (const o of this.near) { const d = hypot(c.x - o.x, c.z - o.z); if (d < o.r + 0.45 && c.y < o.y - 0.02) { c.touch = hypot(c.vx, c.vz); c.crash('Flew into a rock.'); break; } }
      const H = (this.data.HALF || 1e9) - 6; if (c.state === 'flying' && (abs(c.x) > H || abs(c.z) > H)) c.crash('Left the mapped area.'); }
    if (was === 'flying' && c.state !== 'flying') { this.landings++; this.lastAir = this.airTime; this.touch = c.touch; this.impact = c.state === 'crashed' ? c.hit.v : c.touch; this.impacts++; }
    this.airTime = c.state === 'flying' ? this.airTime + dt : 0; this.pull();
  }
  shove() { const c = this.craft; c.vx = this.vx; c.vy = this.vy; c.vz = this.vz; if (this.moved) { c.x = this.x; c.y = max(this.y, c.ground(this.x, this.z)); c.z = this.z; this.moved = false; } }
  pull() { const c = this.craft; Object.assign(this, { x: c.x, y: c.y, z: c.z, vx: c.vx, vy: c.vy, vz: c.vz, yaw: c.yaw, pitch: -c.pitch, roll: c.roll, speed: hypot(c.vx, c.vy, c.vz), airborne: c.state === 'flying', state: { landed: 'ready', flying: 'moving', crashed: 'crashed' }[c.state],
      energy: c.E / Sim.V.battWh, rpm: c.env.rpm > 0 ? clamp(c.rpm / c.env.rpm, 0, 1) : 0, hit: c.hit, why: c.why || (c.env.rho > 0 ? '' : NOAIR), canFly: c.canFly() });
    const a = c.yaw / 2, b = -c.pitch / 2, d = -c.roll / 2, A = cos(a), B = cos(b), D = cos(d), X = sin(b), Y = sin(a), Z = sin(d); this.q[0] = X * A * D + B * Y * Z; this.q[1] = B * Y * D - X * A * Z; this.q[2] = B * A * Z - X * Y * D; this.q[3] = B * A * D + X * Y * Z; }   // yaw, then pitch, then roll
  give() { return 1 / this.mass; }
  push(x, y, z) { this.vx += x / this.mass; this.vy += y / this.mass; this.vz += z / this.mass; }
  bang(v, limit, why) { this.impact = max(this.impact, v); if (this.state !== 'crashed' && v > 1.5) { const c = this.craft; c.vx = this.vx; c.vy = this.vy; c.vz = this.vz; c.touch = v; c.crash(why); this.pull(); } }
}

G.makeVehicle = (kind, o) => kind === 'drone' ? new Drone(o) : new Ground(kind, o);

// Vehicle against vehicle: js/crash.js
G.Ground = Ground; G.SPEC = SPEC;                        // SPEC: loaded for Earth
G.vehicleSpec = specFor;                                // (kind, env): with the driver's mass for that world
}
