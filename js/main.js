// Puts the parts together: loads a world, runs the event at a fixed 120 steps a second, draws it, and hands results to the menus.
(async () => {
G.ALL_OPEN = true;                                              // every mission and race can be started from the beginning; false brings the locks back

const STEP = 1 / 120, $ = id => document.getElementById(id), calm = matchMedia('(prefers-reduced-motion: reduce)');
const ui = G.makeUI($('ui')), audio = G.makeAudio(), S = G.settings; G.Career.load(); G.Story.load();
let R, pace, flat, cam, cams, pad, world = null, run = null, token = 0, last = 0, acc = 0, broken = 0;
const t = globalThis.__t = { get run() { return run; }, get world() { return world; }, ui, audio, auto: 0, speed: 1, frames: [], errors: [], input: null };
const fail = e => { t.errors.push(String(e?.stack || e)); console.error(e); };
const lib = import('https://cdn.jsdelivr.net/npm/three@0.180.0/build/three.module.min.js').then(m => {
  G.THREE = m; R = t.R = new m.WebGLRenderer({ canvas: $('view'), antialias: false, depth: false, powerPreference: 'high-performance' }); pace = t.pace = G.makePace(R); flat = G.flat(R); cam = t.cam = new m.PerspectiveCamera(62, innerWidth / innerHeight, .12, 20000); cams = t.cams = G.makeCameras(cam); pad = G.makePad(R); R.info.autoReset = false; size();
});
lib.catch(() => {});
function size() { if (!R) return; const what = film ? 'film' : world && world.id + (run?.ex ? ' walk' : ''); pace.fit(what, { low: 1, medium: 1.5, high: 2 }[S.quality] || 2); R.setSize(innerWidth, innerHeight); pace.fit(what); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); pad.layout(ui.bottom); }
addEventListener('resize', size);
// All pictures go through here. over: draws the handheld controller on top.
function paint(scene, camera, over) { R.info.reset(); pace.begin(); flat.render(scene, camera, over); pace.end(); t.draw = { tris: R.info.render.triangles, calls: R.info.render.calls }; }
// Everything that may come into view later is drawn once now: sparks, broken bits, far vehicles, closed rooms, the controller.
function warm(cast, flies) {
  const spare = new G.THREE.Group(); for (const { model: m } of cast) for (const g of m.shapes?.() || []) { const o = new G.THREE.Mesh(g, m.material); o.position.copy(m.root.position); o.castShadow = o.receiveShadow = true; spare.add(o); }
  world.scene.add(spare); G.warm(R, world.scene, () => { if (flies) pad.feed(world, focus, [], 1); world.update(cam, focus, 0); flat.render(world.scene, cam, flies && (() => pad.render(STEP, IDLE, null))); }); world.scene.remove(spare);
}
const IDLE = { fwd: 0, right: 0, up: 0, turn: 0 };

function drop() { if (!run) return; const r = run; run = null; G.eyeAt = null; if (r.ex) return r.ex.dispose(); r.cast.forEach(c => c.model.dispose()); r.fx.dispose(); r.view.dispose(); world.clearDents(); }
// Loads a world unless it is already here or on its way. It starts while the player reads about the race or the mission, so most of the wait is over before Play.
let coming = null;
function bring(id, tell) {
  if (coming?.id === id) { coming.tell = tell; return coming.p; } if (coming) coming.dead = true; else if (world?.id === id) return Promise.resolve();
  const c = coming = { id, tell, dead: false }; world?.dispose(); world = null; R.renderLists.dispose();
  c.p = G.makeWorld(id, { renderer: R, onProgress: p => c.tell?.(p) }).then(w => { if (c.dead) return w.dispose(); world = w; }).finally(() => { if (coming === c) coming = null; }); return c.p;
}
async function enter(id, me, tell) { await lib; if (me !== token) return false; await bring(id, tell); return me === token && world?.id === id; }
const early = ({ id, def }) => { const w = (def || G.EVENTS?.find(e => e.id === id))?.world; if (w && !navigator.connection?.saveData) setTimeout(() => lib.then(() => { if (!run && !film && ['brief', 'mission'].includes(ui.screen)) bring(w).catch(() => {}); }).catch(() => {}), 350); };
// ---------- exploring and story ----------
const screen = (n, p) => { try { ui.show(n, p); return true; } catch (e) { fail(e); return false; } };
async function explore(def, quiet) {
  const me = ++token; drop(); film = null;
  try {
    if (!quiet) ui.show('loading', { def, progress: 0 }); if (!await enter(def.world, me, p => me === token && !quiet && ui.show('loading', { def, progress: p * .8 }))) return;
    if (!quiet) { ui.show('loading', { def, progress: .84, text: 'Placing buildings and vehicles' }); await new Promise(r => setTimeout(r, 30)); }
    cams.reset(0); const ex = G.makeExplore({ world, def, cams, audio }); run = { def, ex, cast: ex.cast, shown: false, ground: 0 }; pad.setWorld(world); size(); exFrame(0, true); warm(ex.cast, ex.cars.some(v => v.kind === 'drone')); exFrame(0, true); pace.tune(() => flat.render(world.scene, cam));
    await new Promise(q => setTimeout(q, 60)); if (me !== token) return; screen('play', { def, vehicle: ex.kind }); acc = 0; last = performance.now(); audio.pause(false);
  } catch (e) { fail(e); if (me === token) { drop(); ui.show('title'); ui.toast('This place did not load. Check the connection and try again.', 6000); } }
}
function endStory(ex, wait) {
  const m = ex.mission; if (!m || m.state === 'active' || run.shown) return; run.shown = true; ex.stop(); const d = m.state === 'done', got = d ? G.Story.complete(m) : null; if (d) audio.beep('finish');
  setTimeout(() => run?.ex === ex && run.shown && screen('missionEnd', { def: m.def, state: m.state, why: m.why, unlocked: got?.unlocked || [], next: (a => a.find(q => G.MISSIONS.indexOf(q) > G.MISSIONS.indexOf(m.def)) || a[0] || null)(G.Story.available().filter(q => q.id !== m.def.id && !q.optional)), ending: got?.ending || null }), wait);
}
function exPhysics(dt) {
  const ex = run.ex, inp = G.readInput(ex.kind); t.input = inp; if (inp && ui.playing) { if (ex.kind === 'walker' && drag2) { inp.look = [(inp.look?.[0] || 0) - drag2[0] * .004, (inp.look?.[1] || 0) - drag2[1] * .003]; drag2 = null; } if (lookLeft && ex.kind === 'walker') { inp.look = [(inp.look?.[0] || 0) + lookLeft[0], (inp.look?.[1] || 0) + lookLeft[1]]; } lookLeft = null; }
  acc += Math.min(dt, .1) * t.speed; let n = 0; const was = ex.active.impact || 0, look = inp?.look; if (look) inp.look = [0, 0];
  while (acc >= STEP - 1e-9 && n < 12 * t.speed) { acc -= STEP; n++; for (const c of run.cast) keep(c); const u = t.drive ? t.drive(ex) : cams.steer(ex.active, inp); if (look && n === 1 && !t.drive) u.look = look; ex.step(STEP, u); if (look && !t.drive) u.look = [0, 0]; if (inp?.recover) inp.recover = false; }
  late(); if (look && !n) lookLeft = look;                              // no step this frame: turn on the next one
  for (const c of run.cast) { const v = c.v; if (v === ex.walker) continue; if (v.state === 'crashed' && !c.down) { c.down = true; if (ex.fault(v)?.level !== 'tipped') c.model.smash(v, world.scene); ex.fx.burst(v.x, v.y, v.z, v); if (v === ex.car) { audio.hit(1); cams.bump(.2); } } else if (v.state !== 'crashed') c.down = false; }
  const hit = ex.active.impact || 0; if (!G.crashFeel?.(ex.active, audio, cams) && hit > was + 1.5) { audio.hit(Math.min(1, hit / 8)); cams.bump(Math.min(.15, hit * .015)); }
  if (ex.changed) { ex.changed = false; screen('play', { def: run.def, vehicle: ex.kind }); pad.layout(ui.bottom); }
  if (ex.panel) { const p = ex.panel; ex.panel = null; screen(p.name, p.props); }
  const m = ex.mission; if (m?.travel && !film) return trip(m.travel, () => { m.arrive(); ex.keep(); audio.pause(false); if (m.state === 'active') explore(run.def); else endStory(ex, 0); });
  endStory(ex, 1500);
}
function exFrame(dt, warm) {
  const ex = run.ex, p = ex.active, h = ex.mode === 'fly' && view() < 2; ex.frame(dt, cam); const eye = ex.mode === 'walk' ? cams.eyes(world, ex.walker) ? ex.model.eyePosition() : null : ex.model.eye;
  cams.update(dt || STEP, p, world, { calm: calm.matches, held: h, eye }); focus.x = p.x; focus.y = p.y; focus.z = p.z; world.update(cam, focus, dt); run.ground = p.y - world.ground(p.x, p.z);
  if (h) pad.feed(world, p, [ex.model.root], warm ? 1 : 2); paint(world.scene, cam, h && (() => handset(dt, p, ex.mission?.objective?.distance)));
}
// ---------- trips ----------
let film = null, drag2 = null, lookLeft = null;
async function trip(way, then) {
  const me = ++token, title = `${G.WORLDS[way.from]?.name || way.from} to ${G.WORLDS[way.to]?.name || way.to}`; film = { busy: true }; audio.pause(true); screen('travel', { title, caption: 'Boarding the ship', progress: 0 }); await new Promise(r => setTimeout(r, 40)); if (me !== token) { film = null; return; }
  try { const t1 = performance.now(), f = G.makeTravel(R, { from: way.from, to: way.to, mode: way.mode || (way.to === 'proxima' || way.from === 'proxima' ? 'jump' : 'transfer'), ship: way.ship, days: way.days, calm: calm.matches }); film = { f, then, title, me, cap: '' }; size(); f.update(0); G.warm(R, f.scene, () => flat.render(f.scene, f.camera)); f.update(0); t.tripLoad = performance.now() - t1; last = performance.now(); } catch (e) { fail(e); film = null; then(); }
}
function showFilm(dt) {
  const q = film, f = q.f; f.update(Math.min(dt, .05) * t.speed); f.camera.aspect = innerWidth / innerHeight; f.camera.updateProjectionMatrix(); paint(f.scene, f.camera);
  const c = f.caption, text = typeof c === 'string' ? c : c?.text || '', part = Math.min(1, (f.t ?? f.time ?? 0) / (f.duration || 34)); if (text !== q.cap || (q.n = (q.n || 0) + 1) % 15 === 0) { q.cap = text; screen('travel', { title: q.title, caption: text, fiction: !!c?.fiction, progress: part }); }
  if (f.done) { film = null; f.dispose(); q.then(); }
}
async function start(def, vehicle, { race = null } = {}) {                    // race: an online race from js/net.js
  const me = ++token; drop();
  try {
    await lib; if (me !== token) return;
    if (!await enter(def.world, me, p => me === token && ui.show('loading', { def, vehicle, progress: p * .85 }))) return;
    ui.show('loading', { def, vehicle, progress: .88 }); await new Promise(r => setTimeout(r, 30));
    const d = { ...def, vehicle: vehicle || def.vehicle }, W = world.cfg, ev = G.makeEvent(d, { data: world, env: { g: W.g, rho: W.rho, a: W.a, wind: W.wind }, seed: race?.seed ?? 7, host: race?.host, playerColor: '#e6542c', players: race?.players(), remote: race?.place });
    const cast = ev.units.map(u => { const model = G.makeModel(d.vehicle, { color: u.color, rider: true, world: def.world }); world.scene.add(model.root); model.root.traverse(o => { if (o.isMesh) o.castShadow = o.receiveShadow = true; }); return { u, v: u.vehicle, model, down: false }; });
    const r = { def, ev, cast, me: cast.find(c => c.u.player), fx: G.makeFx(world.scene, world), view: G.makeCourseView(world.scene, world, ev), shown: false, after: 0, over: null, ground: 0, net: race || null, sim: race ? -race.lead : -3 };
    pad.setWorld(world); run = r; size(); cams.reset(0); begin(); frame(0, true); warm(cast, d.vehicle === 'drone'); frame(0, true); pace.tune(() => flat.render(world.scene, cam));
    await new Promise(q => setTimeout(q, 60)); if (me !== token) return; if (race) { race.bind(ev); net.loaded(); if (race.at == null) { ui.show('loading', { def, progress: .98, step: 'Waiting for the others to load' }); await new Promise(q => { net.onGo = q; }); if (me !== token) return; } audio.pause(false); } ui.show('play', { def, vehicle: d.vehicle }); pad.layout(ui.bottom); acc = 0; last = performance.now();
  } catch (e) { fail(e); if (me === token && race) { const code = room; closeNet(); drop(); ui.show('neterr', { why: 'world', code }); } else if (me === token) { drop(); ui.show('events', { world: def.world }); ui.toast('This world did not load. Check the connection and try again.', 6000); } }
}
function begin() { const r = run; r.shown = false; r.after = 0; r.over = null; acc = 0; r.fx.clear(); world.clearDents(); r.cast.forEach(c => { c.down = false; c.was = null; c.model.reset(); }); cams.reset(cams.state.view); }

const view = () => cams.state.view, eyes = () => run.me.v.kind !== 'drone' && view() === 1 && !cams.state.out, held = () => run.me.v.kind === 'drone' && view() < 2;
function physics(dt) {
  const r = run, ev = r.ev, kind = r.me.v.kind; let inp = G.readInput(kind); if (ev.state === 'done') inp = null; t.input = inp;
  acc += Math.min(dt, .1) * t.speed;                             // time is never rounded; drawing blends the last two steps instead
  let n = 0, was = r.me.v.impact || 0; while (acc >= STEP - 1e-9 && n < 12 * t.speed) { acc -= STEP; n++; for (const c of r.cast) keep(c); ev.step(STEP, t.auto ? ev.autopilot(t.auto) : cams.steer(r.me.v, inp)); if (inp?.recover) inp = { ...inp, recover: false }; } late();
  knocks(r, was);
}
const late = () => { if (acc > STEP) acc %= STEP; };              // time that could not be made up is dropped at once, not carried into the next pictures
function knocks(r, was) {                                      // sounds, shakes and broken cars after the steps of one frame
  for (const c of r.cast) { const v = c.v;
    if (v.state === 'crashed' && !c.down) { c.down = true; c.model.smash(v, world.scene); r.fx.burst(v.x, v.y, v.z, v); if (v.kind === 'drone' && v.hit?.wide) world.dig(v.x, v.z, v.hit.wide, v.hit.depth); if (c === r.me) { audio.hit(1); cams.bump(.2); } }
    else if (v.state !== 'crashed') c.down = false; }
  const hit = r.me.v.impact || 0; if (!G.crashFeel?.(r.me.v, audio, cams) && hit > was + 1.5) { audio.hit(Math.min(1, hit / 8)); cams.bump(Math.min(.15, hit * .015)); }
}
const keep = c => { const v = c.v, p = c.was ||= { q: [0, 0, 0, 1] }; p.x = v.x; p.y = v.y; p.z = v.z; p.yaw = v.yaw; p.vx = v.vx; p.vy = v.vy; p.vz = v.vz; if (v.q) for (let i = 0; i < 4; i++) p.q[i] = v.q[i]; };
// Draws every vehicle where it is at this exact moment, then puts the true state back. The moment lies up to one physics step after the newest one, so the
// movement of that step goes on for as long: drawing between the last two steps instead showed everything 8 ms late. After a knock the new speed counts.
G.ahead = (v, p, k, dt) => {
  const o = { x: v.x, y: v.y, z: v.z, yaw: v.yaw, q: v.q }; if (!o.q) delete o.q; if (!p || Math.hypot(v.x - p.x, v.y - p.y, v.z - p.z) > 2) return o;
  const hit = Math.hypot(v.vx - p.vx, v.vy - p.vy, v.vz - p.vz) > 1; v.x += hit ? v.vx * dt * k : (o.x - p.x) * k; v.y += hit ? v.vy * dt * k : (o.y - p.y) * k; v.z += hit ? v.vz * dt * k : (o.z - p.z) * k; if (v.kind === 'walker') { if (v.grounded && Math.abs(o.y - p.y) > .02) v.y = o.y; return o; }      // the mouse turns a walker at once, and a stair lifts one in a small jump: neither goes on
  v.yaw += Math.atan2(Math.sin(o.yaw - p.yaw), Math.cos(o.yaw - p.yaw)) * k;
  if (o.q) { const d = o.q.reduce((n, a, i) => n + a * p.q[i], 0) < 0 ? -1 : 1, q = o.q.map((a, i) => a + (a - p.q[i] * d) * k), l = Math.hypot(...q) || 1; v.q = q.map(a => a / l); } return o;
};
function blended(draw) {
  const k = Math.min(1, acc / STEP), real = run.cast.map(({ v, was }) => G.ahead(v, was, k, STEP));
  try { draw(); } finally { run?.cast.forEach((c, i) => Object.assign(c.v, real[i])); }
}
const focus = { x: 0, y: 0, z: 0 };
function frame(dt, warm) {
  const r = run, p = r.me.v, free = r.me.u?.free > 0; if (free && !r.free) cams.reset(view()); r.free = free;     // R moved it: look along the course again
  for (const c of r.cast) c.model.update(c.v, dt); r.me.model.firstPerson?.(eyes());
  cams.update(dt || STEP, p, world, { calm: calm.matches, held: held(), eye: r.me.model.eye }); focus.x = p.x; focus.y = p.y; focus.z = p.z;
  r.view.update(p); r.fx.update(r.cast.filter(c => !c.v.gone).map(c => c.v), dt, cam); world.update(cam, focus, dt); r.ground = p.y - world.ground(p.x, p.z);
  const h = held(), g = h && r.ev.gates[r.ev.next]; if (h) pad.feed(world, p, [r.me.model.root], warm ? 1 : 2); paint(world.scene, cam, h && (() => handset(dt, p, g ? Math.hypot(g.x - p.x, g.z - p.z) : null)));
}
function handset(dt, p, far) {
  const u = t.input || { fwd: 0, right: 0, up: 0, turn: 0 }, c = p.craft || {};
  pad.screen({ mode: u.manual ? 'Manual' : 'Assisted', battery: p.energy, target: far != null ? `${Math.round(far)} m to go` : '', height: Math.max(0, run.ground), speed: Math.hypot(p.vx, p.vy, p.vz), lift: c.T || 0, weight: (p.mass || c.m || 1.8) * world.cfg.g, lost: p.state === 'crashed' }); pad.render(dt || STEP, u, u.manual ? c.thr ?? 0 : null);
}
function finish() {
  const r = run, res = r.ev.result; if (r.shown || !res || (r.after += 1 / 60) < 1.6) return; r.shown = true; const c = G.Career.record(r.def.id, res); if (res.medal) audio.beep(res.medal); r.over = c;
  ui.show('results', { def: r.def, result: res, newBest: c.newBest, unlocked: c.unlocked, next: G.Career.next()?.id });
}
// ---------- racing friends (js/net.js) ----------
// The host's clock drives the race: every computer takes the physics steps that are due by that clock, also behind a menu or in a hidden tab.
let net = null, room = null, line = null, wire = null, fresh = false, ask = null, stopTick = null, invite = '', joinT = 0;
const idle = v => ({ gas: 0, brake: v.vf > 2 ? .5 : 0, steer: 0, handbrake: v.speed < 2, lean: 0 });
function netSteps(to, inp) {
  const r = run, ev = r.ev; let n = 0; if (to - r.sim > 1.5) { ev.skip(to - r.sim - .05); r.sim = to - .05; }                       // this computer slept: rejoin the present
  while (r.sim + STEP <= to + 1e-9 && n++ < 200) { r.sim += STEP; r.net.t = r.sim; for (const c of r.cast) keep(c); ev.step(STEP, t.auto ? ev.autopilot(t.auto) : inp ? cams.steer(r.me.v, inp) : idle(r.me.v)); if (inp?.recover) inp = { ...inp, recover: false }; r.net.after(r.sim); }
  acc = Math.max(0, to - r.sim);
}
function netFrame(now, dt) {
  const r = run, to = r.net.time(now); if (to == null || !['hud', 'pause', 'keys', 'settings', 'netresults'].includes(ui.screen)) return; t.frames.push(dt * 1000); if (t.frames.length > 1200) t.frames.shift(); pace.step(dt * 1000, 0);
  const was = r.me.v.impact || 0, inp = ui.playing && !r.ev.result ? G.readInput(r.me.v.kind) : null; t.input = inp; net.setAway(!ui.playing && !r.ev.result); netSteps(Math.max(to, r.sim), inp); knocks(r, was);
  for (const c of r.cast) c.model.root.visible = !c.u.gone; blended(() => { frame(dt); nameTags(); }); if (ui.playing) { const e = cam.matrixWorld.elements; ui.hud({ event: r.ev, height: r.ground, camYaw: Math.atan2(e[8], e[10]), input: inp }); }
  audio.set({ vehicles: r.cast.filter(c => !c.u.gone).map(c => c.v), player: r.me.v, camera: cam, world, event: r.ev });
  const left = r.net.left(); if (left !== null && left < 30 && !r.warned && !r.ev.result) { r.warned = true; ui.toast('The race ends in 30 seconds.', 5000); }
  if (r.ev.result && !r.shown && (r.after += dt) > 1.6 && ui.playing || r.net.final && !r.shown) { r.shown = true; ui.show('netresults', netView()); }
}
const tagV = { v: null };
function nameTags() {
  const l = [], v = tagV.v ||= new G.THREE.Vector3(), e = cam.position; if (ui.playing) for (const c of run.cast) { const u = c.u, q = c.v; if (!u.remote || u.gone || u.driver) continue; const y = q.y + (q.kind === 'quad' ? 2 : 2.1), d = Math.hypot(q.x - e.x, y - e.y, q.z - e.z); if (d > 350) continue; v.set(q.x, y, q.z).project(cam); if (v.z > 1 || Math.abs(v.x) > 1 || Math.abs(v.y) > 1) continue;
    let hid = false; for (let i = 1; i < 10 && !hid; i++) { const k = i / 10; hid = world.ground(e.x + (q.x - e.x) * k, e.z + (q.z - e.z) * k) > e.y + (y - e.y) * k; } if (hid) continue;
    l.push({ id: u.id, name: u.name + (u.away && !u.finished ? ', away' : ''), color: u.color, x: (v.x + 1) / 2 * innerWidth, y: (1 - v.y) / 2 * innerHeight, k: Math.max(0, 1 - d / 120), a: d < 5 ? .35 : 1 }); } ui.tags(l);
}
const netView = () => { const R = net.room, race = net.race; return { role: net.role, id: net.id, me: { name: S.name || R.players.find(p => p.id === net.id)?.name || '' }, room: R, link: invite, fresh, waiting: R.players.filter(p => !p.host && !p.ready).map(p => p.name), canStart: net.role === 'host' && net.canStart(), rows: race?.rows() || [], laps: race?.def.laps || 1, final: !!race?.final }; };
const again = () => { if (net?.room && (ui.screen === 'lobby' || ui.screen === 'netresults')) ui.show(ui.screen, netView()); };
function netEvent(k, d) {
  if (k === 'room') { if (ui.screen === 'netwait') ui.show('lobby', netView()); else again(); }
  else if (k === 'load') { ui.tags([]); start({ ...d.def, online: true }, d.def.vehicle, { race: d }); }
  else if (k === 'go') net.onGo?.();
  else if (k === 'table') { if (run?.net === d) for (const r of d.table) if (r.st === 'done' && r.id < 100 && r.id !== net.id && !(d.said ||= new Set()).has(r.id)) { d.said.add(r.id); if (ui.playing) ui.toast(`${d.grid.find(g => g.id === r.id).name} finished.`); } again(); }
  else if (k === 'left' || k === 'joined') { if (net && ui.screen !== 'lobby') ui.toast(`${d.name} ${k === 'left' ? 'left' : 'joined the room'}.`); }
  else if (k === 'lost') ui.toast(`${d.name} ${d.bye ? 'left' : 'does not answer'}. ${run?.net && !run.net.final ? 'Keep driving. The race goes on.' : 'The room stays open.'}`, 4000);
  else if (k === 'host') again();
  else if (k === 'deposed') { const c = room; ui.toast('Your friends went on without this computer. Joining them again.', 5000); joinRoom(c, 15000); }
  else if (k === 'sitout') { token++; drop(); ui.tags([]); ui.show('lobby', netView()); ui.toast('The race started before this computer was ready. You join the next one.', 6000); }
  else if (k === 'end') { const code = room; closeNet(); token++; drop(); ui.tags([]); ui.show('neterr', { why: d.why, code }); }
}
function closeNet() { joinT++; const n = net; net = null; room = null; invite = ''; try { n?.leave(); } catch {} line?.close(); line = null; wire?.close(); wire = null; fresh = false; stopTick?.(); stopTick = null; ui.tags([]); if (G.Net.readCode(location.hash)) try { history.replaceState(null, '', location.pathname + location.search); } catch {} }
function netTick() { if (!net) return; net.tick(); if (!net || !run?.net) return; if (document.hidden || performance.now() - last > 400) { const to = run.net.time(); if (to != null && !run.net.quit) { net.setAway(true); netSteps(Math.max(to, run.sim), null); } } }
const me0 = () => ({ name: S.name || 'Driver', color: S.color });
const seatOf = o => { const n = G.makeSeat({ me: me0(), now: () => performance.now(), on: netEvent, ...o }), me = joinT; n.onhost = code => { if (me === joinT) line = G.Net.keepLink(code, k => net === n ? n.accept(k) : k.close(), c => { if (net !== n) return; if (c !== room) { room = c; if (code !== c) fresh = true; } invite = G.Net.invite(c); n.online(wire.pid, c); again(); }); }; return n; };
async function hostRoom() {
  if (!S.netNote) { ask = hostRoom; return ui.show('netask', { name: S.name, host: true }); }
  token++; drop(); closeNet(); const me = joinT; net = seatOf({}); stopTick = G.Net.ticker(netTick); ui.show('lobby', netView());
  try { const l = await G.Net.peerHost(); if (me !== joinT) return l.wire.close(); wire = l.wire; room = l.code; net.plug(wire); net.online(wire.pid, l.code); invite = G.Net.invite(l.code); again(); }
  catch (e) { if (me !== joinT) return; if (!e.why) fail(e); closeNet(); ui.show('neterr', { why: e.why || 'service' }); }
}
async function joinRoom(code, patience) {
  if (!S.netNote) { ask = () => joinRoom(code); room = code; return ui.show('netask', { name: S.name }); }
  token++; drop(); closeNet(); const me = joinT; room = code; ui.show('netwait', {}); t.joinAt = performance.now();
  try { const k = await G.Net.peerJoin(code, patience); if (me !== joinT) return k.wire.close(); wire = k.wire; net = seatOf({ link: k.link, wire }); stopTick = G.Net.ticker(netTick); }
  catch (e) { if (me !== joinT) return; if (!e.why) fail(e); closeNet(); ui.show('neterr', { why: patience && e.why === 'gone' ? 'lost' : e.why || 'service', code, link: G.Net.PUBLIC + '#room=' + code }); room = code; }
}
ui.on('netHost', hostRoom); ui.on('netRetry', () => room && joinRoom(room)); ui.on('netLeave', () => { token++; closeNet(); drop(); audio.pause(true); }); ui.on('netMe', m => { net?.setMe(m); again(); }); ui.on('netSetup', m => net?.setup?.(m)); ui.on('netStart', () => net?.start?.()); ui.on('netEnd', () => net?.endRace?.());
ui.on('netLobby', () => { if (!net?.room) return; token++; if (run?.net) run.net.quit = true; drop(); audio.pause(true); ui.tags([]); ui.show('lobby', netView()); }); ui.on('netNote', () => { S.netNote = true; try { localStorage.setItem('planetgame.settings', JSON.stringify(S)); } catch {} const f = ask; ask = null; f?.(); });
addEventListener('pagehide', () => { try { net?.leave(); } catch {} }); addEventListener('hashchange', () => { const c = G.Net.readCode(location.hash); if (c && !(net && c === room)) joinRoom(c); else if (!c) moved(); });
// Links to the car races that used to be here (js/ui.js says where they went).
function moved() { if (/circuit|fallowmere|formula|earth-(dunes|buggy|jump|trial)/i.test(location.hash + location.search)) { token++; closeNet(); drop(); ui.show('moved'); } }
Object.defineProperty(t, 'net', { get: () => net }); Object.defineProperty(t, 'invite', { get: () => invite });

let work = 0;
function loop(now) {
  requestAnimationFrame(loop); const t0 = performance.now(), dt = Math.min(.1, (now - last) / 1000 || 0); last = now; if (broken > 5 || !run && !film) return;
  try {
    if (run?.net) { if (!document.hidden) netFrame(now, dt); broken = 0; return; }
    if (film) { if (film.f && !document.hidden) { t.frames.push(dt * 1000); if (t.frames.length > 1200) t.frames.shift(); pace.step(dt * 1000, work); showFilm(dt); work = performance.now() - t0; } return; }
    if (run.ex) { if (document.hidden || !ui.playing && ui.screen !== 'missionEnd') return; t.frames.push(dt * 1000); if (t.frames.length > 1200) t.frames.shift(); pace.step(dt * 1000, work); exPhysics(dt); if (!run || film) return; const ex = run.ex; blended(() => exFrame(dt));
      if (ui.playing) { const e = cam.matrixWorld.elements; ui.hud({ ...ex.hud(), height: run.ground, camYaw: Math.atan2(e[8], e[10]), input: t.input, stickPositions: ex.mode === 'fly' && view() < 2 ? pad.stickPositions() : null }); }
      audio.set({ vehicles: ex.cars, player: ex.active, camera: cam, world, event: null }); broken = 0; work = performance.now() - t0; return; }
    const on = ui.playing || ui.screen === 'results'; if (!on || document.hidden) return; t.frames.push(dt * 1000); if (t.frames.length > 1200) t.frames.shift();
    pace.step(dt * 1000, work); physics(dt); if (!run) return; blended(() => frame(dt));
    if (ui.playing) { const p = run.me.v, e = cam.matrixWorld.elements; ui.hud({ event: run.ev, height: run.ground, camYaw: Math.atan2(e[8], e[10]), input: t.input, stickPositions: held() ? pad.stickPositions() : null }); }
    audio.set({ vehicles: run.cast.filter(c => !c.v.gone).map(c => c.v), player: run.me.v, camera: cam, world, event: run.ev }); if (run.ev.state === 'done') finish(); broken = 0; work = performance.now() - t0;
  } catch (e) { fail(e); if (++broken > 5) ui.toast('The game hit a problem. Reload the page to continue.', 9000); }
}

ui.on('start', ({ def, vehicle }) => start(def, vehicle)); ui.on('restart', () => { if (!run) return; if (run.ex) return explore(run.def); run.ev.restart(); begin(); audio.pause(false); });
ui.on('quit', () => { token++; if (film?.f) film.f.dispose(); film = null; drop(); audio.pause(true); }); ui.on('next', () => { token++; drop(); }); ui.on('pause', () => audio.pause(true)); ui.on('resume', () => { audio.pause(false); last = performance.now(); acc = 0; });
ui.on('pickEvent', early); ui.on('next', early); ui.on('camera', () => { if (cams.state.watch) return run.ex?.unwatch(); if (run) ui.toast(cams.next(run.ex ? run.ex.kind : run.me.v.kind), 1200); }); ui.on('cut', () => (run?.ex ? run.ex.car : run?.me.v)?.craft?.cutMotors?.()); ui.on('sound', k => audio.beep(k));
ui.on('setting', ({ key }) => { audio.volume(S.volume); audio.mute(S.muted); if (key === 'quality') size(); if (key === 'hints') setTimeout(() => pad?.layout(ui.bottom), 0); });
const mdef = id => { const m = G.MISSIONS.find(q => q.id === id); return { id, kind: 'story', world: m.world, name: m.title, brief: m.brief }; };
ui.on('startStory', ({ id, fresh }) => { if (fresh) { if (run?.ex) run.ex.fresh = true; G.Story.state.current = null; G.Story.save(); } explore(mdef(id)); }); ui.on('startExplore', ({ world: w, site, vehicle }) => explore({ site, vehicle, id: 'explore-' + w, kind: 'explore', world: w, name: 'Explore ' + (G.WORLDS[w]?.name || w), brief: 'Walk, drive and fly where you like.' }));
ui.on('use', () => run?.ex?.use()); ui.on('choose', ({ i }) => run?.ex?.choose(i)); ui.on('skipWalk', () => run?.ex?.skipWalk()); ui.on('retry', () => { if (!run?.ex) return; run.shown = false; run.ex.retry(); screen('play', { def: run.def, vehicle: run.ex.kind }); });
ui.on('skipTravel', () => film?.f?.skip()); ui.on('closePanel', () => { if (run?.ex) screen('play', { def: run.def, vehicle: run.ex.kind }); }); ui.on('trip', w => { const d = { id: 'explore-' + w.to, kind: 'explore', world: w.to, name: 'Explore ' + (G.WORLDS[w.to]?.name || w.to), brief: '' }; trip(w, () => explore(d)); });
Object.assign(t, { explore: ex => explore(ex), mdef, trip: (w, f) => trip(w, f || (() => ui.show('title'))), drive: null }); Object.defineProperty(t, 'film', { get: () => film });
const wake = () => { audio.start(); audio.volume(S.volume); audio.mute(S.muted); if (ui.playing) audio.pause(false); }; addEventListener('pointerdown', wake); addEventListener('keydown', wake);
document.addEventListener('visibilitychange', () => audio.pause(document.hidden || !ui.playing));
let drag = null; const cv = $('view'); cv.addEventListener('pointerdown', e => { drag = [e.clientX, e.clientY]; try { cv.setPointerCapture(e.pointerId); } catch {} }); cv.addEventListener('pointermove', e => { if (drag && run?.ex?.mode === 'walk') { drag2 = [(drag2?.[0] || 0) + e.clientX - drag[0], (drag2?.[1] || 0) + e.clientY - drag[1]]; drag = [e.clientX, e.clientY]; } else if (drag && run) { cams.look(e.clientX - drag[0], e.clientY - drag[1]); drag = [e.clientX, e.clientY]; } }); cv.addEventListener('pointerup', () => drag = null); cv.addEventListener('pointercancel', () => drag = null);
cv.addEventListener('wheel', e => { if (cams) cams.state.zoom = Math.min(2.5, Math.max(.6, cams.state.zoom * Math.exp(e.deltaY * .001))); }, { passive: true });
ui.show('title'); { const c = G.Net.readCode(location.hash); if (c) joinRoom(c); else moved(); } requestAnimationFrame(loop);
})();
