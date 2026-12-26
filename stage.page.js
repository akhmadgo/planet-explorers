// Runs inside the game page before the game's own scripts. Takes over the clock, the frame callbacks and the dice, so every picture is
// drawn at an exact moment and a take can be repeated. Everything visible is the game's own rendering of the game's own simulation.
(() => {
  const real = { raf: requestAnimationFrame.bind(window), now: performance.now.bind(performance), rnd: Math.random };
  let now = 1000, q = [], seed = 1, live = false; const S = window.STAGE = { real, H: {}, dir: null, tele: [], hits: [], t: 0 };
  performance.now = () => now; window.requestAnimationFrame = f => { q.push(f); return q.length; }; window.cancelAnimationFrame = () => {};
  let a = 1; S.seed = n => { a = n >>> 0 || 1; }; Math.random = () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  let tk = 0; const tickers = new Set();
  S.tick = dt => { now += dt * 1000; if (++tk % 2 === 0) for (const f of [...tickers]) try { f(); } catch (e) { console.error(e); } const l = q; q = []; for (const f of l) try { f(now); } catch (e) { console.error(e); } }; S.now = () => now;
  // the menus' event handlers, so that a race can be started without clicking
  const G0 = window.G = {}; let mk; Object.defineProperty(G0, 'makeUI', { configurable: true, get: () => mk && (el => { const u = mk(el), on = u.on; u.on = (n, f) => { (S.H[n] ||= []).push(f); return on(n, f); }; return u; }), set: f => { mk = f; } });
  const sleep = ms => new Promise(r => setTimeout(r, ms)), until = async (f, ms = 120000) => { const t0 = Date.now(); while (!f()) { if (Date.now() - t0 > ms) throw Error('timeout: ' + f + ' ' + (window.__t?.errors || []).join('|')); await sleep(25); } };
  Object.assign(S, { sleep, until });
  S.settings = o => { Object.assign(G.settings, { muted: false, volume: .8, quality: 'high', help: 'off', hints: false, netNote: true, name: 'Ann' }, o); };
  // ---------- starting things ----------
  S.race = async (id, { vehicle, quali = false, change = {}, help = 'off' } = {}) => {
    const def = { ...G.EVENTS.find(e => e.id === id), ...change }; S.settings({ help }); __t.ui.show('loading', { def, progress: 0 }); S.H.start[0]({ def, vehicle: vehicle || def.vehicle, quali });
    await until(() => __t.ui.playing && __t.run?.ev && __t.run.shown === false); S.hook(); return __t.run;
  };
  S.explore = async d => { S.settings(); __t.explore(typeof d === 'string' ? __t.mdef(d) : { id: 'explore-' + d.world, kind: 'explore', name: 'Explore', ...d }); await until(() => __t.ui.playing && __t.run?.ex); S.hook(); return __t.run; };
  S.hook = () => {
    const W = __t.world, C = __t.cams, cam = __t.cam; if (!W.__up) { W.__up = W.update; W.update = (c, f, dt) => W.__up(c, S.focus ? S.focus() || f : f, dt); }
    if (!C.__up) { C.__up = C.update; C.update = (dt, ...r) => { if (!S.dir) return C.__up(dt, ...r); cam.clearViewOffset(); if (cam.near !== .08) cam.near = .08; cam.up.set(0, 1, 0); S.dir(cam, dt); cam.updateProjectionMatrix(); cam.updateMatrixWorld(); }; }
    const A = __t.audio; if (!A.__set) { A.__set = A.set; A.set = o => S.listen(o); for (const k of ['hit', 'scrape', 'beep']) { const f = A[k].bind(A); A[k] = (...a) => { S.hits.push([S.t, k, ...a]); f(...a); }; } }
    const r = __t.run; if (r?.line && !r.line.__up && !S.showLine) { r.line.__up = r.line.update; r.line.update = () => r.line.__up('off'); }
  };
  // ---------- what the sound needs, one row a picture ----------
  const n3 = v => Number.isFinite(v) ? Math.round(v * 1e4) / 1e4 : undefined;
  const row = v => { const o = { kind: v.kind, state: v.state, grounded: v.grounded, boost: v.boost ? { on: !!v.boost.on } : undefined, craft: v.craft ? { rpm: n3(v.craft.rpm) } : undefined, wheels: v.wheels?.map(w => ({ contact: !!w.contact, travel: n3(w.travel) })) }; for (const k of ['x', 'y', 'z', 'vx', 'vy', 'vz', 'yaw', 'speed', 'revs', 'gear', 'shiftT', 'load', 'slip', 'soft', 'brake', 'rpm', 'gait']) o[k] = n3(v[k]); return o; };
  const ids = new WeakMap(); let idn = 0;
  S.listen = ({ vehicles, player, camera, world }) => { if (!player) return; const id = v => ids.get(v) || (ids.set(v, ++idn), idn), l = [...new Set([player, ...(vehicles || [])])].filter(Boolean), e = camera.matrixWorld.elements; let soft; try { soft = world.surface(player.x, player.z).soft; } catch {} S.tele.push({ t: S.t, me: id(player), soft: n3(soft), cam: [e[12], e[13], e[14], e[0], e[2]].map(n3), v: l.map(v => ({ id: id(v), ...row(v) })) }); };
  // a wire inside this browser in the place of the internet: same messages, same order, other pages of the same browser only
  S.netPatch = async () => {
    const N = G.Net, bc = new BroadcastChannel('wire'), my = Math.random().toString(36).slice(2) + real.now(), links = new Map(), PUB = N.PUBLIC;
    const link = (id, to) => { const l = { pid: 'p' + to, closed: false, onmsg() {}, onfast() {}, onclose() {}, send: d => bc.postMessage({ id, to, k: 'm', d }), fast: d => bc.postMessage({ id, to, k: 'f', d }), close() { if (l.closed) return; l.closed = true; bc.postMessage({ id, to, k: 'x' }); l.onclose(); } }; links.set(id, l); return l; };
    let take = null; const wire = { pid: 'p' + my, closed: false, onlink: l => l.close(), close() {}, dial: async () => { const id = 'l' + my; let ok; const p = new Promise(r => ok = r); wire.up = ok; bc.postMessage({ k: 'dial', id, from: my }); const to = await p; return link(id, to); } };
    bc.onmessage = ({ data: q }) => { if (q.k === 'dial') { if (!take) return; bc.postMessage({ k: 'up', id: q.id, to: q.from, from: my }); return take(link(q.id, q.from)); } if (q.to !== my) return; if (q.k === 'up') return wire.up(q.from); const l = links.get(q.id); if (!l) return; if (q.k === 'm') l.onmsg(q.d); else if (q.k === 'f') l.onfast(q.d); else { l.closed = true; l.onclose(); } };
    N.peerHost = async () => { take = l => wire.onlink(l); return { code: 'PLANETRACERS', wire }; }; N.peerJoin = async () => ({ wire, link: await wire.dial() }); N.keepLink = () => ({ close() {} }); N.invite = c => PUB + '#room=' + c; N.ticker = f => { tickers.add(f); return () => tickers.delete(f); };
  };
  S.blind = b => { const R = __t.R; R.__r ||= R.render; R.render = b ? () => {} : R.__r; };
  // ---------- moving cars about ----------
  S.fast = (sec, each) => { const r = __t.run, ev = r.ev; for (let i = 0; i < Math.round(sec * 120); i++) { ev.step(1 / 120, ev.autopilot(__t.auto || .95)); if (each?.(ev, i) === false) break; } };
  S.until = (f, max = 200) => { const r = __t.run, ev = r.ev; let i = 0; for (; i < max * 120 && !f(ev); i++) ev.step(1 / 120, ev.autopilot(__t.auto || .95)); return i / 120; };
  // puts a unit at speed on the course: s metres after the start line, d metres right of the middle
  S.put = (u, s, d, speed, turn = 0) => { const v = u.vehicle, p = G.Circuit.place(s, d), yaw = p.yaw + turn; (v.place ? v.place(p.x, p.z, yaw) : v.reset(p.x, p.z, yaw)); v.vx = -Math.sin(yaw) * speed; v.vz = -Math.cos(yaw) * speed; v.vy = 0; (v.wheels || []).forEach(w => { if (w.r) w.omega = speed / w.r; }); if (v.kind === 'formula') { v.gear = Math.max(1, Math.min(8, Math.round(speed / 11))); } u.px = v.x; u.py = v.y; u.pz = v.z; };
  S.gnd = (x, z) => __t.world.ground(x, z);
  S.on = (s, d, h = 0) => { const p = G.Circuit.place(s, d); return [p.x, S.gnd(p.x, p.z) + h, p.z]; };
  S.s = v => G.Circuit.near ? __t.run.ev.units.find(u => u.vehicle === v)?.sx : 0;
  // ---------- cameras ----------
  const V = () => new G.THREE.Vector3(); let sm = {};
  S.cam = {
    reset() { sm = {}; },
    look(cam, p, t, fov, roll = 0) { cam.position.set(...p); const g = S.gnd(p[0], p[2]) + (S.low ?? .16); if (cam.position.y < g) cam.position.y = g; cam.fov = fov; cam.lookAt(t[0], t[1], t[2]); if (roll) cam.rotateZ(roll); },
    smooth(k, v, rate, dt) { const o = sm[k]; if (!o) return sm[k] = v.slice(); const e = 1 - Math.exp(-dt * rate); for (let i = 0; i < v.length; i++) o[i] += (v[i] - o[i]) * e; return o; },
    // a point fixed to a car: right, up, back in metres, turned with its heading only
    by(v, r, u, b) { const s = Math.sin(v.yaw), c = Math.cos(v.yaw); return [v.x + c * r + s * b, v.y + u, v.z - s * r + c * b]; },
    shake(cam, k) { const t = S.t * 60; cam.position.x += k * Math.sin(t * .9) * Math.sin(t * .37); cam.position.y += k * Math.sin(t * 1.13 + 1) * Math.sin(t * .29); }
  };
  // ---------- pictures ----------
  let buf = null;
  S.grab = () => { const g = __t.R.getContext(), w = g.drawingBufferWidth, h = g.drawingBufferHeight; g.bindFramebuffer(g.FRAMEBUFFER, null); if (!buf || buf.length !== w * h * 4) buf = new Uint8Array(w * h * 4); g.readPixels(0, 0, w, h, g.RGBA, g.UNSIGNED_BYTE, buf); return buf; };
  S.setup = async name => {
    const sh = SHOTS[name]; S.seed(sh.seed || 7); S.tele = []; S.hits = []; S.dir = S.focus = null; S.ears = sh.ears; S.low = undefined; S.t = -99; S.cam.reset();
    document.documentElement.classList.add('film'); const st = document.getElementById('film-css') || document.head.appendChild(Object.assign(document.createElement('style'), { id: 'film-css' })); st.textContent = sh.css ?? '#ui{display:none!important}';
    await document.fonts.ready; await sh.setup(S); S.cur = sh; const pre = Math.round((sh.pre ?? .6) * 60); for (let i = -pre; i < 0; i++) { S.t = i / 60; sh.each?.(S.t, S); S.tick(1 / 60); } return { dur: sh.dur, err: __t.errors };
  };
  S.step = (i, fps = 60) => { S.t = i / fps; S.cur.each?.(S.t, S); const n = Math.round(60 / fps); for (let k = 0; k < n; k++) { S.tick(1 / 60); } };
  // frames a..b, every `skip`th one is sent to the server
  // With blur, a picture is the average of five moments of the game inside 1/100 s, as a film camera's open shutter would see it.
  let sum = null; S.film = async (name, a, b, skip = 1, blur = false) => { for (let i = a; i < b; i++) { let p; if (!blur || i % skip) { S.step(i); if (i % skip) continue; p = S.grab(); }
      else { for (let k = 0; k < 6; k++) { S.t = (i + (k < 5 ? k / 8 : 7 / 8)) / 60; S.tick(k < 5 ? 1 / 480 : 3 / 480); if (k === 5) break; const g = S.grab(); if (!k) { if (!sum || sum.length !== g.length) sum = new Uint16Array(g.length); sum.set(g); } else for (let j = 0, n = g.length; j < n; j++) sum[j] += g[j]; } p = new Uint8Array(sum.length); for (let j = 0, n = p.length; j < n; j++) p[j] = (sum[j] + 2) / 5; }
      const r = await fetch('/__frame?shot=' + name, { method: 'POST', body: p }); if (!r.ok) throw Error('frame refused'); } return __t.errors; };
})();
