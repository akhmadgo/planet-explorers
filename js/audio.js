// All sound is synthesized. Nothing exists before start(), which must be called from a click or key press.
{ globalThis.G ??= {};
const clamp = (v, a, b) => v < a ? a : v > b ? b : v, fin = (v, d = 0) => Number.isFinite(v) ? v : d;

// How a world's gas passes sound to a camera a few metres away. cut = low-pass for sound through the gas, near = its level.
// Mars: thin CO2 swallows high pitch within metres (heard by the Perseverance microphones). Titan: 4x denser than Earth air.
const MEDIUM = {
  mars:  { cut: 1000, near: .62, body: 520,  bodyG: .5,  far: 9 },
  moon:  { cut: 60,   near: 0,   body: 340,  bodyG: 1,   far: 0 },
  earth: { cut: 7500, near: .9,  body: 900,  bodyG: .28, far: 16 },
  titan: { cut: 6200, near: 1,   body: 900,  bodyG: .28, far: 26 }
};
const medium = w => MEDIUM[w?.id] || (fin(w?.rho, w?.cfg?.rho) < .001 ? MEDIUM.moon : fin(w?.cfg?.rho, 1) < .1 ? MEDIUM.mars : MEDIUM.earth);

G.makeAudio = () => {
  let A = null, muted = false, vol = .8, paused = false, last = 0, lastHit = 0, step = 0;
  const voices = new Map(), MAXV = 5;

  function build() {
    const c = new (globalThis.AudioContext || globalThis.webkitAudioContext)();
    const gain = (v, to) => { const g = c.createGain(); g.gain.value = v; if (to) g.connect(to); return g; };
    const filt = (type, f, q, to) => { const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; b.connect(to); return b; };
    // master -> compressor -> soft clip (never above 0.89) -> speakers
    const clip = c.createWaveShaper(), n = 1024, cv = new Float32Array(n);
    for (let i = 0; i < n; i++) { const x = i / (n - 1) * 2 - 1; cv[i] = .89 * Math.tanh(x * 1.12) / Math.tanh(1.12); }
    clip.curve = cv; clip.connect(c.destination);
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 6; comp.attack.value = .004; comp.release.value = .2; comp.connect(clip);
    const master = gain(0, comp), game = gain(1, master), ui = gain(.8, master);
    const nb = c.createBuffer(1, c.sampleRate * 3, c.sampleRate), d = nb.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const noise = to => { const q = c.createBufferSource(); q.buffer = nb; q.loop = true; q.connect(to); q.start(0, Math.random() * 2.5); return q; };
    const wave = (k, p) => { const im = new Float32Array(k), re = new Float32Array(k); for (let i = 1; i < k; i++) im[i] = 1 / Math.pow(i, p); return c.createPeriodicWave(re, im); };
    // wind, two bands so gusts do not sound like one steady hiss
    const wind = gain(0, game), wf = filt('bandpass', 320, .5, wind), wf2 = filt('lowpass', 140, .7, wind); noise(wf); noise(wf2);
    return { c, gain, filt, noise, comp, clip, master, game, ui, nb, wind, wf, motor: wave(9, 1.15), blade: wave(14, .6) };
  }

  function voice(kind) {
    const { c, gain, filt, noise, game } = A, out = gain(0), pan = c.createStereoPanner ? c.createStereoPanner() : gain(1);
    out.connect(pan); pan.connect(game);
    const air = gain(1, out), lp = filt('lowpass', 4000, .5, air), body = gain(0, out), bl = filt('lowpass', 400, .5, body);   // through the gas / through the frame
    const mix = gain(1, lp); mix.connect(bl);
    const osc = (w, g) => { const o = c.createOscillator(); if (w) o.setPeriodicWave(w); o.connect(g); o.start(); return o; }, v = { kind, out, pan, lp, air, body, bl, mix, stop: [] };
    if (kind === 'drone') {
      v.bg = gain(0, mix); v.b1 = osc(A.blade, v.bg); v.b2 = osc(A.blade, v.bg);
      v.cg = gain(0, mix); const chop = gain(.5, v.cg); noise(filt('bandpass', 640, .6, chop)); v.lfo = osc(null, gain(.5, chop.gain));
      v.wg = gain(0, mix); v.wh = osc(null, v.wg);
    } else {
      v.mg = gain(0, mix); v.m1 = osc(A.motor, v.mg); v.m2 = osc(A.motor, v.mg);            // two motors, a hair apart
      v.gg = gain(0, mix); v.g1 = osc(null, v.gg);                                         // gear mesh
      v.tg = gain(0, mix); const lug = gain(1, v.tg); v.tf = filt('bandpass', 500, .7, lug); noise(v.tf);            // tyre roll on the surface
      v.sg = gain(0, mix); v.sf = filt('bandpass', 900, .5, v.sg); noise(v.sf);            // spinning or sliding: thrown gravel
      v.lfo = osc(null, gain(.3, lug.gain));                                                // tread blocks
    }
    v.kill = () => { out.gain.setTargetAtTime(0, c.currentTime, .05); setTimeout(() => { try { pan.disconnect(); } catch {} for (const o of [v.b1, v.b2, v.lfo, v.wh, v.m1, v.m2, v.g1]) try { o && o.stop(); } catch {} }, 300); };
    v.spd = 0; v.load = 0; v.tr = null; return v;
  }

  const S = (p, v, k = .05) => p.setTargetAtTime(fin(v), A.c.currentTime, k);
  const level = () => A && S(A.master.gain, muted ? 0 : vol, .03);

  function thump(v, f = 300, len = .35, type = 'lowpass', to) {
    if (!A || muted) return; const { c, nb } = A, t = c.currentTime, q = c.createBufferSource(), l = c.createBiquadFilter(), g = c.createGain();
    q.buffer = nb; l.type = type; l.frequency.setValueAtTime(f, t); l.frequency.exponentialRampToValueAtTime(Math.max(40, f * .4), t + len);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + .006); g.gain.exponentialRampToValueAtTime(.0008, t + len);
    q.connect(l).connect(g).connect(to || A.game); q.start(t, Math.random() * 2); q.stop(t + len + .05);
  }
  function drop(v, f0, f1, len) {                                // low body thud
    const { c } = A, t = c.currentTime, o = c.createOscillator(), g = c.createGain(); o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + len);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + .008); g.gain.exponentialRampToValueAtTime(.0008, t + len); o.connect(g).connect(A.game); o.start(t); o.stop(t + len + .05);
  }
  function tone(f, at, len, v, type = 'sine') {
    const { c } = A, t = c.currentTime + at, o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.value = f;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + .01); g.gain.setTargetAtTime(0, t + .02, len / 3); o.connect(g).connect(A.ui); o.start(t); o.stop(t + len * 2);
  }
  const TUNES = {
    count: () => tone(523, 0, .2, .34), go: () => { tone(1046, 0, .5, .3); tone(1568, 0, .4, .1); },
    gate: () => { tone(784, 0, .14, .22); tone(1175, .07, .24, .22); }, lap: () => [659, 880, 1319].forEach((f, i) => tone(f, i * .09, .3, .22)),
    wrong: () => { tone(330, 0, .18, .26, 'triangle'); tone(262, .17, .28, .26, 'triangle'); }, warn: () => tone(950, 0, .09, .2), brake: () => [0, .13].forEach(d => { tone(880, d, .1, .4, 'square'); tone(1320, d, .1, .2); }),
    bronze: () => [392, 523, 659].forEach((f, i) => tone(f, i * .13, .5, .22)), silver: () => [523, 659, 784, 1046].forEach((f, i) => tone(f, i * .12, .55, .2)),
    gold: () => { [523, 659, 784, 1046, 1319].forEach((f, i) => tone(f, i * .11, .65, .18)); [1046, 1319, 1568].forEach(f => tone(f, .6, 1.2, .1)); },
    medal: () => TUNES.silver(),
    finish: () => [523, 659].forEach((f, i) => tone(f, i * .15, .4, .22)), fail: () => [392, 330].forEach((f, i) => tone(f, i * .2, .45, .2, 'triangle')),
    click: () => tone(620, 0, .06, .12), unlock: () => [880, 1175].forEach((f, i) => tone(f, i * .1, .3, .16))
  };

  function listener(cam, p) {
    if (!cam) return { x: p.x, y: p.y + 2, z: p.z, rx: Math.cos(p.yaw), rz: -Math.sin(p.yaw) };
    const e = cam.matrixWorld?.elements, q = cam.position || cam;
    return e ? { x: e[12], y: e[13], z: e[14], rx: e[0], rz: e[2] } : { x: fin(q.x), y: fin(q.y), z: fin(q.z), rx: Math.cos(fin(cam.yaw)), rz: -Math.sin(fin(cam.yaw)) };
  }

  function drive(v, o, me, L, M, W, dt) {
    const dx = o.x - L.x, dz = o.z - L.z, d = Math.hypot(dx, o.y - L.y, dz), spd = Math.abs(fin(o.speed)), acc = dt > 0 ? (spd - v.spd) / dt : 0; v.spd = spd;
    v.load += (clamp(fin(o.load, .25 + Math.abs(acc) * .16), 0, 1) - v.load) * Math.min(1, dt * 8);
    const flat = Math.max(.001, Math.hypot(dx, dz)), side = (dx * L.rx + dz * L.rz) / flat, reach = me ? 1 : M.far ? 1 / (1 + (Math.max(0, d - 3) / M.far) ** 1.5) : 0;
    const a = fin(W.a), rv = me || !a ? 0 : (fin(o.vx) * dx + fin(o.vz) * dz) / flat - (fin(L.vx) * dx + fin(L.vz) * dz) / flat, dop = clamp(a ? a / (a + rv) : 1, .8, 1.25);
    S(v.pan.pan || v.air.gain, v.pan.pan ? (me ? 0 : clamp(side * .85, -.85, .85)) : 1);
    S(v.lp.frequency, me ? M.cut : clamp(M.cut / (1 + d / (M.far * 6 || 1)), 120, 9000)); S(v.air.gain, M.near); S(v.bl.frequency, M.body); S(v.body.gain, me ? M.bodyG : 0);
    const dead = o.state === 'crashed' ? 0 : 1; S(v.out.gain, reach * (me ? .95 : .6));
    if (v.kind === 'drone') {
      const r = clamp(fin(o.rpm), 0, 1.3) * dead, f = Math.max(3, o.craft?.rpm > 0 ? o.craft.rpm / 30 * dead : r * (W.rho > 1 ? 34 : 85)) * dop, k = Math.min(1, r * 1.5);
      S(v.b1.frequency, f); S(v.b2.frequency, f * 1.007); S(v.lfo.frequency, f); S(v.wh.frequency, Math.max(20, f * 11.5));
      S(v.bg.gain, k * (.2 + .12 * v.load)); S(v.cg.gain, k * .34); S(v.wg.gain, k * .03); return;
    }
    const wh = o.wheels || [], on = wh.length ? wh.filter(w => w.contact).length / wh.length : 1, sf = fin(o.soft, W.soft), rpm = clamp(Math.max(fin(o.rpm), spd / 40), 0, 1.4) * dead;
    const f = (38 + rpm * 420) * dop, idle = Math.min(1, rpm * 9);                         // electric: silent when still
    S(v.m1.frequency, f, .03); S(v.m2.frequency, f * 1.011, .03); S(v.g1.frequency, f * 5.3, .03);
    S(v.mg.gain, idle * (.05 + .15 * v.load)); S(v.gg.gain, idle * (.008 + .02 * v.load) * (1 - .4 * rpm));
    const roll = on * clamp(spd / 22, 0, 1), slip = clamp(fin(o.slip), 0, 1);
    S(v.tf.frequency, (1500 - 1080 * sf) * (.55 + .45 * Math.min(1, spd / 18))); S(v.tg.gain, roll * (.4 + .12 * sf)); S(v.lfo.frequency, 4 + spd * 1.3);
    S(v.sf.frequency, 1900 - 1200 * sf); S(v.sg.gain, on * slip * clamp(spd / 6 + rpm * 1.5, 0, 1) * (.5 - .12 * sf));
    if (me && wh.length) {                                       // suspension: how fast the springs are being pushed in
      const tr = wh.map(w => fin(w.travel)); if (v.tr && dt > 0) { let m = 0; tr.forEach((t, i) => m = Math.max(m, Math.abs(t - fin(v.tr[i], t)) / dt)); const now = A.c.currentTime; if (m > .7 && now - v.th > .11) { v.th = now; const k = clamp((m - .5) / 3.2, .06, 1); thump(k * .42, 210 + k * 200, .16 + k * .14); if (k > .35) drop(k * .34, 95, 42, .2); } } else v.th = 0;
      v.tr = tr;
    }
  }

  const api = {
    get ready() { return !!A; }, get muted() { return muted; }, _nodes: () => A,
    start() { try { A ||= build(); A.c.resume?.(); level(); return true; } catch (e) { return false; } },
    mute(b = !muted) { muted = !!b; level(); return muted; },
    volume(v) { vol = clamp(fin(v, .8), 0, 1); level(); },
    pause(b) { paused = !!b; if (A) S(A.game.gain, paused ? 0 : 1, .06); },
    set({ vehicles, player, camera, world, event } = {}) {
      if (!A) return; const now = A.c.currentTime, dt = clamp(now - last, 0, .1); last = now;
      if (!player) { for (const v of voices.values()) v.kill(); voices.clear(); S(A.wind.gain, 0); return; }
      const cfg = world?.cfg || world || {}, M = medium({ id: world?.id || cfg.id, cfg }), W = { g: fin(cfg.g, 9.8), rho: fin(cfg.rho), a: fin(cfg.a), soft: fin(cfg.ground?.soft, .4) }, L = listener(camera, player);
      L.vx = player.vx; L.vz = player.vz;
      const foot = player.kind === 'walker';
      if (foot && player.grounded !== false && fin(player.speed) > .3) { const h = Math.floor(fin(player.gait) * 2) % 2; if (h !== step) { step = h; const k = Math.min(1, fin(player.speed) / 4); thump(.05 + k * .1, W.rho < .001 ? 170 : Math.min(M.cut, 420 + 500 * (1 - W.soft)), .09); } }   // boots: through the suit on the Moon, through the gas elsewhere
      const list = [...(foot ? [] : [player]), ...(M.far ? (vehicles || []).filter(v => v && v !== player && v.kind !== 'walker').map(v => [Math.hypot(v.x - L.x, v.z - L.z), v]).filter(q => q[0] < 260).sort((a, b) => a[0] - b[0]).slice(0, MAXV - 1).map(q => q[1]) : [])];
      for (const [o, v] of voices) if (!list.includes(o)) { v.kill(); voices.delete(o); }
      for (const o of list) { let v = voices.get(o); if (!v) voices.set(o, v = voice(o.kind)); let soft; if (world?.surface && o === player) try { soft = world.surface(o.x, o.z).soft; } catch {} drive(v, soft == null ? o : Object.assign(Object.create(o), { soft }), o === player, L, M, W, dt); }
      // wind noise follows dynamic pressure, softened with a square root so Mars is a faint hiss and Titan a deep rush
      const air = Math.hypot(fin(player.vx) + fin(cfg.wind), fin(player.vy), fin(player.vz)), q = .5 * W.rho * air * air;
      const w = W.rho < .001 ? 0 : clamp(Math.sqrt(q) * .012, 0, .34) * (.88 + .12 * Math.sin(now * .9) * Math.sin(now * .37 + 1)); S(A.wind.gain, w, .15); S(A.wf.frequency, Math.min(M.cut, 200 + air * 17), .15);
    },
    // strength 0..1 (about impact speed / 12 m/s)
    hit(strength = .5) { if (!A) return; const t = A.c.currentTime; if (t - lastHit < .05) return; lastHit = t; const k = clamp(fin(strength, .5), .05, 1); thump(.2 + k * .55, 380 + k * 1500, .2 + k * .5); drop(.15 + k * .5, 120, 34, .22 + k * .22); if (k > .5) [0, 90, 210].forEach(ms => setTimeout(() => thump(k * .22, 1500 + ms * 5, .12, 'bandpass'), 60 + ms)); },
    // metal or bodywork dragged along something, 0..1, called every frame; how: 'metal' or 'soft'
    scrape(k = 0, how = 'metal') { if (!A) return; if (!A.rub) { if (!(k > 0)) return; A.rub = A.gain(0, A.game); A.rubF = A.filt('bandpass', 2400, 1.1, A.rub); A.noise(A.rubF); } S(A.rub.gain, clamp(fin(k), 0, 1) * .3, .04); S(A.rubF.frequency, (how === 'metal' ? 2300 : 700) * (.7 + .5 * clamp(k, 0, 1)), .05); },
    beep(kind) { if (A && !muted) (TUNES[kind] || TUNES.click)(); }
  };
  return api;
}; }
