// World numbers and the pure (Node-safe) ground, rock and surface lookups. Rendering is in terrain.js.
{ globalThis.G ??= {};
const Ru = 8.314462618, gas = (P, M, T, gamma, B = 0) => ({ rho: P * M / ((1 + B * P / (Ru * T)) * Ru * T), a: Math.sqrt(gamma * Ru * T / M) });   // B: second virial coefficient, m3/mol, for cold dense gas
const earthAir = gas(100200, .0289652, 303.15, 1.4), titanAir = gas(146700, .9435 * .0280134 + .0565 * .0160425, 93.65, 1.4, -193e-6), marsAir = gas(682, .04349, 223, 1.33), proxAir = gas(100000, .0280134, 243, 1.4);
const N = 1536, S = 2, HALF = N * S / 2;

// data: how the height files are packed. hard/deep: tyre numbers on firm ground and in deep sand. rock: solid rock layer (cell size m, chance, radius range m, size law).
G.WORLDS = {
  mars: { id: 'mars', name: 'Mars', place: 'Jezero Crater', measured: true, drone: true,
    blurb: 'The edge of the old river delta that the Perseverance rover explored. Thin air, about 38% of Earth gravity, rock shelves with sand between them.',
    g: 3.716, rho: marsAir.rho, a: marsAir.a, tempC: -50, wind: 3, sun: { az: 255, el: 36 }, palette: { ink: '#2a1610', accent: '#e08a4e' },
    ground: { mu: .6, roll: .07, soft: .4 }, hard: [.72, .035], deep: [.5, .15], rock: { cell: 30, p: .5, min: .25, max: 1.1, k: 1.5 },
    data: { y0: -2550, base: -2582.8, step: 0.005, nf: 320, sf: 48, fbase: -2700, fstep: .02, R: 3389500 },
    sources: [
      { label: 'Height: USGS Jezero Crater HiRISE elevation mosaic, 1 m, resampled to 2 m', url: 'https://doi.org/10.5066/P9REJ9JN' },
      { label: 'Ground photo: USGS Jezero Crater HiRISE image mosaic, 25 cm, resampled to 75 cm', url: 'https://doi.org/10.5066/P9QJDP48' },
      { label: 'Gravity (worked out for this latitude and height) and air: NASA Mars fact sheet', url: 'https://nssdc.gsfc.nasa.gov/planetary/factsheet/marsfact.html' }],
    estimates: ['Air density is worked out for 6.8 hPa and -50 °C. It changes with season and time of day.', 'Tyre grip, rolling drag and softness are estimates. They follow the brightness and texture of the ground photo.', 'Rocks are placed at random with a natural mix of sizes. They are not mapped rocks.', 'Colour comes from a grey photo tinted to match rover pictures.', 'How far you can see and how dark it gets in dust and storms are estimates. They change the view only, not the driving.'] },
  moon: { id: 'moon', name: 'Moon', place: 'Taurus-Littrow valley', measured: true, drone: false,
    blurb: 'The Apollo 17 landing site. No air, one sixth of Earth gravity, a valley floor full of craters between mountains about 2 km high.',
    g: 1.627, rho: 0, a: 0, tempC: 35, wind: 0, sun: { az: 98, el: 24 }, palette: { ink: '#15161a', accent: '#c9ced6' },
    ground: { mu: .6, roll: .09, soft: .55 }, hard: [.68, .05], deep: [.52, .15], rock: { cell: 32, p: .42, min: .25, max: 1.7, k: 1.7 },
    data: { y0: -2628, base: -2725.6, step: 0.004, nf: 512, sf: 60, fbase: -3050, fstep: .05, R: 1737400 },
    sources: [
      { label: 'Height nearby: LROC NAC elevation model, Apollo 17, 2 m (NASA, GSFC, Arizona State University)', url: 'https://data.lroc.im-ldi.com/lroc/view_rdr_product/NAC_DTM_APOLLO17_2M' },
      { label: 'Ground photo nearby: LROC NAC image mosaic, 1.2 m (NASA, GSFC, Arizona State University)', url: 'https://data.lroc.im-ldi.com/lroc/view_rdr_product/NAC_DTM_APOLLO17_MOSAIC_120CM' },
      { label: 'Height far away: SLDEM2015, 59 m (LRO LOLA and Kaguya teams)', url: 'https://imbrium.mit.edu/DATA/SLDEM2015/' },
      { label: 'Ground photo far away: LROC WAC global mosaic, 100 m, from USGS (NASA, GSFC, Arizona State University)', url: 'https://astrogeology.usgs.gov/search/map/moon_lro_lroc_wac_global_morphology_mosaic_100m' },
      { label: 'Gravity 1.627 m/s2, measured at this landing site by the Apollo 17 traverse gravimeter', url: 'https://data.nasa.gov/dataset/apollo-17-traverse-gravimeter-data-v1-0' }],
    estimates: ['Tyre grip, rolling drag and softness are estimates.', 'Rocks are placed at random with a natural mix of sizes. They are not mapped rocks.', 'Stars are drawn brighter than a camera or a visor would show them in sunlight.', 'Surface temperature is worked out from the height of the sun.', 'The sunlight already in the photos was divided out, so brightness differences on steep slopes are approximate.'] },
  earth: { id: 'earth', name: 'Earth', place: 'Imperial Sand Dunes, California', measured: true, drone: true,
    blurb: 'The Algodones dune field near Glamis, a real off-road riding area. Steep sand ridges up to 70 m high, with flat firm ground between them.',
    g: 9.795, rho: earthAir.rho, a: earthAir.a, tempC: 30, wind: 3.5, sun: { az: 248, el: 30 }, palette: { ink: '#2b2115', accent: '#e2b566' },
    ground: { mu: .58, roll: .11, soft: .7 }, hard: [.8, .03], deep: [.52, .16], rock: null,
    data: { y0: 85, base: 73.1, step: 0.004, nf: 512, sf: 60, fbase: -20, fstep: .02, R: 6371000 },
    sources: [
      { label: 'Height: USGS 3D Elevation Program, 1 m lidar (CA SaltonSea EarthMRI 2021), resampled to 2 m', url: 'https://www.usgs.gov/3d-elevation-program' },
      { label: 'Ground photo: USDA National Agriculture Imagery Program, 30 May 2022, resampled to 1 m', url: 'https://naip-usdaonline.hub.arcgis.com/' }],
    estimates: ['Air density is worked out for 1002 hPa and 30 °C.', 'Tyre grip, rolling drag and softness are estimates. They follow the shape and colour of the ground.', 'Shrubs stand where dark plants show in the photo. Their height and shape are estimates.', 'The photo colours are warmed up to remove haze.', 'How far you can see in blowing dust is an estimate. It changes the view only, not the driving.'] },
  titan: { id: 'titan', name: 'Titan', place: 'Equatorial dunes (made-up ground)', measured: false, drone: true,
    blurb: 'Saturn’s largest moon. Air denser than ours, one seventh of Earth gravity, long dark dunes and flat ground with pebbles of water ice.',
    g: 1.354, rho: titanAir.rho, a: 194, tempC: -179.5, wind: .4, sun: { az: 235, el: 42 }, palette: { ink: '#2a1a08', accent: '#e59a35' },
    ground: { mu: .55, roll: .1, soft: .6 }, hard: [.62, .045], deep: [.5, .15], rock: { cell: 34, p: .4, min: .25, max: .7, k: 2.2 },
    data: { y0: 0, base: -4.7, step: 0.004, nf: 512, sf: 60, fbase: -20, fstep: .005, R: 2574700 },
    sources: [
      { label: 'Pressure 1467 hPa and temperature 93.65 K at the surface: Huygens probe, Fulchignoni and others 2005', url: 'https://sci.esa.int/web/cassini-huygens/-/55210-fulchignoni-et-al-2005' },
      { label: 'Dunes on average 1.3 km wide and 2.7 km apart: Savage and others 2014', url: 'https://pirlwww.lpl.arizona.edu/~jani/savage-dunepatternanalysis-icarus14.pdf' },
      { label: 'Dunes about 100 m high, made of dark organic grains: ESA', url: 'https://www.esa.int/Science_Exploration/Space_Science/Cassini-Huygens/The_two_faces_of_Titan_s_dunes' },
      { label: 'Speed of sound 194 m/s near the surface: Huygens acoustic sensor, Rosenberg 2007', url: 'https://oro.open.ac.uk/64846' },
      { label: 'Gravity, worked out from mass and radius: NASA Saturnian satellite fact sheet', url: 'https://nssdc.gsfc.nasa.gov/planetary/factsheet/saturniansatfact.html' }],
    estimates: ['The ground is generated by a program. No public height map is sharp enough to drive on. Only the size and spacing of the large dunes follow published values.', 'Air density is worked out for 94.35% nitrogen and 5.65% methane at the measured pressure and temperature.', 'Smaller dunes, the dry channel, ice mounds and rocks are made up.', 'Tyre grip, rolling drag and softness are estimates.', 'The scene is drawn far brighter than it is. Titan gets about a thousandth of the daylight we get.', 'How thick the haze gets in bad weather is an estimate. It changes the view only, not the driving.'] },
  // Story world. It has no races, so screens that list race worlds should skip worlds with story: true.
  proxima: { id: 'proxima', name: 'Proxima b', place: 'Near the day and night line (made-up ground)', measured: false, drone: true, story: true,
    blurb: 'A planet of the nearest star. One side probably always faces the star. Nobody has seen its surface, so the land and air here are invented.',
    g: 10.05, rho: proxAir.rho, a: proxAir.a, tempC: -30, wind: 5, sun: { az: 262, el: 17 }, palette: { ink: '#1d1512', accent: '#e8824a' },
    ground: { mu: .62, roll: .06, soft: .35 }, hard: [.78, .03], deep: [.52, .14], rock: { cell: 27, p: .5, min: .25, max: 1.6, k: 1.5 },
    data: { y0: 0, base: -86.8, step: 0.004, nf: 512, sf: 60, fbase: -600, fstep: .06, R: 6460000 },
    sources: [
      { label: 'Minimum mass, orbit, starlight and star temperature: Suarez Mascareno and others 2025', url: 'https://arxiv.org/abs/2507.21751' }],
    estimates: ['The ground is fiction. No telescope can see the surface.', 'The air is fiction. We assume nitrogen at 1000 hPa and -30 °C. Nobody knows if the planet has air.', 'Gravity is worked out for a rocky planet of 1.055 Earth masses. The radius has not been measured.', 'The star is drawn 1.55 degrees wide, about three times the width of our Sun, from the published star size and orbit.', 'One side always facing the star is expected but has not been observed.', 'Daylight is drawn brighter than it would be. Visible light there is roughly 2% of ours.', 'Flares on this star are real. How bright one looks here, and how slowly it builds, are estimates made for comfort. Dust is invented.', 'Tyre grip, rolling drag, softness and rocks are estimates.'] }
};

// ---------- PNG reading without a canvas: exact bytes in every browser, and the same code works in Node ----------
G.unpng = async buf => {
  const b = new Uint8Array(buf), v = new DataView(b.buffer, b.byteOffset, b.length), parts = []; let p = 8, w = 0, h = 0, ch = 3;
  while (p < b.length) { const n = v.getUint32(p), t = String.fromCharCode(...b.subarray(p + 4, p + 8)), d = b.subarray(p + 8, p + 8 + n);
    if (t === 'IHDR') { w = v.getUint32(p + 8); h = v.getUint32(p + 12); if (d[8] !== 8 || d[12]) throw Error('png: only 8-bit, not interlaced'); ch = { 0: 1, 2: 3, 4: 2, 6: 4 }[d[9]]; if (!ch) throw Error('png: colour type ' + d[9]); }
    else if (t === 'IDAT') parts.push(d); else if (t === 'IEND') break; p += n + 12; }
  const raw = new Uint8Array(await new Response(new Blob(parts).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer()), L = w * ch, o = new Uint8Array(L * h), data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) { const f = raw[y * (L + 1)], s = y * (L + 1) + 1, q = y * L;
    for (let x = 0; x < L; x++) { const A = x >= ch ? o[q + x - ch] : 0, B = y ? o[q + x - L] : 0, r = raw[s + x]; let e = 0;
      if (f === 1) e = A; else if (f === 2) e = B; else if (f === 3) e = A + B >> 1; else if (f === 4) { const C = x >= ch && y ? o[q + x - L - ch] : 0, a = Math.abs(B - C), c = Math.abs(A - C), d = Math.abs(A + B - 2 * C); e = a <= c && a <= d ? A : c <= d ? B : C; }
      o[q + x] = r + e; } }
  for (let i = 0, n = w * h; i < n; i++) { const k = i * ch; data[i * 4] = o[k]; data[i * 4 + 1] = ch > 2 ? o[k + 1] : o[k]; data[i * 4 + 2] = ch > 2 ? o[k + 2] : o[k]; data[i * 4 + 3] = ch === 4 ? o[k + 3] : 255; }
  return { width: w, height: h, data };
};
const fetchPng = async path => { const r = await fetch(path); if (!r.ok) throw Error(path + ' ' + r.status); return G.unpng(await r.arrayBuffer()); };

const hash = (a, b, k) => { let n = Math.imul(a, 374761393) + Math.imul(b, 668265263) + Math.imul(k, 2147483629); n = Math.imul(n ^ n >>> 13, 1274126177); return ((n ^ n >>> 16) >>> 0) / 4294967296; };
G.hash3 = hash;

G.worldData = async (id, readPng = fetchPng) => {
  const W = G.WORLDS[id]; if (!W) throw Error('unknown world ' + id); const D = W.data, NF = D.nf, SF = D.sf;
  if (W.build) { const b = W.build(); return W.finish(lookups(W, id, b.H, b.HF, b.soft, new Map(), 0, b)); }                // a world made in code (circuit.js, europa.js)
  const [near, far] = await Promise.all([readPng(`data/${id}/height.png`), readPng(`data/${id}/height-far.png`)]);
  if (near.width !== N || far.width !== NF) throw Error(id + ': unexpected height map size');
  const H = new Float32Array(N * N), HF = new Float32Array(NF * NF), soft = new Uint8Array(N * N), d = near.data, f = far.data, plants = new Map(); let nPlants = 0;
  for (let i = 0; i < H.length; i++) { const k = i * 4, b = d[k + 2]; H[i] = D.base - D.y0 + (d[k] * 256 + d[k + 1]) * D.step; soft[i] = (b >> 4) * 17;
    const v = b & 15; if (v) { const x = (i % N - N / 2 + .5) * S + hash(i, 1, 7) * 2 - 1, z = ((i / N | 0) - N / 2 + .5) * S + hash(i, 2, 7) * 2 - 1, R = v * .15, key = (x + 4096 >> 5) * 1024 + (z + 4096 >> 5);
      if (!plants.has(key)) plants.set(key, []); plants.get(key).push({ x, z, r: Math.max(.25, R * .45), h: R * (1 + .5 * hash(i, 3, 7)), wide: R, kind: 'shrub', seed: i }); nPlants++; } }
  // Undo rounding: move each height towards its neighbours' average, never more than half a step from the stored value. Stops 4 mm stairs from shaking the wheels.
  { const Q = H.slice(), lim = D.step * .5; for (let n = 0; n < 3; n++) { const A = H.slice(); for (let j = 1; j < N - 1; j++) for (let i = 1, k = j * N + 1; i < N - 1; i++, k++) { const m = (A[k - 1] + A[k + 1] + A[k - N] + A[k + N]) * .2 + A[k] * .2 - Q[k]; H[k] = Q[k] + (m > lim ? lim : m < -lim ? -lim : m); } } }
  for (let i = 0; i < HF.length; i++) HF[i] = D.fbase - D.y0 + (f[i * 4] * 256 + f[i * 4 + 1]) * D.fstep;
  return lookups(W, id, H, HF, soft, plants, nPlants);
};
function lookups(W, id, H, HF, soft, plants, nPlants, extra) {
  const D = W.data, NF = D.nf, SF = D.sf;
  const nearH = (x, z) => {                                     // same triangles as the mesh
    let i = Math.min(N - 1.001, Math.max(0, x / S + N / 2 - .5)), j = Math.min(N - 1.001, Math.max(0, z / S + N / 2 - .5));
    const a = i | 0, b = j | 0; i -= a; j -= b; const k = b * N + a, h00 = H[k], h10 = H[k + 1], h01 = H[k + N], h11 = H[k + N + 1];
    return i + j < 1 ? h00 + i * (h10 - h00) + j * (h01 - h00) : h11 + (1 - i) * (h01 - h11) + (1 - j) * (h10 - h11);
  };
  const farH = (x, z) => {
    let i = Math.min(NF - 1.001, Math.max(0, x / SF + NF / 2 - .5)), j = Math.min(NF - 1.001, Math.max(0, z / SF + NF / 2 - .5)); const a = i | 0, b = j | 0; i -= a; j -= b; const k = b * NF + a;
    return (HF[k] * (1 - i) + HF[k + 1] * i) * (1 - j) + (HF[k + NF] * (1 - i) + HF[k + NF + 1] * i) * j;
  };
  const ground = (x, z) => { const e = Math.max(Math.abs(x), Math.abs(z)); if (e <= HALF) return nearH(x, z);   // outside the sharp map: slide over to the coarse one
    const t = Math.min(1, (e - HALF) / 350), k = t * t * (3 - 2 * t); return nearH(x, z) * (1 - k) + farH(x, z) * k; };
  const normal = (x, z) => { const e = 1, a = (ground(x - e, z) - ground(x + e, z)) / (2 * e), c = (ground(x, z - e) - ground(x, z + e)) / (2 * e), m = 1 / Math.hypot(a, 1, c); return [a * m, m, c * m]; };
  const softAt = (x, z) => { let i = Math.min(N - 1.001, Math.max(0, x / S + N / 2 - .5)), j = Math.min(N - 1.001, Math.max(0, z / S + N / 2 - .5)); const a = i | 0, b = j | 0; i -= a; j -= b; const k = b * N + a;
    return ((soft[k] * (1 - i) + soft[k + 1] * i) * (1 - j) + (soft[k + N] * (1 - i) + soft[k + N + 1] * i) * j) / 255; };
  const surface = (x, z) => { const s = softAt(x, z); return { mu: W.hard[0] + (W.deep[0] - W.hard[0]) * s, roll: W.hard[1] + (W.deep[1] - W.hard[1]) * s, soft: s }; };

  const K = W.rock, cache = new Map();
  const cellRock = (i, j) => { const key = i * 4096 + j; let c = cache.get(key); if (c !== undefined) return c; c = null;
    const x = (i + hash(i, j, 12)) * K.cell, z = (j + hash(i, j, 13)) * K.cell;
    if (Math.max(Math.abs(x), Math.abs(z)) < HALF - 4) {
      const group = hash(Math.floor(i / 4), Math.floor(j / 4), 14), s = softAt(x, z);             // rocks come in groups, and rarely in deep sand
      if (hash(i, j, 11) < K.p * (.35 + 1.3 * group) * (id === 'moon' ? 1 : Math.max(0, 1.25 - 1.5 * s))) { const u = hash(i, j, 15), r = Math.min(K.max, K.min / Math.pow(1 - u * .97, 1 / K.k)); c = { x, z, r, h: r * (.55 + .5 * hash(i, j, 16)), kind: 'rock', seed: key }; }
    }
    cache.set(key, c); return c; };
  const rocks = (x, z, r) => { const out = [], hit = o => { if (o && Math.hypot(o.x - x, o.z - z) <= r + o.r) out.push(o); };
    if (K) { const m = r + K.max; for (let j = Math.floor((z - m) / K.cell); j <= Math.floor((z + m) / K.cell); j++) for (let i = Math.floor((x - m) / K.cell); i <= Math.floor((x + m) / K.cell); i++) hit(cellRock(i, j)); }
    if (nPlants) for (let a = x - r - 1 + 4096 >> 5; a <= x + r + 1 + 4096 >> 5; a++) for (let b = z - r - 1 + 4096 >> 5; b <= z + r + 1 + 4096 >> 5; b++) { const l = plants.get(a * 1024 + b); if (l) l.forEach(hit); }
    return out; };
  return { id, ground, normal, surface, rocks, HALF, y0: D.y0, H, HF, N, S, NF, SF, soft, softAt, plants: nPlants, extra };
}
}
