// The player on foot in a spacesuit: physics (runs in Node), mount and dismount rules, and the astronaut model.
// SI units. x east, y up, z south. walker.x,y,z is the point on the ground between the boots. yaw 0 faces north (-z).
//
// Where the numbers come from (full list with links in G.WALKER.sources, guesses in G.WALKER.estimates):
//  - Walk to run change at Froude number v^2 / (g L) = 0.5 (Kram, Domingo and Ferris 1997). Suited Apollo crews changed
//    near 0.36 to 0.48 (Carr and McGee 2009); unsuited people in real lunar gravity near 1.39 (De Witt 2014).
//  - Pressure suit: Apollo A7LB with backpack, 96 kg full, 7 h of life support plus 30 min of backup oxygen.
//  - Jump: a short tap on the Moon gives John Young's Apollo 16 jump, 1.17 m/s, 0.42 m, 1.45 s. Holding pushes from deeper knees.
// In the air only gravity and air drag act. A person who has left the ground cannot steer.
{
globalThis.G ??= {};
const { sqrt, abs, min, max, hypot, sin, cos, atan2, exp, PI, sign, floor: fl } = Math;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v, num = v => Number.isFinite(+v) ? +v : 0, GE = 9.81;
const S = (label, url) => ({ label, url });

const LEG = 0.945, BODY = 75, HEIGHT = 1.75;             // leg = height / 1.85 as in Carr and McGee
const FR = 0.5, FR_TOP = 3.2;                            // Froude number at the walk-run change, and at top speed (estimate)
const R = 0.36, STEP = 0.35, REACH = 0.12;               // body radius, highest step taken without jumping, how far legs follow falling ground
const PMAX = 1500, PREST = 140, PMEAN = 270;             // W of body heat output: hardest steady effort, standing, mean of a moonwalk
const PUSH = 1600;                                       // N, both legs together
const SUITS = {
  // tap, full: how far the legs push in a short and in a full jump, m. cost: extra effort of moving the joints
  pressure: { name: 'Pressure suit', mass: 96, hours: 7, tap: 0.0884, full: 0.20, cost: 1.2, stride: 0.66 },
  cold: { name: 'Heated suit', mass: 35, hours: 7, tap: 0.09, full: 0.20, cost: 1.15, stride: 0.76 },
  light: { name: 'Light training suit', mass: 25, hours: 7, tap: 0.18, full: 0.35, cost: 1, stride: 0.92 },
  none: { name: 'Indoor clothes', mass: 2, hours: 7, tap: 0.18, full: 0.35, cost: 1, stride: 0.95, radius: 0.25 }   // env.suit = 'none', for pressurised rooms only
};
const BACKUP = 1800;                                     // s of emergency oxygen after the main supply

// Speeds and jump for one world, in plain numbers. Everything the walker does follows from these.
const walkFacts = env => {
  const g = env.g, rho = env.rho || 0, breathable = env.breathable ?? (env.suit === 'none' || abs(g - GE) < 0.06);
  const suit = SUITS[env.suit] || (rho < 0.6 ? SUITS.pressure : g < 6 ? SUITS.cold : SUITS.light), m = BODY + suit.mass;
  const walkRun = sqrt(FR * g * LEG), perMetre = 4 * m * g / GE * suit.cost;
  const run = max(walkRun * 1.15, min(sqrt(FR_TOP * g * LEG), (PMAX - PREST) / perMetre));
  const launch = d => sqrt(max(0.04, 2 * d * (PUSH / m - g)));
  const jump = launch(suit.full), tap = launch(suit.tap), k = sqrt(BODY / m);
  const T = 0.37 * (GE / g) ** 0.45, contact = min(0.27, T * 0.73);  // time of one running step, and the part with a boot on the ground
  return { g, rho, suit, breathable, mass: m, walkRun, walk: walkRun * 0.95, run, perMetre, tap, jump, jumpHeight: jump * jump / 2 / g, airTime: 2 * jump / g,
    safe: 6 * k, fatal: 12 * k, stepTime: T, contact, flight: T - contact, lope: g < 2.5 };
};

G.WALKER = {
  name: 'On foot', leg: LEG, radius: R, step: STEP, eye: 1.70, suits: SUITS, facts: walkFacts,
  sources: [
    S('Kram, Domingo and Ferris 1997: walk to run change in reduced gravity, Froude number about 0.5', 'https://ntrs.nasa.gov/citations/20040173033'),
    S('Carr and McGee 2009: gaits of 12 Apollo astronauts, suit masses, leg lengths', 'https://pmc.ncbi.nlm.nih.gov/articles/PMC2719915/'),
    S('De Witt and others 2014: walk to run change in real lunar gravity, 1.42 m/s without a suit', 'https://cob.silverchair.com/jeb/article-pdf/1883454/3200.pdf'),
    S('Apollo 11 Lunar Surface Journal: gaits, speeds and stopping on the Moon', 'https://www.nasa.gov/wp-content/uploads/static/history/alsj/a11/a11.gaits.html'),
    S('Lunar Networks, quoting the Apollo Lunar Surface Journal: John Young jumped 0.42 m, 1.45 s off the ground', 'https://lunarnetworks.blogspot.com/2012/04/forty-years-ago-big-ol-navy-salute.html'),
    S('Apollo A7LB suit: 96 kg, 7 hours of life support, 30 minutes of backup', 'https://en.wikipedia.org/wiki/Apollo/Skylab_spacesuit'),
    S('Connolly and Carrier 2023: 776 Apollo bootprints, mean depth 7.6 mm', 'https://ntrs.nasa.gov/api/citations/20220018853/downloads/LPSC%202023%20Abstract_Connolly_Carrier_v2.pdf')],
  estimates: ['Top running speed, set at Froude number 3.2 and a body output of 1,500 W', 'Leg push of 1,600 N, and knee travel in a full jump', 'Running step time in low gravity',
    'Masses of the heated suit (35 kg) and the light training suit (25 kg)', 'Speed loss on slopes and in soft ground', 'Landing speeds that hurt: from 6 m/s without a suit, less with the extra suit mass',
    'Body heat output while walking and running, tuned to Apollo values of 326 to 429 W']
};

class Walker {
  constructor({ data, env, seed = 1 }) {
    Object.assign(this, { kind: 'walker', data, env, seed, radius: R, near: [], extra: [], vehicles: [], carrying: null });
    this.f = walkFacts(env); this.suit = this.f.suit; this.radius = this.f.suit.radius || R; this.mass = this.f.mass; this.lim = (data.HALF || 1536) - 56; this.reset(0, 0, 0);
  }
  reset(x = 0, z = 0, yaw = 0) {
    Object.assign(this, { x: num(x), z: num(z), yaw: num(yaw), pitch: 0, vx: 0, vy: 0, vz: 0, grounded: true, gait: 0, cadence: 0, stance: 0.6, stepLength: 0, lift: 0, speed: 0, state: 'idle', why: '', hit: null,
      air: 1, reserve: BACKUP, health: 1, power: PREST, airTime: 0, lastAir: 0, top: 0, jumpHeight: 0, crouch: 0, landT: 9, impact: 0, stun: 0, slip: 0, ax: 0, az: 0, turn: 0, steps: 0, foot: null, lastFoot: null, dist: 0, held: false, fwd: 0, side: 0 });
    this.x = clamp(this.x, -this.lim, this.lim); this.z = clamp(this.z, -this.lim, this.lim); this.nx = 1e9; this.look(); this.free(); this.y = this.floor(this.x, this.z, 1e9); this.safe = [this.x, this.z]; return this;
  }
  // Stand up again on the last firm place. Keeps the air that is left, but never less than a tenth.
  recover() { const { air, yaw, carrying, dist, safe } = this; this.reset(safe[0], safe[1], yaw); this.air = max(air, 0.1); this.dist = dist; this.carrying = carrying; return this; }
  refill(dt = 1e9) { this.air = min(1, this.air + dt / 20); this.reserve = min(BACKUP, this.reserve + dt * 180); this.health = min(1, this.health + dt / 30); }   // full in 20 s, quicker than real life
  look() { if (hypot(this.x - this.nx, this.z - this.nz) < 1.5) return; this.nx = this.x; this.nz = this.z;
    this.near = (this.data.rocks ? this.data.rocks(this.x, this.z, 4) : []).map(o => ({ x: o.x, z: o.z, r: o.r, h: o.h ?? o.r, y: this.data.ground(o.x, o.z) + (o.h ?? o.r) })); }
  // Ground, low rocks as bumps to step over, and the tops of high rocks when the boots are level with them.
  floor(x, z, y) { let h = this.data.ground(x, z), top = h;
    for (const o of this.near) { const d2 = (x - o.x) ** 2 + (z - o.z) ** 2;
      if (o.h <= STEP) { const r = o.r + 0.12, t = 1 - d2 / (r * r); if (t > 0) top = max(top, h + o.h * min(1, 2 * t)); } else if (d2 < o.r * o.r && y >= o.y - STEP) top = max(top, o.y); }
    return top; }
  *solids() { for (const o of this.near) if (o.h > STEP && this.y < o.y - STEP) yield o; yield* this.extra; for (const v of this.vehicles) if (v.kind !== 'drone' && abs(v.y - this.y) < 2.5) for (const c of G.vehicleSolid(v)) yield c; }
  inSolid() { let w = 0; for (const o of this.solids()) w = max(w, o.r + this.radius - hypot(this.x - o.x, this.z - o.z)); return w; }
  free() { for (let n = 0, y = this.y = this.data.ground(this.x, this.z); n < 24 && this.inSolid() > 1e-4; n++) { this.push(); this.nx = 1e9; this.look(); this.y = this.data.ground(this.x, this.z); if (n === 12) { this.x += 1.5; this.z += 0.7; } } }
  push() { let hitR = null; for (let k = 0; k < 4; k++) { let any = false;
      for (const o of this.solids()) { let dx = this.x - o.x, dz = this.z - o.z, d = hypot(dx, dz); const m = o.r + this.radius; if (d >= m) continue; any = true; if (d < 1e-6) { dx = 1; dz = 0; d = 1; this.x = o.x; this.z = o.z; }
        dx /= d; dz /= d; this.x = o.x + dx * m; this.z = o.z + dz * m; const vn = (this.vx - (o.vx || 0)) * dx + (this.vz - (o.vz || 0)) * dz; if (vn < 0) { this.vx -= vn * dx; this.vz -= vn * dz; if (!hitR || -vn > hitR.speed) hitR = { x: o.x + dx * o.r, z: o.z + dz * o.r, speed: -vn, solid: o }; } }
      if (!any) break; } return hitR; }
  hurt(v, what) { this.impact = v; const { safe, fatal } = this.f; if (v <= safe) return; const d = (v - safe) / (fatal - safe); this.health = max(0, this.health - d); if (d > 0.12) this.stun = 0.8 + 1.6 * min(1, d);
    if (this.health <= 0) this.down(what); }
  down(why) { this.state = 'down'; this.why = why; }

  step(dt, u = {}) {
    const D = this.data, F = this.f, g = F.g; this.hit = null; this.foot = null; this.look();
    const L = u.look || [0, 0], dyaw = clamp(num(L[0]), -1, 1);
    if (this.state !== 'down') { this.yaw = atan2(sin(this.yaw + dyaw), cos(this.yaw + dyaw)); this.pitch = clamp(this.pitch + num(L[1]), -1.35, 1.35); } this.turn += (dyaw / dt - this.turn) * min(1, dt * 12);
    const act = this.state !== 'down' && this.stun <= 0; let f = act ? clamp(num(u.fwd), -1, 1) : 0, s = act ? clamp(num(u.right), -1, 1) : 0; const il = hypot(f, s); if (il > 1) { f /= il; s /= il; } this.fwd = f; this.side = s; const tf = il > 0.05 ? (f >= -0.01 ? atan2(-s, f) : atan2(s, -f)) : 0; this.face = num(this.face) + (tf - num(this.face)) * min(1, dt * 9);   // the body turns the way it walks; walking back it still faces ahead
    this.stun = max(0, this.stun - dt);
    const n = D.normal ? D.normal(this.x, this.z) : [0, 1, 0], ny = max(0.05, n[1]), sf = D.surface ? D.surface(this.x, this.z) : { mu: 0.7, roll: 0.05, soft: 0.3 };
    const sy = sin(this.yaw), cy = cos(this.yaw), wasG = this.grounded, px = this.x, pz = this.z, py = this.y;
    let ax = 0, ay = -g, az = 0; this.slip = 0;
    if (wasG) {
      // speed wanted, by gait, direction, slope and softness of the ground
      let wx = -sy * f + cy * s, wz = -cy * f - sy * s; const w = hypot(wx, wz), back = f < -0.01 ? 0.6 : 1, grade = w > 0.01 ? -(n[0] * wx + n[2] * wz) / w / ny : 0;
      const top = (u.run && f > -0.1 ? F.run : F.walk) * back * (this.carrying ? 0.85 : 1) * (1 - 0.25 * clamp(sf.soft, 0, 1)) / (1 + (grade > 0 ? 3 * grade : -1.2 * grade)) * (0.55 + 0.45 * this.health);
      this.grade = grade; let cx = (wx * top - this.vx) * 9, cz = (wz * top - this.vz) * 9; if (u.vel && act) { cx = (num(u.vel[0]) - this.vx) * 9; cz = (num(u.vel[1]) - this.vz) * 9; }   // u.vel: a wanted velocity [x, z] instead of keys, used by stepCrowd
      const cl = hypot(cx, cz), cm = 0.5 * g; if (cl > cm) { cx *= cm / cl; cz *= cm / cl; }   // legs push the body sideways by at most half its weight
      // boot friction has to carry that push and the pull of the slope together
      const gx = g * n[0] * n[1], gz = g * n[2] * n[1]; let fx = cx - gx, fz = cz - gz; const len = (a, b) => hypot(a, b, (n[0] * a + n[2] * b) / ny), need = len(fx, fz), hold = sf.mu * g * ny;
      if (need > hold) {
        // slipping: friction only opposes the sliding, or the attempted push when standing
        const v = len(this.vx, this.vz), kf = 0.85 * hold; this.slip = min(1, need / hold - 1 + 0.2);
        if (g * hypot(n[0], n[2]) > hold && v > 0.05) { const st = 0.35; fx = -this.vx / v * kf * (1 - st) + fx / need * kf * st; fz = -this.vz / v * kf * (1 - st) + fz / need * kf * st; } else { fx *= kf / need; fz *= kf / need; }
      }
      ax = fx + gx; az = fz + gz; this.ax += (ax - this.ax) * min(1, dt * 10); this.az += (az - this.az) * min(1, dt * 10);
      // jump: press bends the knees, release (or full bend after 0.28 s) pushes off
      const j = act && !!u.jump; if (j && (this.crouch > 0 || !this.held)) this.crouch += dt; this.held = j;
      if (this.crouch > 0 && (!j || this.crouch >= 0.28)) { const k = clamp((this.crouch - 0.08) / 0.2, 0, 1), d = F.suit.tap + (F.suit.full - F.suit.tap) * k; this.crouch = 0;
        if (act) { const v0 = sqrt(max(0.04, 2 * d * (PUSH / F.mass - g))) / (this.carrying ? 1.12 : 1); this.vy = max(0, this.vy) + v0; this.grounded = false; this.airTime = 0; this.jumped = true; this.y0 = this.y; this.top = this.y; } }
    } else { this.held = !!u.jump; this.crouch = 0; this.ax *= 1 - min(1, dt * 4); this.az *= 1 - min(1, dt * 4); }
    if (F.rho) { const wx = num(this.env.wind) * 0.67, rx = this.vx - wx, rz = this.vz, ry = this.vy, k = 0.5 * F.rho * 0.9 * hypot(rx, ry, rz) / F.mass; if (!this.grounded) { ax -= k * rx; ay -= k * ry; az -= k * rz; } }

    // move
    const vy0 = this.vy; this.vx += ax * dt; this.vz += az * dt; this.vy += ay * dt; const nx = px + (this.vx - ax * dt / 2) * dt, nz = pz + (this.vz - az * dt / 2) * dt;
    this.x = nx; this.z = nz; let ghost = this.y + (vy0 + this.vy) / 2 * dt;
    if (wasG && this.vx * this.vx + this.vz * this.vz < 1e-6 && !this.slip) { this.x = px; this.z = pz; this.vx = this.vz = 0; }
    // high ledges and walls in the ground itself (site floors): slide along them
    const wall = (x, z) => D.ground(x, z) - max(py, ghost) > STEP;
    if (wall(this.x, this.z)) { const sp = hypot(this.vx, this.vz); if (!wall(this.x, pz)) { this.z = pz; this.vz = 0; } else if (!wall(px, this.z)) { this.x = px; this.vx = 0; } else { this.x = px; this.z = pz; this.vx = this.vz = 0; } this.hit = { x: this.x, z: this.z, speed: sp }; }
    const before = this.inSolid() > 1e-4 ? this.push() : null; if (before) { this.hit = before; if (before.speed > this.f.safe * 0.8) this.hurt(before.speed * 1.25, 'Hit too hard'); }
    if (abs(this.x) > this.lim) { this.x = clamp(this.x, -this.lim, this.lim); this.vx = 0; } if (abs(this.z) > this.lim) { this.z = clamp(this.z, -this.lim, this.lim); this.vz = 0; }
    if (this.inSolid() > 0.02 || wall(this.x, this.z)) { const sx = this.x, sz = this.z, a = this.inSolid(); this.x = px; this.z = pz; if (this.inSolid() > a) { this.x = sx; this.z = sz; } else this.vx = this.vz = 0; }

    // ground contact
    const gr = D.ground(this.x, this.z), h = this.floor(this.x, this.z, max(this.y, ghost) + 0.02), moved = [this.x - px, this.z - pz];
    if (!this.grounded || !wasG) {                                             // in the air
      this.airTime += dt; this.top = max(this.top, ghost);
      if (ghost <= h && (this.vy <= 0 || ghost < h - 0.02)) {
        const N = D.normal ? D.normal(this.x, this.z) : [0, 1, 0], flat = h > gr + 0.05, vn = flat ? this.vy : this.vx * N[0] + this.vy * N[1] + this.vz * N[2];
        if (h - ghost > 0.35 && this.vy > -1) ghost = min(h, ghost + 2.5 * dt); else ghost = h;
        if (vn < 0) { if (flat) this.vy = 0; else { this.vx -= vn * N[0]; this.vy -= vn * N[1]; this.vz -= vn * N[2]; } }
        this.grounded = true; this.lastAir = this.airTime; this.jumpHeight = this.jumped ? this.top - this.y0 : 0; this.jumped = false; this.landT = 0; this.landV = max(0, -vn); this.airTime = 0; this.hurt(max(0, -vn), 'Fell too hard');
        if (this.landV > 0.5) { this.foot = { x: this.x, z: this.z, yaw: this.yaw, side: 0, both: true, force: this.landV }; this.steps++; }
      }
    } else {
      const rate = (moved[0] * -n[0] + moved[1] * -n[2]) / ny / dt;            // climb rate of the slope under the boots
      if (ghost < h) { ghost = h - ghost > 0.1 ? min(h, ghost + 2.5 * dt) : h; this.vy = clamp(rate, -30, this.hit ? 0 : 30); }
      else if (ghost - h > REACH || (ghost - h > 0.03 && this.vy > 0.6)) { this.grounded = false; this.airTime = 0; this.jumped = false; this.top = ghost; }
      else if (this.vy > rate && this.hit) this.vy = rate;
    }
    this.y = ghost; const gy = D.ground(this.x, this.z); if (this.y < gy - STEP - 0.05) { this.y = gy; this.vy = max(0, this.vy); }
    if (!Number.isFinite(this.x + this.y + this.z + this.vx + this.vy + this.vz)) { this.reset(this.safe?.[0], this.safe?.[1], 0); return this; }
    this.speed = hypot(this.vx, this.vz); this.dist += hypot(moved[0], moved[1]); this.landT += dt;
    if (this.grounded && !this.slip && this.stun <= 0) { this.safeT = (this.safeT || 0) + dt; if (this.safeT > 1) { this.safeT = 0; this.safe = [this.x, this.z]; } }
    this.stride(dt); if (this.foot) this.lastFoot = this.foot; this.breathe(dt, sf); this.name(); return this;
  }

  // Step timing. gait 0..1 is one full stride: the left boot lands at 0, the right boot at 0.5.
  stride(dt) {
    const F = this.f, v = this.speed, run = v > F.walkRun; let T, tc;
    if (run) { const k = clamp((v / F.walkRun - 1) / 0.35, 0, 1); T = this.walkT(F.walkRun) * (1 - k) + F.stepTime * k; tc = T * 1.05 * (1 - k) + F.contact * k; } else { T = this.walkT(max(v, 0.15)); tc = T * 1.18; }
    this.stance = tc / (2 * T); this.stepLength = v * T;
    const turning = v < 0.2 && abs(this.turn) > 0.6, go = this.grounded && (v > 0.08 || turning) && this.state !== 'down' && this.slip < 0.5; this.cadence = go ? (turning ? 1.4 : 1 / T) : 0;
    const dir = (-sin(this.yaw) * this.vx - cos(this.yaw) * this.vz) < -0.05 ? -1 : 1, a = this.gait, was = fl(a * 2); let b = a + dir * this.cadence * dt / 2; b -= fl(b);
    if (go && fl(b * 2) !== was) { const side = dir > 0 ? (fl(b * 2) === 0 ? -1 : 1) : (was === 0 ? -1 : 1), c = 0.11 * side, ahead = turning ? 0 : min(0.45, v * tc / 2) * dir; this.steps++;
      const yaw = this.yaw + num(this.face), sy = sin(yaw), cy = cos(yaw), ux = v > 0.08 ? this.vx / v * dir : -sy, uz = v > 0.08 ? this.vz / v * dir : -cy;
      this.foot = { x: this.x + ux * ahead + cy * c, z: this.z + uz * ahead - sy * c, yaw, side, both: false, force: run ? F.g * F.flight / 2 + 0.4 : 0.4 }; }
    this.gait = b;
    // between running steps the body flies: its height follows from the flight time, h = g t (tf - t) / 2
    let lift = 0; if (go && tc < T) { const q = (b * 2 % 1) * T, t = q - tc; if (t > 0) lift = F.g * t * (T - tc - t) / 2; } this.lift = lift;
  }
  walkT(v) { const F = this.f, Fr = v * v / F.g / LEG; return 0.8 * LEG * F.suit.stride * (Fr / 0.25) ** 0.25 / v; }
  breathe(dt, sf) {
    const F = this.f, v = this.speed; let P = PREST; if (this.grounded && this.cadence) P += F.perMetre * v * (1 + 0.6 * sf.soft) * (this.carrying ? 1.1 : 1) + (this.grade > 0 ? F.mass * F.g * v * this.grade / 0.25 : 0); this.power += (min(P, 1900) - this.power) * min(1, dt / 20);
    if (this.data.inside?.(this.x, this.z)) return this.refill(dt); if (F.breathable) return;
    if (this.air > 0) this.air = max(0, this.air - this.power * dt / (PMEAN * F.suit.hours * 3600)); else if ((this.reserve -= dt * this.power / PMEAN) <= 0 && this.state !== 'down') { this.reserve = 0; this.down('Out of air'); }
  }
  // Time left at the present effort, in seconds, with the backup supply
  get airLeft() { return this.f.breathable ? Infinity : (this.air * this.f.suit.hours * 3600 + this.reserve) * PMEAN / this.power; }
  name() {
    if (this.state === 'down') return; this.why = '';
    this.state = !this.grounded ? (this.jumped && (this.vy > 0 || this.airTime < 2.2 * this.f.airTime) ? 'jump' : 'fall') : this.stun > 0 ? 'stumble' : this.slip > 0.15 && this.speed > 0.4 ? 'slide' : this.crouch > 0 ? 'crouch'
      : this.landT < 0.3 && this.landV > 0.5 ? 'land' : this.speed < 0.08 ? 'idle' : this.speed > this.f.walkRun ? (this.f.lope ? 'lope' : 'run') : 'walk';
  }
}
G.makeWalker = o => new Walker(o);

// ---------- getting in and out ----------
const SIZE = { quad: [0.5, 0.5, 3], buggy: [0.8, 0.8, 3], drone: [0.3, 0, 1] };            // circles along the body: radius, spacing, count
G.vehicleSolid = v => { const [r, d, n] = SIZE[v.kind] || [v.radius * 0.7, 0, 1], a = -sin(v.yaw), b = -cos(v.yaw), o = []; for (let i = 0; i < n; i++) { const k = (i - (n - 1) / 2) * d; o.push({ x: v.x + a * k, z: v.z + b * k, r, h: 99, vx: v.vx, vz: v.vz }); } return o; };
const gapTo = (x, z, v) => min(...G.vehicleSolid(v).map(o => hypot(x - o.x, z - o.z) - o.r));
// Empty text when the walker can get in now, otherwise one plain sentence for the player.
G.mountBlock = (w, v) => {
  if (!w || !v) return 'There is no vehicle here.'; if (gapTo(w.x, w.z, v) > R + 2.9 || abs(w.y - v.y) > 1.2) return 'Walk up to the vehicle.';
  if (w.state === 'down' || w.stun > 0) return 'Stand up first.'; if (!w.grounded) return 'Land first.'; if (v.state === 'crashed') return 'Set the vehicle upright first.';
  if (hypot(v.vx, v.vy, v.vz) > 0.6 || (v.airborne && v.kind !== 'drone')) return 'Wait until the vehicle has stopped.'; return '';
};
G.canMount = (w, v) => !G.mountBlock(w, v);
// A free, fairly level place beside the vehicle, nearest first: left, right, behind, ahead, then wider circles. null when there is none.
G.dismountSpot = (v, data) => {
  const near = (data.rocks ? data.rocks(v.x, v.z, 9) : []).map(o => ({ ...o, h: o.h ?? o.r })), lim = (data.HALF || 1536) - 56, y0 = data.ground(v.x, v.z), own = G.vehicleSolid(v), base = [PI / 2, -PI / 2, PI, 0, 2.2, -2.2, 0.9, -0.9];
  const ok = (x, z) => {
    if (abs(x) > lim || abs(z) > lim) return false; for (const o of own) if (hypot(x - o.x, z - o.z) < o.r + R + 0.1) return false;
    for (const o of near) if (hypot(x - o.x, z - o.z) < o.r + R + 0.1) return false;
    for (const [a, b] of [[0, 0], [0.4, 0], [-0.4, 0], [0, 0.4], [0, -0.4]]) { const n = data.normal ? data.normal(x + a, z + b) : [0, 1, 0], t = hypot(n[0], n[2]) / max(0.05, n[1]), mu = data.surface ? data.surface(x + a, z + b).mu : 0.7; if (t > min(0.47, 0.75 * mu)) return false; if (abs(data.ground(x + a, z + b) - data.ground(x, z)) > 0.3) return false; }
    if (abs(data.ground(x, z) - y0) > 1.5) return false;
    const d = hypot(x - v.x, z - v.z), N = Math.ceil(d / 0.15); let py = y0;      // nothing solid and no ledge between the seat and the spot
    for (let i = 1; i <= N; i++) { const a = v.x + (x - v.x) * i / N, b = v.z + (z - v.z) * i / N, y = data.ground(a, b); if (abs(y - py) > 0.3) return false; py = y; for (const o of near) if (o.h > STEP && hypot(a - o.x, b - o.z) < o.r + 0.05) return false; }
    return true; };
  for (let ring = 0; ring < 9; ring++) for (const a0 of base) { const a = v.yaw + a0, ux = -sin(a), uz = -cos(a); let r = 0.3; while (min(...own.map(o => hypot(ux * r + v.x - o.x, uz * r + v.z - o.z) - o.r)) < R + 0.2 && r < 6) r += 0.05; r += ring * 0.5;
      const x = v.x + ux * r, z = v.z + uz * r; if (ok(x, z)) return { x, z, y: data.ground(x, z), yaw: v.yaw }; }
  return null;
};
}

// ---------- groups on foot ----------
// G.stepCrowd(walkers, goals, data, dt) moves a group for one physics step. walkers: G.makeWalker results.
// goals[i] = { x, z, speed (m/s, optional), face: {x,z} (optional, where to look on arrival) }, null = stay about here, undefined = moved by someone else (the player), only avoided.
// Afterwards walker.arrived says whether the place was reached. Several people may be sent to one point; they gather around it.
// How: a route on a 0.2 m grid, steering by reciprocal collision avoidance (van den Berg and others 2011, "Reciprocal n-body
// collision avoidance"), and turns at narrow doors: whoever is going through first keeps the door until their side is through.
{
const { hypot, min, max, abs, sqrt, floor, PI, sin, cos, atan2 } = Math, clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const CELL = 0.2, TILE = 32, FAR = 1.1;                   // grid cell, cells per tile side, distances are stored up to 1.1 m
const store = new WeakMap();
// Free distance to the nearest solid or ledge, on a grid built in tiles when needed and rebuilt after 6 s, so moved things are noticed.
class Map2 {
  constructor(data) { this.d = data; this.t = new Map(); this.now = 0; }
  tile(i, j) { const k = i * 100003 + j, o = this.t.get(k); if (o && (this.now - o.at < 6 || this.fresh > 0)) return o.a; this.fresh = (this.fresh || 0) + (o ? 1 : 0); if (this.t.size > 400) this.t.clear();
    const S = CELL * TILE, x0 = i * S, z0 = j * S, D = this.d, a = new Float32Array(TILE * TILE).fill(FAR), rocks = D.rocks ? D.rocks(x0 + S / 2, z0 + S / 2, S * 0.71 + FAR + 0.5) : [];
    for (const o of rocks) { if ((o.h ?? o.r) <= G.WALKER.step) continue; const lo = (v, b) => max(0, floor((v - o.r - FAR - b) / CELL)), hi = (v, b) => min(TILE - 1, floor((v + o.r + FAR - b) / CELL)); for (let q = lo(o.z, z0); q <= hi(o.z, z0); q++) for (let p = lo(o.x, x0); p <= hi(o.x, x0); p++) { const c = hypot(x0 + (p + 0.5) * CELL - o.x, z0 + (q + 0.5) * CELL - o.z) - o.r; if (c < a[q * TILE + p]) a[q * TILE + p] = c; } }
    const H = []; for (let q = 0; q <= TILE; q++) for (let p = 0; p <= TILE; p++) H.push(D.ground(x0 + (p + 0.5) * CELL, z0 + (q + 0.5) * CELL));   // steep ground and ledges are closed, with no extra margin
    for (let q = 0; q < TILE; q++) for (let p = 0; p < TILE; p++) { const h = H[q * (TILE + 1) + p]; if (max(abs(H[q * (TILE + 1) + p + 1] - h), abs(H[(q + 1) * (TILE + 1) + p] - h)) > 0.3) a[q * TILE + p] = 0; else if (D.normal && !(p % 4) && !(q % 4)) { const n = D.normal(x0 + (p + 2) * CELL, z0 + (q + 2) * CELL); if (hypot(n[0], n[2]) > 0.45 * n[1]) for (let b = q; b < q + 4; b++) for (let c = p; c < p + 4; c++) a[b * TILE + c] = 0; } }
    this.t.set(k, { a, at: this.now + ((i * 7 + j * 13) & 15) * 0.15 }); return a; }
  at(i, j) { const u = floor(i / TILE), v = floor(j / TILE); return this.tile(u, v)[(j - v * TILE) * TILE + i - u * TILE]; }
  clear(x, z) { const a = x / CELL - 0.5, b = z / CELL - 0.5, i = floor(a), j = floor(b), u = a - i, v = b - j; return (this.at(i, j) * (1 - u) + this.at(i + 1, j) * u) * (1 - v) + (this.at(i, j + 1) * (1 - u) + this.at(i + 1, j + 1) * u) * v; }
  sees(ax, az, bx, bz, r) { const d = hypot(bx - ax, bz - az), n = Math.ceil(d / 0.1); for (let i = 1; i <= n; i++) if (this.clear(ax + (bx - ax) * i / n, az + (bz - az) * i / n) < r) return false; return true; }
  // A* from a to b for a body of radius r. Returns points; ends at the closest reachable place when b is closed off.
  route(ax, az, bx, bz, r) {
    if (this.sees(ax, az, bx, bz, r + 0.06)) return [[bx, bz]];
    const C = v => floor(v / CELL), si = C(ax), sj = C(az), ti = C(bx), tj = C(bz), K = (i, j) => (i + 50000) * 100001 + j + 50000, g = new Map(), from = new Map(), done = new Set(), heap = [], h = (i, j) => { const a = abs(i - ti), b = abs(j - tj); return max(a, b) + 0.414 * min(a, b); };
    const add = n => { let c = heap.length; heap.push(n); while (c) { const p = c - 1 >> 1; if (heap[p][0] <= n[0]) break; heap[c] = heap[p]; c = p; } heap[c] = n; }, take = () => { const t = heap[0], n = heap.pop(); if (heap.length) { let c = 0; for (;;) { let m = 2 * c + 1; if (m >= heap.length) break; if (m + 1 < heap.length && heap[m + 1][0] < heap[m][0]) m++; if (heap[m][0] >= n[0]) break; heap[c] = heap[m]; c = m; } heap[c] = n; } return t; };
    g.set(K(si, sj), 0); add([h(si, sj), si, sj]); let best = [si, sj], bh = h(si, sj), end = null;
    for (let count = 0; heap.length && count < 30000; count++) { const [, i, j] = take(), k = K(i, j); if (done.has(k)) continue; done.add(k); const hh = h(i, j); if (hh < bh) { bh = hh; best = [i, j]; } if (i === ti && j === tj) { end = [i, j]; break; } const gk = g.get(k);
      for (let p = -1; p < 2; p++) for (let q = -1; q < 2; q++) { if (!p && !q) continue; const u = i + p, v = j + q, c = this.at(u, v), near = gk < 4; if (c < r && !(near && c > this.at(i, j) + 0.02)) continue; const kk = K(u, v), n = gk + (p && q ? 1.414 : 1) * (1 + max(0, r + 0.4 - c) * 1.5); if (n < (g.get(kk) ?? 1e9)) { g.set(kk, n); from.set(kk, [i, j]); add([n + h(u, v), u, v]); } } }
    const pts = []; for (let c = end || best; c; c = from.get(K(...c))) pts.push([(c[0] + 0.5) * CELL, (c[1] + 0.5) * CELL]); pts.reverse(); if (end) pts.push([bx, bz]); pts[0] = [ax, az]; return pts; }
  // Places on a route too narrow for two people side by side: [{ in, out, mid, d (direction) }]
  doors(pts, r) {
    const out = []; let cur = null; const free = (x, z, ux, uz) => { let s = 0; while (s < 1.6 && this.clear(x + ux * s, z + uz * s) > 0.02) s += 0.1; return s; };
    for (let i = 1; i < pts.length; i++) { const a = pts[max(0, i - 3)], b = pts[min(pts.length - 1, i + 3)], l = hypot(b[0] - a[0], b[1] - a[1]) || 1, ux = (b[0] - a[0]) / l, uz = (b[1] - a[1]) / l, [x, z] = pts[i]; const narrow = this.clear(x, z) < 2 * r + 0.1 && free(x, z, -uz, ux) + free(x, z, uz, -ux) < 4 * r + 0.25;
      if (narrow) { if (!cur) out.push(cur = { in: [x, z], out: [x, z] }); cur.out = [x, z]; cur.gap = 0; } else if (cur && ++cur.gap > 3) cur = null; }
    for (const o of out) { const i = pts.findIndex(p => p === o.in || (p[0] === o.in[0] && p[1] === o.in[1])), j = pts.findIndex(p => p[0] === o.out[0] && p[1] === o.out[1]), a = pts[max(0, i - 2)], b = pts[min(pts.length - 1, j + 2)], l = hypot(b[0] - a[0], b[1] - a[1]) || 1; o.d = [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; o.mid = [(o.in[0] + o.out[0]) / 2, (o.in[1] + o.out[1]) / 2]; o.half = hypot(o.out[0] - o.in[0], o.out[1] - o.in[1]) / 2; }
    return out; }
  shorten(pts, r) { const o = [pts[0]]; let i = 0; while (i < pts.length - 1) { let j = min(pts.length - 1, i + 60); while (j > i + 1 && !this.sees(pts[i][0], pts[i][1], pts[j][0], pts[j][1], r)) j--; o.push(pts[j]); i = j; } return o.length > 1 ? o.slice(1) : o; }
}

// Linear programs of the avoidance method: the velocity closest to the wanted one that respects every line { p (point), d (direction) }, left side allowed.
const det = (a, b, c, d) => a * d - b * c;
function lp1(L, n, R, ox, oz, dirOpt, out) { const q = L[n], dp = q.px * q.dx + q.pz * q.dz, D = dp * dp + R * R - q.px * q.px - q.pz * q.pz; if (D < 0) return false; const s = sqrt(D); let lo = -dp - s, hi = -dp + s;
  for (let i = 0; i < n; i++) { const e = L[i], den = det(q.dx, q.dz, e.dx, e.dz), num = det(e.dx, e.dz, q.px - e.px, q.pz - e.pz); if (abs(den) < 1e-6) { if (num < 0) return false; continue; } const t = num / den; if (den >= 0) hi = min(hi, t); else lo = max(lo, t); if (lo > hi) return false; }
  const t = dirOpt ? (ox * q.dx + oz * q.dz > 0 ? hi : lo) : clamp(q.dx * (ox - q.px) + q.dz * (oz - q.pz), lo, hi); out[0] = q.px + t * q.dx; out[1] = q.pz + t * q.dz; return true; }
function lp2(L, R, ox, oz, dirOpt, out) { const l = hypot(ox, oz); if (dirOpt) { out[0] = ox * R; out[1] = oz * R; } else if (l > R) { out[0] = ox / l * R; out[1] = oz / l * R; } else { out[0] = ox; out[1] = oz; }
  for (let i = 0; i < L.length; i++) if (det(L[i].dx, L[i].dz, L[i].px - out[0], L[i].pz - out[1]) > 0) { const a = out[0], b = out[1]; if (!lp1(L, i, R, ox, oz, dirOpt, out)) { out[0] = a; out[1] = b; return i; } } return L.length; }
function lp3(L, start, R, out) { let dist = 0; for (let i = start; i < L.length; i++) { const q = L[i]; if (det(q.dx, q.dz, q.px - out[0], q.pz - out[1]) <= dist) continue; const P = [];
    for (let j = 0; j < i; j++) { const e = L[j], dd = det(q.dx, q.dz, e.dx, e.dz); let px, pz; if (abs(dd) < 1e-6) { if (q.dx * e.dx + q.dz * e.dz > 0) continue; px = (q.px + e.px) / 2; pz = (q.pz + e.pz) / 2; } else { const t = det(e.dx, e.dz, q.px - e.px, q.pz - e.pz) / dd; px = q.px + t * q.dx; pz = q.pz + t * q.dz; } let x = e.dx - q.dx, z = e.dz - q.dz; const l = hypot(x, z) || 1; P.push({ px, pz, dx: x / l, dz: z / l }); }
    const a = out[0], b = out[1]; if (lp2(P, R, -q.dz, q.dx, true, out) < P.length) { out[0] = a; out[1] = b; } dist = det(q.dx, q.dz, q.px - out[0], q.pz - out[1]); } }
const lines = [];
function avoid(w, others, wx, wz, top, dt, out) { lines.length = 0; const T = 1.6;
  for (const o of others) { const px = o.x - w.x, pz = o.z - w.z, vx = w.vx - o.vx, vz = w.vz - o.vz, d2 = px * px + pz * pz, r = w.radius + o.radius + 0.07, share = o._c && !o._c.fixed ? clamp(0.5 + 0.4 * (o._c.rank - w._c.rank), 0.1, 0.9) : 1; let ux, uz, dx, dz;
    if (d2 > r * r) { const a = vx - px / T, b = vz - pz / T, l2 = a * a + b * b, dot = a * px + b * pz; if (dot < 0 && dot * dot > r * r * l2) { const l = sqrt(l2) || 1e-6, nx = a / l, nz = b / l; dx = nz; dz = -nx; const k = r / T - l; ux = k * nx; uz = k * nz; }
      else { const leg = sqrt(d2 - r * r); if (det(px, pz, a, b) > 0) { dx = (px * leg - pz * r) / d2; dz = (px * r + pz * leg) / d2; } else { dx = -(px * leg + pz * r) / d2; dz = -(-px * r + pz * leg) / d2; } const q = vx * dx + vz * dz; ux = q * dx - vx; uz = q * dz - vz; } }
    else { const it = 4, a = vx - px * it, b = vz - pz * it, l = hypot(a, b) || 1e-6, nx = a / l, nz = b / l; dx = nz; dz = -nx; const k = r * it - l; ux = k * nx; uz = k * nz; }
    lines.push({ px: w.vx + share * ux, pz: w.vz + share * uz, dx, dz }); }
  const n = lp2(lines, top, wx, wz, false, out); if (n < lines.length) lp3(lines, n, top, out); }

G.stepCrowd = (walkers, goals, data, dt) => {
  let M = store.get(data); if (!M) store.set(data, M = new Map2(data)); M.now += dt; M.tick = (M.tick || 0) + 1; M.fresh = 0; let plans = 0; const N = walkers.length;
  for (let i = 0; i < N; i++) { const w = walkers[i], c = w._c ||= { t: 1e9, wait: 0, still: 0, slow: 0, vx: 0, vz: 0, rank: 0, path: [], doors: [], i, home: null }; c.fixed = goals[i] === undefined; c.i = i; }
  // routes and doors
  for (let i = 0; i < N; i++) { const w = walkers[i], c = w._c, g = goals[i]; if (c.fixed) { w.arrived = true; continue; }
    if (g) c.home = null; else if (!c.home) c.home = { x: w.x, z: w.z }; const t = c.goal = g || c.home, moved = hypot(t.x - (c.tx ?? 1e9), t.z - (c.tz ?? 1e9)); if (moved > 0.25) { c.near = false; c.slow = 0; c.best = 1e9; }
    c.t += dt; const left = c.left = hypot(t.x - w.x, t.z - w.z); if (left < (c.best ?? 1e9) - 0.1 || c.hold === 2) { c.best = left; c.idle = 0; } else c.idle = (c.idle || 0) + dt;
    // there, or as near as the people already standing there allow
    if (!c.near) { let crowded = false; if (left < 2) for (const o of walkers) if (o !== w && o._c.near !== false && (o._c.near || o._c.fixed) && hypot(o.x - t.x, o.z - t.z) < 0.9 + w.radius * 1.2) crowded = true; c.slow = crowded && w.speed < 0.35 ? c.slow + dt : 0; if (left < 0.18 || (left < 0.5 && w.speed < 0.05 && c.t > 1) || ((c.slow > 0.7 || (left < 1.8 && c.idle > 4) || (left < 3 && c.idle > 12)) && M.sees(w.x, w.z, t.x, t.z, 0.05))) { c.near = true; c.at = left; c.off = 0; } } else if (left > (c.at || 0) + 0.9 && (c.off = (c.off || 0) + dt) > 0.5) { c.near = false; c.t = 1e9; }
    w.arrived = c.near; if (c.near) { c.doors.length = 0; c.path.length = 0; c.rank = -1; continue; }
    if (moved > 0.25 ? c.t > 0.3 : c.t > 3.5 + (i % 7) * 0.2 || !c.path.length) { if (plans++ && c.path.length) continue; if (plans > 1) { c.path = []; continue; } const r = w.radius + 0.02, raw = M.route(w.x, w.z, t.x, t.z, r); c.doors = raw.length > 2 ? M.doors(raw, w.radius) : []; c.path = raw.length > 2 ? M.shorten(raw, r) : raw; c.t = 0; c.tx = t.x; c.tz = t.z; }
    while (c.path.length > 1 && (hypot(c.path[0][0] - w.x, c.path[0][1] - w.z) < 0.22 || M.sees(w.x, w.z, c.path[1][0], c.path[1][1], w.radius + 0.01))) c.path.shift();
    while (c.doors.length) { const o = c.doors[0], s = (w.x - o.mid[0]) * o.d[0] + (w.z - o.mid[1]) * o.d[1]; if (s < o.half + 0.35 || hypot(w.x - o.mid[0], w.z - o.mid[1]) > o.half + 6) break; c.doors.shift(); }
    const o = c.doors[0]; c.s = o ? (w.x - o.mid[0]) * o.d[0] + (w.z - o.mid[1]) * o.d[1] + o.half : -99; c.side = o ? -(w.x - o.mid[0]) * o.d[1] + (w.z - o.mid[1]) * o.d[0] : 0;   // metres past the door's entrance, and sideways of its axis
    c.inside = o && c.s > -0.25 && abs(c.side) < 1.2; c.rank = o ? 1 + clamp((c.s + 5) / 10, 0, 0.9) : 0.5 - 0.3 * clamp(1 - left / 5, 0, 1); }
  // who may pass a door
  for (let i = 0; i < N; i++) { const w = walkers[i], c = w._c; c.hold = 0; if (c.fixed || c.near || !c.doors.length || c.inside || c.s < -5) continue; const o = c.doors[0]; let behind = 0, ahead = 9;
    for (let j = 0; j < N; j++) { if (j === i) continue; const u = walkers[j], e = u._c, q = e.doors[0]; if (e.fixed || e.near || !q || hypot(q.mid[0] - o.mid[0], q.mid[1] - o.mid[1]) > 0.7 + o.half) continue; const same = q.d[0] * o.d[0] + q.d[1] * o.d[1] > 0;
      if (same) { if (e.s > c.s || (e.s === c.s && j < i)) { behind++; ahead = min(ahead, e.s - c.s); } } else if (e.inside || (e.claim && !c.claim) || (!c.claim && !e.claim && e.s > -2.5 && (e.s > c.s + 0.01 || (abs(e.s - c.s) <= 0.01 && j < i)))) c.hold = 2; }
    if (c.hold !== 2 && c.s > -1.6) c.claim = true; if (c.hold === 2) c.claim = false; if (!c.hold && c.s > -1.1 && ahead < 0.45 + w.radius) c.hold = 1; c.line = behind; }
  for (const w of walkers) if (!w._c.doors.length || w._c.near) w._c.claim = false;
  // steering, 30 times a second
  for (let i = 0; i < N; i++) { const w = walkers[i], c = w._c; if (c.fixed || ((M.tick + i) % 4 && c.go)) continue; c.go = true;
    const g = goals[i], F = w.f, top = min(F.walk, 1.45), pace = min(top, g?.speed ?? min(top, 1.2)); let wx = 0, wz = 0;
    if (!c.near) { let p = c.path[0] || [c.goal.x, c.goal.z], v = pace; if (c.hold === 2) { const o = c.doors[0], k = 1.5 + 0.35 * floor(c.line / 2), s = c.sideOf ||= abs(c.side) > 0.3 ? Math.sign(c.side) : i % 2 ? 1 : -1; let q = null; for (const [a, b] of [[k, 1.15 * s], [k, -1.15 * s], [k + 1, 0.9 * s], [k + 1.6, 0]]) { const x = o.in[0] - o.d[0] * a - o.d[1] * b, z = o.in[1] - o.d[1] * a + o.d[0] * b; if (M.clear(x, z) > w.radius + 0.05) { q = [x, z]; break; } } if (q) p = q; } else c.sideOf = 0;
      const dx = p[0] - w.x, dz = p[1] - w.z, d = hypot(dx, dz) || 1, last = c.path.length < 2 || c.hold === 2; if (last) v = min(v, sqrt(2 * 0.22 * F.g * d) * 0.8, d * 1.6); if (c.hold === 1) v *= 0.25; if (c.hold === 2 && d < 0.3) v = 0; wx = dx / d * v; wz = dz / d * v;
      // blocked by people: bear right, as on a footpath, so that everybody goes round the same way
      c.stall = clamp((c.stall || 0) + (v > 0.4 && !c.hold && !c.inside && w.speed < v * 0.45 && M.clear(w.x, w.z) > w.radius + 0.3 ? 4 : -2.5) * dt, 0, 1.5); if (c.stall > 0.3) { const a = min(1.35, (c.stall - 0.3) * 1.3), x = wx; wx = x * cos(a) - wz * sin(a); wz = x * sin(a) + wz * cos(a); } }
    const near = []; for (const o of walkers) if (o !== w && abs(o.y - w.y) < 1.6) { const d = hypot(o.x - w.x, o.z - w.z); if (d < 3.6) near.push([d, o]); } near.sort((a, b) => a[0] - b[0]); const out = [0, 0]; avoid(w, near.slice(0, 8).map(a => a[1]), wx, wz, top, dt, out);
    if (c.near && hypot(...out) < 0.12) out[0] = out[1] = 0; c.vx += (out[0] - c.vx) * 0.55; c.vz += (out[1] - c.vz) * 0.55; if (hypot(c.vx, c.vz) < 0.03) c.vx = c.vz = 0; }
  // move, turning at a human rate
  for (let i = 0; i < N; i++) { const w = walkers[i], c = w._c; if (c.fixed) continue; const v = hypot(w.vx, w.vz), g = goals[i], at = w.lookAt || g?.face; let want = null; if (v > 0.28 && hypot(c.vx, c.vz) > 0.2) want = atan2(-w.vx, -w.vz); else if (at && v < 0.2) want = atan2(-(at.x - w.x), -(at.z - w.z));
    let turn = 0; if (want !== null) { const e = atan2(sin(want - w.yaw), cos(want - w.yaw)); if (abs(e) > (c.turning ? 0.04 : v > 0.28 ? 0.08 : 0.35)) { c.turning = true; turn = clamp(e * 3.5, -2.6, 2.6); } else c.turning = false; } c.w = (c.w || 0) + (turn - (c.w || 0)) * min(1, dt * 8); w.step(dt, { vel: [c.vx, c.vz], look: [abs(c.w) < 1e-3 ? 0 : c.w * dt, 0] }); }
  // bodies never overlap, whatever the steering did
  for (let k = 0; k < 6; k++) { let any = false; for (let i = 0; i < N; i++) for (let j = i + 1; j < N; j++) { const a = walkers[i], b = walkers[j]; let dx = b.x - a.x, dz = b.z - a.z, d = hypot(dx, dz); const m = a.radius + b.radius + 0.004; if (d >= m || abs(a.y - b.y) > 1.7) continue; any = true; if (d < 1e-5) { dx = 1; dz = 0; d = 1; } else { dx /= d; dz /= d; } const o = m - (d === 1 && dx === 1 ? 0 : d), fa = a._c.fixed ? 0 : b._c.fixed ? 1 : 0.5, fb = b._c.fixed ? 0 : 1 - fa;
      a.x -= dx * o * fa; a.z -= dz * o * fa; b.x += dx * o * fb; b.z += dz * o * fb; const vn = (b.vx - a.vx) * dx + (b.vz - a.vz) * dz; if (vn < 0) { a.vx += vn * dx * fa; a.vz += vn * dz * fa; b.vx -= vn * dx * fb; b.vz -= vn * dz * fb; } for (const w of [a, b]) if (!w._c.fixed) { w.push(); if (w.grounded) w.y = max(w.y - 0.02, w.floor(w.x, w.z, w.y + 0.02)); } }
    if (!any) break; }
};
}

// ---------- the astronaut you see (needs G.THREE) ----------
// One skeleton, soft suit and hard parts as skinned meshes, helmet as plain meshes. Built facing -z, 1.90 m tall in boots and helmet.
{
const { sin, cos, abs, min, max, PI, hypot, sqrt, exp, atan2 } = Math, clamp = (v, a, b) => v < a ? a : v > b ? b : v, mix = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); }, hash = (i, j) => { const s = sin(i * 127.1 + j * 311.7) * 43758.5453; return s - Math.floor(s); };
const HIP = [0.105, 0.93], KNEE = 0.50, ANKLE = 0.10, SHO = [0.262, 1.475], ELB = 1.20, WRI = 0.955, SPINE = 1.10, HEAD = [0, 1.715, -0.022];
// Joint places of the two kinds of figure: sx, sy shoulder, el elbow, wr wrist, hx, hy hip, kn knee, an ankle, sp waist, nk neck
const SUITED = { hx: HIP[0], hy: HIP[1], kn: KNEE, an: ANKLE, sx: SHO[0], sy: SHO[1], el: ELB, wr: WRI, sp: SPINE, nk: 1.58, fin: .826, tip: .787, reach: .822 }, CIVIL = { hx: .088, hy: .93, kn: .50, an: .085, sx: .170, sy: 1.425, el: 1.135, wr: .885, sp: 1.08, nk: 1.51, fin: .80, tip: .762, reach: .838 };
const DUST = { mars: 0xa8623a, moon: 0x77746f, earth: 0xc09a68, titan: 0x6e4a22 }, guess = f => f.g < 1.5 ? 'titan' : f.g < 2 ? 'moon' : f.g < 6 ? 'mars' : 'earth';

// Collects triangles for one material.
class Bag {
  constructor(T) { Object.assign(this, { T, p: [], uv: [], c: [], si: [], sw: [], ix: [], n: [], seams: [] }); }
  vert(x, y, z, u, v, col, w) { const s = [...w].sort((a, b) => b[1] - a[1]).slice(0, 4), t = s.reduce((a, b) => a + b[1], 0); while (s.length < 4) s.push([0, 0]);
    this.p.push(x, y, z); this.uv.push(u, v); this.c.push(col.r, col.g, col.b); for (const [b, k] of s) { this.si.push(b); this.sw.push(k / t); } return this.p.length / 3 - 1; }
  // Rings joined into a tube. ring: { c:[x,y,z], a:[..], b:[..], w, col, n } point = c + a cos + b sin; n > 2 squares the section off.
  // bump(ring index, angle) adds to the radius in metres.
  loft(rings, seg, { bump, cap0, cap1, flip, vs = 4 } = {}) {
    const start = this.p.length / 3, W = seg + 1; let len = 0;
    rings.forEach((r, i) => { const q = rings[max(0, i - 1)]; len += hypot(r.c[0] - q.c[0], r.c[1] - q.c[1], r.c[2] - q.c[2]);
      for (let j = 0; j < W; j++) { const t = j % seg / seg * 2 * PI, ct = cos(t), st = sin(t), e = 2 / (r.n || 2), C = Math.sign(ct) * abs(ct) ** e, D = Math.sign(st) * abs(st) ** e, k = 1 + (bump ? bump(i, t, r) / max(.01, hypot(...r.a)) : 0);
        const P = [0, 1, 2].map(d => r.c[d] + (r.a[d] * C + r.b[d] * D) * k); this.vert(...P, r.flat ? 0 : j / seg * (r.ur || 2), r.flat ? 0 : len * vs, typeof r.col === 'function' ? r.col(t) : r.col, r.w); } });
    const tri = (a, b, c) => flip ? this.ix.push(a, c, b) : this.ix.push(a, b, c);
    for (let i = 0; i < rings.length - 1; i++) for (let j = 0; j < seg; j++) { const a = start + i * W + j, b = a + 1, c = a + W, d = c + 1; tri(a, b, c); tri(b, d, c); }
    for (const [on, i, s] of [[cap0, 0, 1], [cap1, rings.length - 1, -1]]) if (on) { const r = rings[i], m = this.vert(...r.c, 0, 0, typeof r.col === 'function' ? r.col(0) : r.col, r.w); for (let j = 0; j < seg; j++) { const a = start + i * W + j; s > 0 ? tri(m, a + 1, a) : tri(m, a, a + 1); } }
    for (let i = 0; i < rings.length; i++) this.seams.push([start + i * W, start + i * W + seg]);
  }
  geo(g, bone, col, m) { const K = g.attributes.color; if (m) g.applyMatrix4(m); const P = g.attributes.position, N = g.attributes.normal, s = this.p.length / 3; for (let i = 0; i < P.count; i++) { this.vert(P.getX(i), P.getY(i), P.getZ(i), 0, 0, K ? new this.T.Color(K.getX(i), K.getY(i), K.getZ(i)) : col, [[bone, 1]]); this.n[s + i] = [N.getX(i), N.getY(i), N.getZ(i)]; }
    if (g.index) for (let i = 0; i < g.index.count; i++) this.ix.push(s + g.index.getX(i)); else for (let i = 0; i < P.count; i++) this.ix.push(s + i); g.dispose(); }
  build() { const T = this.T, g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(this.p, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(this.uv, 2)); g.setAttribute('color', new T.Float32BufferAttribute(this.c, 3));
    g.setAttribute('skinIndex', new T.Uint16BufferAttribute(this.si, 4)); g.setAttribute('skinWeight', new T.Float32BufferAttribute(this.sw, 4)); g.setIndex(this.ix); g.computeVertexNormals(); const n = g.attributes.normal;
    for (const [a, b] of this.seams) { const x = n.getX(a) + n.getX(b), y = n.getY(a) + n.getY(b), z = n.getZ(a) + n.getZ(b), l = hypot(x, y, z) || 1; n.setXYZ(a, x / l, y / l, z / l); n.setXYZ(b, x / l, y / l, z / l); }
    for (const i in this.n) n.setXYZ(+i, ...this.n[i]); return g; }
}

// Creased cloth: a tiling normal map, 25 cm across.
function clothMap(T) {
  const N = 256, h = new Float32Array(N * N), wrap = (i, n) => ((i % n) + n) % n;
  const noise = (x, y, n, s) => { const X = x * n, Y = y * n, i = Math.floor(X), j = Math.floor(Y), a = X - i, b = Y - j, u = a * a * (3 - 2 * a), v = b * b * (3 - 2 * b), q = (p, r) => hash(wrap(p, n) + s * 17, wrap(r, n) + s * 5); return mix(mix(q(i, j), q(i + 1, j), u), mix(q(i, j + 1), q(i + 1, j + 1), u), v); };
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const u = x / N, v = y / N, w = noise(u, v, 4, 1) * .25, a = 1 - abs(2 * noise(u + w, v + w, 5, 2) - 1), b = 1 - abs(2 * noise(u - w, v + w * .5, 9, 3) - 1); h[y * N + x] = a * a * a * 5 + b * b * 1.6 + noise(u, v, 24, 4) * .4; }
  const d = new Uint8Array(N * N * 4); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const X = h[y * N + wrap(x - 1, N)] - h[y * N + wrap(x + 1, N)], Y = h[wrap(y - 1, N) * N + x] - h[wrap(y + 1, N) * N + x], l = hypot(X, Y, 1.6), i = (y * N + x) * 4; d[i] = 127.5 + 127.5 * X / l; d[i + 1] = 127.5 + 127.5 * Y / l; d[i + 2] = 127.5 + 127.5 * 1.6 / l; d[i + 3] = 255; }
  const t = new T.DataTexture(d, N, N); t.wrapS = t.wrapT = T.RepeatWrapping; t.magFilter = T.LinearFilter; t.minFilter = T.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t;
}

const BONES = ['hips', 'chest', 'thighL', 'shinL', 'footL', 'toeL', 'thighR', 'shinR', 'footR', 'toeR', 'armL', 'foreL', 'handL', 'finL', 'tipL', 'armR', 'foreR', 'handR', 'finR', 'tipR', 'head', 'mouth'], B = Object.fromEntries(BONES.map((n, i) => [n, i]));
const prof = (tab, y) => { for (let i = 1; i < tab.length; i++) if (y >= tab[i][0]) { const a = tab[i - 1], b = tab[i], t = smooth(0, 1, (a[0] - y) / (a[0] - b[0])); return a.map((v, k) => mix(v, b[k], t)); } return tab.at(-1); };
// extra pairs of rings where the colour changes, so bands have sharp edges
const bands = (ys, at) => [...ys, ...at.flatMap(y => [y + .0008, y - .0008])].sort((a, b) => b - a);
const ring = (x, y, z, rx, rz, w, col, n) => ({ c: [x, y, z], a: [0, 0, rz], b: [rx, 0, 0], w, col, n, ur: max(1, Math.round(rx * 25)) });

function buildSuit(T, accent, lite = false) {
  const C = h => new T.Color(h), white = C(0xd9d6cd), grey = C(0x8d8f90), dark = C(0x34373b), mid = C(0x5d6166), acc = C(accent), metal = C(0xaeb3b8), rub = C(0x1d1f22), soft = new Bag(T), hard = lite ? soft : new Bag(T), glow = lite ? soft : new Bag(T), n = (a, b) => lite ? b : a;
  const M = (x, y, z, rx = 0, ry = 0, rz = 0, s = 1) => new T.Matrix4().compose(new T.Vector3(x, y, z), new T.Quaternion().setFromEuler(new T.Euler(rx, ry, rz)), new T.Vector3(s, s, s));
  const crease = (x, sharp = 1.6) => (1 - abs(sin(x))) ** sharp;
  const box = (w, h, d, r = .02) => { const s = new T.Shape(), x = w / 2 - r, y = h / 2 - r, q = r * .55; s.absarc(x, y, r - q, 0, PI / 2); s.absarc(-x, y, r - q, PI / 2, PI); s.absarc(-x, -y, r - q, PI, PI * 1.5); s.absarc(x, -y, r - q, PI * 1.5, PI * 2); const g = new T.ExtrudeGeometry(s, { depth: d - 2 * q, bevelEnabled: true, bevelSize: q, bevelThickness: q, bevelSegments: 1, curveSegments: n(3, 1) }); g.translate(0, 0, -d / 2 + q); return g; };

  // legs
  const legTab = [[1.0, .112, .125, -.002], [.86, .108, .118, -.006], [.70, .098, .104, -.008], [.56, .089, .092, -.008], [.50, .088, .094, -.012], [.42, .086, .092, .004], [.34, .083, .09, .006], [.24, .074, .08, .004]];
  for (const [s, L] of [[-1, 'L'], [1, 'R']]) {
    let ys = []; for (let y = 1.0; y > .235; y -= abs(y - KNEE) < .1 ? n(.0118, .042) : n(.021, .085)) ys.push(y); if (lite) ys.push(.222); ys = bands(ys, [.80, .755, ...(lite ? [] : [.745, .73]), KNEE + .09, KNEE - .08]);
    const rs = ys.map(y => { const [, rx, rz, cz] = prof(legTab, y), k = smooth(KNEE + .055, KNEE - .055, y), h = smooth(.86, .97, y), kneeJ = abs(y - KNEE - .005) < .085;
      const col = y < .80 && y > .755 ? acc : !lite && y < .745 && y > .73 ? acc : kneeJ ? grey : white; return ring(s * (HIP[0] + .004 * (1 - y)), y, cz, rx, rz, [[B.hips, h * .75], [B['thigh' + L], (1 - k) * (1 - h * .75)], [B['shin' + L], k]], col); });
    soft.loft(rs, n(21, 9), { flip: true, cap0: true, bump: (i, t) => { const y = ys[i], kn = exp(-(((y - KNEE) / .065) ** 2)), up = exp(-(((y - .84) / .07) ** 2)), lo = smooth(.40, .27, y); // bellows at the knee, sagging folds at the thigh and above the boot
      return .0085 * kn * (crease(y / .0235 * PI / 2, 1) - .5) * 1.6 + .009 * up * (crease(y * 62 + s * sin(t) * 1.6 + cos(t) * 1.2) - .3) + .012 * lo * (crease(y * 74 + cos(t + s) * 1.1) - .25) + .006 * (1 - kn) * (crease(y * 31 + sin(t * 2 + s) * 1.3 + cos(t) * 2.2, 2.2) - .3); } });
    // knee pad and thigh pocket
    hard.loft([-.062, -.05, 0, .045, .058].map((d, i) => { const k = [.3, .8, 1, .8, .3][i]; return { c: [s * .107, KNEE + .005 + d, -.088 - .012 * k], a: [0, 0, .016 * k + .004], b: [.056 * k + .008, 0, 0], w: [[B['thigh' + L], .5], [B['shin' + L], .5]], col: mid, n: 2.6 }; }), n(14, 7), { cap0: true, cap1: true });
    hard.geo(box(.115, .15, .045, .02), B['thigh' + L], white, M(s * .207, .715, .0, 0, PI / 2, s * .04)); if (!lite) hard.geo(box(.117, .035, .048, .012), B['thigh' + L], grey, M(s * .209, .775, 0, 0, PI / 2, s * .04));
    // boot: cuff, upper, toe cap, sole with bars
    const bt = [[.285, .080, .086, .004], [.272, .086, .092, .004], [.25, .085, .091, .004], [.238, .076, .082, .003], [.19, .070, .081, -.002], [.15, .066, .090, -.014], [.115, .063, .112, -.036], [.085, .063, .135, -.055], [.055, .063, .15, -.062], [.032, .061, .153, -.063]], fw = z => { const t = smooth(-.125, -.165, z); return [[B['foot' + L], 1 - t], [B['toe' + L], t]]; };
    const s0 = soft.p.length / 3; soft.loft(bt.map(([y, rx, rz, cz], i) => { const k = smooth(.17, .27, y); return ring(s * HIP[0], y, cz, rx, rz, [[B['foot' + L], 1 - k], [B['shin' + L], k]], i < 4 || i > 7 ? mid : grey, i > 5 ? 2.5 : 2.1); }), n(22, 9), { cap0: true, flip: true, bump: (i, t) => i > 3 && i < 7 ? .004 * (crease(i * 1.6 + cos(t) * 1.4) - .4) : 0 });
    for (let v = s0; v < soft.p.length / 3; v++) if (soft.p[v * 3 + 1] < .13) { const w = fw(soft.p[v * 3 + 2]); for (let k = 0; k < 4; k++) { soft.si[v * 4 + k] = w[k]?.[0] || 0; soft.sw[v * 4 + k] = w[k]?.[1] || 0; } }
    const N = n(26, 12), pts = []; for (let i = 0; i < N; i++) { const t = i / N * 2 * PI, z = -.063 - cos(t) * .162, u = (z + .063) / .158, wd = .068 - .012 * smooth(-.1, .5, u) * smooth(1, .4, u) + (u < 0 ? .003 : -.004); pts.push([s * HIP[0] + Math.sign(sin(t)) * abs(sin(t)) ** .72 * wd, z]); }
    { const a = [.04, .012].map(y => pts.map(([x, z]) => hard.vert(x, y, z, 0, 0, rub, fw(z)))), b = pts.map(([x, z]) => hard.vert(x, .04, z, 0, 0, rub, fw(z))), c = pts.map(([x, z]) => hard.vert(x, .012, z, 0, 0, rub, fw(z))); for (let i = 0; i < N; i++) { const j = (i + 1) % N; hard.ix.push(a[0][i], a[0][j], a[1][i], a[0][j], a[1][j], a[1][i]); if (i > 0 && i < N - 1) hard.ix.push(b[0], b[i + 1], b[i], c[0], c[i], c[i + 1]); } }
    if (!lite) for (let i = 0; i < 9; i++) { const z = .075 - i * .034, wd = .098 - (i > 2 && i < 5 ? .014 : 0) - (i === 8 ? .02 : 0) - (i === 0 ? .016 : 0), bar = new T.BoxGeometry(wd, .014, .019); bar.translate(s * HIP[0], .007, z); hard.geo(bar, z < -.14 ? B['toe' + L] : B['foot' + L], rub); }
    if (!lite) for (const y of [.205, .165]) { const st = new T.TorusGeometry(.076, .0075, 5, 18); st.scale(.96, y > .19 ? 1.1 : 1.2, 1); hard.geo(st, B['foot' + L], dark, M(s * HIP[0], y, y > .19 ? -.001 : -.011, PI / 2 + .12, 0, 0)); }
  }

  // body: hips to neck ring
  const bodyTab = [[1.575, .118, .118, -.012], [1.545, .15, .13, -.006], [1.50, .195, .148, 0], [1.42, .212, .165, .004], [1.30, .208, .165, .004], [1.20, .19, .155, .002], [1.12, .178, .148, 0], [1.03, .186, .153, 0], [.95, .196, .158, 0], [.885, .18, .142, 0], [.845, .11, .09, 0]];
  { let ys = []; for (let y = 1.575; y > .84; y -= y < 1.21 && y > 1.03 ? n(.0118, .045) : n(.0235, .07)) ys.push(y); if (lite) ys.push(.846); ys = bands(ys, [1.19, 1.05]); const rs = ys.map(y => { const [, rx, rz, cz] = prof(bodyTab, y), k = smooth(SPINE - .06, SPINE + .07, y); return ring(0, y, cz, rx, rz, [[B.chest, k], [B.hips, 1 - k]], y < 1.19 && y > 1.05 ? grey : white, 2.35); });
    soft.loft(rs, n(26, 13), { flip: true, cap0: true, cap1: true, bump: (i, t) => { const y = ys[i], w = smooth(1.03, 1.07, y) * smooth(1.2, 1.16, y), c = smooth(1.2, 1.3, y); return .01 * w * (crease(y / .0235 * PI / 2, 1) - .5) * 1.5 + .007 * (1 - w) * (1 - c * .55) * (crease(y * 34 + sin(t * 2) * 1.5 + cos(t * 3) * .8, 2) - .3); } });
    hard.loft([[-.02, .98], [-.014, 1.02], [.014, 1.02], [.02, .98]].map(([d, k]) => ring(0, 1.035 - d, 0, .197 * k, .163 * k, [[B.hips, 1]], dark, 2.35)), n(30, 12), { flip: true });
    hard.geo(box(.07, .045, .02, .008), B.hips, metal, M(0, 1.035, -.166)); }
  hard.geo(new T.TorusGeometry(.128, .0155, n(7, 5), n(30, 13)), B.chest, metal, M(0, 1.58, -.012, PI / 2 + .06)); hard.geo(new T.TorusGeometry(.137, .012, n(7, 4), n(30, 13)), B.chest, acc, M(0, 1.559, -.01, PI / 2 + .06));
  const tube = (pts, n, r, k) => new T.TubeGeometry(new T.CatmullRomCurve3(pts.map(v => new T.Vector3(...v))), n, r, k);
  // shoulder straps
  for (const s of [-1, 1]) hard.geo(tube([[s * .115, 1.24, -.172], [s * .13, 1.40, -.173], [s * .137, 1.505, -.125], [s * .137, 1.553, -.02], [s * .137, 1.52, .10], [s * .13, 1.43, .18]], n(14, 5), .017, n(6, 4)), B.chest, dark);
  // chest unit with a small lit panel and two knobs
  hard.geo(box(.25, .165, .085, .024), B.chest, white, M(0, 1.295, -.198, -.06)); hard.geo(box(.21, .066, .012, .01), B.chest, rub, M(0, 1.325, -.243, -.06)); hard.geo(box(.252, .02, .087, .008), B.chest, acc, M(0, 1.262, -.199, -.06));
  glow.geo(new T.PlaneGeometry(.085, .036), B.chest, C(0x4fc3d9), M(-.045, 1.325, -.2505, -.06, PI)); for (let i = 0; i < 3; i++) glow.geo(new T.PlaneGeometry(.012, .012), B.chest, C([0x5ad06a, 0x5ad06a, 0xe8b23a][i]), M(.035 + i * .022, 1.325, -.2505, -.06, PI));
  if (!lite) for (const x of [-.07, .07]) hard.geo(new T.CylinderGeometry(.017, .02, .022, 14), B.chest, dark, M(x, 1.238, -.246, PI / 2 - .06));
  // backpack: main body, top unit, side tanks, hoses
  hard.geo(box(.40, .56, .175, .045), B.chest, white, M(0, 1.335, .258)); hard.geo(box(.33, .11, .15, .035), B.chest, grey, M(0, 1.655, .262)); hard.geo(box(.25, .30, .02, .02), B.chest, mid, M(0, 1.36, .349)); hard.geo(box(.402, .028, .178, .01), B.chest, acc, M(0, 1.145, .258));
  if (!lite) for (let i = 0; i < 6; i++) hard.geo(new T.BoxGeometry(.2, .012, .008), B.chest, dark, M(0, 1.27 + i * .034, .361));
  for (const s of [-1, 1]) { hard.geo(new T.CapsuleGeometry(.038, .30, n(3, 2), n(10, 7)), B.chest, metal, M(s * .222, 1.33, .275)); if (!lite) for (const y of [1.21, 1.45]) hard.geo(new T.TorusGeometry(.04, .006, 5, 14), B.chest, dark, M(s * .222, y, .275, PI / 2));
    hard.geo(tube([[s * .175, 1.18, .24], [s * .235, 1.13, .13], [s * .235, 1.14, -.05], [s * .185, 1.20, -.165], [s * .105, 1.262, -.205]], n(16, 5), .0135, n(6, 4)), B.chest, s < 0 ? mid : dark); if (!lite) hard.geo(new T.CylinderGeometry(.02, .02, .025, 12), B.chest, metal, M(s * .115, 1.258, -.203, PI / 2, 0, s * .5)); }
  hard.geo(new T.CylinderGeometry(.0035, .005, .26, 6), B.chest, dark, M(.13, 1.82, .29)); hard.geo(new T.SphereGeometry(.009, n(8, 5), n(6, 3)), B.chest, acc, M(.13, 1.95, .29)); glow.geo(new T.BoxGeometry(.05, .014, .006), B.chest, C(0xff5a3c), M(-.12, 1.655, .338));

  // arms and gloves
  const armTab = [[1.555, .035, .035, 0], [1.54, .062, .062, 0], [1.51, .082, .084, 0], [1.46, .088, .092, 0], [1.38, .081, .085, 0], [1.27, .073, .077, 0], [1.20, .070, .075, .004], [1.12, .068, .072, 0], [1.03, .061, .064, -.002], [.965, .052, .055, -.004]];
  for (const [s, L] of [[-1, 'L'], [1, 'R']]) {
    let ys = []; for (let y = 1.555; y > .96; y -= y > 1.5 ? n(.013, .02) : abs(y - ELB) < .085 ? n(.0112, .035) : n(.02, .08)) ys.push(y); if (lite) ys.push(.962); ys = bands(ys, [1.475, 1.385, 1.335, ELB + .07, ELB - .07]); const X = s * SHO[0];
    soft.loft(ys.map(y => { const [, rx, rz, cz] = prof(armTab, y), k = smooth(ELB + .05, ELB - .05, y); return ring(X, y, cz, rx, rz, [[B['arm' + L], 1 - k], [B['fore' + L], k]], y < 1.385 && y > 1.335 ? acc : abs(y - ELB) < .07 || y > 1.475 ? grey : white); }), n(20, 9), { flip: true, cap0: true, bump: (i, t) => { const y = ys[i], e = exp(-(((y - ELB) / .055) ** 2)), sh = exp(-(((y - 1.45) / .035) ** 2)), lo = smooth(1.08, 1.0, y);
      return .0075 * e * (crease(y / .0225 * PI / 2, 1) - .5) * 1.6 + .006 * sh * (crease(y * 95 + cos(t)) - .4) + .008 * lo * (crease(y * 82 + s * sin(t) * 1.4) - .3) + .005 * (1 - e) * (crease(y * 37 + cos(t + s) * 1.8 + sin(2 * t), 2) - .3); } });
    hard.geo(new T.TorusGeometry(.09, .0125, n(7, 4), n(26, 12)), B.chest, metal, M(s * .20, 1.47, 0, 0, PI / 2, 0)); // shoulder bearing
    const H = B['hand' + L], F = B['fin' + L], P = B['tip' + L]; hard.loft([[.985, .058], [.978, .064], [.955, .064], [.948, .057]].map(([y, r]) => ring(X, y, -.003, r * .95, r, [[B['fore' + L], 1]], metal)), n(20, 9), { flip: true, cap0: true, cap1: true });
    soft.loft([[.952, .046, .049, 0], [.925, .047, .051, -.002], [.905, .036, .046, -.004], [.885, .031, .046, -.006], [.86, .030, .049, -.006], [.835, .028, .049, -.005], [.818, .022, .046, -.004]].map(([y, rx, rz, cz], i) => ring(X, y, cz, rx, rz, [[H, 1]], i < 2 ? mid : grey, 2.5)), n(16, 8), { flip: true, cap1: true });
    for (let f = 0; f < 4; f++) { const z = -.040 + f * .0245, len = [.074, .083, .078, .062][f], r = [.0142, .0147, .0142, .013][f]; soft.loft((lite ? [0, .45, .85, 1] : [0, .18, .4, .5, .6, .82, .94, 1]).map((q, i) => { const rr = r * (lite ? [1, 1.02, .9, .3] : [1, 1.02, .98, 1.06, .97, .95, .7, .25])[i], k = smooth(.38, .62, q), b = smooth(0, .2, q); return ring(X - s * .001, .826 - q * len, z, rr, rr, [[H, 1 - b], [F, b * (1 - k)], [P, b * k]], q > .7 ? rub : grey); }), n(9, 5), { flip: true, cap1: true }); }
    { const a = new T.Vector3(X - s * .006, .892, -.034), d = new T.Vector3(-s * .18, -.72, -.68).normalize(), x = new T.Vector3(1, 0, 0).cross(d).normalize(), y = d.clone().cross(x); soft.loft((lite ? [-.1, .45, .85, 1.02] : [-.1, .15, .45, .6, .85, .96, 1.02]).map((q, i) => { const r = .0168 * (lite ? [1.1, 1, .9, .3] : [1.1, 1.08, .97, 1.03, .94, .7, .25])[i]; return { c: a.clone().addScaledVector(d, q * .078).toArray(), a: x.clone().multiplyScalar(r).toArray(), b: y.clone().multiplyScalar(r).toArray(), w: [[H, 1]], col: q > .7 ? rub : grey }; }), n(9, 6), { cap1: true }); }
    hard.geo(box(.05, .06, .012, .012), H, mid, M(X + s * .031, .862, -.004, 0, PI / 2)); // knuckle guard
  }
  { const X = -SHO[0]; hard.geo(box(.062, .085, .018, .01), B.foreL, dark, M(X - .062, 1.055, -.012, 0, PI / 2)); glow.geo(new T.PlaneGeometry(.042, .058), B.foreL, C(0x3f9fb5), M(X - .0725, 1.055, -.012, 0, -PI / 2)); } // wrist display
  if (lite) { const h = buildHelmet(T, true), at = m => new T.Matrix4().makeTranslation(...HEAD), v = new Bag(T); soft.geo(h.shell, B.head, white, at()); soft.geo(h.rim, B.head, mid, at()); soft.geo(h.crest, B.head, acc, at()); v.geo(h.visor, B.head, white, at()); return { main: soft.build(), visor: v.build() }; }
  return { soft: soft.build(), hard: hard.build(), glow: glow.build() };
}

function buildHelmet(T, lite = false) {
  const n = (a, b) => lite ? b : a;
  // polar coordinates around the forward axis; the opening is wider than it is high
  const open = a => { const c = cos(a), s = sin(a); return 1 / hypot(c / 1.32, s / (s > 0 ? .98 : 1.02)); };
  const patch = (r, from, to, nA, nR, col) => { const p = [], ix = [], c = []; for (let i = 0; i <= nR; i++) for (let j = 0; j <= nA; j++) { const a = j / nA * 2 * PI, t = mix(from(a), to(a), i / nR), k = r(a, t); p.push(cos(a) * sin(t) * k, sin(a) * sin(t) * k * 1.04, -cos(t) * k * 1.05); if (col) { const q = col(a, t); c.push(q.r, q.g, q.b); } }
    for (let i = 0; i < nR; i++) for (let j = 0; j < nA; j++) { const a = i * (nA + 1) + j, b = a + 1, d = a + nA + 1; ix.push(a, b, d, b, d + 1, d); } const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(p, 3)); if (c.length) g.setAttribute('color', new T.Float32BufferAttribute(c, 3)); g.setIndex(ix); g.computeVertexNormals(); const n = g.attributes.normal;
    for (let i = 0; i <= nR; i++) { const a = i * (nA + 1), b = a + nA, x = n.getX(a) + n.getX(b), y = n.getY(a) + n.getY(b), z = n.getZ(a) + n.getZ(b), l = hypot(x, y, z) || 1; n.setXYZ(a, x / l, y / l, z / l); n.setXYZ(b, x / l, y / l, z / l); } return g; };
  const W = new T.Color(0xdedbd2), D = new T.Color(0x2b2d31), shell = patch((a, t) => .166 + .012 * smooth(0, .08, t - open(a)), a => open(a), () => PI, n(38, 20), n(12, 6), (a, t) => { return t < open(a) + .05 ? D : W; });
  const visor = patch(() => .163, () => 0, a => open(a) + .06, n(38, 20), n(9, 5)), rimPts = []; for (let i = 0; i < 40; i++) { const a = i / 40 * 2 * PI, t = open(a) - .01; rimPts.push(new T.Vector3(cos(a) * sin(t) * .169, sin(a) * sin(t) * .169 * 1.04, -cos(t) * .169 * 1.05)); }
  const crest = new T.TorusGeometry(.1755, .0045, n(6, 4), n(26, 9), 2.05); crest.rotateZ(.98); crest.rotateY(PI / 2); crest.scale(5.2, 1.04, 1.05);
  return { shell, visor, crest, rim: new T.TubeGeometry(new T.CatmullRomCurve3(rimPts, true), n(48, 20), .0065, n(5, 3), true) };
}

// Sole print as a height picture: dark is deep, mid grey is untouched ground, light is soil pushed up around the edge.
function solePicture(T) {
  const c = document.createElement('canvas'); c.width = 128; c.height = 256; const x = c.getContext('2d'), out = g => { x.beginPath(); for (let i = 0; i <= 48; i++) { const t = i / 48 * 2 * PI, v = -cos(t), wd = (.064 - .012 * smooth(-.1, .5, v) * smooth(1, .4, v) + (v > 0 ? -.004 : .003)) / .064; x.lineTo(64 + Math.sign(sin(t)) * abs(sin(t)) ** .72 * (40 * wd + g), 128 + v * (104 + g)); } x.closePath(); };
  x.fillStyle = 'rgb(128,128,128)'; x.fillRect(0, 0, 128, 256); x.filter = 'blur(5px)'; x.fillStyle = 'rgb(176,176,176)'; out(9); x.fill(); x.filter = 'blur(1px)'; x.fillStyle = 'rgb(62,62,62)'; out(0); x.fill(); x.save(); out(-5); x.clip(); x.filter = 'blur(.6px)'; x.fillStyle = 'rgb(16,16,16)'; for (let i = 0; i < 9; i++) x.fillRect(20, 26 + i * 22.6, 88, 12.5); x.restore(); x.filter = 'none';
  const t = new T.CanvasTexture(c); t.anisotropy = 8; return t;
}

class Prints {                                            // footprints and kicked-up soil, added to the scene the astronaut stands in
  constructor(T, parent, look) {
    const N = this.N = 500; this.T = T; this.parent = parent; this.i = 0; this.look = look; const g = new T.PlaneGeometry(.2, .4).rotateX(-PI / 2), k = this.k = new T.InstancedBufferAttribute(new Float32Array(N), 1); g.setAttribute('aK', k); this.tex = solePicture(T);
    this.u = { map: { value: this.tex }, sun: { value: new T.Vector3(.4, .6, .3) }, blur: { value: look.blur }, deep: { value: look.deep }, tint: { value: new T.Color(look.dust).lerp(new T.Color(1, 1, 1), .35) } };
    const m = new T.ShaderMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, uniforms: this.u,
      vertexShader: `#include <common>\n#include <logdepthbuf_pars_vertex>\nattribute float aK; varying vec2 vU; varying vec3 vR, vF, vN; varying float vK, vD; void main(){ vU = uv; vK = aK; mat3 r = mat3(instanceMatrix); vR = normalize(mat3(modelMatrix) * r[0]); vF = -normalize(mat3(modelMatrix) * r[2]); vN = normalize(mat3(modelMatrix) * r[1]); vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.); vD = -mvPosition.z; gl_Position = projectionMatrix * mvPosition;\n#include <logdepthbuf_vertex>\n}`,
      fragmentShader: `#include <common>\n#include <logdepthbuf_pars_fragment>\nuniform sampler2D map; uniform vec3 sun, tint; uniform float blur, deep; varying vec2 vU; varying vec3 vR, vF, vN; varying float vK, vD; float H(vec2 p){ return texture2D(map, p, blur).r; } void main(){\n#include <logdepthbuf_fragment>\n float h = H(vU), e = exp2(blur) / 128.; float dx = H(vU + vec2(e, 0.)) - H(vU - vec2(e, 0.)), dy = H(vU + vec2(0., e * .5)) - H(vU - vec2(0., e * .5)); vec3 n = normalize(vN - (vR * dx + vF * dy) * deep * vK); float a = max(dot(n, sun), 0.), b = max(dot(vN, sun), .08); float s = a / b - 1. - max(0., .5 - h) * .55 * vK;
        vec2 q = abs(vU - .5) * 2.; float edge = smoothstep(1., .85, max(q.x, q.y)) * smoothstep(70., 30., vD); if (s < 0.) gl_FragColor = vec4(0., 0., 0., min(.82, -s * .85) * edge); else gl_FragColor = vec4(tint, min(.4, s * .3) * edge);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}` });
    const mesh = this.mesh = new T.InstancedMesh(g, m, N); mesh.count = 0; mesh.frustumCulled = false; mesh.renderOrder = 1; parent.add(mesh);
    const P = this.P = 220; this.pos = new Float32Array(P * 3).fill(-1e4); this.vel = new Float32Array(P * 3); this.inf = new Float32Array(P * 2); this.life = new Float32Array(P); this.j = 0; const pg = this.pg = new T.BufferGeometry(); pg.setAttribute('position', new T.BufferAttribute(this.pos, 3)); pg.setAttribute('aI', new T.BufferAttribute(this.inf, 2));
    this.pm = new T.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { col: { value: new T.Color(look.dust) }, H: { value: 900 } }, vertexShader: `#include <common>\n#include <logdepthbuf_pars_vertex>\nattribute vec2 aI; uniform float H; varying float vA; void main(){ vA = aI.y; vec4 mvPosition = modelViewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * mvPosition; gl_PointSize = clamp(aI.x * H / max(.2, -mvPosition.z), 1., 160.);\n#include <logdepthbuf_vertex>\n}`,
      fragmentShader: `#include <common>\n#include <logdepthbuf_pars_fragment>\nuniform vec3 col; varying float vA; void main(){\n#include <logdepthbuf_fragment>\n float r = length(gl_PointCoord - .5) * 2.; if (r > 1. || vA <= 0.) discard; gl_FragColor = vec4(col, vA * (1. - r * r));\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}` });
    this.pts = new T.Points(pg, this.pm); this.pts.frustumCulled = false; this.pts.renderOrder = 2; parent.add(this.pts); this.M = new T.Matrix4(); this.a = new T.Vector3(); this.b = new T.Vector3(); this.c = new T.Vector3(); this.findSun();
  }
  findSun() { this.parent.traverse(o => { if (o.isDirectionalLight && o.intensity > 0) { this.a.setFromMatrixPosition(o.matrixWorld); this.b.setFromMatrixPosition(o.target.matrixWorld); this.a.sub(this.b); if (this.a.lengthSq() > .01) this.u.sun.value.copy(this.a.normalize()); } }); }
  put(w, x, z, yaw, side, force) {
    const D = w.data, sf = D.surface ? D.surface(x, z) : { soft: .5 }, y = D.ground(x, z); if (abs(y - w.y) > .25 || D.inside?.(x, z)) return;   // no print on a rock or a floor
    if (this.i % 20 === 0) this.findSun(); const n = D.normal ? D.normal(x, z) : [0, 1, 0], k = smooth(.08, .45, sf.soft) * min(1.25, .8 + force * .15);
    if (k > .02) { const i = this.i++ % this.N, N = this.b.set(...n), F = this.a.set(sin(yaw), 0, cos(yaw)); F.addScaledVector(N, -F.dot(N)).normalize(); const R = this.c.crossVectors(N, F); this.M.makeBasis(R, N, F); this.M.setPosition(x + n[0] * .004, y + .004 * n[1], z + n[2] * .004); this.mesh.setMatrixAt(i, this.M); this.k.array[i] = k; this.k.needsUpdate = true; this.mesh.instanceMatrix.needsUpdate = true; this.mesh.count = min(this.N, this.i); }
    const c = Math.round((2 + force * 6) * smooth(.05, .5, sf.soft)); for (let q = 0; q < min(28, c); q++) { const j = this.j++ % this.P, a = Math.random() * 2 * PI, s = (.15 + Math.random() * .5) * (.6 + force * .35), o = j * 3; this.pos[o] = x + cos(a) * .07; this.pos[o + 1] = y + .015; this.pos[o + 2] = z + sin(a) * .1; this.vel[o] = cos(a) * s + w.vx * .28 * Math.random(); this.vel[o + 1] = (.2 + Math.random() * .7) * (.5 + force * .3); this.vel[o + 2] = sin(a) * s + w.vz * .28 * Math.random(); this.life[j] = 1; this.inf[j * 2] = .012 + Math.random() * .02; this.inf[j * 2 + 1] = .6; }
  }
  update(dt, w) { const g = w.f.g, rho = w.f.rho, drag = rho ? 1 + 5 * min(1, rho) : 0; let any = false; for (let j = 0; j < this.P; j++) { if (this.life[j] <= 0) continue; any = true; const o = j * 3, k = exp(-drag * dt); this.vel[o] *= k; this.vel[o + 2] *= k; this.vel[o + 1] = this.vel[o + 1] * k - g * dt * (rho > .5 ? .12 : rho ? .5 : 1); for (let d = 0; d < 3; d++) this.pos[o + d] += this.vel[o + d] * dt;
      if (rho) { this.life[j] -= dt / (rho > .5 ? 1.3 : 1); this.inf[j * 2] += dt * .11; this.inf[j * 2 + 1] = .28 * max(0, this.life[j]); } if (this.pos[o + 1] < w.data.ground(this.pos[o], this.pos[o + 2])) { if (!rho) this.life[j] = 0; else { this.vel[o + 1] = 0; this.pos[o + 1] += .005; } } if (this.life[j] <= 0) { this.inf[j * 2 + 1] = 0; this.pos[o + 1] = -1e4; } }
    if (any) { this.pg.attributes.position.needsUpdate = this.pg.attributes.aI.needsUpdate = true; this.pm.uniforms.H.value = (globalThis.innerHeight || 900) * min(2, globalThis.devicePixelRatio || 1) * (G.dots?.k ?? 1); } }
  dispose() { this.parent.remove(this.mesh, this.pts); this.mesh.geometry.dispose(); this.mesh.material.dispose(); this.mesh.dispose(); this.pg.dispose(); this.pm.dispose(); this.tex.dispose(); }
}

// Skeleton shared by astronaut and people. Joints sit at the rest positions above.
function makeRig(T, parent, J = SUITED) {
  const at = { hips: [0, J.hy, 0], chest: [0, J.sp, 0], head: [0, J.nk, 0], mouth: [0, 1.5735, -.0962] }, par = { chest: 'hips', head: 'chest', mouth: 'head' };
  for (const [s, L] of [[-1, 'L'], [1, 'R']]) { const X = s * J.hx, Y = s * J.sx; Object.assign(at, { ['thigh' + L]: [X, J.hy, 0], ['shin' + L]: [X, J.kn, 0], ['foot' + L]: [X, J.an, 0], ['toe' + L]: [X, .03, -.145], ['arm' + L]: [Y, J.sy, 0], ['fore' + L]: [Y, J.el, 0], ['hand' + L]: [Y, J.wr, 0], ['fin' + L]: [Y, J.fin, 0], ['tip' + L]: [Y, J.tip, 0] });
    Object.assign(par, { ['thigh' + L]: 'hips', ['shin' + L]: 'thigh' + L, ['foot' + L]: 'shin' + L, ['toe' + L]: 'foot' + L, ['arm' + L]: 'chest', ['fore' + L]: 'arm' + L, ['hand' + L]: 'fore' + L, ['fin' + L]: 'hand' + L, ['tip' + L]: 'fin' + L }); }
  const b = {}, bones = BONES.map(n => { const o = b[n] = new T.Bone(); o.name = n; return o; }); for (const n of BONES) { const p = par[n], a = at[n], q = p ? at[p] : [0, 0, 0]; b[n].position.set(a[0] - q[0], a[1] - q[1], a[2] - q[2]); (p ? b[p] : parent).add(b[n]); }
  return { b, bones };
}

// Moves the skeleton from the walker's state. opt.helmet: gloves kept in the first-person view. opt.arm(i, angles) may change one arm's angles.
function makePose(T, { b, body, root, eye, J = SUITED }) {
  const V = () => new T.Vector3(), Q = () => new T.Quaternion(), v1 = V(), v2 = V(), v3 = V(), v4 = V(), v5 = V(), X = V(), Y = V(), Z = V(), m4 = new T.Matrix4(), qH = Q(), qC = Q(), qA = Q(), qB = Q(), qF = Q(), q1 = Q(), e = new T.Euler(0, 0, 0, 'YXZ'), hipAt = V(), target = V(), hang = V(), pole = V(), sh = V(), feet = [V(), V()];
  // two-bone reach: from joint a to target t, lengths l1 l2, middle joint bends toward pole. Results in qA (upper) and qB (lower).
  const aim = (out, dir, side) => { Y.copy(dir).negate(); X.copy(side).addScaledVector(Y, -side.dot(Y)).normalize(); Z.crossVectors(X, Y); return out.setFromRotationMatrix(m4.makeBasis(X, Y, Z)); };
  const reach = (a, t, l1, l2, pole, sx) => { const d = v1.copy(t).sub(a), L = clamp(d.length(), abs(l1 - l2) + .05, l1 + l2 - .002); d.normalize(); const p = v2.copy(pole).addScaledVector(d, -pole.dot(d)).normalize(), c = (L * L + l1 * l1 - l2 * l2) / (2 * L), h = sqrt(max(0, l1 * l1 - c * c)), side = v3.crossVectors(d, p).multiplyScalar(sx); v4.copy(d).multiplyScalar(c).addScaledVector(p, h); const k = v5.copy(d).multiplyScalar(L).sub(v4).normalize(); v4.normalize(); aim(qA, v4, side); aim(qB, k, side); };
  const s = { bend: .02, lean: .05, roll: 0, twist: 0, air: 0, carry: 0, view: 0, kneel: 0, down: 0, slide: 0, t: 0, fy: [0, 0], run: 0, first: true, hy: 0, hp: 0, talk: 0, nod: 0, tk: [0, 0], tv: [V(), V()], hand: 1 };
  const fn = (w, dt, opt = {}) => {
    const F = w.f, st = w.state, g = F.g; s.t += dt; const E = k => s.first ? 1 : 1 - exp(-dt * k), to = (n, v, k = 9) => { s[n] += (v - s[n]) * E(k); }, inHelmet = !!opt.helmet;
    const wy = w.yaw + (inHelmet ? 0 : w.face || 0);
    root.position.set(w.x, w.y, w.z); root.rotation.y = wy;
    const v = w.speed, sy = sin(wy), cy = cos(wy), lf = v > .05 ? (-sy * w.vx - cy * w.vz) / v : 1, lr = v > .05 ? (cy * w.vx - sy * w.vz) / v : 0, moving = w.cadence > 0, isRun = st === 'run' || st === 'lope', low = clamp(1 - g / 5, 0, 1), air = !w.grounded, dir = lf < -.05 ? -1 : 1;
    const aF = -sy * w.ax - cy * w.az, land = w.landT < .7 && w.landV > .4 ? min(.24, .07 + w.landV * .045) * (w.landT < .1 ? w.landT / .1 : exp(-(w.landT - .1) * 6)) : 0;
    to('run', isRun ? 1 : 0, 8); to('air', air ? 1 : 0, air ? 9 : 22); to('carry', w.carrying ? 1 : 0, 6); to('kneel', st === 'stumble' ? 1 : 0, 7); to('down', st === 'down' ? 1 : 0, 3.2); to('slide', st === 'slide' ? 1 : 0, 8); to('view', inHelmet ? 1 : 0, 30);
    to('bend', (opt.plain ? .003 : .012) + .03 * s.run + (w.crouch > 0 ? .05 + .2 * min(1, w.crouch / .28) : 0) + .1 * s.slide, w.crouch > 0 ? 16 : 10);
    to('lean', (opt.plain ? 0 : .045 + .07 * low) + clamp(atan2(aF, g) * .55, -.3, .35) + (moving ? .05 + .1 * s.run * (1 + .5 * low) : 0) * dir * (opt.plain ? .5 : 1) + (w.grade > 0 && v > .1 ? w.grade * .5 : 0) - .16 * s.slide + (w.crouch > 0 ? .28 : 0), 6); to('roll', clamp(-lr * v * .04, -.12, .12), 6);
    const ang = v > .1 ? atan2(-lr * dir, lf * dir) : 0; to('twist', moving ? clamp(ang, -.8, .8) : 0, 7);
    const idle = moving || air ? 0 : 1, breath = sin(s.t * 1.7) * .004;
    // each boot: planted and moving back with the ground, then swinging forward. along: metres ahead of the hips
    const size = opt.scale || 1, travel = min(.9, 2 * w.stance * w.stepLength / size), d = w.stance, off = .62 - .22 * low, heel = (1 - s.run * .75) * .32; let lowest = 0, vault = J.hy - (opt.plain ? .003 : .012);
    for (const i of [0, 1]) {
      const sd = i ? 1 : -1, p = (w.gait + i * .5) % 1; let along = 0, up = 0, pitch = 0;
      if (moving) { if (p < d) { const q = p / d; along = (.5 - q) * travel; pitch = heel * smooth(.16, 0, q) - off * smooth(.62, 1, q); up = pitch < 0 ? sin(-pitch) * .15 : sin(pitch) * .08; if (s.run < .5) vault = min(vault, J.an + up + sqrt(J.reach ** 2 - along * along)); }
        else { const q = (p - d) / (1 - d), qq = smooth(0, 1, q), v0 = travel * (1 - d) / d * .5; along = mix(-.5, .5, qq) * travel - v0 * q * (1 - q) * (1 - 2 * q) * .8; const heelUp = heel * smooth(.5, 1, q), hgt = mix(.075, mix(.24, .13, low), s.run) * min(1, v / F.walk + .3); up = hgt * sin(PI * min(1, q * 1.12)) * (q > .89 ? smooth(1, .89, q) : 1) + .15 * sin(off) * smooth(.35, 0, q) + .08 * sin(heelUp); pitch = -(off + s.run * .35) * smooth(.75, 0, q) + heelUp; } }
      const f = feet[i].set(sd * ((moving ? J.hx - .01 - .015 * s.run : J.hx + .02) + .07 * s.slide) + (v > .05 ? lr * dir * along : 0), 0, (v > .05 ? -abs(lf) * along : 0) + (moving ? 0 : sd * (opt.plain ? .012 : .035))), gd = air ? 0 : clamp(w.data.ground(w.x + (cy * f.x + sy * f.z) * size, w.z + (-sy * f.x + cy * f.z) * size) - w.y, -.3, .3) / size;
      s.fy[i] += (gd - s.fy[i]) * E(18); f.up = up; f.pitch = pitch; f.y = s.fy[i]; if (!air) lowest = min(lowest, f.y);
    }
    s.vault = s.first ? vault : s.vault + (vault - s.vault) * E(22); // walking: the hip swings over the planted leg
    const n = w.data.normal && !air ? w.data.normal(w.x, w.z) : [0, 1, 0], slopeF = atan2(-(n[0] * -sy + n[2] * -cy), n[1]);          // positive: ground rises ahead
    // body: standing height minus bend, plus the flight between running steps
    b.hips.position.set(moving ? sin((w.gait - d / 2) * 2 * PI) * -.018 * (1 - .5 * s.run) : 0, mix(s.vault, J.hy, max(s.run, s.air)) - s.bend - land - (moving ? .085 * travel * travel : 0) * s.run + breath * idle + w.lift / size + lowest * .85 - .34 * s.kneel, .015 + s.lean * .06 - .05 * s.kneel); const cyc = moving ? cos(w.gait * 2 * PI) : 0;   // +1 when the left boot is ahead
    qH.setFromEuler(e.set(-s.lean * .45 - .3 * s.kneel, s.twist * .75 - cyc * .07 * dir, s.roll * .5)); b.hips.quaternion.copy(qH); qC.setFromEuler(e.set(-s.lean * .7 - land * .7 - .5 * s.kneel - s.air * .06 + (inHelmet || opt.plain ? 0 : clamp(w.pitch, -.5, .5) * .12) + breath * 2, -s.twist * .75 + cyc * .15 * dir + (opt.turn || 0), s.roll * .5)); b.chest.quaternion.copy(qC);

    // attention: head first, then the shoulders; talking and nodding
    const act = opt.person && st !== 'down' && !w.carrying ? w.gesture : null, look = opt.person && w.lookAt; let ly = 0, lp = 0, dirL = null; if (look) { const dx = look.x - w.x, dz = look.z - w.z, dh = hypot(dx, dz); ly = atan2(sin(atan2(-dx, -dz) - wy), cos(atan2(-dx, -dz) - wy)); lp = clamp(atan2((look.y ?? w.y + 1.6) - w.y - 1.6, max(.3, dh)), -.5, .45); if (abs(ly) > 2.3) ly = lp = 0; else dirL = v1.set(-sin(ly) * cos(lp), sin(lp), -cos(ly) * cos(lp)); }
    if (opt.person) { const soft = opt.suit ? .3 : 1, ph = opt.person.phase, wander = look ? 0 : (sin(s.t * .37 + ph) + sin(s.t * .23 + ph * 2)) * .18 * idle; to('hy', clamp(ly, -1.15, 1.15) + wander, 5); to('hp', lp, 5); to('talk', act === 'talk' ? 1 : 0, 6); to('nod', act === 'nod' ? 1 : 0, 8); const tw = s.hy * .3; q1.setFromEuler(e.set(0, tw, 0)); qC.multiply(q1); b.chest.quaternion.copy(qC);
      e.order = 'YXZ'; const nod = (abs(sin(s.t * 4.2)) - .4) * -.24 * s.nod; b.head.quaternion.setFromEuler(e.set((s.hp + nod + sin(s.t * 3.1 + ph) * .05 * s.talk) * soft + s.lean * .8, (s.hy * .7 + sin(s.t * 1.3 + ph) * .1 * s.talk) * soft, sin(s.t * .9 + ph) * .04 * (idle + s.talk) * soft)); if (opt.suit) b.chest.rotateX(nod * .35 + sin(s.t * 3.1) * .02 * s.talk);
      b.mouth.scale.set(1 - .15 * s.talk, .35 + s.talk * max(0, sin(s.t * 13 + ph) * .9 + sin(s.t * 7.7) * 1.1 + .5) * 1.5, 1); }
    if (act === 'point' && dirL) { if (s.tk[0] < .1 && s.tk[1] < .1) s.hand = ly < 0 ? 1 : 0; dirL.applyQuaternion(q1.copy(qH).multiply(qC).invert()); hipAt.copy(dirL); }
    const pointing = act === 'point' && dirL, dirX = hipAt.x, dirY = hipAt.y, dirZ = hipAt.z;

    for (const i of [0, 1]) {
      const L = i ? 'R' : 'L', sd = i ? 1 : -1, f = feet[i], a = hipAt.set(sd * J.hx, 0, 0).applyQuaternion(qH).add(b.hips.position), sl = slopeF * (1 - s.air) * (1 - smooth(0, .08, f.up)), vy = w.vy;
      // hanging legs in flight, one a little ahead; straightening before touchdown
      const tuck = s.air * clamp(.6 + vy * .12, .25, 1), t = target.set(f.x, J.an + f.y + f.up, f.z); hang.set(sd * .12, max(a.y - .80 + .11 * tuck, J.an - .03), sd * (.09 + .05 * tuck) + .05); t.lerp(hang, s.air);
      if (s.kneel > .01) t.lerp(hang.set(sd * .13, J.an + .02, i ? .30 : -.12), s.kneel); if (s.down > .01) t.lerp(hang.set(sd * .16, a.y - .81, sd * .03), s.down);
      reach(a, t, J.hy - J.kn, J.kn - J.an, pole.set(sd * ((opt.plain ? .04 : .12) + .1 * s.air) - lr * .2, 0, -1), 1);
      b['thigh' + L].quaternion.copy(q1.copy(qH).invert().multiply(qA)); b['shin' + L].quaternion.copy(q1.copy(qA).invert().multiply(qB));
      qF.setFromEuler(e.set(mix(f.pitch + sl, -.42 + .3 * smooth(.3, -1.2, vy) * (w.airTime > .3 ? 1 : 0), s.air) - (i ? .9 : 0) * s.kneel - .9 * s.down, s.twist * .8 - sd * .1, 0)); b['foot' + L].quaternion.copy(q1.copy(qB).invert().multiply(qF)); b['toe' + L].rotation.x = moving && !air ? max(0, -f.pitch) * .75 * (f.up < .12 ? 1 : .3) : 0;

      // arms: loose swing against the legs; a pressurised suit keeps the elbows bent
      const sg = (i ? 1 : -1) * cyc * dir, free = opt.plain || F.suit === G.WALKER.suits.light, sw = mix(.26, .42 - .14 * low, s.run) * (moving ? min(1, v / F.walk) : 0); let P = mix(free ? .06 : .16 + .1 * low, .22, s.run) + sg * sw, Rr = mix(opt.plain ? .12 : .17, .22 + .22 * low, s.run) + breath, El = mix(opt.plain ? .18 : free ? .32 : .55, 1.25 - .25 * low, s.run) + sg * .18 * s.run;
      const flail = w.airTime > F.airTime * 1.1 && air ? 1 : 0; P = mix(P, mix(.55, .2, clamp(-vy * .5, 0, 1)) + (flail ? sin(s.t * 7 + i * 2.4) * .5 : 0), s.air); Rr = mix(Rr, .55 + .25 * flail, s.air); El = mix(El, .7, s.air); if (w.crouch > 0) P -= .6 * min(1, w.crouch / .25); P += land * 1.8; Rr = mix(Rr, .85, s.slide); P = mix(P, 1.15, s.kneel); El = mix(El, .35, s.kneel); P = mix(P, 2.3, s.down); El = mix(El, .9, s.down); Rr = mix(Rr, .45, s.down);
      const A = { P, R: Rr, E: El, W: .25, C: .42 + .2 * s.run - .2 * s.air, k: 1 }; let want = false;
      if (opt.person) { const t2 = s.t + opt.person.phase, on = s.talk * (sin(t2 * .8 + i * 2.6) > -.35 ? 1 : .25); A.P = mix(A.P, .42 + .16 * sin(t2 * 2.3 + i * 1.7), on); A.E = mix(A.E, 1.35 + .3 * sin(t2 * 3.4 + i), on); A.W = mix(.25, .5, on); A.R = mix(A.R, .2 + .1 * sin(t2 * 1.9), on); A.C = mix(A.C, .25, on); A.k = 1 - .45 * s.talk;
        if (pointing && i === s.hand) { want = true; s.tv[i].lerp(v1.set(sd * J.sx + dirX * .56, J.sy - J.sp + dirY * .56, dirZ * .56), s.tk[i] < .05 ? 1 : E(8)); A.C = .06; }
        else if (!pointing && !act && idle && !opt.suit && s.run < .1 && v < .05) { const id = opt.person.idle; if (id === 1 && i === (opt.person.phase > 3 ? 1 : 0)) { want = true; s.tv[i].set(sd * .165, .985 - J.sp, -.02); A.C = .9; } else if (id === 2) { want = true; s.tv[i].set(sd * .035, .955 - J.sp - i * .02, -.165 * opt.person.build); A.C = .7; } }
        s.tk[i] += ((want ? 1 : 0) - s.tk[i]) * E(6); }
      s['P' + i] = s.first ? A.P : s['P' + i] + (A.P - s['P' + i]) * E(14 * A.k); s['R' + i] = s.first ? A.R : s['R' + i] + (A.R - s['R' + i]) * E(10 * A.k); s['E' + i] = s.first ? A.E : s['E' + i] + (A.E - s['E' + i]) * E(12 * A.k);
      e.order = 'ZXY'; const arm = b['arm' + L].quaternion.setFromEuler(e.set(s['P' + i], 0, sd * s['R' + i])); e.order = 'YXZ'; const fore = b['fore' + L].quaternion.setFromEuler(e.set(s['E' + i], sd * A.W, 0));
      if (s.tk[i] > .01) { sh.set(sd * J.sx, J.sy - J.sp, 0); reach(sh, s.tv[i], J.sy - J.el, J.el - J.wr + .03, pole.set(sd * .9, -.5, .7), -1); arm.slerp(qA, s.tk[i]); fore.slerp(q1.copy(qA).invert().multiply(qB), s.tk[i]); }
      const h = s.view * (1 - s.down), k = max(s.carry, h); let cu = A.C; if (k > .005) {                    // reach for the load, or keep the gloves in the lower part of the helmet view
        sh.set(sd * J.sx, J.sy - J.sp, 0); const tg = target; if (w.carrying || s.carry > h * .5) tg.set(sd * .205, .02 + .15 * h, -.33 - .05 * h); else { tg.set(sd * (.185 - .02 * s.run), -.265 + sg * .055 * (moving ? 1 : 0) * (1 + s.run) + s.air * .05 - land * .3 + breath, -.40 - sg * .05); tg.applyQuaternion(q1.setFromEuler(e.set(clamp(w.pitch, -.55, .5) * .55 + s.lean * 1.1, 0, 0))); tg.add(eye.position); }
        reach(sh, tg, J.sy - J.el, J.el - J.wr + .05, pole.set(sd * .75, -1, .25), -1); arm.slerp(qA, k); fore.slerp(q1.copy(qA).invert().multiply(qB), k); cu = mix(cu, w.carrying ? .55 : .62, k); }
      b['hand' + L].rotation.set(k * .1, 0, 0); b['fin' + L].rotation.z = -sd * cu; b['tip' + L].rotation.z = -sd * cu * 1.15;
    }
    body.rotation.x = -s.down * PI / 2 * .97; body.position.set(0, s.down * .24, s.down * .8); s.first = false;
  };
  fn.s = s; return fn;
}

// color: accent colour. prints: false leaves no footprints. world: only for the colour of the dust.
G.makeAstronaut = ({ color = 0xc8562c, prints = true, world } = {}) => {
  const T = G.THREE, root = new T.Group(), body = new T.Group(); root.name = 'astronaut'; root.add(body);
  const { b, bones } = makeRig(T, body); root.updateMatrixWorld(true); const skel = new T.Skeleton(bones), cloth = clothMap(T), dustU = { dustC: { value: new T.Color(0x8a6a50) }, dustK: { value: .1 } };
  const dusty = m => { m.onBeforeCompile = s => { Object.assign(s.uniforms, dustU); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vRest;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vRest; uniform vec3 dustC; uniform float dustK;').replace('#include <color_fragment>', '#include <color_fragment>\n{ float w = sin(vRest.x * 61. + vRest.y * 23.) * sin(vRest.z * 57. - vRest.y * 31.) * .12; float d = clamp(dustK * (smoothstep(.75, .05, vRest.y + w) + .12), 0., .9); diffuseColor.rgb = mix(diffuseColor.rgb, dustC, d); }'); }; return m; };
  const geo = buildSuit(T, color), hel = buildHelmet(T), mats = { soft: dusty(new T.MeshStandardMaterial({ vertexColors: true, roughness: .93, normalMap: cloth, normalScale: new T.Vector2(.7, .7) })), hard: dusty(new T.MeshStandardMaterial({ vertexColors: true, roughness: .5, metalness: .12 })), glow: new T.MeshBasicMaterial({ vertexColors: true }),
    shell: new T.MeshStandardMaterial({ vertexColors: true, roughness: .34, metalness: .02, side: T.DoubleSide }), visor: new T.MeshStandardMaterial({ color: 0xc98f3a, metalness: 1, roughness: .07, envMapIntensity: 1.25 }), crest: new T.MeshStandardMaterial({ color, roughness: .45 }), rim: new T.MeshStandardMaterial({ color: 0x3a3d42, roughness: .4, metalness: .5 }), ghost: new T.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: T.DoubleSide }) };
  for (const k of ['soft', 'hard', 'glow']) { const m = new T.SkinnedMesh(geo[k], mats[k]); m.bind(skel, new T.Matrix4()); m.frustumCulled = false; m.castShadow = m.receiveShadow = k !== 'glow'; m.name = k; body.add(m); }
  const helmet = new T.Group(); helmet.position.set(HEAD[0], HEAD[1] - SPINE, HEAD[2]); helmet.rotation.x = -.04; b.chest.add(helmet); const shell = new T.Mesh(hel.shell, mats.shell), visor = new T.Mesh(hel.visor, mats.visor), rim = new T.Mesh(hel.rim, mats.rim), crest = new T.Mesh(hel.crest, mats.crest); for (const m of [shell, visor, rim, crest]) { m.castShadow = m.receiveShadow = true; helmet.add(m); } visor.receiveShadow = false;
  const lampG = new T.CylinderGeometry(.018, .022, .05, 14).rotateX(PI / 2), lampF = new T.CircleGeometry(.0155, 14).rotateY(PI), lampM = new T.MeshBasicMaterial({ color: 0xfff3d6 }), lamps = []; for (const s of [-1, 1]) { const l = new T.Mesh(lampG, mats.rim), f = new T.Mesh(lampF, lampM); l.position.set(s * .176, .055, -.03); f.position.set(0, 0, -.0262); l.add(f); l.castShadow = true; helmet.add(l); lamps.push(l); }
  const eye = new T.Object3D(); eye.position.set(0, 1.70 - SPINE, -.15); b.chest.add(eye);
  const hold = new T.Group(); hold.position.set(0, 1.14 - SPINE, -.40); b.chest.add(hold);                       // things that are carried go here
  const crate = new T.Group(), cg = [new T.BoxGeometry(.36, .24, .26), new T.BoxGeometry(.37, .03, .27), new T.BoxGeometry(.05, .245, .265)], cm = [new T.MeshStandardMaterial({ color: 0xb9b6ac, roughness: .55 }), new T.MeshStandardMaterial({ color, roughness: .5 }), new T.MeshStandardMaterial({ color: 0x3a3d42, roughness: .5, metalness: .3 })]; [[0, 0, 0], [1, 1, .06], [2, 2, 0, -.11], [2, 2, 0, .11]].forEach(([g, m, y, x = 0]) => { const o = new T.Mesh(cg[g], cm[m]); o.position.set(x, y, 0); o.castShadow = o.receiveShadow = true; crate.add(o); }); hold.add(crate); crate.visible = false;
  let inHelmet = false, pr = null, look = null, last = null, tris = 14 * 4 * 2 + 28; for (const g of [geo.soft, geo.hard, geo.glow, hel.shell, hel.visor, hel.rim, hel.crest]) tris += g.index.count / 3; const pose = makePose(T, { b, body, root, eye });
  return { root, hold, eye, bones: b, get triangles() { return Math.round(tris); },
    update(w, dt = 1 / 60) { dt = clamp(dt, 0, .1);
      if (!look) { const id = world && DUST[world] ? world : guess(w.f); look = { dust: DUST[id], blur: { moon: 0, mars: .9, earth: 2.1, titan: 1.3 }[id], deep: { moon: 3.4, mars: 2, earth: 1.1, titan: 1.8 }[id] }; dustU.dustC.value.set(look.dust); } dustU.dustK.value = clamp(.12 + w.dist / 700, 0, w.f.breathable ? .4 : .72);
      if (prints && root.parent && !pr) pr = new Prints(T, root.parent, look);
      if (pr) { if (w.lastFoot && w.lastFoot !== last) { const f = last = w.lastFoot, fx = -sin(f.yaw) * .06, fz = -cos(f.yaw) * .06; if (f.both) for (const k of [-1, 1]) pr.put(w, f.x + cos(f.yaw) * .13 * k, f.z - sin(f.yaw) * .13 * k, f.yaw, k, f.force); else pr.put(w, f.x + fx, f.z + fz, f.yaw, f.side, f.force); } pr.update(dt, w); }
      pose(w, dt, { helmet: inHelmet }); hold.position.set(0, 1.14 - SPINE + .15 * pose.s.view, -.40 - .05 * pose.s.view); crate.visible = !!w.carrying && hold.children.length === 1; },
    eyePosition(out) { root.updateMatrixWorld(true); return eye.getWorldPosition(out || new T.Vector3()); },          // where the camera goes in the first-person view; near plane 0.05 m
    setHelmetView(on) { inHelmet = !!on; shell.material = on ? mats.ghost : mats.shell; visor.material = on ? mats.ghost : mats.visor; rim.material = on ? mats.ghost : mats.rim; crest.material = on ? mats.ghost : mats.crest; for (const l of lamps) l.visible = !on; },
    clearPrints() { if (pr) { pr.i = 0; pr.mesh.count = 0; } },
    dispose() { root.removeFromParent(); pr?.dispose(); pr = null; for (const o of [...Object.values(geo), ...Object.values(hel), ...Object.values(mats), ...cg, ...cm, lampG, lampF, lampM, cloth]) o.dispose(); skel.dispose(); } };
};

// ---------- other people ----------
// Cheaper figures for groups. One mesh and one shared material each (a suit has a second mesh, the visor). Nobody real is depicted: every feature is drawn at random from the seed.
const SKIN = [0xe6bfa4, 0xe3b594, 0xd29f7b, 0xbb8560, 0x9c6844, 0x7d4f33, 0x5e3a26, 0x452a1c], HAIR = [0x15120f, 0x2a1c13, 0x4a2f1c, 0x7a5230, 0xb08a52, 0x8b8a88, 0xcfcac2, 0x6e2f1a], TOPS = [0x2f4858, 0x6b7f6a, 0xb5653a, 0x8a8f98, 0xc9b37e, 0x5a4a6b, 0x7d2f35, 0x3f6f73, 0xd8d2c4, 0x474b52], LEGS = [0x2b2f36, 0x4a4238, 0x55606b, 0x3b4636, 0x6d6457], ACCENT = [0xc8562c, 0x2f7f86, 0xd2a22e, 0x5b6fb5, 0x7a9a4a, 0x9a4f86, 0xb8434a, 0x3d8f63, 0xd98a5a, 0x6f7a86];
G.personLook = seed => { const r = G.rng((seed || 1) * 7919 + 13), of = a => a[Math.floor(r() * a.length)], shape = r() < .5 ? r() * .3 : .7 + r() * .3, age = r(), style = age > .8 && shape < .5 && r() < .4 ? 'bald' : of(shape > .5 ? ['bob', 'long', 'bun', 'curly', 'short', 'scarf', 'long'] : ['crop', 'short', 'short', 'curly', 'crop', 'bun']);
  return { skin: of(SKIN), hair: age > .78 ? of([HAIR[5], HAIR[6]]) : of([...HAIR.slice(0, 5), HAIR[7], HAIR[0], HAIR[1]]), style, beard: shape < .35 && r() < .4, shape, height: (shape > .5 ? 1.63 : 1.76) + (r() + r() - 1) * .14, build: .92 + r() * r() * .38, outfit: of(['overall', 'sweater', 'jacket', 'vest', 'shirt']), top: of(TOPS), under: of([0xd8d2c4, 0x9aa3a8, 0x3a3d42, 0xc9b37e]), legs: of(LEGS), shoes: of([0x2a2523, 0x6b5a48, 0x8d8f90]), accent: of(ACCENT), idle: Math.floor(r() * 3), phase: r() * 6.28 }; };

function buildPerson(T, L) {
  const C = h => new T.Color(h), J = CIVIL, g = new Bag(T), skin = C(L.skin), hair = C(L.hair), top = C(L.top), under = C(L.under), legs = L.outfit === 'overall' ? top : C(L.legs), acc = C(L.accent), shoe = C(L.shoes), rub = C(0x1d1c1c), sleeve = L.outfit === 'vest' ? under : top, long = L.outfit !== 'shirt', f = L.shape, W = L.build, belly = max(0, W - 1.02) * .2;
  const M = (x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) => new T.Matrix4().compose(new T.Vector3(x, y, z), new T.Quaternion().setFromEuler(new T.Euler(rx, ry, rz)), new T.Vector3(sx, sy, sz)), ball = (x, y, z, a, b, c, bone, col, n = 8) => g.geo(new T.SphereGeometry(1, n, max(4, n - 3)), bone, col, M(x, y, z, 0, 0, 0, a, b, c));
  const Wd = 1 + (W - 1) * .7, loft = (tab, seg, wt, col, o = {}) => g.loft(tab.map(([y, rx, rz, cz = 0, x = 0], i) => ({ ...ring(x, y, cz, rx, rz, wt(y), typeof col === 'function' ? col(y, i) : col, o.n), flat: o.flat })), seg, { flip: true, ...o });
  // legs and shoes
  for (const [s, S] of [[-1, 'L'], [1, 'R']]) { const X = s * J.hx, wt = y => { const k = smooth(J.kn + .05, J.kn - .05, y), h = smooth(.86, .96, y) * .75, a = smooth(.16, .10, y); return [[B.hips, h], [B['thigh' + S], (1 - k) * (1 - h)], [B['shin' + S], k * (1 - a)], [B['foot' + S], a]]; };
    const rows = [[.97, .062, .080], [.91, .076, .090], [.82, .081, .088], [.70, .073, .078], [.58, .066, .069], [.53, .064, .067], [.50, .064, .067, -.003], [.47, .063, .067], [.40, .062, .068, .004], [.28, .059, .064, .004], [.17, .058, .064, .002], [.115, .060, .067, 0], [.108, .05, .056, 0]].map(([y, a, b, c = 0]) => [y, a * mix(1, W, smooth(.5, .9, y) * .8 + .2) * (1 + .04 * f * smooth(.7, .9, y)), b * mix(1, W, .6), c, X]);
    loft(rows, 11, wt, legs, { bump: (i, t) => .003 * sin(rows[i][0] * 60 + t * 2 + s) }); const fw = z => { const t = smooth(-.10, -.14, z); return [[B['foot' + S], 1 - t], [B['toe' + S], t]]; }, s0 = g.p.length / 3;
    loft([[.125, .043, .048, 0, X], [.09, .043, .066, -.016, X], [.062, .046, .098, -.040, X], [.036, .048, .122, -.050, X], [.0225, .049, .126, -.051, X], [.0215, .051, .129, -.051, X], [.0, .050, .127, -.051, X]], 12, () => [[B['foot' + S], 1]], (y, i) => i > 4 ? rub : shoe, { cap1: true, n: 2.4 }); for (let v = s0; v < g.p.length / 3; v++) { const w = fw(g.p[v * 3 + 2]); for (let k = 0; k < 4; k++) { g.si[v * 4 + k] = w[k]?.[0] || 0; g.sw[v * 4 + k] = w[k]?.[1] || 0; } } }
  // body
  const zip = L.outfit === 'jacket', body = [[1.468, .060, .058, .004], [1.456, .100, .066, .006], [1.436, .148, .074, .007], [1.40, .170, .092, .006], [1.32, .165, .106, 0], [1.25, .153, .103, 0], [1.17, .142, .097, 0], [1.10, .142, .097, 0], [1.041, .150, .102, 0], [1.039, .150, .102, 0], [1.022, .150, .102, 0], [1.02, .149, .101, 0], [.95, .166, .112, .003], [.89, .160, .106, .003], [.845, .085, .065, 0]].map(([y, a, b, c]) => { const wa = exp(-(((y - 1.14) / .1) ** 2)), hi = exp(-(((y - .94) / .07) ** 2)), sh = smooth(1.3, 1.42, y); return [y, a * Wd * (1 - .09 * f * sh) * (1 - .08 * f * wa) * (1 + .07 * f * hi), b * W * (1 - .05 * f * wa), c]; });
  g.loft(body.map(([y, a, b, c]) => { const k = smooth(J.sp - .06, J.sp + .07, y); return ring(0, y, c, a, b, [[B.chest, k], [B.hips, 1 - k]], y > 1.03 ? (L.outfit === 'overall' && y < 1.04 ? acc : top) : y > 1.021 ? rub : legs, 2.25); }), 20, { flip: true, cap0: true, cap1: true, bump: (i, t) => { const y = body[i][0], fr = max(0, -cos(t)); return .024 * f * exp(-(((y - 1.315) / .05) ** 2)) * fr ** 2 * (.6 + .4 * abs(sin(t * 2))) + belly * exp(-(((y - 1.12) / .1) ** 2)) * fr + .003 * sin(y * 50 + t * 3); } });
  if (zip) { const q = new T.PlaneGeometry(.075, .37, 3, 9), P = q.attributes.position; q.rotateY(PI); for (let i = 0; i < P.count; i++) { const y = P.getY(i) + 1.265, x = P.getX(i), w = prof(body, y), e = .024 * f * exp(-(((y - 1.315) / .05) ** 2)) * .7 + belly * exp(-(((y - 1.12) / .1) ** 2)); P.setXYZ(i, x * (1 + smooth(1.35, 1.45, y) * .6), y, w[3] - (w[2] + e) * (1 - (x / w[1]) ** 2 * .5) - .006); } q.computeVertexNormals(); g.geo(q, B.chest, under); }   // open jacket front
  if (L.outfit !== 'shirt') g.geo(new T.TorusGeometry(.061, .011, 6, 16), B.chest, L.outfit === 'overall' ? acc : zip ? under : top, M(0, 1.468, .003, PI / 2 + .12, 0, 0, 1, .98, 1));
  { const w = body[4]; g.geo(new T.BoxGeometry(.045, .03, .006), B.chest, acc, M(-.07 * Wd, 1.335, w[3] - w[2] * .96 - .019 * f, -.05, .25, 0)); }                       // plain name badge
  // arms and hands
  for (const [s, S] of [[-1, 'L'], [1, 'R']]) { const X = s * J.sx * Wd * (1 - .05 * f), end = long ? .90 : 1.24, a = (.94 + .06 * W) * (1 - .08 * f), wt = y => { const k = smooth(J.el + .045, J.el - .045, y); return [[B['arm' + S], 1 - k], [B['fore' + S], k]]; }, bare = y => [[1.24, .044], [1.18, .040], [1.135, .037], [1.09, .038], [1.0, .034], [.93, .028], [.885, .0245]].reduce((p, q, i, A) => i && y <= A[i - 1][0] && y >= q[0] ? mix(q[1], A[i - 1][1], (y - q[0]) / (A[i - 1][0] - q[0])) : p, .044);
    const sl = [[1.456, .012], [1.449, .031], [1.424, .049], [1.38, .054], [1.30, .052], [1.24, .050], [1.18, .047], [1.135, .046], [1.09, .046], [1.0, .043], [.936, .039], [.934, .039], [.90, .038]].filter(q => q[0] >= end - .001); loft([...sl, [end - .001, sl.at(-1)[1] - .008]].map(([y, r]) => [y, r * a, r * a * 1.05, 0, X]), 10, wt, y => L.outfit === 'overall' && y < .935 ? acc : sleeve, { cap0: true, bump: (i, t) => .0025 * sin(i * 2.4 + t * 2 + s) });
    if (!long) loft([1.245, 1.18, 1.135, 1.09, 1.0, .93, .885].map(y => [y, bare(y) * a, bare(y) * a, 0, X]), 9, wt, skin, { flat: true });
    loft([[.905, .025, .027], [.882, .022, .028], [.858, .0165, .036, -.003], [.825, .0145, .040, -.004], [.80, .012, .037, -.004]].map(q => [q[0], q[1] * a, q[2] * a, q[3] || 0, X]), 9, () => [[B['hand' + S], 1]], skin, { flat: true, cap1: true, n: 2.4 });
    for (let i = 0; i < 4; i++) { const z = -.033 + i * .0195, l = [.066, .074, .069, .054][i], r = .0092 * a; loft([[.805, r], [.805 - l * .5, r], [.805 - l * .9, r * .85], [.805 - l, r * .3]].map(([y, q]) => [y, q, q, z, X]), 5, y => { const k = (.805 - y) / l, u = smooth(.3, .6, k), v = smooth(0, .15, k); return [[B['hand' + S], 1 - v], [B['fin' + S], v * (1 - u)], [B['tip' + S], v * u]]; }, skin, { flat: true, cap1: true }); }
    { const d = new T.Vector3(-s * .15, -.75, -.64).normalize(), x = new T.Vector3(1, 0, 0).cross(d).normalize(), y = d.clone().cross(x), o = new T.Vector3(X, .866, -.026); g.loft([0, .5, .88, 1].map((q, i) => { const r = [.0125, .0108, .0085, .003][i] * a; return { c: o.clone().addScaledVector(d, q * .062).toArray(), a: x.clone().multiplyScalar(r).toArray(), b: y.clone().multiplyScalar(r).toArray(), w: [[B['hand' + S], 1]], col: skin, flat: true }; }), 6, { cap1: true }); } }
  // neck and head
  const H = [[B.head, 1]], headTab = [[1.752, .014, .018, .004], [1.744, .036, .048, .004], [1.725, .056, .076, .004], [1.695, .069, .092, .003], [1.665, .0735, .097, .001], [1.648, .074, .097, 0], [1.625, .073, .095, -.002], [1.60, .070, .091, -.005], [1.575, .065, .086, -.010], [1.55, .057, .079, -.017], [1.53, .045, .066, -.026], [1.516, .028, .044, -.036], [1.510, .010, .016, -.042]].map(q => [q[0], q[1] * (1.07 - .04 * f), q[2], q[3]]);
  loft([[1.58, .050, .052, .010], [1.54, .049, .051, .010], [1.50, .050, .052, .009], [1.455, .060, .060, .006]].map(q => [q[0], q[1] * (1 - .1 * f) * (.7 + .3 * W), q[2] * (1 - .1 * f), q[3]]), 11, y => { const k = smooth(1.46, 1.55, y); return [[B.head, k], [B.chest, 1 - k]]; }, skin, { flat: true });
  loft(headTab, 20, () => H, skin, { flat: true, cap0: true, cap1: true, bump: (i, t) => { const y = headTab[i][0], p = abs(t - PI), e = exp(-(((p - .36) / .2) ** 2)); return -.006 * e * exp(-(((y - 1.648) / .013) ** 2)) + .004 * exp(-(((y - 1.672) / .012) ** 2)) * (p < .7 ? 1 : 0) + .003 * exp(-(((p - .55) / .25) ** 2)) * exp(-(((y - 1.61) / .02) ** 2)) + (p < .3 ? .004 * exp(-(((y - 1.528) / .012) ** 2)) : 0); } });
  const lip = skin.clone().lerp(C(0x8c3b34), .35), white = C(0xe9e6e0), iris = C(L.skin === SKIN[0] || L.skin === SKIN[1] ? [0x3b5a78, 0x4d6b4a, 0x4a3020][L.idle] : 0x2a1a10), brow = L.style === 'bald' || L.style === 'scarf' ? C(0x2a1c13) : hair.clone().multiplyScalar(.75), F = B.head;
  g.geo(new T.ConeGeometry(.0165, .046, 6), F, skin, M(0, 1.631, -.0985, -.16, 0, 0, 1 + .2 * (1 - f), .92, .8)); ball(0, 1.611, -.1035, .0125 - .002 * f, .008, .009, F, skin, 7);
  for (const s of [-1, 1]) { ball(s * .0285, 1.6475, -.0800, .0125, .0100, .0105, F, white, 9); ball(s * .0282, 1.6475, -.0866, .0056, .0060, .0052, F, iris, 7); g.geo(new T.SphereGeometry(.0138, 9, 4, 0, 6.2832, 0, 1.25), F, skin, M(s * .0285, 1.6475, -.0795, -.24, 0, 0, 1, .86, .86)); g.geo(new T.BoxGeometry(.028, .0052 - .001 * f, .006), F, brow, M(s * .030, 1.6695, -.0890, 0, -s * .3, -s * .015)); ball(s * .0745, 1.632, .010, .008, .021, .014, F, skin, 7); }
  ball(0, 1.5735, -.0895, .0215, .0056, .0075, F, lip, 9); g.geo(new T.SphereGeometry(1, 8, 5), B.mouth, C(0x2a1010), M(0, 1.5735, -.0962, 0, 0, 0, .0135, .0032, .0025));
  // hair: the head shape again, a little larger, hidden under the skin in front of the hairline
  const st = L.style; if (st !== 'bald') { const cloth = st === 'scarf', low = { crop: 1.575, short: 1.565, bun: 1.555, curly: 1.55, bob: 1.485, long: 1.37, scarf: 1.40 }[st], th = { crop: .006, short: .013, bun: .009, curly: .030, bob: .017, long: .016, scarf: .014 }[st], col = cloth ? acc : hair, ys = [1.752, 1.742, 1.72, 1.70, 1.68, 1.66, 1.64, 1.62, 1.60]; for (let y = 1.575; y > low; y -= .035) ys.push(y); ys.push(low);
    const rows = ys.map(y => { const q = prof(headTab, max(y, 1.60)), k = smooth(1.60, 1.42, y); return [y + (y > 1.7 ? th * .9 : 0), mix(q[1], cloth ? .095 : .078, k), mix(q[2], cloth ? .098 : .072, k), mix(q[3], cloth ? .004 : .03, k)]; });
    loft(rows, 22, y => { const k = smooth(1.52, 1.40, y) * .8; return [[B.head, 1 - k], [B.chest, k]]; }, col, { flat: !cloth, cap0: true, cap1: cloth, bump: (i, t, r) => { const y = ys[i], p = abs(t - PI), line = cloth ? (p < .62 ? 1.695 - p * .05 : p < .9 ? 1.50 : 1.0) : p < .75 ? 1.702 - .012 * cos(p * 4) : p < 1.05 ? mix(1.70, 1.66, (p - .75) / .3) : p < 1.45 ? (low < 1.5 ? 1.0 : 1.615) : p < 1.75 ? (low < 1.5 ? 1.0 : 1.655) : 1.0;
      if (y < line) return -hypot(...r.a) * .42; const e = smooth(line - .002, line + .02, y) * .7 + .3; return th * e * (st === 'curly' ? .8 + .35 * sin(t * 7 + i * 2.1) : 1) * (st === 'short' && y > 1.70 && p < 1.2 ? 1.5 : 1) + (cloth ? .004 * sin(y * 70 + t * 2) : .0016 * sin(t * 11 + i)); } });
    if (st === 'bun') ball(0, 1.70, .118, .040, .038, .036, F, hair, 10); }
  if (L.beard) { const ys = [1.60, 1.588, 1.575, 1.56, 1.545, 1.53, 1.516, 1.508], rows = ys.map(y => prof(headTab, max(1.511, y))); loft(rows.map((q, i) => [ys[i] - (i > 5 ? .006 : 0), q[1], q[2], q[3]]), 20, () => H, hair, { flat: true, cap1: true, bump: (i, t, r) => { const p = abs(t - PI), y = ys[i]; return p > 1.5 || (y > 1.565 && p < .75) || (y > 1.548 && p < .3) ? -hypot(...r.a) * .3 : .006; } }); }
  return g.build();
}

const shared = { n: 0 };
function sharedLook(T) { if (!shared.n++) { shared.cloth = clothMap(T); shared.main = new T.MeshStandardMaterial({ vertexColors: true, roughness: .82, normalMap: shared.cloth, normalScale: new T.Vector2(.45, .45) }); shared.visor = new T.MeshStandardMaterial({ color: 0xc98f3a, metalness: 1, roughness: .08, envMapIntensity: 1.25 }); } return shared; }
const freeLook = () => { if (!--shared.n) for (const k of ['cloth', 'main', 'visor']) { shared[k].dispose(); delete shared[k]; } };

// look: any fields of G.personLook(seed) to fix by hand, e.g. { hair, top, outfit, height }. suit: outdoor suit instead of indoor clothes.
// The figure follows walker.gesture ('talk' | 'nod' | 'point' | 'look' | null) and walker.lookAt ({x, z, y optional} | null): the head turns to it, 'point' raises the nearer arm toward it.
G.makePerson = ({ look = {}, suit = false, seed = 1 } = {}) => {
  const T = G.THREE, L = { ...G.personLook(seed), ...look }, sh = sharedLook(T), J = suit ? SUITED : CIVIL, root = new T.Group(), body = new T.Group(); root.name = 'person'; root.add(body); const k = suit ? clamp(L.height / 1.75, .93, 1.05) : L.height / 1.752; root.scale.setScalar(k);
  const { b, bones } = makeRig(T, body, J); root.updateMatrixWorld(true); const skel = new T.Skeleton(bones), geos = suit ? Object.values(buildSuit(T, L.accent, true)) : [buildPerson(T, L)]; let tris = 0;
  geos.forEach((g, i) => { const m = new T.SkinnedMesh(g, i ? sh.visor : sh.main); m.bind(skel, new T.Matrix4().copy(root.matrixWorld)); m.boundingSphere = new T.Sphere(new T.Vector3(0, 1, 0), 1.5); m.castShadow = true; m.receiveShadow = !i; body.add(m); tris += g.index.count / 3; });
  const eye = new T.Object3D(); eye.position.set(0, 1.65 - J.sp, -.1); b.chest.add(eye); const pose = makePose(T, { b, body, root, eye, J }), opt = { plain: !suit, scale: k, person: L, suit };
  return { root, bones: b, look: L, head: b.head, get triangles() { return tris; }, update(w, dt = 1 / 60) { pose(w, clamp(dt, 0, .1), opt); }, dispose() { root.removeFromParent(); for (const g of geos) g.dispose(); skel.dispose(); freeLook(); } };
};
}
