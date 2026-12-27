// Race tests. `node tests/race.test.cjs` runs the logic checks, then every event in parallel processes.
// `node tests/race.test.cjs <event id>` runs one event. `--logic` runs only the logic checks. RACE_LIVE=1 tests uncommitted physics.
const L = require('./race.lib.cjs'), S = require('./race.stub.cjs'), cp = require('child_process'), os = require('os');
const arg = process.argv[2], fails = []; const ok = (c, m) => { if (!c) fails.push(m); return !!c; };
const AUTO = 0.97, WEAK = 0.3, MID = 0.75, LEVELS = [1, 0.8, 0.6, 0.45, WEAK];

function driveTo(ev, tests) { const dt = 1 / 120; return (sec, input) => { for (let t = 0; t < sec; t += dt) { ev.step(dt, typeof input === 'function' ? input(ev) : input); tests?.(ev); } }; }

function logic() {
  const real = [G.makeVehicle, G.collide, G.WORLDS, G.EVENTS, G.DRIVERS]; let n = 0; const T = (name, f) => { n++; const b = fails.length; try { f(); } catch (e) { fails.push(name + ': ' + e.stack.split('\n').slice(0, 2).join(' ')); } for (let i = b; i < fails.length; i++) if (!fails[i].startsWith(name)) fails[i] = name + ': ' + fails[i]; };
  G.makeVehicle = S.make; G.collide = null; G.WORLDS = { t: { g: 3.71, rho: .016, a: 240, wind: 0 } }; G.DRIVERS = { a: { name: 'A', color: '#f00', skill: .6 }, b: { name: 'B', color: '#0f0', skill: .3 } };
  const ring = [...Array(12)].map((_, i) => [Math.round(Math.cos(i / 12 * 6.283) * 130), Math.round(Math.sin(i / 12 * 6.283) * 130)]), data = S.flat(), place = { gold: 1, silver: 2, bronze: 3 };
  const race = { id: 'r', world: 't', kind: 'race', vehicle: 'quad', closed: true, laps: 2, points: ring, rivals: ['a', 'b'], unit: 'place', medals: place };
  const make = d => G.makeEvent(d, { data, env: G.WORLDS.t, seed: 3 }), stop = { gas: 0, brake: 0, steer: 0, handbrake: true };
  T('false start', () => { const ev = make(race), x = ev.player.x, z = ev.player.z; driveTo(ev)(2.9, { gas: 1 }); ok(ev.state === 'countdown' && Math.hypot(ev.player.x - x, ev.player.z - z) < .3, 'gas during the countdown must not move the vehicle'); ok(ev.clock === 0, 'clock must wait'); driveTo(ev)(1.5, { gas: 1 }); ok(ev.state === 'running' && Math.hypot(ev.player.x - x, ev.player.z - z) > .5, 'must drive after Go'); });
  T('laps and gates', () => { [G.makeVehicle, G.collide] = real; const ev = make(race); let last = 1, order = true, laps = new Set(); for (let i = 0; i < 120 * 400 && ev.state !== 'done'; i++) { ev.step(1 / 120, ev.state === 'done' ? null : ev.autopilot(.97)); laps.add(ev.lap); if (ev.next !== last) { if (ev.next !== (last + 1) % ev.gates.length) order = false; last = ev.next; } } ok(order, 'gates must come in order'); ok(laps.has(1) && laps.has(2) && laps.size === 2, 'laps 1 and 2'); ok(ev.result && ev.result.medal === 'gold' && ev.result.place === 1, 'fast driver wins against slower ones'); G.makeVehicle = S.make; G.collide = null; ok(ev.result.table.length === 3 && ev.result.table.every((r, i, a) => r.place === i + 1 && (!i || r.time >= a[i - 1].time)), 'table sorted'); });
  T('wrong way', () => { const ev = make({ ...race, rivals: [] }); let seen = false; driveTo(ev)(3.01, stop); const v = ev.player; v.reset(v.x, v.z, v.yaw + Math.PI); driveTo(ev, e => { seen ||= e.wrongWay && /Wrong way/.test(e.message); })(8, { gas: 1 }); ok(seen, 'driving backwards must warn'); ok(ev.next === 1, 'no gate may count backwards'); });
  T('missed gate', () => { const ev = make({ ...race, rivals: [] }), g = ev.gates[1], out = 25; driveTo(ev)(3.01, stop); const f = [-Math.sin(g.yaw), -Math.cos(g.yaw)], r = [-f[1], f[0]]; const v = ev.player; let i = ev.units[0].i;
    // walk along the course to just before gate 1, then pass it 25 m to the side
    for (; i < g.i - 3; i++) { const p = ev.course.at(i, 0); v.x = p[0]; v.z = p[1]; ev.step(1 / 120, stop); } v.reset(g.x + r[0] * out - f[0] * 5, g.z + r[1] * out - f[1] * 5, g.yaw); ev.step(1 / 120, stop); v.reset(v.x, v.z, g.yaw); ev.units[0].px = v.x; ev.units[0].pz = v.z; driveTo(ev)(6, { gas: 1 }); ok(ev.next === 1 && /missed gate 1/.test(ev.message), 'passing beside a gate must show the help message, got: ' + ev.message); });
  T('NPC returns to a missed gate', () => { [G.makeVehicle, G.collide] = real; const ev = make({ ...race, laps: 1 }), u = ev.rivals[0]; driveTo(ev)(3.01, stop); const g = ev.gates[1], p = ev.course.at(g.i + 6, 0); driveTo(ev)(3, stop); u.vehicle.reset(p[0], p[1], g.yaw); u.px = p[0]; u.pz = p[1]; u.i = g.i + 6; u.s = (g.i + 6) * ev.course.ds; let hit = false; driveTo(ev, () => { hit ||= u.next === 2; })(40, stop); ok(hit, 'must turn back and take the gate'); G.makeVehicle = S.make; G.collide = null; });
  T('restart', () => { const ev = make(race); const go = driveTo(ev); go(20, e => e.autopilot(.97)); ev.restart(); ok(ev.state === 'countdown' && ev.clock === 0 && ev.next === 1 && ev.lap === 1 && !ev.result && ev.units.every(u => u.vehicle.speed === 0), 'restart must reset everything'); const run = () => { ev.restart(); for (let i = 0; i < 120 * 30; i++) ev.step(1 / 120, ev.autopilot(.8)); return ev.units.map(u => u.vehicle.x.toFixed(6)).join(); }; ok(run() === run(), 'same seed must give the same race'); });
  T('time limit', () => { const ev = make({ ...race, limit: 5 }); driveTo(ev)(9, stop); ok(ev.state === 'done' && ev.result.medal === null && /Time is up/.test(ev.result.why), 'must end without a medal'); });
  T('jump', () => {
    const lip = z => { const s = -z; return s < 100 ? Math.max(0, s - 60) * .15 : Math.max(0, 6 - (s - 100) * .5); }, d2 = S.flat((x, z) => lip(z)); const def = { id: 'j', world: 't', kind: 'jump', vehicle: 'quad', points: [[0, 30], [0, 0], [0, -100], [0, -200], [0, -300]], startS: 20, rampS: 105, unit: 'm', medals: { gold: 20, silver: 14, bronze: 6 }, limit: 60 };
    let ev = G.makeEvent(def, { data: d2, env: G.WORLDS.t, seed: 1 }), from = null, to = null, was = false; driveTo(ev, e => { const v = e.player; if (v.airborne && !was) from = [v.x, v.z]; if (!v.airborne && was && !to && Math.hypot(v.x - from[0], v.z - from[1]) > 3) to = [v.x, v.z]; was = v.airborne; })(40, e => e.autopilot(.97));
    ok(ev.state === 'done' && ev.result.value > 6, 'a jump must be measured: ' + JSON.stringify(ev.result)); ok(to && Math.abs(ev.result.value - Math.hypot(to[0] - from[0], to[1] - from[1])) < .2, 'distance must match the flight'); ok(ev.result.medal === G.medalFor(def, ev.result.value), 'medal');
    ev = G.makeEvent(def, { data: d2, env: G.WORLDS.t, seed: 1 }); let air = 0; driveTo(ev, e => { const v = e.player; if (v.airborne) air++; else if (air > 60 && e.state === 'running') { v.state = 'crashed'; } })(40, e => e.autopilot(.97)); ok(ev.result && ev.result.medal === null && /upright/.test(ev.result.why), 'a crash landing must not count'); });
  T('landing and delivery', () => { for (const [d, w] of [[{ id: 'l', kind: 'land', unit: 'm', medals: { gold: 1, silver: 2.5, bronze: 6 }, points: [[0, 0], [90, 10]] }, 'm'], [{ id: 'd', kind: 'deliver', unit: 's', medals: { gold: 60, silver: 90, bronze: 140 }, points: [[0, 0], [90, 10], [20, 80]] }, 's']]) { const ev = make({ world: 't', vehicle: 'drone', ...d }); driveTo(ev)(150, e => e.state === 'done' ? null : e.autopilot(.97)); ok(ev.result && ev.result.medal === 'gold', d.kind + ' autopilot: ' + JSON.stringify(ev.result)); } });
  T('career', () => {
    const mem = {}; Object.defineProperty(globalThis, 'localStorage', { value: { getItem: k => mem[k] ?? null, setItem: (k, v) => { mem[k] = String(v); } }, configurable: true, writable: true });
    G.EVENTS = [{ id: 'a', kind: 'trial', unit: 's', medals: { gold: 10, silver: 20, bronze: 30 }, needs: 0 }, { id: 'b', kind: 'race', unit: 'place', medals: place, needs: 2 }, { id: 'j', kind: 'jump', unit: 'm', medals: { gold: 30, silver: 20, bronze: 10 }, needs: 4 }, { id: 'f', kind: 'free', medals: null, needs: 0 }];
    const C = G.Career; C.reset(); ok(C.points() === 0 && C.unlocked('a') && !C.unlocked('b') && C.unlocked('f') && C.next().id === 'a', 'start state');
    let r = C.record('a', { medal: 'bronze', value: 25, time: 25, place: 1 }); ok(r.newBest && !r.unlocked.length && C.points() === 1, 'bronze gives 1'); r = C.record('a', { medal: 'gold', value: 9, time: 9, place: 1 }); ok(r.newBest && r.unlocked.join() === 'b' && C.points() === 3, 'gold gives 3 and unlocks b'); r = C.record('a', { medal: null, value: 40, time: 40, place: 1 }); ok(!r.newBest && C.best('a').value === 9 && C.points() === 3, 'a worse run changes nothing');
    C.record('j', { medal: 'silver', value: 22 }); r = C.record('j', { medal: 'bronze', value: 12 }); ok(!r.newBest && C.best('j').value === 22, 'longer jump is better'); ok(!C.record('j', { medal: null, value: null }).newBest, 'a failed run is not a result');
    C.load(); ok(C.best('a').value === 9, 'load restores'); mem['planetgame.v1'] = '{broken'; C.load(); ok(true, ''); globalThis.localStorage = { getItem() { throw 1; }, setItem() { throw 1; } }; C.record('a', { medal: 'gold', value: 8, time: 8, place: 1 }); C.load(); ok(C.best('a').value === 8, 'blocked storage must not stop the game'); C.reset(); ok(C.points() === 0, 'reset'); globalThis.localStorage = undefined;
    ok(G.formatValue({ unit: 's' }, 83.44) === '1:23.4' && G.formatValue({ unit: 'place' }, 2) === '2nd' && G.formatValue({ unit: 'm' }, 12.34) === '12.3 m', 'number formats'); });
  [G.makeVehicle, G.collide, G.WORLDS, G.EVENTS, G.DRIVERS] = real; console.log(`logic: ${n} checks, ${fails.length} failed`);
}

// every grid slot needs a lane with no rock or shrub for its first 40 m
async function grids() {
  for (const e of G.EVENTS.filter(e => e.medals && e.points.length && e.vehicle !== 'drone')) {
    const { data } = await L.worldData(e.world).then(data => ({ data })), ev = G.makeEvent(e, { data, env: L.env(e.world), seed: 1 }), c = ev.course, half = G.raceTools.LIMITS[e.vehicle].r;
    for (const u of ev.units) { const i0 = u.i, lat = (u.vehicle.x - c.pts[i0][0]) * c.nx[i0] + (u.vehicle.z - c.pts[i0][1]) * c.nz[i0];
      for (let k = -1; k * c.ds < 40; k++) { const i = c.ix(i0 + k), [x, z] = c.at(i, lat), r = (data.rocks(x, z, 6) || []).find(r => (r.h ?? 1) > 0.1 && Math.hypot(r.x - x, r.z - z) < r.r + half + 0.4); if (r) { ok(false, `${e.id}: ${u.name} has a ${r.kind || 'rock'} ${k * c.ds} m ahead on the grid`); break; } } }
  }
}
function catalogue() {
  ok(G.formatValue({ unit: 's' }, 59.96) === '1:00.0' && G.formatValue({ unit: 's' }, 119.97) === '2:00.0' && G.formatValue({ unit: 's' }, 5.04) === '0:05.0', 'times round before minutes are split out');     // counts, texts, unlock order
  const E = G.EVENTS, real = E.filter(e => e.medals), at = w => real.filter(e => e.world === w).length;
  ok(real.length >= 17, 'at least 17 events'); for (const [w, k] of [['mars', 4], ['moon', 4], ['titan', 4], ['europa', 3], ['earth', 2]]) { ok(at(w) >= k, `${w} needs ${k} events`); ok(E.some(e => e.kind === 'free' && e.world === w), w + ' needs free roam'); }
  ok(new Set(E.map(e => e.id)).size === E.length, 'ids unique'); ok(real[0].needs === 0, 'first event open'); for (const k of ['race', 'trial', 'jump', 'land', 'deliver', 'dronerace']) ok(real.some(e => e.kind === k), 'kind ' + k);
  for (const e of real) { ok(!(e.world === 'moon' && e.vehicle === 'drone'), e.id + ': no drone on the Moon'); ok(e.brief && (e.brief.match(/[.!?]/g) || []).length === 1 && e.brief.length < 140, e.id + ': brief must be one sentence'); const m = e.medals, s = e.kind === 'jump' ? -1 : 1; ok(s * (m.silver - m.gold) > 0 && s * (m.bronze - m.silver) > 0, e.id + ': medals out of order'); for (const r of e.rivals || []) ok(G.DRIVERS[r[0]], e.id + ': unknown driver ' + r[0]); }
  // play in order of need: how many silvers does a player with otherwise bronze medals need?
  const play = every => { let p = 0, done = new Set(); for (; ;) { const e = real.find(x => !done.has(x.id) && x.needs <= p); if (!e) return done.size; done.add(e.id); p += done.size % every === 0 ? 2 : 1; } };
  const all = real.length; ok(play(1) === all, 'silvers everywhere must unlock everything'); ok(play(2) === all, `bronze plus a silver in every second event must unlock everything, reached ${play(2)} of ${all}`);
  console.log(`catalogue: ${all} events, ${['mars', 'moon', 'titan', 'europa', 'earth'].map(w => w + ' ' + at(w)).join(', ')}; bronze only unlocks ${play(99)}, bronze with every third silver ${play(3)}, every second silver ${play(2)}; last needs ${Math.max(...real.map(e => e.needs))} of ${all * 3}`);
}

// free roam: every world, with each vehicle its list offers, starts on the ground and can be driven or flown away
async function roam() {
  let n = 0; for (const def of G.EVENTS.filter(e => e.kind === 'free')) for (const vehicle of def.vehicles) { n++; const tag = `${def.id} ${vehicle}`; try {
    const data = await L.worldData(def.world), ev = G.makeEvent({ ...def, vehicle }, { data, env: L.env(def.world), seed: 7 }), v = ev.player, go = driveTo(ev), x = v.x, z = v.z, s = def.start || [0, 0];
    ok([x, v.y, z, v.yaw].every(Number.isFinite) && Math.hypot(x - s[0], z - s[1]) < 5, `${tag}: starts at ${x}, ${z}`); ok(v.kind === vehicle, `${tag}: got a ${v.kind}`);
    go(12, vehicle === 'drone' ? { fwd: v.y - data.ground(v.x, v.z) > 2 ? 1 : 0, right: 0, up: .6, turn: 0 } : { gas: .7, brake: 0, steer: 0, handbrake: false, lean: 0 }); ok(ev.state === 'running', `${tag}: is ${ev.state} after 12 s`);
    const far = vehicle === 'drone' ? v.y - data.ground(x, z) : Math.hypot(v.x - x, v.z - z); ok(far > 3, `${tag}: moved ${far.toFixed(1)} m`);
  } catch (e) { ok(false, `${tag}: ${e.message}`); } } console.log(`free roam: ${n} starts`);
}

// R everywhere on every ground course, with others parked around: free ground, nobody inside anybody, and the vehicle drives on. Then two vehicles pushing head on: they come apart.
async function again() {
  let n = 0; for (const def of G.EVENTS.filter(e => e.points?.length > 2 && ['quad', 'buggy'].includes(e.vehicle) && !G.Racing?.on(e) && !e.rescue)) { const data = await L.worldData(def.world), ev = G.makeEvent({ ...def, limit: 1e5 }, { data, env: L.env(def.world), seed: 3 }), u = ev.units.find(q => q.player), c = ev.course, rnd = G.rng(5), others = ev.units.filter(q => q !== u), stop = { gas: 0, brake: 1, steer: 0, handbrake: true, lean: 0 };
    driveTo(ev)(3.05, stop); const R = u.vehicle.radius; let bad = 0; const far = c.L - (c.closed ? 0 : 90);
    for (let s = 10; s < far; s += Math.max(35, c.L / 14)) { n++; const i = c.ix(Math.round(s / c.ds)), lat = (rnd() - .5) * c.hw * 1.6, [x, z] = c.at(i, lat); others.forEach((o, k) => { const [a, b] = c.at(c.ix(i + k * 2), lat + (k - 1) * 1.5); o.vehicle.reset(a, b, c.yawC[i] + rnd() * 6); o.i = i; o.finished = true; });
      u.vehicle.reset(x, z, rnd() * 6.28); u.i = i; u.s = s; u.missed = false; u.next = 1; u.finished = false; ev.result = null; ev.state = 'running'; ev.recover(); const v = u.vehicle, x1 = v.x, z1 = v.z, roll = Math.hypot(v.vx, v.vz), near = Math.min(99, ...others.map(o => Math.hypot(o.vehicle.x - v.x, o.vehicle.z - v.z))), rock = (data.rocks(v.x, v.z, 6) || []).some(k => (k.h ?? 1) > .3 && Math.hypot(k.x - v.x, k.z - v.z) < k.r + R * .5);
      for (const o of others) { o.vehicle.reset(o.vehicle.x + 900, o.vehicle.z, 0); } const auto = G.EVENTS && ev.auto(.6); let far2 = 0; driveTo(ev, () => { far2 = Math.max(far2, Math.hypot(v.x - x1, v.z - z1)); })(6, () => auto.drive(1 / 120, false)); if (near < 2 * R || rock || roll < 3 || far2 < 7) { bad++; if (bad < 4) ok(false, `${def.id} R at ${s.toFixed(0)} m: ${near.toFixed(1)} m from the next vehicle, ${rock ? 'in a rock, ' : ''}rolling ${roll.toFixed(1)} m/s, ${far2.toFixed(1)} m in 6 s`); } } }
  const def = G.EVENTS.find(e => e.kind === 'race' && ['quad', 'buggy'].includes(e.vehicle) && !G.Racing?.on(e) && !e.rescue), data = await L.worldData(def.world), ev = G.makeEvent(def, { data, env: L.env(def.world), seed: 3 }), [a, b] = ev.units, c = ev.course, gas = { drive: () => ({ gas: 1, brake: 0, steer: 0, handbrake: false, lean: 0 }) };
  driveTo(ev)(3.05, {}); ev.units.slice(2).forEach((o, k) => o.vehicle.reset(o.vehicle.x + 500, o.vehicle.z + k * 20, 0)); const i = c.ix(20), [x, z] = c.at(i, 0), y = c.yawC[i], d = 1.7; a.vehicle.reset(x + Math.sin(y) * d, z + Math.cos(y) * d, y); b.vehicle.reset(x - Math.sin(y) * d, z - Math.cos(y) * d, y + Math.PI); const drove = [a, b].map(o => o.ai); for (const o of [a, b]) if (o.ai) o.ai = { ...o.ai, ...gas }; let out = 0, t = 0;
  driveTo(ev, () => { t += 1 / 120; if (!out && ((b.vehicle.x - a.vehicle.x) * -Math.sin(y) + (b.vehicle.z - a.vehicle.z) * -Math.cos(y) < -3)) out = t; })(12, gas.drive()); ok(out > 0, 'two vehicles head on must come apart'); void drove; console.log(`R: ${n} places; head on, apart after ${out.toFixed(1)} s`);
}

async function one(id) {
  const def = G.EVENTS.find(e => e.id === id), rows = [], race = def.unit === 'place', f = v => v == null ? '-' : v.toFixed(1); let rivals = null, gate = 0;
  const plan = [[AUTO, 1], [AUTO, 2], [AUTO, 3], ...LEVELS.slice(0, -1).map(s => [s, 1]), [WEAK, 1], [WEAK, 2], [WEAK, 3], [MID, 7]], best = {};
  for (const [skill, seed] of plan) {
    let hold = 0, worstGate = 0, lastNext = -1; const r = await L.run(def, { skill, seed, all: race, each: ev => { if (ev.next !== lastNext) { lastNext = ev.next; hold = 0; } else if (ev.state === 'running') { hold += 1 / 120; worstGate = Math.max(worstGate, hold); } } });
    const R = r.result, tag = `skill ${skill} seed ${seed}`; gate = Math.max(gate, worstGate);
    ok(!r.nan, tag + ': NaN'); ok(R, tag + ': did not end'); if (!R) continue;
    ok(!r.tele, `${tag}: ${r.tele} jumps in position`); ok(r.worst <= 5, `${tag}: player AI stuck ${f(r.worst)} s`);
    ok(R.medal === G.medalFor(def, R.value), tag + ': medal does not match value'); ok(R.table.every((x, i, a) => x.place === i + 1 && (!i || (x.time ?? 1e9) >= (a[i - 1].time ?? 1e9))), tag + ': table order'); ok(R.table.find(x => x.player)?.place === R.place, tag + ': place');
    if (skill === AUTO) ok(R.medal === 'gold' || R.medal === 'silver', `${tag}: autopilot got ${R.medal} (${f(R.value)}) ${R.why}`); if (skill === WEAK || skill === MID) ok(R.medal, `${tag}: driver got no medal (${f(R.value)}) ${R.why}`);
    if (race) for (const n of r.rivals) { ok(n.time, `${tag}: ${n.name} did not finish`); ok(n.worst <= 5, `${tag}: ${n.name} stuck ${f(n.worst)} s`); const row = R.table.find(x => x.name === n.name); if (n.time && row.projected) ok(Math.abs(row.time - n.time) < 0.2 * n.time, `${tag}: ${n.name} projected ${f(row.time)}, real ${f(n.time)}`); if (n.time && !row.projected) ok(Math.abs(row.time - n.time) < .02, tag + ': time of ' + n.name); }
    if (skill === AUTO && seed === 1) rivals = r.rivals; rows.push({ skill, seed, value: R.value, time: R.time, medal: R.medal, crashes: r.crashes, rec: r.recoveries, top: r.top, npc: [r.rivals.reduce((a, n) => a + n.crashes, 0), r.rivals.reduce((a, n) => a + n.rec, 0)] });
  }
  const c = !/land|deliver/.test(def.kind) && G.makeEvent(def, { data: await L.worldData(def.world), env: L.env(def.world), seed: 1 });
  return { id, world: def.world, kind: def.kind, vehicle: def.vehicle, unit: def.unit, laps: def.laps || 1, length: c ? c.course.L * (def.laps || 1) : null, medals: def.medals, rows, rivals, gate, fails: fails.map(m => `${id}: ${m}`) };
}

(async () => {
  if (arg && arg !== '--logic') { const r = await one(arg); console.log(process.send ? JSON.stringify(r) : JSON.stringify(r, null, 1)); if (process.send) process.send(r); process.exitCode = r.fails.length ? 1 : 0; return; }
  const t0 = Date.now(); logic(); await roam(); await again(); if (arg !== '--logic' && G.EVENTS) {
    console.log('physics commits: ' + L.stamp()); catalogue(); await grids(); const list = G.EVENTS.filter(e => e.medals).map(e => e.id), out = {}, queue = list.slice();
    await Promise.all([...Array(Math.max(2, os.cpus().length - 2))].map(async () => { let id; while ((id = queue.shift())) await new Promise(done => { const p = cp.fork(__filename, [id], { stdio: ['ignore', 'ignore', 'pipe', 'ipc'] }); let err = ''; p.stderr.on('data', d => { err += d; }); p.on('message', m => { out[id] = m; }); p.on('exit', () => { if (!out[id]) fails.push(id + ': ' + err.slice(0, 400)); done(); }); }); }));
    const v = r => r.unit === 'place' ? r => r.time?.toFixed(0) : r => r.value == null ? 'fail' : r.value.toFixed(1), M = { gold: 'G', silver: 'S', bronze: 'B', null: '-' };
    console.log('\nPlayer driven by the AI. Each cell: time in s (m for jump and land) and medal. auto = autopilot() on 3 seeds, weak = skill 0.3 on 3 seeds.');
    const cell = (r, x) => x ? v(r)(x) + M[x.medal] : 'none', line = a => a.map((s, i) => String(s).padEnd([17, 15, 6, 22, 8, 8, 8, 8, 22, 20, 11, 12][i] || 0)).join(' ');
    console.log(line(['event', 'what', 'm', 'auto x3', '1.0', '0.8', '0.6', '0.45', 'weak x3', 'medals G/S/B', 'crash/rec', 'rivals c/r', 'rival times']));
    for (const id of list) { const r = out[id]; if (!r) continue; if (r.unit !== 'place') { const vals = r.rows.map(x => x.value).filter(x => x != null), up = r.kind === 'jump', top = up ? Math.max(...vals) : Math.min(...vals); ok(up ? r.medals.gold <= top * 0.95 : r.medals.gold >= top * 1.02, `${id}: gold ${r.medals.gold} leaves no room next to the best AI ${top.toFixed(1)}`); } fails.push(...r.fails); const q = s => r.rows.filter(x => x.skill === s), sum = k => r.rows.reduce((a, x) => a + x[k], 0);
      console.log(line([id, `${r.kind} ${r.vehicle}`, r.length ? Math.round(r.length) : '-', q(AUTO).map(x => cell(r, x)).join(' '), ...[1, .8, .6, .45].map(s => cell(r, q(s)[0])), q(WEAK).map(x => cell(r, x)).join(' '), r.unit === 'place' ? 'place 1/2/3' : Object.values(r.medals).join('/') + ' ' + r.unit, `${sum('crashes')}/${sum('rec')}`, r.rows.reduce((a, x) => a + x.npc[0], 0) + '/' + r.rows.reduce((a, x) => a + x.npc[1], 0), (r.rivals || []).map(n => `${n.name.split(' ')[0]} ${n.time ? n.time.toFixed(0) : 'DNF'}`).join(', ')])); }
  }
  console.log(`\n${fails.length ? 'FAILED ' + fails.length : 'All passed'} in ${((Date.now() - t0) / 1000).toFixed(0)} s`); for (const m of fails) console.log('  ' + m); process.exitCode = fails.length ? 1 : 0;
})();
