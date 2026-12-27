// Collisions and damage: vehicle against vehicle. No graphics: runs in Node. SI units, axes as in ground.js.
//
// Shapes: boxes for the body (V.hull, see hullOf) and four separate wheels. A wheel is a tyre that gives way like a spring down to a
// hard core, and its surface moves with its spin: that is what lets one open wheel climb another.
// Fast vehicles are swept: the moment of first touch inside the step is found, and the push is worked out there.
// All touching points of one step are solved together with impulses, so momentum is kept exactly.
//
// Every ground vehicle carries: health { fwing, rwing, susp[4], body }, 1 = intact, 0 = gone; hits [latest last], see note().
{
globalThis.G ??= {};
const { abs, min, max, hypot, sqrt, sign, exp, ceil } = Math, clamp = (v, a, b) => v < a ? a : v > b ? b : v, KMH = 3.6;

// ---------- numbers to tune ----------
// Damage grows with the jump in speed (m/s) the hit gives the vehicle: impulse / mass. A head-on hit between equal cars closing at 20 m/s
// gives each about 11. [a, b]: harmless up to a, part lost at b. front, rear, side, top: a jump in speed from which the vehicle is out.
// All are ESTIMATES.
G.CRASH = {
  // Closing speed, m/s: up to the first nothing breaks, from the second on the tables below count in full. steady: a push below this (m/s2, after the
  // first 0.15 s) is leaning and rubbing, not a hit; it does not add up. Estimates, set for play.
  soft: [5, 9], steady: 20,
  quad: { scratch: 0.8, fwing: [2.5, 7.5], rwing: [2.5, 7.5], susp: [3, 11], front: 8, rear: 8, side: 8, top: 6 },
  buggy: { scratch: 0.8, fwing: [3, 9], rwing: [3, 9], susp: [3.5, 13], front: 10, rear: 10, side: 10, top: 8 },
  // Bounce: hits get deader as they get faster, down to about 0.1 (crash tests: US patent 6381561 uses 0.1 above 15 mph). The low-speed end is an estimate.
  bounce: v => v < 0.8 ? 0 : 0.08 + 0.2 * exp(-v / 4),
  mu: { body: 0.35, tyreBody: 0.6, tyres: 1.2, still: 1.6 },   // friction, estimates; still: so much more while nothing slides
  tyre: { k: 280, damp: 0.18, crush: 0.45 },              // spring rate per kg of the lighter vehicle, share of critical damping, share of the radius that gives way (tyre and suspension together); estimates
};
const CR = G.CRASH, table = v => v.V.crash || CR[v.kind] || CR.buggy;

// ---------- shapes ----------
// V.hull (optional, given by the vehicle): [{ c: [x, y, z], h: [half x, half y, half z], part?: 'fwing' | 'rwing' }] in body axes, y from the tyre bottoms.
const HULL = { quad: [{ c: [0, .55, -.02], h: [.4, .3, .84] }, { c: [0, 1.12, .05], h: [.28, .28, .32] }], buggy: [{ c: [0, .7, -.02], h: [.72, .36, 1.42] }, { c: [0, 1.4, .25], h: [.5, .32, .5] }] };
function hullOf(kind, V) {
  if (V.hull) return V.hull; if (HULL[kind]) return HULL[kind];
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; (V.body || [[-.5, .3, -1], [.5, 1, 1]]).forEach((p, i) => { if (i !== V.head) for (let k = 0; k < 3; k++) { lo[k] = min(lo[k], p[k]); hi[k] = max(hi[k], p[k]); } });
  return [{ c: lo.map((v, k) => (v + hi[k]) / 2), h: lo.map((v, k) => max(.1, (hi[k] - v) / 2)) }]; }

const BOX = 0, WHEEL = 1, BALL = 2, pool = new WeakMap();
// The working copy of a vehicle: solved on its own numbers, written back afterwards (never for a remote one).
function body(v) {
  let P = pool.get(v); if (P && (v.kind === 'drone' || P.V === v.V)) return fill(P, v);
  P = { v, V: v.V, W: new Float64Array(9), om: [0, 0, 0, 0], ax: [[1, 0, 0], [1, 0, 0], [1, 0, 0], [1, 0, 0]], s: [], ghost: null, R: 0 };
  if (v.kind === 'drone') P.s = [{ t: BALL, c: [0, .3, 0], r: .5, w: 0, i: -1, x: 0, y: 0, z: 0, b: .5, on: true }];
  else { const V = v.V; P.s = [...hullOf(v.kind, V).map(q => ({ t: BOX, c: [q.c[0], q.c[1] - V.cg, q.c[2]], h: q.h, part: q.part || '', i: -1, x: 0, y: 0, z: 0, b: hypot(...q.h), on: true })),
    ...v.wheels.map((w, i) => ({ t: WHEEL, c: [w.x, w.y - V.cg, w.z], r: w.r, w: w.w ?? V.wid[i >> 1], i, x: 0, y: 0, z: 0, b: hypot(w.r, (w.w ?? .2) / 2), on: true, ax: P.ax[i] }))]; }
  for (const s of P.s) P.R = max(P.R, hypot(...s.c) + s.b + (s.t === WHEEL ? .1 : 0)); pool.set(v, P); return fill(P, v);
}
const FLAT = [1, 0, 0, 0, 1, 0, 0, 0, 1];
function fill(P, v) {
  const D = v.kind === 'drone', M = P.M = D ? FLAT : v.M, W = P.W; P.im = 1 / v.mass; P.m = v.mass; P.last = -1; P.rem = 0;
  P.x = D ? v.x : v.cx; P.y = D ? v.y : v.cy; P.z = D ? v.z : v.cz; P.vx = v.vx; P.vy = v.vy; P.vz = v.vz; P.ox = v.ox || 0; P.oy = v.oy || 0; P.oz = v.oz || 0;
  if (D) W.fill(0); else { const I = v.V.I; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) W[i * 3 + j] = M[i] * M[j] / I[0] + M[3 + i] * M[3 + j] / I[1] + M[6 + i] * M[6 + j] / I[2]; }
  for (const s of P.s) { const a = s.c[0], c = s.c[2]; let b = s.c[1]; if (s.t === WHEEL) { const w = v.wheels[s.i], st = w.steer || 0, q = Math.cos(st), n = -Math.sin(st), A = s.ax; b = s.c[1] = w.y - v.V.cg; P.om[s.i] = w.omega; s.Iw = v.V.Iw[s.i >> 1]; A[0] = M[0] * q + M[6] * n; A[1] = M[1] * q + M[7] * n; A[2] = M[2] * q + M[8] * n; s.on = !(v.health && v.health.susp[s.i] <= 0); }
    else s.on = !(s.part && v.health && v.health[s.part] <= 0);
    s.x = M[0] * a + M[3] * b + M[6] * c; s.y = M[1] * a + M[4] * b + M[7] * c; s.z = M[2] * a + M[5] * b + M[8] * c; }
  if (v.remote) echo(P, v); return P;
}
// A remote car answers our hit only after the news has travelled there and back. Until then we remember the push it got here, so that
// the next steps do not hit it again as if it were a rock. The memory fades in about a quarter of a second or as soon as the car reacts.
function echo(P, v) { const g = P.ghost; if (!g) return; const L = hypot(g.x, g.y, g.z); if (L > 1e-6) { const d = ((v.vx - g.vx) * g.x + (v.vy - g.vy) * g.y + (v.vz - g.vz) * g.z) / L; if (d > 0) { const k = max(0, 1 - d / L); g.x *= k; g.y *= k; g.z *= k; g.a *= k; g.b *= k; g.c *= k; } }
  g.vx = v.vx; g.vy = v.vy; g.vz = v.vz; P.vx += g.x; P.vy += g.y; P.vz += g.z; P.ox += g.a; P.oy += g.b; P.oz += g.c; }

// ---------- overlap of two shapes: separating axes ----------
let NX = 0, NY = 0, NZ = 0, PEN = 0, FACE = 0, NEAR = 0, dx = 0, dy = 0, dz = 0;      // result: push direction toward a, depth, and which axis gave it. NEAR: gap that still counts, so that things at rest keep all their contact points
// Which way do they push each other? The way along which they came to overlap last: overlap / closing speed, V being their motion in this
// step. Without closing speed that is the way of the least overlap.
let VX = 0, VY = 0, VZ = 0, BEST = 0;
const reach = (P, s, x, y, z) => { if (s.t === BOX) { const M = P.M, h = s.h; return h[0] * abs(x * M[0] + y * M[1] + z * M[2]) + h[1] * abs(x * M[3] + y * M[4] + z * M[5]) + h[2] * abs(x * M[6] + y * M[7] + z * M[8]); }
  if (s.t === BALL) return s.r; const A = s.ax, c = x * A[0] + y * A[1] + z * A[2]; return s.w / 2 * abs(c) + s.r * sqrt(max(0, 1 - c * c)); };
function axis(A, a, B, b, x, y, z, id, bias) { const l = hypot(x, y, z); if (l < 1e-5) return true; x /= l; y /= l; z /= l; const d = x * dx + y * dy + z * dz, o = reach(A, a, x, y, z) + reach(B, b, x, y, z) - abs(d); if (o <= -NEAR) return false;
  const s = d < 0 ? -1 : 1, c = -(VX * x + VY * y + VZ * z) * s, q = (o + bias) / (.01 + (c > 0 ? c : 0)); if (q < BEST) { BEST = q; PEN = o; NX = x * s; NY = y * s; NZ = z * s; FACE = id; } return true; }
const Q = [0, 0, 0];
function nearest(B, b, x, y, z) { const M = B.M, h = b.h, u = clamp(x * M[0] + y * M[1] + z * M[2], -h[0], h[0]), v = clamp(x * M[3] + y * M[4] + z * M[5], -h[1], h[1]), w = clamp(x * M[6] + y * M[7] + z * M[8], -h[2], h[2]);   // point of a box closest to an offset from its middle
  Q[0] = M[0] * u + M[3] * v + M[6] * w; Q[1] = M[1] * u + M[4] * v + M[7] * w; Q[2] = M[2] * u + M[5] * v + M[8] * w; }
function overlap(A, a, B, b, ox, oy, oz) {                  // o: offset of A's centre from B's
  dx = ox + a.x - b.x; dy = oy + a.y - b.y; dz = oz + a.z - b.z; const r = a.b + b.b + NEAR; if (dx * dx + dy * dy + dz * dz > r * r) return false; PEN = BEST = 1e9;
  if (a.t === BOX && b.t === BOX) { const M = A.M, N = B.M, flat = a.part || b.part;                     // thin wings: no push up or down
    for (let i = 0; i < 9; i += 3) if (!(flat && i === 3) && !axis(A, a, B, b, M[i], M[i + 1], M[i + 2], i / 3, 0)) return false; for (let i = 0; i < 9; i += 3) if (!(flat && i === 3) && !axis(A, a, B, b, N[i], N[i + 1], N[i + 2], 3 + i / 3, .002)) return false;
    if (flat) { const F = FACE, p = PEN, x = NX, y = NY, z = NZ; if (!axis(A, a, B, b, 0, 1, 0, 0, 0)) return false; FACE = F; PEN = p; NX = x; NY = y; NZ = z; return true; }
    for (let i = 0; i < 9; i += 3) for (let j = 0; j < 9; j += 3) if (!axis(A, a, B, b, M[i + 1] * N[j + 2] - M[i + 2] * N[j + 1], M[i + 2] * N[j] - M[i] * N[j + 2], M[i] * N[j + 1] - M[i + 1] * N[j], 6 + i + j / 3, .01)) return false;
    return true; }
  if (a.t !== BOX && b.t !== BOX) { if (!axis(A, a, B, b, dx, dy, dz, 0, 0)) return false;
    for (const s of [a, b]) if (s.t === WHEEL) { const X = s.ax, k = dx * X[0] + dy * X[1] + dz * X[2]; if (!axis(A, a, B, b, X[0], X[1], X[2], 0, 0) || !axis(A, a, B, b, dx - k * X[0], dy - k * X[1], dz - k * X[2], 0, 0)) return false; } return true; }
  const box = a.t === BOX, C = box ? A : B, c = box ? a : b, s = box ? b : a, q = box ? -1 : 1, M = C.M, x = dx * q, y = dy * q, z = dz * q; nearest(C, c, x, y, z); const ex = x - Q[0], ey = y - Q[1], ez = z - Q[2];
  for (let i = 0; i < 9; i += 3) if (!axis(A, a, B, b, M[i], M[i + 1], M[i + 2], 0, c.part && i === 3 ? 1e12 : 0)) return false;
  if (ex * ex + ey * ey + ez * ez > 1e-6 && !axis(A, a, B, b, ex, ey, ez, 0, 0)) return false;
  if (s.t === WHEEL) { const X = s.ax, k = ex * X[0] + ey * X[1] + ez * X[2]; if (!axis(A, a, B, b, X[0], X[1], X[2], 0, 0) || !axis(A, a, B, b, ex - k * X[0], ey - k * X[1], ez - k * X[2], 0, 0)) return false;
    for (let i = 0; i < 9; i += 3) if (!axis(A, a, B, b, X[1] * M[i + 2] - X[2] * M[i + 1], X[2] * M[i] - X[0] * M[i + 2], X[0] * M[i + 1] - X[1] * M[i], 0, 0)) return false; }
  return true;
}
// how far a wheel gives way before its hard core touches: much of the radius, little from the side
const give = s => { if (s.t !== WHEEL) return 0; const A = s.ax, c = abs(NX * A[0] + NY * A[1] + NZ * A[2]); return .04 + (CR.tyre.crush * s.r - .04) * (1 - c); };

// ---------- contact points ----------
const C = []; let nc = 0;
function put(A, a, B, b, x, y, z, pen, soft) {               // x, y, z: world offset from A's centre of mass
  const c = C[nc] ||= {}; nc++; c.A = A; c.B = B; c.a = a; c.b = b; c.nx = NX; c.ny = NY; c.nz = NZ; c.pen = pen; c.soft = soft; c.jn = c.j1 = c.j2 = 0; c.top = 1e30; c.mu = 0; c.e = 1;
  c.x = x; c.y = y; c.z = z; c.u = B ? x + A.x - B.x : 0; c.v = B ? y + A.y - B.y : 0; c.w = B ? z + A.z - B.z : 0; return c;
}
const poly = Array.from({ length: 16 }, () => [0, 0, 0]), pol2 = Array.from({ length: 16 }, () => [0, 0, 0]);
function manifold(A, a, B, b, ox, oy, oz) {                 // touching area of two boxes
  if (FACE >= 6) { const p = corner(A, a, -NX, -NY, -NZ), px = p[0] + ox, py = p[1] + oy, pz = p[2] + oz, q = corner(B, b, NX, NY, NZ), i = ((FACE - 6) / 3 | 0) * 3, j = (FACE - 6) % 3 * 3, M = A.M, N = B.M;   // edge on edge: the closest points of both edges
    const k = M[i] * N[j] + M[i + 1] * N[j + 1] + M[i + 2] * N[j + 2], wx = px - q[0], wy = py - q[1], wz = pz - q[2], d = M[i] * wx + M[i + 1] * wy + M[i + 2] * wz, e = N[j] * wx + N[j + 1] * wy + N[j + 2] * wz, D = 1 - k * k, t = D > 1e-4 ? clamp((k * e - d) / D, -2 * a.h[i / 3], 2 * a.h[i / 3]) : 0;
    put(A, a, B, b, px + M[i] * t - ox + NX * PEN / 2, py + M[i + 1] * t - oy + NY * PEN / 2, pz + M[i + 2] * t - oz + NZ * PEN / 2, PEN, 0); return; }
  const ref = FACE < 3, R = ref ? A : B, r = ref ? a : b, I = ref ? B : A, n = ref ? b : a, f = (FACE % 3) * 3, M = R.M, N = I.M, g = ref ? -1 : 1, rx = ref ? ox : 0, ry = ref ? oy : 0, rz = ref ? oz : 0, ix = ref ? 0 : ox, iy = ref ? 0 : oy, iz = ref ? 0 : oz;
  const X = NX * g, Y = NY * g, Z = NZ * g;                  // outward from the reference face
  let best = -1, F = 0, S = 1; for (let i = 0; i < 9; i += 3) { const d = X * N[i] + Y * N[i + 1] + Z * N[i + 2]; if (abs(d) > best) { best = abs(d); F = i; S = d > 0 ? -1 : 1; } }
  const u = (F + 3) % 9, w = (F + 6) % 9, hu = n.h[u / 3], hw = n.h[w / 3], hf = n.h[F / 3] * S; let P = poly, T = pol2, m = 4;
  for (let k = 0; k < 4; k++) { const s = k === 0 || k === 3 ? hu : -hu, t = k < 2 ? hw : -hw, p = P[k]; for (let j = 0; j < 3; j++) p[j] = N[F + j] * hf + N[u + j] * s + N[w + j] * t; p[0] += n.x + ix - r.x - rx; p[1] += n.y + iy - r.y - ry; p[2] += n.z + iz - r.z - rz; }
  for (const e of [(f + 3) % 9, (f + 6) % 9]) for (const s of [1, -1]) { const h = r.h[e / 3]; let c = 0; for (let k = 0; k < m; k++) { const p = P[k], q = P[(k + 1) % m], dp = s * (p[0] * M[e] + p[1] * M[e + 1] + p[2] * M[e + 2]) - h, dq = s * (q[0] * M[e] + q[1] * M[e + 1] + q[2] * M[e + 2]) - h;
    if (dp <= 0) { const o = T[c++]; o[0] = p[0]; o[1] = p[1]; o[2] = p[2]; } if (dp * dq < 0) { const o = T[c++], t = dp / (dp - dq); for (let j = 0; j < 3; j++) o[j] = p[j] + (q[j] - p[j]) * t; } } [P, T] = [T, P]; m = c; if (!m) return; }
  const hf0 = r.h[f / 3]; for (let k = 0; k < m; k++) { const p = P[k], d = hf0 - (p[0] * X + p[1] * Y + p[2] * Z); if (d > -.02) put(A, a, B, b, p[0] + r.x + rx - ox + X * d / 2, p[1] + r.y + ry - oy + Y * d / 2, p[2] + r.z + rz - oz + Z * d / 2, d, 0); }
}
function corner(P, s, x, y, z) { const M = P.M, o = [s.x, s.y, s.z]; for (let i = 0; i < 3; i++) { const k = (x * M[i * 3] + y * M[i * 3 + 1] + z * M[i * 3 + 2] > 0 ? 1 : -1) * s.h[i]; o[0] += M[i * 3] * k; o[1] += M[i * 3 + 1] * k; o[2] += M[i * 3 + 2] * k; } return o; }
function rim(s, x, y, z) {                                  // point of a wheel or ball farthest along x, y, z
  if (s.t === BALL) return [s.x + x * s.r, s.y + y * s.r, s.z + z * s.r]; const A = s.ax, c = x * A[0] + y * A[1] + z * A[2], px = x - c * A[0], py = y - c * A[1], pz = z - c * A[2], l = hypot(px, py, pz) || 1, k = clamp(c * 4, -1, 1) * s.w / 2, r = l > .02 ? s.r / l : 0;
  return [s.x + px * r + A[0] * k, s.y + py * r + A[1] * k, s.z + pz * r + A[2] * k]; }
function touch(A, a, B, b, ox, oy, oz) {
  if (a.t === BOX && b.t === BOX) return manifold(A, a, B, b, ox, oy, oz); if (PEN <= 0) return; const g = give(a) + give(b), soft = g > 0 && PEN <= g ? 1 : 0, pen = soft ? PEN : PEN - g; let x, y, z;
  if (a.t !== BOX && b.t !== BOX) { const p = rim(a, -NX, -NY, -NZ), q = rim(b, NX, NY, NZ); x = (p[0] + q[0] - ox) / 2; y = (p[1] + q[1] - oy) / 2; z = (p[2] + q[2] - oz) / 2; }
  else if (a.t === BOX) { const q = rim(b, NX, NY, NZ); nearest(A, a, q[0] - ox - a.x, q[1] - oy - a.y, q[2] - oz - a.z); x = a.x + Q[0]; y = a.y + Q[1]; z = a.z + Q[2]; }
  else { const p = rim(a, -NX, -NY, -NZ); nearest(B, b, p[0] + ox - b.x, p[1] + oy - b.y, p[2] + oz - b.z); x = b.x + Q[0] - ox; y = b.y + Q[1] - oy; z = b.z + Q[2] - oz; }
  put(A, a, B, b, x, y, z, pen, soft);
}
// a real meeting: solid parts overlap and the motion u presses them together (grazing along a side does not count)
const meets = (A, B, x, y, z, ux, uy, uz, least) => { for (const a of A.s) if (a.on) for (const b of B.s) if (b.on && overlap(A, a, B, b, x, y, z) && (a.t !== WHEEL && b.t !== WHEEL || PEN > give(a) + give(b)) && ux * NX + uy * NY + uz * NZ < least) return true; return false; };

// ---------- solving ----------
const push = (P, s, jx, jy, jz, x, y, z) => {              // impulse at offset x, y, z. On a wheel the part of the torque about its axle turns the wheel, not the car
  P.vx += jx * P.im; P.vy += jy * P.im; P.vz += jz * P.im; let a = y * jz - z * jy, b = z * jx - x * jz, c = x * jy - y * jx;
  if (s.t === WHEEL) { const A = s.ax, u = x - s.x, v = y - s.y, w = z - s.z, t = A[0] * (v * jz - w * jy) + A[1] * (w * jx - u * jz) + A[2] * (u * jy - v * jx); a -= t * A[0]; b -= t * A[1]; c -= t * A[2]; P.om[s.i] -= t / s.Iw; }
  const W = P.W; P.ox += W[0] * a + W[1] * b + W[2] * c; P.oy += W[3] * a + W[4] * b + W[5] * c; P.oz += W[6] * a + W[7] * b + W[8] * c; };
const ease = (P, s, nx, ny, nz, x, y, z) => { let a = y * nz - z * ny, b = z * nx - x * nz, c = x * ny - y * nx, k = P.im;     // 1 / effective mass along n
  if (s.t === WHEEL) { const A = s.ax, u = x - s.x, v = y - s.y, w = z - s.z, t = A[0] * (v * nz - w * ny) + A[1] * (w * nx - u * nz) + A[2] * (u * ny - v * nx); a -= t * A[0]; b -= t * A[1]; c -= t * A[2]; k += t * t / s.Iw; }
  const W = P.W; return k + a * (W[0] * a + W[1] * b + W[2] * c) + b * (W[3] * a + W[4] * b + W[5] * c) + c * (W[6] * a + W[7] * b + W[8] * c); };
let UX = 0, UY = 0, UZ = 0;
const add = (P, s, x, y, z, k) => { let a = P.vx + P.oy * z - P.oz * y, b = P.vy + P.oz * x - P.ox * z, c = P.vz + P.ox * y - P.oy * x;
  if (s.t === WHEEL) { const A = s.ax, u = x - s.x, v = y - s.y, w = z - s.z, q = P.ox * A[0] + P.oy * A[1] + P.oz * A[2] + P.om[s.i]; a -= q * (A[1] * w - A[2] * v); b -= q * (A[2] * u - A[0] * w); c -= q * (A[0] * v - A[1] * u); } UX += a * k; UY += b * k; UZ += c * k; };
const slide = c => { UX = UY = UZ = 0; add(c.A, c.a, c.x, c.y, c.z, 1); if (c.B) add(c.B, c.b, c.u, c.v, c.w, -1); };
const both = (c, jx, jy, jz) => { push(c.A, c.a, jx, jy, jz, c.x, c.y, c.z); if (c.B) push(c.B, c.b, -jx, -jy, -jz, c.u, c.v, c.w); };
const mass = (c, x, y, z) => ease(c.A, c.a, x, y, z, c.x, c.y, c.z) + (c.B ? ease(c.B, c.b, x, y, z, c.u, c.v, c.w) : 0);

// how fast the vehicles themselves close in at a point. The spin of a wheel pushes, but it is no hit
const near = c => { const A = c.A, B = c.B; let a = A.vx + A.oy * c.z - A.oz * c.y, b = A.vy + A.oz * c.x - A.ox * c.z, d = A.vz + A.ox * c.y - A.oy * c.x; if (B) { a -= B.vx + B.oy * c.w - B.oz * c.v; b -= B.vy + B.oz * c.u - B.ox * c.w; d -= B.vz + B.ox * c.v - B.oy * c.u; } return -(a * c.nx + b * c.ny + d * c.nz); };
function solve(dt, rounds) {
  for (let i = 0; i < nc; i++) { const c = C[i], { nx, ny, nz } = c; slide(c); const vn = UX * nx + UY * ny + UZ * nz; c.v0 = near(c); c.K = mass(c, nx, ny, nz); c.g = 0; c.go = 0;
    // sideways directions: the first one along the motion of a turning tyre
    let sx = UX - vn * nx, sy = UY - vn * ny, sz = UZ - vn * nz; c.slip = hypot(sx, sy, sz); const W = c.a.t === WHEEL ? c.a.ax : c.b && c.b.t === WHEEL ? c.b.ax : null; if (W && abs(W[0] * nx + W[1] * ny + W[2] * nz) < .9) { sx = W[1] * nz - W[2] * ny; sy = W[2] * nx - W[0] * nz; sz = W[0] * ny - W[1] * nx; }
    let l = hypot(sx, sy, sz); if (l < 1e-4) { if (abs(nx) < .7) { sx = 0; sy = nz; sz = -ny; } else { sx = -nz; sy = 0; sz = nx; } l = hypot(sx, sy, sz); } c.sx = sx / l; c.sy = sy / l; c.sz = sz / l; c.tx = ny * c.sz - nz * c.sy; c.ty = nz * c.sx - nx * c.sz; c.tz = nx * c.sy - ny * c.sx; c.K1 = mass(c, c.sx, c.sy, c.sz); c.K2 = mass(c, c.tx, c.ty, c.tz);
    if (c.soft) { const m = c.B ? min(c.A.m, c.B.m) : c.A.m, k = CR.tyre.k * m, d = 2 * (vn > -.15 ? 4 : CR.tyre.damp) * sqrt(k / c.K), q = dt * (d + dt * k); c.g = 1 / q; c.go = c.pen * dt * k / q; } else c.go = c.pen < 0 ? c.pen / dt : max(0, CR.bounce(-vn) * -vn) * c.e; if (c.B && c.slip < .15) c.mu *= CR.mu.still;
    // a squeezed tyre comes back slowly (much damping on the way out): rubber, wheel and suspension swallow nearly all of it
    if (c.force) c.top = c.force * dt; }
  for (let r = 0; r < rounds; r++) for (let i = 0; i < nc; i++) { const c = C[i], { nx, ny, nz } = c; slide(c); let j = (c.go - (UX * nx + UY * ny + UZ * nz) - c.g * c.jn) / (c.K + c.g); const o = clamp(c.jn + j, 0, c.top); j = o - c.jn; c.jn = o; if (j) both(c, j * nx, j * ny, j * nz);
    if (!c.mu) continue; slide(c); let a = c.j1 - (UX * c.sx + UY * c.sy + UZ * c.sz) / c.K1, b = c.j2 - (UX * c.tx + UY * c.ty + UZ * c.tz) / c.K2; const l = hypot(a, b), m = c.mu * c.jn; if (l > m) { a *= m / l; b *= m / l; } const p = a - c.j1, q = b - c.j2; c.j1 = a; c.j2 = b; if (p || q) both(c, p * c.sx + q * c.tx, p * c.sy + q * c.ty, p * c.sz + q * c.tz); }
}
const motion = P => { let E = P.m * (P.vx ** 2 + P.vy ** 2 + P.vz ** 2); if (P.v.kind !== 'drone') { const M = P.M, I = P.V.I; for (let i = 0; i < 3; i++) E += I[i] * (P.ox * M[i * 3] + P.oy * M[i * 3 + 1] + P.oz * M[i * 3 + 2]) ** 2; for (const s of P.s) if (s.t === WHEEL) E += s.Iw * P.om[s.i] ** 2; } return E / 2; };
const again = (P, v) => { const { cx, cy, cz, vx, vy, vz } = v; v.vx = v.vy = v.vz = 0; v.ox = P.ox - v.ox; v.oy = P.oy - v.oy; v.oz = P.oz - v.oz; v.turn(P.rem); v.cx = cx; v.cy = cy; v.cz = cz; v.vx = vx; v.vy = vy; v.vz = vz; };
// P.rem: how long the car already moved with the speed it had before the push. That stretch is redone with the new speed, turning included.
// For things at rest it is half a step (the speed that gravity and springs gave them is only taken away here): without it they sink a
// little every step, are lifted out again, and stiff springs turn that into a motion that never dies.
function write(P, mx, my, mz) {                             // back to the vehicle; m: how far it has to be moved
  const v = P.v; if (v.remote) { const g = P.ghost ||= { x: 0, y: 0, z: 0, a: 0, b: 0, c: 0, vx: v.vx, vy: v.vy, vz: v.vz }; g.x = P.vx - v.vx; g.y = P.vy - v.vy; g.z = P.vz - v.vz; g.a = P.ox - v.ox; g.b = P.oy - v.oy; g.c = P.oz - v.oz; return; }
  mx += (P.vx - v.vx) * P.rem; my += (P.vy - v.vy) * P.rem; mz += (P.vz - v.vz) * P.rem; v.vx = P.vx; v.vy = P.vy; v.vz = P.vz;
  if (v.kind === 'drone') { v.x += mx; v.y += my; v.z += mz; v.moved = true; return; } if (P.rem) again(P, v); v.ox = P.ox; v.oy = P.oy; v.oz = P.oz; for (const s of P.s) if (s.t === WHEEL) v.wheels[s.i].omega = P.om[s.i]; v.cx += mx; v.cy += my; v.cz += mz; v.pose(); }

// ---------- vehicle against vehicle ----------
const list = [];
// No step may add energy, not even a squeezed tyre letting go: then every push of the step is made smaller by the same share, which keeps momentum.
const KEEP = ['vx', 'vy', 'vz', 'ox', 'oy', 'oz'], energy = () => { let E = 0; for (const P of list) if (P && P.last >= 0) { E += motion(P); const o = P.old ||= new Float64Array(10); for (let i = 0; i < 6; i++) o[i] = P[KEEP[i]]; for (let i = 0; i < 4; i++) o[6 + i] = P.om[i]; } return E; };
const blend = k => { let E = 0; for (const P of list) if (P && P.last >= 0) { const o = P.old; for (let i = 0; i < 6; i++) P[KEEP[i]] = o[i] + (P[KEEP[i]] - o[i]) * k; for (let i = 0; i < 4; i++) P.om[i] = o[6 + i] + (P.om[i] - o[6 + i]) * k; E += motion(P); } return E; };
function tame(top) { let E = blend(1); for (let i = 0; E > top && i < 8; i++) E = blend(.8); }
G.collide = (vs, dt = 1 / 120) => {
  const n = vs.length; nc = 0; let pairs = 0; list.length = 0;
  for (let i = 0; i < n; i++) { const v = vs[i]; if (v.remote) { const P = pool.get(v), g = P && P.ghost; if (g) { const k = exp(-dt / .25); g.x *= k; g.y *= k; g.z *= k; g.a *= k; g.b *= k; g.c *= k; } } list.push(null); }
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) { const a = vs[i], b = vs[j]; if (a.remote && b.remote) continue; const x = a.x - b.x, y = a.y - b.y, z = a.z - b.z, D = hypot(a.vx - b.vx, a.vy - b.vy, a.vz - b.vz) * dt, far = (pool.get(a)?.R ?? 5) + (pool.get(b)?.R ?? 5) + 1 + D; if (x * x + y * y + z * z > far * far) continue;
    pairs += pair(list[i] ||= body(a), list[j] ||= body(b), D, dt); }
  if (!nc) return 0; const E0 = energy(); solve(dt, nc > 40 ? 8 : 12); tame(E0 + 3);
  for (const P of list) if (P) P.mx = P.my = P.mz = 0;
  for (let i = 0; i < nc; i++) { const c = C[i]; if (c.jn > 0) { mark(c, c.A, 1); mark(c, c.B, -1); } }
  // sinking into each other: the deepest point of each pair moves them apart, no speed is added
  for (let i = 0; i < nc;) { const { A, B } = C[i]; let d = 0, k = i; for (; i < nc && C[i].A === A && C[i].B === B; i++) if (!C[i].soft && C[i].pen > d) { d = C[i].pen; k = i; } d = min(.12, .25 * max(0, d - .008)); if (d) { const c = C[k], q = d / (A.im + B.im); A.mx += c.nx * q * A.im; A.my += c.ny * q * A.im; A.mz += c.nz * q * A.im; B.mx -= c.nx * q * B.im; B.my -= c.ny * q * B.im; B.mz -= c.nz * q * B.im; } }
  for (const P of list) if (P && P.last >= 0) write(P, P.mx, clamp(P.my, -.004, .004), P.mz);      // lifting costs energy: slowly
  for (let i = 0; i < nc; i++) { const c = C[i]; if (c.jn > 0) { wound(c, c.A, c.B, 1); wound(c, c.B, c.A, -1); } }
  return pairs;
};
function pair(A, B, D, dt) {
  const x = A.x - B.x, y = A.y - B.y, z = A.z - B.z, far = A.R + B.R; let s = 1, ux = 0, uy = 0, uz = 0;
  VX = VY = VZ = 0; if (D > .05) { ux = (A.vx - B.vx) * dt; uy = (A.vy - B.vy) * dt; uz = (A.vz - B.vz) * dt; VX = ux; VY = uy; VZ = uz; const k = clamp(1 - (x * ux + y * uy + z * uz) / (D * D), 0, 1) - 1; if ((x + ux * k) ** 2 + (y + uy * k) ** 2 + (z + uz * k) ** 2 > far * far) return 0;   // closest approach during the step
    const n = ceil(D / .18), at = q => meets(A, B, x + ux * (q - 1), y + uy * (q - 1), z + uz * (q - 1), ux, uy, uz, -.15 * D);
    for (let i = 0; i <= n; i++) if (at(i / n)) { let lo = max(0, i - 1) / n, hi = i / n; if (i) for (let q = 0; q < 6; q++) { const m = (lo + hi) / 2; if (at(m)) hi = m; else lo = m; } s = hi; break; } }
  else if (x * x + y * y + z * z > far * far) return 0;
  const first = nc, X = x + ux * (s - 1), Y = y + uy * (s - 1), Z = z + uz * (s - 1), rem = (D < .05 ? .5 : 1 - s) * dt, sx = A.x, sy = A.y, sz = A.z; A.x = B.x + X; A.y = B.y + Y; A.z = B.z + Z; NEAR = D < .05 ? .02 : 0;
  for (const a of A.s) if (a.on) for (const b of B.s) if (b.on && overlap(A, a, B, b, X, Y, Z)) touch(A, a, B, b, X, Y, Z);
  NEAR = VX = VY = VZ = 0; A.x = sx; A.y = sy; A.z = sz; if (nc === first) return 0; A.last = B.last = 1; A.rem = max(A.rem, rem); B.rem = max(B.rem, rem);
  for (let i = first; i < nc; i++) { const c = C[i], w = (c.a.t === WHEEL) + (c.b.t === WHEEL); c.mu = w === 2 ? CR.mu.tyres : w ? CR.mu.tyreBody : CR.mu.body;      // a wing gives way: it cannot stop a car
    if (c.a.part) c.top = min(c.top, table(A.v)[c.a.part][1] * 1.05 * A.m); if (c.b.part) c.top = min(c.top, table(B.v)[c.b.part][1] * 1.05 * B.m); }
  return 1;
}

// ---------- damage ----------
const lost = (r, b) => clamp((b - r[0]) / (r[1] - r[0]), 0, 1), lose = (r, a, b) => lost(r, b) - lost(r, a);     // share lost in a hit of b; as one hit grows from a to b
// v.hits: the last 12 hits, oldest first: { n: running number, t: time on the vehicle's clock (s), v: closing speed (m/s), dv: jump in speed (m/s), place: 'front' | 'rear' | 'left' | 'right' | 'top' | 'under',
//   wheel: 0..3 or -1, other: 'vehicle' | 'rock' | 'ground', who: the other vehicle or null (left out of JSON), x, y, z, broke: parts lost in it ['fwing', 'susp2', ...] }
function note(v, other, who, place, wheel, x, y, z) { const H = v.hits ||= [], h = { n: v.hitCount = (v.hitCount || 0) + 1, t: v.clock || 0, last: v.clock || 0, v: 0, dv: 0, place, wheel, other, who, x, y, z, broke: [], zones: {} }; Object.defineProperty(h, 'who', { enumerable: false }); H.push(h); if (H.length > 12) H.shift(); return h; }
function mark(c, P, s) {                                    // scraping, for sparks and sound; standing on something is not flying
  if (!P || P.v.remote || P.v.kind === 'drone') return; const v = P.v; if (c.ny * s > .5) v.held = 3; const w = (c.a.t === WHEEL) + (c.b && c.b.t === WHEEL ? 1 : 0); if (c.slip > 2) { const r = v.rub ||= {}; if (r.t !== v.clock || r.v < c.slip) Object.assign(r, { t: v.clock, x: c.A.x + c.x, y: c.A.y + c.y, z: c.A.z + c.z, v: c.slip, nx: c.nx * s, ny: c.ny * s, nz: c.nz * s, metal: !w, force: c.jn, on: 'vehicle' }); }
}
function wound(c, P, O, s) {
  if (!P || P.v.remote || c.v0 < .5) return; const v = P.v, who = O ? O.v : null;
  if (v.kind === 'drone') { const M = O ? O.m : 1e9; v.bang(c.v0 * 2 * M / (P.m + M), 1, `Hit another vehicle at ${(c.v0 * KMH).toFixed(0)} km/h.`); return; }
  const q = s > 0 ? c.a : c.b, M = P.M, x = s > 0 ? c.x : c.u, y = s > 0 ? c.y : c.v, z = s > 0 ? c.z : c.w, lx = x * M[0] + y * M[1] + z * M[2], lz = x * M[6] + y * M[7] + z * M[8], nx = s * (c.nx * M[0] + c.ny * M[1] + c.nz * M[2]), ny = s * (c.nx * M[3] + c.ny * M[4] + c.nz * M[5]), nz = s * (c.nx * M[6] + c.ny * M[7] + c.nz * M[8]);
  const place = q.part === 'fwing' ? 'front' : q.part === 'rwing' ? 'rear' : abs(ny) > .75 ? ny < 0 ? 'top' : 'under' : abs(nz) > abs(nx) * .9 ? nz > 0 ? 'front' : 'rear' : lx < 0 ? 'left' : 'right';
  hurt(v, c.jn / P.m, c.v0, place, q.t === WHEEL ? q.i : -1, lx, lz, 'vehicle', who, c.A.x + c.x, c.A.y + c.y, c.A.z + c.z);
}
// One contact is one hit, however long it lasts. The pushes of its steps and points are added up, a steady push leaks away again, and the
// damage is that of the highest sum so far: rubbing on after a hit costs nothing more.
const leak = (z, t, h) => { if (t > h.top + .15) z.sum = max(0, z.sum - CR.steady * (t - z.t)); z.t = t; };
function hurt(v, dv, speed, place, wheel, lx, lz, other, who, x, y, z) {
  const T = table(v), H = v.hits ||= [], t = v.clock || 0; let h = null; for (let i = H.length - 1; i >= 0 && i > H.length - 5; i--) if (H[i].other === other && H[i].who === who && t - H[i].last < .3) { h = H[i]; break; }
  if (!h) { if (dv < .02) return; h = note(v, other, who, place, wheel, x, y, z); h.all = { sum: 0, peak: 0, w: 0, t }; h.top = t; } h.last = t; if (speed > h.v) { h.v = speed; h.top = t; h.place = place; h.wheel = wheel; h.x = x; h.y = y; h.z = z; }
  if (speed > .8) { v.impact = max(v.impact || 0, speed); if (speed > 1.5 && !h.counted) { h.counted = true; v.impacts++; } }
  const key = wheel >= 0 ? 'w' + wheel : place, Z = h.zones[key] ||= { sum: 0, peak: 0, w: 0, t }, w = clamp((h.v - CR.soft[0]) / (CR.soft[1] - CR.soft[0]), 0, 1), grow = q => { leak(q, t, h); q.sum += dv; const a = q.peak, u = q.w; q.peak = max(a, q.sum); q.w = w; return [a, u]; }, [a, wa] = grow(Z), b = Z.peak;
  const F = v.health ||= G.freshHealth(), had = [F.fwing, F.rwing, ...F.susp], cost = (r, k = 1) => w * lost(r, b * k) - wa * lost(r, a * k), bend = (i, k) => { F.susp[i] = max(0, F.susp[i] - cost(T.susp, k)); }, wide = min(1, abs(lx) / max(.2, v.V.tw[0] / 2));
  if (wheel >= 0) bend(wheel, 1); else if (place === 'front') { F.fwing = max(0, F.fwing - cost(T.fwing)); bend(lx < 0 ? 0 : 1, .25 + .4 * wide); bend(lx < 0 ? 1 : 0, .15); } else if (place === 'rear') { F.rwing = max(0, F.rwing - cost(T.rwing)); bend(lx < 0 ? 2 : 3, .25 + .4 * wide); bend(lx < 0 ? 3 : 2, .15); }
  else if (place === 'left' || place === 'right') { const f = clamp(.5 - lz / v.V.base, 0, 1), r = place === 'left' ? 0 : 1; bend(r, .75 * f); bend(2 + r, .75 * (1 - f)); }
  [F.fwing, F.rwing, ...F.susp].forEach((k, i) => { if (k <= 0 && had[i] > 0) h.broke.push(i < 2 ? ['fwing', 'rwing'][i] : 'susp' + (i - 2)); });
  // the whole vehicle
  const lim = place === 'front' ? T.front : place === 'rear' ? T.rear : place === 'top' ? T.top : T.side, [d0, w0] = grow(h.all), u0 = w0 * d0 / lim, u = w * (h.dv = h.all.peak) / lim, g = k => max(0, min(k, 1) - .6) * .9; F.body = clamp(F.body - max(0, min(u, 1) - .3) * .7 + max(0, min(u0, 1) - .3) * .7, 0, F.body);
  if (v.state === 'crashed') return; v.damage += max(0, g(u) - g(u0));
  if (u >= 1 || v.damage >= 1) v.crash(u >= 1 ? `Hit another vehicle at ${(h.v * KMH).toFixed(0)} km/h.` : 'Too many hard hits. The suspension broke.', h.dv * 1.3);
}
// Hits that ground.js finds itself: rocks (wheel 0..3, or 4 and up for the frame) and hard landings. They bend parts, bang() decides about the crash.
G.knock = (v, other, speed, wheel, x, y, z) => {
  const T = table(v), t = v.clock || 0, H = v.hits ||= []; let h = null; for (let i = H.length - 1; i >= 0 && i > H.length - 4; i--) if (H[i].other === other && t - H[i].last < .25) { h = H[i]; break; }
  if (!h) { if (speed < 1.5) return; const M = v.M, a = (x - v.cx) * M[0] + (z - v.cz) * M[2], b = (x - v.cx) * M[6] + (z - v.cz) * M[8]; h = note(v, other, null, other === 'ground' ? 'under' : wheel < 4 ? wheel < 2 ? 'front' : 'rear' : abs(b) > abs(a) ? b < 0 ? 'front' : 'rear' : a < 0 ? 'left' : 'right', wheel < 4 && other !== 'ground' ? wheel : -1, x, y, z); }
  h.last = t; if (speed <= h.v) return; const a = h.v, F = v.health, k = .5; h.v = speed; h.dv = speed * k; if (other === 'ground' || !F) return;      // about half the closing speed is taken up when one corner hits
  if (wheel < 4) { const p = F.susp[wheel]; F.susp[wheel] = max(min(p, .12), p - lose(T.susp, a * k, speed * k)); } else if (h.place === 'front') { F.fwing = max(0, F.fwing - lose(T.fwing, a * k, speed * k)); if (F.fwing <= 0 && !h.broke.includes('fwing')) h.broke.push('fwing'); }
};
// Bent or missing wheels: less grip and more drag on that corner, so the vehicle pulls to that side. Called each step after the ground was read.
G.limp = v => { const S = v.health && v.health.susp; if (!S) return; for (let i = 0; i < 4; i++) { const k = 1 - S[i]; if (k <= 0) continue; const w = v.wheels[i]; if (S[i] <= 0) { w.mu *= .5; w.roll += .22; } else { w.mu *= 1 - .08 * k; w.roll += .025 * k; } } };

// Sound and camera shake for the vehicle you drive, in proportion to the hit. Called once a frame; true when a new hit was felt.
const felt = new WeakMap();
G.crashFeel = (v, audio, cams) => {
  if (!v.hits) return false; const f = felt.get(v) || { n: v.hitCount || 0, dv: 0 }; felt.set(v, f); let big = 0; for (const h of v.hits) { if (h.n < f.n) continue; if (h.n > f.n) { f.n = h.n; f.dv = 0; } if (h.dv > f.dv * 1.4 + .4) { big = max(big, h.dv - f.dv); f.dv = h.dv; } }
  if (big) { audio?.hit(clamp(big / 9, .06, 1)); cams?.bump(clamp(big * .022, .004, .22)); } const s = G.scraping(v); audio?.scrape?.(s ? min(1, s.v / 22) : 0, s && s.metal ? 'metal' : 'soft'); return big > 0; };
// What the vehicle is being dragged along right now, or null: { x, y, z, v (m/s), metal }
G.scraping = v => { const t = (v.clock || 0) - .03, r = v.rub && v.rub.t > t && v.rub.v > 2 ? v.rub : null, g = v.grind && v.grind.t > t ? v.grind : null; return r && (!g || r.v > g.v) ? r : g ? Object.assign(g, { metal: true, on: 'ground' }) : null; };

// ---------- words for the display ----------
const PART = { fwing: { quad: 'front cover', buggy: 'front cover' }, rwing: { quad: 'rear mudguards', buggy: 'rear panels' } }, WHERE = ['front left', 'front right', 'rear left', 'rear right'];
G.partName = (kind, p) => p.startsWith('susp') ? WHERE[+p[4]] + ' wheel' : PART[p]?.[kind] || PART[p]?.buggy || p;
// The worst damage in a few words, '' when all is well. H: health
G.damageWord = (H, kind = 'buggy') => { if (!H) return ''; const S = H.susp || [], n = S.filter(x => x <= 0).length, W = p => G.partName(kind, p), up = s => s[0].toUpperCase() + s.slice(1), low = min(...S, 1);
  return n > 1 ? n + ' wheels off' : n ? up(W('susp' + S.findIndex(x => x <= 0))) + ' off' : H.fwing < .35 ? up(W('fwing')) + ' broken' : H.rwing < .35 ? up(W('rwing')) + ' broken' : low < .35 ? up(W('susp' + S.indexOf(low))) + ' bent' : min(H.fwing, H.rwing) < .8 ? up(W(H.fwing <= H.rwing ? 'fwing' : 'rwing')) + ' damaged' : H.body < .5 ? 'Bodywork damaged' : low < .8 ? 'Wheel scraped' : ''; };
G.hitText = (v, h) => { if (!h) return ''; const at = h.wheel >= 0 ? `with the ${WHERE[h.wheel]} wheel` : { front: 'with the front', rear: 'from behind', left: 'on the left side', right: 'on the right side', top: 'on the roof', under: 'from below' }[h.place], what = h.other === 'vehicle' ? 'Contact with another vehicle' : h.other === 'rock' ? 'Hit a rock' : 'Hit the ground';
  return `${what} ${h.other === 'ground' ? '' : at + ' '}at ${(h.v * KMH).toFixed(0)} km/h.` + (h.broke.length ? ` Lost: ${h.broke.map(p => G.partName(v.kind, p)).join(', ')}.` : ''); };
G.crashTools = { motion: v => motion(body(v)), hullOf, points: () => nc, contacts: () => C.slice(0, nc) };      // for tests
}
