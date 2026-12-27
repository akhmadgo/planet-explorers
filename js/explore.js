// Exploring a world on foot, by quad, buggy or drone, with its places, mine, robots and (if one is running) a story mission.
// main.js owns the loop. makeExplore changes the world's ground and rocks and puts them back in dispose().
{ globalThis.G ??= {};
const hyp = Math.hypot, TAU = Math.PI * 2, IDLE = { gas: 0, brake: 0, steer: 0, handbrake: true, lean: 0 }, HOVER = { fwd: 0, right: 0, up: 0, turn: 0, manual: false }, KEY = 'planetgame.places.v1';
const load = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; } }, store = o => { try { localStorage.setItem(KEY, JSON.stringify(o)); } catch { /* storage blocked: the visit is not kept */ } };
const NAME = { quad: 'quad bike', buggy: 'buggy', drone: 'drone' };
// How bad a crash is, from the speed of the hit. Limits are estimates.
G.crashLevel = v => { const h = v.hit || {}, why = v.why || ''; if (/^Left the mapped/.test(why)) return 'tipped';
  if (v.kind === 'drone') return h.v < 3 ? 'tipped' : h.v < 7 ? 'damaged' : 'wrecked';
  if (/^Rolled over/.test(why)) return 'tipped'; return (h.into || 0) > 1.5 * v.V.hard ? 'wrecked' : 'damaged'; };
G.makeExplore = ({ world, def, cams, audio, visuals = true }) => {
  const id = world.id, W = world.cfg || G.WORLDS[id], env = { g: W.g, rho: W.rho, a: W.a, wind: W.wind }, scene = world.scene, undo = [], trash = [], saved = load(), story = def.kind === 'story' ? G.MISSIONS.find(m => m.id === def.id) : null;
  // ---------- the ground with buildings and pits in it ----------
  const base = { ground: world.ground, normal: world.normal, rocks: world.rocks, inside: world.inside, surface: world.surface, rawGround: world.rawGround }; world.rawGround = world.ground;
  const sd = G.sitesData ? G.sitesData(id, world) : null;
  if (sd) {
    world.ground = sd.ground; world.inside = sd.inside; world.rocks = (x, z, r) => base.rocks(x, z, r).filter(o => !sd.clear(o.x, o.z, o.r)).concat(sd.solids(x, z, r));
    world.surface = (x, z) => sd.floor(x, z) == null ? base.surface(x, z) : { ...base.surface(x, z), mu: Math.max(.7, base.surface(x, z).mu), roll: .03, soft: .08 };
    world.normal = (x, z) => { if (sd.floor(x, z) == null) return base.normal(x, z); const e = .4, a = world.ground(x - e, z) - world.ground(x + e, z), b = world.ground(x, z - e) - world.ground(x, z + e), l = hyp(a, 2 * e, b); return [a / l, 2 * e / l, b / l]; };
  }
  let mine = null; if (G.MINES?.[id] && G.makeMine) { mine = G.makeMine(id, { data: world, env, seed: 3, save: saved['mine-' + id] || null }); undo.push(G.mineApply(world, mine)); }
  const factory = id === 'moon' && G.makeFactory ? G.makeFactory({ seed: 5, save: saved.factory || null }) : null;
  const sites = visuals && G.makeSites ? G.makeSites(id, world, scene) : null, mineView = visuals && mine && G.makeMineView ? G.makeMineView(mine, world, scene) : null, factoryView = visuals && factory && G.makeFactoryView ? G.makeFactoryView(factory, scene, world) : null;
  for (const v of [sites, mineView, factoryView]) v?.ready?.();
  G.Story?.place?.(id, world, sd);

  // ---------- the player and the vehicles ----------
  const spots = sd?.spots || [], first = story?.start || (spots.find(s => /radio/.test(s.id)) || spots[0])?.id, at = first && G.storyTarget ? G.storyTarget(first, { world: id, spots }) : { x: 0, z: 0, r: 2 };
  const free = (x, z, r) => !world.rocks(x, z, r).length && Math.abs(world.ground(x + .6, z) - world.ground(x - .6, z)) < .6 && Math.abs(world.ground(x, z + .6) - world.ground(x, z - .6)) < .6;
  const stand = (x, z) => { for (let r = 0; r < 12; r += .6) for (let k = 0; k < 16; k++) { const a = k * TAU / 16, X = x + Math.sin(a) * r, Z = z + Math.cos(a) * r; if (free(X, Z, .5) && (world.inside?.(X, Z) ?? null) === (world.inside?.(x, z) ?? null)) return [X, Z]; } return [x, z]; };
  const parked = { world: id, vehicles: story ? story.vehicles || [] : [{ kind: 'quad', spot: first }, { kind: 'buggy', spot: first }, ...(W.drone === false || !(W.rho > 1e-4) ? [] : [{ kind: 'drone', spot: first }])] };
  const cars = (sd ? G.storyParking(parked, world, sd) : parked.vehicles.map((v, i) => ({ kind: v.kind, x: 6 + i * 6, z: 0, yaw: 0 }))).map((p, i) => { const v = G.makeVehicle(p.kind, { data: world, env, seed: 11 + i }); v.reset(p.x, p.z, p.yaw); return v; });
  const s0 = stand(at.x, at.z), out = cars[0] || { x: at.x, z: at.z - 5 }, walker = G.makeWalker({ data: world, env, seed: 5 }); walker.reset(s0[0], s0[1], story ? Math.atan2(-(at.x - s0[0]) || 0, -(at.z - s0[1]) || -1) : Math.atan2(-(out.x - s0[0]), -(out.z - s0[1])));
  const cast = [], me = visuals ? G.makeAstronaut({ color: 0xe6542c, world: id }) : null; if (me) scene.add(me.root);
  const cp = { u: { name: 'You' }, v: walker, model: me, down: false }; cast.push(cp);
  for (const v of cars) { const model = visuals ? G.makeModel(v.kind, { color: v.kind === 'buggy' ? '#2f7fb8' : '#e6542c', rider: true, world: id }) : null; if (model) scene.add(model.root); cast.push({ u: { name: NAME[v.kind] }, v, model, down: false }); }
  const fx = visuals ? G.makeFx(scene, world) : null;
  let car = null, mode = 'walk', time = 0, note = null, noteN = 0, card = null, cardT = 0, siteId = null, slow = 0, hint = '', hintT = 0, over = false, fact = null;
  const say = (text, s = 3) => { note = { text, n: ++noteN }; void s; }, active = () => car || walker;

  // ---------- robots that belong to the mission ----------
  const crew = G.makeRobots && sd ? G.makeRobots(id, world, visuals ? scene : null) : null, bots = crew?.list || []; if (story && crew) crew.assign(story);
  const spotAt = q => { const p = spots.find(o => o.id === q); return p ? { x: p.x, z: p.z } : null; };
  // what each robot can know, from the state of the story
  const facts = () => { const f = mission?.fx || {}, o = {}; if (story?.robots?.some(r => r.id === 'kettle')) o.kettle = { doorDelta: f.door === 'shut' ? 5 : 0, leak: f.leak > 0 ? spotAt('mars-farm.patch') : null, crop: f.crop };
    if (f.tag === 'crate') o.bracket = { tagged: spotAt('moon-crate.crate'), buried: f.buried }; if (f.lamp !== undefined) o.wick = { lit: f.lamp, iceK: f.lamp === false && !f.lampRaised ? 101 : 95, limitK: 100 }; if (f.tallyAt && f.tallyAt !== 'crew') o.tally = { post: true }; return o; };
  const ctx = () => ({ walker, vehicle: car, mode, robots: bots, spots, sites: sd, clock: time, world: id, data: world });
  const bring = v => { for (let r = 4; r < 30; r += 2) for (let k = 0; k < 12; k++) { const x = walker.x + Math.sin(k * TAU / 12) * r, z = walker.z + Math.cos(k * TAU / 12) * r; if (free(x, z, 2) && !world.inside?.(x, z) && !cars.some(o => o !== v && hyp(o.x - x, o.z - z) < 4)) { v.reset(x, z, walker.yaw); return true; } } return false; };
  let mission = null; if (story) { const old = G.Story?.resume?.(ctx()); mission = old && old.def.id === story.id && old.state === 'active' ? old : G.makeMission(story, ctx()); if (mission === old && mission.checkpoint) { const q = stand(...mission.checkpoint); walker.reset(q[0], q[1], walker.yaw); for (const v of cars) if (hyp(v.x - q[0], v.z - q[1]) > 30) bring(v); } }     // the vehicle you left with is there too
  if (visuals && mission?.def.steps[mission.i]?.type === 'tour') mission.tour ||= mission.newTour();      // plans the walk now, not in the first picture
  const people = new Map(), spare = new Map(), actors = new Map(); let liftoff = null, cam0 = null, unwatch = false;

  // ---------- getting on and off, and the action key ----------
  const near = () => { let b = null; for (const v of cars) { if (v === car) continue; const d = hyp(v.x - walker.x, v.z - walker.z); if (d < 3.2 && (!b || d < b.d)) b = { v, d }; } return b?.v || null; };
  const spotNear = () => { let b = null; for (const s of spots) { const d = hyp(s.x - walker.x, s.z - walker.z); if (d < (s.r || 1.5) + .8 && (!b || d < b.d)) b = { s, d }; } if (b) return b.s; if (mine) for (const s of mine.spots || []) if (hyp(s.x - walker.x, s.z - walker.z) < (s.r || 2) + 1) return { ...s, mine: true }; return null; };
  function mount(v) {
    const f = fault(v); if (f && NEED[f.level]) { if (!f.on) { f.on = true; f.left = NEED[f.level]; } return; }
    if (v.state === 'crashed' || (v.q && 1 - 2 * (v.q[0] ** 2 + v.q[2] ** 2) < .4)) { v.recover(); return say('You set the ' + NAME[v.kind] + ' upright.'); }
    const no = G.mountBlock(walker, v); if (no) return say(no); car = v; mode = v.kind === 'drone' ? 'fly' : 'drive'; cams.reset(0); if (mode === 'fly') cams.state.home = { x: walker.x, z: walker.z }; api.changed = true;
  }
  function leave() {
    if (fault(car)) return onFoot(car);
    if (mode === 'fly') { if (car.airborne) return say('Land the drone first. Hold the down arrow.'); }
    else { if (car.speed > .8) return say('Stop first. Hold S.'); const p = G.dismountSpot(car, world); if (!p) return say('No room to get off here. Move a little.'); walker.reset(p.x, p.z, car.yaw); }
    car = null; mode = 'walk'; cams.reset(0); api.changed = true;
  }
  // ---------- crashes: tipped over (set it upright), damaged (repair it by hand) or wrecked (it cannot be fixed) ----------
  const faults = new Map(), fault = v => { if (v.state !== 'crashed') { faults.delete(v); return null; } let f = faults.get(v); if (!f) faults.set(v, f = { level: G.crashLevel(v), t: 0, left: 0, on: false }); return f; };
  const broken = () => { let b = null; for (const v of cars) if (v !== car && fault(v)) { const d = hyp(v.x - walker.x, v.z - walker.z); if (!b || d < b.d) b = { v, d, f: faults.get(v) }; } return b; };
  const NEED = { tipped: 0, damaged: 8, wrecked: 12 }, JOB = { tipped: 'Set the # upright', damaged: 'Repair the #', wrecked: 'Call for a new #' }, job = (f, v) => JOB[f.level].replace('#', NAME[v.kind]);
  const onFoot = v => { if (car !== v) return; if (v.kind !== 'drone') { const p = G.dismountSpot(v, world), q = p ? [p.x, p.z] : stand(v.x + 3, v.z); walker.reset(q[0], q[1], v.yaw); } car = null; mode = 'walk'; cams.reset(0); api.changed = true; };
  function fixed(v) { faults.delete(v); const hurt = v.damage; v.recover(); if (v.damage !== undefined) v.damage = Math.min(hurt, .4); }
  function mend(dt) {
    for (const v of cars) { const f = fault(v); if (!f) continue; f.t += dt;
      if (v === car && f.t > 2 && (v.kind === 'drone' || f.level !== 'tipped') && (v.speed < .5 || f.t > 5)) { onFoot(v); if (mission && f.level === 'wrecked' && mission.state === 'active') { mission.state = 'failed'; mission.why = `${v.why} The ${NAME[v.kind]} is beyond repair. Try again with a new one.`; } }
      if (!f.on) continue; if (mode !== 'walk' || walker.state === 'down' || hyp(v.x - walker.x, v.z - walker.z) > 4.6) { f.on = false; say('You walked away. The work stopped.'); continue; }
      if ((f.left -= dt) <= 0) { fixed(v); say(f.level === 'wrecked' ? `A new ${NAME[v.kind]} is here.` : `The ${NAME[v.kind]} works again.`); } }
  }
  const crashText = () => { const f = car && fault(car); if (!f) return ''; const n = NAME[car.kind], w = car.why || 'Crashed.'; return f.level === 'wrecked' ? `${w} The ${n} is beyond repair.` : f.level === 'damaged' ? `${w} The ${n} is damaged, but you can repair it.` : car.kind === 'drone' ? `${w} Walk to it and set it upright.` : `${w} Press R to set it upright.`; };
  // while something is broken the marker leads to it, unless the mission has moved on to work on foot
  const brokenGoal = () => { const b = mode === 'walk' && broken(); if (!b || (mission && !['drive', 'fly'].includes(mission.def.steps[mission.i]?.type) && b.d > 30)) return null; const { v, f } = b; return { x: v.x, y: v.y, z: v.z, distance: b.d, text: f.on ? `${f.level === 'wrecked' ? 'A new ' + NAME[v.kind] + ' is on its way' : 'Repairing the ' + NAME[v.kind]}. Stay close. ${Math.ceil(f.left)} s` : `${b.d > 4.2 ? 'Walk to the ' + NAME[v.kind] + '. ' : ''}${{ tipped: 'It fell over.', damaged: 'It is damaged and can be repaired.', wrecked: 'It is beyond repair.' }[f.level]}` }; };

  const prompt = () => { if (over || mission?.dialog) return null; if (mode === 'walk') { const b = broken(); if (b && b.d < 4.2) return b.f.on ? null : job(b.f, b.v); } if (mode !== 'walk') return mission?.objective?.hint?.match(/get off|land the drone and put/i) || (car.speed < .8 && !car.airborne) ? mode === 'fly' ? 'Put the controller away' : 'Get off' : null;
    const m = mission?.objective?.prompt; if (m) return m; const v = near(); if (v) return v.kind === 'drone' ? 'Fly the drone' : 'Get on the ' + NAME[v.kind]; const s = spotNear(); return s && (!mission || s.mine || s.siteId === mine?.siteId || s.siteId === 'moon-works') ? s.action || s.label : null; };
  function use() {
    if (over) return; if (mission?.dialog) { if (!mission.dialog.choices) mission.interact(); return; } if (mode !== 'walk') return leave(); { const b = broken(); if (b && b.d < 4.2) return mount(b.v); }
    if (mission?.objective?.prompt) return void mission.interact(); const v = near(); if (v) return mount(v); const s = spotNear(); if (!s) return;
    if (s.mine || s.siteId === mine?.siteId) return api.panel = { name: 'mine', props: { mine } }; if (factory && s.siteId === 'moon-works') return api.panel = { name: 'factory', props: { factory, station: s.id.split('.').pop() } };
    if (mission) return say('Nothing to do here now. Follow the marker.'); const c = (G.SITES[id] || []).find(q => q.id === s.siteId); if (c) { showCard(c); } }
  const showCard = c => { card = { title: c.name, blurb: c.blurb, facts: (c.facts || []).slice(0, 4) }; cardT = 14; };

  // ---------- one physics step ----------
  function step(dt, input) {
    time += dt; if (over) input = null; if (mission?.dialog) input = null;
    if (mode === 'walk') { walker.vehicles = cars; walker.carrying = mission?.carrying || null; walker.step(dt, input || {}); if (cams.state.watch && input && (input.fwd || input.right || input.look?.[0] || input.look?.[1])) unwatch = true; }
    else { if (mode === 'drive') { walker.x = car.x; walker.z = car.z; walker.y = car.y; walker.yaw = car.yaw; walker.vx = walker.vy = walker.vz = 0; } else walker.step(dt, {}); walker.refill?.(dt); }
    for (const v of cars) { if (v === car && input?.recover) { const f = fault(v); if (!f || (f.level === 'tipped' && v.kind !== 'drone')) v.recover(); } v.step(dt, v === car ? input || (v.kind === 'drone' ? HOVER : IDLE) : v.kind === 'drone' ? HOVER : IDLE); if (Math.abs(v.x) > 1480) { v.x = Math.sign(v.x) * 1480; v.vx = 0; } if (Math.abs(v.z) > 1480) { v.z = Math.sign(v.z) * 1480; v.vz = 0; } }
    mend(dt); if (cars.length > 1) G.collide(cars, dt); mine?.step(dt, { player: { x: active().x, z: active().z, mode }, clock: time }); factory?.step(dt); crew?.step(dt, { player: active(), others: cars, facts: facts() });
    if (mission) { if (!mission.dialog || mission.tour) mission.step(dt, ctx()); }
    slow += dt; if (slow > .5) { slow = 0; places(); }
    if (cardT > 0 && (cardT -= dt) <= 0) { card = null; fact = null; }
  }
  let keepT = 0;
  function places() {
    const p = active(); let s = null; for (const q of G.SITES?.[id] || []) if (hyp(q.x - p.x, q.z - p.z) < (q.r || 20) + 12) s = q;
    if (s && s.id !== siteId && !mission?.dialog) { showCard(s); } siteId = s ? s.id : hyp(1, 0) && siteId && (() => { const q = G.SITES[id].find(o => o.id === siteId); return q && hyp(q.x - p.x, q.z - p.z) < (q.r || 20) + 40 ? siteId : null; })();
    if (mode === 'walk' && G.Story?.collect) { const f = G.Story.collect(id, walker.x, walker.z); if (f) { audio?.beep('unlock'); card = { title: f.title || f.name || 'You found something', blurb: f.text || f.blurb || '', facts: f.fact ? [f.fact.text ? f.fact : { text: f.fact, label: f.label || 'measured', url: f.url }] : [] }; cardT = 16; } }
    if ((keepT += .5) >= 5) { keepT = 0; keep(); }
  }
  function keep() { if (!api.fresh && mission?.state === 'active' && !mission.tour) try { G.Story.keep(mission); } catch (e) { console.warn(e); } if (mine?.save) saved['mine-' + id] = mine.save(); if (factory?.save) saved.factory = factory.save(); store(saved); }

  // ---------- pictures ----------
  const FX = { lamp: 'titan-lamp.lamp', buried: 'moon-crate.buried', lampRaised: 'titan-lamp.raised', panels: 'mars-solar.panels', crop: 'mars-farm.crop', door: 'mars-farm.door', leak: 'mars-farm.leak', relay: 'proxima-relay.relay', power: 'mars-base.power' }, was = {};
  const robot = id => { let o = actors.get(id); if (!o) { const cart = id === 'plumb', m = G.makeWorksRobot({ frame: cart ? 'clog' : 'stilt', arms: cart ? 'long' : 'light', tool: cart ? 'bed' : 'hands', battery: 'small', ballast: 'none' }, { indoors: !cart }), box = new G.THREE.Mesh(new G.THREE.BoxGeometry(.46, .36, .4), new G.THREE.MeshStandardMaterial({ color: 0xd98a3a, roughness: .7 })); box.castShadow = true; box.position.set(0, 1.12, -.48); m.root.add(box); actors.set(id, o = { m, box, x: null, z: 0 }); scene.add(m.root); } return o; };
  const pad = () => { if (liftoff || !G.makeLaunch) return; const S = sites?.ships?.['moon-ship'], part = (G.SITE_PARTS?.['moon-ship'] || []).find(q => q.k === 'ship' && q.id), r = S?.root; if (!part || !r) return;
      const L0 = G.makeLaunch(part.id, { world: id, x: r.position.x, y: r.position.y, z: r.position.z, heading: r.rotation.y, count: 20 }); liftoff = { L: L0, S, view: G.makeLaunchView(L0, scene, { ship: S, ground: (x, z) => world.ground(x, z) }) }; };
  function crowd(dt) {
    const T = mission?.tour; if (!T) { for (const [k, p] of people) { p.o.dispose(); people.delete(k); } for (const [k, o] of spare) { o.dispose(); spare.delete(k); } return; }
    if (!T.drawn) { T.drawn = true; for (const p of T.people) for (const suit of [true, false]) { const o = G.makePerson({ ...p.figure, suit }); o.root.visible = false; spare.set(p.id + suit, o); scene.add(o.root); } for (const s of T.stops || []) if (s.actor) robot(s.actor.id).m.root.visible = false; if (T.stops?.some(s => s.id === 'launch')) pad(); }      // both sets of clothes, the robots and the engine dust wait hidden
    for (const p of T.people) {                                  // a new walker means the person changed clothes in an airlock
      let o = people.get(p.id); if (!o || o.w !== p.walker || o.suited !== p.suited) { o?.o.dispose(); const k = p.id + p.suited, r = spare.get(k); spare.delete(k); o = { w: p.walker, suited: p.suited, o: r || G.makePerson({ ...p.figure, suit: p.suited }) }; o.o.root.visible = true; people.set(p.id, o); scene.add(o.o.root); } o.o.update(p.walker, dt); }
    for (const q of T.actors || []) {                            // robots in the show: Seven in the test hall, Plumb at the mine
      const o = robot(q.id); if (o.x === null) { o.x = q.x; o.z = q.z; o.m.root.visible = true; }
      const sp = dt > 0 ? Math.min(2, hyp(q.x - o.x, q.z - o.z) / dt) : 0; o.x = q.x; o.z = q.z; o.m.root.position.set(q.x, q.y, q.z); o.m.root.rotation.y = q.yaw; o.box.visible = !!q.carrying && q.id !== 'plumb'; o.m.update(dt, { speed: sp > .05 ? sp : 0 }); }
    const L = T.launch; if (!L) return; pad(); if (!liftoff) return;
    liftoff.L.seek(L.t); liftoff.view.update(dt, cam0, innerHeight); const on = L.t > -9 && L.t < 26 && !unwatch && mode === 'walk'; if (on) { const q = liftoff.view.ship.root.position; cams.state.watch = { x: q.x, y: q.y + (liftoff.L.ship === 'dabchick' ? 4 : 18), z: q.z, size: liftoff.L.ship === 'dabchick' ? 14 : 50 }; } else if (cams.state.watch) { cams.state.watch = null; cams.state.lens = 0; cams.state.snap = true; } const d = hyp(liftoff.L.x - walker.x, liftoff.L.z - walker.z), k = liftoff.L.shake(d); if (k > .02 && cams.bump) cams.bump(k * .02);
  }
  function frame(dt, cam) {
    cam0 = cam;
    const p = active(), eyes = mode === 'walk' && !cams.state.watch && cams.eyes(world, walker); for (const c of cast) { if (c.v === walker) { c.model.root.visible = mode === 'walk'; if (mode === 'walk') { c.model.setHelmetView(eyes); c.model.update(walker, dt); } } else { c.model.update(c.v, dt); for (const n of ['pilot', 'torso']) void n; c.model.showRider?.(c.v === car && mode === 'drive'); c.model.firstPerson?.(c.v === car && mode === 'drive' && cams.state.view === 1); } }
    crew?.update(dt, p); crowd(dt); fx.update(cars, dt, cam); sites?.update(dt, p, cam, [walker, ...(mission?.tour?.people || [])]); mineView?.update(dt, p, cam); factoryView?.update(dt, p, cam);
    if (mission) for (const k in mission.fx) if (mission.fx[k] !== was[k]) { was[k] = mission.fx[k]; if (FX[k]) sites?.set(FX[k], was[k]); if (['dust', 'storm', 'flare'].includes(k)) world.setWeather?.({ [k]: was[k] }); }
  }
  const airFrac = () => walker.f?.breathable ? null : walker.air;
  function hud() {
    const o = brokenGoal() || mission?.objective, T = mission?.tour; return { explore: true, crash: crashText(), mode, kind: mode === 'walk' ? 'walker' : car.kind, player: active(), objective: o && o.x != null ? { ...o, prompt: undefined } : o ? { ...o, distance: null } : null, prompt: prompt(), dialog: mission?.dialog || null, radio: mission?.radio || null, line: T?.line || null,
      toast: note && (!mission?.toast || note.n) ? note : null, news: mission?.toast || null, gauges: mission?.gauges || [], fact: T?.fact || fact, card, notes: mission?.notes || [], air: airFrac() == null ? null : { left: walker.airLeft, frac: airFrac() }, health: walker.health ?? 1, down: walker.state === 'down',
      vehicles: cars.filter(v => v !== car).map(v => ({ x: v.x, z: v.z, kind: v.kind })), sites: (G.SITES?.[id] || []).map(s => ({ x: s.x, z: s.z, name: s.name })), canSkip: !!T?.canSkip };
  }
  const api = { def, world, cast, cars, walker, bots, sites, mine, factory, fx, changed: false, panel: null, get mission() { return mission; }, get mode() { return mode; }, get car() { return car; }, get active() { return active(); }, get kind() { return mode === 'walk' ? 'walker' : car.kind; }, get model() { return cast.find(c => c.v === active())?.model; }, get paused() { return !!(mission?.dialog && !mission.tour); },
    step, frame, hud, use, fault, choose(i) { if (!mission?.dialog) return; if (mission.dialog.choices) mission.choose(i); else mission.interact(); }, skipWalk() { const p = mission?.tour?.canSkip && mission.tour.skipWalk(); if (p) { if (mode === 'walk') walker.reset(p.x, p.z, p.yaw); cams.state.snap = true; } },
    unwatch() { unwatch = true; }, stop(b = true) { over = b; }, retry() { over = false; walker.recover(); if (mission?.state === 'failed') { const c = mission.checkpoint; mission.retry(); if (c && mode === 'walk') { const q = stand(...c); walker.reset(q[0], q[1], walker.yaw); } for (const v of cars) if (fault(v)) { faults.delete(v); if (!bring(v)) v.recover(); } } }, reached() { mission?.arrive(); keep(); }, say, keep,
    dispose() { keep(); undo.reverse().forEach(f => f?.()); Object.assign(world, base); if (base.rawGround === undefined) delete world.rawGround; for (const c of cast) { c.model?.dispose(); c.model?.root.removeFromParent(); } for (const p of people.values()) p.o.dispose(); for (const o of spare.values()) o.dispose(); if (mission?.tour) mission.tour.drawn = false; for (const o of actors.values()) { o.box.geometry.dispose(); o.box.material.dispose(); o.m.dispose(); } liftoff?.view.dispose(); cams.state.watch = null; cams.state.lens = 0; crew?.dispose(); fx?.dispose(); mineView?.dispose(); factoryView?.dispose(); sites?.dispose(); world.setWeather?.({ dust: 0, storm: false, flare: 0 }); trash.forEach(f => f()); } };
  if (!story && def.site) { const q = (G.SITES?.[id] || []).find(o => o.id === def.site); if (q) {   // start beside the chosen place, vehicles close by
    const R = (q.r || 20) + 8, clear = (x, z, r) => !world.rocks(x, z, r).length && !world.inside?.(x, z) && Math.abs(world.ground(x + 1.5, z) - world.ground(x - 1.5, z)) < 1 && Math.abs(world.ground(x, z + 1.5) - world.ground(x, z - 1.5)) < 1; let put = 0; const todo = [walker, ...cars];
    for (let k = 0; k < 160 && put < todo.length; k++) { const a = q.yaw + k * .13, r = R + Math.floor(k / 48) * 6, x = q.x + Math.sin(a) * r, z = q.z + Math.cos(a) * r; if (!clear(x, z, 2.2) || todo.slice(0, put).some(o => hyp(o.x - x, o.z - z) < 4)) continue; todo[put++].reset(x, z, Math.atan2(-(q.x - x), -(q.z - z))); } } }
  if (!story && def.vehicle && def.vehicle !== 'walker') { const v = cars.find(c => c.kind === def.vehicle), p = v && G.dismountSpot(v, world); if (p) { walker.reset(p.x, p.z, v.yaw); walker.vehicles = cars; for (let i = 0; i < 30; i++) { v.step(1 / 120, v.kind === 'drone' ? HOVER : IDLE); walker.step(1 / 120, {}); } mount(v); api.changed = false; } }
  return api;
};
}
