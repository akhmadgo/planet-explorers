// Shared by the race tests and tools: loads the game's pure scripts in Node, reads PNG files, runs one event headless.
const fs = require('fs'), path = require('path'), zlib = require('zlib'), vm = require('vm');
const ROOT = path.join(__dirname, '..');
// Other builders' files are read from the last commit, never from their half-edited working copies. RACE_LIVE=1 reads the disk.
const mine = f => /^(js\/(race|events)\.js|tests\/)/.test(f);
const git = (...a) => { try { return require('child_process').execFileSync('git', ['-C', ROOT, ...a], { maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] }); } catch (e) { return null; } };
const bytes = f => mine(f) || process.env.RACE_LIVE ? (fs.existsSync(path.join(ROOT, f)) ? fs.readFileSync(path.join(ROOT, f)) : null) : git('show', 'HEAD:' + f);
globalThis.G ??= {};
const has = f => !!bytes(f);
const load = f => { const b = bytes(f); if (b) vm.runInThisContext(b.toString('utf8'), { filename: f }); };
['js/util.js', 'js/sim.js', 'js/worlds.js', 'js/circuit.js', 'js/ground.js', 'js/formula.js', 'js/crash.js', 'js/race.js', 'js/racing.js', 'js/events.js', 'js/europa.js'].forEach(load);

function readPng(file) {
  const b = bytes(path.relative(ROOT, path.resolve(ROOT, file))); let p = 8, w, h, bits, type; const idat = []; let pal;
  while (p < b.length) { const n = b.readUInt32BE(p), t = b.toString('latin1', p + 4, p + 8), d = b.subarray(p + 8, p + 8 + n); if (t === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); bits = d[8]; type = d[9]; } else if (t === 'PLTE') pal = d; else if (t === 'IDAT') idat.push(d); p += 12 + n; }
  const ch = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type]; if (bits !== 8) throw new Error('8-bit PNG only: ' + file);
  const r = zlib.inflateSync(Buffer.concat(idat)), L = w * ch, o = Buffer.alloc(L * h);
  for (let y = 0; y < h; y++) {
    const f = r[y * (L + 1)], s = y * (L + 1) + 1, q = y * L;
    for (let x = 0; x < L; x++) {
      const a = x >= ch ? o[q + x - ch] : 0, u = y ? o[q + x - L] : 0, c = y && x >= ch ? o[q + x - L - ch] : 0; let v = r[s + x];
      if (f === 1) v += a; else if (f === 2) v += u; else if (f === 3) v += a + u >> 1; else if (f === 4) { const e = a + u - c, pa = Math.abs(e - a), pb = Math.abs(e - u), pc = Math.abs(e - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? u : c; }
      o[q + x] = v;
    }
  }
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) { const s = i * ch, t = i * 4; if (type === 3) { data[t] = pal[o[s] * 3]; data[t + 1] = pal[o[s] * 3 + 1]; data[t + 2] = pal[o[s] * 3 + 2]; } else if (ch < 3) data[t] = data[t + 1] = data[t + 2] = o[s]; else { data[t] = o[s]; data[t + 1] = o[s + 1]; data[t + 2] = o[s + 2]; } data[t + 3] = ch === 4 ? o[s + 3] : 255; }
  return { width: w, height: h, data };
}
const cache = {};
const worldData = id => cache[id] ||= G.worldData(id, readPng);
const env = id => { const W = G.WORLDS[id]; return { g: W.g, rho: W.rho, a: W.a, wind: W.wind }; };
const stamp = () => ['js/ground.js', 'js/sim.js', 'js/worlds.js'].map(f => f.slice(3, -3) + ' ' + (String(git('log', '-1', '--format=%h', '--', f) || '').trim() || 'none')).join(', ');

// Runs an event with the player driven by the AI at a given skill. Keeps going until every rival is home when all is set.
async function run(def, { skill = 0.97, seed = 1, all = false, max = 700, each, assist } = {}) {
  const data = await worldData(def.world), ev = G.makeEvent(def, { data, env: env(def.world), seed, assist }), dt = 1 / 120, out = { nan: false, doneAt: null };
  const v = ev.player, prev = ev.units.map(u => [u.vehicle.x, u.vehicle.z]), top = ev.units.map(() => 0); let jumps = 0, air = 0, tele = 0, t = 0, hits = 0;
  // On the circuit a finished car is parked in the pits and Recover puts a car back on the road: those two moves are meant, all others count.
  const moved = new Set(); if (ev.racing) ev.units.forEach((u, q) => { const v = u.vehicle, f = v.recover; if (f) v.recover = function (...a) { moved.add(q); return f.apply(this, a); }; });
  for (; t < max; t += dt) {
    const gone = ev.units.map(u => !!u.gone);
    ev.step(dt, ev.state === 'done' ? null : ev.autopilot(skill));
    ev.units.forEach((u, q) => { const w = u.vehicle, d = Math.hypot(w.x - prev[q][0], w.z - prev[q][1]); if (d > 1.2 && !(ev.racing && (moved.has(q) || u.gone && !gone[q]))) tele++; prev[q] = [w.x, w.z]; if (!(Math.abs(w.x + w.y + w.z + (w.speed || 0)) < 1e6)) out.nan = true; top[q] = Math.max(top[q], w.speed || 0); });
    moved.clear(); if (v.airborne) air += dt; if (each) each(ev, t); if (out.nan) break;
    if (ev.state === 'done' && out.doneAt == null) out.doneAt = t;
    if (ev.state === 'done' && (!all || ev.rivals.every(r => r.finished))) break;
  }
  const a = ev.auto(skill);
  return Object.assign(out, { ev, result: ev.result, crashes: a.crashes, recoveries: a.recoveries, worst: a.worstStuck, tele, air, top: top[ev.units.findIndex(u => u.player)],
    rivals: ev.rivals.map((r, q) => ({ name: r.name, skill: r.skill, time: r.finished ? r.time : null, crashes: r.ai.crashes, rec: r.ai.recoveries, worst: r.ai.worstStuck })) });
}
module.exports = { ROOT, has, readPng, worldData, env, run, stamp, load };
