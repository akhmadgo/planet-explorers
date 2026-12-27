const fs = require('fs'), path = require('path'), readPng = require('./readpng.cjs'); const root = path.join(__dirname, '..');
for (const f of ['util', 'worlds']) require(path.join(root, 'js', f + '.js'));
let bad = 0; const ok = (c, m) => { if (!c) { bad++; console.log('  FAIL ' + m); } };
(async () => { require(path.join(root, 'js', 'europa.js')); for (const id of ['mars', 'moon', 'earth', 'titan', 'proxima', 'europa']) { const W = G.WORLDS[id], t0 = performance.now(), w = await G.worldData(id, readPng), ms = performance.now() - t0, r = G.rng(5), P = () => (r() * 2 - 1) * 1480;
  ok(w.H.every(Number.isFinite) && w.HF.every(Number.isFinite), id + ' heights finite'); let jump = 0, lo = 1e9, hi = -1e9, sl = [], s0 = 1, s1 = 0, n = 0;
  for (let i = 0; i < 40000; i++) { const x = P(), z = P(), h = w.ground(x, z), a = r() * 6.283, d = Math.abs(w.ground(x + Math.cos(a) * .001, z + Math.sin(a) * .001) - h); jump = Math.max(jump, d); lo = Math.min(lo, h); hi = Math.max(hi, h);
    const q = w.normal(x, z); if (Math.abs(Math.hypot(...q) - 1) > 1e-6 || !(q[1] > 0)) n++; sl.push(Math.acos(q[1]) * 57.3); const s = w.surface(x, z); s0 = Math.min(s0, s.soft); s1 = Math.max(s1, s.soft); if (!(s.mu > .3 && s.mu < 1 && s.roll > .01 && s.roll < .3 && s.soft >= 0 && s.soft <= 1)) n++; }
  sl.sort((a, b) => a - b); ok(jump < .006, id + ' ground is continuous, biggest step over 1 mm ' + jump); ok(n === 0, id + ` normals and surface in range (${n} bad)`);
  let seam = 0; for (let x = -1536; x < 1536; x += 7) for (const e of [[x, 1536], [x, -1536], [1536, x], [-1536, x]]) seam = Math.max(seam, Math.abs(w.ground(e[0] * .99999, e[1] * .99999) - w.ground(e[0] * 1.00001, e[1] * 1.00001))); ok(seam < .15, id + ' seam ' + seam);
  for (const [x, z] of [[9000, 200], [-20000, 9], [1e5, 1e5]]) ok(Number.isFinite(w.ground(x, z)), id + ' finite outside');
  const w2 = await G.worldData(id, readPng), A = w.rocks(100, -200, 300), key = l => l.map(o => [o.x, o.z, o.r, o.h].join()).sort().join('|'); w2.rocks(-900, 900, 500); ok(key(A) === key(w2.rocks(100, -200, 300)), id + ' rocks are the same every time');
  const all = w.rocks(0, 0, 2300); ok(all.length > 50 && all.every(o => o.r >= .25 && o.h > 0 && Number.isFinite(o.x + o.z)), id + ' rocks sane ' + all.length); for (const o of all.slice(0, 200)) ok(w.rocks(o.x, o.z, .1).includes(o), id + ' small query finds rock');
  const t1 = performance.now(); for (let i = 0; i < 1e5; i++) w.rocks(P(), P(), 7); const rq = (performance.now() - t1) / 100;
  if (!W.build) { const u = await G.unpng(fs.readFileSync(path.join(root, `data/${id}/height-far.png`))), v = await readPng(`data/${id}/height-far.png`); ok(Buffer.compare(Buffer.from(u.data), Buffer.from(v.data)) === 0, id + ' browser and Node PNG readers agree'); }
  const mb = fs.readdirSync(path.join(root, 'data', id)).reduce((s, f) => s + fs.statSync(path.join(root, 'data', id, f)).size, 0); ok(mb <= 5.25e6, id + ' data size ' + mb);
  ok(W.sources.length && W.estimates.length && W.g > 0, id + ' sources');
  console.log(`${id}: height ${lo.toFixed(1)}..${hi.toFixed(1)} m, slope median ${sl[20000].toFixed(1)} 99% ${sl[39600].toFixed(1)} deg, soft ${s0.toFixed(2)}..${s1.toFixed(2)}, ${all.length} solid (${w.plants} plants), rock query ${rq.toFixed(2)} us, air ${W.rho.toFixed(4)} kg/m3, sound ${W.a.toFixed(0)} m/s, ${(mb / 1e6).toFixed(2)} MB, load ${ms.toFixed(0)} ms`); }
  console.log(bad ? bad + ' FAILED' : 'worlds: all passed'); process.exit(bad ? 1 : 0); })();
