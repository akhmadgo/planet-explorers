// Online racing between friends. No server of ours: the browsers talk to each other over WebRTC, and the public PeerJS
// service only introduces them. Star layout: one player is the host, guests connect to the host only, the host passes car states on.
// See docs/ONLINE.md for the messages and the reasons.
//
// Three parts. (1) Logic: makeHost, makeGuest, Race, Track. Pure: no THREE, no DOM, no timers of its own, so tests drive it with a
// pretend network and clock. makeSeat keeps a player in the
// room while the host changes. (2) Transport: peerHost, peerJoin give a wire and links. (3) A steady timer that also works in background tabs.
// Link: { pid = address of the other side, send(text), fast(ArrayBuffer), close(), onmsg, onfast, onclose }. fast may lose or reorder packets.
//
// Everything that arrives is untrusted: sizes, rates, types and ranges are checked first, and a guest can only speak for its own car.
{
globalThis.G ??= {};
const VERSION = 2, MAX_PEOPLE = 6, MAX_CARS = 8, RATE = 1 / 30, PUBLIC = 'https://akhmadgo.github.io/planet-racers/';
const COLORS = ['#e6542c', '#2f7fd6', '#2fa36b', '#f0c23c', '#8a5bd0', '#36b5c4', '#d65fa0', '#e8e2d8'], BOT_COLORS = ['#7b8a99', '#9a6b3f', '#4f5d2f', '#5a3b52', '#b9a88f'];
const { sqrt, abs, min, max, hypot, sin, cos, atan, atan2, exp, PI } = Math, clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const isNum = (v, a, b) => typeof v === 'number' && v >= a && v <= b, isInt = (v, a, b) => Number.isInteger(v) && v >= a && v <= b;

// ---------- names, codes, events ----------
// Letters, digits and signs only: control, invisible and direction-changing characters go, and at most one accent per letter stays.
const cleanName = s => typeof s !== 'string' ? '' : [...s.slice(0, 80).normalize('NFC').replace(/[\p{C}\p{Z}]+/gu, ' ').replace(/(\p{M})\p{M}+/gu, '$1').trim()].slice(0, 16).join('').slice(0, 16).trim();
const ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', CODE = /^[A-HJ-NP-Z2-9]{12}$/;            // 32 letters, 12 places: 60 random bits
const makeCode = () => [...crypto.getRandomValues(new Uint8Array(12))].map(b => ABC[b & 31]).join('');
const readCode = hash => { const m = /[#&]room=([A-Za-z0-9]+)/.exec(String(hash || '')), c = m && m[1].toUpperCase(); return c && CODE.test(c) ? c : null; };
const events = () => (G.EVENTS || []).filter(e => e.kind === 'race');
const lapsFor = d => d.closed ? [1, max(5, d.laps || 1)] : [1, 1];
function eventDef(id, laps) { const d = events().find(e => e.id === id); if (!d) return null; const [a, b] = lapsFor(d), n = clamp(laps | 0, a, b); return { ...d, laps: n, limit: max(600, 1.5 * (d.limit || 600) * n / (d.laps || 1)) }; }
// No car is faster than this over a whole race: its own top speed with some help from a hill, 95 m/s at most, and corners cut by a tenth.
const quickest = d => { const V = G.SPEC?.[d.vehicle] && G.vehicleSpec(d.vehicle, G.WORLDS?.[d.world]), top = min(95, V?.vmax > 5 ? V.vmax * 1.15 : 95); return courseLength(d) * 0.9 / top * 1000; };
const courseLength = d => { const p = d.points || []; let L = 0; for (let i = 1; i < p.length; i++) L += hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); return L * (d.closed ? d.laps : 0.8); };

// ---------- car states: 71 bytes each, little endian ----------
const HEAD = 3, SIZE = 71, MAGIC = 0x50;
const F = { air: 1, crashed: 2, hand: 4, away: 8, done: 16, boost: 32, hard: 64, free: 128 };      // free: just recovered, no car can touch it
const B8 = v => Math.round(clamp(v || 0, 0, 1) * 255), S8 = v => Math.round(clamp(v || 0, -1, 1) * 127), S16 = (v, k) => Math.round(clamp((v || 0) * k, -32767, 32767));
function encode(race, list) {
  const n = min(list.length, MAX_CARS), b = new ArrayBuffer(HEAD + n * SIZE), d = new DataView(b); d.setUint8(0, MAGIC); d.setUint8(1, race & 255); d.setUint8(2, n);
  for (let i = 0; i < n; i++) { const s = list[i]; let p = HEAD + i * SIZE; const u8 = v => { d.setUint8(p, v); p++; }, i8 = v => { d.setInt8(p, v); p++; }, i16 = v => { d.setInt16(p, v, true); p += 2; }, f32 = v => { d.setFloat32(p, v, true); p += 4; };
    u8(s.id); d.setInt32(p, Math.round(s.t * 1000), true); p += 4; s.p.forEach(f32); s.q.forEach(v => i16(S16(v, 32767))); s.v.forEach(v => i16(S16(v, 200))); s.o.forEach(v => i16(S16(v, 1000)));
    i8(S8(s.steer)); u8(B8(s.gas)); u8(B8(s.brake)); i8(S8(s.lx)); i8(S8(s.lz)); s.comp.forEach(v => u8(B8(v))); s.om.forEach(v => i16(S16(v, 100)));
    u8(s.flags); u8(s.touch); u8(B8(s.slip)); u8(B8(s.damage)); u8(B8(s.energy)); s.health.forEach(v => u8(B8(v))); i8(s.gear); u8(B8(s.revs)); d.setUint16(p, s.passed, true); p += 2; u8(s.tele & 255); }
  return b;
}
function decode(b) {                                       // null when anything is off
  if (!(b instanceof ArrayBuffer) || b.byteLength < HEAD || b.byteLength > HEAD + MAX_CARS * SIZE) return null; const d = new DataView(b), n = d.getUint8(2); if (d.getUint8(0) !== MAGIC || b.byteLength !== HEAD + n * SIZE) return null;
  const cars = [];
  for (let i = 0; i < n; i++) { let p = HEAD + i * SIZE; const u8 = () => d.getUint8(p++), i8 = () => d.getInt8(p++), i16 = () => { p += 2; return d.getInt16(p - 2, true); }, f32 = () => { p += 4; return d.getFloat32(p - 4, true); }, r = (k, f) => Array.from({ length: k }, f), n8 = () => u8() / 255, s8 = () => max(-1, i8() / 127);
    const s = { id: u8(), t: (p += 4, d.getInt32(p - 4, true) / 1000), p: r(3, f32), q: r(4, () => i16() / 32767), v: r(3, () => i16() / 200), o: r(3, () => i16() / 1000), steer: s8(), gas: n8(), brake: n8(), lx: s8(), lz: s8(), comp: r(4, n8), om: r(4, () => i16() / 100), flags: u8(), touch: u8(), slip: n8(), damage: n8(), energy: n8(), health: r(7, n8), gear: clamp(i8(), -1, 8), revs: n8(), passed: (p += 2, d.getUint16(p - 2, true)), tele: u8() };
    const [x, y, z] = s.p, l = hypot(...s.q); if (!isNum(x, -3000, 3000) || !isNum(z, -3000, 3000) || !isNum(y, -12000, 12000) || !isNum(s.t, -10, 36000) || !(l > 0.9 && l < 1.1) || hypot(...s.v) > 160 || s.passed > 5000) return null;
    s.q = s.q.map(v => v / l); cars.push(s); }
  return { race: d.getUint8(1), cars };
}
const HP = v => { const h = v.health, s = h?.susp || []; return h ? [h.fwing, h.rwing, s[0], s[1], s[2], s[3], h.body].map(q => q ?? 1) : [1, 1, 1, 1, 1, 1, 1]; };
function readCar(u, t, away) {                             // the state of a car that this computer drives
  const v = u.vehicle, w = v.wheels, V = v.V, was = u.net ||= { tele: 0 }; if (was.x !== undefined && hypot(v.cx - was.x, v.cz - was.z) > 3 + v.speed * 0.5 || was.down && v.state !== 'crashed') was.tele++; was.x = v.cx; was.z = v.cz; was.down = v.state === 'crashed';
  return { id: u.id, t, p: [v.cx, v.cy, v.cz], q: [...v.q], v: [v.vx, v.vy, v.vz], o: [v.ox, v.oy, v.oz], steer: v.steer, gas: v.gas, brake: v.brake, lx: v.leanX, lz: v.leanZ, comp: w.map((q, i) => q.comp / V.travel[i >> 1]), om: w.map(q => q.omega),
    flags: (v.airborne ? F.air : 0) | (v.state === 'crashed' ? F.crashed : 0) | (v.hand ? F.hand : 0) | (away ? F.away : 0) | (u.finished ? F.done : 0) | (v.boost?.on ? F.boost : 0) | (v.tyres?.compound === 'hard' ? F.hard : 0) | (u.free > 0 ? F.free : 0),
    touch: w.reduce((n, q, i) => n | (q.contact ? 1 << i : 0), 0), slip: v.slip, damage: v.damage, energy: v.energy, health: HP(v), gear: clamp(v.gear | 0, -1, 8), revs: v.revs ?? v.rpm, passed: u.passed, tele: was.tele };
}

// ---------- a remote car: snapshots in, smooth motion out ----------
// Snapshots carry the sender's race time. The car is read a little in the past, between two snapshots (that hides jitter and loss),
// and then moved forward to the present along its own arc and over the terrain both computers know. Corrections fade in instead of jumping.
const EASE = 11;                                         // 1/s: a correction starts and ends gently, like a damped spring, and is over after about 0.3 s
const LEAD = 0.5;                                          // seconds a car may be projected; after that it waits for news
const lerp = (a, b, f) => a + (b - a) * f, mix4 = (a, b, f) => { const s = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0 ? -1 : 1, q = a.map((v, i) => v * (1 - f) + b[i] * s * f), l = hypot(...q) || 1; return q.map(v => v / l); };
const qmul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const slope = (g, x, z) => { const a = g(x - 1, z) - g(x + 1, z), b = g(x, z - 1) - g(x, z + 1), l = 1 / hypot(a, 2, b); return [a * l, 2 * l, b * l]; };
class Track {
  constructor() { this.buf = []; this.age = 0.1; this.dev = 0.02; this.delay = 0.15; this.off = [0, 0, 0]; this.ov = [0, 0, 0]; this.last = null; this.n = 0; }
  push(s, now) {                                           // now: race time here
    const b = this.buf, top = b[b.length - 1]; if (top && s.t < top.t - 1 || b.some(q => q.t === s.t)) return false; if (s.t > now + 0.5) return false;
    let i = b.length; while (i && b[i - 1].t > s.t) i--; b.splice(i, 0, s); if (b.length > 40) b.shift();
    const a = clamp(now - s.t, 0, 2), k = this.n++ ? 0.08 : 1; this.dev += (abs(a - this.age) - this.dev) * k * 0.7; this.age += (a - this.age) * k; return true;
  }
  quiet(t) { const s = this.newest; return !!s && t - s.t > max(LEAD, this.age + 0.3); }                 // no news for longer than a car may be projected: it stands still from here on, so it must not be solid
  get newest() { return this.buf[this.buf.length - 1] || null; }
  sample(t) {
    const b = this.buf; let i = b.length - 1; if (i < 0) return null; while (i > 0 && b[i].t > t) i--; const s = b[i], e = b[i + 1]; if (!e || t <= s.t || e.tele !== s.tele || e.t - s.t > 1) return s;
    const T = e.t - s.t, f = (t - s.t) / T, f2 = f * f, f3 = f2 * f, ar = k => s[k].map((v, j) => lerp(v, e[k][j], f)), o = f < 0.5 ? s : e;
    return { ...o, t, p: s.p.map((v, j) => (2 * f3 - 3 * f2 + 1) * v + (f3 - 2 * f2 + f) * T * s.v[j] + (3 * f2 - 2 * f3) * e.p[j] + (f3 - f2) * T * e.v[j]), q: mix4(s.q, e.q, f), v: ar('v'), o: ar('o'), comp: ar('comp'), om: ar('om'), steer: lerp(s.steer, e.steer, f), lx: lerp(s.lx, e.lx, f), lz: lerp(s.lz, e.lz, f), slip: lerp(s.slip, e.slip, f) };
  }
  place(v, now, dt) {                                      // puts the car where it should be at race time now
    this.delay += (clamp(this.age + 2.5 * this.dev + 0.035, 0.04, 0.45) - this.delay) * min(1, dt * 1.5);
    const s = this.sample(now - this.delay); if (!s) return; const g = v.data.ground, air = !!(s.flags & F.air), crashed = !!(s.flags & F.crashed), quiet = now - s.t > LEAD + 0.05, L = clamp(now - s.t, 0, LEAD) * (crashed ? 0.4 : 1);
    const w = clamp(s.o[1], -3, 3), h = w * L / 2, b = air || abs(w) > 1.2 ? 0 : h, c1 = cos(b), s1 = sin(b), c2 = cos(2 * b), s2 = sin(2 * b), [vx, vy, vz] = s.v;
    // braking and gaining speed go on as they were: at 80 m/s a single-seater loses 10 m/s in the time the news takes
    const sp = hypot(vx, vz), e = this.sample(s.t - 0.07), e2 = this.sample(s.t - 0.14), T = e && e2.tele === s.tele && !air && !crashed && sp > 3 ? min(s.t - e.t, e.t - e2.t) : 0, m1 = T > 0.03 ? hypot(e.v[0], e.v[2]) : 0;
    const most = v.kind === 'formula' ? 55 : v.env.g * 1.1;      // no more than its tyres can do
    // A bump changes the speed once, a brake keeps changing it: only what both halves of the last 0.14 s agree on goes on
    const g1 = T > 0.03 ? (sp - m1) / (s.t - e.t) : 0, g2 = T > 0.03 ? (m1 - hypot(e2.v[0], e2.v[2])) / (e.t - e2.t) : 0, gain = g1 * g2 > 0 ? clamp(abs(g1) < abs(g2) ? g1 : g2, -most, min(most, 15)) * L / sp : 0, k1 = max(0.2, 1 + gain / 2), k2 = max(0.05, 1 + gain);
    const X = (vx * c1 + vz * s1) * L * k1, Z = (vz * c1 - vx * s1) * L * k1;
    const p = [s.p[0] + X, s.p[1], s.p[2] + Z]; let q = s.q, V = [(vx * c2 + vz * s2) * k2, vy, (vz * c2 - vx * s2) * k2];
    if (L > 0.001 && hypot(vx, vz) > 0.3) {
      const g0 = g(s.p[0], s.p[2]), g1 = g(p[0], p[2]); q = qmul([0, sin(h), 0, cos(h)], q);
      if (air) { V[1] = vy - v.env.g * L; p[1] = max(s.p[1] + vy * L - v.env.g * L * L / 2, g1 + min(0.3, s.p[1] - g0)); }
      else { p[1] += g1 - g0; const a = slope(g, s.p[0], s.p[2]), e = slope(g, p[0], p[2]), a2 = [a[0] * c2 + a[2] * s2, a[1], a[2] * c2 - a[0] * s2], d = 1 + a2[0] * e[0] + a2[1] * e[1] + a2[2] * e[2], t = [a2[1] * e[2] - a2[2] * e[1], a2[2] * e[0] - a2[0] * e[2], a2[0] * e[1] - a2[1] * e[0], d], l = hypot(...t); q = qmul(t.map(k => k / l), q); }
    }
    if (quiet) { const k = max(0, 1 - (now - s.t - LEAD) * 3); V = V.map(e => e * k); }
    // corrections: whatever the target moved beyond its own speed becomes an offset that fades out
    // Sideways that is an offset over the ground; the height above the ground is smoothed by itself, so the car never sinks in.
    const z = this.last, off = this.off, go = z && z.tele === s.tele; if (go) { const f = exp(-EASE * dt), ov = this.ov; for (const i of [0, 2]) { const o = off[i] + z.p[i] + V[i] * dt - p[i], n = ov[i] + EASE * o; off[i] = (o + n * dt) * f; ov[i] = (ov[i] - EASE * n * dt) * f; } if (hypot(off[0], off[2]) > 12 + sp * 0.25) { off.fill(0); ov.fill(0); } } else { off.fill(0); this.ov.fill(0); }
    const high = p[1] - g(p[0], p[2]); this.high = go ? this.high + (high - this.high) * (1 - exp(-dt / 0.04)) : high;
    const turn = go ? mix4(z.q, q, 1 - exp(-dt / 0.035)) : q; this.last = { p, q: turn, tele: s.tele };
    v.cx = p[0] + off[0]; v.cz = p[2] + off[2]; v.cy = g(v.cx, v.cz) + this.high; [v.vx, v.vy, v.vz] = V; [v.ox, v.oy, v.oz] = s.o; for (let i = 0; i < 4; i++) v.q[i] = turn[i]; v.basis(); v.pose();
    this.dress(v, s, dt, air, crashed);
  }
  dress(v, s, dt, air, crashed) {                          // everything the model, the dust and the sound read
    const V = v.V, k = min(1, dt / 0.04), m = v.M, was = v.airborne; v.steer += (s.steer - v.steer) * k; v.leanX += (s.lx - v.leanX) * k; v.leanZ += (s.lz - v.leanZ) * k; v.gas = s.gas; v.brake = s.brake; v.hand = !!(s.flags & F.hand); v.damage = s.damage; v.energy = s.energy; v.gear = s.gear; v.impact = 0;
    let om = 0; const look = (this.look = (this.look || 0) + 1) % 12 === 1;
    v.wheels.forEach((w, i) => { const a = i >> 1, R = V.R[a]; w.omega = s.om[i]; w.spin += w.omega * dt; w.contact = !!(s.touch >> i & 1); w.comp += (s.comp[i] * V.travel[a] - w.comp) * k; w.travel = w.comp / V.travel[a]; w.y = R - V.sag[a] + w.comp; w.slip = w.contact ? s.slip : 0; w.vs = w.slip * 3; w.load = w.contact ? V.m * v.env.g / 4 : 0;
      const side = i % 2 ? 1 : -1; w.steer = a || !v.steer ? 0 : -atan(V.base / (V.base / Math.tan(v.steer) - side * V.tw[0] / 2)); const y = w.y - V.cg - R; w.gx = v.cx + m[0] * w.x + m[3] * y + m[6] * w.z; w.gy = v.cy + m[1] * w.x + m[4] * y + m[7] * w.z; w.gz = v.cz + m[2] * w.x + m[5] * y + m[8] * w.z;
      if (look) { const f = v.data.surface?.(w.gx, w.gz); if (f) { w.mu = f.mu; w.roll = f.roll; w.soft = f.soft; } } om = max(om, abs(w.omega) * w.r); });
    v.rpm = clamp(om / V.vmax, 0, 1); v.slip = s.slip; v.dist += hypot(v.vx, v.vz) * dt; v.contacts = v.wheels.filter(w => w.contact).length;
    if (v.revs !== undefined) v.revs = s.revs; if (v.boost && typeof v.boost === 'object') v.boost.on = !!(s.flags & F.boost); if (v.tyres) v.tyres.compound = s.flags & F.hard ? 'hard' : 'soft';
    const h = s.health, H = v.health ||= { susp: [1, 1, 1, 1] }; H.fwing = h[0]; H.rwing = h[1]; H.susp = [h[2], h[3], h[4], h[5]]; H.body = h[6];
    if (air) v.airTime += dt; else if (was) { v.lastAir = v.airTime; v.landings++; v.touch = clamp(abs(this.fall || 0), 0, 12); v.airTime = 0; } if (air) this.fall = v.vy; v.airborne = air;
    if (crashed) { if (v.state !== 'crashed') { const n = min(hypot(...s.v), 60), t = this.speed || n; v.hit = { v: max(n, t), into: max(1, t - n), vx: v.vx, vy: v.vy, vz: v.vz, J: V.m * t * t / 2, x: v.x, y: v.y, z: v.z }; v.state = 'crashed'; v.why = ''; } } else { v.state = v.speed > 0.15 || air ? 'moving' : 'ready'; v.hit = null; }
    this.speed = crashed ? 0 : v.speed;
  }
}

// ---------- one race, the same object on every computer ----------
class Race {
  constructor(sess, m) { Object.assign(this, { sess, no: m.race, seed: m.seed, def: eventDef(m.event, m.laps), grid: m.grid, at: null, table: null, final: false, tracks: new Map(), ev: null, sent: -99, told: false, latest: new Map(), rules: new Map(), lent: new Set(), ruled: 0, logN: 0 });
    this.circuit = !!G.Racing?.on(this.def); this.lead = this.circuit ? G.Racing.lightPlan(this.seed, 1).total : 3; this.t = -this.lead; this.wait = this.circuit ? 200 : WAIT;      // lead: seconds from the start of the count to Go. Everybody works out the same moment for the lights
    for (const g of m.grid) if (!this.mine(g)) this.tracks.set(g.id, new Track()); }
  mine(g) { return g.id === this.sess.id || g.driver && this.sess.role === 'host'; }
  players() { return this.grid.map(g => ({ id: g.id, name: g.name, color: g.color, driver: g.driver, skill: g.skill, control: g.id === this.sess.id ? 'me' : g.driver && this.sess.role === 'host' ? 'ai' : 'remote' })); }
  place = (u, dt) => { const k = this.tracks.get(u.id); if (!k) return; const s = k.newest; k.place(u.vehicle, this.t, dt); if (s) { u.free = s.flags & F.free ? 1 : 0; u.away = !!(s.flags & F.away) || k.quiet(this.t); if (!u.finished) this.ev.setPassed(u, s.passed); } };
  closes() { let end = this.def.limit + 10; for (const r of this.table || []) if (r.st === 'done') { const s = r.ms / 1000; end = min(end, s + (r.id < 100 ? this.wait : max(this.wait * 1.5, s))); } return end; }      // race time when it is over for those still driving: some time after the first friend is home, or longer after the first computer rival
  left() { return this.table && !this.final && this.at != null && this.table.some(r => r.st === 'done') ? max(0, this.closes() - this.t) : null; }      // seconds until then
  bind(ev) { this.ev = ev; this.apply(); this.promote(); }
  promote() { if (this.sess.role !== 'host') return; for (const g of this.grid) if (g.driver) { this.ev?.adopt(g.id); this.lent.delete(g.id); this.tracks.delete(g.id); } }      // this computer became the host: the computer rivals are ours now
  // The computer rivals never stand still when their news stops: every computer drives them on by itself until the host, the old or the new one, is heard again.
  mind(t) {
    for (const [id, k] of this.tracks) { const u = id >= 100 && k.newest && this.ev.units.find(q => q.id === id); if (!u || u.gone) continue; const quiet = k.quiet(t);
      if (quiet && !this.lent.has(id) && t > 0 && !this.final) { this.lent.add(id); this.ev.adopt(id); }
      else if (!quiet && this.lent.delete(id)) { const v = u.vehicle; this.ev.giveBack(id); k.last = { p: [v.cx, v.cy, v.cz], q: [...v.q], tele: k.newest.tele }; k.off.fill(0); k.ov.fill(0); u.finished = this.table?.find(r => r.id === id)?.st === 'done'; } }
  }
  time(local) { return this.at == null ? null : (this.sess.clock(local) - this.at) / 1000; }           // seconds since Go, negative during the countdown
  after(t) {                                               // once per physics step, t = race time of the step just made
    this.t = t; this.mind(t); const ev = this.ev, me = ev.units.find(u => u.player); me.away = this.sess.away;
    if (!this.told && ev.result) { this.told = true; const best = me.lapTimes.length ? Math.round(min(...me.lapTimes) * 1000) : null, ms = me.finished ? Math.round(me.time * 1000) : null; this.result = { ms, best, laps: this.circuit ? me.lapsDone : this.def.laps, pen: this.circuit ? me.penalty : 0 }; this.sess.finished(this, this.result); }
    if (this.circuit) { const n = ev.rules.log.at(-1)?.n || 0; if (t - this.ruled > 0.5 || n !== this.logN) { this.ruled = t; this.logN = n; for (const u of ev.units) if (!u.remote) this.rules.set(u.id, ruleRow(ev.rules.snapshot().rows[u.id], this.def.laps)); this.sess.rules(this); } }
    if (t - this.sent < RATE - 1e-4) return; this.sent = t - this.sent > 0.2 ? t : this.sent + RATE; this.sess.states(this, t);
  }
  take(s, from) {                                          // a snapshot of somebody else's car
    const k = this.tracks.get(s.id); if (!k || this.at == null) return false; const now = this.time(); return k.push(s, max(now, this.t));
  }
  // Penalties, stops, laps and tyres of the cars that other computers judge. Who has finished and who has left is up to the host's table.
  applyRules() { const ev = this.ev; if (!ev?.rules) return; const rows = {}; for (const [id, r] of this.rules) { const u = ev.units.find(q => q.id === id); if (r && u?.remote) rows[id] = { ...r, finished: false, gone: !!u.left || r.gone && !!u.driver, retired: r.retired && !!u.driver, lapsDone: u.finished ? u.lapsDone : r.lapsDone }; } ev.rules.apply({ v: 1, rows }); }
  apply() {                                                // what the host's table says about the cars
    const ev = this.ev; if (!ev || !this.table) return; for (const r of this.table) { const u = ev.units.find(q => q.id === r.id); if (!u || u.player) continue; if (r.st === 'left' && !u.gone) ev.drop(u.id); if (r.st === 'done' && u.remote) { u.finished = true; u.time = r.ms / 1000; ev.setPassed(u, ev.need); if (this.circuit) { u.lapsDone = r.laps; u.penalty = r.pen; } } }
  }
  rows() { const T = this.table || this.grid.map(g => ({ id: g.id, st: 'race' })); return T.map((r, i) => { const g = this.grid.find(q => q.id === r.id); return { ...r, place: i + 1, name: g.name, color: g.color, bot: !!g.driver, me: g.id === this.sess.id }; }); }
}

// ---------- both roles ----------
const ruleRow = (r, laps) => !r || typeof r !== 'object' ? null : { penalty: isNum(r.penalty, 0, 600) ? r.penalty : 0, warnings: isInt(r.warnings, 0, 999) ? r.warnings : 0, falseStart: r.falseStart === true, stops: isInt(r.stops, 0, 99) ? r.stops : 0, retired: r.retired === true, gone: r.gone === true, lapsDone: isInt(r.lapsDone, 0, laps) ? r.lapsDone : 0, lapTimes: Array.isArray(r.lapTimes) ? r.lapTimes.slice(0, laps).filter(t => isNum(t, 1, 36000)) : [], qtime: null, pit: r.pit === true, wear: Array.isArray(r.wear) && r.wear.length === 4 && r.wear.every(w => isNum(w, 0, 1)) ? r.wear : null };
const newRow = g => ({ id: g.id, st: 'race', ms: null, best: null, laps: 0, pen: 0 });
const bucket = (rate, burst) => { let n = burst, t = null; return now => { if (t !== null) n = min(burst, n + (now - t) / 1000 * rate); t = now; if (n < 1) return false; n--; return true; }; };
const parse = s => { if (typeof s !== 'string' || s.length > 6000) return null; try { const m = JSON.parse(s); return m && typeof m === 'object' && !Array.isArray(m) && typeof m.k === 'string' ? m : null; } catch { return null; } };
const nothing = () => {};
const SILENCE = 15000, LOADING = 60000, WAIT = 120;        // ms without a word before a guest counts as gone; ms to load a world; s the others get after the first friend is home
const QUIET = { lobby: 7000, loading: 20000, race: 4000 }, GRACE = 7000, HANDOVER = 40000, TURN = 15000, RETRY = 3000;      // ms: host silent; guest cut off; everybody finds the new host; time per successor; first the old host once more
const PID = /^[\w-]{1,64}$/;

// resume: what a guest knew when the host left. The new host keeps ids, clock, room, race and results. pid: this computer's address at the introduction service.
G.makeHost = ({ me, now, random = Math.random, on = nothing, resume = null, pid = '' }) => {
  const people = [], pending = new Set(); let nextId = 2, raceNo = 0, race = null, deadline = 0, dirty = true, code = resume?.room.code || ''; const base = resume?.offset || 0, clk = () => now() + base;
  const first = ['circuit-gp', 'earth-buggy'].map(id => events().find(e => e.id === id)).find(Boolean) || events()[0], room = { phase: 'lobby', event: first?.id, laps: first?.laps || 1, bots: 2 };
  const S = { role: 'host', id: resume?.id || 1, away: resume?.away || false, get race() { return race; }, clock: (l = now()) => l + base, synced: true, people };
  const free = c => !people.some(p => p.color === c), color = (want, p) => COLORS.includes(want) && (p?.color === want || free(want)) ? want : p?.color || COLORS.find(free);
  let self; if (resume) { for (const q of resume.room.players) if (!q.host) people.push({ id: q.id, name: q.name, color: q.color, ready: q.ready, away: q.away, ping: q.ping, pid: q.pid, link: null, heard: now(), lost: now() + HANDOVER - GRACE, passed: resume.race?.tracks.get(q.id)?.newest?.passed || 0 }); self = people.find(q => q.id === S.id); Object.assign(self, { ready: true, lost: 0, ping: 0, loaded: resume.race?.ready ? resume.race.no : 0 }); nextId = max(...resume.room.players.map(q => q.id)) + 1; Object.assign(room, { event: resume.room.event, laps: resume.room.laps, bots: resume.room.bots }); }
  else people.push(self = { id: 1, name: cleanName(me.name) || 'Host', color: COLORS.includes(me.color) ? me.color : COLORS[0], ready: true, away: false, link: null, ping: 0, pid });
  const send = (p, m) => p.link?.send(JSON.stringify(m)), all = m => { const t = JSON.stringify(m); for (const p of people) p.link?.send(t); };
  const inRace = p => !!race && !race.final && race.table?.some(r => r.id === p.id && r.st === 'race');
  const view = () => ({ ...room, code, host: S.id, players: people.map(p => ({ id: p.id, name: p.name, color: p.color, ready: p.ready, away: p.away || !!p.lost, racing: inRace(p), has: !!race && !race.final && race.table.some(r => r.id === p.id && r.st !== 'left'), cut: !!p.lost, ping: p.ping, host: p === self, pid: p.pid })) });
  S.online = (id, c) => { self.pid = id; code = c; change(); flush(); }; Object.defineProperty(S, 'code', { get: () => code });
  Object.defineProperty(S, 'room', { get: view }); const change = () => { dirty = true; };
  const flush = () => { if (!dirty) return; dirty = false; all({ k: 'room', ...view() }); on('room', view()); };
  const unique = (name, p) => { let n = cleanName(name) || 'Driver ' + (p?.id || nextId), i = 2; while (people.some(q => q !== p && q.name === n)) n = cleanName([...n.replace(/ \d$/, '')].slice(0, 14).join('')) + ' ' + i++; return n; };

  // ----- people coming and going -----
  S.accept = link => {
    if (pending.size > 8) return link.close(); const g = { link, born: now(), p: null, strikes: 0, ctl: bucket(15, 60), fast: bucket(45, 90) }; pending.add(g);
    const strike = (n = 1) => { if ((g.strikes += n) > 150) { link.close(); gone(g); } };
    link.onclose = () => { const p = g.p; if (!p || g.out || p.g !== g) return p ? 0 : gone(g); p.link = null; p.lost = now(); change(); };      // cut off: it may find its way back
    link.onmsg = t => { if (g.out) return; if (!g.ctl(now())) return strike(); const m = parse(t); if (!m) return strike(5); if (g.p) g.p.heard = now(); if (!g.p) return m.k === 'hello' ? hello(g, m) : m.k === 'back' ? back(g, m) : strike(5); if (!Object.hasOwn(ON, m.k) || ON[m.k](g.p, m) === false) strike(); };
    link.onfast = b => { if (g.out || !g.p) return; if (!g.fast(now())) return strike(); const d = decode(b), s = d?.cars[0]; if (!d || d.cars.length !== 1 || s.id !== g.p.id) return strike(5); g.p.heard = now(); if (!race || d.race !== (race.no & 255) || !race.table.some(r => r.id === s.id && r.st !== 'left')) return; if (race.take(s)) { g.p.passed = s.passed; race.latest.set(s.id, s); } };
  };
  const refuse = (g, why) => { g.out = true; pending.delete(g); g.link.send(JSON.stringify({ k: 'deny', why, v: VERSION })); g.closeAt = now() + 800; closing.add(g); }, closing = new Set();
  function hello(g, m) {
    if (m.v !== VERSION) return refuse(g, 'version'); if (people.length >= MAX_PEOPLE) return refuse(g, 'full');
    const p = { id: nextId, link: g.link, ready: false, away: false, heard: now(), ping: 0, g, lost: 0, pid: PID.test(g.link.pid) ? g.link.pid : '' }; p.name = unique(m.name, p); p.color = color(m.color); if (++nextId > 90) nextId = 2; while (people.some(q => q.id === nextId) || race?.grid.some(q => q.id === nextId)) nextId++;
    people.push(p); g.p = p; pending.delete(g); send(p, { k: 'welcome', v: VERSION, id: p.id }); send(p, { k: 'room', ...view() }); on('joined', { name: p.name }); change(); flush();
  }
  // Somebody returns, to this host or to the one that took over. Its address at the introduction service proves who it is.
  function back(g, m) {
    const p = people.find(q => q !== self && q.id === m.id && q.pid && q.pid === g.link.pid); if (!p) return hello(g, m); if (m.v !== VERSION) return refuse(g, 'version');
    const old = p.g, quiet = now() - p.heard; pending.delete(g); if (old) { old.out = true; old.link.close(); } Object.assign(p, { link: g.link, g, lost: 0, heard: now(), ready: m.ready === true, away: m.away === true }); g.p = p; if (isInt(m.race, 0, 1e6)) raceNo = max(raceNo, m.race);
    const live = race && race.grid.some(q => q.id === p.id) && race.table.find(q => q.id === p.id).st !== 'left'; send(p, { k: 'welcome', v: VERSION, id: p.id, race: live ? race.no : 0 }); send(p, { k: 'room', ...view() });
    if (live) { if (m.race !== race.no) send(p, race.load); if (m.race === race.no && m.loaded === true) p.loaded = race.no; if (race.at == null && m.race === race.no && isNum(m.at, clk() - 9000, clk() + 6000 + race.lead * 1000)) { race.at = m.at; room.phase = 'race'; on('go', race); } if (race.at != null) send(p, { k: 'go', race: race.no, at: race.at }); send(p, { k: 'table', race: race.no, final: race.final, rows: race.table }); if (m.race === race.no && m.done && typeof m.done === 'object' && inRace(p)) home(p, m.done, quiet + 15000); for (const [id, r] of race.rules) if (r) send(p, { k: 'rules', race: race.no, rows: { [id]: r } }); }       // it may have crossed the line while nobody heard it, not long before
    change(); flush();
  }
  function gone(g) { pending.delete(g); if (g.out) return; g.out = true; const p = g.p; if (p) bury(p); }
  function bury(p) { const i = people.indexOf(p); if (p.g) p.g.out = true; if (i >= 0) people.splice(i, 1); on('left', { name: p.name }); mark(p.id, 'left'); change(); flush(); }
  const ON = {
    set(p, m) { if (m.name !== undefined) p.name = unique(m.name, p); if (m.color !== undefined) p.color = color(m.color, p); if (m.ready !== undefined) p.ready = m.ready === true; change(); },
    ping(p, m) { if (!isNum(m.a, 0, 1e15)) return false; if (isInt(m.rtt, 0, 9999) && abs(m.rtt - p.ping) > 20) { p.ping = m.rtt; change(); } send(p, { k: 'pong', a: m.a, b: clk() }); },
    away(p, m) { p.away = m.on === true; change(); },
    loaded(p, m) { if (race && m.race === race.no) p.loaded = race.no; },
    finish(p, m) { if (!race || m.race !== race.no || !inRace(p)) return; home(p, m); },
    rules(p, m) { if (!race?.circuit || m.race !== race.no || !inRace(p)) return; const r = ruleRow(m.row, race.def.laps); if (!r) return false; race.rules.set(p.id, r); race.applyRules(); },
    leave(p) { const g = p.g; gone(g); g.link.close(); }
  };

  // ----- setting up and starting -----
  S.setMe = m => { if (m.name !== undefined) self.name = unique(m.name, self); if (m.color !== undefined) self.color = color(m.color, self); change(); flush(); };
  S.setAway = on1 => { if (S.away === !!on1) return; S.away = self.away = !!on1; change(); flush(); };
  S.setup = m => { if (room.phase !== 'lobby') return; if (m.event && eventDef(m.event, 1)) { if (m.event !== room.event) { room.event = m.event; room.laps = events().find(e => e.id === m.event).laps || 1; } } const [a, b] = lapsFor(eventDef(room.event, 1)); if (isInt(m.laps, 1, 99)) room.laps = clamp(m.laps, a, b); room.laps = clamp(room.laps, a, b); if (isInt(m.bots, 0, 5)) room.bots = m.bots; change(); flush(); };
  S.waitingFor = () => people.filter(p => p !== self && !p.ready);
  S.canStart = () => room.phase === 'lobby' && people.some(p => p !== self && p.ready);
  S.start = () => {                                        // everybody who is ready; the others watch the lobby and join the next one
    if (!S.canStart()) return false; const who = people.filter(p => p === self || p.ready), d = eventDef(room.event, room.laps), bots = clamp(room.bots, 0, MAX_CARS - who.length), names = [...new Set([...(d.rivals || []).map(r => Array.isArray(r) ? r[0] : r), ...Object.keys(G.DRIVERS)])].slice(0, bots);
    const skill = id => { const i = (d.rivals || []).findIndex(q => Array.isArray(q) && q[0] === id); return i < 0 ? 0.3 : d.levels?.[G.settings?.help]?.[i] ?? d.rivals[i][1]; };      // as strong as the host's driving help asks for
    const grid = [...who.map(p => ({ id: p.id, name: p.name, color: p.color })), ...names.map((id, i) => ({ id: 100 + i, name: G.DRIVERS[id].name, color: BOT_COLORS[i], driver: id, skill: skill(id) }))];
    for (let i = grid.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [grid[i], grid[j]] = [grid[j], grid[i]]; }
    const m = { k: 'load', race: ++raceNo, seed: 1 + Math.floor(random() * 1e6), event: d.id, laps: d.laps, grid }; race = new Race(S, m); race.load = m; race.table = grid.map(newRow); deadline = now() + LOADING; room.phase = 'loading';
    for (const p of people) { p.loaded = 0; p.passed = 0; if (who.includes(p) && p !== self) { p.ready = false; send(p, m); } } change(); flush(); on('load', race); return true;
  };
  S.loaded = () => { self.loaded = race?.no; };
  function go() { for (const p of people) if (p.loaded !== race.no && inRace(p)) mark(p.id, 'left', true); race.at = clk() + 800 + race.lead * 1000; room.phase = 'race'; all({ k: 'go', race: race.no, at: race.at }); table(); change(); flush(); on('go', race); }

  // ----- the race: the host decides the order from the finish times -----
  function mark(id, st, quietly) { const r = race && !race.final && race.table.find(q => q.id === id); if (!r || r.st !== 'race') return; r.st = st; if (!quietly) table(); }
  function home(p, { ms, best, laps, pen }, late) {
    const r = race.table.find(q => q.id === p.id); if (!r || r.st !== 'race' || race.at == null) return; const t = race.time() * 1000, need = race.ev?.need || 0, all = race.def.laps;
    // On the circuit the race ends for everybody once the winner is home, so a slower car may finish with fewer laps.
    if (!race.circuit) laps = all; const part = isInt(laps, 1, all) && (laps === all || race.table.some(q => q.st === 'done' && q.laps === all)) ? laps / all : 0;
    if (ms === null || !isInt(ms, 1, 36e6) || !part || ms < quickest(race.def) * part || p !== self && !late && p.passed < need * part - 3) r.st = 'dnf';                                           // out of time, or faster than any car here can drive
    else { r.st = 'done'; r.ms = p === self ? ms : clamp(ms, Math.round(t - (late || 8000)), Math.round(t + 250)); r.best = isInt(best, 1000, r.ms) ? best : null; r.laps = laps; r.pen = race.circuit && isNum(pen, 0, 600) ? pen : 0; }
    table();
  }
  S.finished = (q, r) => home(self, r);
  S.rules = q => { q.applyRules(); all({ k: 'rules', race: q.no, rows: Object.fromEntries([...q.rules].filter(e => e[1])) }); };
  function table() {
    if (!race?.table) return; const T = race.table, human = r => r.id < 100, busy = T.some(r => human(r) && r.st === 'race');
    if (!busy && race.at != null && !race.final) { race.final = true; const C = race.circuit && race.ev?.rules.classification(); for (const r of T) if (r.st === 'race') { const u = race.ev?.units.find(q => q.id === r.id), c = C && C.find(q => q.id === r.id), ms = c ? (c.status === 'retired' ? 0 : (c.time - c.penalty) * 1000) : u && race.ev.project(u) * 1000; if (ms > 0 && Number.isFinite(ms)) { r.laps = c ? c.laps : race.def.laps; r.pen = c ? c.penalty : 0; r.ms = r.laps < race.def.laps ? Math.round(ms) : max(Math.round(ms), Math.round(race.t * 1000)); r.st = 'est'; } else r.st = 'dnf'; } room.phase = 'lobby'; change(); }
    const rank = { done: 0, est: 0, race: 1, dnf: 2, left: 3 }; T.sort((a, b) => rank[a.st] - rank[b.st] || b.laps - a.laps || (a.ms || 0) + a.pen * 1000 - (b.ms || 0) - b.pen * 1000 || a.id - b.id);
    all({ k: 'table', race: race.no, final: race.final, rows: T }); race.apply(); on('table', race); flush();
  }
  S.endRace = () => { if (!race || race.final || race.at == null) return; for (const r of race.table) if (r.id < 100 && r.st === 'race') r.st = 'dnf'; table(); };
  S.states = (q, t) => {                                   // one packet per guest: my car, the computer rivals and the news from the other guests
    if (race !== q || race.final && race.t - (q.quietAt ??= race.t) > 3) return; const own = []; for (const u of q.ev.units) if (!u.remote && !u.gone) { own.push(readCar(u, t, u.player && S.away)); if (u.ai && u.finished) { const r = q.table.find(k => k.id === u.id); if (r?.st === 'race' && !race.final) { r.st = 'done'; r.ms = Math.round(u.time * 1000); r.best = u.lapTimes.length && !u.adopted ? Math.round(min(...u.lapTimes) * 1000) : null; r.laps = q.circuit ? u.lapsDone : q.def.laps; r.pen = q.circuit ? u.penalty : 0; q.late = true; } } else if (u.ai && u.retired) { const r = q.table.find(k => k.id === u.id); if (r?.st === 'race' && !race.final) { r.st = 'dnf'; q.late = true; } } }
    if (q.late) { q.late = false; table(); } const fresh = [...q.latest.values()]; q.latest.clear();
    for (const p of people) if (p.link && p.loaded === q.no) p.link.fast(encode(q.no, [...own, ...fresh.filter(s => s.id !== p.id)]));
  };
  S.tick = () => {
    const t = now(); for (const g of [...pending]) if (t - g.born > 10000) { g.link.close(); gone(g); } for (const g of [...closing]) if (t > g.closeAt) { closing.delete(g); g.link.close(); }
    for (const p of [...people]) if (p !== self && (p.lost ? t - p.lost > GRACE : t - p.heard > (room.phase === 'loading' ? LOADING : SILENCE))) { const l = p.link; bury(p); l?.close(); }
    if (room.phase === 'loading' && self.loaded === race.no && (t > deadline || people.every(p => p.loaded === race.no || !inRace(p)))) go();
    if (room.phase === 'race' && race.at != null && race.time() > race.closes()) S.endRace(); flush();
  };
  if (resume) {                                            // carry on where the last host stopped
    const r = race = resume.race; if (r) { raceNo = r.no; r.sess = S; r.load ||= { k: 'load', race: r.no, seed: r.seed, event: r.def.id, laps: r.def.laps, grid: r.grid }; r.table ||= r.grid.map(newRow); r.promote(); room.phase = r.final ? 'lobby' : r.at == null ? 'loading' : 'race'; deadline = now() + LOADING;
      if (!r.final) { for (const q of r.table) if (q.st === 'race' && q.id < 100 && !people.some(p => p.id === q.id)) q.st = 'left'; if (r.result && inRace(self)) home(self, r.result); else if (r.at != null) table(); else r.apply(); } }
    change(); }
  S.leave = () => { all({ k: 'bye' }); const l = people.map(p => p.link).filter(Boolean); people.splice(0, people.length, self); setTimeout(() => l.forEach(q => q.close()), 250); };
  return S;
};

G.makeGuest = ({ link, me, now, on = nothing }) => {
  let race = null, room = null, heard = now(), born = now(), ended = false, pingAt = 0, pings = 0, offset = 0, have = false, aim = 0, lost = false; const samples = [], mine = { ready: false }, ctl = bucket(40, 120), fast = bucket(70, 140);
  const S = { role: 'guest', id: 0, away: false, get race() { return race; }, get room() { return room; }, get synced() { return have; }, rtt: 0, clock: (l = now()) => l + offset };
  const send = m => { if (!lost) link.send(JSON.stringify(m)); }, end = why => { if (ended) return; if (room && ['host', 'lost'].includes(why)) return cut(why === 'host'); ended = true; link.close(); on('end', { why }); };
  // The connection to the host is gone, but this car drives on. The Seat below finds the host again or the next one.
  const cut = bye => { if (lost) return; lost = true; link.onclose = link.onmsg = link.onfast = nothing; link.close(); on('cut', { bye }); };
  S.relink = l => { link.onclose = link.onmsg = link.onfast = nothing; if (link !== l) link.close(); link = l; lost = false; heard = now(); samples.length = 0; pings = 0; pingAt = 0; listen(); const r = race && !race.final ? race : null, me1 = room.players.find(p => p.id === S.id) || {}; send({ k: 'back', v: VERSION, id: S.id, name: me1.name, color: me1.color, ready: mine.ready, away: S.away, race: race?.no || 0, loaded: !!r?.ready, at: r?.at ?? null, done: r?.result || null }); lost = 'asking'; };
  Object.defineProperty(S, 'lost', { get: () => lost }); S.end = why => { room = null; lost = false; end(why); };
  S.snapshot = () => ({ id: S.id, room, race, offset, away: S.away });
  const listen = () => { link.onclose = () => end(room ? 'lost' : 'closed'); link.onfast = b => { if (ended || !race || !fast(now())) return; const d = decode(b); if (!d || d.race !== (race.no & 255)) return; heard = now(); for (const s of d.cars) if (s.id !== S.id) race.take(s); };
    link.onmsg = t => { if (ended || !ctl(now())) return; const m = parse(t); if (!m) return; heard = now(); try { if (Object.hasOwn(ON, m.k)) ON[m.k](m); } catch (e) { console.warn('A message from the host was ignored:', e.message); } }; };
  const color = c => /^#[0-9a-f]{6}$/.test(c) ? c : '#cccccc';
  const ON = {
    deny(m) { end(['version', 'full'].includes(m.why) ? m.why : 'closed'); },
    bye() { end('host'); },
    welcome(m) { if (m.v !== VERSION) return end('version'); if (isInt(m.id, 1, 99)) S.id = m.id; if (lost) { lost = false; on('found', {}); if (race && !race.final && m.race !== race.no) on('sitout', race); } },
    room(m) { if (!S.id || !['lobby', 'loading', 'race'].includes(m.phase) || !Array.isArray(m.players) || m.players.length > MAX_PEOPLE || !eventDef(m.event, 1) || !isInt(m.laps, 1, 99) || !isInt(m.bots, 0, 5) || !isInt(m.host, 1, 99) || !m.players.some(p => p?.id === m.host)) return;
      const was = room, L = m.players.filter(p => p && isInt(p.id, 1, 99)).map(p => ({ id: p.id, name: cleanName(p.name) || 'Driver', color: color(p.color), ready: p.ready === true, away: p.away === true, racing: p.racing === true, has: p.has === true, cut: p.cut === true, ping: isInt(p.ping, 0, 9999) ? p.ping : 0, host: p.id === m.host, pid: PID.test(p.pid) ? p.pid : '' }));
      const mine1 = L.find(p => p.id === S.id); if (mine1) mine.ready = mine1.ready; room = { code: CODE.test(m.code) ? m.code : '', host: m.host, phase: m.phase, event: m.event, laps: m.laps, bots: m.bots, players: L }; if (was) { for (const p of was.players) if (!L.some(q => q.id === p.id)) on('left', { name: p.name }); for (const p of L) if (!was.players.some(q => q.id === p.id)) on('joined', { name: p.name }); } on('room', room); },
    pong(m) { if (!isNum(m.a, 0, 1e15) || !isNum(m.b, 0, 1e15)) return; const t = now(), rtt = t - m.a; if (!(rtt >= 0 && rtt < 5000)) return; samples.push({ rtt, off: m.b + rtt / 2 - t, t }); if (samples.length > 16) samples.shift();
      const best = samples.reduce((a, b) => b.rtt + (t - b.t) / 2000 < a.rtt + (t - a.t) / 2000 ? b : a); aim = best.off; S.rtt = Math.round(samples.reduce((n, q) => n + q.rtt, 0) / samples.length); if (!have || race?.at == null) { offset = aim; have = true; } },   // the quickest answer tells the time best
    load(m) { if (!S.id || !isInt(m.race, 1, 1e6) || !isInt(m.seed, 1, 1e9) || !eventDef(m.event, 1) || !isInt(m.laps, 1, 99) || !Array.isArray(m.grid) || m.grid.length < 1 || m.grid.length > MAX_CARS) return;
      const grid = m.grid.map(g => g && isInt(g.id, 1, 120) && { id: g.id, name: cleanName(g.name) || 'Driver', color: color(g.color), ...(g.id >= 100 && typeof g.driver === 'string' && Object.hasOwn(G.DRIVERS, g.driver) ? { driver: g.driver, skill: isNum(g.skill, 0, 1) ? g.skill : 0.5 } : {}) }); if (!grid.every(Boolean) || new Set(grid.map(g => g.id)).size !== grid.length || !grid.some(g => g.id === S.id)) return;
      race = new Race(S, { race: m.race, seed: m.seed, event: m.event, laps: m.laps, grid }); on('load', race); },
    rules(m) { if (!race?.circuit || m.race !== race.no || !m.rows || typeof m.rows !== 'object') return; for (const g of race.grid) if (g.id !== S.id && Object.hasOwn(m.rows, g.id)) { const r = ruleRow(m.rows[g.id], race.def.laps); if (r) race.rules.set(g.id, r); } race.applyRules(); },
    go(m) { if (!race || m.race !== race.no || !isNum(m.at, 0, 1e15) || race.at != null) return; race.at = m.at; on('go', race); },
    table(m) { if (!race || m.race !== race.no || !Array.isArray(m.rows) || m.rows.length !== race.grid.length) return; const rows = m.rows.map(r => r && race.grid.some(g => g.id === r.id) && ['race', 'done', 'est', 'dnf', 'left'].includes(r.st) && { id: r.id, st: r.st, ms: isInt(r.ms, 1, 36e6) ? r.ms : null, best: isInt(r.best, 1, 36e6) ? r.best : null, laps: isInt(r.laps, 0, 99) ? r.laps : 0, pen: isNum(r.pen, 0, 600) ? r.pen : 0 }); if (!rows.every(Boolean) || new Set(rows.map(r => r.id)).size !== rows.length || rows.some(r => r.st === 'done' && r.ms === null)) return;
      race.table = rows; race.final = m.final === true; race.apply(); if (rows.find(r => r.id === S.id).st === 'left') on('sitout', race); else on('table', race); }
  };
  S.setMe = m => { if (typeof m.ready === 'boolean') mine.ready = m.ready; send({ k: 'set', ...m }); }; S.setAway = v => { if (S.away === !!v) return; S.away = !!v; send({ k: 'away', on: S.away }); };
  S.loaded = () => { race.ready = true; send({ k: 'loaded', race: race.no }); }; S.finished = (q, r) => send({ k: 'finish', race: q.no, ...r }); S.rules = q => { const row = q.rules.get(S.id); if (row) send({ k: 'rules', race: q.no, row }); };
  S.states = (q, t) => { if (lost || race !== q || q.final && q.t - (q.quietAt ??= q.t) > 3) return; const u = q.ev.units.find(k => k.player); link.fast(encode(q.no, [readCar(u, t, S.away)])); };
  S.tick = () => { if (ended || lost) return; const t = now(); if (t - heard > (room ? QUIET[room.phase] : SILENCE)) return end(room ? 'lost' : 'timeout'); if (!S.id && t - born > 20000) return end('timeout');
    if (t >= pingAt) { pings++; pingAt = t + (pings < 10 ? 250 : 1000); send({ k: 'ping', a: t, rtt: S.rtt }); }
    const d = aim - offset; if (d) offset += abs(d) > 250 ? d : clamp(d, -0.4, 0.4); };     // small steps, so nobody sees the clock move
  S.leave = () => { if (!ended) { ended = true; send({ k: 'leave' }); setTimeout(() => link.close(), 200); } };
  listen(); send({ k: 'hello', v: VERSION, name: cleanName(me.name), color: me.color }); return S;
};

// ---------- a seat in a room: stays the same while the host changes ----------
// Everybody knows the list of players in the order they joined, each with an address. When the host goes, the first one still there takes over;
// (people in a running race before people who wait), the others call the same address. Nobody has to vote. wire: { pid, onlink, dial(pid, ms) -> Promise of a link, close() }.
G.makeSeat = ({ me, now, random, on = nothing, wire = null, link = null }) => {
  let s = null, job = null, held = [], left = false, last = null, slept = false;
  const seat = { get inner() { return s; }, get lost() { return !!job; }, onhost: nothing }, hear = (k, d) => { if (left) return; if (k === 'cut') return begin(d.bye); if (k === 'found') { job = null; drop(); return on('host', { name: s.room.players.find(p => p.host)?.name, me: false }); } on(k, d); };
  const drop = () => { for (const h of held) h.link.close(); held = []; }, take = l => { if (left) return l.close(); if (s?.role === 'host') return s.accept(l); if (held.length > 6) return l.close(); const h = { link: l, born: now(), said: [] }; l.onmsg = m => h.said.length < 40 && h.said.push(m); l.onclose = () => { held = held.filter(q => q !== h); }; held.push(h); };
  const plug = w => { wire = w; w.onlink = take; };
  function begin(bye) { const R = s.room, old = R.players.find(p => p.host); job = { i: bye || !old?.pid ? 0 : -1, since: now(), gone: 0, next: 0, busy: false, old: bye ? null : old?.pid, n: 0, line: R.players.filter(p => !p.host && (p.pid || p.id === s.id)).sort((a, b) => b.has - a.has || a.cut - b.cut) }; on('lost', { name: old?.name, bye }); }
  function seek() {                                        // called often while the host is missing
    const t = now(), j = job; if (t - j.since > (j.i < 0 ? RETRY : TURN) || j.i >= 0 && j.gone > 5 && !j.ask) { j.i = min(j.i + 1, j.line.length - 1); j.since = t; j.gone = 0; }      // too slow, or the introduction service says that this computer is not there
    const turn = j.i, who = turn < 0 ? { pid: j.old } : j.line[turn]; if (who.id === s.id) return become(); if (j.ask && (t > j.ask.end || j.ask.link.closed)) { j.ask = null; }
    if (j.busy || j.ask || t < j.next || !who.pid) return; const pid = j.old && ++j.n % 3 === 0 ? j.old : who.pid; j.busy = true;
    wire.dial(pid, turn < 0 ? RETRY : TURN).then(l => { j.busy = false; if (job !== j || left) return l.close(); j.ask = { link: l, end: now() + 8000 }; s.relink(l); }, e => { j.busy = false; j.next = now() + 700; if (turn === j.i && pid === who.pid) j.gone = e?.why === 'gone' ? j.gone + 1 : 0; });
  }
  function become() { job = null; const snap = s.snapshot(); s = G.makeHost({ me, now, random, on: hear, resume: snap }); const H = held; held = []; s.online(wire.pid, snap.room.code); for (const h of H) { s.accept(h.link); for (const m of h.said) h.link.onmsg(m); } on('host', { name: s.room.players.find(p => p.host).name, me: true }); seat.onhost(snap.room.code); on('room', s.room); }
  for (const k of ['role', 'id', 'room', 'race', 'synced', 'rtt', 'code']) Object.defineProperty(seat, k, { get: () => s[k] });
  for (const k of ['clock', 'setMe', 'setAway', 'setup', 'start', 'canStart', 'waitingFor', 'endRace', 'loaded', 'accept', 'online']) seat[k] = (...a) => s[k]?.(...a);
  seat.plug = plug; seat.tick = () => { const t = now(); if (last !== null && t - last > QUIET.race && s.role === 'host' && s.people.length > 1) slept = true; last = t; if (left) return; for (const h of [...held]) if (t - h.born > TURN + 3000) h.link.close(); if (job) seek(); else s.tick();
    if (slept && s.role === 'host') { if (s.people.length < 2) { slept = false; on('deposed', {}); } else if (s.people.every(p => !p.lost && (!p.link || t - p.heard < 2000))) slept = false; } };       // this computer slept so long that the others went on with a new host
  seat.leave = () => { left = true; drop(); s.leave(); };
  if (wire) plug(wire); s = link ? G.makeGuest({ link, me, now, on: hear }) : G.makeHost({ me, now, random, on: hear, pid: wire?.pid || '' }); return seat;
};

// ---------- transport: PeerJS, loaded only when somebody opens a room ----------
const LIB = { src: 'https://cdn.jsdelivr.net/npm/peerjs@1.5.5/dist/peerjs.min.js', integrity: 'sha384-x0YgkOr/3UOZP2CRDxGW9e0Q+2Qjyr3uJrm4xU32Y7ZCNAo7Cc7bjhrZMi/dwczu' }, PRE = 'planet-racers-';
const bad = why => Object.assign(Error(why), { why });
let libJob = null; const loadLib = () => globalThis.Peer ? Promise.resolve() : libJob ||= new Promise((ok, no) => { const s = document.createElement('script'); Object.assign(s, LIB, { crossOrigin: 'anonymous', onload: ok, onerror: () => { libJob = null; s.remove(); no(bad('service')); } }); document.head.append(s); });
const framed = () => { try { return self.origin === 'null' || window.top !== window || !/^https?:$/.test(location.protocol); } catch { return true; } };
let blocked = false; if (typeof document !== 'undefined') document.addEventListener('securitypolicyviolation', e => { if (/connect|script/.test(e.effectiveDirective) && /peerjs/.test(e.blockedURI)) blocked = true; });
const reason = why => blocked || framed() && why !== 'gone' ? 'blocked' : why;
function wrap(conn) {                                      // PeerJS only offers "unordered but always resent", so car states get a second channel that never resends
  const link = { closed: false, onmsg: nothing, onfast: nothing, onclose: nothing, send(t) { try { conn.send(t); } catch {} }, fast(b) { try { if (quick?.readyState === 'open') { if (quick.bufferedAmount < 30000) quick.send(b); } else if (!quick) conn.send(b); } catch {} }, close() { try { conn.close(); } catch {} shut(); } };
  let quick = null, done = false; const shut = () => { if (!done) { done = link.closed = true; link.onclose(); } }, take = d => typeof d === 'string' ? link.onmsg(d) : d instanceof ArrayBuffer && link.onfast(d);
  try { quick = conn.peerConnection.createDataChannel('cars', { negotiated: true, id: 200, ordered: false, maxRetransmits: 0 }); quick.binaryType = 'arraybuffer'; quick.onmessage = e => e.data instanceof ArrayBuffer && link.onfast(e.data); } catch { quick = null; }
  conn.on('data', take); conn.on('close', shut); conn.on('error', shut); return link;
}
const options = () => ({ debug: 0, ...(G.Net.peerOptions || {}) }), pause = ms => new Promise(r => setTimeout(r, ms));
async function openPeer(id) {                              // one address at the introduction service: takes calls (onlink) and makes them (dial)
  await loadLib().catch(e => { throw bad(reason(e.why)); }); if (!globalThis.RTCPeerConnection) throw bad('browser');
  return new Promise((ok, no) => {
    let peer, up = false, closed = false, retry; const calls = new Map(), wire = { pid: id, onlink: l => l.close(), closed: false }; try { peer = new Peer(id, options()); } catch { return no(bad(reason('service'))); }
    const stop = why => { clearTimeout(late); closed = true; peer.destroy(); no(bad(why)); }, late = setTimeout(() => { if (!up) stop(reason('service')); }, 15000), label = (c, l) => { l.pid = c.peer; return l; };
    wire.close = () => { closed = wire.closed = true; clearTimeout(retry); setTimeout(() => peer.destroy(), 400); };
    wire.dial = (to, ms = 20000) => new Promise((yes, fail) => {
      if (closed || peer.disconnected) return fail(bad('service')); const c = peer.connect(to, { reliable: true, serialization: 'raw', label: 'race' }); let done = false; const end = why => { if (done) return; done = true; clearTimeout(t); if (calls.get(to) === end) calls.delete(to); try { c.close(); } catch {} fail(bad(reason(why))); }, t = setTimeout(() => end('network'), ms); calls.set(to, end);
      c.on('open', () => { if (done) return; done = true; clearTimeout(t); calls.delete(to); yes(label(c, wrap(c))); }); c.on('error', () => end('network')); c.on('close', () => end('network')); });
    peer.on('open', () => { if (up) return; up = true; clearTimeout(late); ok(wire); });
    peer.on('connection', c => { if (c.serialization !== 'raw' || c.label !== 'race') return c.close(); let open = false; const t = setTimeout(() => { if (!open) c.close(); }, 20000); c.on('open', () => { open = true; clearTimeout(t); if (!closed) wire.onlink(label(c, wrap(c))); }); });
    peer.on('error', e => { if (!up) return stop(e.type === 'unavailable-id' ? 'taken' : reason(e.type === 'browser-incompatible' ? 'browser' : 'service')); if (e.type === 'peer-unavailable') { const l = [...calls].filter(([k]) => String(e.message).endsWith(k)); for (const [, f] of l.length ? l : calls) f('gone'); } });
    peer.on('disconnected', () => { if (!up || closed) return; clearTimeout(retry); retry = setTimeout(() => { if (!closed && !peer.destroyed && peer.disconnected) try { peer.reconnect(); } catch {} }, 2000); });      // friends already here are not affected
  });
}
async function peerHost() { for (let i = 0; ; i++) { const code = makeCode(); try { return { code, wire: await openPeer(PRE + code) }; } catch (e) { if (e.why !== 'taken' || i > 3) throw e.why === 'taken' ? bad('service') : e; } } }
async function peerJoin(code, patience = 0) { if (!CODE.test(code)) throw bad('gone'); const wire = await openPeer(PRE + 'guest-' + makeCode()), end = Date.now() + patience; for (;;) try { return { wire, link: await wire.dial(PRE + code) }; } catch (e) { if (e.why !== 'gone' || Date.now() > end) { wire.close(); throw e; } await pause(1500); } }
// After the host has gone the invite link should lead to the new one. The old address is free at once when the host left, and only after a while
// when its computer died; until then a new link is used as well. news(code) is told which link to send now.
function keepLink(code, onlink, news) {
  let closed = false; const got = [], own = async c => { const w = await openPeer(PRE + c); if (closed) return w.close(); w.onlink = onlink; got.push(w); return true; }, t0 = Date.now(); let spare = !CODE.test(code);
  (async () => { while (!closed && CODE.test(code)) { try { await own(code); if (!closed) news(code); return; } catch { if (!spare && Date.now() - t0 > 6000) { spare = true; second(); } await pause(3000); } } })();
  const second = async () => { while (!closed) { const c = makeCode(); try { await own(c); if (!closed && got.length === 1) news(c); return; } catch { await pause(3000); } } }; if (spare) second();
  return { close() { closed = true; got.forEach(w => w.close()); } };
}
const invite = code => (framed() ? PUBLIC : location.href.split('#')[0]) + '#room=' + code;

// ---------- a timer that background tabs do not slow down ----------
// Browsers stop animation frames in hidden tabs and slow page timers to one a second. A worker's timer keeps its pace.
function ticker(f, ms = 33) {
  let w = null, id = null, url = null; try { url = URL.createObjectURL(new Blob([`setInterval(()=>postMessage(0),${ms})`], { type: 'text/javascript' })); w = new Worker(url); w.onmessage = f; w.onerror = () => { w?.terminate(); w = null; id ??= setInterval(f, ms); }; } catch { id = setInterval(f, ms); }
  return () => { w?.terminate(); clearInterval(id); if (url) URL.revokeObjectURL(url); };
}

G.Net = { VERSION, MAX_PEOPLE, MAX_CARS, COLORS, PUBLIC, SIZE, FLAGS: F, cleanName, makeCode, readCode, events, eventDef, lapsFor, encode, decode, readCar, Track, Race, quickest, peerHost, peerJoin, keepLink, invite, framed, ticker };
}
