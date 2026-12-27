// Race logic: courses, gates, timing, medals, NPC drivers and pilots, career save.
// Pure: no THREE, no DOM. Every NPC only produces inputs for the same Vehicle physics the player uses.
//
// def.unit is 'place' for races (medals 1, 2, 3), 's' for trials and deliveries, 'm' for jumps (more is better) and
// landings (distance from the middle, less is better). G.formatValue(def, value) and G.medalText(def, medal) give ready text.
// Event: laps, standings(), jump { now, best }, recover() (or input.recover for one step), auto(skill) = the driver behind autopilot().
// Gate kinds: start, gate, finish, ramp, pad, pickup, drop. Drone race gates are rings: y is the centre, width the diameter.
// result.table rows: { place, name, color, player, time, projected, bestLap }. projected = still driving, time estimated from its own pace.
// Keep calling step() after state 'done': rivals finish and the player's vehicle rolls to a stop.
//
// Online races (js/net.js): opts.players = grid order [{ id, name, color, control: 'me' | 'remote' | 'ai', skill, driver }] replaces the usual cast.
// A 'remote' unit is never stepped here: opts.remote(unit, dt) places it. ev.drop(id) takes a unit out, ev.skip(s) moves the clock on without driving,
// unit.gone = left the race, unit.away = nobody at the wheel or no news: it is drawn but not solid.
{
globalThis.G ??= {};
const clamp = (v, a, b) => v < a ? a : v > b ? b : v, wrap = a => Math.atan2(Math.sin(a), Math.cos(a)), hyp = Math.hypot;
const DS = 3, MEDAL_POINTS = { gold: 3, silver: 2, bronze: 1 };
const tiltOf = env => (globalThis.Sim?.envFor?.(env).tilt) || 25 * Math.PI / 180;
const ord = n => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
const AI_HZ = 30;

// Driving limits the AI plans with, per vehicle. r: half width it needs, base: wheelbase, lat/brk: share of tyre grip it can use,
// tip: sideways g where it starts to lift a wheel, lock: largest steering angle,
// land: touchdown speed into the ground it accepts, m/s, low: rocks up to this height are only a bump,
// push, power: largest motor push and power per kg.
const LIMITS = {
  quad:  { r: 0.72, base: 1.27, lat: 0.58, brk: 0.50, tip: 0.80, lock: 0.63, land: 2, top: 31, low: 0.16, push: 9.5, power: 126 },
  buggy: { r: 0.92, base: 2.29, lat: 0.58, brk: 0.50, tip: 1.00, lock: 0.56, land: 2.5, top: 34, low: 0.22, push: 9.4, power: 100 }
};

// Steering controller: soft = metres of error that use the full grip (larger is calmer), damp = damping, turn = yaw rate feedback, look = seconds ahead.
const HANDS = { soft: 4, damp: 2, turn: 0.6, look: 0.28, calm: 0.1, drift: 0.5, air: 1 };

// ---------- courses ----------
function spline(points, closed) {               // centripetal Catmull-Rom, resampled every DS metres
  const n = points.length, P = i => closed ? points[(i % n + n) % n]
    : i < 0 ? [2 * points[0][0] - points[1][0], 2 * points[0][1] - points[1][1]]
    : i >= n ? [2 * points[n - 1][0] - points[n - 2][0], 2 * points[n - 1][1] - points[n - 2][1]] : points[i];
  const fine = [];
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const a = P(i - 1), b = P(i), c = P(i + 1), d = P(i + 2);
    const k = (p, q) => Math.max(Math.sqrt(hyp(p[0] - q[0], p[1] - q[1])), 1e-3), t1 = k(a, b), t2 = t1 + k(b, c), t3 = t2 + k(c, d);
    const m = Math.max(4, Math.ceil(hyp(c[0] - b[0], c[1] - b[1])));
    for (let j = 0; j < m; j++) {
      const t = t1 + (t2 - t1) * j / m, o = [0, 0];
      for (let e = 0; e < 2; e++) {
        const A1 = (t1 - t) / t1 * a[e] + t / t1 * b[e], A2 = (t2 - t) / (t2 - t1) * b[e] + (t - t1) / (t2 - t1) * c[e], A3 = (t3 - t) / (t3 - t2) * c[e] + (t - t2) / (t3 - t2) * d[e];
        const B1 = (t2 - t) / t2 * A1 + t / t2 * A2, B2 = (t3 - t) / (t3 - t1) * A2 + (t - t1) / (t3 - t1) * A3;
        o[e] = (t2 - t) / (t2 - t1) * B1 + (t - t1) / (t2 - t1) * B2;
      }
      fine.push(o);
    }
  }
  fine.push(closed ? fine[0].slice() : points[n - 1].slice());
  const S = [0]; for (let i = 1; i < fine.length; i++) S.push(S[i - 1] + hyp(fine[i][0] - fine[i - 1][0], fine[i][1] - fine[i - 1][1]));
  const L = S[S.length - 1], N = Math.max(8, Math.round(L / DS)), out = []; let j = 0;
  for (let i = 0; i < (closed ? N : N + 1); i++) {
    const s = L * i / N; while (j < S.length - 2 && S[j + 1] < s) j++;
    const f = (s - S[j]) / Math.max(S[j + 1] - S[j], 1e-9); out.push([fine[j][0] + (fine[j + 1][0] - fine[j][0]) * f, fine[j][1] + (fine[j + 1][1] - fine[j][1]) * f]);
  }
  return { pts: out, L, ds: L / N };
}

function makeCourse(def, data) {
  const closed = !!def.closed, { pts, L, ds } = spline(def.points, closed), n = pts.length;
  const ix = i => closed ? (i % n + n) % n : clamp(i, 0, n - 1);
  const drone = def.vehicle === 'drone', hw = (def.width || (drone ? 8 : 16)) / 2, lim = LIMITS[def.vehicle] || LIMITS.quad;
  const nx = new Float64Array(n), nz = new Float64Array(n), yawC = new Float64Array(n);   // n points right of travel
  for (let i = 0; i < n; i++) { const a = pts[ix(i - 1)], b = pts[ix(i + 1)], d = hyp(b[0] - a[0], b[1] - a[1]) || 1, tx = (b[0] - a[0]) / d, tz = (b[1] - a[1]) / d; nx[i] = -tz; nz[i] = tx; yawC[i] = Math.atan2(-tx, -tz); }
  const c = { closed, pts, L, ds, n, ix, hw, nx, nz, yawC, rocks: null, off: new Float64Array(n) };
  c.near = (x, z, i0, w) => {                   // nearest station; w limits the search so crossing parts of a course do not confuse it
    let best = 1e18, bi = i0; const a = w ? -w : 0, b = w ? w : n - 1, base = w ? i0 : 0;
    for (let k = a; k <= b; k++) { const i = ix(base + k), d = (pts[i][0] - x) ** 2 + (pts[i][1] - z) ** 2; if (d < best) { best = d; bi = i; } }
    return bi;
  };
  if (!drone) { c.rocks = courseRocks(c, data, lim); racingLine(c, lim); }
  // points of the racing line, its curvature, and the height profile along it
  c.lx = new Float64Array(n); c.lz = new Float64Array(n); c.y = new Float64Array(n); c.k = new Float64Array(n); c.mu = new Float64Array(n); c.roll = new Float64Array(n);
  for (let i = 0; i < n; i++) { c.lx[i] = pts[i][0] + nx[i] * c.off[i]; c.lz[i] = pts[i][1] + nz[i] * c.off[i]; c.y[i] = data.ground(c.lx[i], c.lz[i]); const f = data.surface(c.lx[i], c.lz[i]); c.mu[i] = f.mu; c.roll[i] = f.roll || 0; }
  const kr = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const a = ix(i - 2), b = ix(i + 2), x1 = c.lx[i] - c.lx[a], z1 = c.lz[i] - c.lz[a], x2 = c.lx[b] - c.lx[i], z2 = c.lz[b] - c.lz[i], l1 = hyp(x1, z1), l2 = hyp(x2, z2);
    kr[i] = l1 && l2 ? wrap(Math.atan2(z2, x2) - Math.atan2(z1, x1)) * 2 / (l1 + l2) : 0;        // positive: bends right
  }
  for (let i = 0; i < n; i++) c.k[i] = (kr[ix(i - 1)] + 2 * kr[i] + kr[ix(i + 1)]) / 4;
  if (drone) dronePath(c, def, data);
  c.bank = new Float64Array(n);                  // sideways slope of the ground, positive: falls to the right
  for (let i = 0; i < n; i++) c.bank[i] = (data.ground(c.lx[i] - nx[i] * 2, c.lz[i] - nz[i] * 2) - data.ground(c.lx[i] + nx[i] * 2, c.lz[i] + nz[i] * 2)) / 4;
  c.at = (i, lat) => [pts[i][0] + nx[i] * lat, pts[i][1] + nz[i] * lat];
  return c;
}

function courseRocks(c, data, lim) {                 // rocks beside the course, stored by station with their sideways position
  const out = Array.from({ length: c.n }, () => []), seen = new Set(), reach = c.hw + 5;
  for (let i = 0; i < c.n; i += 3) for (const r of data.rocks(c.pts[i][0], c.pts[i][1], reach + 6) || []) {
    if ((r.h ?? r.r) <= lim.low) continue;
    const key = r.x.toFixed(2) + ',' + r.z.toFixed(2); if (seen.has(key)) continue; seen.add(key);
    const j = c.near(r.x, r.z, i, 8), lat = (r.x - c.pts[j][0]) * c.nx[j] + (r.z - c.pts[j][1]) * c.nz[j];
    if (Math.abs(lat) < reach) out[j].push({ x: r.x, z: r.z, r: r.r, lat });
  }
  return out;
}

function racingLine(c, lim) {
  const { n, ix, pts, nx, nz, off } = c, m = c.hw - 2.2;
  // 1. least-curvature line inside the course, coarse steps first
  const px = i => pts[i][0] + nx[i] * off[i], pz = i => pts[i][1] + nz[i] * off[i];
  for (const k of [24, 12, 6, 3, 1]) for (let it = 0; it < 60; it++) for (let i = 0; i < n; i++) {
    if (!c.closed && (i < 2 * k || i >= n - 2 * k)) continue;
    const a = ix(i - 2 * k), b = ix(i - k), d = ix(i + k), e = ix(i + 2 * k);
    const tx = (-px(a) + 4 * px(b) + 4 * px(d) - px(e)) / 6 - pts[i][0], tz = (-pz(a) + 4 * pz(b) + 4 * pz(d) - pz(e)) / 6 - pts[i][1];
    off[i] = clamp(off[i] + 0.6 * (tx * nx[i] + tz * nz[i] - off[i]), -m, m);
  }
  // 2. shortest sideways detour around rocks: dynamic programming over stations and lanes
  const step = 0.6, K = Math.floor(m / step), W = 2 * K + 1, need = lim.r + 0.55, cost = [], from = [];
  const pen = Array.from({ length: n }, () => null);
  for (let i = 0; i < n; i++) for (const r of c.rocks[i]) for (let d = -1; d <= 1; d++) {
    const j = ix(i + d), p = pen[j] ||= new Float64Array(W);
    for (let q = 0; q < W; q++) { const gap = Math.abs((q - K) * step - r.lat) - r.r - need; if (gap < 0) p[q] += 60 - 40 * gap; else if (gap < 0.8) p[q] += 2 * (0.8 - gap); }
  }
  if (pen.some(Boolean)) {
    const total = c.closed ? n * 2 : n;          // twice round a loop so both ends agree
    let prev = new Float64Array(W); 
    for (let t = 0; t < total; t++) {
      const i = ix(t), cur = new Float64Array(W), fr = new Int16Array(W);
      for (let q = 0; q < W; q++) {
        let b = 1e18, bi = q; for (let e = -2; e <= 2; e++) { const o = q + e; if (o < 0 || o >= W) continue; const v = prev[o] + e * e * 1.2 + Math.abs(e) * 0.1; if (v < b) { b = v; bi = o; } }
        cur[q] = b + (pen[i] ? pen[i][q] : 0) + 0.03 * ((q - K) * step - off[i]) ** 2; fr[q] = bi;
      }
      from.push(fr); prev = cur;
    }
    let q = 0; for (let e = 1; e < W; e++) if (prev[e] < prev[q]) q = e;
    const o2 = new Float64Array(n);
    for (let t = total - 1; t >= 0; t--) { if (t >= total - n || !c.closed) o2[ix(t)] = (q - K) * step; q = from[t][q]; }
    if (c.closed) { /* second pass already covers every station once */ }
    // 3. smooth the detours, but never back into a rock
    for (let it = 0; it < 40; it++) for (let i = 0; i < n; i++) {
      const a = o2[ix(i - 2)], b = o2[ix(i - 1)], d = o2[ix(i + 1)], e = o2[ix(i + 2)], v = clamp(o2[i] + 0.5 * ((-a + 4 * b + 4 * d - e) / 6 - o2[i]), -m, m);
      if (pen[i]) { const f = clamp((v + K * step) / step, 0, W - 1), g = clamp((o2[i] + K * step) / step, 0, W - 1); if (pen[i][Math.round(f)] > pen[i][Math.round(g)] + 0.5) continue; }
      o2[i] = v;
    }
    off.set(o2);
  }
}

function dronePath(c, def, data) {              // height of the flight line: a set height above ground, smooth, always clear of rising ground
  const { n, ix, y } = c, agl = def.agl || 6, h = new Float64Array(n);
  for (let i = 0; i < n; i++) { let m = -1e9; for (let k = -3; k <= 3; k++) { const j = ix(i + k); m = Math.max(m, data.ground(c.lx[j], c.lz[j])); } h[i] = m + agl + (def.wave || 0) * Math.sin(i * c.ds / 55); }
  const f = h.slice();
  for (let it = 0; it < 60; it++) for (let i = 0; i < n; i++) { const v = (f[ix(i - 1)] + f[ix(i + 1)]) / 2; f[i] = Math.max(v * 0.5 + f[i] * 0.5, h[i] - agl * 0.3); }
  for (let i = 0; i < n; i++) y[i] = f[i];
}

// ---------- speed plan ----------
function speedPlan(c, kind, env, b) {           // b: { pace, brave, brk } 0..1 style numbers
  const { n, ix, ds, k, y, mu } = c, g = env.g, v = new Float64Array(n), lim = LIMITS[kind];
  if (kind === 'drone') {
    const a = g * Math.tan(tiltOf(env)), top = Math.min(10, droneTop(env)) * (0.62 + 0.38 * b.pace);
    for (let i = 0; i < n; i++) {
      const lat = Math.sqrt(0.45 * b.brk * a / Math.max(Math.abs(k[i]), 1e-4)), gr = Math.abs(y[ix(i + 1)] - y[ix(i - 1)]) / (2 * ds);
      v[i] = Math.min(top, lat, 2.2 / Math.max(gr, 1e-3));
    }
    for (let t = c.closed ? 2 * n : n - 1; t-- > 0;) { const i = ix(t), j = ix(t + 1); v[i] = Math.min(v[i], Math.sqrt(v[j] ** 2 + 2 * 0.35 * a * b.brk * ds)); }
    return v;
  }
  for (let i = 0; i < n; i++) {
    if (b.gap && i * ds > b.gap[0] && i * ds < b.gap[1]) { v[i] = lim.top; continue; }      // a crack to fly over: its floor must not slow the run-up
    const usable = Math.max(0.12 * mu[i], Math.min(mu[i] * lim.lat, lim.tip * 0.8) * b.brk + 0.9 * c.bank[i] * Math.sign(k[i]));
    let s = Math.min(lim.top * b.pace, Math.sqrt(usable * g / Math.max(Math.abs(k[i]), 1e-4)));
    for (let q = 0; q < 14 && s > 2.5; q++) { if (landing(c, i, s, g) <= (b.land || lim.land) * b.brave) break; s *= 0.92; }
    v[i] = s;
  }
  for (let t = c.closed ? 2 * n : n - 1; t-- > 0;) {
    const i = ix(t), j = ix(t + 1), gr = (y[j] - y[i]) / ds, kv = (y[ix(i + 2)] - 2 * y[i] + y[ix(i - 2)]) / (4 * ds * ds);
    const press = clamp(1 + v[j] ** 2 * kv / g, 0.1, 1), m = mu[i] * lim.brk * b.brk, side = clamp(v[j] ** 2 * Math.abs(k[i]) / (mu[i] * g), 0, 0.9);
    const a = Math.max(0.25 * m * g * press, m * g * press * Math.sqrt(1 - side * side) + 0.9 * g * gr / Math.sqrt(1 + gr * gr));
    v[i] = Math.min(v[i], Math.sqrt(v[j] ** 2 + 2 * a * ds));
  }
  return v;
}
function landing(c, i, v, g) {                  // fly off the line at station i with speed v: speed into the ground at touchdown (0 if it never leaves)
  const { ix, y, ds, k } = c, h0 = y[i], gr = clamp((h0 - y[ix(i - 2)]) / (2 * ds), -1, 1), c0 = 1 / Math.sqrt(1 + gr * gr), vx = v * c0, vy = v * gr * c0;
  let high = 0, bend = 0;
  for (let j = 1; j < 60; j++) {
    const t = j * ds / vx, h = h0 + vy * t - 0.5 * g * t * t, q = ix(i + j), gap = h - y[q]; high = Math.max(high, gap); bend += k[q] * ds;
    if (gap <= 0) {
      if (high < 0.12) return 0;
      const s = (y[q] - y[ix(i + j - 1)]) / ds, into = (vx * s - (vy - g * t)) / Math.sqrt(1 + s * s);
      return into + Math.abs(bend) * (v * 0.5 + HANDS.drift * j * ds) + HANDS.air * Math.max(0, t - 0.6);    // worse when the course bends meanwhile, or when nothing can be steered for long
    }
    if (!c.closed && i + j >= c.n - 1) return 0;
  }
  return 99;
}
function droneTop(env) {                        // level speed where air drag equals the push from full tilt
  const m = 1.8, CdA = 0.05, a = env.g * Math.tan(tiltOf(env)) * m * 0.9;
  return Math.max(1.5, Math.sqrt(a / (0.5 * env.rho * CdA + 1e-6)));
}

// ---------- NPC driver ----------
// skill 0..1 sets how close to the limit the plan is, how steady the hands are and how fast it reacts. style: line, brave, push.
function makeDriver(ev, unit, skill, style, seed) {
  const v = unit.vehicle, c = ev.course, kind = v.kind, lim = LIMITS[kind], env = ev.env, rng = G.rng(seed);
  const form = 1 + (rng() - 0.5) * 0.05;          // good and bad days, from the race seed
  const p = { pace: (0.62 + 0.38 * skill) * form, brave: clamp(0.55 + 0.45 * skill + (style.brave || 0) * 0.15, 0.4, 1.15), brk: clamp((0.5 + 0.5 * skill) * form + (style.push || 0) * 0.04, 0.4, 1.02) };
  if (ev.def.kind === 'jump' || ev.def.land) p.land = ev.def.land || 6; if (ev.def.gap) p.gap = ev.def.gap;         // a jump event is about flying: accept a harder landing
  const plan = speedPlan(c, kind, env, p), wob = (1 - skill) * 1.3;
  const d = { skill, plan, recoveries: 0, stuckTime: 0, worstStuck: 0, crashes: 0, input: null };
  let off = 0, drift = 0, aim = 0, crawl = 0, ax = 0, az = 0, still = 0, back = 0, backs = 0, down = 0, side = 1, lastS = 0, acc = 0, lastDelta = 0, was = v.state;
  const slowG = clamp(Math.sqrt(3.7 / env.g), 1, 1.7), inp = { gas: 0, brake: 0, steer: 0, handbrake: false, lean: 0 };
  d.input = inp;
  const pick = (i, sp, lat) => {                // choose a lane near the racing line: clear of rocks and of other vehicles
    const far = Math.max(12, sp * 1.7 * slowG), m = Math.ceil(far / c.ds); let best = 1e18, bo = 0, slow = 1e9;
    for (let q = -7; q <= 7; q++) {
      const o = q * 0.9 + drift; let cost = 0.22 * Math.abs(q * 0.9) ** 1.5 + 0.25 * Math.abs(o - off), cap = 1e9;
      for (let e = 0; e <= m; e++) {
        const j = c.ix(i + e), f = clamp(e * c.ds / Math.max(8, sp * 0.8 * slowG * slowG), 0, 1), path = lat + (c.off[j] + o - lat) * f;
        if (e === m >> 1 && Math.abs(path) > c.hw - 1) cost += 6 * (Math.abs(path) - c.hw + 1);
        for (const r of c.rocks[j]) { const gap = Math.abs(path - r.lat) - r.r - lim.r - 0.2;
          if (gap < 0) { cost += (30 - 12 * gap) * (1.3 - e / m); if (gap < -0.1) cap = Math.min(cap, Math.max(2, Math.sqrt(2 * 0.45 * c.mu[j] * env.g * Math.max(0, e * c.ds - 2)))); } else if (gap < 0.7) cost += 2 * (0.7 - gap); }
      }
      for (const u of ev.units) {
        if (u === unit) continue; const w = u.vehicle, dx = w.x - v.x, dz = w.z - v.z; if (dx * dx + dz * dz > 1600) continue;
        const ahead = u.s - unit.s, gap2 = Math.abs(u.lat - (c.off[i] + o)) - (w.radius || 1) - lim.r - 0.35 + (style.push || 0) * 0.2;
        const close = sp - u.along;
        if (ahead > 0 && ahead < 6 + Math.max(0, close) * 2.2 && gap2 < 0) { cost += 5 * (1 - gap2); cap = Math.min(cap, Math.max(0, u.along) + 0.7 * (ahead - 2 - lim.r * 2)); }
        else if (ahead > -4 && ahead <= 0 && gap2 < 0 && Math.abs(o - off) > 0.4) cost += 5;
      }
      if (cost < best) { best = cost; bo = o; slow = cap; }
    }
    d.cap = slow; return bo;
  };
  const upright = () => { const q = v.q; return q ? 1 - 2 * (q[0] * q[0] + q[2] * q[2]) : 1; };
  d.drive = (dt, stop) => {
    acc += dt; if (acc < 1 / AI_HZ - 1e-9) return inp; const h = acc; acc = 0;
    const i = unit.i, sp = v.speed ?? hyp(v.vx, v.vz), up = upright();
    if (v.state === 'crashed' && was !== 'crashed') d.crashes++; was = v.state;
    drift += (-drift * 0.35) * h + wob * Math.sqrt(h) * (rng() - 0.5) * 2.2;
    // upside down or broken: wait a moment, then use the same recover() the player has
    if (v.state === 'crashed' || up < 0.35) { down += h; inp.gas = inp.brake = inp.steer = 0; if (down > 1.6) { v.recover(); d.recoveries++; down = 0; still = 0; back = 0; } return inp; }
    if (v.health && v.health.susp.some(s => s <= 0)) { inp.gas = 0; inp.brake = sp > 2 ? .7 : 0; inp.steer *= .9; if (sp < 3 && (down += h) > 1) { v.recover(); d.recoveries++; down = 0; still = 0; back = 0; } return inp; }   // a wheel is gone: stop and repair, like the player
    down = 0;
    if (ev.state === 'countdown') return inp;
    const cy = -Math.sin(v.yaw), cz = -Math.cos(v.yaw), fwd = v.vx * cy + v.vz * cz, moving = unit.s - lastS;
    if (stop) { inp.gas = 0; inp.brake = fwd > 0.6 ? 0.5 : 0; inp.handbrake = fwd <= 0.6; inp.steer *= 0.9; if (c.closed) steer(i, fwd, h); inp.gas = 0; return inp; }
    inp.handbrake = false;
    // stuck: back out, turning the other way each time
    const far = hyp(v.x - ax, v.z - az); if (back <= 0 && far > 0.35) { ax = v.x; az = v.z; still = Math.max(0, still - 0.4); }   // creeping away in low gravity is not being stuck
    if (sp < 0.8 && back <= 0 && !v.airborne) { still += h; d.stuckTime += h; d.worstStuck = Math.max(d.worstStuck, d.stuckTime); } else { still = Math.max(0, still - h * 2); if (sp > 1.5 && Math.abs(moving) > 5) { d.stuckTime = 0; lastS = unit.s; if (moving > 12) backs = 0; } }
    if (still > 1.2 * slowG) { still = 0; ax = v.x; az = v.z; back = (1.3 + 0.6 * Math.min(backs, 6)) * slowG * slowG; backs++; d.recoveries++; side = backs % 2 ? -Math.sign(aim || 1) : -side; }
    if (back > 0) {
      back -= h; if (far > 2.5 + backs) back = Math.min(back, 0); inp.gas = 0; inp.brake = 1; inp.steer = side * 0.8; inp.lean = 0;
      if (backs > 3 && back < 0.4) { inp.brake = 0; inp.gas = 1; }
      if (back <= 0) { off = -side * Math.min(3, 1 + backs); }
      return inp;
    }
    // missed gate: go back to the line before it
    const miss = unit.missed;
    const want = pick(i, sp, unit.lat); off += clamp(want - off, -3.2 * h, 3.2 * h);
    const share = steer(i, fwd, h, miss);         // share of the grip the steering is using
    // speed: the plan a moment ahead, less when far off the line
    const t = c.ix(i + Math.round(Math.max(0, fwd) * (0.12 + 0.22 * (1 - skill)) / c.ds)); let vt = Math.min(plan[i], plan[t], d.cap ?? 1e9);
    const lost = Math.abs(unit.lat - c.off[i] - off) - 1.5; if (lost > 0) vt = Math.min(vt, Math.max(Math.min(8, d.tight), plan[i] * (1 - 0.09 * lost)));
    if (miss) vt = Math.min(vt, unit.behind ? 6 : 8);
    vt = Math.min(vt, d.tight);
    const e = vt - fwd, grip = c.mu[i] * env.g * Math.sqrt(Math.max(0.12, 1 - share * share)), slope = (c.y[c.ix(i + 1)] - c.y[c.ix(i - 1)]) / (2 * c.ds) * env.g;
    if (v.airborne) { inp.gas = 0.1; inp.brake = 0; }
    else {
      const want = e * (1.1 + 0.8 * skill) + slope + env.g * c.roll[i];
      if (want >= 0) { inp.brake = 0; let gas = clamp(Math.min(want, share > 0.4 ? grip * (0.7 + 0.3 * skill) : 99) / Math.min(lim.push, lim.power / Math.max(fwd, 1)), 0, 1); crawl = fwd < 2 && e > 1 ? crawl + h : 0; if (fwd < 3 && e > 1) gas = Math.max(gas, Math.min(clamp(1.6 * c.mu[i] * env.g / lim.push, 0.4, 1), 0.4 + 0.5 * crawl)); inp.gas += clamp(gas - inp.gas, -8 * h, 5 * h); }
      else { inp.gas = 0; inp.brake = fwd > 0.8 && e < -0.3 ? clamp(Math.min(-want, grip * 0.9) / 12.3, 0, 1) : 0; }
    }
    if (d.slide > 0) { inp.gas *= 1 - 0.8 * d.slide; if (lost > 3 && fwd > 5) inp.brake = 1; else inp.brake *= 1 - 0.8 * d.slide; }
    // lean forward on climbs, back on descents; in flight the gyro unit levels the vehicle
    const gA = c.y[c.ix(i + 3)] - c.y[i], slopeA = Math.atan2(gA, 3 * c.ds);
    inp.lean = v.airborne ? 0 : clamp(slopeA * 1.5, -1, 1);
    return inp;
  };
  function steer(i, fwd, h, miss) {               // returns the share of tyre grip the turn needs, 0..1
    const s = Math.max(fwd, 0), aMax = 0.85 * c.mu[i] * env.g; let ay, o = off;     // ay: wanted sideways acceleration, left is positive
    const hx = c.lx[c.ix(i + 1)] - c.lx[c.ix(i - 1)], hz = c.lz[c.ix(i + 1)] - c.lz[c.ix(i - 1)], hl = hyp(hx, hz) || 1, tx = hx / hl, tz = hz / hl;   // line direction
    const ex = v.x - c.lx[i] - c.nx[i] * o, ez = v.z - c.lz[i] - c.nz[i] * o, err = ex * -tz + ez * tx, slide = v.vx * -tz + v.vz * tx, face = -Math.sin(v.yaw) * tx - Math.cos(v.yaw) * tz;
    aim = err; d.tight = 99;
    if (!miss && s > 3.5 && Math.abs(err) < 7 && face > 0.6) {     // hold the line: its own bend a moment ahead, plus a damped spring toward it
      const p = s * HANDS.look / c.ds, a = Math.floor(p), k = c.k[c.ix(i + a)] * (1 - p + a) + c.k[c.ix(i + a + 1)] * (p - a);
      const w = clamp(Math.sqrt(aMax / HANDS.soft), 0.4, 2.2) * (0.75 + 0.25 * skill), pull = clamp(w * w * err, -0.6 * aMax, 0.6 * aMax);
      ay = -k * s * s + pull + HANDS.damp * w * slide + 0.8 * env.g * c.bank[i];
    } else {                                        // far off, slow or turned around: drive toward a point on the course
      const L = clamp(3 + s * 1.1, 4.5, 20) + Math.max(0, Math.abs(err) - 6) * 0.6; let j = c.ix(i + Math.max(1, Math.round(L / c.ds)));
      if (miss) { const gi = ev.gates[unit.next].i, b = c.ix(gi - 6); o = 0; if (unit.behind) j = gi; else { j = b; if (hyp(c.lx[b] - v.x, c.lz[b] - v.z) < 7) unit.behind = true; } }
      const qx = c.lx[j] + c.nx[j] * o - v.x, qz = c.lz[j] + c.nz[j] * o - v.z, al = wrap(Math.atan2(-qx, -qz) - v.yaw); const R = Math.abs(al) > 1.4 ? 3.5 : hyp(qx, qz) / (2 * Math.abs(Math.sin(al)) + 0.01); d.tight = Math.max(1.8, Math.sqrt(0.5 * c.mu[i] * env.g * R));   // slow enough to make the turn
      const cur = Math.abs(al) > 1.5 ? Math.sign(al) * 0.35 : 2 * Math.sin(al) / Math.max(hyp(qx, qz), 2); ay = cur * Math.max(s, 2.5) ** 2;
    }
    ay = clamp(ay, -aMax, aMax); const vv = Math.max(s, 2.5), rate = v.oy ?? wrap(v.yaw - lastDelta) / h; lastDelta = v.yaw;
    // steering input is close to a share of the tightest turn: grip limit at speed, steering lock when slow
    const most = Math.min(c.mu[i] * env.g, vv * vv * Math.tan(lim.lock) / lim.base), f = ay / most;
    // sliding: stop chasing the line, let the vehicle's own counter-steer work and only calm the spin
    const slip = s > 3 ? Math.atan2(v.vx * Math.cos(v.yaw) - v.vz * Math.sin(v.yaw), s) : 0, z = clamp((Math.abs(slip) - 0.08) / 0.12, 0, 1); d.slide = z;
    const line = -(f + 0.35 * f * f * Math.sign(f) + (s > 2 ? HANDS.turn * (ay - rate * vv) / most : 0)), calm = clamp(HANDS.calm * rate * vv / most, -0.6, 0.6);
    const most1 = s < 1.5 && crawl > 0.6 ? 0.5 : 1, cmd = v.airborne ? 0 : clamp(line * (1 - z) + calm * z, -most1, most1);     // barely moving: full lock only digs the wheels in
    inp.steer += clamp(cmd - inp.steer, -(5 + 4 * skill) * h, (5 + 4 * skill) * h);
    return Math.abs(ay) / (c.mu[i] * env.g);
  }
  return d;
}

// ---------- NPC pilot ----------
function makePilot(ev, unit, skill, style, seed) {
  const v = unit.vehicle, c = ev.course, env = ev.env, rng = G.rng(seed), aMax = env.g * Math.tan(tiltOf(env)), vTop = 10;
  const plan = c && speedPlan(c, 'drone', env, { pace: skill * (1 + (rng() - 0.5) * 0.06), brave: 1, brk: 0.55 + 0.45 * skill });
  const ang = rng() * 6.283, miss = (1 - skill) * 2.6;             // a weak pilot aims a little off the middle
  const d = { skill, plan, recoveries: 0, crashes: 0, stuckTime: 0, worstStuck: 0, input: { fwd: 0, right: 0, up: 0, turn: 0, manual: false } }, inp = d.input;
  let acc = 0, down = 0, wx = 0, wy = 0, was = v.state, park = false;
  const push = (vx, vz, vy) => {                // world velocity wish -> sticks
    const f = [-Math.sin(v.yaw), -Math.cos(v.yaw)], r = [Math.cos(v.yaw), -Math.sin(v.yaw)];
    inp.fwd = clamp((vx * f[0] + vz * f[1]) / vTop, -1, 1); inp.right = clamp((vx * r[0] + vz * r[1]) / vTop, -1, 1); inp.up = clamp(vy / 3, -1, 1);
  };
  const face = (x, z) => { inp.turn = clamp(-wrap(Math.atan2(-x, -z) - v.yaw) * 1.6, -1, 1); };
  d.drive = (dt, stop) => {
    acc += dt; if (acc < 1 / AI_HZ - 1e-9) return inp; const h = acc; acc = 0;
    if (v.state === 'crashed' && was !== 'crashed') d.crashes++; was = v.state;
    if (v.state === 'crashed') { down += h; d.stuckTime += h; d.worstStuck = Math.max(d.worstStuck, d.stuckTime); if (down > 2) { v.recover(); d.recoveries++; down = 0; } Object.assign(inp, { fwd: 0, right: 0, up: 0, turn: 0 }); return inp; }
    down = 0; d.stuckTime = 0; const agl = v.y - ev.data.ground(v.x, v.z), sp = hyp(v.vx, v.vz);
    wx += -wx * 0.5 * h + (1 - skill) * 1.6 * Math.sqrt(h) * (rng() - 0.5) * 2; wy += -wy * 0.5 * h + (1 - skill) * 1.0 * Math.sqrt(h) * (rng() - 0.5) * 2;
    if (ev.def.kind === 'land' || ev.def.kind === 'deliver') {
      const g = ev.gates[Math.min(unit.next, ev.gates.length - 1)];
      if (unit.landHold > 0 && !v.airborne) { Object.assign(inp, { fwd: 0, right: 0, up: 0, turn: 0 }); park = false; return inp; }
      const tx = g.x + Math.cos(ang) * miss - v.x, tz = g.z + Math.sin(ang) * miss - v.z, dist = hyp(tx, tz);
      if (dist < (ev.def.kind === 'deliver' ? 1.2 : 0.35) + miss * 0.5 && sp < 0.7) park = true; else if (dist > 2.5 + miss) park = false;
      let top = -1e9; for (let q = 0; q <= 8; q++) { const f = Math.min(1, q * 6 / Math.max(dist, 1)); top = Math.max(top, ev.data.ground(v.x + tx * f, v.z + tz * f)); }
      const cruise = top + (dist < 12 ? 5 : 9), sq = Math.min(Math.sqrt(2 * 0.22 * aMax * (0.4 + 0.6 * skill) * dist), dist * 0.5, Math.min(vTop, droneTop(env)) * (0.6 + 0.4 * skill));
      const k = agl < 3 && !park ? Math.min(1, agl / 3) : 1; push(tx / Math.max(dist, .01) * sq * k, tz / Math.max(dist, .01) * sq * k, park ? -(0.6 + 1.6 * skill) : clamp((cruise - v.y) * 0.9, -2.4, 3));
      if (dist > 8) face(tx, tz); else inp.turn = 0;
      return inp;
    }
    if (stop) { push(0, 0, agl > 1.5 ? 0 : 0.6); inp.turn = 0; return inp; }
    let i = unit.i, L = clamp(3 + sp * 0.75, 4, 12), j = c.ix(i + Math.max(1, Math.round(L / c.ds)));
    if (unit.missed) { const gi = ev.gates[unit.next].i, b = c.ix(gi - 5); if (unit.behind) j = gi; else { j = b; if (hyp(c.lx[b] - v.x, c.lz[b] - v.z) < 4) unit.behind = true; } }
    let ox = wx, oy = wy;
    for (const u of ev.units) if (u !== unit) { const dx = v.x - u.vehicle.x, dz = v.z - u.vehicle.z, dy = v.y - u.vehicle.y, q = hyp(dx, dz, dy); if (q < 5 && q > 0.01) { const w = (5 - q) * 0.45, lat = dx * c.nx[i] + dz * c.nz[i]; ox += Math.sign(lat || 1) * w; oy += Math.sign(dy || 1) * w * 0.4; } }
    ox = clamp(ox, -c.hw * 0.62, c.hw * 0.62); oy = clamp(oy, -1.2, 1.4);
    const tx = c.lx[j] + c.nx[j] * ox - v.x, tz = c.lz[j] + c.nz[j] * ox - v.z, dist = Math.max(hyp(tx, tz), 0.5), want = unit.missed ? Math.min(4, plan[i]) : Math.min(plan[i], plan[c.ix(i + 1)]);
    const yT = c.y[i] + (c.y[j] - c.y[i]) * 0.5 + oy, gr = (c.y[j] - c.y[i]) / Math.max(L, 1), low = agl < 2 ? 0.35 : 1;
    let vx = tx / dist * want, vz = tz / dist * want;
    // steer out sideways drift faster than the autopilot would by itself
    const ax = c.nx[i], az = c.nz[i], side = v.vx * ax + v.vz * az, wish = vx * ax + vz * az; vx += ax * (wish - side) * 0.7; vz += az * (wish - side) * 0.7;
    push(vx * low, vz * low, sp * gr * 0.9 + (yT - v.y) * 1.3); face(tx, tz);
    return inp;
  };
  return d;
}

// ---------- event ----------
G.makeEvent = (def, opts = {}) => {
  const data = opts.data, seed = opts.seed ?? 1, W = (G.WORLDS || {})[def.world] || {}, env = opts.env || { g: W.g, rho: W.rho, a: W.a, wind: W.wind };
  const free = def.kind === 'free', pads = def.kind === 'land' || def.kind === 'deliver', isRace = def.kind === 'race' || def.kind === 'dronerace', drone = def.vehicle === 'drone';
  const ev = { def, data, env, state: 'countdown', clock: 0, total: 0, countdown: 3, next: 0, lap: 1, laps: def.laps || 1, place: 1, wrongWay: false, message: '', result: null, gates: [], line: [], jump: { best: 0, now: 0, count: 0 }, course: null, units: [] };
  const c = ev.course = free || pads ? null : makeCourse(def, data), laps = ev.laps;

  // gates
  if (c) {
    const mk = (s, kind) => { const i = c.ix(Math.round(s / c.ds)); return { i, s: i * c.ds, x: c.pts[i][0], z: c.pts[i][1], y: drone ? c.y[i] : data.ground(c.pts[i][0], c.pts[i][1]), yaw: c.yawC[i], width: c.hw * 2, kind }; };
    const s0 = c.closed ? 0 : def.startS || 24, end = c.closed ? c.L : c.L - (def.runout || 40);
    if (def.kind === 'jump') ev.gates = [mk(s0, 'start'), mk(def.rampS, 'ramp'), mk(end, 'finish')];
    else {
      const m = def.gates || Math.max(3, Math.round((end - s0) / (drone ? 60 : 95)));
      ev.gates.push(mk(s0, 'start')); if (def.gateAt) for (const s of def.gateAt) ev.gates.push(mk(s, 'gate')); else for (let q = 1; q < m; q++) ev.gates.push(mk(s0 + (end - s0) * q / m, 'gate')); if (!c.closed) ev.gates.push(mk(end, 'finish'));
    }
    for (let i = 0; i < c.n; i += 2) ev.line.push([c.lx[i], c.lz[i]]); if (c.closed) ev.line.push([c.lx[0], c.lz[0]]);
  } else if (pads) {
    const p = def.points; ev.gates = p.map((q, i) => { const o = p[Math.max(0, i - 1)], e = i ? q : p[1]; return { x: q[0], z: q[1], y: data.ground(q[0], q[1]), yaw: Math.atan2(-(e[0] - o[0] || 0), -(e[1] - o[1] || -1)), width: (def.padR || 6) * 2, kind: i === 0 ? 'start' : def.kind === 'land' ? 'pad' : i === 1 || (i % 2 && def.loads !== 1) ? 'pickup' : 'drop' }; });
    if (def.kind === 'land') ev.gates[ev.gates.length - 1].kind = 'pad';
    for (let i = 1; i < p.length; i++) for (let q = 0; q <= 10; q++) ev.line.push([p[i - 1][0] + (p[i][0] - p[i - 1][0]) * q / 10, p[i - 1][1] + (p[i][1] - p[i - 1][1]) * q / 10]);
  }
  const G0 = ev.gates.length, need = !c ? Math.max(0, G0 - 1) : c.closed ? G0 * laps : G0 - 1;       // gate passages in a full run

  // vehicles
  const cast = (Array.isArray(def.rivals) ? def.rivals : []).map(r => { const id = Array.isArray(r) ? r[0] : r, D = G.DRIVERS[id]; return { ...D, id, skill: Array.isArray(r) ? r[1] : D.skill }; });
  const slot = Math.min(def.grid ?? 2, cast.length);                // player's place on the starting grid, 0 = front
  const mkUnit = (o, q) => { const vehicle = G.makeVehicle(def.vehicle, { data, env, seed: seed * 31 + q * 7 + 1 }); return { ...o, vehicle, grid: q }; };
  const order = cast.slice(); order.splice(slot, 0, null);
  const online = !!opts.players;
  ev.units = online ? opts.players.map((o, q) => mkUnit({ ...(G.DRIVERS[o.driver] || {}), ...o, skill: o.skill ?? 0.5, player: o.control === 'me', remote: o.control === 'remote' }, q))
    : order.map((o, q) => mkUnit(o || { name: 'You', color: opts.playerColor || '#ffffff', player: true }, q));
  const me = ev.units.find(u => u.player); ev.player = me.vehicle; ev.rivals = ev.units.filter(u => !u.player);
  const all = ev.units.map(u => u.vehicle);
  if (online) for (const u of ev.units) if (u.remote) u.vehicle.remote = true;
  const KEPT = ['cx', 'cy', 'cz', 'vx', 'vy', 'vz', 'ox', 'oy', 'oz', 'state', 'why', 'hit', 'damage', 'impact', 'impacts', 'health'], kept = new Map();
  // Remote vehicles push the local ones and are never moved or damaged here: their own computer does that.
  function collideOnline(dt) {
    const live = ev.units.filter(u => !u.gone && !u.away && !(u.free > 0)).map(u => u.vehicle), near = live; if (near.length < 2 || !G.collide) return;
    for (const v of near) if (v.remote) { const k = kept.get(v) || {}; for (const n of KEPT) k[n] = v[n]; if (v.health) k.health = { ...v.health, susp: [...(v.health.susp || [])] }; kept.set(v, k); }
    G.collide(near, dt); for (const v of near) if (v.remote) { const k = kept.get(v); for (const n of KEPT) if (k[n] !== undefined) v[n] = k[n]; v.pose?.(); }
  }

  function gridSpot(q) {
    if (!c) { const p = def.points?.length ? def.points[0] : def.start || [0, 0], e = def.points && def.points[1]; return [p[0], p[1], e ? Math.atan2(-(e[0] - p[0]), -(e[1] - p[1])) : def.yaw || 0]; }
    const row = drone ? 5 : def.vehicle === 'buggy' ? 7.5 : 5.5, solo = ev.units.length === 1, back = solo ? 6 : 4 + q * row * 0.62;
    const over = online && !c.closed ? Math.max(0, back - ev.gates[0].i * c.ds) : 0;     // a long grid starts before the first point of an open course
    const i = c.ix(ev.gates[0].i - Math.round(back / c.ds)), base = solo ? 0 : (q % 2 ? 1 : -1) * (drone ? 2.8 : 2.4);
    let best = [1e9, 0]; for (let e = 0; e < 20; e++) { const o = base + (e % 2 ? 1 : -1) * Math.ceil(e / 2) * 0.4, [x, z] = c.at(i, o); let k = Math.abs(o - base); const w = drone ? 1.2 : LIMITS[def.vehicle].r + 0.5, f = [c.nz[i], -c.nx[i]];
      for (const r of data.rocks(x + f[0] * 7, z + f[1] * 7, 12) || []) { const dx = r.x - x, dz = r.z - z, a = dx * f[0] + dz * f[1], b = Math.abs(dx * c.nx[i] + dz * c.nz[i]); if ((r.h ?? 1) > 0.1 && a > -3 && a < 18 && b < r.r + w) k += 20 - Math.max(0, a); }   // free lane ahead
      if (k < best[0]) best = [k, o]; }
    const [x, z] = c.at(i, best[1]); return [x - c.nz[i] * over, z + c.nx[i] * over, c.yawC[i]];
  }
  let note = '', noteT = 0, wrongT = 0, offT = 0, finishers = 0, jumpFrom = null, jumpOk = null, landed = null, wasAir = false, told = 0;
  const say = (t, s = 2.5) => { note = t; noteT = s; };

  function restart() {
    Object.assign(ev, { state: free ? 'running' : 'countdown', clock: 0, total: 0, countdown: free ? 0 : 3, next: Math.min(1, Math.max(0, G0 - 1)), lap: 1, place: 1, wrongWay: false, message: '', result: null, jump: { best: 0, now: 0, count: 0 } });
    note = ''; noteT = wrongT = offT = finishers = told = 0; jumpFrom = landed = jumpOk = null; wasAir = false; auto = {};
    ev.units.forEach((u, q) => {
      const [x, z, yaw] = gridSpot(u.grid); u.vehicle.reset(x, z, yaw);
      Object.assign(u, { free: 0, jamT: 0, late: 0, passed: 0, next: Math.min(1, Math.max(0, G0 - 1)), lap: 1, place: u.grid + 1, finished: false, time: 0, progress: 0, missed: false, behind: false, landHold: 0, flew: 0, i: 0, s: 0, lat: 0, along: 0, px: x, py: u.vehicle.y, pz: z, lapTimes: [], lapStart: 0 });
      if (c) { u.i = c.near(x, z, 0, 0); u.s = u.i * c.ds; if (c.closed && u.s > c.L / 2) u.s -= c.L; locate(u); u.s0 = u.s; }
      if (!u.player && !u.remote) u.ai = (drone ? makePilot : makeDriver)(ev, u, u.skill, u, seed * 101 + q * 13);
    });
    ev.wrongWay = false; rank();
  }
  function locate(u) {
    const v = u.vehicle, old = u.i; let i = c.near(v.x, v.z, old, 14);
    const far = hyp(c.pts[i][0] - v.x, c.pts[i][1] - v.z);
    if (far > 45) { const j = c.near(v.x, v.z, 0, 0); if (hyp(c.pts[j][0] - v.x, c.pts[j][1] - v.z) < far - 10) i = j; }
    let di = i - old; if (c.closed) di = (di % c.n + c.n * 1.5) % c.n - c.n / 2; u.i = i; u.s += Math.round(di) * c.ds;
    u.lat = (v.x - c.pts[i][0]) * c.nx[i] + (v.z - c.pts[i][1]) * c.nz[i];
    u.along = v.vx * c.nz[i] - v.vz * c.nx[i];                     // speed along the course; travel direction = (nz, -nx)
  }
  const gateS = k => c.closed ? Math.floor(k / G0) * c.L + ev.gates[k % G0].s : ev.gates[Math.min(k, G0 - 1)].s;   // distance of the k-th passage
  function gate(u) {
    const v = u.vehicle, g = ev.gates[u.next], fx = -Math.sin(g.yaw), fz = -Math.cos(g.yaw);
    const a = (u.px - g.x) * fx + (u.pz - g.z) * fz, b = (v.x - g.x) * fx + (v.z - g.z) * fz;
    if (a <= 0 && b > 0 && b - a < 20) {
      const f = a / (a - b), x = u.px + (v.x - u.px) * f - g.x, z = u.pz + (v.z - u.pz) * f - g.z, y = u.py + (v.y - u.py) * f - g.y, side = Math.abs(x * -fz + z * fx), R = g.width / 2;
      if (drone ? hyp(side, y + 0.3) < R * 1.1 : side < R + 0.5) { pass(u); return; }
      if (side < 60) { u.missed = true; u.behind = false; }
    }
    if (!u.missed && u.s > gateS(u.passed + 1) + 18) { u.missed = true; u.behind = false; }
  }
  function pass(u) {
    u.passed++; u.missed = u.behind = false; const lap = c && c.closed ? Math.floor(u.passed / G0) + 1 : 1;
    if (lap > u.lap) { u.lapTimes.push(ev.clock - u.lapStart); u.lapStart = ev.clock; if (u.player && lap <= laps) say(lap === laps ? 'Last lap.' : `Lap ${lap} of ${laps}.`); }
    if (u.passed >= need) { finish(u); return; }
    u.lap = lap; u.next = c && c.closed ? (u.passed + 1) % G0 : u.passed + 1;
  }
  function finish(u) { u.finished = true; u.time = ev.total; u.lap = laps; u.passed = need; u.place = ++finishers; if (u.player) done(); }

  function progressOf(u) { if (!c) return u.passed; return clamp(u.s - gateS(0), u.s0 - gateS(0), gateS(Math.min(u.passed + 1, need)) - gateS(0)); }
  function rank() {
    const run = ev.units.filter(u => !u.finished);
    for (const u of run) u.progress = progressOf(u);
    run.sort((a, b) => b.progress - a.progress || a.grid - b.grid).forEach((u, q) => u.place = finishers + q + 1);
    if (online) ev.units.slice().sort((a, b) => !!a.gone - !!b.gone || b.finished - a.finished || (a.finished ? a.time - b.time : b.progress - a.progress) || a.grid - b.grid).forEach((u, q) => u.place = q + 1);
    if (!ev.result || online) ev.place = me.place; ev.lap = me.lap; ev.next = me.next;
  }
  const total = () => c ? gateS(need) - gateS(0) : need;
  function project(u) {                          // expected finish of a rival still driving: its own pace so far over what is left
    if (u.finished) return u.time; if (!u.ai) return null;
    // time the driver planned for the rest of the course, scaled by how its run compares with that plan so far
    const T = u.ai.eta ||= (() => { const t = [0]; for (let i = 0; i < c.n; i++) t.push(t[i] + c.ds / Math.max(u.ai.plan[i], 0.5)); return t; })();
    const at = s => { const q = s / c.ds, k = Math.floor(q / c.n), i = q - k * c.n, j = Math.min(Math.floor(i), c.n - 1); return (c.closed ? k * T[c.n] : 0) + T[j] + (T[j + 1] - T[j]) * (i - j); };
    const now = at(u.progress + gateS(0)), end = at(gateS(need)), start = at(u.s0);
    return ev.clock + Math.max(end - now, 0) * clamp((ev.clock - 3) / Math.max(now - start, 1), 0.9, 1.5);
  }
  function done(fail) {
    const r = { medal: null, value: null, place: 1, time: ev.clock, table: [], why: fail || '' };
    const rows = ev.units.map(u => ({ name: u.name, color: u.color, player: !!u.player, time: u.player && fail ? null : u.finished || !u.player ? project(u) : ev.clock, projected: !u.finished && !u.player, bestLap: u.lapTimes.length ? Math.min(...u.lapTimes) : null }));
    if (def.kind === 'jump' || def.kind === 'land') { for (const w of rows) if (w.player) w.value = landed; r.value = landed; }
    rows.sort((a, b) => (a.time ?? 1e9) - (b.time ?? 1e9)); rows.forEach((w, q) => { w.place = q + 1; });
    r.place = rows.find(w => w.player).place; r.table = rows;
    if (isRace) r.value = fail ? null : r.place; else if (def.unit === 's') r.value = fail ? null : ev.clock;
    r.medal = fail || r.value == null ? null : G.medalFor(def, r.value);
    ev.place = r.place; ev.result = r; ev.state = 'done'; ev.wrongWay = false;
    say(fail || (online ? 'You finished.' : r.medal ? `${r.medal[0].toUpperCase() + r.medal.slice(1)} medal.` : 'Finished. No medal this time.'), 6);
  }

  function padStep(dt) {
    const u = me, v = u.vehicle, g = ev.gates[u.next];
    if (v.state === 'crashed') { u.flew = 0; u.landHold = 0; return; }
    if (v.airborne) { u.flew += dt; u.landHold = 0; return; }
    if (u.flew < 1.5) return;
    const d = hyp(v.x - g.x, v.z - g.z);
    if (d <= g.width / 2) {
      u.landHold += dt; if (u.landHold > 1) {
        landed = d; u.flew = 0; u.landHold = 0; const kind = g.kind; u.passed++;
        if (u.passed >= need) { u.finished = true; u.time = ev.clock; finishers = 1; u.place = 1; done(); return; }
        u.next = u.passed + 1; say(kind === 'pickup' ? 'Parcel loaded. Fly it to the next ring.' : 'Delivered. Fly to the next ring.', 4);
      }
    } else if (told <= 0) { say(`You are ${Math.round(d)} m from the middle of the ring. Take off and land inside it.`, 4); told = 5; }
  }
  function jumpStep(dt) {
    const v = me.vehicle, up = v.q ? 1 - 2 * (v.q[0] ** 2 + v.q[2] ** 2) : 1;
    const kept = def.land && jumpOk && jumpOk.d >= def.medals.bronze * 0.6;       // in very low gravity a landing bounces: the small hops after it do not wipe out the big jump
    if (v.airborne && !wasAir) { jumpFrom = [v.x, v.z]; if (!kept) jumpOk = null; }
    if (v.airborne && jumpFrom) ev.jump.now = hyp(v.x - jumpFrom[0], v.z - jumpFrom[1]);
    if (!v.airborne && wasAir && jumpFrom) { const d = hyp(v.x - jumpFrom[0], v.z - jumpFrom[1]); if (d > 3 && !kept) jumpOk = { d, t: 0, s: me.s }; }
    wasAir = v.airborne;
    if (jumpOk) {
      const bad = v.state === 'crashed' || up < 0.5, big = jumpOk.s > gateS(1) && jumpOk.d >= def.medals.bronze * 0.6;
      if (bad) { const b = jumpOk; jumpOk = null; if (big) return done(`You did not land upright, so the ${b.d.toFixed(1)} m jump does not count. Try again.`); }
      else if ((jumpOk.t += dt) > 1) { ev.jump.count++; if (jumpOk.d > ev.jump.best) { ev.jump.best = landed = jumpOk.d; } say(`${jumpOk.d.toFixed(1)} m jump.`); jumpOk = null; if (big) { me.finished = true; me.time = ev.clock; finishers = 1; return done(); } }
    }
  }
  let auto = {};

  ev.step = (dt, input) => {
    const hold = ev.state === 'countdown', over = ev.state === 'done';
    if (hold) { ev.countdown -= dt; if (ev.countdown <= 0) { ev.countdown = 0; ev.state = 'running'; say(def.kind === 'jump' ? 'Go. Build up speed and stay straight.' : pads ? 'Go. Climb first, then fly to the ring.' : 'Go.', pads || def.kind === 'jump' ? 4 : 1.5); } }
    else { ev.total += dt; if (!over) ev.clock = ev.total; }                // total keeps running for rivals still driving
    if (input && input.recover && !hold && !over) ev.recover();
    for (const u of ev.units) {
      if (u.gone) continue; if (u.remote) { opts.remote?.(u, dt); continue; }
      u.px = u.vehicle.x; u.py = u.vehicle.y; u.pz = u.vehicle.z; let w;
      if (hold) w = drone ? { fwd: 0, right: 0, up: 0, turn: 0, manual: false } : { gas: 0, brake: 0, steer: 0, handbrake: true, lean: 0 };
      else if (u.player) w = over ? drone ? { fwd: 0, right: 0, up: 0, turn: 0, manual: false } : c ? getAuto(0.6).drive(dt, true) : {} : input || {};
      else w = u.ai.drive(dt, u.finished);
      u.vehicle.step(dt, w);
      if (u.player) edge(u.vehicle);
    }
    if (online) collideOnline(dt); else if (all.length > 1 && G.collide) G.collide(ev.units.some(u => u.free > 0) ? all.filter((v, i) => !(ev.units[i].free > 0)) : all, dt);
    if (c && !drone && !hold) apart(dt);
    if (c) for (const u of ev.units) { if (u.gone) continue; locate(u); if (!u.remote && !hold && !u.finished && !(over && u.player)) gate(u); }
    if (ev.state === 'running' && !free) {
      if (pads) padStep(dt); else if (def.kind === 'jump') jumpStep(dt);
      if (ev.state === 'running' && ev.clock > (def.limit || 600)) done('Time is up. Try again.');
      if (ev.state === 'running' && c) guide(dt);
    }
    told -= dt; rank(); if ((noteT -= dt) <= 0) note = '';
    ev.message = note;
    if (ev.state === 'running') {
      const v = me.vehicle, up = v.q ? 1 - 2 * (v.q[0] ** 2 + v.q[2] ** 2) : 1;
      if (v.state === 'crashed') ev.message = `${v.why || 'You crashed.'} Use Recover (R) to continue.`;
      else if (!drone && up < 0.35) ev.message = 'You are on your side. Use Recover (R) to get back on your wheels.';
      else if (!drone && v.health && v.health.susp.some(s => s <= 0)) ev.message = 'A wheel came off. Use Recover (R) to repair it.';
      else if (me.missed) ev.message = `You missed ${ev.gates[me.next].kind === 'gate' ? 'gate ' + me.next : 'the ' + (ev.gates[me.next].kind === 'start' ? 'finish line' : ev.gates[me.next].kind === 'ramp' ? 'ramp' : 'finish line')}. ${def.goBack ? 'Press R to go back to it' : 'Turn back and go through it'}.`;
      else if (ev.wrongWay) ev.message = 'Wrong way. Turn around.';
    }
  };
  function guide(dt) {
    const v = me.vehicle, sp = hyp(v.vx, v.vz);
    wrongT = !me.missed && sp > 2.5 && me.along < -0.5 * sp ? wrongT + dt : Math.max(0, wrongT - 3 * dt); ev.wrongWay = wrongT > 1.2;
    if (Math.abs(me.lat) > c.hw + 12 && !me.missed) { offT += dt; if (offT > 3 && noteT <= 0) say(def.goBack ? 'You are off the course. Press R to go back to it.' : 'You are off the course. Follow the arrow to the next gate.', 3); } else offT = 0;
  }
  function edge(v) { const E = 1480; for (const [p, q] of [['x', 'vx'], ['z', 'vz']]) if (Math.abs(v[p]) > E) { v[p] = Math.sign(v[p]) * E; if (v[q] * v[p] > 0) v[q] = 0; say('This is the edge of the map. Turn back.', 2); } }
  function getAuto(skill = 0.97) { return auto[skill] ||= (drone ? makePilot : makeDriver)(ev, me, skill, { brave: 0, push: 0 }, seed * 977 + 5); }
  ev.autopilot = skill => getAuto(skill).drive(1 / 120, false);
  ev.auto = getAuto;                              // the driver object behind autopilot(), for tests
  // Where R puts a vehicle down: on the course, as near as possible to where it is, or a little before a gate it missed. The place is clear of rocks and
  // of every other vehicle, now and in a second, and from there it can get up the slope ahead. Standing starts in deep sand on a dune fail for ever.
  const ROLL = 5;                                 // m/s, the vehicle is already rolling
  function clearSpot(u) {
    const v = u.vehicle, r = LIMITS[def.vehicle].r, env = ev.env, cap = LIMITS[def.vehicle].push, wide = Math.max(0, c.hw - r - 0.6), m0 = u.missed ? c.ix(ev.gates[u.next].i - Math.round(26 / c.ds)) : u.i, at0 = u.missed ? 0 : clamp(u.lat, -wide, wide), lanes = [at0]; let best = null;
    for (let o = 1.2; o <= 2 * wide; o += 1.2) for (const l of [at0 - o, at0 + o]) if (Math.abs(l) <= wide) lanes.push(l);
    const others = ev.units.filter(o => o !== u && !o.gone).map(o => o.vehicle);
    const blocked = (x, z, fx, fz) => (data.rocks(x, z, 14) || []).some(k => { const dx = k.x - x, dz = k.z - z, a = dx * fx + dz * fz, b = Math.abs(dx * fz - dz * fx); return (k.h ?? 1) > 0.1 && a > -r - k.r - 0.6 && a < 9 && b < k.r + r + 0.3; })
      || others.some(w => { const R = r + (w.radius || r) + 0.9; for (const t of [0, 0.5, 1]) if (hyp(w.x + (w.vx || 0) * t - x - fx * ROLL * t, w.z + (w.vz || 0) * t - z - fz * ROLL * t) < R + (t ? 0 : 0.6)) return true; return false; });
    for (let back = 0; back <= 75; back += 3) { const i = c.ix(m0 - Math.round(back / c.ds)); if (!c.closed && back && i === c.ix(m0 - Math.round((back - 3) / c.ds))) break;
      const fx = c.nz[i], fz = -c.nx[i]; for (const l of lanes) { const [x, z] = c.at(i, l); if (blocked(x, z, fx, fz)) continue;
        let q = ROLL * ROLL, d = 0, h = data.ground(x, z); for (; d < 45 && q > 4; d += c.ds) { const [a, b] = c.at(c.ix(i + Math.round(d / c.ds) + 1), l), y = data.ground(a, b), f = data.surface(a, b); q += 2 * (Math.min(cap, 0.75 * f.mu * env.g) - env.g * (f.roll || 0)) * c.ds - 2 * env.g * (y - h); h = y; }
        if (d >= 45) return { i, x, z }; if (!best || d > best.d + 6) best = { i, x, z, d }; } }
    return best; }
  function setDown(u) {
    const v = u.vehicle, p = clearSpot(u); v.recover(); if (!p || !v.place) return; const yaw = c.yawC[p.i], fx = -Math.sin(yaw), fz = -Math.cos(yaw), vy = (data.ground(p.x + fx, p.z + fz) - data.ground(p.x - fx, p.z - fz)) / 2;
    v.place(p.x, p.z, yaw); v.vx = fx * ROLL; v.vz = fz * ROLL; v.vy = vy * ROLL; for (const w of v.wheels || []) w.omega = ROLL / (w.r || 0.3);
    if (u.missed) { u.s = p.i * c.ds + Math.round((u.s - p.i * c.ds) / c.L) * c.L * (c.closed ? 1 : 0); u.i = p.i; u.missed = u.behind = false; } u.px = v.x; u.py = v.y; u.pz = v.z; u.free = 1.5; u.jamT = 0; }
  // Vehicles that hold each other fast for two seconds, although somebody wants to drive on, pass through each other until they are clear.
  function apart(dt) {
    const touch = (u, d) => ev.units.some(o => o !== u && !o.gone && hyp(o.vehicle.x - u.vehicle.x, o.vehicle.z - u.vehicle.z) < d);
    for (const u of ev.units) { if (u.remote || u.gone) continue; const v = u.vehicle, r = LIMITS[def.vehicle].r;
      if (u.free > 0) { u.free -= dt; if (u.free <= 0) { u.late = touch(u, 2 * r + 2.2) ? (u.late || 0) + 0.1 : 0; u.free = u.late > 0 && u.late < 6 ? 0.1 : 0; } continue; }
      const held = !u.finished && v.state !== 'crashed' && (v.gas > 0.3 || v.brake > 0.3) && v.speed < 1 && touch(u, 2 * r + 2.2); u.jamT = held ? (u.jamT || 0) + dt : Math.max(0, (u.jamT || 0) - 2 * dt); if (u.jamT > 2) { u.jamT = 0; u.free = 1.5; } } }
  ev.recover = () => {
    if (c && !drone) { setDown(me); offT = noteT = 0; } else me.vehicle.recover(); if (c) locate(me); };
  ev.restart = restart;
  ev.need = need; ev.project = project;
  ev.adopt = id => {                              // the computer that drove this unit has gone: this one carries on from what it last saw
    const u = ev.units.find(q => q.id === id), v = u?.vehicle; if (!u || !u.remote || u.gone) return; u.remote = u.away = v.remote = false; u.adopted = true; u.missed = u.behind = false; u.px = v.x; u.py = v.y; u.pz = v.z;
    for (const w of v.wheels) w.ux = w.uy = 0; v.hand = v.hold = false; u.ai = (drone ? makePilot : makeDriver)(ev, u, u.skill, u, seed * 101 + u.grid * 13); if (u.finished) return;
    locate(u); while (u.passed < need && u.s > gateS(u.passed + 1)) ev.setPassed(u, u.passed + 1); if (u.passed >= need) finish(u);     // it may have rolled through a gate since the last news
  };
  ev.giveBack = id => { const u = ev.units.find(q => q.id === id); if (!u || u.player || u.gone) return; u.remote = u.vehicle.remote = true; u.ai = null; u.adopted = false; };      // its own computer is heard again
  ev.drop = id => { const u = ev.units.find(q => q.id === id); if (u && !u.player) { u.gone = u.left = true; u.vehicle.x = 1e6; ev.rivals = ev.units.filter(q => !q.player && !q.gone); } };
  ev.skip = s => { if (ev.state === 'countdown') { const k = Math.min(s, ev.countdown); ev.countdown -= k; s -= k; } ev.total += s; if (ev.state !== 'done') ev.clock = ev.total; };
  ev.setPassed = (u, k) => { u.passed = clamp(k, 0, need); u.lap = c && c.closed ? Math.min(laps, Math.floor(u.passed / G0) + 1) : 1; u.next = u.passed >= need ? u.next : c && c.closed ? (u.passed + 1) % G0 : u.passed + 1; };
  ev.standings = () => ev.units.slice().sort((a, b) => a.place - b.place).map(u => ({ place: u.place, name: u.name, color: u.color, player: !!u.player, lap: u.lap, finished: u.finished, gap: u.finished ? 0 : (ev.units.reduce((m, w) => Math.max(m, w.progress), 0) - u.progress) }));
  restart();
  return ev;
};

// ---------- medals and career ----------
const better = def => def.kind === 'jump' ? 1 : -1;   // jump: more is better, everything else: less is better
G.medalFor = (def, value) => { if (value == null || !def.medals) return null; for (const m of ['gold', 'silver', 'bronze']) if (better(def) * (value - def.medals[m]) >= 0) return m; return null; };
G.formatValue = (def, value) => {
  if (value == null) return 'No result'; if (def.unit === 'place') return ord(value); if (def.unit === 'm') return value.toFixed(1) + ' m';
  const t = Math.round(value * 10); return `${Math.floor(t / 600)}:${(t % 600 / 10).toFixed(1).padStart(4, '0')}`;     // round first, so 59.96 reads 1:00.0
};
G.medalText = (def, m) => { const t = def.medals && G.formatValue(def, def.medals[m]); return !t ? '' : def.unit === 'place' ? `Finish ${t}` + (def.medals[m] > 1 ? ' or better' : '') : def.kind === 'jump' ? `Jump ${t} or more` : def.kind === 'land' ? `Land within ${t} of the middle` : `Finish in ${t} or less`; };
{
  const KEY = 'planetgame.v1'; let D = { v: 1, best: {} };
  const def = id => G.EVENTS.find(e => e.id === id), rankOf = m => MEDAL_POINTS[m] || 0;
  const C = G.Career = {
    load() { try { const t = globalThis.localStorage?.getItem(KEY), o = t && JSON.parse(t); if (o && o.best && typeof o.best === 'object') D = { ...o, v: 1 }; } catch (e) { /* storage blocked: play without saving */ } return C; },
    save() { try { globalThis.localStorage?.setItem(KEY, JSON.stringify(D)); return true; } catch (e) { return false; } },
    best: id => D.best[id] || null,
    points: () => G.EVENTS.reduce((s, e) => s + rankOf(D.best[e.id]?.medal), 0),
    maxPoints: () => G.EVENTS.filter(e => e.medals).length * 3,
    unlocked(id) { const e = def(id); return !!e && (!!G.ALL_OPEN || C.points() >= (e.needs || 0)); },
    next: () => G.EVENTS.find(e => e.medals && C.unlocked(e.id) && !D.best[e.id]?.medal) || null,      // suggested event
    record(id, r) {
      const e = def(id); if (!e || !e.medals || !r || r.value == null) return { newBest: false, unlocked: [] };
      const open = G.EVENTS.filter(q => C.unlocked(q.id)).map(q => q.id), b = D.best[id];
      const newBest = !b || better(e) * (r.value - b.value) > 0 || (r.value === b.value && e.unit === 'place' && r.time < b.time);
      const medal = rankOf(r.medal) > rankOf(b?.medal) ? r.medal : b?.medal || null;
      D.best[id] = newBest ? { value: r.value, time: r.time, place: r.place, medal } : { ...b, medal }; C.save();
      return { newBest, unlocked: G.EVENTS.filter(q => !open.includes(q.id) && C.unlocked(q.id)).map(q => q.id) };
    },
    reset() { D = { v: 1, best: {} }; C.save(); }
  };
}
G.raceTools = { spline, makeCourse, speedPlan, landing, LIMITS, HANDS, droneTop };   // for the offline course search and tests
}
