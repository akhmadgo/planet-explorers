// Robot mining crews on the Moon, Mars and Titan. The first block is pure logic (runs in Node), the second block draws it.
// To use it (main.js):
//   const mine = G.makeMine(world.id, { data: world, env, seed, save }); const undo = G.mineApply(world, mine); const view = G.makeMineView(mine, world, world.scene);
//   each frame: mine.step(dt, { player: { x, z, mode } }); view.update(dt, focus, camera);   leaving: store mine.save(); view.dispose(); undo();
//   near a spot of mine.spots: mine.menu(spot.id) -> { speaker, lines, choices:[{ id, label }] }; mine.choose(spot.id, choice.id, vehicle) -> next menu or null.
//   digging by hand: mine.playerDig(x, z) -> { kg, text } (stand near a pit). Notices: mine.on(e => e.text). Numbers for the screen: mine.readout().
{ globalThis.G ??= {};
const { hypot, min, max, abs, PI, sin, cos, atan2, sqrt, tan, floor, round } = Math, clamp = (v, a, b) => v < a ? a : v > b ? b : v, wrap = a => atan2(sin(a), cos(a));

// ---------- published numbers ----------
const SRC = {
  rassor: 'https://ntrs.nasa.gov/citations/20210011366', ipex: 'https://ntrs.nasa.gov/citations/20240008162', drums: 'https://technology.nasa.gov/patent/KSC-TOPS-7',
  mre: 'https://dspace.mit.edu/handle/1721.1/98589', fesi: 'https://elib.dlr.de/192364/', soilModel: 'https://ntrs.nasa.gov/citations/20220018853', soilLoose: 'https://arxiv.org/abs/2602.03829',
  valley: 'https://ntrs.nasa.gov/citations/19980018154', mwip: 'https://sciences.ucf.edu/class/wp-content/uploads/sites/23/2020/04/Mars_Water_ISRU_Stud1.pdf', leshin: 'https://authors.library.caltech.edu/41555',
  tisr: 'https://ntrs.nasa.gov/citations/20220016292', ice: 'https://doi.org/10.1029/2012JE004101', tholin: 'https://arxiv.org/abs/1806.08056', dunes: 'https://www.esa.int/Science_Exploration/Space_Science/Cassini-Huygens/The_two_faces_of_Titan_s_dunes', repose: 'https://doi.org/10.1002/grl.50586' };
const f = (text, label, url) => url ? { text, label, url } : { text, label };
const COMMON = [
  f('Each digger is based on a NASA test robot: 66 kg, 174 kg of soil an hour, and 4 watt-hours for each kilogram dug.', 'measured', SRC.rassor),
  f('A digger carries 80 kg a trip, as assumed in a NASA planning study.', 'plausible', SRC.mwip),
  f('Two digging drums that turn opposite ways cancel most of the sideways push. That is how a light robot can dig in low gravity.', 'measured', SRC.drums),
  f('Loose slopes here slide until they are no steeper than 33 degrees. Dune slopes on Mars and Earth rest at nearly the same angle, so weaker gravity changes little.', 'measured', SRC.repose),
  f('Digging, charging and processing run 60 times faster than real, so a shift fits in minutes. Robots drive at 1.3 to 2 m/s. The real test digger drives at 0.3 m/s.', 'fiction', SRC.ipex),
  f('Wheel grip, the 10% push left over with opposite drums, batteries and the crew itself are estimates.', 'plausible')];
const TS = 60;                                            // work clock: seconds of work per second of play
const DIG = { mass: 66, cap: 80, rate: 174, Wh: 4, width: .7, cut: .05, battWh: 3000, idleW: 60, speed: 1.3 };
const KWH_MARS = kw => kw * 480 * 24 / 16000;             // planning study: 16 t of water in 480 days

const W = {
  moon: { x: 440, z: -230, siteName: 'Oxygen mine', resource: 'Moon soil', product: 'oxygen', byproduct: 'iron-silicon metal', method: 'Melt the soil and run a current through it',
    supply: 1000, plantRate: 190, repose: 33, loose: 1500,
    sites: { a: { name: 'Main pit', what: 'packed soil', rho: 1500, rhoDeep: 1920, c: 520, cDeep: 3000, phi: 42, out: [.1, .1046], kWh: 4.95, label: 'plausible' },
             b: { name: 'Fresh ground', what: 'loose soil that gets packed deeper down', rho: 1500, rhoDeep: 1920, c: 520, cDeep: 3000, phi: 42, out: [.1, .1046], kWh: 4.95, label: 'plausible' } },
    facts: [
      f('About 10 kg of soil gives 1 kg of oxygen in NASA plans for a test plant.', 'plausible', SRC.ipex),
      f('A plant that melts soil needs about 50 kWh for each kilogram of oxygen: 56.5 kW makes 10 tonnes a year. This mine is larger, so using the same number is an estimate.', 'plausible', SRC.mre),
      f('The melt also gives iron-silicon metal, about 1.05 kg for each kilogram of oxygen.', 'plausible', SRC.fesi),
      f('Soil gets denser and stickier with depth: 1.3 to 1.9 tonnes per cubic metre, and more than 3 kPa of stickiness below half a metre.', 'measured', SRC.soilModel),
      f('Loose soil near the surface has a stickiness of about 0.5 kPa and a friction angle of 42 degrees.', 'measured', SRC.soilLoose),
      f('The valley floor soil is 10 to 15 m thick, with rock rich in titanium and iron. This mine does not look for ice, which is expected only near the poles.', 'measured', SRC.valley),
      f('Power comes by cable from small reactors out of sight. 1,000 kW is an estimate of what this plant needs.', 'plausible')] },
  mars: { x: 179, z: -300, siteName: 'Water mine', resource: 'Soil with water in its minerals', product: 'water', byproduct: '', method: 'Heat the soil until its minerals let go of their water',
    supply: 40, plantRate: 190, repose: 33, loose: 1500,
    sites: { a: { name: 'Main pit', what: 'ordinary Mars soil', rho: 2000, c: 1000, phi: 33, out: [.0126, 0], kWh: KWH_MARS(8) * .0126, label: 'plausible' },
             b: { name: 'Clay patch', what: 'sticky clay-rich ground with about twice the water', rho: 2000, c: 4000, phi: 33, out: [.0274, 0], kWh: KWH_MARS(5) * .0274, label: 'fiction' } },
    facts: [
      f('Curiosity heated soil in Gale Crater and found 1.5 to 3% water by weight, locked inside the grains.', 'measured', SRC.leshin),
      f('A NASA paper gives about 4% water for Jezero Crater. Nobody has mined it, so this mine uses lower yields.', 'plausible', SRC.rassor),
      f('Ordinary soil heated to 300 °C should give about 1.3% water, for about 5.8 kWh a kilogram. Clay-rich soil should give about 2.7% for 3.6 kWh.', 'plausible', SRC.mwip),
      f('16 tonnes of water and 19 tonnes of carbon dioxide make 35 tonnes of fuel and oxygen for a flight home. That step is not shown here.', 'plausible', SRC.mwip),
      f('This mine does not assume any ice. The clay patch at this exact spot is made up.', 'fiction'),
      f('Soil stickiness on Mars is an estimate.', 'plausible')] },
  titan: { x: -341, z: 120, siteName: 'Ice and sand mine', resource: 'Broken ice and dune sand', product: 'oxygen', byproduct: 'dry organic sand', method: 'Melt the ice and split it with electricity. Dry and sort the sand',
    supply: 800, plantRate: 190, repose: 33, loose: 700,
    sites: { a: { name: 'Broken ice', what: 'gravel of rock-hard water ice', rho: 700, c: 3000, phi: 35, out: [.8, .1], kWh: .8 * 3.52 / .72, label: 'fiction' },
             b: { name: 'Sand drift', what: 'dark organic sand, light and slightly sticky', rho: 800, c: 1000, phi: 33, out: [0, .95], kWh: .05, label: 'fiction' } },
    facts: [
      f('Titan’s dune sand is made of solid hydrocarbons from the air, not of rock like most sand on Earth.', 'measured', SRC.dunes),
      f('Splitting water takes 3.5 kWh for each kilogram of oxygen, and a real machine is about 72% efficient. Waste heat from the power plant melts the ice.', 'plausible', SRC.tisr),
      f('Fine-grained ice with grit in it may be several times stronger than 1 MPa. The crew digs ice that is already broken into gravel.', 'plausible', SRC.ice),
      f('Titan sand is probably softer and weaker than sand on Earth.', 'measured', SRC.tholin),
      f('The organic sand is stored as a raw material. Its density, the ice share (90%) and the drying energy are estimates. Hydrogen from the ice is stored with it.', 'plausible'),
      f('No robot has dug on Titan. This whole mine is an invention built on those numbers.', 'fiction')] } };

// ---------- layout, metres from the mine centre. The ground grid covers x -32..32, z -52..12; the plant stands south of it ----------
const N = 129, CELL = .5, GX = -32, GZ = -51, SPAN = 64, AREA = CELL * CELL, REACH = 40;
const LAY = { a: { x: -12, z: -26, r: 12, deep: 2.4 }, b: { x: 14, z: -38, r: 8, deep: 1.6 }, heap: { x: 18, z: -10, r: 5 },
  hopper: [-6, 20, 1.5, 1.2], furnace: [1, 28, 2.6, 4.4], tank: [9, 28, 1.6, 3.6], tank2: [13, 29, 1.2, 2.6], bin: [9, 19, 1.4, 2.8], console: [-14, 21, .5, 1.3], rack: [-13, 28, .6, 1.5], mast1: [-24, 13, .3, 7], mast2: [24, 13, .3, 7], depot: [17, 24], view: [3, -23],
  pads: [[-21, 24], [-21, 28], [-21, 32], [-25, 26], [-25, 30], [-25, 34]] };
const SOLID = ['hopper', 'furnace', 'tank', 'tank2', 'bin', 'console', 'rack', 'mast1', 'mast2'];
const RAMP = .23;                                         // ramp slope, about 13 degrees

G.MINES = {}; for (const w in W) G.MINES[w] = { siteId: 'mine-' + w, name: W[w].siteName, x: W[w].x, z: W[w].z, r: 75, resource: W[w].resource, product: W[w].product, byproduct: W[w].byproduct, method: W[w].method, facts: [...W[w].facts, ...COMMON] };

// ---------- rules a person can change, and the four things that can go wrong ----------
const RULES = {
  first: { text: 'What matters more when nobody is here', quota: 'Keep working towards the quota', power: 'Save power' },
  keepout: { text: 'Distance to keep from ground that is not scanned yet', 4: '4 metres', 6: '6 metres' },
  map: { text: 'Which map the hauler trusts', today: 'Today’s map, with the pit on it', survey: 'The first survey, from before the digging' },
  count: { text: 'What counts towards the quota', product: 'What the plant makes', soil: 'Kilograms of soil delivered' } };
const GOOD = { first: 'quota', keepout: 4, map: 'today', count: 'product' };
const FAULTS = {
  'nobody-home': { title: 'Nobody home', rule: 'first', bad: 'power', symptom: 'The shift log has gaps. Production is far too low.', fixText: 'Tell the lead robot that the quota comes before saving power.',
    cause: 'The crew was told to save power when nobody needs the site. It only counted people nearby as a need, like office lights with a motion sensor.',
    clues: [['gap', 'The log shows no digging while nobody was within 40 m.'], ['wake', 'The crew started again as soon as a person came close.']] },
  'out-of-reach': { title: 'Out of reach', rule: 'keepout', bad: 6, symptom: 'One digger parks beside new ground and measures it again and again. It never digs.', fixText: 'Tell the lead robot to let diggers scan from 4 metres.',
    cause: 'The digger had to scan new ground before going near it. Its scanner reaches 5 m, but it was told to stay 6 m away. Every scan came back empty.',
    clues: [['park', 'The digger stops 6 m from the marked ground, measures, backs up and tries again.'], ['scan', 'Its log says the scanner reaches 5 m. The scan is still at 0%.']] },
  'old-map': { title: 'The old map', rule: 'map', bad: 'survey', symptom: 'The hauler stands at the top of the ramp. Full diggers wait below.', fixText: 'Tell the lead robot to give the hauler today’s map.',
    cause: 'The hauler may only drive where the ground matches its map. The map was made before the pit was dug, so the ramp looked wrong to it.',
    clues: [['refuse', 'The hauler stops at the ramp, although the ramp is gentle.'], ['map', 'Its log compares the ground with a map from before the digging.']] },
  'busy-work': { title: 'Busy work', rule: 'count', bad: 'soil', symptom: 'More soil arrives than ever, but the plant makes less and less.', fixText: 'Tell the lead robot to count what the plant makes, not soil.',
    cause: 'The quota counted kilograms of soil. The waste heap is loose and easy to dig, so the crew dug up used soil and delivered it again.',
    clues: [['heap', 'Diggers are working on the waste heap.'], ['used', 'The plant reports used soil in its hopper.']] } };
G.MINE_FAULTS = Object.fromEntries(Object.entries(FAULTS).map(([id, d]) => [id, { id, title: d.title, symptom: d.symptom, fix: { rule: d.rule, value: GOOD[d.rule] } }]));

// ---------- duties, as data: the first one whose test is true decides what the robot does ----------
const full = r => r.kg >= r.cap * .98;
const DUTY = {
  person: { text: 'I stop when a person is right in front of me.', when: (m, r) => m.inWay(r), act: 'hold' },
  stopped: { text: 'I do nothing when I am told to stop.', when: (m, r) => r.order === 'stop', act: 'hold' },
  charge: { text: 'I charge before my battery runs out.', when: (m, r) => r.order === 'charge' || r.charging || r.batt < .15, act: 'charge' },
  save: { text: 'I save power when nobody needs the site.', when: m => !m.watched, act: 'sleep' },
  scan: { text: 'I scan new ground before I dig there.', when: (m, r) => r.job === 'dig' && m.needScan(r), act: 'scan' },
  carry: { text: 'I take my own load to the plant.', when: (m, r) => r.job === 'haul' && (full(r) || r.tipping), act: 'carry' },
  hand: { text: 'I give my load to the hauler.', when: (m, r) => r.job === 'dig' && (full(r) || r.giving), act: 'hand' },
  dig: { text: 'I fill the ore quota.', when: (m, r) => r.job === 'dig' || r.job === 'haul', act: 'dig' },
  waste: { text: 'I take used soil back to the heap.', when: (m, r) => r.wasteRun, act: 'dump' },
  deliver: { text: 'I take full loads to the plant.', when: (m, r) => r.leaving, act: 'deliver' },
  collect: { text: 'I collect soil from the diggers.', when: () => true, act: 'collect' },
  plant: { text: 'I keep the plant running.', when: (m, r) => r.job === 'process', act: 'process' },
  lead: { text: 'I give every robot a job and check on it.', when: (m, r) => r.role === 'lead', act: 'lead' },
  wait: { text: 'I wait for an order.', when: () => true, act: 'hold' } };
const LIST = { digger: ['scan', 'carry', 'hand', 'dig'], hauler: ['waste', 'deliver', 'collect'], processor: ['plant'], lead: ['plant', 'lead'] };
const CAN = { digger: ['dig', 'haul', 'charge', 'stop'], hauler: ['haul', 'charge', 'stop'], processor: ['process', 'charge', 'stop'], lead: ['process', 'charge', 'stop'] };
const ORDER_TEXT = { auto: 'Follow the lead robot', dig: 'Dig', haul: 'Haul', process: 'Run the plant', charge: 'Charge', stop: 'Stop' };
const NAMES = { moon: ['Tally', 'Burrow', 'Spade', 'Gravel', 'Wagon', 'Kiln'], mars: ['Ledger', 'Furrow', 'Rook', 'Pebble', 'Barrow', 'Samovar'], titan: ['Abacus', 'Auger', 'Shard', 'Cinder', 'Sled', 'Lantern'] };
const TOOLS = { shovel: { name: 'Shovel', soft: 15, hard: 3 }, pick: { name: 'Pick', soft: 6, hard: 10 } };   // kg for one stroke, which stands for a minute of work (estimate)

const sum = a => a[0] + a[1] + a[2];                      // loads are [soil from site a, soil from site b, used soil] in kg
const moveMix = (from, to, kg) => { const s = sum(from); kg = min(kg, s); if (s <= 0 || kg <= 0) return 0; const k = kg / s; for (let i = 0; i < 3; i++) { const q = kg >= s ? from[i] : from[i] * k; from[i] -= q; to[i] += q; } return kg; };
const cap1 = s => s ? s[0].toUpperCase() + s.slice(1) : s, clockText = t => `${floor(t / 60)}:${String(floor(t % 60)).padStart(2, '0')}`;

class Mine {
  constructor(world, { data, env, seed = 1, save = null, autoFaults = true } = {}) {
    const C = W[world], I = G.MINES[world]; if (!C) throw Error('no mine on ' + world);
    Object.assign(this, { world, C, info: I, siteId: I.siteId, x: I.x, z: I.z, r: I.r, seed, g: env?.g ?? G.WORLDS?.[world]?.g ?? 1.62, autoFaults, data });
    this.gx = this.x + GX; this.gz = this.z + GZ; this.rand = G.rng(seed * 7919 + 13); this.tanR = tan(C.repose * PI / 180);
    const ground = data.ground.mine0 || data.ground; this.raw = ground;             // the ground before any digging
    this.base = new Float64Array(N * N); this.D = new Float64Array(N * N); this.lim = new Float32Array(N * N); this.fixed = new Uint8Array(N * N); this.kind = new Uint8Array(N * N); this.cutYaw = new Float32Array(N * N); this.cutAmt = new Float32Array(N * N);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) this.base[j * N + i] = ground(this.gx + i * CELL, this.gz + j * CELL);
    this.hole = { x0: this.gx, z0: this.gz, x1: this.gx + SPAN, z1: this.gz + 92 };                    // the pits and the yard. Boulders inside were cleared when the mine opened
    this.rocks = (data.rocks0 || data.rocks || (() => []))(this.x, this.z - 5, 85).filter(o => !this.inHole(o)).map(o => ({ x: o.x, z: o.z, r: o.r, h: o.h ?? o.r }));
    this.shape(); this.queue = []; this.inQ = new Uint8Array(N * N); this.rev = 1; this.dirty = null;
    this.built = SOLID.map(k => ({ id: k, x: this.x + LAY[k][0], z: this.z + LAY[k][1], r: LAY[k][2], h: LAY[k][3], kind: 'machine' }));
    this.navInit(); this.listeners = []; this.fresh(); this.D0 = this.D.slice(); if (save) this.load(save);
  }
  at(k) { const p = LAY[k]; return [this.x + (p.x ?? p[0]), this.z + (p.z ?? p[1])]; }
  inHole(o) { const h = this.hole; return o.x > h.x0 && o.x < h.x1 && o.z > h.z0 && o.z < h.z1; }

  // ---------- the pit ----------
  shape() {                                               // how deep each spot may go, so walls and ramps stay safe and nothing is undermined
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const lx = GX + i * CELL, lz = GZ + j * CELL, k = j * N + i; let L = 0;
      ['a', 'b'].forEach((s, q) => { const p = LAY[s], dx = lx - p.x, dz = lz - p.z, d = hypot(dx, dz); if (d >= p.r) return;
        const [ux, uz] = this.rampDir(s), al = dx * ux + dz * uz, pe = abs(dx * uz - dz * ux); let v = min(p.deep, (p.r - d) * this.tanR * .92);
        if (al > 0) v = min(v, max(0, p.r - al) * RAMP + max(0, pe - 3) * this.tanR * .8);
        if (v > L) { L = v; this.kind[k] = q + 1; } });
      if (i < 2 || j < 2 || i > N - 3 || j > N - 3) this.fixed[k] = 1;
      this.lim[k] = L;
    }
  }
  rampDir(s) { const p = LAY[s], dx = LAY.hopper[0] - p.x, dz = LAY.hopper[1] - 6 - p.z, d = hypot(dx, dz); return [dx / d, dz / d]; }
  depth(x, z) {                                           // metres removed; negative on the waste heap
    const u = (x - this.gx) / CELL, v = (z - this.gz) / CELL; if (!(u >= 0 && v >= 0 && u <= N - 1 && v <= N - 1)) return 0;
    const i = min(N - 2, u | 0), j = min(N - 2, v | 0), a = u - i, b = v - j, k = j * N + i, D = this.D;
    return (D[k] * (1 - a) + D[k + 1] * a) * (1 - b) + (D[k + N] * (1 - a) + D[k + N + 1] * a) * b;
  }
  ground(x, z) { return this.raw(x, z) - this.depth(x, z); }
  touch(k) { if (!this.inQ[k]) { this.inQ[k] = 1; this.queue.push(k); } }
  mark1(k) { const i = k % N, j = k / N | 0, d = this.dirty ||= [i, j, i, j]; if (i < d[0]) d[0] = i; if (j < d[1]) d[1] = j; if (i > d[2]) d[2] = i; if (j > d[3]) d[3] = j; }
  wake(k) { this.mark1(k); this.touch(k); for (const o of [-N - 1, -N, 1 - N, -1, 1, N - 1, N, N + 1]) this.touch(k + o); this.rev++; }
  settle(budget = 1500) {                                 // loose soil slides to the angle of repose; every move takes from one spot and adds to the next
    const D = this.D, B = this.base, T = this.tanR; let n = 0; const Q = this.queue;
    while (n < Q.length && n < budget) { const k = Q[n++]; this.inQ[k] = 0; if (this.fixed[k]) continue; const h = B[k] - D[k]; let best = 1e-3, at = 0;
      for (const o of [-1, 1, -N, N, -N - 1, 1 - N, N - 1, N + 1]) { const q = k + o; if (this.fixed[q]) continue; const lim = T * CELL * (o === 1 || o === -1 || o === N || o === -N ? 1 : Math.SQRT2), e = h - B[q] + D[q] - lim; if (e > best) { best = e; at = o; } }
      if (at) { const v = best * .5; D[k] += v; D[k + at] -= v; this.cutAmt[k] *= .8; this.cutAmt[k + at] *= .6; this.slid += v * AREA; this.wake(k); this.wake(k + at); } }
    Q.splice(0, n); return Q.length === 0;
  }
  steepest() { let m = 0; const h = k => this.base[k] - this.D[k]; for (let j = 2; j < N - 3; j++) for (let i = 3; i < N - 3; i++) { const k = j * N + i; if (this.fixed[k] || abs(this.D[k]) < 1e-6) continue; for (const o of [1, N, N + 1, N - 1]) if (!this.fixed[k + o]) m = max(m, abs(h(k) - h(k + o)) / (CELL * (o === 1 || o === N ? 1 : Math.SQRT2))); } return Math.atan(m) * 180 / PI; }
  volume() { let v = 0; for (const d of this.D) v += d; return v * AREA; }
  soil(k) { const d = this.D[k], b = this.kind[k] === 2, S = this.C.sites[b ? 'b' : 'a']; if (d < -.02) return { rho: this.C.loose, c: 200, phi: 33, type: 2 };
    const t = S.rhoDeep ? clamp(d / .5, 0, 1) : 0; return { rho: S.rho + ((S.rhoDeep || S.rho) - S.rho) * clamp(d, 0, 1), c: S.c + ((S.cDeep || S.c) - S.c) * t, phi: S.phi, type: b ? 1 : 0 }; }
  node(x, z) { const i = round((x - this.gx) / CELL), j = round((z - this.gz) / CELL); return i < 2 || j < 2 || i > N - 3 || j > N - 3 ? -1 : j * N + i; }
  bite(x, z, kg, rad, into, limit, yaw = null) {                      // take up to kg of soil around a point; returns the kg taken
    const c = this.node(x, z); if (c < 0) return 0; const R = Math.ceil(rad / CELL), L = []; let ws = 0;
    for (let b = -R; b <= R; b++) for (let a = -R; a <= R; a++) { const i = c % N + a, j = (c / N | 0) + b, k = j * N + i; if (i < 2 || j < 2 || i > N - 3 || j > N - 3 || this.fixed[k]) continue; const d = hypot(this.gx + i * CELL - x, this.gz + j * CELL - z), w = max(0, 1 - (d / rad) ** 2), room = limit(k) - this.D[k]; if (w > 0 && room > 1e-4) { L.push([k, w, room]); ws += w; } }
    let got = 0; for (const [k, w, room] of L) { const s = this.soil(k), v = min(room * AREA, kg * w / ws / s.rho); this.D[k] += v / AREA; const m = v * s.rho; into[s.type] += m; got += m; this.led.vOut += v; if (yaw !== null && w > .2) { this.cutYaw[k] = yaw; this.cutAmt[k] = 1; } this.wake(k); }
    return got;
  }
  pour(x, z, kg) {                                        // tip soil onto the heap
    const v = kg / this.C.loose, L = [], c = this.node(x, z); for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) if (!this.fixed[c + b * N + a]) L.push(c + b * N + a);
    for (const k of L) { this.D[k] -= v / AREA / L.length; this.wake(k); } this.led.vIn += v;
  }

  // ---------- start of a shift ----------
  fresh() {
    this.t = 0; this.acc = 0; this.slid = 0; this.led = { dugAll: 0, dugOre: 0, hand: 0, vOut: 0, vIn: 0, product: 0, metal: 0, slag: 0, dumped: 0, taken: 0, gen: 0, plant: 0, pads: 0, spare: 0, seen: 0, unseen: 0 };
    this.hopper = [300, 0, 0]; this.hopperCap = 2400; this.bin = 0; this.stock = { ore: 0, product: 0, metal: 0, energy: 120, energyMax: 240 }; this.power = { supply: this.C.supply, plant: 0, charging: 0, use: 0 };
    this.rules = { ...GOOD }; this.site = 'a'; this.scanned = { a: true, b: false }; this.alerts = []; this.log = []; this.fault = null; this.done = []; this.calm = 0; this.watched = true; this.menus = {};
    this.hand = { load: [0, 0, 0], cap: 45, tool: 'shovel' }; this.cargo = { product: 0, metal: 0 }; this.map = null; this.rateLog = []; this.plantOn = false; this.running = 0; this.used = 0; this.player = null;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const k = j * N + i, lx = GX + i * CELL, lz = GZ + j * CELL;   // the first pit and heap were made before this shift
      const d = LAY.a, w = hypot(lx - d.x, lz - d.z), bench = .85 + (sin(lx * .5 + 1) * cos(lz * .43) > .1 ? .3 : 0); this.D[k] = this.kind[k] === 1 ? min(this.lim[k], w < 7 ? bench + .25 : bench) : 0;
      const p = LAY.heap, e = hypot(lx - p.x, lz - p.z); if (e < p.r) this.D[k] = -(p.r - e) * this.tanR * .95; if (this.fixed[k]) this.D[k] = 0; }
    for (let k = 0; k < N * N; k++) if (this.D[k]) this.touch(k); for (let n = 0; n < 200 && !this.settle(20000); n++); this.slid = 0; this.comb();
    const nm = NAMES[this.world], R = (id, role, name, x, z, o = {}) => ({ id, role, name, x: this.x + x, z: this.z + z, y: 0, yaw: 0, pitch: 0, roll: 0, speed: 0, order: 'auto', job: role === 'digger' ? 'dig' : role === 'hauler' ? 'haul' : role === 'processor' ? 'process' : 'lead', duty: 'wait', act: 'hold', why: '', state: '',
      load: [0, 0, 0], kg: 0, cap: DIG.cap, mass: DIG.mass, ballast: 0, drums: 'opposite', batt: 1, battWh: DIG.battWh, digN: 1e9, digRate: DIG.rate, radius: .95, top: DIG.speed, log: [], drum: 0, slide: 0, dug: 0, moved: 0, worked: 0, waste: 0, custom: false, ...o });
    this.crew = [R('lead', 'lead', nm[0], -12, 18, { mass: 110, radius: .55, battWh: 5000, cap: 0, batt: .9 }), R('digger-1', 'digger', nm[1], -10, -18, { batt: .95 }), R('digger-2', 'digger', nm[2], -16, -24, { batt: .8 }), R('digger-3', 'digger', nm[3], -8, -28, { batt: .65, drums: 'same' }),
      R('hauler', 'hauler', nm[4], -9, -4, { mass: 260, cap: 400, radius: 1.35, battWh: 9000, top: 2, batt: .9 }), R('processor', 'processor', nm[5], -3, 23.4, { mass: 140, radius: .6, battWh: 6000, cap: 0, batt: .7 })];
    this.crew.forEach((r, i) => { r.y = this.ground(r.x, r.z); r.id0 = i; });
  }
  comb() { for (let k = 0; k < N * N; k++) { const d = this.D[k], i = k % N, j = k / N | 0, h = G.rng(((i + (j >> 3) * 3 >> 3) * 73 + (j >> 3) * 19) + 7); this.cutYaw[k] = round(h() * 7) * .4; this.cutAmt[k] = d > .3 && this.lim[k] - d > .15 ? .55 + .4 * h() : 0; } }   // tool marks from earlier shifts
  dutyList(r) { const l = [...LIST[r.role]]; if (this.rules.first === 'power') l.unshift('save'); else l.push('save'); if (r.role === 'digger' || r.role === 'processor') l.push('wait'); return ['person', 'stopped', 'charge', ...l]; }
  dutiesOf(id) { const r = this.robot(id); return this.dutyList(r).map(k => ({ id: k, ...DUTY[k], now: r.duty === k })); }
  robot(id) { return this.crew.find(r => r.id === id); }
  on(fn) { this.listeners.push(fn); return () => this.listeners.splice(this.listeners.indexOf(fn), 1); }
  emit(type, text, extra) { const e = { type, text, t: this.t, ...extra }; for (const fn of this.listeners) fn(e); }
  note(r, text) { const L = r ? r.log : this.log; if (L.length && L[L.length - 1].text === text) return; L.push({ t: round(this.t), text }); if (L.length > 30) L.shift(); }
  nearRobot(r) { const p = this.player; return p ? hypot(p.x - r.x, p.z - r.z) : 1e9; }

  inWay(r) {                                              // a person close by and in front; after 3 s the robot creeps around them
    const p = this.player, d = this.nearRobot(r), stop = d < r.radius + 1 && (r.digging || this.t > (r.pass || 0)) && ((p.x - r.x) * -sin(r.yaw) + (p.z - r.z) * -cos(r.yaw)) / (d || 1) > -.2;
    if (!stop) { r.held = 0; return false; } r.held = (r.held || 0) + 1 / 30; if (r.held > 3 && !r.digging) { r.pass = this.t + 6; r.held = 0; return false; } return true; }

  // ---------- finding the way: a 2 m grid over the whole site ----------
  navInit() {
    const S = this.NS = 81, o = this.nx = this.x - 80, q = this.nz = this.z - 85; this.nb = new Float64Array(S * S); this.nw = new Float32Array(S * S);
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) { const x = o + i * 2, z = q + j * 2; this.nb[j * S + i] = this.raw(x, z); let w = 0; for (const s of [...this.rocks, ...this.built]) { const d = hypot(s.x - x, s.z - z) - s.r; if (d < 1.1) w = max(w, 60); else if (d < 2.2) w = max(w, 2); } this.nw[j * S + i] = w; }
  }
  mapped(x, z) { return abs(this.depth(x, z)) < .3; }     // the first survey shows no pit
  path(r, tx, tz) {
    const S = this.NS, X = this.nx, Z = this.nz, id = (x, z) => clamp(round((z - Z) / 2), 0, S - 1) * S + clamp(round((x - X) / 2), 0, S - 1), a = id(r.x, r.z), b = id(tx, tz), old = r.role === 'hauler' && this.map;
    const g = new Float32Array(S * S).fill(1e9), from = new Int32Array(S * S).fill(-1), heap = [], H = k => 2 * hypot(k % S - b % S, (k / S | 0) - (b / S | 0));
    const push = (k, f) => { let i = heap.length; heap.push([f, k]); while (i) { const p = i - 1 >> 1; if (heap[p][0] <= f) break; heap[i] = heap[p]; i = p; heap[i] = [f, k]; } };
    const pop = () => { const t = heap[0], l = heap.pop(); if (heap.length) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[c][0] >= l[0]) break; heap[i] = heap[c]; i = c; } heap[i] = l; } return t; };
    const y = k => this.nb[k] - this.depth(X + k % S * 2, Z + (k / S | 0) * 2); g[a] = 0; push(a, H(a)); let ok = false; const shut = new Uint8Array(S * S);
    while (heap.length) { const k = pop()[1]; if (k === b) { ok = true; break; } if (shut[k]) continue; shut[k] = 1; const i = k % S, j = k / S | 0, h = y(k);
      for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) { if (!u && !v) continue; const p = i + u, q = j + v; if (p < 0 || q < 0 || p >= S || q >= S) continue; const n = q * S + p; if (shut[n]) continue; if (old && k !== a && !this.mapped(X + p * 2, Z + q * 2)) continue;
        const L = 2 * hypot(u, v), sl = abs(y(n) - h) / L, c = g[k] + L * (1 + this.nw[n] + (sl > .3 ? (sl - .3) * 60 : 0)); if (c < g[n]) { g[n] = c; from[n] = k; push(n, c + H(n)); } } }
    if (!ok) return null; const P = []; for (let k = b; k !== a && k >= 0; k = from[k]) P.push([X + k % S * 2, Z + (k / S | 0) * 2]); P.reverse(); P.pop(); P.push([tx, tz]);
    const free = (p, q) => { const L = hypot(q[0] - p[0], q[1] - p[1]), n = Math.ceil(L) || 1; let h = this.ground(p[0], p[1]); for (let i = 1; i <= n; i++) { const x = p[0] + (q[0] - p[0]) * i / n, z = p[1] + (q[1] - p[1]) * i / n, e = this.ground(x, z); if (abs(e - h) > .3 * L / n || this.nw[id(x, z)] || old && !this.mapped(x, z)) return false; h = e; } return true; };
    const out = []; let at = [r.x, r.z], i = 0; while (i < P.length) { let j = min(P.length - 1, i + 8); while (j > i && !free(at, P[j])) j--; out.push(P[j]); at = P[j]; i = j + 1; } return out;
  }
  go(r, x, z, dt, near = .35, face = null) {              // drive to a point; true when there
    const d = hypot(x - r.x, z - r.z);
    if (d < near) { r.route = null; r.speed = 0; if (face !== null) { const e = wrap(face - r.yaw); r.yaw += clamp(e, -1.6 * dt, 1.6 * dt); return abs(e) < .1; } return true; }
    if (!r.route || hypot(r.tx - x, r.tz - z) > .6 || this.t > r.again) { r.route = this.path(r, x, z); r.tx = x; r.tz = z; r.again = this.t + 12; r.i = 0; r.best = 1e9; r.bestT = this.t; }
    if (!r.route) { r.speed = 0; r.again = min(r.again, this.t + 3); return false; }
    while (r.i < r.route.length - 1 && hypot(r.route[r.i][0] - r.x, r.route[r.i][1] - r.z) < 1) { r.i++; r.best = 1e9; }
    const [px, pz] = r.route[r.i], e = hypot(px - r.x, pz - r.z); if (e < r.best - .3) { r.best = e; r.bestT = this.t; }
    let ux = (px - r.x) / (e || 1), uz = (pz - r.z) / (e || 1), slow = 1; const ghost = this.t < (r.ghost || 0);
    if (!ghost) for (const o of this.crew) { if (o === r) continue; const dx = r.x - o.x, dz = r.z - o.z, q = hypot(dx, dz) || .01, gap = q - r.radius - o.radius; if (gap < 1.2 && d > near + .8) { const w = clamp((1.2 - gap) / 1.2, 0, 1.3), ahead = -(dx * ux + dz * uz) / q; ux += dx / q * w * .8; uz += dz / q * w * .8; if (ahead > 0) { ux += dz / q * w * 1.1; uz -= dx / q * w * 1.1; } if (gap < .1 && ahead > .5) slow = .35; } }
    if (this.player && this.nearRobot(r) < 3.2 && d > near + .3) { const dx = r.x - this.player.x, dz = r.z - this.player.z, q = hypot(dx, dz) || .01, w = clamp((3.2 - q) / 1.5, 0, 1.2); ux += dx / q * w + dz / q * w; uz += dz / q * w - dx / q * w; if (this.t < (r.pass || 0)) slow = .4; }
    if (this.t - r.bestT > 7) { r.ghost = this.t + 4; r.bestT = this.t; r.again = 0; }
    const yaw = atan2(-ux, -uz), turn = wrap(yaw - r.yaw); r.yaw = wrap(r.yaw + clamp(turn, -2 * dt, 2 * dt));
    const s = sin(r.yaw), c = cos(r.yaw), up = (this.ground(r.x - s * .8, r.z - c * .8) - this.ground(r.x, r.z)) / .8, want = r.top * slow * max(0, cos(clamp(turn, -PI / 2, PI / 2))) * clamp(1.15 - abs(up) * 1.3, .3, 1) * min(1, d / 1.2 + .25) * (r.batt <= 0 ? .2 : 1);
    r.speed += clamp(want - r.speed, -3 * dt, 1.5 * dt); r.x -= s * r.speed * dt; r.z -= c * r.speed * dt; r.moved += r.speed * dt;
    return false;
  }

  // ---------- digging and pushing back ----------
  digForce(r, k) {                                        // passive soil wedge in front of the cutters, then what the wheels can hold
    const s = this.soil(k), Kp = tan((45 + s.phi / 2) * PI / 180) ** 2, cut = DIG.width * (.5 * s.rho * this.g * DIG.cut ** 2 * Kp + 2 * s.c * DIG.cut * sqrt(Kp));
    const push = cut * (r.drums === 'opposite' ? .1 : 1), grip = .6 * (r.mass + r.ballast + r.kg) * this.g; return { cut, push, grip, k: min(1, grip / push, r.digN / cut) };
  }
  face(r) {                                               // choose where to dig: finish the upper layer first, close by, away from the others
    const heap = this.rules.count === 'soil'; r.target = heap ? 'heap' : this.site; const p = LAY[r.target], [cx, cz] = this.at(r.target), R = heap ? 3.4 : p.r - 1; let best = null, bs = 1e9;
    const [ux, uz] = heap ? [0, 0] : this.rampDir(r.target), mates = this.crew.filter(o => o !== r && o.role === 'digger' && o.face);
    for (let b = -R; b <= R; b += 1.5) for (let a = -R; a <= R; a += 1.5) { const d = hypot(a, b); if (d > R) continue; const x = cx + a, z = cz + b, k = this.node(x, z); if (k < 0) continue;
      const D = this.D[k], room = (heap ? -.05 : this.lim[k]) - D; if (room < (heap ? .3 : .12)) continue; if (!heap && a * ux + b * uz > 0 && abs(a * uz - b * ux) < 4) continue;        // keep the ramp for driving
      let s = heap ? -room : floor(D / .35) * 6; s += hypot(x - r.x, z - r.z) * .25 + d * .1; for (const o of mates) { const e = hypot(o.face[0] - x, o.face[1] - z); if (e < 4.5) s += (4.5 - e) * 8; } if (s < bs) { bs = s; best = [x, z, 0]; } }
    if (best) best[2] = heap ? atan2(-(cx - best[0]), -(cz - best[1])) : this.rand() * PI * 2; return best;
  }
  needScan(r) { if (r.scanJob) return !this.scanned[r.scanJob]; return !this.scanned[this.site]; }
  loadPoint() { const s = this.site, [ux, uz] = this.rampDir(s), p = LAY[s], k = s === 'a' ? 3 : 2.5; return [this.x + p.x + ux * k, this.z + p.z + uz * k]; }
  topPoint() { const s = this.site, [ux, uz] = this.rampDir(s), p = LAY[s]; return [this.x + p.x + ux * (p.r + 2), this.z + p.z + uz * (p.r + 2)]; }

  // ---------- what each action does ----------
  hold(r) { r.speed = 0; if (r.duty === 'person') this.say(r, 'waiting', 'A person is close, so I have stopped.'); else if (r.duty === 'stopped') this.say(r, 'stopped', 'You told me to stop.'); else this.say(r, 'waiting', 'I have no job right now.'); }
  sleep(r) { r.speed = 0; this.say(r, 'saving power', 'Nobody is within 40 m, so nobody needs the site. Saving power.'); }
  charge(r, dt) {
    if (r.batt >= .97 && r.order !== 'charge') { r.charging = false; r.pad = null; return; } r.charging = true;
    if (r.pad == null) { const used = this.crew.map(o => o.pad); r.pad = LAY.pads.findIndex((_, i) => !used.includes(i)); if (r.pad < 0) r.pad = 0; }
    const [px, pz] = LAY.pads[r.pad]; if (this.go(r, this.x + px, this.z + pz, dt, .4, PI / 2)) { const wh = min((1 - r.batt) * r.battWh, 6000 * TS * dt / 3600, this.stock.energy * 1000); r.batt += wh / r.battWh; this.stock.energy -= wh / 1000; this.led.pads += wh / 1000; this.power.charging += wh / 1000 / (TS * dt / 3600); r.worked = this.t; this.say(r, 'charging', r.order === 'charge' && r.batt > .96 ? 'My battery is full. You told me to stay on the charger.' : 'Charging my battery.'); }
    else this.say(r, 'driving', r.order === 'charge' ? 'You told me to charge.' : r.batt < .2 ? 'My battery is low, so I am going to charge.' : 'There is time to charge, so I am going now.');
  }
  scan(r, dt) {
    const s = r.scanJob || this.site, [cx, cz] = this.at(s), keep = +this.rules.keepout; r.giving = false;
    if (r.scanA == null) { r.scanA = atan2(r.x - cx, r.z - cz) + (r.id0 - 2) * .5; r.scan = 0; r.tries = 0; r.phase = 'near'; r.wait = 0; }
    const R = r.phase === 'back' ? keep + 1.6 : keep, tx = cx + sin(r.scanA) * R, tz = cz + cos(r.scanA) * R, d = hypot(r.x - cx, r.z - cz), aim = atan2(-(cx - r.x), -(cz - r.z));
    if (r.phase === 'back') {                             // back straight up, then try again
      r.yaw += clamp(wrap(aim - r.yaw), -1.6 * dt, 1.6 * dt); r.x += (r.x - cx) / d * .5 * dt; r.z += (r.z - cz) / d * .5 * dt; r.speed = -.5; if (d >= R) r.phase = 'near'; return; }
    if (d > keep + 2.5) { this.go(r, tx, tz, dt, .3); return this.say(r, 'driving', 'Going to scan the marked ground.'); }
    r.yaw += clamp(wrap(aim - r.yaw), -1.6 * dt, 1.6 * dt);
    if (d > keep + .05 && abs(wrap(aim - r.yaw)) < .3) { r.x += (cx - r.x) / d * min(.6 * dt, d - keep); r.z += (cz - r.z) / d * min(.6 * dt, d - keep); r.speed = .6; return this.say(r, keep > 5 ? 'measuring again' : 'scanning', 'Creeping closer to the marked ground.'); }
    r.speed = 0; if (d > keep + .05) return;
    if (d <= 5) { r.scan += dt / 12; r.worked = this.t; this.say(r, 'scanning', 'Scanning the marked ground before I dig there.'); if (r.scan >= 1) { this.scanned[s] = true; r.scanJob = r.scanA = null; r.face = null; this.note(r, 'Scan finished. The ground is safe.'); if (this.fault?.id === 'out-of-reach') this.fault.proof = true; } return; }
    r.wait += dt; this.say(r, 'measuring again', `My scan came back empty. I must stay ${keep} m away, so I will measure again.`); if (r.wait > 3) { r.wait = 0; r.tries++; r.phase = 'back'; r.log = r.log.filter(l => !l.text.startsWith('Scan try')); this.note(r, `Scan try ${r.tries}: 0% done. Distance ${keep}.0 m. Scanner range 5.0 m.`); }
  }
  dig(r, dt) {
    if (r.face && r.target !== (this.rules.count === 'soil' ? 'heap' : this.site)) r.face = null;
    if (!r.face) { r.atFace = false; r.run = 0; r.poor = 0; r.face = this.face(r); if (!r.face) { r.speed = 0; this.say(r, 'waiting', 'This place is dug out. I need a new place to dig.'); this.dugOut = this.t; return; } }
    const [x, z, a] = r.face; if (!r.atFace) { if (this.go(r, x, z, dt, .4, a)) r.atFace = true; else return this.say(r, 'driving', r.target === 'heap' ? 'Driving to the easiest soil I can find: the waste heap.' : 'Driving to the place where I dig.'); }
    const k = this.node(r.x, r.z); if (k < 0) { r.face = null; return; } const q = this.digForce(r, k); r.force = q; r.drum += dt * 2.1;
    const heap = r.target === 'heap', kg = min(r.digRate / 3600 * TS * dt * q.k ** 1.5, r.cap - r.kg), got = this.bite(r.x - sin(r.yaw) * .2, r.z - cos(r.yaw) * .2, kg, 1.15, r.load, heap ? () => -.05 : k => this.lim[k], round(r.yaw / .4) * .4); r.kg = sum(r.load); r.batt = max(0, r.batt - DIG.Wh * max(got, kg * .3) / q.k / r.battWh); r.dug += got; r.digging = 1; if (got > 0) r.worked = this.t;
    this.led[this.near < REACH ? 'seen' : 'unseen'] += got; this.led.dugAll += got; if (!heap) this.led.dugOre += got;
    const s = sin(r.yaw), c = cos(r.yaw); r.run += dt; if (q.k < .98) { r.slide = 1 - q.k; const v = .5 * r.slide; r.x += s * v * dt; r.z += c * v * dt; r.back = (r.back || 0) + v * dt; if (r.back > 2.5) { r.back = 0; r.atFace = false; } this.say(r, 'sliding back', q.grip < q.push ? `The soil pushes me back with ${round(q.push)} newtons. My wheels can hold only ${round(q.grip)}.` : 'This soil is too hard for my drums, so I dig slowly.'); }
    else { r.slide = 0; const v = .11 * (floor(r.run / 9) % 2 ? -1 : 1); r.x -= s * v * dt; r.z -= c * v * dt; this.say(r, 'digging', heap ? 'Digging the waste heap. It is loose, so I deliver more kilograms.' : 'Digging ' + this.C.sites[this.site].what + '.'); }
    if (got < kg * .25) { r.poor += dt; if (r.poor > 1.5) r.face = null; } else r.poor = 0;
  }
  hand1(r, dt) {
    const h = this.robot('hauler'), ready = h && h.at === 'load' && h.kg < h.cap - 1, [lx, lz] = ready ? [h.x, h.z] : this.loadPoint(), i = r.id0 % 5, [ux, uz] = this.rampDir(this.site), A = atan2(-ux, -uz) + (i % 2 ? 1 : -1) * (.55 + .85 * (i >> 1)), R = 2.6;
    r.giving = true; r.atFace = false; r.face = null; const there = this.go(r, lx + sin(A) * R, lz + cos(A) * R, dt, ready ? .5 : .9, ready ? A : null);
    if (!there) return this.say(r, 'driving', 'My drums are full. Going to the hauler.'); if (!ready) { if (r.kg < r.cap * .6) { r.giving = false; return; } return this.say(r, 'waiting', 'My drums are full. Waiting for the hauler.'); }
    moveMix(r.load, h.load, min(16 * dt, h.cap - h.kg)); r.kg = sum(r.load); h.kg = sum(h.load); r.drum -= dt * 3; r.tip = 1; r.worked = h.worked = this.t; this.say(r, 'unloading', 'Unloading into the hauler.'); if (r.kg < .01) { r.kg = 0; r.giving = false; }
  }
  carry(r, dt) { r.tipping = true; r.atFace = false; r.face = null; this.tip(r, dt, () => { r.tipping = false; }); }
  collect(r, dt) {
    const [x, z] = this.loadPoint();
    if (this.map && !this.mapped(x, z)) { const [tx, tz] = this.topPoint(); r.at = 'top'; if (this.go(r, tx, tz, dt, .8, atan2(-(x - tx), -(z - tz)))) { const e = this.depth(x, z).toFixed(1); this.say(r, 'refusing', `The ground ahead is ${e} m lower than my map says. I only drive where the ground matches my map.`); this.note(r, `Route refused. Map: first survey, before digging. Height differs by ${e} m.`); r.refused = this.t; } else this.say(r, 'driving', 'Driving to the pit.'); return; }
    if (r.at !== 'load') { if (this.go(r, x, z, dt, .5)) { r.at = 'load'; r.since = this.t; if (this.fault?.id === 'old-map') this.fault.proof = true; } else this.say(r, 'driving', 'Driving to the pit for the next load.'); return; }
    r.speed = 0; if (hypot(x - r.x, z - r.z) > 1.5) { r.at = ''; return; } this.say(r, 'loading', `Waiting for the diggers to fill me. ${round(r.kg / 10) * 10} of ${r.cap} kg.`); if (r.kg < 1) r.since = this.t; if (r.kg > r.cap * .75 || r.kg > 120 && this.t - r.since > 12 && !this.crew.some(o => o.giving) || r.kg > 40 && this.t - r.since > 40) { r.leaving = true; r.at = ''; }
  }
  deliver(r, dt) { this.tip(r, dt, () => { r.leaving = false; r.wasteRun = this.bin > 200; r.at = ''; }); }
  dump(r, dt) {
    const [bx, bz] = this.at('bin'), [hx, hz] = this.at('heap');
    if (!r.full) { if (this.go(r, bx - 2.05, bz - 2.05, dt, .3, -PI / 4)) { const q = min(60 * dt, this.bin, r.cap - r.waste); this.bin -= q; r.waste += q; r.worked = this.t; this.say(r, 'loading', 'Loading used soil from the plant.'); if (r.waste >= r.cap - .1 || this.bin < .1) r.full = true; } else this.say(r, 'driving', 'Going to fetch used soil from the plant.'); return; }
    const a = r.dumpA ??= -PI * .45 + PI * .8 * this.rand(); let R = 3; while (R < 13 && this.depth(hx + sin(a) * R, hz + cos(a) * R) < -.12) R += .5; r.dumpR ??= R;
    if (r.dumping || this.go(r, hx + sin(a) * (r.dumpR + 1.3), hz + cos(a) * (r.dumpR + 1.3), dt, .6, wrap(a + PI))) { r.dumping = true; r.speed = 0; let q = min(70 * dt, r.waste); if (r.waste - q < .01) q = r.waste; r.waste -= q; this.led.dumped += q; const e = max(1, r.dumpR - 2.2); this.pour(hx + sin(a) * e, hz + cos(a) * e, q); r.tip = 1; r.worked = this.t; this.say(r, 'unloading', 'Tipping used soil on the heap.'); if (r.waste <= 0) { r.waste = 0; r.full = r.dumping = r.wasteRun = false; r.dumpA = r.dumpR = undefined; } } else this.say(r, 'driving', 'Taking used soil to the heap.');
  }
  process(r, dt) {
    const T = r.stop ||= { i: 0, t: 0 }, P = [[-3.4, 23.6, 'Checking the hopper.', 0], [-2.6, 26, 'Watching the furnace.', -PI * .65], [6.2, 25.2, 'Checking the product tank.', PI], [6.2, 21.6, 'Checking the used soil bin.', -PI * .25]][T.i];
    const there = this.go(r, this.x + P[0], this.z + P[1], dt, .5, P[3]); this.running = 15; r.worked = this.t; if (there) { T.t += dt; if (T.t > 9) { T.t = 0; T.i = (T.i + 1) % 4; } }
    this.say(r, 'running the plant', this.plantWhy || P[2]);
  }
  lead(r, dt) {
    const T = r.walk ||= { i: 0, t: 0 }, bad = this.crew.find(o => o !== r && ['sliding back', 'refusing', 'measuring again'].includes(o.state)), P = [[-12.6, 19.6], [-12, 13.5], [-15.4, 19.4]][T.i];
    if (this.go(r, this.x + P[0], this.z + P[1], dt, .5)) { T.t += dt; const [px, pz] = this.at('a'); r.yaw += clamp(wrap(atan2(-(px - r.x), -(pz - r.z)) - r.yaw), -dt, dt); if (T.t > 12) { T.t = 0; T.i = (T.i + 1) % 3; } }
    r.worked = this.t; this.say(r, 'leading', bad ? `${bad.name} is ${bad.state}. It is following its duties, so I have not stepped in.` : this.leadSays || 'Giving out jobs and checking the quota.');
  }
  tip(r, dt, then) {
    const [hx, hz] = this.at('hopper'), a = r.role === 'hauler' ? 0 : (r.id0 - 2) * .55, H = r.role === 'hauler', R = H ? 2.95 : 2.6; if (!this.go(r, hx - sin(a) * R, hz - cos(a) * R, dt, .3, H ? 0 : wrap(a + PI))) return this.say(r, 'driving', 'Taking my load to the plant.');
    const room = this.hopperCap - sum(this.hopper); if (room < 1) return this.say(r, 'waiting', 'The hopper is full. Waiting for the plant to catch up.'); moveMix(r.load, this.hopper, min((r.role === 'hauler' ? 45 : 16) * dt, room)); r.kg = sum(r.load); r.tip = 1; r.worked = this.t; this.say(r, 'unloading', 'Tipping my load into the hopper.'); if (r.kg < .01) { r.kg = 0; then(); } }
  say(r, state, why) { r.state = r.task = state; r.why = why; if (state !== r.lastState) { r.lastState = state; if (!['measuring again', 'refusing'].includes(state)) this.note(r, why); } }

  // ---------- the clock ----------
  step(dt, ctx = {}) { this.player = ctx.player && isFinite(ctx.player.x + ctx.player.z) ? ctx.player : null; this.acc += min(dt, .25); while (this.acc >= 1 / 30 - 1e-9) { this.acc -= 1 / 30; this.tick(1 / 30); } }
  tick(dt) {
    this.t += dt; const p = this.player, was = this.watched; let near = 1e9; if (p) for (const r of this.crew) near = min(near, hypot(p.x - r.x, p.z - r.z)); this.near = near; this.watched = near < REACH; this.power.charging = 0; this.running = max(0, this.running - dt); this.map = this.rules.map === 'survey';
    if (floor(this.t / 2) !== floor((this.t - dt) / 2)) this.manage();
    for (const r of this.crew) {
      r.digging = 0; r.tip = max(0, (r.tip || 0) - dt * 2); const ox = r.x, oz = r.z;
      for (const id of this.dutyList(r)) if (DUTY[id].when(this, r)) { r.duty = id; r.act = DUTY[id].act; break; }
      if (r.duty !== 'dig') r.slide = 0; this[r.act === 'hand' ? 'hand1' : r.act](r, dt);
      const v = hypot(r.x - ox, r.z - oz) / dt; r.batt = max(0, r.batt - ((r.act === 'sleep' ? 5 : DIG.idleW) * TS * dt / 3600 + .15 * (r.mass + r.ballast + r.kg + r.waste) * this.g * v * dt / 3600 / .6) / r.battWh);
      const e = r.radius * .55, s = sin(r.yaw), c = cos(r.yaw), q = (a, b) => this.ground(r.x - s * a + c * b, r.z - c * a - s * b), A = q(e, e), B = q(e, -e), C = q(-e, e), E = q(-e, -e);   // stand on the wheels
      r.y = (A + B + C + E) / 4; r.pitch = Math.atan((A + B - C - E) / (4 * e)); r.roll = Math.atan((A + C - B - E) / (4 * e)); }
    this.plant(dt); this.settle(1200); this.watch(dt, was); this.stock.ore = sum(this.hopper);
  }
  manage() {                                              // the lead robot hands out jobs
    const L = this.robot('lead'), full = sum(this.hopper) > this.hopperCap * .9; let resting = this.crew.filter(r => r.charging).length;
    for (const r of this.crew) { if (r === L) { r.job = r.order === 'process' ? 'process' : 'lead'; continue; }
      if (r.order !== 'auto') { if (r.order !== 'stop' && r.order !== 'charge') r.job = r.order; continue; } if (L.order === 'stop') continue; r.job = r.role === 'digger' ? 'dig' : r.role === 'hauler' ? 'haul' : 'process';
      if (r.job === 'dig' && full && r.kg < 1 && resting < 2 && r.batt < .7 && !r.charging) { r.charging = true; resting++; } }
    const proc = this.crew.some(r => r.job === 'process' && r.role !== 'lead' && r.order !== 'stop' && r.order !== 'charge' && !r.charging && r.batt >= .15); if (!proc && L.order === 'auto') L.job = 'process';
    this.leadSays = full ? 'The hopper is almost full, so I send tired diggers to charge.' : !proc ? 'The plant has no operator, so I run it myself.' : '';
    const A = this.alerts; A.length = 0; const add = (id, text) => A.push({ id, text }); for (const r of this.crew) { if (r.state === 'sliding back') add('slide', `${r.name} slides backward when it digs. Add ballast or set its drums to turn opposite ways.`); if (r.batt < .02) add('batt', `${r.name} is out of battery.`); }
    if (this.plantWhy) add('plant', this.plantWhy); if (this.t - (this.dugOut ?? -99) < 5) add('dugout', 'This place is dug out. Choose another place to dig.'); if (this.fault && this.fault.state !== 'solved') add('fault', this.fault.symptom);
    this.rateLog.push([this.t, this.led.product, this.led.metal, this.led.dugAll]); if (this.rateLog.length > 60) this.rateLog.shift();
  }
  plant(dt) {
    const h = TS * dt / 3600, gen = this.C.supply * h, S = this.stock; this.led.gen += gen; S.energy += gen; const H = this.hopper, tot = sum(H); this.power.plant = 0; this.plantOn = false; this.plantWhy = '';
    if (this.running <= 0) this.plantWhy = 'The plant has stopped because no robot is running it.'; else if (tot < .5) this.plantWhy = 'The plant has stopped because the hopper is empty.'; else if (this.bin > 600) this.plantWhy = 'The used soil bin is full. The hauler has to empty it.'; else {
      const Q = this.C.sites, e = (H[0] * Q.a.kWh + H[1] * Q.b.kWh + H[2] * Q.a.kWh) / tot; let kg = min(this.C.plantRate * h, tot); if (kg * e > S.energy) { kg = max(0, S.energy / e); this.plantWhy = 'The plant is short of power.'; }
      if (kg > 0) { const k = kg / tot, a = H[0] * k, b = H[1] * k, w = H[2] * k; H[0] -= a; H[1] -= b; H[2] -= w; const p = a * Q.a.out[0] + b * Q.b.out[0], m = a * Q.a.out[1] + b * Q.b.out[1], sl = kg - p - m; S.product += p; S.metal += m; this.led.product += p; this.led.metal += m; this.bin += sl; this.led.slag += sl; S.energy -= kg * e; this.led.plant += kg * e; this.power.plant = kg * e / h; this.plantOn = true; this.used = w / kg; } }
    if (S.energy > S.energyMax) { this.led.spare += S.energy - S.energyMax; S.energy = S.energyMax; } this.power.use = this.power.plant + this.power.charging;
  }

  // ---------- trouble ----------
  startFault(id) {
    const F = FAULTS[id]; if (!F || this.fault && this.fault.state !== 'solved') return false; if ((id === 'old-map' || id === 'out-of-reach') && this.site !== 'a') this.setSite('a');
    this.rules[F.rule] = F.bad; this.fault = { id, title: F.title, symptom: F.symptom, state: 'active', since: this.t, clues: F.clues.map(([id, text]) => ({ id, text, found: false })), cause: null, fix: null, proof: false };
    if (id === 'out-of-reach') { this.scanned.b = false; const r = this.robot('digger-2'); r.scanJob = 'b'; r.scanA = null; r.order = 'auto'; r.job = 'dig'; r.face = null; }
    if (id === 'old-map') { const h = this.robot('hauler'); h.at = ''; h.route = null; }
    this.mark = { slept: false, away: 0 }; this.note(null, 'New standing orders loaded overnight.'); this.emit('fault', F.symptom, { id }); return true;
  }
  clue(id) { const c = this.fault?.clues.find(c => c.id === id); if (c && !c.found) { c.found = true; this.emit('clue', c.text, { id }); } }
  watch(dt, was) {
    const F = this.fault, M = this.mark;
    if (F && F.state !== 'solved') { const D = FAULTS[F.id], good = this.rules[D.rule] === GOOD[D.rule], near = this.near < REACH;
      if (F.id === 'nobody-home' && !good) { if (!near) { M.away += dt; M.slept ||= M.away > 8; if (was) this.note(null, 'Nobody within 40 m. Digging paused to save power.'); } else if (!was) { this.note(null, 'Person on site. Work starts again.'); if (M.slept) this.clue('wake'); } }
      if (F.id === 'out-of-reach' && near && this.crew.some(r => r.scanJob && r.tries >= 2)) this.clue('park');
      if (F.id === 'old-map' && near && this.t - (this.robot('hauler').refused ?? -99) < 1) this.clue('refuse');
      if (F.id === 'busy-work' && near && this.crew.some(r => r.digging && r.target === 'heap')) this.clue('heap');
      if (good && F.state === 'active') { F.state = 'fixing'; F.proof = false; F.from = this.led.dugOre; } else if (!good) { F.state = 'active'; F.proof = false; }
      if (F.state === 'fixing') { if ((F.id === 'busy-work' || F.id === 'nobody-home') && this.led.dugOre - F.from > 40) F.proof = true; if (F.proof) { F.state = 'solved'; F.cause = D.cause; F.fix = D.fixText; this.done.push(F.id); this.calm = 0; this.note(null, 'Solved: ' + D.title + '.'); this.emit('solved', D.cause, { id: F.id }); } } }
    else if (this.autoFaults && this.near < 150) { this.calm += dt; if (this.calm > 300) { this.calm = 0; const left = Object.keys(FAULTS).filter(k => !this.done.includes(k)); if (left.length) this.startFault(left[(this.seed + this.done.length * 3) % left.length]); } }
  }

  // ---------- what a person can do ----------
  get orders() { return Object.fromEntries(this.crew.map(r => [r.id, r.order])); }
  setOrder(id, order) {
    const r = this.robot(id); if (!r) return { ok: false, text: 'There is no robot with that name.' };
    if (order && typeof order === 'object') { if (r.role !== 'digger') return { ok: false, text: `${r.name} has no digging drums.` }; if (order.drums) r.drums = order.drums === 'same' ? 'same' : 'opposite'; if (order.ballast != null) r.ballast = clamp(+order.ballast || 0, 0, 300); r.slide = 0; return { ok: true, text: `${r.name}: drums turn ${r.drums === 'same' ? 'the same way' : 'opposite ways'}, ballast ${r.ballast} kg.` }; }
    if (order !== 'auto' && !CAN[r.role].includes(order)) return { ok: false, text: order === 'dig' ? `${r.name} has no digging drums.` : `${r.name} is not built for that job.` };
    if (r.order === 'charge') { r.charging = false; r.pad = null; } r.order = order; if (order === 'dig' || order === 'haul' || order === 'process') r.job = order; r.giving = r.tipping = r.atFace = false; r.face = null; if (order === 'haul' && r.role === 'digger' && r.kg > 1) r.tipping = true; this.note(r, 'New order: ' + ORDER_TEXT[order].toLowerCase() + '.'); this.manage(); return { ok: true, text: `${r.name}: ${ORDER_TEXT[order].toLowerCase()}.` };
  }
  setRule(id, value) { const R = RULES[id]; if (!R || value === 'text' || R[value] === undefined) return { ok: false, text: 'The lead robot does not know that rule.' }; this.rules[id] = id === 'keepout' ? +value : value; if (id === 'keepout') for (const r of this.crew) if (r.scanA != null) { r.scan = 0; r.phase = 'near'; r.route = null; } if (id === 'map') { const h = this.robot('hauler'); h.at = ''; h.route = null; } if (id === 'count') for (const r of this.crew) r.face = null; this.note(this.robot('lead'), `${R.text}: ${R[value]}.`); return { ok: true, text: `${R.text}: ${R[value]}.` }; }
  setSite(s) { if (!this.C.sites[s]) return { ok: false, text: 'There is no such place.' }; if (s !== this.site) { this.site = s; for (const r of this.crew) { r.face = null; r.atFace = false; if (!r.scanJob) r.scanA = null; if (r.role === 'hauler') { r.at = ''; r.route = null; } } } return { ok: true, text: `The crew now digs at: ${this.C.sites[s].name.toLowerCase()}.` }; }
  playerDig(x, z, tool = this.hand.tool) {
    const T = TOOLS[tool] || TOOLS.shovel, k = this.node(x, z), L = this.hand.load, no = text => ({ kg: 0, volume: 0, text }); if (k < 0) return no('You can dig near the pits.'); const room = this.hand.cap - sum(L); if (room < .5) return no('Your bag is full. Empty it at the hopper.');
    const s = this.soil(k), hard = s.c > 2000, v0 = this.led.vOut, D0 = this.D0, kg = this.bite(x, z, min(room, hard ? T.hard : T.soft), .7, L, q => this.D[q] < 0 || D0[q] < 0 ? 0 : max(this.lim[q], .6)); this.led.hand += kg;
    if (kg < .2) return no('It is not safe to dig deeper here.'); return { kg, volume: this.led.vOut - v0, text: `${kg.toFixed(0)} kg of ${s.type === 2 ? 'used soil' : this.C.sites[s.type ? 'b' : 'a'].what}. Bag: ${sum(L).toFixed(0)} of ${this.hand.cap} kg.${hard && tool !== 'pick' ? ' This ground is hard. A pick works better.' : ''}` };
  }
  emptyBag() { const kg = moveMix(this.hand.load, this.hopper, max(0, this.hopperCap - sum(this.hopper))); return { ok: kg > 0, kg, text: kg > 0 ? `You tipped ${kg.toFixed(0)} kg into the hopper.` : sum(this.hand.load) > 0 ? 'The hopper is full.' : 'Your bag is empty.' }; }
  take(slot, kg) { const k = slot === 'metal' ? 'metal' : 'product', q = clamp(+kg || 0, 0, this.stock[k]); this.stock[k] -= q; this.led.taken += q; return q; }
  loadBuggy(vehicle, kg = 60) {
    const [dx, dz] = this.at('depot'), C = this.C; if (vehicle && hypot(vehicle.x - dx, vehicle.z - dz) > 9) return { ok: false, kg: 0, text: 'Park the buggy next to the product tanks.' }; const room = min(kg, 120 - this.cargo.product - this.cargo.metal); if (room < .5) return { ok: false, kg: 0, text: 'The buggy is full.' };
    const p = this.take('product', room), m = this.take('metal', room - p); this.cargo.product += p; this.cargo.metal += m; if (p + m < .1) return { ok: false, kg: 0, text: 'The tanks are empty. The crew has to dig first.' };
    return { ok: true, kg: p + m, text: `Loaded ${[p > .05 && `${p.toFixed(1)} kg of ${C.product}`, m > .05 && `${m.toFixed(1)} kg of ${C.byproduct}`].filter(Boolean).join(' and ')}.` };
  }
  unloadBuggy() { const c = this.cargo; this.cargo = { product: 0, metal: 0 }; return c; }
  blank() { const r = { ...this.robot('digger-1') }; return Object.assign(r, { load: [0, 0, 0], kg: 0, waste: 0, batt: 1, log: [], face: null, route: null, atFace: false, giving: false, tipping: false, charging: false, pad: null, scanJob: null, scanA: null, order: 'auto', job: 'dig', slide: 0, dug: 0, moved: 0, state: '', lastState: '', spec: undefined }); }
  addRobot(b) {
    if (!b?.id) return { ok: false, text: 'That robot has no name plate.' }; if (this.robot(b.id)) return { ok: true, id: b.id, text: 'That robot already works here.' }; if (this.crew.filter(r => r.custom).length >= 2) return { ok: false, text: 'This crew has no room for another robot.' };
    const s = b.stats || {}, tool = String(b.design?.tool || ''), hauls = /bed|bin|haul|cargo/.test(tool), drums = /drum|scoop|bucket|dig/.test(tool), id0 = this.crew.length;
    const r = Object.assign(this.blank(), { id: b.id, name: b.name || 'New robot', custom: true, spec: { id: b.id, name: b.name, design: b.design, stats: b.stats }, mass: +s.mass || DIG.mass, cap: clamp(+s.liftKg || 40, 5, 300), battWh: +s.battWh || 2000, digN: +s.digN || 300, drums: /same|scoop/.test(tool) ? 'same' : 'opposite', digRate: drums ? DIG.rate : 60, order: hauls ? 'haul' : 'auto', job: hauls ? 'haul' : 'dig', id0, x: this.x - 18, z: this.z + 12 + id0 * 2 - 12 });
    r.y = this.ground(r.x, r.z); this.crew.push(r); this.note(r, 'First day on this crew.'); return { ok: true, id: r.id, text: `${r.name} has joined the crew.` };
  }
  removeRobot(id) { const i = this.crew.findIndex(r => r.id === id && r.custom); if (i < 0) return false; moveMix(this.crew[i].load, this.hopper, 1e9); this.crew.splice(i, 1); return true; }

  get deposits() { return ['a', 'b'].map(s => { const Q = this.C.sites[s], [x, z] = this.at(s); return { id: s, name: Q.name, what: Q.what, x, z, r: LAY[s].r, depth: this.depth(x, z), active: this.site === s, scanned: this.scanned[s], label: Q.label, yield: Q.out }; }); }
  get spots() {
    const q = (id, k, r, label, action) => { const [x, z] = typeof k === 'string' ? this.at(k) : k; return { id, siteId: this.siteId, x, z, r, label, action }; };
    return [q('console', 'console', 2.6, 'Talk to ' + this.robot('lead').name, 'talk'), ...this.crew.filter(r => r.role !== 'lead').map(r => q(r.id, [r.x, r.z], 3, 'Talk to ' + r.name, 'talk')), q('tools', 'rack', 2.2, 'Take a tool', 'tool'), q('hopper', 'hopper', 4.2, 'Empty your bag', 'empty'), q('depot', 'depot', 6, 'Load the buggy', 'load'), q('view', 'view', 3, 'Look into the pit', 'look')];
  }
  solids(x, z, r) { return this.built.filter(o => hypot(o.x - x, o.z - z) <= r + o.r); }

  // ---------- plain-word menus: { speaker, lines, choices } ----------
  menu(spot, page = this.menus[spot] || 'top') {
    this.menus[spot] = page; const r = this.robot(spot === 'console' ? 'lead' : spot), M = (lines, choices) => ({ speaker: r ? r.name : 'Mine', spot, page, lines, choices }), back = { id: 'top', label: 'Back' }, end = { id: 'close', label: 'Done' };
    if (spot === 'tools') return M(['Which tool do you want? A shovel suits loose soil. A pick breaks packed soil and ice.'], [{ id: 'do:tool:shovel', label: 'Shovel' }, { id: 'do:tool:pick', label: 'Pick' }, end]);
    if (spot === 'hopper') return M([`Your bag holds ${sum(this.hand.load).toFixed(0)} kg.`], [{ id: 'do:empty', label: 'Empty your bag' }, end]);
    if (spot === 'depot') return M([`The tanks hold ${this.stock.product.toFixed(1)} kg of ${this.C.product}${this.C.byproduct ? ` and ${this.stock.metal.toFixed(1)} kg of ${this.C.byproduct}` : ''}.`], [{ id: 'do:load', label: 'Load 60 kg into the buggy' }, end]);
    if (spot === 'view') return M([this.lookText()], [end]); if (!r) return null;
    if (spot !== 'console') { if (page === 'duties') return M(['My duties, most important first:', ...this.dutiesOf(r.id).map((d, i) => `${i + 1}. ${d.text}${d.now ? ' (now)' : ''}`)], [back, end]); if (page === 'log') { this.readLog(r); return M(r.log.slice(-6).map(l => `${clockText(l.t)}  ${l.text}`), [back, end]); }
      return M([r.why || 'Ready.', `Battery ${round(r.batt * 100)}%.` + (r.cap ? ` Load ${round(r.kg + r.waste)} of ${r.cap} kg.` : '')], [...['auto', ...CAN[r.role]].filter(o => o !== r.order).map(o => ({ id: 'do:order:' + o, label: ORDER_TEXT[o] })), ...(r.role === 'digger' ? [{ id: 'do:drums:' + (r.drums === 'same' ? 'opposite' : 'same'), label: r.drums === 'same' ? 'Make the drums turn opposite ways' : 'Make the drums turn the same way' }, { id: 'do:ballast:' + (r.ballast >= 300 ? 0 : r.ballast + 100), label: r.ballast >= 300 ? 'Take off all ballast' : `Add 100 kg of ballast (now ${r.ballast} kg)` }] : []), { id: 'duties', label: 'What are your duties?' }, { id: 'log', label: 'Show your log' }, end]); }
    if (page === 'site') return M(['Where should the crew dig?'], [...this.deposits.map(d => ({ id: 'do:site:' + d.id, label: `${d.name}: ${d.what}${d.active ? ' (now)' : ''}` })), back]);
    if (page === 'crew') return M(this.crew.map(o => `${o.name}, ${o.role}: ${o.why}`), [...this.crew.map(o => ({ id: 'robot:' + o.id, label: `Give ${o.name} an order` })), back]);
    if (page.startsWith('robot:')) { const o = this.robot(page.slice(6)); return M([`${o.name}: ${o.why}`], [...['auto', ...CAN[o.role]].filter(q => q !== o.order).map(q => ({ id: `do:give:${o.id}:${q}`, label: ORDER_TEXT[q] })), { id: 'crew', label: 'Back' }]); }
    if (page === 'rules') return M(['These are my standing orders. Which one should change?'], [...Object.keys(RULES).map(k => ({ id: 'rule:' + k, label: `${RULES[k].text}: ${RULES[k][this.rules[k]]}` })), back]);
    if (page.startsWith('rule:')) { const k = page.slice(5); return M([RULES[k].text + '?'], [...Object.keys(RULES[k]).filter(v => v !== 'text').map(v => ({ id: `do:rule:${k}:${v}`, label: RULES[k][v] + (String(this.rules[k]) === v ? ' (now)' : '') })), { id: 'rules', label: 'Back' }]); }
    if (page === 'log') { this.readLog(null); const L = this.led; return M([`Dug with a person nearby: ${round(L.seen)} kg. Dug with nobody nearby: ${round(L.unseen)} kg.`, ...this.log.slice(-5).map(l => `${clockText(l.t)}  ${l.text}`)], [back, end]); }
    return M([r.why || 'The crew is ready.', ...this.alerts.slice(0, 2).map(a => a.text)], [{ id: 'crew', label: 'Give a robot an order' }, { id: 'site', label: 'Choose where to dig' }, { id: 'rules', label: 'Change a standing order' }, { id: 'log', label: 'Show the shift log' }, end]);
  }
  lookText() { const k = this.crew.filter(r => r.role === 'digger' && r.digging).length, d = Math.max(this.depth(...this.at('a')), this.depth(...this.at('b'))); return `The pit is ${d.toFixed(1)} m deep. ${k ? k + (k === 1 ? ' digger is' : ' diggers are') + ' cutting soil right now.' : 'No digger is cutting right now.'} The walls stand at the angle where loose soil stops sliding.`; }
  readLog(r) { const F = this.fault; if (!F || F.state === 'solved') return; if (F.id === 'nobody-home' && !r && this.mark.slept) this.clue('gap'); if (F.id === 'out-of-reach' && r?.tries > 0) this.clue('scan'); if (F.id === 'old-map' && r?.role === 'hauler' && r.refused) this.clue('map');
    if (F.id === 'busy-work' && r?.role === 'processor' && (this.hopper[2] > 1 || this.used > .02)) { this.note(r, `Used soil in the hopper: ${round(100 * max(this.used, this.hopper[2] / max(1, sum(this.hopper))))}%. It has nothing left to give.`); this.clue('used'); } }
  choose(spot, id, vehicle) {                             // returns the next menu, or null when the talk is over
    if (id === 'close') { this.menus[spot] = 'top'; return null; } if (!id.startsWith('do:')) return this.menu(spot, id); const [, what, a, b] = id.split(':'); let R = { ok: false, text: 'That choice is not known.' };
    if (what === 'order') R = this.setOrder(spot, a); else if (what === 'give') { R = this.setOrder(a, b); this.menus[spot] = 'crew'; } else if (what === 'drums') R = this.setOrder(spot, { drums: a }); else if (what === 'ballast') R = this.setOrder(spot, { ballast: +a }); else if (what === 'site') { R = this.setSite(a); this.menus[spot] = 'top'; } else if (what === 'rule') { R = this.setRule(a, b); this.menus[spot] = 'rules'; }
    else if (what === 'tool') { this.hand.tool = a; R = { ok: true, text: `You picked up the ${a}.` }; } else if (what === 'empty') R = this.emptyBag(); else if (what === 'load') R = this.loadBuggy(vehicle); const m = this.menu(spot); if (m) { m.lines = [R.text, ...m.lines]; m.result = R; } return m;
  }
  rate() { const a = this.rateLog[0], b = this.rateLog[this.rateLog.length - 1]; if (!a || b[0] - a[0] < 10) return { product: 0, metal: 0, soil: 0 }; const k = 3600 / TS / (b[0] - a[0]); return { product: (b[1] - a[1]) * k, metal: (b[2] - a[2]) * k, soil: (b[3] - a[3]) * k }; }
  readout() { const C = this.C, S = this.stock, q = this.rate(), L = [['Soil in the hopper', `${round(sum(this.hopper))} of ${this.hopperCap} kg`], [cap1(C.product), `${S.product.toFixed(1)} kg`], ['Soil dug per hour', `${round(q.soil)} kg`], [`${cap1(C.product)} per hour`, `${q.product.toFixed(1)} kg`], ['Power in use', `${round(this.power.use)} of ${C.supply} kW`]]; if (C.byproduct) L.splice(2, 0, [cap1(C.byproduct), `${S.metal.toFixed(1)} kg`]); return L; }
  summary() { return { world: this.world, name: this.info.name, product: this.C.product, byproduct: this.C.byproduct, stock: { ...this.stock }, rate: this.rate(), power: { ...this.power }, site: this.C.sites[this.site].name, readout: this.readout(), crew: this.crew.map(r => ({ id: r.id, name: r.name, role: r.role, order: r.order, state: r.state, why: r.why, battery: r.batt, kg: r.kg })), alerts: this.alerts.map(a => a.text), fault: this.fault && { id: this.fault.id, title: this.fault.title, state: this.fault.state, clues: this.fault.clues.filter(c => c.found).map(c => c.text) }, solved: [...this.done] }; }

  // ---------- keeping the state between visits ----------
  save() {
    const d = []; for (let k = 0; k < N * N; k++) if (abs(this.D[k] - this.D0[k]) > 5e-7) d.push(k, +this.D[k].toFixed(6)); const keep = ['id', 'role', 'name', 'x', 'z', 'yaw', 'order', 'job', 'load', 'kg', 'cap', 'mass', 'ballast', 'drums', 'batt', 'battWh', 'digN', 'digRate', 'radius', 'top', 'dug', 'moved', 'custom', 'spec', 'scanJob', 'waste', 'full', 'wasteRun', 'leaving', 'charging', 'giving', 'tipping', 'id0', 'log'];
    return JSON.parse(JSON.stringify({ v: 1, world: this.world, t: this.t, led: this.led, hopper: this.hopper, bin: this.bin, stock: this.stock, rules: this.rules, site: this.site, scanned: this.scanned, fault: this.fault, mark: this.mark || null, done: this.done, calm: this.calm, hand: this.hand, cargo: this.cargo, log: this.log, d, crew: this.crew.map(r => Object.fromEntries(keep.filter(k => r[k] !== undefined).map(k => [k, r[k]]))) }));
  }
  load(s) {
    if (!s || s.v !== 1 || s.world !== this.world) return false; s = JSON.parse(JSON.stringify(s)); for (const k of ['t', 'led', 'hopper', 'bin', 'stock', 'rules', 'site', 'scanned', 'fault', 'mark', 'done', 'calm', 'hand', 'cargo', 'log']) this[k] = s[k]; this.D.set(this.D0); for (let i = 0; i < s.d.length; i += 2) this.D[s.d[i]] = s.d[i + 1];
    const proto = this.blank(); this.crew = s.crew.map(r => Object.assign({}, proto, { at: '', full: false, wasteRun: false, dumping: false, dumpA: undefined, dumpR: undefined, leaving: false, speed: 0, stop: null, refused: undefined }, r));
    this.map = this.rules.map === 'survey'; this.rateLog = []; this.queue.length = 0; this.inQ.fill(0); this.comb(); for (let k = 0; k < N * N; k++) if (this.D[k]) this.touch(k); this.dirty = [0, 0, N - 1, N - 1]; this.rev++; for (const r of this.crew) r.y = this.ground(r.x, r.z); return true;
  }
  held() { let m = sum(this.hopper) + sum(this.hand.load); for (const r of this.crew) m += sum(r.load); return m; }   // kg of soil on the move
}
G.makeMine = (world, opts) => new Mine(world, opts);
// Puts the pits and machines into a world's ground and rocks. Returns a function that takes them out again.
G.mineApply = (data, mine) => { const was = data.ground, rocks = data.rocks, g = (x, z) => was(x, z) - mine.depth(x, z); g.mine0 = was; data.ground = g; data.rocks0 = rocks; data.rocks = (x, z, r) => { let L = rocks ? rocks(x, z, r) : []; if (hypot(x - mine.x, z - mine.z) < 90 + r) L = L.filter(o => !mine.inHole(o)).concat(mine.solids(x, z, r)); return L; }; return () => { if (data.ground === g) data.ground = was; data.rocks = rocks; delete data.rocks0; }; };
G.MINE_LAYOUT = LAY; G.MINE_GRID = { N, CELL, GX, GZ, SPAN };
}

// ====================================================== the visible part ======================================================
{ const { hypot, min, max, abs, PI, sin, cos, atan2, sqrt, floor, round, exp } = Math, clamp = (v, a, b) => v < a ? a : v > b ? b : v, wrap = a => atan2(sin(a), cos(a));
const LOOKS = {                                           // multipliers on the ground photo's own colour, dust on machines, and flying soil
  moon: { cut: [.8, .8, .82], waste: [.5, .51, .55], road: .86, dust: 0x77746e, fly: 0x8f8b84, drag: 0, puff: 0, lamp: 105, melt: 0xff7a28, body: 0xe4e0d4, trim: 0xe0a02c },
  mars: { cut: [.74, .66, .62], waste: [.68, .5, .42], road: .84, dust: 0x9a5b3a, fly: 0xa8683f, drag: .9, puff: .3, lamp: 45, melt: 0xff9a50, body: 0xe6ddcc, trim: 0x2b8088 },
  titan: { cut: [1.7, 1.95, 2.6], waste: [.55, .5, .46], road: .85, dust: 0x6b4a26, fly: 0x9b7a4c, drag: 3.2, puff: .16, lamp: 80, melt: 0xffc070, body: 0xe8e0cf, trim: 0xc8482e } };
const { N, CELL, GX, GZ, SPAN } = G.MINE_GRID, LAY = G.MINE_LAYOUT;

// Collects simple shapes and joins them into one mesh with colours baked into the corners.
const kit = (T, dust) => { const L = [], c = new T.Color(), d = new T.Color(dust), m = new T.Matrix4(), e = new T.Euler(), q = new T.Quaternion(), v = new T.Vector3(), one = new T.Vector3(1, 1, 1);
  const K = { put(g, col, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) { m.compose(v.set(x, y, z), q.setFromEuler(e.set(rx, ry, rz)), one); const h = g.index ? g.toNonIndexed() : g.clone(); h.applyMatrix4(m); g.dispose(); L.push([h, col]); return K; },
    box: (w, h, l, col, x, y, z, rx, ry, rz) => K.put(new T.BoxGeometry(w, h, l), col, x, y, z, rx, ry, rz),
    cyl: (r, h, col, x, y, z, rx, ry, rz, r2 = r, n = 18, open = false) => K.put(new T.CylinderGeometry(r2, r, h, n, 1, open), col, x, y, z, rx, ry, rz),
    ball: (r, col, x, y, z, n = 16) => K.put(new T.SphereGeometry(r, n, max(6, n * .6 | 0)), col, x, y, z), ring: (r, t, col, x, y, z, rx, ry, rz, n = 20) => K.put(new T.TorusGeometry(r, t, 6, n), col, x, y, z, rx, ry, rz),
    rod(a, b, r, col, n = 7) { const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], l = hypot(dx, dy, dz), g = new T.CylinderGeometry(r, r, l, n); q.setFromUnitVectors(v.set(0, 1, 0), new T.Vector3(dx / l, dy / l, dz / l)); m.compose(new T.Vector3((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), q, one); const h = g.toNonIndexed(); h.applyMatrix4(m); g.dispose(); L.push([h, col]); return K; },
    done(grime = .55, reach = .7) { let n = 0; for (const [g] of L) n += g.attributes.position.count; const P = new Float32Array(n * 3), Q = new Float32Array(n * 3), C = new Float32Array(n * 3); let o = 0;
      for (const [g, col] of L) { const p = g.attributes.position.array; P.set(p, o); Q.set(g.attributes.normal.array, o); c.set(col); for (let i = 0; i < p.length; i += 3) { const f = grime * clamp(1 - p[i + 1] / reach, 0, 1) + .1 * max(0, g.attributes.normal.array[i + 1]) + .05; C[o + i] = c.r + (d.r - c.r) * f; C[o + i + 1] = c.g + (d.g - c.g) * f; C[o + i + 2] = c.b + (d.b - c.b) * f; } o += p.length; g.dispose(); }
      L.length = 0; const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(P, 3)); g.setAttribute('normal', new T.BufferAttribute(Q, 3)); g.setAttribute('color', new T.BufferAttribute(C, 3)); return g; } }; return K; };
const DARK = 0x2c3034, STEEL = 0x8d9296, RUBBER = 0x1c1d1f;

G.makeMineView = (mine, world, scene) => {
  const T = G.THREE, W = mine.world, K = LOOKS[W]; let live = null;
  const build = () => {
    const root = new T.Group(); root.name = 'mine'; root.position.set(mine.x, 0, mine.z); const junk = [], own = o => { junk.push(o); return o; }, gy = (x, z) => mine.ground(mine.x + x, mine.z + z);
    // work lights: three lamps added only to this mine's own materials, so no other shader has to change
    const lampPos = [[LAY.mast1[0], LAY.mast1[1]], [LAY.mast2[0], LAY.mast2[1]], [LAY.furnace[0], LAY.furnace[1] - 1]].map(([x, z], i) => new T.Vector3(mine.x + x, gy(x, z) + (i < 2 ? 6.7 : 5), mine.z + z)), flood = (m, soil) => { const was = m.onBeforeCompile, key = m.customProgramCacheKey?.() || ''; m.onBeforeCompile = (c, r) => { was?.call(m, c, r); c.uniforms.lampW = { value: lampPos }; c.vertexShader = c.vertexShader.replace('#include <common>', '#include <common>\nuniform vec3 lampW[3];varying vec3 vL[3];').replace('#include <project_vertex>', '#include <project_vertex>\nfor(int i=0;i<3;i++)vL[i]=(viewMatrix*vec4(lampW[i],1.)).xyz-mvPosition.xyz;');
      c.fragmentShader = c.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vL[3];').replace('#include <aomap_fragment>', `for(int i=0;i<3;i++){float l2=dot(vL[i],vL[i]);reflectedLight.directDiffuse+=${soil ? `smoothstep(0.,11.,min(min(wp.x-(${mine.hole.x0.toFixed(1)}),${mine.hole.x1.toFixed(1)}-wp.x),${mine.hole.z1.toFixed(1)}-wp.z))*` : ''}diffuseColor.rgb*vec3(1.,.93,.8)*max(0.,dot(normal,vL[i]*inversesqrt(l2)))*(i==2?${(K.lamp * .35).toFixed(1)}:${K.lamp.toFixed(1)})/(l2+30.);}\n#include <aomap_fragment>`); }; m.customProgramCacheKey = () => key + 'lamps'; return m; };
    const paint = flood(own(new T.MeshStandardMaterial({ vertexColors: true, roughness: .62, metalness: .12 }))), mesh = (g, m = paint, p = root) => { own(g); const o = new T.Mesh(g, m); o.castShadow = o.receiveShadow = true; p.add(o); return o; }, glow = col => own(new T.MeshBasicMaterial({ color: col })), k = () => kit(T, K.dust);

    // ---------- the ground: a fine mesh for the pits and a coarser one for the yard, in the world's own material ----------
    const soilMat = () => { if (!world.groundMaterial) return own(new T.MeshStandardMaterial({ vertexColors: true, roughness: 1, color: K.fly })); const m = world.groundMaterial(), was = m.onBeforeCompile, key = m.customProgramCacheKey(); m.vertexColors = true;
      m.onBeforeCompile = (c, r) => { was.call(m, c, r); c.vertexShader = c.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 cut;varying float vCut;flat varying vec2 vDir;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvCut=cut.z;vDir=cut.xy;');
        c.fragmentShader = c.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vCut;flat varying vec2 vDir;').replace('#include <color_fragment>', `#include <color_fragment>
          if(vCut>.02){vec2 cd=vDir,cs=vec2(-cd.y,cd.x);float ca=dot(wp.xz,cd),cb=dot(wp.xz,cs),cf=vCut*exp(-dist*.055),wob=d3.x*.9;
          float g1=sin((cb+wob*.05)*42.),g2=sin((ca+floor(cb*6.7)*.37+wob*.1)*13.);wn.xz+=(cs*g1*.30+cd*g2*.20)*cf;diffuseColor.rgb*=1.-cf*(.10+.09*g1+.06*g2);}`); }; m.customProgramCacheKey = () => key + 'mine'; return m; };
    const sm = flood(soilMat(), !!world.groundMaterial), H = new Float32Array(N * N), pg = own(new T.BufferGeometry()), S4 = 4 * N, V = N * N + S4, P = new Float32Array(V * 3), Q = new Float32Array(V * 3), C = new Float32Array(V * 3), U = new Float32Array(V * 3), ix = [];
    for (let j = 0; j < N - 1; j++) for (let i = 0; i < N - 1; i++) { const a = j * N + i; ix.push(a, a + N, a + 1, a + 1, a + N, a + N + 1); }
    const rim = []; for (let i = 0; i < N; i++) rim.push(i); for (let i = 0; i < N; i++) rim.push((N - 1) * N + i); for (let i = 0; i < N; i++) rim.push(i * N); for (let i = 0; i < N; i++) rim.push(i * N + N - 1);
    for (let s = 0; s < 4; s++) for (let i = 0; i < N - 1; i++) { const a = rim[s * N + i], b = rim[s * N + i + 1], c = N * N + s * N + i, d = c + 1; ix.push(...[[c, a, d, d, a, b], [a, c, b, b, c, d], [c, d, a, a, d, b], [a, b, c, c, b, d]][s]); }
    const [hx, hz] = LAY.hopper, road = (x, z) => { let w = 0; for (const s of ['a', 'b']) { const p = LAY[s], [ux, uz] = mine.rampDir(s), a = (x - p.x) * ux + (z - p.z) * uz, q = abs((x - p.x) * uz - (z - p.z) * ux); if (s === 'b' && mine.D[mine.node(...mine.at('b'))] < .1) continue; if (a > 0 && z < hz - 3) w = max(w, clamp(1.6 - q * .6, 0, 1) * (.55 + .45 * clamp(1.4 - abs(q - .95) * 2.4, 0, 1))); } if (z > 9) { const e = max(0, abs(z - 24) - 9, abs(x + 2) - 22); w = max(w, clamp(1 - e / 7, 0, 1) * .8); } return w; };
    const node = (n, i, j) => { const x = GX + i * CELL, z = GZ + j * CELL, a = n * 3, l = i ? H[n - 1] : gy(x - CELL, z), r = i < N - 1 ? H[n + 1] : gy(x + CELL, z), u = j ? H[n - N] : gy(x, z - CELL), d = j < N - 1 ? H[n + N] : gy(x, z + CELL), qx = (l - r) / (2 * CELL), qz = (u - d) / (2 * CELL), m = 1 / hypot(qx, 1, qz); P[a] = x; P[a + 1] = H[n]; P[a + 2] = z; Q[a] = qx * m; Q[a + 1] = m; Q[a + 2] = qz * m;
      const D = mine.D[n], c = D > .02 ? K.cut : D < -.02 ? K.waste : null, f = c ? clamp((abs(D) - .02) / .25, 0, 1) : 0, b = 1 - (1 - K.road) * road(x, z) * (D < -.02 ? 0 : 1); for (let q = 0; q < 3; q++) C[a + q] = (1 + ((c ? c[q] : 1) - 1) * f) * b; const y = mine.cutYaw[n]; U[a] = -sin(y); U[a + 1] = -cos(y); U[a + 2] = mine.cutAmt[n]; };
    const refresh = (i0, j0, i1, j1) => { i0 = max(0, i0 - 1); j0 = max(0, j0 - 1); i1 = min(N - 1, i1 + 1); j1 = min(N - 1, j1 + 1); for (let n = j0 * N; n < (j1 + 1) * N; n++) H[n] = mine.base[n] - mine.D[n]; for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) node(j * N + i, i, j); for (const k in pg.attributes) { const a = pg.attributes[k]; a.clearUpdateRanges(); a.addUpdateRange(j0 * N * 3, (j1 - j0 + 1) * N * 3); a.needsUpdate = true; } };
    for (const [n, a] of [['position', P], ['normal', Q], ['color', C], ['cut', U]]) { pg.setAttribute(n, new T.BufferAttribute(a, 3)); } refresh(0, 0, N - 1, N - 1); rim.forEach((a, i) => { const b = N * N + i; for (let q = 0; q < 3; q++) { P[b * 3 + q] = P[a * 3 + q]; Q[b * 3 + q] = Q[a * 3 + q]; C[b * 3 + q] = C[a * 3 + q]; } P[b * 3 + 1] -= .5; const e = i / N | 0; if (e < 2) P[b * 3 + 2] += e ? .8 : -.8; else P[b * 3] += e === 3 ? .8 : -.8; }); for (const n in pg.attributes) pg.attributes[n].clearUpdateRanges();
    pg.setIndex(ix); pg.computeBoundingSphere(); const pit = new T.Mesh(pg, sm); pit.receiveShadow = true; pit.frustumCulled = false; root.add(pit); { const m = new T.Mesh(pg, own(new T.MeshBasicMaterial({ colorWrite: false, depthWrite: false, shadowSide: T.DoubleSide }))); m.position.y = -.12; m.castShadow = true; m.frustumCulled = false; root.add(m); } mine.dirty = null; let rev = mine.rev, since = 0;
    { const nx = 65, nz = 29, p = [], q = [], c = [], u = [], I = [], z0 = GZ + SPAN; for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const x = GX + i, z = z0 + j; p.push(x, gy(x, z), z); const a = gy(x - 1, z) - gy(x + 1, z), b = gy(x, z - 1) - gy(x, z + 1), m = 1 / hypot(a, 2, b); q.push(a * m, 2 * m, b * m); const w = 1 - (1 - K.road) * road(x, z); c.push(w, w, w); u.push(0, 1, 0); if (i < nx - 1 && j < nz - 1) { const n = j * nx + i; I.push(n, n + nx, n + 1, n + 1, n + nx, n + nx + 1); } }
      const g = own(new T.BufferGeometry()); g.setAttribute('position', new T.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(q, 3)); g.setAttribute('color', new T.Float32BufferAttribute(c, 3)); g.setAttribute('cut', new T.Float32BufferAttribute(u, 3)); g.setIndex(I); const m = new T.Mesh(g, sm); m.receiveShadow = true; root.add(m); }
    { const h = mine.hole, e = .04; world.setHole?.({ x0: h.x0 + e, z0: h.z0 + e, x1: h.x1 - e, z1: h.z1 - e }); }

    // ---------- the plant ----------
    const base = (x, z, r) => { let lo = 1e9; for (let i = 0; i < 8; i++) lo = min(lo, gy(x + sin(i * .785) * r, z + cos(i * .785) * r)); return lo; }, group = (x, z, y = gy(x, z)) => { const g = new T.Group(); g.position.set(x, y, z); root.add(g); return g; }, blink = [], lamps = [];
    const s4 = q => { for (const a of [-1, 1]) for (const b of [-1, 1]) q.box(.16, 1.3, .16, DARK, a * 1.24, .35, b * 1.24); }, legs = (q, r, h, n = 4, col = DARK) => { for (let i = 0; i < n; i++) { const a = PI / 4 + i * 2 * PI / n; q.rod([sin(a) * r, -.6, cos(a) * r], [sin(a) * r * .9, h, cos(a) * r * .9], .06, col); q.cyl(.2, .08, DARK, sin(a) * r, .04, cos(a) * r, 0, 0, 0, .2, 10); } };
    { const q = k(), g = group(hx, hz, base(hx, hz, 1.6)); for (let i = 0; i < 4; i++) { const a = i * PI / 2, u = sin(a), v = cos(a); q.box(i % 2 ? .09 : 2.42, 1.15, i % 2 ? 2.42 : .09, K.body, u * 1.12, .42, v * 1.12, v * .22, 0, -u * .22).box(i % 2 ? .12 : 2.7, .1, i % 2 ? 2.7 : .12, K.trim, u * 1.26, .98, v * 1.26); }
      s4(q); for (let i = -4; i <= 4; i++) q.box(.045, .06, 2.3, DARK, i * .27, .8, 0); q.box(.9, .7, .8, DARK, .9, .25, 1.35).box(.5, .9, .35, K.body, -1.7, .4, .7).box(.36, .22, .02, 0x10181c, -1.7, .7, .515); mesh(q.done(.4, 1.6), paint, g);
      const heap = mesh(new T.ConeGeometry(1.05, .7, 12), own(new T.MeshLambertMaterial({ color: K.fly })), g); heap.position.y = .6; lamps.push(['heap', heap]); }
    const [fx, fz] = LAY.furnace, fy = base(fx, fz, 2.4), belts = []; const belt = (a, b, w = .6) => { const q = k(), dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], l = hypot(dx, dy, dz), g = new T.Group(), n = max(2, round(l / 1.1)); g.position.set(...a); g.rotation.set(0, atan2(dx, dz), 0); const t = new T.Group(); t.rotation.x = -Math.asin(dy / l); g.add(t); root.add(g);
      q.box(w, .05, l, RUBBER, 0, 0, l / 2).box(.06, .16, l, K.trim, w / 2 + .04, .02, l / 2).box(.06, .16, l, K.trim, -w / 2 - .04, .02, l / 2); for (let i = 0; i <= n; i++) q.cyl(.07, w, STEEL, 0, -.1, l * i / n, 0, 0, PI / 2, .07, 8); mesh(q.done(0), paint, t); const s = k(); for (const f of [.12, .5, .88]) { const x = a[0] + dx * f, y = a[1] + dy * f, z = a[2] + dz * f, px = dz / hypot(dx, dz) * .3, pz = -dx / hypot(dx, dz) * .3; s.rod([x + px, y - .12, z + pz], [x + px * 1.8, gy(x, z) - .3, z + pz * 1.8], .04, DARK).rod([x - px, y - .12, z - pz], [x - px * 1.8, gy(x, z) - .3, z - pz * 1.8], .04, DARK); } mesh(s.done(.3, 1), paint, root);
      const im = new T.InstancedMesh(own(new T.IcosahedronGeometry(.11, 0)), own(new T.MeshLambertMaterial({ color: K.fly, flatShading: true })), n * 5); im.castShadow = true; im.frustumCulled = false; t.add(im); const B = { im, l, n: n * 5, s: 0, w }; belts.push(B); return B; };
    const inB = belt([hx + .95, gy(hx, hz) + .45, hz + 1.3], [fx - 1.3, fy + 4, fz - 1.4]), [bx, bz] = LAY.bin, outB = belt([fx + 1.7, fy + 1, fz - 1.6], [bx - .5, gy(bx, bz) + 3, bz + .7]);
    let slot, stackGlow; { const q = k(), g = group(fx, fz, fy); q.cyl(2.5, .35, STEEL, 0, .1, 0, 0, 0, 0, 2.4, 28).cyl(1.75, 2.9, K.body, 0, 1.7, 0, 0, 0, 0, 1.75, 28).cyl(1.75, .7, 0xb9b4a8, 0, 3.5, 0, 0, 0, 0, .8, 28).cyl(.75, .5, DARK, 0, 4.05, 0, 0, 0, 0, .75, 18); for (const y of [.55, 1.35, 2.2, 3]) q.ring(1.78, .06, K.trim, 0, y, 0, PI / 2, 0, 0, 30); for (let i = 0; i < 12; i++) { const a = i * PI / 6; q.box(.09, 2.7, .16, STEEL, sin(a) * 1.82, 1.7, cos(a) * 1.82, 0, a); }
      for (const s of [-1, 1]) { q.rod([s * .35, 4.2, .2], [s * .35, 5, .2], .09, 0xb06a3a).rod([s * .35, 5, .2], [s * 1.9, 4.6, 1], .05, DARK); } q.box(.9, 1.1, .5, DARK, 0, 1, -1.72).box(1.2, .9, .3, 0x3f464b, 1.55, .9, 1.55, 0, .8); for (let i = 0; i < 5; i++) { q.box(.05, 1.5, 1.7, 0xd9dcdd, -2.3 - i * .28, 1.25, .6); } q.rod([-1.7, 1.9, .6], [-3.5, 1.9, .6], .05, STEEL).rod([-1.7, .7, .6], [-3.5, .7, .6], .05, STEEL).rod([-3.4, -.3, .1], [-3.4, .5, .1], .05, DARK).rod([-3.4, -.3, 1.1], [-3.4, .5, 1.1], .05, DARK); mesh(q.done(.35, 1.2), paint, g);
      slot = glow(K.melt); const o = mesh(new T.BoxGeometry(.5, .16, .04), slot, g); o.position.set(0, 1.12, -1.98); o.castShadow = false; stackGlow = mesh(new T.BoxGeometry(.5, .45, .05), slot, g); stackGlow.position.set(0, .8, -1.975); stackGlow.castShadow = false; }
    { const [tx, tz] = LAY.tank, y = base(tx, tz, 1.5), g = group(tx, tz, y), q = k(); legs(q, 1.15, 1, 6); q.ball(1.55, 0xf0eee8, 0, 2.15, 0, 26); q.ring(1.56, .05, K.trim, 0, 2.15, 0, PI / 2).cyl(.14, .5, STEEL, 0, 3.85, 0).box(.4, .55, .14, DARK, 0, 1.05, -1.38); mesh(q.done(.3, 1), paint, g); const [ux, uz] = LAY.tank2, h = group(ux, uz, base(ux, uz, 1.1)), p = k(); if (mine.C.byproduct) { p.cyl(1.05, 1.9, 0x9ba3a6, 0, 1.15, 0, 0, 0, 0, 1.05, 22).cyl(1.08, .12, K.trim, 0, 2.1, 0, 0, 0, 0, 1.08, 22).cyl(1.08, .12, K.trim, 0, .4, 0, 0, 0, 0, 1.08, 22); for (let i = 0; i < 5; i++) p.box(.32, .14, .7, W === 'titan' ? 0x4a3018 : 0xa9adb0, -1.9 + (i % 2) * .4, .08 + (i >> 1) * .15, .4); } else p.cyl(.8, 1.5, 0xf0eee8, 0, 1.2, 0, 0, 0, PI / 2, .8, 22).ball(.8, 0xf0eee8, .75, 1.2, 0).ball(.8, 0xf0eee8, -.75, 1.2, 0); legs(p, .8, .5); mesh(p.done(.35, .9), paint, h);
      const s = k(); s.rod([fx + 1.75, fy + 2.4, fz], [tx - 1.5, y + 2.4, tz], .09, 0xd9dcdd).rod([fx + 1.75, fy + 1.6, fz + .5], [tx, y + 1.6, tz + 2], .06, K.trim).rod([tx, y + 1.6, tz + 2], [ux, y + 1.6, uz + 1], .06, K.trim).rod([tx - 1, y + 2.2, tz - 1.1], [LAY.depot[0] - 1.5, gy(...LAY.depot) + .9, LAY.depot[1] + 1.2], .05, 0xd9dcdd); mesh(s.done(0)); }
    { const y = base(bx, bz, 1.3), g = group(bx, bz, y), q = k(); q.box(2.4, .1, 2.2, DARK, 0, 1.55, 0).box(2.4, 1.1, .08, K.body, 0, 2.1, 1.1, .12).box(2.4, 1.1, .08, K.body, 0, 2.1, -1.1, -.12).box(.08, 1.1, 2.2, K.body, 1.2, 2.1, 0, 0, 0, -.12).box(.08, 1.1, 2.2, K.body, -1.2, 2.1, 0, 0, 0, .12).box(2.6, .1, .1, K.trim, 0, 2.65, 1.18).box(2.6, .1, .1, K.trim, 0, 2.65, -1.18).box(.1, .1, 2.4, K.trim, 1.27, 2.65, 0).box(.1, .1, 2.4, K.trim, -1.27, 2.65, 0); legs(q, 1.45, 1.55); q.put(new T.BoxGeometry(.7, .06, 1.7).rotateX(-.18).translate(0, 1.5, -1.75).rotateY(PI / 4), STEEL).put(new T.BoxGeometry(.05, .22, 1.7).rotateX(-.18).translate(.35, 1.58, -1.75).rotateY(PI / 4), K.trim).put(new T.BoxGeometry(.05, .22, 1.7).rotateX(-.18).translate(-.35, 1.58, -1.75).rotateY(PI / 4), K.trim); mesh(q.done(.5, 1), paint, g); const h = mesh(new T.ConeGeometry(1.05, .6, 12), own(new T.MeshLambertMaterial({ color: new T.Color(K.fly).multiplyScalar(.6) })), g); lamps.push(['bin', h]); }
    // desk with a live board
    const cv = document.createElement('canvas'); cv.width = 768; cv.height = 512; const cx = cv.getContext('2d'), tex = own(new T.CanvasTexture(cv)); tex.colorSpace = T.SRGBColorSpace; tex.anisotropy = 8; let boardT = -9;
    const board = () => { cx.fillStyle = '#12181c'; cx.fillRect(0, 0, 768, 512); cx.fillStyle = '#' + new T.Color(K.trim).getHexString(); cx.fillRect(0, 0, 768, 8); cx.font = '600 46px Barlow, sans-serif'; cx.fillStyle = '#f2efe6'; cx.fillText(mine.info.name, 34, 66); cx.font = '500 32px Barlow, sans-serif'; mine.readout().forEach(([a, b], i) => { const y = 128 + i * 47; cx.fillStyle = '#9fb0b8'; cx.textAlign = 'left'; cx.fillText(a, 34, y); cx.fillStyle = '#f2efe6'; cx.textAlign = 'right'; cx.fillText(b, 734, y); }); cx.textAlign = 'left'; const al = mine.alerts[0]?.text; cx.fillStyle = al ? '#ffc060' : '#8fd6a0'; cx.font = '500 27px Barlow, sans-serif'; let line = '', y = 440; for (const w of (al || 'Everything is running.').split(' ')) { if (cx.measureText(line + w).width > 690) { cx.fillText(line, 34, y); line = ''; y += 34; } line += w + ' '; } cx.fillText(line, 34, y); tex.needsUpdate = true; };
    { const [x, z] = LAY.console, g = group(x, z), q = k(); g.rotation.y = -.5; q.box(1.1, .08, .5, K.body, 0, .95, -.35, .3).rod([-.45, -.3, -.3], [-.45, .95, -.3], .04, DARK).rod([.45, -.3, -.3], [.45, .95, -.3], .04, DARK).rod([-1, -.3, .25], [-1, 2.7, .25], .05, DARK).rod([1, -.3, .25], [1, 2.7, .25], .05, DARK).box(2.2, 1.5, .1, 0x3a4247, 0, 2, .26).box(2.3, .06, .3, K.trim, 0, 2.8, .2); mesh(q.done(.3, .8), paint, g); const s = mesh(new T.PlaneGeometry(2.05, 1.367), own(new T.MeshBasicMaterial({ map: tex, toneMapped: false })), g); s.position.set(0, 2, .2); s.rotation.y = PI; s.castShadow = false; }
    { const [x, z] = LAY.rack, g = group(x, z), q = k(); q.rod([-.7, -.3, 0], [-.7, 1.5, 0], .04, DARK).rod([.7, -.3, 0], [.7, 1.5, 0], .04, DARK).box(1.5, .06, .08, STEEL, 0, 1.35, 0).box(1.5, .06, .3, K.body, 0, .3, 0); for (const [a, t] of [[-.45, 0], [.05, 1], [.45, 0]]) { q.rod([a, .35, -.08], [a, 1.5, -.08], .022, 0xb8894a); if (t) q.put(new T.TorusGeometry(.3, .03, 6, 10, PI * .7), STEEL, a, 1.22, -.08, 0, 0, PI * .15); else q.box(.22, .3, .03, STEEL, a, .42, -.1, .15); } mesh(q.done(.3, .6), paint, g); }
    for (const m of ['mast1', 'mast2']) { const [x, z] = LAY[m], g = group(x, z), q = k(); for (let i = 0; i < 3; i++) { const a = i * 2.094; q.rod([sin(a) * .9, -.4, cos(a) * .9], [0, 2.2, 0], .035, DARK); } q.cyl(.07, 7, STEEL, 0, 3.4, 0, 0, 0, 0, .05, 8).box(1.5, .1, .12, DARK, 0, 6.9, 0); mesh(q.done(.3, 1), paint, g); g.rotation.y = x < 0 ? .5 : -.5; for (const e of [-.5, .5]) { const o = mesh(new T.BoxGeometry(.42, .26, .1), glow(0xfff0cf), g); o.position.set(e, 6.78, -.1); o.rotation.x = .5; o.castShadow = false; } const red = mesh(new T.SphereGeometry(.09, 8, 6), glow(0xff3020), g); red.position.y = 7.1; red.castShadow = false; blink.push(red); }
    { const q = k(); LAY.pads.forEach(([x, z]) => { const y = gy(x, z); q.box(2.3, .1, 2.6, 0x4a5257, x, y + .02, z).box(.12, .02, 2.4, K.trim, x + 1.05, y + .08, z).box(.12, .02, 2.4, K.trim, x - 1.05, y + .08, z).box(.35, 1, .3, K.body, x - 1.45, y + .45, z).box(.25, .15, .32, DARK, x - 1.43, y + .75, z); });
      const [dx, dz] = LAY.depot, y = gy(dx, dz); q.box(4, .06, 5.4, 0x4a5257, dx, y, dz); for (const s of [-1, 1]) q.box(.14, .02, 5.2, K.trim, dx + s * 1.85, y + .045, dz); q.box(.4, 1.1, .4, K.body, dx - 1.6, y + .5, dz + 1.6);
      let p = null; for (const [x, z] of [[-34, 34], [-26, 37], [-14, 36], [-6, 33], [fx - .4, fz + 2.2]]) { const b = [x, gy(x, z) + .06, z]; if (p) q.rod(p, b, .05, RUBBER, 6); p = b; } mesh(q.done(.35, .3 )); }
    // stakes: the rim of the main pit, and the new ground that has to be scanned
    const stakes = (cxx, czz, r, n, col, skip) => { const q = k(); for (let i = 0; i < n; i++) { const a = i * 2 * PI / n, x = cxx + sin(a) * r, z = czz + cos(a) * r; if (skip(x, z)) continue; const y = gy(x, z); q.rod([x, y - .2, z], [x, y + 1, z], .022, STEEL, 5).box(.26, .16, .012, col, x + .13, y + .9, z, 0, a); } return mesh(q.done(.2, .3)); };
    { const [ux, uz] = mine.rampDir('a'); stakes(LAY.a.x, LAY.a.z, LAY.a.r + 1.2, 22, K.trim, (x, z) => { const a = (x - LAY.a.x) * ux + (z - LAY.a.z) * uz; return a > 0 && abs((x - LAY.a.x) * uz - (z - LAY.a.z) * ux) < 5; }); } const ringB = stakes(LAY.b.x, LAY.b.z, 2.2, 8, 0xff5a30, () => false);

    // ---------- robots ----------
    const wheelGeo = (R, w, n = 14) => { const q = k(); q.cyl(R, w, 0x3a3d40, 0, 0, 0, 0, 0, PI / 2, R, 20).cyl(R * .55, w + .02, K.trim, 0, 0, 0, 0, 0, PI / 2, R * .55, 14).cyl(R * .2, w + .06, DARK, 0, 0, 0, 0, 0, PI / 2, R * .2, 8); for (let i = 0; i < n; i++) { const a = i * 2 * PI / n; q.box(w * 1.02, .03, .05, RUBBER, 0, cos(a) * R, sin(a) * R, a); } return own(q.done(0)); };
    const drumGeo = (() => { const q = k(); q.cyl(.23, .84, 0x6a6f73, 0, 0, 0, 0, 0, PI / 2, .23, 20); for (const x of [-.42, -.14, .14, .42]) q.cyl(.275, .02, STEEL, x, 0, 0, 0, 0, PI / 2, .275, 20); for (let i = 0; i < 12; i++) { const a = i * PI / 6 + (i % 3) * .15, x = -.28 + (i % 3) * .28; q.box(.26, .035, .15, 0xb9bec2, x, cos(a) * .27, sin(a) * .27, a + .55); for (const e of [-.08, 0, .08]) q.box(.03, .06, .04, 0xd5d9db, x + e, cos(a + .28) * .29, sin(a + .28) * .29, a); } return own(q.done(.15, 9)); })();
    const wDig = wheelGeo(.27, .2), wHaul = wheelGeo(.36, .3, 16), wSmall = wheelGeo(.19, .13, 12), plate = own(k().box(.5, .055, .62, 0x50575c).box(.3, .06, .1, K.trim, 0, .005, 0).done(0));
    const lampGeo = own(new T.CylinderGeometry(.055, .055, .09, 10)), lens = own(new T.SphereGeometry(.055, 10, 8)), lensMat = own(new T.MeshStandardMaterial({ color: 0x0b1016, roughness: .12, metalness: .3 })), STATE = { digging: 0x58e07a, loading: 0x58e07a, unloading: 0x58e07a, scanning: 0x58c8ff, driving: 0x58e07a, 'sliding back': 0xffb030, 'measuring again': 0xffb030, refusing: 0xff5030, waiting: 0xf2efe6, charging: 0x58a8ff, 'saving power': 0x303438, stopped: 0xff5030 };
    const bot = r => { const g = new T.Group(), body = new T.Group(); g.rotation.order = 'YXZ'; g.add(body); root.add(g); const B = { r, g, body, wheels: [], arms: [], x: r.x, z: r.z, y: r.y, yaw: r.yaw, pitch: 0, roll: 0, roll0: 0, lamp: null, lift: 0, bed: 0 }; const wheel = (geo, x, y, z, R) => { const m = new T.Mesh(geo, paint); m.castShadow = true; m.position.set(x, y, z); body.add(m); B.wheels.push([m, R]); }, lampAt = (x, y, z) => { B.lamp = new T.Mesh(lampGeo, new T.MeshBasicMaterial({ color: 0xffffff })); B.lamp.position.set(x, y, z); body.add(B.lamp); }, eye = (x, y, z, s = 1, p = body) => { const m = new T.Mesh(lens, lensMat); m.position.set(x, y, z); m.scale.setScalar(s); p.add(m); }, q = k();
      if (r.role === 'digger') { const c = r.custom ? 0x7f9fb0 : K.body, n = (r.id0 || 1);
        q.box(.52, .2, 1.05, DARK, 0, .42, 0).box(.62, .2, .82, c, 0, .6, 0).box(.5, .05, .6, 0x20282e, 0, .725, .04).box(.66, .05, .5, K.trim, 0, .53, 0); for (const s of [-1, 1]) { q.rod([s * .3, .42, -.42], [s * .42, .28, -.42], .05, STEEL).rod([s * .3, .42, .42], [s * .42, .28, .42], .05, STEEL).rod([s * .33, .42, -.42], [s * .33, .42, .42], .035, STEEL); for (let i = 0; i < min(3, n); i++) q.box(.012, .13, .05, K.trim, s * .316, .62, -.28 + i * .09); }
        q.rod([.18, .7, -.24], [.18, 1.12, -.24], .025, STEEL).box(.3, .1, .13, DARK, .18, 1.15, -.24).cyl(.03, .5, STEEL, -.2, .95, .3, 0, 0, 0, .012, 6); eye(.1, 1.15, -.31, 1); eye(.26, 1.15, -.31, 1); lampAt(-.2, .78, -.25);
        for (const s of [-1, 1]) for (const z of [-.42, .42]) wheel(wDig, s * .5, .27, z, .27);
        for (const e of [-1, 1]) { const a = new T.Group(); a.position.set(0, .5, e * .45); const p = k(); for (const s of [-1, 1]) p.box(.06, .1, .62, 0xc9c5ba, s * .24, 0, e * .28).box(.05, .09, .28, STEEL, s * .24, 0, e * .62).cyl(.06, .08, DARK, s * .24, 0, 0, 0, 0, PI / 2, .06, 10); p.box(.5, .08, .08, STEEL, 0, 0, e * .5); const m = new T.Mesh(own(p.done(0)), paint); m.castShadow = true; a.add(m); const d = new T.Mesh(drumGeo, paint); d.castShadow = true; d.position.set(0, 0, e * .8); a.add(d); body.add(a); B.arms.push({ a, d, e }); }
        B.plates = Array.from({ length: 6 }, (_, i) => { const m = new T.Mesh(plate, paint); m.castShadow = true; m.position.set(0, .78 + i * .06, .1); m.visible = false; body.add(m); return m; }); }
      else if (r.role === 'hauler') { q.box(1.05, .2, 2.5, DARK, 0, .62, 0).box(1.3, .5, .55, K.body, 0, .92, -1.2).box(1.32, .08, .57, K.trim, 0, .78, -1.2).box(.7, .1, .3, DARK, 0, 1.22, -1.25); for (const s of [-1, 1]) { q.rod([s * .5, .6, -.95], [s * .7, .36, -.95], .06, STEEL).rod([s * .5, .6, 0], [s * .7, .36, 0], .06, STEEL).rod([s * .5, .6, .95], [s * .7, .36, .95], .06, STEEL).box(.1, .1, 2.1, STEEL, s * .62, .5, 0); for (const z of [-.95, 0, .95]) wheel(wHaul, s * .78, .36, z, .36); eye(s * .24, 1.22, -1.42, 1.3); } q.rod([.45, 1.1, -1.1], [.45, 1.9, -1.1], .025, STEEL); lampAt(.45, 1.95, -1.1);
        const bed = new T.Group(); bed.position.set(0, .8, 1.15); const p = k(); p.box(1.35, .06, 1.95, STEEL, 0, 0, -1).box(.06, .55, 2, K.body, .7, .28, -1, 0, 0, -.16).box(.06, .55, 2, K.body, -.7, .28, -1, 0, 0, .16).box(1.45, .55, .06, K.body, 0, .28, -1.98, .12).box(1.38, .34, .05, K.trim, 0, .19, .02, .25); for (const z of [-.5, -1.4]) for (const s of [-1, 1]) p.box(.05, .55, .1, K.trim, s * .75, .28, z, 0, 0, -s * .16); const m = new T.Mesh(own(p.done(.2, .6)), paint); m.castShadow = m.receiveShadow = true; bed.add(m); const L = new T.Mesh(own(new T.SphereGeometry(1, 18, 8, 0, 2 * PI, 0, PI / 2)), own(new T.MeshLambertMaterial({ color: K.fly }))); L.position.set(0, .04, -1); L.castShadow = L.receiveShadow = true; bed.add(L); body.add(bed); B.bedG = bed; B.heap = L; }
      else if (r.role === 'lead') { q.cyl(.34, .16, DARK, 0, .34, 0, 0, 0, 0, .3, 6).cyl(.2, .5, K.body, 0, .66, 0, 0, 0, 0, .13, 6).cyl(.09, .42, STEEL, 0, 1.08, 0).cyl(.17, .05, K.trim, 0, .92, 0, 0, 0, 0, .17, 14); for (let i = 0; i < 3; i++) { const a = i * 2.0944 + PI; q.rod([sin(a) * .2, .34, cos(a) * .2], [sin(a) * .42, .2, cos(a) * .42], .04, STEEL); wheel(wSmall, sin(a) * .46, .19, cos(a) * .46, .19); } const h = B.head = new T.Group(); h.position.y = 1.4; const p = k(); p.box(.62, .2, .16, K.body).box(.66, .04, .2, K.trim, 0, .12, 0).box(.5, .13, .02, 0x10181c, 0, 0, -.085).box(.1, .14, .12, DARK, 0, -.16, 0); const m = new T.Mesh(own(p.done(0)), paint); m.castShadow = true; h.add(m); eye(-.17, 0, -.09, .9, h); eye(.17, 0, -.09, .9, h); body.add(h); q.rod([.2, .8, 0], [.42, .62, -.2], .03, STEEL).box(.3, .02, .22, 0x20282e, .42, .68, -.32, .35); lampAt(0, 1.62, 0); }
      else { for (const s of [-1, 1]) q.box(.16, .26, .95, RUBBER, s * .32, .17, 0).cyl(.13, .17, STEEL, s * .32, .17, .38, 0, 0, PI / 2, .13, 12).cyl(.13, .17, STEEL, s * .32, .17, -.38, 0, 0, PI / 2, .13, 12); q.box(.5, .2, .8, DARK, 0, .36, 0).box(.5, .55, .42, K.body, 0, .74, .1).box(.52, .06, .44, K.trim, 0, .98, .1).box(.3, .16, .02, 0x10181c, 0, .8, -.115).cyl(.11, .1, DARK, 0, 1.07, .1).box(.34, .16, .2, K.body, 0, 1.2, .06); eye(-.08, 1.2, -.05, 1.1); eye(.09, 1.2, -.05, .8); lampAt(0, 1.33, .1);
        for (const s of [-1, 1]) { const a = new T.Group(); a.position.set(s * .32, .9, 0); const p = k(); p.ball(.075, DARK, 0, 0, 0, 10).rod([0, 0, 0], [s * .06, -.05, -.36], .045, 0xc9c5ba).ball(.06, DARK, s * .06, -.05, -.36, 10).rod([s * .06, -.05, -.36], [0, .02, -.68], .035, STEEL).box(.03, .1, .13, DARK, s * -.04, .02, -.74).box(.03, .1, .13, DARK, s * .04, .02, -.74); const m = new T.Mesh(own(p.done(0)), paint); m.castShadow = true; a.add(m); body.add(a); B.arms.push({ a, e: s }); } }
      const m = new T.Mesh(own(q.done(.6, .75)), paint); m.castShadow = m.receiveShadow = true; body.add(m); return B; };
    const bots = new Map();

    // ---------- flying soil: thrown grains fall in clean arcs without air, and slow down and drift where there is air ----------
    const M = 700, pp = new Float32Array(M * 3), pv = new Float32Array(M * 3), pa = new Float32Array(M * 2), life = new Float32Array(M), big = new Float32Array(M); let next = 0; const dg = own(new T.BufferGeometry()); dg.setAttribute('position', new T.BufferAttribute(pp, 3)); dg.setAttribute('look', new T.BufferAttribute(pa, 2)); const fly = new T.Color(K.fly), lit = W === 'moon' ? .75 : W === 'mars' ? .8 : 1;
    const dm = own(new T.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { col: { value: fly.clone().multiplyScalar(lit) }, h: { value: 700 } }, vertexShader: 'attribute vec2 look;varying float a;varying float s;uniform float h;void main(){vec4 p=modelViewMatrix*vec4(position,1.);a=look.x;s=look.y;gl_PointSize=clamp(look.y*h/max(.3,-p.z),0.,160.);gl_Position=projectionMatrix*p;}', fragmentShader: 'varying float a,s;uniform vec3 col;void main(){float r=length(gl_PointCoord-.5)*2.;float e=s>.12?pow(max(0.,1.-r),1.5):step(r,1.);if(a*e<.01)discard;gl_FragColor=vec4(col,a*e);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}' }));
    const pts = new T.Points(dg, dm); pts.frustumCulled = false; root.add(pts); const toss = (x, y, z, vx, vy, vz, s, a, t) => { const i = next++ % M; pp.set([x, y, z], i * 3); pv.set([vx, vy, vz], i * 3); pa.set([a, s], i * 2); life[i] = t; big[i] = s; }; const rnd = Math.random, wind = (world.cfg?.wind ?? G.WORLDS?.[W]?.wind ?? 0) * .35;
    const thrown = (x, y, z, dx, dz, v, up, n) => { for (let i = 0; i < n; i++) { const j = () => (rnd() - .5); toss(x + j() * .7, y + rnd() * .1, z + j() * .7, dx * v * (.5 + rnd()) + j() * .5, up * (.4 + rnd()), dz * v * (.5 + rnd()) + j() * .5, .01 + rnd() * rnd() * .03, .95, 6); } if (K.puff && rnd() < .35 * n) toss(x, y + .15, z, dx * .5 + (rnd() - .5) * .5, .3 + rnd() * .3, dz * .5 + (rnd() - .5) * .5, .6 + rnd() * .5, K.puff, 5); };
    const grains = dt => { const g = mine.g, c = K.drag; for (let i = 0; i < M; i++) { if (life[i] <= 0) continue; life[i] -= dt; const a = i * 3, dust = big[i] > .12, d = dust ? max(c, 1.2) * 2 : c; pv[a + 1] -= (dust ? .12 : g) * dt; if (d) { const f = exp(-d * dt), wx = dust ? wind : wind * .3; pv[a] = wx + (pv[a] - wx) * f; pv[a + 1] *= dust ? f : exp(-c * .5 * dt); pv[a + 2] *= f; } pp[a] += pv[a] * dt; pp[a + 1] += pv[a + 1] * dt; pp[a + 2] += pv[a + 2] * dt; if (dust) { pa[i * 2 + 1] += dt * .5; pa[i * 2] = K.puff * min(1, life[i] / 3); } if (!dust && pp[a + 1] < gy(pp[a], pp[a + 2])) life[i] = 0; if (life[i] <= 0) pa[i * 2] = 0; } dg.attributes.position.needsUpdate = dg.attributes.look.needsUpdate = true; };

    let time = 0; const mat = new T.Matrix4(), hotC = new T.Color(K.melt), cold = new T.Color(0x2a1a12);
    scene.add(root);
    return { root, bots, pit, show(on) { if (on === root.visible) return; root.visible = on; const h = mine.hole, e = .04; world.setHole?.(on ? { x0: h.x0 + e, z0: h.z0 + e, x1: h.x1 - e, z1: h.z1 - e } : null); }, update(dt, focus, camera) {
      time += dt; since += dt; dt = min(dt, .1); if (mine.rev !== rev && since > .15 && mine.dirty) { refresh(...mine.dirty); mine.dirty = null; rev = mine.rev; since = 0; }
      for (const r of mine.crew) if (!bots.has(r.id)) bots.set(r.id, bot(r)); for (const [id, B] of bots) { const r = mine.robot(id); if (!r) { root.remove(B.g); bots.delete(id); continue; } B.r = r;
        const far = hypot(r.x - B.x, r.z - B.z) > 4, f = far ? 1 : 1 - exp(-dt * 14), sl = far ? 1 : 1 - exp(-dt * 7); B.x += (r.x - B.x) * f; B.z += (r.z - B.z) * f; B.y += (r.y - B.y) * f; B.yaw += wrap(r.yaw - B.yaw) * f; B.pitch += ((r.pitch || 0) - B.pitch) * sl; B.roll += ((r.roll || 0) - B.roll) * sl;
        const act = r.act === 'hold' || r.act === 'sleep' ? 0 : 1, dig = r.digging ? 1 : 0; B.g.position.set(B.x - mine.x, B.y + (dig ? sin(time * 31 + B.x) * .006 : 0), B.z - mine.z); B.g.rotation.set(B.pitch, B.yaw, B.roll); for (const [w, R] of B.wheels) w.rotation.x -= (r.speed + (r.slide ? 1.1 * r.slide : 0)) / R * dt; const st = STATE[r.state] ?? 0x58e07a; B.lamp.material.color.set(st).multiplyScalar(r.state === 'refusing' || r.state === 'sliding back' ? .35 + (time * 2 % 1 < .5 ? 1.6 : 0) : 1.4);
        if (r.role === 'digger') { const want = dig ? .33 : r.tip ? -.35 : -.42; B.lift += (want - B.lift) * (1 - exp(-dt * 3)); B.spin = (B.spin || 0) + dt * (dig ? 2.1 : r.tip > .1 ? -4 : 0); for (const A of B.arms) { A.a.rotation.x = B.lift * A.e; A.d.rotation.x = r.drums === 'same' ? -B.spin : B.spin * A.e; } B.plates.forEach((p, i) => p.visible = r.ballast >= (i + 1) * 50 - 1);
          const s = sin(B.yaw), c = cos(B.yaw), x = B.g.position.x, z = B.g.position.z; if (dig && rnd() < dt * 40) for (const e of [-1, 1]) if (rnd() < .6) { const px = x + s * e * 1.2, pz = z + c * e * 1.2; thrown(px, gy(px, pz) + .05, pz, s * e, c * e, .6, W === 'moon' ? 1 : 1.3, 2); } if (r.tip > .5 && r.kg > 0 && rnd() < dt * 60) { const px = x - s * 1.15, pz = z - c * 1.15; thrown(px, B.y + .75, pz, -s, -c, .5, .3, 3); } }
        if (B.bedG) { const up = r.tip > .1 && (r.act === 'deliver' || r.act === 'dump') ? 1 : 0; B.bed += (up - B.bed) * (1 - exp(-dt * 2)); B.bedG.rotation.x = B.bed * .85; const m = (r.kg + r.waste) / r.cap; B.heap.visible = m > .02; B.heap.scale.set(.66, .08 + .62 * m, .95); if (r.waste > r.kg) B.heap.material.color.set(K.fly).multiplyScalar(.62); else B.heap.material.color.set(K.fly); if (up && B.bed > .5 && r.kg + r.waste > 1 && rnd() < dt * 60) { const s = sin(B.yaw), c = cos(B.yaw); thrown(B.g.position.x + s * 1.5, B.y + .75, B.g.position.z + c * 1.5, s, c, .7, .3, 4); } }
        if (B.head) { const p = mine.player, t = p && hypot(p.x - r.x, p.z - r.z) < 9 ? wrap(atan2(-(p.x - r.x), -(p.z - r.z)) - B.yaw) : sin(time * .4) * .8; B.head.rotation.y += clamp(wrap(t - B.head.rotation.y), -2 * dt, 2 * dt); }
        if (r.role === 'processor') for (const A of B.arms) A.a.rotation.x = act && !r.speed ? .15 + sin(time * 1.7 + A.e) * .3 : -.5; }
      const heat = mine.plantOn ? 1 : 0; B0 += (heat - B0) * min(1, dt * .8); slot.color.copy(cold).lerp(hotC, B0).multiplyScalar(1 + B0 * (.9 + .25 * sin(time * 7) * sin(time * 3.1)));
      belts.forEach((b, q) => { if (mine.plantOn) b.s = (b.s + dt * .7) % 1e6; b.fill = (b.fill ?? 0) + ((mine.plantOn ? 1 : 0) - (b.fill ?? 0)) * min(1, dt * .5); for (let i = 0; i < b.n; i++) { const z = (i * b.l / b.n + b.s) % b.l, h = Math.sin(i * 91.7) * .5; const s = i / b.n < b.fill + .02 ? .7 + abs(h) : .001; mat.makeRotationY(i); mat.scale(new T.Vector3(s, s * .7, s)); mat.setPosition(h * b.w * .7, .07, z); b.im.setMatrixAt(i, mat); } b.im.instanceMatrix.needsUpdate = true; });
      const hop = mine.stock.ore / mine.hopperCap, bin = clamp(mine.bin / 600, 0, 1); for (const [n, o] of lamps) if (n === 'heap') { o.scale.setScalar(.45 + .62 * sqrt(hop)); o.position.y = .25 + hop * .75; o.visible = hop > .01; } else { o.scale.setScalar(.5 + .55 * bin); o.position.y = 1.75 + bin * .6; o.visible = bin > .01; }
      for (const b of blink) b.visible = time % 2 < .25; ringB.visible = !mine.scanned.b; if (time - boardT > 1.5) { boardT = time; board(); } if (camera) dm.uniforms.h.value = innerHeight * .5 * camera.projectionMatrix.elements[5] * (devicePixelRatio > 1.5 ? 1.5 : 1) * (G.dots?.k ?? 1); grains(dt); },
      dispose() { scene.remove(root); if (world.setHole) world.setHole(null); for (const o of junk) o.dispose(); for (const B of bots.values()) B.lamp.material.dispose(); root.traverse(o => o.isInstancedMesh && o.dispose()); } };
  };
  let B0 = 0, kept = false;
  const V = { ready() { kept = true; live ||= build(); },              // built once behind the loading screen, then only shown and hidden
    get root() { return live?.root; }, get built() { return !!live; }, get parts() { return live; }, get triangles() { let n = 0; live?.root.traverse(o => { if (o.isMesh && o.material.colorWrite) n += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3 * (o.count ?? 1); }); return n; },
    update(dt, focus, camera) { const d = hypot(focus.x - mine.x, focus.z - mine.z); if (!live && d < 500) live = build(); else if (live && d > 620 && !kept) V.dispose(); if (kept) live.show(d < (live.root.visible ? 620 : 500)); if (live?.root.visible) live.update(dt, focus, camera); }, dispose() { live?.dispose(); live = null; } };
  return V;
};
}
