// Europa: ridged ice plains 45 degrees north, with Jupiter low in the sky. An invented place whose big shapes follow published measurements.
// The first half is pure (no THREE, no DOM): heights, frost, courses, world numbers, events. The second half draws the ice and the sky.
// Load after events.js. The game reads W.build, W.finish, W.make, W.look, W.sky and W.menu (see "worlds made in code" in terrain.js and ui.js).
//
// Two sets of coordinates: x east, z south as everywhere, and u, v along the valley. u points almost at Jupiter, v is to the right of u (north).
{ globalThis.G ??= {};
const { abs, min, max, hypot, floor, round, sqrt, exp, sin, cos, atan2, PI } = Math, clamp = (v, a, b) => v < a ? a : v > b ? b : v, rad = PI / 180;
const step = (a, b, v) => { const t = clamp((v - a) / (b - a || 1e-9), 0, 1); return t * t * (3 - 2 * t); }, mix = (a, b, t) => a + (b - a) * t;
const N = 1536, S = 2, HALF = N * S / 2, NF = 512, SF = 60;

// ---------- the sky, worked out for latitude 45 north ----------
// Europa always shows Jupiter the same face, so Jupiter stands still in the sky. hour: angle west of the meridian, the same for everything in the plane of the moons.
const LAT = 45, inSky = hour => { const l = LAT * rad, h = hour * rad; return { az: (180 + atan2(sin(h), cos(h) * sin(l)) / rad + 360) % 360, el: Math.asin(cos(l) * cos(h)) / rad }; };
const ORBIT = 671.1, IO_ORBIT = 421.8, away = 12, SKY = { jupiter: inSky(76), sun: inSky(-55), io: inSky(76 - away) };      // thousands of km. away: degrees between Io and Jupiter, chosen
SKY.jupiter.size = 2 * Math.asin(71.492 / ORBIT) / rad;                                                                       // 12.2 degrees
SKY.io.far = ORBIT * cos(away * rad) - sqrt(IO_ORBIT ** 2 - (ORBIT * sin(away * rad)) ** 2); SKY.io.size = 2 * Math.asin(1.8215 / SKY.io.far) / rad;   // Io on the near side of its orbit: 0.81 degrees
SKY.pole = { az: 0, el: LAT };
const AHEAD = SKY.jupiter.az - 15, TX = sin(AHEAD * rad), TZ = -cos(AHEAD * rad),                                                // the courses point a little left of Jupiter, so nothing on the screen covers it
  NX = -TZ, NZ = TX, xy = (u, v) => [u * TX + v * NX, u * TZ + v * NZ], uv = (x, z) => [x * TX + z * TZ, x * NX + z * NZ];

// ---------- noise ----------
const h3 = (i, j, k) => { let n = Math.imul(i, 374761393) + Math.imul(j, 668265263) + Math.imul(k, 2147483629); n = Math.imul(n ^ n >>> 13, 1274126177); return ((n ^ n >>> 16) >>> 0) / 4294967296; };
const vn = (x, y, k) => { const i = floor(x), j = floor(y); let u = x - i, v = y - j; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); return (h3(i, j, k) * (1 - u) + h3(i + 1, j, k) * u) * (1 - v) + (h3(i, j + 1, k) * (1 - u) + h3(i + 1, j + 1, k) * u) * v - .5; };

// ---------- landforms ----------
// Double ridge across q: crests at |q| = c, height h, outer flanks f wide, the groove between them g deep.
const double = (q, c, h, f, g, p = 1.35) => { const a = abs(q); return a < c ? h - g * (.5 + .5 * cos(PI * a / c)) : a < c + f ? h * (1 - (a - c) / f) ** p : 0; };
// The two big ridges beside the valley, at true scale: crest to crest 230 and 170 m, 135 and 80 m high, about 900 and 660 m wide.
const BIG = [{ v: 520, c: 115, h: 135, f: 330, g: 46, k: 1 }, { v: -430, c: 85, h: 80, f: 245, g: 30, k: 2 }];
// Small double ridges across the valley: the jumps of the buggy race. u of the middle, height, half distance between crests, flank length, how much they are skewed.
const JUMPS = [{ u: -420, h: 4.2, c: 10, f: 36, g: 1.6, k: .03 }, { u: -40, h: 5.4, c: 12, f: 42, g: 2.2, k: -.03 }, { u: 330, h: 6.2, c: 14, f: 46, g: 2.6, k: .02 }, { u: 700, h: 8, c: 17, f: 56, g: 3.2, k: 0 }];
const CHAOS = { u: -40, v: 1150, r: 330 }, CRACK = { u: 120, v: -1010, w: 86, d: 46 };

const HOPS = [{ s: .33, h: 2.0, l: 17 }, { s: .60, h: 2.4, l: 19 }];            // two low humps in the ice field, at shares of the lap
const LIP = 262;                                                // metres along the jump course to the lip
// ---------- courses: control points in u, v ----------
const wave = u => 11 * sin((u + 60) / 128) * step(-880, -560, u) * (1 - step(560, 700, u)) + 20 * sin(u / 250 + 1);
const COURSES = {
  valley: { closed: false, flat: 17, out: 64, bank: .16, pts: Array.from({ length: 55 }, (_, i) => { const u = -784 + i * 32; return [u, wave(u) - 8]; }) },
  chaos: { closed: true, flat: 12, out: 33, bank: .27, pts: Array.from({ length: 56 }, (_, i) => { const a = -i / 56 * 2 * PI - 1.2, r = 148 + 24 * sin(3 * a + .6) + 16 * sin(2 * a + 2); return [CHAOS.u + 1.22 * r * cos(a), CHAOS.v + .92 * r * sin(a)]; }) },
  leap: { closed: false, flat: 14, out: 46, bank: 0, pts: Array.from({ length: 27 }, (_, i) => [CRACK.u - 43 - LIP + i * 30, CRACK.v]) }
};
for (const c of Object.values(COURSES)) { c.points = c.pts.map(([u, v]) => xy(u, v).map(q => round(q * 10) / 10)); c.line = null; }
function trace(c) {                                              // samples every 1.5 m: place, direction, bend, distance along
  if (c.line) return c.line; const P = c.points, n = P.length, at = i => c.closed ? P[(i % n + n) % n] : P[clamp(i, 0, n - 1)], o = [];
  for (let i = 0; i < (c.closed ? n : n - 1); i++) { const a = at(i - 1), b = at(i), d = at(i + 1), e = at(i + 2), m = Math.ceil(hypot(d[0] - b[0], d[1] - b[1]) / 1.5); for (let j = 0; j < m; j++) { const t = j / m, f = q => .5 * (2 * b[q] + (d[q] - a[q]) * t + (2 * a[q] - 5 * b[q] + 4 * d[q] - e[q]) * t * t + (3 * b[q] - a[q] - 3 * d[q] + e[q]) * t * t * t); o.push({ x: f(0), z: f(1) }); } }
  const M = o.length, ix = i => c.closed ? (i % M + M) % M : clamp(i, 0, M - 1); let s = 0;
  o.forEach((p, i) => { const a = o[ix(i - 8)], b = o[ix(i + 8)], L = hypot(b.x - a.x, b.z - a.z) || 1; p.tx = (b.x - a.x) / L; p.tz = (b.z - a.z) / L; p.s = s; s += hypot(o[ix(i + 1)].x - p.x, o[ix(i + 1)].z - p.z); });
  o.forEach((p, i) => { const a = o[ix(i - 10)], b = o[ix(i + 10)]; p.k = (a.tx * b.tz - a.tz * b.tx) / 30; });                       // + bends right
  const k = o.map((_, i) => { let q = 0; for (let j = -14; j <= 14; j++) q += o[ix(i + j)].k; return q / 29; }); o.forEach((p, i) => p.k = k[i]); return c.line = o;
}

// ---------- the ground ----------
let made = null;
function build() {
  if (made) return made; const M = N * N, H = new Float32Array(M), soft = new Uint8Array(M), red = new Uint8Array(M), blue = new Uint8Array(M), HF = new Float32Array(NF * NF);
  // Slow noise once per 16 m, blended in between: the same shapes at a tenth of the work.
  const Q = N / 8 + 2, grid = f => { const g = new Float32Array(Q * Q); for (let j = 0; j < Q; j++) for (let i = 0; i < Q; i++) g[j * Q + i] = f((i * 8 - N / 2 + .5) * S, (j * 8 - N / 2 + .5) * S); return (i, j) => { const a = i >> 3, b = j >> 3, u = (i & 7) / 8, v = (j & 7) / 8, k = b * Q + a; return (g[k] * (1 - u) + g[k + 1] * u) * (1 - v) + (g[k + Q] * (1 - u) + g[k + Q + 1] * u) * v; }; };
  const roll = grid((x, z) => 10 * vn(x / 620, z / 620, 1) + 5 * vn(x / 210, z / 210, 2)), bend = grid((x, z) => 90 * vn(x / 900, z / 900, 3) + 26 * vn(x / 240, z / 240, 4)), rough = grid((x, z) => vn(x / 130, z / 130, 5)), tone = grid((x, z) => vn(x / 420, z / 420, 6) + .5 * vn(x / 130, z / 130, 7));
  // Chaos: plates of the old ridged surface, broken, tilted and frozen in again.
  const CELL = 74, plate = new Map(), cell = (i, j) => { const key = i * 512 + j; let c = plate.get(key); if (!c) { const up = h3(i, j, 24); plate.set(key, c = { u: (i + .18 + .64 * h3(i, j, 21)) * CELL, v: (j + .18 + .64 * h3(i, j, 22)) * CELL, h: up < .3 ? 0 : 7 + 17 * h3(i, j, 25) ** 1.4, a: (h3(i, j, 26) - .5) * .16, b: (h3(i, j, 27) - .5) * .16, dir: h3(i, j, 28) * PI, gap: 7 + 7 * h3(i, j, 29) }); } return c; };
  const course = nearest([COURSES.valley, COURSES.chaos, COURSES.leap]);
  for (let j = 0, k = 0; j < N; j++) for (let i = 0; i < N; i++, k++) {
    const x = (i - N / 2 + .5) * S, z = (j - N / 2 + .5) * S, u = x * TX + z * TZ, v = x * NX + z * NZ, b0 = bend(i, j), r0 = rough(i, j), d = course.d[k], near = d < 200 ? 1 - step(8, 60, d) : 0; let h = roll(i, j), rd = 0, bl = 0, sf = .18 + .5 * r0;
    // ridged plain: old small ridges in two directions, lower where the course goes
    const a1 = (v + b0 * .5) / 46, a2 = (u * .45 + v * .9 - b0) / 71, g1 = 1 - abs((a1 - floor(a1)) * 2 - 1), g2 = 1 - abs((a2 - floor(a2)) * 2 - 1), amp = 1 + 1.4 * r0, plains = (g1 * g1 * 2.4 + g2 * g2 * 3.4) * amp; let fine = plains;
    // the two big ridges
    let big = 0; for (const R of BIG) { const q = v - R.v - b0 * .55, w = 1 + .22 * sin(u / 310 + R.k * 2), a = double(q, R.c, R.h * w, R.f, R.g); if (a > 0) { big += a; const e = abs(q) - R.c, m = a / R.h; sf += .12 * m; rd = max(rd, .85 * step(R.f * .98, R.f * .5, e) * step(.0, .3, 1 - m) + .5 * (abs(q) < R.c * .5 ? 1 : 0)); fine *= 1 - .75 * min(1, m * 1.6); fine += m * 5 * abs(vn(u / 34, q / 120, 9)) * step(0, 40, e); } }
    h += big;
    // the valley floor is a band: smooth, darker, with fine lines along it. The jumps are small double ridges across it
    const band = 1 - step(66, 120, abs(v - 8 + b0 * .2)); if (band > 0) { fine *= 1 - .8 * band; const l = vn(v / 5 + b0 * .02, u / 900, 11) + .5 * vn(v / 14, u / 700, 12); rd = max(rd, band * (.42 + 1.1 * l)); }
    if (abs(v) < 260) for (const J of JUMPS) { const q = u - J.u - v * J.k, a = double(q, J.c, J.h, J.f, J.g, 1.5); if (a > 0) { const w = 1 - step(110, 230, abs(v)); h += a * w; rd = mix(rd, abs(q) < J.c ? .75 : .05, w * min(1, a / J.h * 1.4) * .8); sf = mix(sf, .1, w); } }
    // chaos
    const cu = u - CHAOS.u, cv = v - CHAOS.v, cr = hypot(cu / 1.25, cv) + 60 * vn(u / 160, v / 160, 13);
    if (cr < CHAOS.r + 50) { const inC = 1 - step(CHAOS.r - 10, CHAOS.r + 40, cr), ci = floor(u / CELL), cj = floor(v / CELL); let A = 1e9, B = 1e9, P = null; const wu = u + 9 * vn(u / 22, v / 22, 14), wv = v + 9 * vn(u / 22, v / 22, 15);
      for (let q = -1; q <= 1; q++) for (let p = -1; p <= 1; p++) { const c = cell(ci + p, cj + q), e = (wu - c.u) ** 2 + (wv - c.v) ** 2; if (e < A) { B = A; A = e; P = c; } else if (e < B) B = e; }
      const e = (sqrt(B) - sqrt(A)) * .5 - P.gap * .5, on = step(0, 8.5, e) * step(14, 25, d), pu = u - P.u, pv = v - P.v, s1 = (pu * cos(P.dir) + pv * sin(P.dir)) / 13, s2 = 1 - abs((s1 - floor(s1)) * 2 - 1), top = P.h + P.a * pu + P.b * pv + s2 * s2 * 1.5, bed = -7 + 1.7 * vn(u / 11, v / 11, 16) + 2.6 * vn(u / 31, v / 31, 17);
      const plateOn = P.h > 0 ? on : 0; h += mix(0, mix(bed * (1 - near * .3), top - 3, plateOn), inC); fine *= 1 - inC; rd = mix(rd, plateOn > .5 ? .05 : .62 + .5 * vn(u / 26, v / 26, 18), inC); bl = max(bl, inC * step(.05, .4, plateOn) * (1 - step(.6, .97, plateOn))); sf = mix(sf, plateOn > .5 ? .15 : .38, inC); }
    // the crack
    if (v < -640) { const q = u - CRACK.u - .18 * (v - CRACK.v) - 60 * vn(v / 260, 3, 19) * step(20, 120, abs(v - CRACK.v)) - 7 * vn(v / 26, 7, 20) * step(16, 60, abs(v - CRACK.v)), w = CRACK.w * (1 + .35 * vn(v / 300, 9, 23) * step(20, 120, abs(v - CRACK.v))) * step(-640, -790, v), e = w / 2 - abs(q);
      if (e > -26) { if (e > 0) { h -= CRACK.d * step(0, 17, e) * step(0, 30, w) * (1 + .3 * vn(u / 19, v / 23, 24)); bl = max(bl, step(0, 7, e)); rd *= 1 - step(0, 4, e); rd = max(rd, .8 * step(20, 34, e)); fine *= 1 - step(0, 6, e); } else rd = max(rd, .55 * (1 + e / 26)); } }
    H[k] = h + fine * (1 - .82 * near); soft[k] = 255 * clamp(sf - .1 * near, .02, 1); red[k] = 255 * clamp(rd + .30 * tone(i, j) * (1 - near * .5), 0, 1); blue[k] = 255 * bl;
  }
  // courses: smooth the way along, lean into the bends, and build the jump
  for (const C of [COURSES.valley, COURSES.chaos, COURSES.leap]) lay(H, course, C);
  for (let j = 0; j < NF; j++) for (let i = 0; i < NF; i++) HF[j * NF + i] = far((i - NF / 2 + .5) * SF, (j - NF / 2 + .5) * SF);
  { const near = (x, z) => H[clamp(round(z / S + N / 2 - .5), 0, N - 1) * N + clamp(round(x / S + N / 2 - .5), 0, N - 1)]; for (let j = 0; j < NF; j++) for (let i = 0; i < NF; i++) { const x = (i - NF / 2 + .5) * SF, z = (j - NF / 2 + .5) * SF, e = max(abs(x), abs(z)); if (e < HALF + 400) HF[j * NF + i] = mix(near(x, z), HF[j * NF + i], step(HALF, HALF + 400, e)); } }      // the coarse map starts from the edge of the sharp one
  return made = { H, HF, soft, red, blue, course };
}
// far away: double ridges at true scale in a few directions, and wide swells
const LINES = Array.from({ length: 26 }, (_, i) => { const a = i < 9 ? atan2(TZ, TX) + (h3(i, 1, 31) - .5) * .5 : h3(i, 1, 31) * PI, o = (h3(i, 2, 32) - .5) * 24000; return { nx: -sin(a), nz: cos(a), o: abs(o) < 2400 ? o + (o < 0 ? -2400 : 2400) : o, c: 100 + 160 * h3(i, 3, 33), h: 90 + 190 * h3(i, 4, 34), f: 420 + 520 * h3(i, 5, 35), k: i }; });
function far(x, z) { let h = 60 * vn(x / 5200, z / 5200, 41) + 30 * vn(x / 1700, z / 1700, 42) + 9 * vn(x / 420, z / 420, 43); const [u, v] = uv(x, z); let r = 0;
  for (const l of LINES) { const q = x * l.nx + z * l.nz - l.o + 420 * vn(u / 3800, v / 3800, 50 + l.k); r = max(r, double(q, l.c, l.h, l.f, l.h * .3)); } for (const R of BIG) r = max(r, double(v - R.v - 40 * vn(u / 1500, 4, 48), R.c, R.h, R.f, R.g)); return h + r; }
function nearest(list) {                                         // for every cell: distance to the closest course, which one and where along it
  const d = new Float32Array(N * N).fill(1e9), at = new Int32Array(N * N); list.forEach((C, n) => { const L = trace(C), R = C.out + 4, r = Math.ceil(R / S);
    L.forEach((p, q) => { const ci = round(p.x / S + N / 2 - .5), cj = round(p.z / S + N / 2 - .5); for (let j = max(0, cj - r); j <= min(N - 1, cj + r); j++) for (let i = max(0, ci - r); i <= min(N - 1, ci + r); i++) { const e = hypot((i - N / 2 + .5) * S - p.x, (j - N / 2 + .5) * S - p.z), k = j * N + i; if (e < d[k]) { d[k] = e; at[k] = n * 1e5 + q; } } }); });
  return { d, at, list }; }
// The jump: a hill to roll down, a kicker at the edge of the crack and a landing that falls away under you.
const leapY = s => { const top = 17, w = CRACK.w, down = top * (1 - step(20, LIP - 60, s)); if (s <= LIP) { const t = s - (LIP - 84), K = .165; return down + (t < 0 ? 0 : t < 56 ? K * (t / 2 - 28 / PI * sin(PI * t / 56)) : K * (t - 28)); } const e = s - LIP - w; return e < 0 ? 3 : e < 16 ? 1.5 : 1.5 - 9.5 * step(16, 250, e); };
function lay(H, F, C) {
  const L = trace(C), n = F.list.indexOf(C), M = L.length, ix = i => C.closed ? (i % M + M) % M : clamp(i, 0, M - 1), get = (x, z) => { const a = clamp(x / S + N / 2 - .5, 0, N - 1.01), b = clamp(z / S + N / 2 - .5, 0, N - 1.01), i = a | 0, j = b | 0, u = a - i, v = b - j, k = j * N + i; return (H[k] * (1 - u) + H[k + 1] * u) * (1 - v) + (H[k + N] * (1 - u) + H[k + N + 1] * u) * v; };
  const jump = C === COURSES.leap, W = C.closed ? 20 : jump ? 60 : 9, raw = L.map(p => { let q = 0; for (let e = -3; e <= 3; e++) q += get(p.x - p.tz * e * 3, p.z + p.tx * e * 3); return q / 7; }); let y = raw;
  for (let t = 0; t < 2; t++) { const s = [0]; const X = M + 2 * W; for (let i = 0; i < X; i++) s.push(s[i] + y[ix(i - W)]); y = y.map((_, i) => (s[i + 2 * W + 1 > X ? X : i + 2 * W + 1] - s[i]) / (min(X, i + 2 * W + 1) - i)); }
  if (C === COURSES.valley) { y = raw.map((q, i) => { let a = 0, b = 0; for (let e = -2; e <= 2; e++) { a += raw[ix(i + e)]; b++; } return a / b; }); }      // keep the small ridges sharp enough to jump from
  if (jump) { const base = y.reduce((a, b) => a + b, 0) / M; y = L.map(p => base * .75 + y[ix(round(p.s / 1.5))] * .25 + leapY(p.s)); }
  if (C.closed) y = y.map((q, i) => { for (const b of HOPS) { const e = L[i].s - b.s * L[M - 1].s; if (abs(e) < b.l) return q + b.h * (1 - (abs(e) / b.l) ** 1.12); } return q; });
  const over = p => jump && p.s > LIP && p.s < LIP + CRACK.w;
  for (let k = 0; k < H.length; k++) { const d = F.d[k]; if (d > C.out || (F.at[k] / 1e5 | 0) !== n) continue; const q = F.at[k] % 1e5, p = L[q], x = (k % N - N / 2 + .5) * S, z = ((k / N | 0) - N / 2 + .5) * S, lat = (x - p.x) * -p.tz + (z - p.z) * p.tx, along = (x - p.x) * p.tx + (z - p.z) * p.tz; if (over(p) || jump && (along < -3 || along > 3)) continue;
    const tilt = clamp(p.k * 62, -C.bank, C.bank), t = q + along / 1.5, i = floor(t), Y = mix(y[ix(i)], y[ix(i + 1)], t - i) - tilt * clamp(lat, -C.flat - 6, C.flat + 6); H[k] = mix(H[k], Y, 1 - step(C.flat, C.out * (C.closed ? .7 : 1), d)); }
}

// ---------- the world ----------
const friction = .74, g = 6.6743e-11 * 480e20 / 1560800 ** 2;                     // 1.315 m/s2
const W = G.WORLDS.europa = { id: 'europa', name: 'Europa', place: 'Ridged ice plains, 45° north (made-up ground)', measured: false, drone: false,
  blurb: 'An icy moon of Jupiter with an ocean under the ice. No air to speak of, about an eighth of Earth gravity, and ice as cold as -170 °C.',
  g, rho: 0, a: 0, tempC: -170, wind: 0, sun: { az: SKY.sun.az, el: SKY.sun.el }, palette: { ink: '#10161f', accent: '#8fd0ff' }, dust: 0xe9f2ff, dirt: .26,
  ground: { mu: friction, roll: .045, soft: .2 }, hard: [.78, .035], deep: [.56, .11], rock: { cell: 27, p: .42, min: .25, max: 1.5, k: 1.6 },
  data: { y0: 0, base: 0, step: .001, nf: NF, sf: SF, fbase: 0, fstep: .02, R: 1560800 }, build,
  finish(w) { const { course } = made, base = w.rocks, clear = o => { const i = clamp(round(o.x / S + N / 2 - .5), 0, N - 1), j = clamp(round(o.z / S + N / 2 - .5), 0, N - 1); return course.d[j * N + i] > 17 + o.r; }; w.rocks = (x, z, r) => base(x, z, r).filter(clear); w.red = made.red; return w; },
  sources: [
    { label: 'Gravity 1.315 m/s2, worked out from mass and radius, and the orbits of Europa and Io: NASA Jovian satellite fact sheet', url: 'https://nssdc.gsfc.nasa.gov/planetary/factsheet/joviansatfact.html' },
    { label: 'Size of Jupiter (it looks 12.2 degrees wide from here, 24 times our Moon) and sunlight of 50 W/m2, a 27th of ours: NASA Jupiter fact sheet', url: 'https://nssdc.gsfc.nasa.gov/planetary/factsheet/jupiterfact.html' },
    { label: 'Double ridges 0.2 to 4 km wide: Culha and others 2014', url: 'https://seismo.berkeley.edu/~manga/culhaetal2014.pdf' },
    { label: 'Ridge crests more than 300 m high, with valleys about 1.5 km wide: NASA Galileo picture PIA01664', url: 'https://photojournal.jpl.nasa.gov/catalog/PIA01664' },
    { label: 'Slopes inside double ridges mostly gentler than loose grains can hold: Dameron and Burr 2018', url: 'https://ui.adsabs.harvard.edu/abs/2018Icar..305..225D' },
    { label: 'Broken ice blocks usually 100 to 200 m high: Skjetne and others 2021', url: 'https://arxiv.org/abs/2104.12033' },
    { label: 'Ice sliding on ice at 77 to 115 K: friction 0.55 at low pressure, no change with temperature. Beeman, Durham and Kirby 1988', url: 'https://doi.org/10.1029/JB093iB07p07625' },
    { label: 'Radiation: about 5.4 sieverts a day on the surface, enough to kill a person within a day or so. JPL explains why it is so strong', url: 'https://www.jpl.nasa.gov/news/radiation-maps-of-jupiters-moon-europa-key-to-future-missions/' },
    { label: 'Picture of Jupiter in the sky: Cassini map PIA07782, NASA/JPL/Space Science Institute', url: 'https://photojournal.jpl.nasa.gov/catalog/PIA07782' }],
  estimates: ['The ground is generated by a program. No height map of Europa is sharp enough to drive on: the best pictures show a few metres per dot in very few places.', 'The two large ridges beside the valley have published sizes. The small ridges you jump over, the frost and the loose blocks are too small for any picture and are made up.', 'The broken ice field is a small copy: its blocks are 7 to 24 m high, real ones usually 100 to 200 m.', 'Tyre grip is 0.78 on bare ice and 0.56 in frost. We assume spiked tyres. Ice this cold is hard and has no wet film, so it is far less slippery than ice on a road.', 'The temperature is an estimate for daytime at this latitude.', 'The scene is drawn as bright as a camera set for this light would show it. The Sun gives a 27th of the light we get.', 'The orange lines and arrows are paint, put on the ice for the races.', 'Stars are drawn brighter than a camera would show them in sunlight.', 'The blue in shadows and cracks, the glints and the reddish colour of the bands are estimates based on Galileo pictures and on ice on Earth.', 'The suits, the driver and the vehicles would not survive the radiation for long. The game leaves that out.'],
  sky: SKY,
  menu: { photo: 'data/europa/menu.jpg', globe: 'data/europa/globe.jpg', size: .245, flat: ['#020308', '#0a0d16', '#b9c6d2', '#5a4a44'], air: 'None', drive: 'You weigh an eighth of your Earth weight, so every ridge becomes a long, slow jump. The ice is too cold to be slippery like a road in winter, but you still need far more room to turn and stop.' }
};
// Gates of the buggy race: one before each ridge, one well after the place where you land, one between. None where a car is still in the air.
const RIDGES = JUMPS.map(J => trace(COURSES.valley).reduce((a, p) => { const e = abs(uv(p.x, p.z)[0] - J.u); return e < a[0] ? [e, p.s] : a; }, [1e9, 0])[1]);
const GATES = RIDGES.flatMap((s, i) => [s - 62, s + 145, ...(RIDGES[i + 1] ? [(s + 145 + RIDGES[i + 1] - 62) / 2] : [])]).filter(s => s < trace(COURSES.valley).at(-1).s - 50); GATES.unshift(120, 205);
const line = (id, o) => ({ world: 'europa', needs: 0, laps: 1, points: COURSES[id].points, closed: COURSES[id].closed, ...o });
G.EVENTS?.push(
  line('valley', { id: 'europa-buggy', kind: 'race', vehicle: 'buggy', name: 'Between the ridges', brief: 'Race the buggy down an ice valley toward Jupiter and fly over four small ridges.', rivals: [['mira', .74], ['nadia', .5], ['tova', .1], ['otto', .06]], unit: 'place', medals: { gold: 1, silver: 2, bronze: 3 }, limit: 600, startS: 42, width: 30, gateAt: GATES, goBack: true, land: 12 }),
  line('chaos', { id: 'europa-quad', kind: 'race', vehicle: 'quad', name: 'Broken ice', brief: 'Race the quad bike once around a field of broken ice blocks, over two humps.', rivals: [['kesi', .7], ['rafa', .3], ['juno', 0]], unit: 'place', medals: { gold: 1, silver: 2, bronze: 3 }, limit: 600, width: 22, goBack: true, land: 5 }),
  line('leap', { id: 'europa-jump', kind: 'jump', vehicle: 'buggy', name: 'Over the crack', brief: 'Roll down the hill at full speed, fly across the crack and land on your wheels.', rivals: [], unit: 'm', medals: { gold: 178, silver: 160, bronze: 130 }, limit: 120, startS: 12, rampS: LIP - 2, runout: 12, width: 24, land: 16, gap: [LIP - 5, LIP + CRACK.w + 4] }),
  { id: 'europa-free', world: 'europa', kind: 'free', vehicle: 'quad', vehicles: ['quad', 'buggy'], name: 'Free roam', brief: 'Drive wherever you like, with no clock and no rivals.', needs: 0, laps: 0, rivals: [], unit: null, medals: null, start: xy(-760, 60).map(round), yaw: atan2(-TX, -TZ) });
// red-brown edges of the far ridges, for the colour of the far ground
const farRed = (x, z) => { const [u, v] = uv(x, z); let r = .28 + .5 * vn(x / 2600, z / 2600, 61) + .35 * vn(x / 700, z / 700, 62); for (const l of LINES) { const q = abs(x * l.nx + z * l.nz - l.o + 420 * vn(u / 3800, v / 3800, 50 + l.k)), e = l.c + l.f; r = max(r, .85 * step(e * 1.25, e * .8, q) * step(l.c * 1.1, e * .7, q)); } return clamp(r, 0, .9); };
G.Europa = { RIDGES, made: () => build(), farRed, SKY, COURSES, JUMPS, CHAOS, CRACK, LIP, xy, uv, trace, g };
}
// ============================================================ drawing ============================================================
{
const { min, max, hypot, floor, sin, cos, PI } = Math, W = G.WORLDS.europa, rad = PI / 180, clamp = (v, a, b) => v < a ? a : v > b ? b : v, byte = v => 255 * (v <= .0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - .055);
const toward = (o, T) => new T.Vector3(sin(o.az * rad) * cos(o.el * rad), sin(o.el * rad), -cos(o.az * rad) * cos(o.el * rad)), pic = (w, h, data) => ({ w, h, data, close() {} });
const ICE = [.62, .72, .80], FROST = [.84, .88, .92], RUST = [.36, .185, .10], DEEP = [.30, .50, .64];
// Colour of the ground, painted from the same maps the tyres use: r red-brown salts, b clean blue ice in cracks, soft = frost.
function pictures() {
  const M = G.Europa.made(), n = 1536, d = new Uint8Array(n * n * 4), lut = new Uint8Array(1024); for (let i = 0; i < 1024; i++) lut[i] = byte(i / 1023);
  for (let i = 0; i < n * n; i++) { const r = min(1, M.red[i] / 255 * 1.05), b = M.blue[i] / 255, s = M.soft[i] / 255; for (let q = 0; q < 3; q++) { let v = ICE[q] + (FROST[q] - ICE[q]) * min(1, s * 1.6); v += (RUST[q] - v) * r ** .85 * .9; v += (DEEP[q] - v) * b * .8; d[i * 4 + q] = lut[v * 1023 | 0]; } d[i * 4 + 3] = 255; }
  const F = 512, f = new Uint8Array(F * F * 4); for (let j = 0; j < F; j++) for (let i = 0; i < F; i++) { const r = G.Europa.farRed((i - F / 2 + .5) * 60, (j - F / 2 + .5) * 60), k = (j * F + i) * 4; for (let q = 0; q < 3; q++) f[k + q] = byte(.70 * ICE[q] + .3 * FROST[q] + (RUST[q] - ICE[q]) * r); f[k + 3] = 255; }
  return [pic(n, n, d), pic(F, F, f)];
}
W.look = { exp: 1.12, sun: [0xfffaf2, 5], hemi: [0x86a0c4, 0xb8c6d6, 1.45], env: .55, shade: 0, pen: .5, shadow: 1, sink: -3.5, ao: .45, disc: .999999, discC: [90, 88, 84], sky: null, floor: 0x8fa0b2,
  soil: '', contrast: 1, aAmp: 0, bAmp: .16, aB: 0, bB: .03, grit: .55, rock: [.62, .74, .86], gravel: 1, small: { size: .9, sand: 1.4, cap: 900 },
  bright: 'float moonK=1.;',
  defs: 'float glaze=0.;float h1(vec2 p){p=fract(p*vec2(.1031,.1030));p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.x);}' +
    // Long thin cracks in five directions, each with a low rim on both sides, like the double ridges in small. Some are missing, so no grid shows.
    'vec2 crackN=vec2(0.);vec2 lines(vec2 p,float dist){vec2 o=vec2(0.);crackN=vec2(0.);for(int i=0;i<5;i++){float a=float(i)*.83+.35,L=float(i)*6.1+15.;vec2 n=vec2(cos(a),sin(a)),t=vec2(-n.y,n.x);float s=dot(p,t),q=dot(p,n)/L+.10*sin(s*.031+float(i))+.035*sin(s*.11+float(i)*2.),c=floor(q),h=h1(vec2(c,float(i)*7.+3.));if(h<.42)continue;float e=(q-c-.5-(h-.7)*.8)*L,w=.05+.16*(h-.42)+dist*.0016;w*=.7+.6*h1(vec2(floor(s*.13),c));float x=abs(e);float k=1.-smoothstep(w*.6,w*1.5,x),r=smoothstep(w,w*1.8,x)*(1.-smoothstep(w*2.2,w*6.,x));o=max(o,vec2(k,r));crackN+=n*sign(e)*r;}return o;}',
  // Thin cracks through the ice, clean ice where the frost is thin, and frost that hides both. Drawn close to the car only.
  paint: `float fq=smoothstep(.10,.42,nt.b+d1.b*.45+d2.b*.12),fc=exp(-dist*.011),cl=smoothstep(.86,.60,wn.y);vec2 ck=lines(wp.xz+d1.xy*3.5,dist);ck*=fc*(1.-.45*fq)*(1.-.8*cl);
   if(cl>.01){float yy=wp.y+3.*(texture2D(tD,wp.xz*.004).b-.5),l1=texture2D(tD,vec2((wp.x+wp.z)*.0016,yy*.055)).b,l2=texture2D(tD,vec2((wp.x-wp.z)*.011,yy*.21)).b;float ly=(l1-.5)*1.5+(l2-.5)*.9;diffuseColor.rgb*=1.+cl*ly*vec3(.62,.46,.34);wn.y+=cl*ly*.55;}
   
   diffuseColor.rgb*=mix(vec3(.80,.92,1.03),vec3(1.),fq);diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.10,.27,.42),ck.x*.85)*(1.+ck.y*.22);glaze=(1.-fq)*(1.-ck.x);wn.xz*=mix(.5,1.,fq);wn.xz+=crackN*ck.y*.55;`,
  // Ice lets blue light through: shade is blue, not black. Grains of frost and patches of clean ice throw the Sun back.
  light: `float inSun=clamp(reflectedLight.directDiffuse.b/max(diffuseColor.b,.02)*1.6,0.,1.);reflectedLight.indirectDiffuse*=mix(vec3(.90,1.02,1.16),vec3(1.),inSun);reflectedLight.indirectDiffuse+=vec3(.004,.022,.040)*hol*(1.-inSun);
   vec3 sL=directionalLights[0].direction,vV=normalize(vViewPosition),hV=normalize(sL+vV);float vd=length(vViewPosition);reflectedLight.directDiffuse+=vec3(1.,.98,.94)*inSun*glaze*(pow(max(dot(normal,hV),0.),70.)*1.3+pow(max(dot(normal,hV),0.),9.)*.10);
   if(vd<60.){vec2 sc=floor(wp.xz*22.);float a=h1(sc),b=h1(sc+17.3),c=h1(sc+41.);vec3 gn=normalize(normal+(vec3(a,b,c)-.5)*1.5);float gl=pow(max(dot(gn,hV),0.),900.);vec2 pc=fract(wp.xz*22.)-.5;reflectedLight.directDiffuse+=vec3(1.,.97,.92)*gl*inSun*3.5*smoothstep(.5,.1,length(pc))*(1.-smoothstep(14.,60.,vd));}` };
function drawSky({ T, dome, SUN, own }) {
  const S = W.sky, pole = toward(S.pole, T), vs = 'varying vec3 n;varying vec2 q;void main(){n=normalize(mat3(modelMatrix)*normal);q=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);gl_Position.z=gl_Position.w*.999999;}', tail = '\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}';
  const ball = (o, frag, u, spin) => { const at = toward(o, T), m = new T.Mesh(own(new T.SphereGeometry(1, 64, 48)), own(new T.ShaderMaterial({ depthWrite: false, uniforms: { sun: { value: SUN }, eye: { value: at.clone().negate() }, ...u }, vertexShader: vs, fragmentShader: frag + tail }))); m.position.copy(at).multiplyScalar(960); m.scale.setScalar(960 * sin(o.size / 2 * rad)); m.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), pole).multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), spin)); m.renderOrder = 9.2; m.frustumCulled = false; dome.add(m); return m; };
  const map = own(new T.TextureLoader().load('data/europa/jupiter.jpg')); map.colorSpace = T.SRGBColorSpace; map.wrapS = T.RepeatWrapping; map.anisotropy = 8;
  const J = ball(S.jupiter, 'varying vec3 n;varying vec2 q;uniform vec3 sun,eye;uniform sampler2D map;void main(){vec3 k=texture2D(map,q).rgb;float l=max(dot(normalize(n),sun),0.),v=max(dot(normalize(n),eye),0.);gl_FragColor=vec4(k*1.35*pow(l,.8)*(.45+.55*pow(v,.45))*vec3(1.,.97,.92),1.);', { map: { value: map } }, 1.9); J.scale.y *= .935;
  ball(S.io, 'varying vec3 n;varying vec2 q;uniform vec3 sun,eye;float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5);}void main(){float l=max(dot(normalize(n),sun),0.);vec2 g=floor(q*vec2(16.,9.));vec3 k=mix(vec3(.80,.66,.30),vec3(.62,.36,.14),h(g)*.6);gl_FragColor=vec4(k*1.3*l,1.);', {}, 0);
}
// Paint on the ice: dashed lines along both sides of each course, arrows before every jump. Laid on the same ground the wheels touch.
function marks({ scene, data, own }) {
  const T = G.THREE, E = G.Europa, pos = [], quad = (a, b, c, d) => pos.push(...a, ...b, ...c, ...a, ...c, ...d);
  const strip = (L, half, jump) => { const at = (p, l, d = 0) => { const x = p.x - p.tz * l + p.tx * d, z = p.z + p.tx * l + p.tz * d; return [x, data.ground(x, z) + .05, z]; }, skip = p => jump && p.s > E.LIP - 1 && p.s < E.LIP + E.CRACK.w + 5;
    for (let i = 0; i + 1 < L.length; i++) { if (i % 8 > 4 || skip(L[i]) || skip(L[i + 1])) continue; for (const e of [-1, 1]) { const l = e * half; quad(at(L[i], l - .28), at(L[i], l + .28), at(L[i + 1], l + .28), at(L[i + 1], l - .28)); } }
    return s => { let i = L.findIndex(p => p.s >= s); if (i < 0) return; const p = L[i], n = 6; for (const e of [-1, 1]) for (let q = 0; q < n; q++) { const a = q / n, b = (q + 1) / n; quad(at(p, e * 4 * a, 4 - 4 * a), at(p, e * 4 * b, 4 - 4 * b), at(p, e * 4 * b, 2.6 - 4 * b), at(p, e * 4 * a, 2.6 - 4 * a)); } }; };
  const v = strip(E.trace(E.COURSES.valley), 15); for (const s of E.RIDGES) for (const d of [86, 74, 50]) v(s - d);
  strip(E.trace(E.COURSES.chaos), 11); const j = strip(E.trace(E.COURSES.leap), 12, true); for (const d of [110, 95, 80, 40, 28]) j(E.LIP - d); for (const d of [190, 215, 240]) j(E.LIP + d);
  const g = own(new T.BufferGeometry()); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.computeVertexNormals();
  const m = new T.Mesh(g, own(new T.MeshLambertMaterial({ color: 0xff6a14, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 }))); m.receiveShadow = true; scene.add(m); return null;
}
W.make = { pictures, sky: drawSky, draw: marks };
}
