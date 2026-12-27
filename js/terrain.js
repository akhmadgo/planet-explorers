// Draws a world: ground with level of detail, baked normals and long shadows, sky and haze from one function, rocks, shrubs, dents.
{ globalThis.G ??= {};
// How each world is lit and coloured. Colours are linear light. sky: [horizon, overhead, tight glow, glow power, wide glow, glow power].
const LOOK = {
  mars: { exp: 1.12, sun: [0xffe3c2, 3.4], hemi: [0xe2b78f, 0x8a5233, 2.3], env: 1, shade: 0, pen: 1.2, shadow: 1, ao: .35, disc: .99998, discC: [9, 8.6, 8],
    sky: [[.584, .323, .156], [.254, .130, .067], [.231, .253, .286], 24, [.105, .084, .063], 5], lo: .02, hi: .75, floor: 0x8a4c2a,
    soil: 'vec3 k=mix(vec3(.085,.040,.022),vec3(.62,.345,.185),pow(clamp(a,0.,1.),1.15));', gray: true, contrast: 1.05, aAmp: .55, bAmp: .5, aB: .05, bB: .12, grit: 1,
    rock: [.36, .20, .125], gravel: 4, small: { size: 1, sand: .55, cap: 1500 } },
  moon: { exp: 1.3, sun: [0xfff6ea, 5.2], hemi: [0x05060a, 0x3a3936, .55], env: .5, shade: 0, pen: .35, shadow: 1, ao: .2, disc: .999989, discC: [60, 58, 54],
    sky: null, floor: 0x3a3835, soil: 'vec3 k=vec3(.300,.290,.272)*(.08+a*1.08);', gray: true, contrast: 1, aAmp: .75, bAmp: .5, aB: .10, bB: .06, grit: .2,
    rock: [.21, .204, .193], gravel: 3, small: { size: .9, sand: 0, cap: 1300 } },
  earth: { exp: .92, sun: [0xffe9cc, 4.3], hemi: [0xb4c6de, 0xb99868, 1.5], env: .9, shade: 0, pen: .7, shadow: .95, ao: .45, disc: .99998, discC: [30, 28, 24],
    sky: [[.55, .73, .94], [.060, .19, .56], [.55, .48, .36], 60, [.30, .23, .13], 5], lo: -.02, hi: .62, floor: 0xb99763,
    soil: '', contrast: 1, aAmp: .40, bAmp: .25, aB: .05, bB: .06, grit: .6, rock: [.30, .25, .19], gravel: 2, small: { size: .55, sand: 1.6, cap: 900 } },
  titan: { exp: 1.25, sun: [0xffcf96, 1.3], hemi: [0xe0ac68, 0x5a4028, 2.5], env: 1, shade: .15, pen: 9, shadow: .5, ao: .95, disc: 2, discC: [0, 0, 0],
    sky: [[.46, .235, .068], [.36, .172, .044], [0, 0, 0], 10, [.22, .125, .036], 3], lo: .0, hi: .8, haze: 1.5, floor: 0x5a3a18,
    soil: '', contrast: 1, aAmp: .45, bAmp: 1, aB: .05, bB: .34, grit: .6, rock: [.34, .27, .185], gravel: 4, small: { size: .8, sand: 1.1, cap: 1400 }, round: 1 },
  proxima: { exp: 1.45, sun: [0xffbe88, 5.6], hemi: [0xa79c9a, 0x6a5040, 2.6], env: .9, shade: 0, pen: 1.6, shadow: .95, ao: .45, disc: .9999085, discC: [11, 6.2, 2.9],
    sky: [[.36, .205, .125], [.045, .056, .085], [.65, .31, .12], 90, [.33, .15, .06], 4], lo: -.03, hi: .55, floor: 0x54402f,
    soil: '', contrast: 1, aAmp: .35, bAmp: .55, aB: .05, bB: .14, grit: 1.1, rock: [.105, .088, .080], gravel: 4, small: { size: 1.1, sand: .8, cap: 1500 } }
};
const DUST = { mars: [.40, .195, .085], earth: [.50, .37, .22], titan: [.27, .125, .030], proxima: [.25, .125, .066] };
// The same film curve the renderer uses, so three's own fog on vehicles and buildings lands on the colour of the hazy horizon.
const film = (c, exp) => { const [r, g, b] = c.map(v => v * exp / .6), f = v => (v * (v + .0245786) - .000090537) / (v * (.983729 * v + .432951) + .238081), a = f(.59719 * r + .35458 * g + .04823 * b), d = f(.076 * r + .90834 * g + .01566 * b), e = f(.0284 * r + .13383 * g + .83777 * b); return [1.60475 * a - .53108 * d - .07367 * e, -.10208 * a + 1.10813 * d - .00605 * e, -.00327 * a - .07276 * d + 1.07602 * e].map(v => Math.min(1, Math.max(0, v))); };
const glv = v => `vec3(${v.map(n => n.toFixed(5)).join()})`, tick = () => new Promise(r => setTimeout(r));

// Normals (r = x, g = z), softness and how much sun reaches each point, from a height grid. Shadows are swept away from the sun one row at a time.
function bake(H, N, S, sun, el, pen, soft) {
  const o = new Uint8Array(N * N * 4), xm = Math.abs(sun[0]) >= Math.abs(sun[2]), maj = xm ? sun[0] : sun[2], min = xm ? sun[2] : sun[0], m = min / Math.abs(maj), drop = S * Math.hypot(1, m) * Math.tan(el);
  const sh = new Float32Array(N), nx = new Float32Array(N), I = xm ? 1 : N, J = xm ? N : 1;
  for (let s = 0; s < N; s++) { const i = maj < 0 ? s : N - 1 - s;
    for (let j = 0; j < N; j++) { const q = Math.min(N - 1.01, Math.max(0, j + m)), a = q | 0, prev = s ? sh[a] + (q - a) * (sh[a + 1] - sh[a]) - drop : -1e9, k = i * I + j * J, h = H[k]; nx[j] = Math.max(h, prev); o[k * 4 + 3] = 255 * (1 - Math.min(1, Math.max(0, (prev - h) / pen))); }
    sh.set(nx); }
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const k = j * N + i, a = i > 0 ? 1 : 0, b = i < N - 1 ? 1 : 0, c = j > 0 ? N : 0, d = j < N - 1 ? N : 0, gx = (H[k + b] - H[k - a]) / ((a + b) * S), gz = (H[k + d] - H[k - c]) / ((c + d) / N * S), u = 1 / Math.hypot(gx, 1, gz);
    o[k * 4] = 127.5 - gx * u * 127.5; o[k * 4 + 1] = 127.5 - gz * u * 127.5; o[k * 4 + 2] = soft ? soft[k] : 128; }
  return o;
}
// 0 = open or raised ground, 255 = hollow: used to dim sky light in dips.
function hollow(H, N, R, scale) { const t = new Float32Array(N * N), u = new Float32Array(N * N), o = new Uint8Array(N * N), n = 2 * R + 1;
  const run = (src, dst, A, B) => { for (let b = 0; b < N; b++) { let s = 0; const at = a => src[Math.min(N - 1, Math.max(0, a)) * A + b * B]; for (let a = -R; a <= R; a++) s += at(a); for (let a = 0; a < N; a++) { dst[a * A + b * B] = s / n; s += at(a + R + 1) - at(a - R); } } };
  run(H, t, 1, N); run(t, u, N, 1); for (let i = 0; i < o.length; i++) o[i] = Math.min(255, Math.max(0, (u[i] - H[i]) * scale * 255)); return o; }

// ---------- tiling detail, made once ----------
function patterns() { const n = 512, rnd = G.rng(11), wrap = (x, y) => (y & n - 1) * n + (x & n - 1);
  const noise = fs => { const h = new Float32Array(n * n); for (const [f, a] of fs) { const g = Array.from({ length: f * f }, rnd);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { let u = x * f / n, v = y * f / n; const i = u | 0, j = v | 0; u -= i; v -= j; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); const p = (a, b) => g[(b % f) * f + a % f]; h[y * n + x] += a * ((p(i, j) * (1 - u) + p(i + 1, j) * u) * (1 - v) + (p(i, j + 1) * (1 - u) + p(i + 1, j + 1) * u) * v - .5); } } return h; };
  const pack = (h, k, bright) => { const d = new Uint8Array(n * n * 4), c = v => Math.max(0, Math.min(255, v)); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const i = (y * n + x) * 4; d[i] = c(128 - (h[wrap(x + 1, y)] - h[wrap(x - 1, y)]) * k); d[i + 1] = c(128 - (h[wrap(x, y + 1)] - h[wrap(x, y - 1)]) * k); d[i + 2] = c(128 + 127 * bright(h[y * n + x], y * n + x)); d[i + 3] = 255; } return d; };
  const soil = noise([[8, .5], [16, .35], [32, .3], [64, .26], [128, .22], [256, .14]]);
  const w1 = noise([[3, 1], [6, .5], [13, .25]]), w2 = noise([[4, 1], [9, .5]]), rip = new Float32Array(n * n);      // wind ripples, 16 to a tile
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const i = y * n + x; let p = x / n * 16 + w1[i] * 1.5 + .35 * w2[i]; p -= Math.floor(p); rip[i] = (p < .68 ? Math.sin(p / .68 * Math.PI / 2) ** 1.3 : Math.cos((p - .68) / .32 * Math.PI / 2)) * (.75 + .5 * w2[i]) + soil[i] * .12; }
  const bumps = (count, rmin, rmax, k, f) => { const h = new Float32Array(n * n); for (let c = 0; c < count; c++) { const u = rnd(), r = Math.min(rmax, rmin / Math.pow(1 - u * .999, 1 / k)), X = rnd() * n, Y = rnd() * n, e = .8 + .4 * rnd(), a = rnd() * 3.14, ca = Math.cos(a), sa = Math.sin(a), R = Math.ceil(r * 2.4);
    for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) { const fx = x - (X % 1), fy = y - (Y % 1), d = Math.hypot((fx * ca + fy * sa) * e, (fy * ca - fx * sa) / e) / r; if (d < 2.4) f(h, wrap((X | 0) + x, (Y | 0) + y), d, r); } } return h; };
  const crat = bumps(2600, 2.2, 62, 1.9, (h, i, d, r) => { h[i] = h[i] * (d < 1 ? .55 + .45 * d * d : 1) + r * (d < 1 ? -.30 * (1 - d * d) + .07 * d * d * d * d : .07 * Math.exp(-(d - 1) * 4)); });
  for (let i = 0; i < crat.length; i++) crat[i] += soil[i] * 2.2;
  const tone = new Float32Array(n * n), peb = bumps(900, 1.9, 19, 1.75, (h, i, d, r) => { const v = r * Math.sqrt(Math.max(0, 1 - d * d)) * .9; if (d < 1 && v > h[i]) { h[i] = v; tone[i] = Math.sin(r * 971) * .5; } else if (d < 1.35 && !h[i]) tone[i] = Math.min(tone[i], -.55 * (1.35 - d) / .35); }), pebN = peb.slice(); for (let i = 0; i < pebN.length; i++) pebN[i] += soil[i] * 1.6;
  return { soil: pack(soil, 170, v => v * 1.18), ripple: pack(rip, 230, v => v - .62), crater: pack(crat, 34, v => v * .05), pebble: pack(pebN, 52, (v, i) => peb[i] > 0 ? .30 + tone[i] * .8 : tone[i]) };
}

function rockGeo(T, seed, detail, round) {                       // a boulder: a ball cut by random planes, or a water-worn cobble
  const g = new T.IcosahedronGeometry(1, detail), p = g.attributes.position, r = G.rng(seed * 97 + 5), P = Array.from({ length: round ? 0 : 13 }, () => { const u = r() * 2 - 1, a = r() * 6.283, s = Math.sqrt(1 - u * u); return [s * Math.cos(a), u, s * Math.sin(a), .62 + .3 * r()]; }), f = [r() * 6, r() * 6, r() * 6];
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i); let d = 1.02; for (const q of P) { const c = x * q[0] + y * q[1] + z * q[2]; if (c > .01) d = Math.min(d, q[3] / c); }
    d *= 1 + (round ? .10 : .045) * Math.sin(x * 3.1 + f[0]) * Math.cos(y * 2.7 + f[1]) + (round ? .02 : .05) * Math.sin(z * 6.3 + f[2] + x * 4); p.setXYZ(i, x * d, y * d, z * d); }
  g.computeVertexNormals(); if (round) { const v = new T.Vector3(); for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).normalize(); g.attributes.normal.setXYZ(i, v.x, v.y, v.z); } }
  g.computeBoundingBox(); const b = g.boundingBox; g.scale(1 / Math.max(b.max.x, -b.min.x), 1 / b.max.y, 1 / Math.max(b.max.z, -b.min.z)); return g;
}
function shrubTex(T) { const c = document.createElement('canvas'); c.width = 128; c.height = 256; const x = c.getContext('2d'), r = G.rng(4);      // one leafy branch
  const leaf = (X, Y) => { const q = 118 + r() * 60; x.fillStyle = `rgb(${q},${q * (1 - .04 * r())},${q * (.52 + .14 * r())})`; x.beginPath(); x.ellipse(X, Y, 2.7, 1.4, r() * 3.1, 0, 7); x.fill(); };
  const twig = (X, Y, a, L, w) => { const n = Math.ceil(L / 6); for (let i = 0; i < n; i++) { a += (r() - .5) * .22; const X2 = X + Math.cos(a) * 6, Y2 = Y + Math.sin(a) * 6; if (X2 < 8 || X2 > 120 || Y2 < 10) return; x.strokeStyle = `rgb(${122 + r() * 25},${106 + r() * 20},${84 + r() * 14})`; x.lineWidth = w; x.beginPath(); x.moveTo(X, Y); x.lineTo(X2, Y2); x.stroke(); X = X2; Y = Y2; w *= .96;
      if (L > 60 ? i > 4 && r() < .62 : false) twig(X, Y, a + (r() < .5 ? -1 : 1) * (.45 + .5 * r()), 22 + r() * 34, w * .6); if (L <= 60 || i > n * .45) for (let k = 0; k < 2; k++) if (r() < .72) leaf(Math.min(121, Math.max(7, X + (r() - .5) * 11)), Math.max(7, Y + (r() - .5) * 11)); } };
  twig(64, 255, -Math.PI / 2, 236, 3.2); twig(62, 250, -1.85, 150, 2.4); twig(66, 250, -1.28, 150, 2.4); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4; return t; }
function shrubGeo(T) { const p = [], n = [], u = [], ix = [], r = G.rng(8), N = 24;                                    // branches fanning out from the root into a dome
  for (let k = 0; k < N; k++) { const a = k * 2.399, t = Math.pow((k + .5) / N, .6) * 1.22, L = .82 + .3 * r(), w = .27 + .1 * r(), ca = Math.cos(a), sa = Math.sin(a), st = Math.sin(t), ct = Math.cos(t), tw = r() * 3, sx = -sa * Math.cos(tw) + ca * ct * Math.sin(tw), sy = -st * Math.sin(tw), sz = ca * Math.cos(tw) + sa * ct * Math.sin(tw), b = p.length / 3;
    for (const [i, j] of [[-1, 0], [1, 0], [-1, 1], [1, 1]]) { p.push(ca * st * L * j + sx * w * i, ct * L * j + sy * w * i, sa * st * L * j + sz * w * i); n.push(ca * st * (.3 + j), .35 + ct * j, sa * st * (.3 + j)); u.push(i * .5 + .5, j); } ix.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(n, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(u, 2)); g.setIndex(ix); return g; }

G.makeWorld = async (id, { renderer: R, onProgress = () => {} }) => {
  const T = G.THREE, W = G.WORLDS[id], L = W.look || LOOK[id], K = W.make, junk = [], own = o => (junk.push(o), o);
  // ---------- load ----------
  const got = {}, size = {}, est = { 'height.png': 2.5e6, 'height-far.png': 4e5, 'ground.jpg': 2e6, 'ground-far.jpg': 2.5e5 };
  const grab = async path => { const k = path.split('/').pop(), r = await fetch(path); if (!r.ok) throw Error(path + ' ' + r.status); size[k] = +r.headers.get('content-length') || est[k]; got[k] = 0; const rd = r.body.getReader(), parts = [];
    for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got[k] += value.length; let a = 0, b = 0; for (const n in est) { const z = size[n] || est[n]; a += Math.min(got[n] || 0, z); b += z; } onProgress(.8 * a / b); } return new Blob(parts); };
  const made = K && K.pictures(), jpg = async f => createImageBitmap(await grab(`data/${id}/${f}`), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const [data, iG, iF] = await Promise.all([G.worldData(id, async p => G.unpng(await (await grab(p)).arrayBuffer())), made ? made[0] : jpg('ground.jpg'), made ? made[1] : jpg('ground-far.jpg')]);
  const HD = data.D || data.H, { H, HF, N, S, NF, SF, HALF, ground } = data; onProgress(.84); await tick();

  // ---------- light and sky ----------
  R.shadowMap.enabled = true; R.shadowMap.type = T.PCFSoftShadowMap; R.toneMapping = T.ACESFilmicToneMapping; R.toneMappingExposure = L.exp;
  const scene = new T.Scene(), az = W.sun.az * Math.PI / 180, el = W.sun.el * Math.PI / 180, SUN = new T.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)), REACH = 27;
  const sun = new T.DirectionalLight(L.sun[0], L.sun[1]), hemi = new T.HemisphereLight(...L.hemi); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.intensity = L.shadow;
  Object.assign(sun.shadow.camera, { left: -REACH, right: REACH, top: REACH, bottom: -REACH, near: 1, far: 1300 }); sun.shadow.camera.updateProjectionMatrix(); sun.shadow.bias = -.00006; sun.shadow.normalBias = .03; scene.add(sun, sun.target, hemi);
  const WX = { value: new T.Vector4(0, 1, 0, 1) };     // x dust 0..1, y haze density factor, z flare 0..1, w how much of the sun's disc gets through
  const s = L.sky, SKY = s ? `uniform vec4 wx;vec3 skyCol(vec3 n){float c=max(dot(n,${glv(SUN.toArray())}),0.);vec3 k=mix(${glv(s[0])},${glv(s[1])},smoothstep(${L.lo.toFixed(3)},${L.hi.toFixed(3)},n.y))+(1.-.75*wx.x)*(1.+1.1*wx.z)*(${glv(s[2])}*pow(c,${s[3].toFixed(1)})+${glv(s[4])}*pow(c,${s[5].toFixed(1)}));k=mix(k,${glv(DUST[id] || [0, 0, 0])}*(1.-.30*smoothstep(0.,.9,n.y)+.35*pow(c,3.)),wx.x*.94);return k*(1.+.45*wx.z);}` : 'vec3 skyCol(vec3 n){return vec3(0.);}';
  const FARD = NF * SF / 2, hz = (L.haze || 1) * 2 / (FARD - 1480), HAZE = s ? `{vec3 v=wp-cameraPosition;float q=length(v)*${hz.toFixed(8)}*wx.y;v.y=max(v.y,0.);gl_FragColor.rgb=mix(skyCol(normalize(v)),gl_FragColor.rgb,exp(-q*q));}` : '';
  const sky = new T.Mesh(own(new T.SphereGeometry(1000, 48, 24)), own(new T.ShaderMaterial({ side: T.BackSide, depthWrite: false, fog: false, uniforms: { wx: WX }, vertexShader: 'varying vec3 d;void main(){d=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);gl_Position.z=gl_Position.w*.999999;}',
    fragmentShader: `varying vec3 d;${SKY}void main(){vec3 n=normalize(d);float c=dot(n,${glv(SUN.toArray())});vec3 b0=skyCol(n);vec3 k=b0+${s ? 'wx.w*' : ''}${glv(L.discC)}*smoothstep(${L.disc.toFixed(7)},${(1 - (1 - L.disc) * .72).toFixed(7)},c)${s ? '' : '+vec3(1.,.97,.92)*(.8*pow(max(c,0.),30000.)+.03*pow(max(c,0.),500.))'};gl_FragColor=vec4(k,1.);
     #include <tonemapping_fragment>
     #include <colorspace_fragment>
    }` }))); sky.renderOrder = 9; sky.frustumCulled = false;      // vehicles and houses first, then the near ground (7), the far ground (8) and the sky, so that hidden dots are never coloured. All of the sky lies on the far plane
  { const pm = new T.PMREMGenerator(R), es = new T.Scene(), fl = new T.Mesh(new T.CircleGeometry(900, 32).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ color: L.floor })); fl.position.y = -20; es.add(sky, fl); const rt = own(pm.fromScene(es, 0, 1, 20000)); scene.environment = rt.texture; scene.environmentIntensity = L.env; fl.geometry.dispose(); fl.material.dispose(); pm.dispose(); }
  const dome = new T.Group(); dome.add(sky); scene.add(dome); if (s) scene.fog = new T.FogExp2(0, hz);
  // ---------- weather: only light and air change here, never the physics ----------
  const want = { dust: 0, storm: 0, flare: 0 }, now = { dust: 0, storm: 0, flare: 0 }, calm = !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches, sun0 = sun.color.clone(), hemi0 = hemi.color.clone(), cA = new T.Color();
  function applyWeather() { const d = Math.min(1, now.dust * .55 + now.storm), f = now.flare, mix = (a, b, t) => a + (b - a) * t;
    WX.value.set(d, 1 + now.dust * 2.5 + now.storm * 9, f, (1 - d) ** 3 * (1 + 1.2 * f));
    sun.intensity = L.sun[1] * (1 - .80 * d) * (1 + .9 * f); sun.color.copy(sun0).lerp(cA.setRGB(1, .52, .24), d * .7).lerp(cA.setRGB(1, .93, .90), f * .6); sun.shadow.intensity = L.shadow * (1 - .80 * d);
    hemi.intensity = L.hemi[2] * (1 - .05 * d) * (1 + .35 * f); if (DUST[id]) hemi.color.copy(hemi0).lerp(cA.setRGB(...DUST[id].map(v => v / DUST[id][0] * .8)), d * .6); scene.environmentIntensity = L.env * (1 - .4 * d) * (1 + .3 * f);
    if (s) { const h = [0, 1, 2].map(i => mix(s[0][i], DUST[id][i], d * .94) * (1 + .45 * f)); scene.fog.color.setRGB(...film(h, L.exp)); scene.fog.density = hz * WX.value.y; } }
  function setWeather(w = {}) { for (const k in want) if (w[k] !== undefined) want[k] = k === 'flare' ? (id === 'proxima' ? Math.min(1, Math.max(0, +w[k] || 0)) : 0) : s ? Math.min(1, Math.max(0, +w[k] || 0)) : 0; }
  function stepWeather(dt) { let moved = false; for (const k in want) { const e = want[k] - now[k]; if (!e) continue; moved = true; now[k] = Math.abs(e) < .002 ? want[k] : now[k] + e * (1 - Math.exp(-dt / (k === 'flare' ? calm ? 9 : 3.5 : calm ? 5 : 2.5))); } if (moved) applyWeather(); }   // eased, so nothing can flash
  applyWeather();
  if (!s) {                                                      // airless sky: stars, and Earth where it hangs over this site
    const r = G.rng(1972), n = 2600, p = [], c = []; for (let i = 0; i < n; i++) { let y, a, b; do { y = r() * 2 - 1; a = r() * 6.283; b = Math.abs(y * .48 + Math.sqrt(1 - y * y) * Math.cos(a) * .88); } while (r() > .35 + .65 * Math.exp(-b * 5)); const q = Math.sqrt(1 - y * y), m = .05 + .75 * Math.pow(r(), 7), t = r(); p.push(q * Math.cos(a) * 990, y * 990, q * Math.sin(a) * 990); c.push(m * (.85 + .3 * t), m * .95, m * (1.2 - .35 * t)); }
    const g = own(new T.BufferGeometry()); g.setAttribute('position', new T.Float32BufferAttribute(p, 3)); g.setAttribute('color', new T.Float32BufferAttribute(c, 3)); const st = new T.Points(g, own(new T.PointsMaterial({ size: 1.7 * Math.min(2, R.getPixelRatio()), sizeAttenuation: false, vertexColors: true, depthWrite: false }))); st.renderOrder = 9.1; st.frustumCulled = false; st.onBeforeRender = () => { st.material.size = 1.7 * Math.min(2, devicePixelRatio || 1) * (G.dots?.x ?? 1); }; st.material.onBeforeCompile = c => { c.vertexShader = c.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\ngl_Position.z=gl_Position.w*.999999;'); }; dome.add(st);
    if (K?.sky) K.sky({ T, dome, SUN, own, scene }); else {
    const ea = 239.9 * Math.PI / 180, ee = 53.8 * Math.PI / 180, E = new T.Vector3(Math.sin(ea) * Math.cos(ee), Math.sin(ee), -Math.cos(ea) * Math.cos(ee)), e = new T.Mesh(own(new T.PlaneGeometry(2, 2)), own(new T.ShaderMaterial({ depthWrite: false, uniforms: { sv: { value: new T.Vector3() } }, vertexShader: 'varying vec2 p;void main(){p=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);gl_Position.z=gl_Position.w*.999999;}',
      fragmentShader: `varying vec2 p;uniform vec3 sv;float h(vec3 q){return fract(sin(dot(q,vec3(127.1,311.7,74.7)))*43758.5453);}float ns(vec3 q){vec3 i=floor(q),f=fract(q);f=f*f*(3.-2.*f);return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z);}float fb(vec3 q){return .5*ns(q)+.25*ns(q*2.1)+.125*ns(q*4.3)+.0625*ns(q*8.7);}
       void main(){float r=length(p);if(r>1.)discard;vec3 n=vec3(p,sqrt(1.-r*r));vec3 k=mix(vec3(.012,.045,.16),vec3(.16,.13,.06),smoothstep(.50,.56,fb(n*1.7+4.)));k=mix(k,vec3(.8),smoothstep(.40,.62,fb(n*vec3(2.2,4.4,2.2)+9.+ns(n*3.)*.8)));k=mix(k,vec3(.85),smoothstep(.86,.93,abs(n.y)));float l=max(dot(n,sv),0.);k=k*l*1.7+vec3(.10,.22,.5)*pow(1.-n.z,3.)*l;gl_FragColor=vec4(k,1.);
       #include <tonemapping_fragment>
       #include <colorspace_fragment>
      }` }))); e.position.copy(E).multiplyScalar(980); e.scale.setScalar(980 * Math.tan(.95 * Math.PI / 180)); e.lookAt(0, 0, 0); e.updateMatrixWorld(); e.material.uniforms.sv.value.copy(SUN).applyQuaternion(e.quaternion.clone().invert()); e.renderOrder = 9.2; dome.add(e); } }

  // ---------- textures ----------
  const aniso = Math.min(8, R.capabilities.getMaxAnisotropy()), tex = (t, rep, srgb) => { t.wrapS = t.wrapT = rep ? T.RepeatWrapping : T.ClampToEdgeWrapping; t.minFilter = T.LinearMipmapLinearFilter; t.magFilter = T.LinearFilter; t.generateMipmaps = true; t.anisotropy = aniso; t.flipY = false; if (srgb) t.colorSpace = T.SRGBColorSpace; t.needsUpdate = true; return own(t); };
  const sv = SUN.toArray(), lightMap = bake(H, N, S, sv, el, L.pen, data.soft); const pic = i => made ? new T.DataTexture(i.data, i.w, i.h) : new T.Texture(i), tN = tex(new T.DataTexture(lightMap, N, N)); await tick(); onProgress(.89);
  const tNF = tex(new T.DataTexture(bake(HF, NF, SF, sv, el, 12, null), NF, NF)), tO = tex(new T.DataTexture(hollow(H, N, 9, .22), N, N, T.RedFormat)), tG = tex(pic(iG), false, !L.gray), tF = tex(pic(iF), false, !L.gray); await tick();
  const P = G._pat ||= patterns(), dt = d => tex(new T.DataTexture(d, 512, 512), true), tD = dt(P.soil), tA = dt(id === 'moon' ? P.crater : P.ripple), tB = dt(P.pebble); onProgress(.94); await tick();

  // ---------- ground material ----------
  // kind: 'near' map pieces, 'far' ring, 'dent' overlays, 'own' = for meshes other files draw over the ground (they bring vertex normals)
  const ND = 6, dentU = { value: Array.from({ length: ND }, () => new T.Vector3(0, 0, 0)) }, holeU = { value: new T.Vector4(1, 1, 0, 0) }, airless = !s;
  const SOIL = L.soil ? `vec3 soil(vec3 c){float a=c.r;${L.soil}return k;}` : 'vec3 soil(vec3 c){return c;}';
  const LIGHT = `reflectedLight.directDiffuse*=${L.shade ? `mix(${L.shade.toFixed(2)},1.,lit)` : 'lit'}${airless ? '*moonK' : ''};reflectedLight.indirectDiffuse*=1.-${L.ao.toFixed(2)}*hol;${L.light || ''}`;
  // Moon: Lommel-Seeliger reflection with a bright spot opposite the sun, as real lunar dust has
  const MOONK = L.bright || (airless ? `float m0=max(dot(normal,directionalLights[0].direction),0.),mv=max(dot(normal,normalize(vViewPosition)),0.),cg=dot(normalize(vViewPosition),directionalLights[0].direction),moonK=1.05/(m0+mv+.12)*(.62+.38*cg*cg*step(0.,cg)+.55*exp(-acos(clamp(cg,-1.,1.))*9.));` : '');
  const HOLE = 'if(wp.x>hole.x&&wp.z>hole.y&&wp.x<hole.z&&wp.z<hole.w)discard;';
  function mat(kind) { const m = own(new T.MeshLambertMaterial({ side: T.FrontSide, fog: false })), near = kind !== 'far';
    m.onBeforeCompile = c => { Object.assign(c.uniforms, { wx: WX, tN: { value: near ? tN : tNF }, tG: { value: near ? tG : tF }, tD: { value: tD }, tA: { value: tA }, tB: { value: tB }, tO: { value: tO }, dent: dentU, hole: holeU });
      c.vertexShader = c.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 wp,dn;').replace('#include <begin_vertex>', '#include <begin_vertex>\nwp=(modelMatrix*vec4(position,1.)).xyz;dn=normal;');
      const col = near ? `${kind === 'near' ? `for(int i=0;i<${ND};i++)if(distance(wp.xz,dent[i].xy)<dent[i].z)discard;` : ''}${kind === 'own' ? '' : HOLE}vec2 uv=wp.xz/${(N * S).toFixed(1)}+.5;float dist=distance(wp,cameraPosition);vec3 base=texture2D(tG,uv).rgb;vec4 nt=texture2D(tN,uv);lit=nt.a;hol=texture2D(tO,uv).r;
         vec3 wn;wn.xz=nt.rg*2.-1.;wn.y=sqrt(max(0.,1.-dot(wn.xz,wn.xz)));${kind === 'own' ? 'wn=normalize(dn);' : ''}float steep=smoothstep(.93,.86,wn.y),f1=exp(-dist*.003),f2=exp(-dist*.011),f3=exp(-dist*.06);
         vec3 d1=texture2D(tD,wp.xz*.021).rgb-.5,d2=texture2D(tD,wp.zx*.17+.3).rgb-.5,d3=texture2D(tD,wp.xz*.83).rgb-.5;
         ${airless ? `float wa=1.,wb=.35+.65*smoothstep(-.1,.2,d1.b);mat2 rA=mat2(.8,.6,-.6,.8);vec3 a1=texture2D(tA,rA*wp.xz*.061).rgb-.5,a2=texture2D(tA,wp.xz*.27+.4).rgb-.5,b1=texture2D(tB,wp.xz*.42).rgb-.5;a1.xy=a1.xy*rA;float fa=exp(-dist*.006),fb=exp(-dist*.05);vec2 na=a1.xy*fa+a2.xy*.8*fb;float ba=a1.b*fa+a2.b*fb;b1*=fb;`
          : `float sf=nt.b,wa=smoothstep(.38,.62,sf+d1.b*.35)*(1.-steep),wb=smoothstep(.62,.30,sf+d2.b*.25+d1.b*.2);mat2 rA=mat2(.93,.37,-.37,.93);vec3 a1=texture2D(tA,rA*wp.xz*.39+d1.xy*.10).rgb-.5,a2=texture2D(tA,rA*wp.xz*.071+d1.yx*.2).rgb-.5,b1=texture2D(tB,wp.xz*.62).rgb-.5,b2=texture2D(tB,wp.zx*.17+.5).rgb-.5;a1.xy=a1.xy*rA;a2.xy=a2.xy*rA;float fa=exp(-dist*.028),fb=exp(-dist*.05),f4=exp(-dist*.012);vec2 na=a1.xy*fa+a2.xy*.5*f4;float ba=a1.b*fa+a2.b*.5*f4;b1=b1*fb+b2*.22*f4;`}
         float tone=d1.b*.13*f1+(d2.b*.17*f2+d3.b*.2*f3)*${L.grit.toFixed(2)}+wa*ba*${(L.aB * 2).toFixed(3)}+wb*b1.b*${(L.bB * 2).toFixed(3)};
         ${L.gray ? `base=vec3(base.r*${L.contrast.toFixed(2)}+tone);` : 'base*=1.+tone*1.6;'}${kind === 'dent' ? 'base*=1.-.42*dn.y;' : ''}diffuseColor.rgb=soil(base);${kind === 'dent' ? '' : L.paint || ''}
         wn.xz+=d1.xy*.30*f1+(vec2(d2.y,d2.x)*.55*f2+d3.xy*.7*f3)*${L.grit.toFixed(2)}+na*wa*${(L.aAmp * 1.6).toFixed(3)}+b1.xy*wb*${(L.bAmp * 1.6).toFixed(3)};${kind === 'dent' ? 'wn.xz+=dn.xz*2.;' : ''}`
        : `if(max(abs(wp.x),abs(wp.z))<${(HALF - 2).toFixed(1)})discard;vec2 uv=wp.xz/${(NF * SF).toFixed(1)}+.5;vec4 nt=texture2D(tN,uv);lit=nt.a;hol=0.;vec3 wn;wn.xz=nt.rg*2.-1.;wn.y=sqrt(max(0.,1.-dot(wn.xz,wn.xz)));vec3 d1=texture2D(tD,wp.xz*.0021).rgb-.5,d2=texture2D(tD,wp.zx*.0087).rgb-.5;vec3 base=texture2D(tG,uv).rgb;float tone=d1.b*.10+d2.b*.10;${L.gray ? `base=vec3(base.r*${(L.contrast * .97).toFixed(2)}+tone*.6);` : 'base*=1.+tone;'}diffuseColor.rgb=soil(base);wn.xz+=d1.xy*.16+d2.xy*.2;`;
      c.fragmentShader = c.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 wp,dn;uniform vec4 hole;uniform vec3 dent[${ND}];uniform sampler2D tN,tG,tD,tA,tB,tO;float lit=1.,hol=0.;\n${L.defs || ''}${SOIL}${SKY}`).replace('#include <map_fragment>', col)
        .replace('#include <normal_fragment_begin>', 'vec3 normal=normalize((viewMatrix*vec4(wn,0.)).xyz);vec3 nonPerturbedNormal=normal;').replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n${MOONK}${LIGHT}`).replace('#include <tonemapping_fragment>', HAZE + '\n#include <tonemapping_fragment>'); };
    m.customProgramCacheKey = () => id + kind; return m; }

  // ---------- near ground: 12 x 12 pieces with four levels of detail and skirts ----------
  const terrain = new T.Group(); terrain.name = 'terrain'; scene.add(terrain); const chunks = [], hills = new Map(), CN = 128;
  const makeLods = (cn, steps) => steps.map(st => { const ix = [], w = cn + 1; for (let j = 0; j < cn; j += st) for (let i = 0; i < cn; i += st) { const a = j * w + i, b = a + st, c = a + st * w, d = c + st; ix.push(a, c, b, b, c, d); }
    const edge = (e, f, flip) => { for (let i = 0; i < cn; i += st) { const a = f(i), b = f(i + st), c = w * w + e * w + i, d = c + st; flip ? ix.push(a, b, c, b, d, c) : ix.push(a, c, b, b, c, d); } };
    edge(0, i => i, true); edge(1, i => cn * w + i, false); edge(2, i => i * w, false); edge(3, i => i * w + cn, true); return new T.BufferAttribute(new Uint16Array(ix), 1); });
  const piece = (cn, sp, x0, z0, height, skirt, lods) => { const w = cn + 1, p = new Float32Array((w * w + 4 * w) * 3); let lo = 1e9, hi = -1e9; const put = (k, i, j, d) => { const [x, y, z] = height(i, j); lo = Math.min(lo, y - d); hi = Math.max(hi, y); p[k * 3] = x; p[k * 3 + 1] = y - d; p[k * 3 + 2] = z; };
    for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) put(j * w + i, i, j, 0); for (let i = 0; i < w; i++) { put(w * w + i, i, 0, skirt); put(w * w + w + i, i, cn, skirt); put(w * w + 2 * w + i, 0, i, skirt); put(w * w + 3 * w + i, cn, i, skirt); }
    const g = own(new T.BufferGeometry()); g.setAttribute('position', new T.BufferAttribute(p, 3)); g.setAttribute('normal', new T.BufferAttribute(new Int8Array(p.length).map((_, i) => i % 3 === 1 ? 127 : 0), 3, true)); g.setIndex(lods[lods.length - 1]);
    const cx = x0 + cn * sp / 2, cz = z0 + cn * sp / 2; g.boundingSphere = new T.Sphere(new T.Vector3(cx, (lo + hi) / 2, cz), Math.hypot(cn * sp * .72, (hi - lo) / 2)); return { g, cx, cz }; };
  const NL = makeLods(CN, [1, 2, 4, 8]), nearMat = mat('near'), blockMat = own(new T.MeshBasicMaterial({ colorWrite: false, depthWrite: false, shadowSide: T.DoubleSide }));
  for (let cj = 0; cj < N / CN; cj++) for (let ci = 0; ci < N / CN; ci++) {
    const { g, cx, cz } = piece(CN, S, (ci * CN - N / 2 + .5) * S, (cj * CN - N / 2 + .5) * S, (i, j) => { const a = Math.min(N - 1, ci * CN + i), b = Math.min(N - 1, cj * CN + j); return [(a - N / 2 + .5) * S, HD[b * N + a], (b - N / 2 + .5) * S]; }, 9, NL);
    const m = new T.Mesh(g, nearMat); m.receiveShadow = true; m.matrixAutoUpdate = false; m.renderOrder = 7; terrain.add(m); chunks.push({ m, cx, cz, l: 3, lods: NL, at: [270, 560, 1100] });
    { const k = (ci >> 1) + ',' + (cj >> 1); if (!hills.has(k)) hills.set(k, { p: [], parts: [] }); const h = hills.get(k), q = g.attributes.position.array, at = new Map(), ix = []; h.parts.push({ cx, cz, ix }); for (const i of NL[2].array) { let n = at.get(i); if (n === undefined) { at.set(i, n = h.p.length / 3); h.p.push(q[i * 3], q[i * 3 + 1] + (L.sink ?? -1), q[i * 3 + 2]); } ix.push(n); } }
  }
  // hills shade vehicles too: a coarse copy, slightly sunk, that only draws into the shadow map. Four pieces are one mesh. The pieces at a hole are left out, or they would shade the pit floor.
  const fill = (h, q) => { let n = 0; for (const o of h.parts) if (!(q && q.x0 < o.cx + 130 && q.x1 > o.cx - 130 && q.z0 < o.cz + 130 && q.z1 > o.cz - 130)) for (const i of o.ix) h.b.index.array[n++] = i; h.n = n; h.b.index.needsUpdate = true; };
  for (const h of hills.values()) { const b = h.b = own(new T.BufferGeometry()); b.setAttribute('position', new T.Float32BufferAttribute(h.p, 3)); b.setIndex(new T.BufferAttribute(new Uint16Array(h.parts.reduce((n, o) => n + o.ix.length, 0)), 1)); fill(h); h.p = null; b.computeBoundingSphere(); b.setDrawRange(0, 0); const o = new T.Mesh(b, blockMat); o.matrixAutoUpdate = false; o.castShadow = true; o.onBeforeShadow = () => b.setDrawRange(0, h.n); o.onAfterShadow = () => b.setDrawRange(0, 0); terrain.add(o); }
  await tick(); onProgress(.97);
  // ---------- far ground, to the horizon, dropping away with the curve of the world ----------
  // sixteen pieces are one mesh: the list of triangles is put together again when one of them changes its level of detail
  const stitch = p => { const a = p.g.index.array; let n = 0; p.stale = false; p.l.forEach((c, i) => { const q = c.lods[c.l].array, o = i * p.V; for (let j = 0; j < q.length; j++) a[n++] = q[j] + o; }); p.g.setDrawRange(0, n); p.g.index.needsUpdate = true; };
  { const packs = new Map(), FC = 32, FL = makeLods(FC, [1, 2, 4]), fm = mat('far'), at = i => (i - NF / 2 + .5) * SF, n = Math.ceil((NF - 1) / FC);
    for (let cj = 0; cj < n; cj++) for (let ci = 0; ci < n; ci++) { const x0 = at(ci * FC), z0 = at(cj * FC); if (Math.max(Math.abs(x0), Math.abs(x0 + FC * SF)) < HALF - SF && Math.max(Math.abs(z0), Math.abs(z0 + FC * SF)) < HALF - SF) continue;
      const { g, cx, cz } = piece(FC, SF, x0, z0, (i, j) => { const a = Math.min(NF - 1, ci * FC + i), b = Math.min(NF - 1, cj * FC + j), x = at(a), z = at(b), e = Math.max(Math.abs(x), Math.abs(z)), t = Math.min(1, Math.max(0, (e - HALF) / 350)); return [x, (e <= HALF ? HF[b * NF + a] : ground(x, z)) - 3 * (1 - t) ** 2 - (x * x + z * z) / (2 * W.data.R), z]; }, 60, FL);
      const k = (ci >> 2) + ',' + (cj >> 2); if (!packs.has(k)) packs.set(k, []); const c = { g, cx, cz, l: 2, lods: FL, at: [5200, 10500] }; packs.get(k).push(c); chunks.push(c); }
    for (const l of packs.values()) { const V = l[0].g.attributes.position.count, p = new Float32Array(V * 3 * l.length), g = own(new T.BufferGeometry()), b = new T.Box3(), v = new T.Vector3(), pack = { l, V, g, stale: true }; l.forEach((c, i) => { p.set(c.g.attributes.position.array, i * V * 3); c.pack = pack; c.g.dispose(); c.g = null; });
      for (let i = 0; i < p.length; i += 3) b.expandByPoint(v.set(p[i], p[i + 1], p[i + 2])); g.boundingSphere = b.getBoundingSphere(new T.Sphere()); g.setAttribute('position', new T.BufferAttribute(p, 3)); g.setAttribute('normal', new T.BufferAttribute(new Int8Array(p.length).map((_, i) => i % 3 === 1 ? 127 : 0), 3, true)); g.setIndex(new T.BufferAttribute(new Uint16Array(FL[0].count * l.length), 1));
      const m = new T.Mesh(g, fm); m.matrixAutoUpdate = false; m.renderOrder = 8; terrain.add(m); stitch(pack); } }
  terrain.updateMatrixWorld = () => {};                          // nothing here ever moves
  const lod = (x, z) => { let k = false; for (const c of chunks) { const d = Math.hypot(c.cx - x, c.cz - z); let l = 0; while (l < c.at.length && d > c.at[l]) l++; if (l !== c.l) { c.l = l; if (c.pack) c.pack.stale = k = true; else c.m.geometry.setIndex(c.lods[l]); } } if (k) for (const c of chunks) if (c.pack?.stale) stitch(c.pack); };

  // ---------- rocks and shrubs ----------
  const rockMat = own(new T.MeshLambertMaterial({ color: 0xffffff, flatShading: !L.round, fog: false }));
  rockMat.onBeforeCompile = c => { c.uniforms.wx = WX; c.uniforms.tD = { value: tD }; c.uniforms.tN = { value: tN }; c.vertexShader = c.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 wp;varying float up;').replace('#include <begin_vertex>', '#include <begin_vertex>\n#ifdef USE_INSTANCING\nwp=(modelMatrix*instanceMatrix*vec4(position,1.)).xyz;\n#else\nwp=(modelMatrix*vec4(position,1.)).xyz;\n#endif\nup=position.y;');
    c.fragmentShader = c.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 wp;varying float up;uniform sampler2D tD,tN;${SKY}`).replace('#include <color_fragment>', '#include <color_fragment>\nfloat gr=texture2D(tD,vec2(wp.x+wp.y*.7,wp.z-wp.y*.6)*.55).b+texture2D(tD,vec2(wp.x-wp.y,wp.z+wp.y*.4)*2.3).b-1.;diffuseColor.rgb*=(1.+gr*.8)*mix(1.25,1.,smoothstep(-.1,.45,up));')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\nfloat lt=texture2D(tN,wp.xz/${(N * S).toFixed(1)}+.5).a;${MOONK}reflectedLight.directDiffuse*=${L.shade ? `mix(${L.shade.toFixed(2)},1.,lt)` : 'lt'}${airless ? '*moonK' : ''};`).replace('#include <tonemapping_fragment>', HAZE + '\n#include <tonemapping_fragment>'); };
  rockMat.customProgramCacheKey = () => id + 'rock';
  const inst = (g, m, n) => { const o = new T.InstancedMesh(own(g), m, n); o.castShadow = o.receiveShadow = true; o.frustumCulled = false; o.count = 0; o.all = o.close = 0; o.onBeforeShadow = () => { o.count = o.close; }; o.onAfterShadow = () => { o.count = o.all; }; scene.add(o); junk.push(o); return o; };
  const big = W.rock ? [1, 2, 3].map(k => inst(rockGeo(T, k, 3, L.round), rockMat, 260)) : [], tiny = [4, 5, 6].map(k => inst(rockGeo(T, k, 1, L.round), rockMat, L.small.cap / 3 | 0)), shrubMat = data.plants ? own(new T.MeshLambertMaterial({ map: own(shrubTex(T)), alphaTest: .3, side: T.DoubleSide })) : null, shrubs = shrubMat && inst(shrubGeo(T), shrubMat, 2600);
  if (shrubMat) shrubMat.onBeforeCompile = c => { c.fragmentShader = c.fragmentShader.replace('#include <normal_fragment_begin>', 'vec3 normal=normalize(vNormal);vec3 nonPerturbedNormal=normal;'); };   // leaves are lit as one round bush, not card by card
  const M4 = new T.Matrix4(), q4 = new T.Quaternion(), p3 = new T.Vector3(), s3 = new T.Vector3(), eu = new T.Euler(), col = new T.Color(), h3 = G.hash3; let bigKey = '', tinyKey = '', hole = null;
  const set = (m, i, x, y, z, sx, sy, sz, a, r, g, b) => { eu.set(0, a, 0); M4.compose(p3.set(x, y, z), q4.setFromEuler(eu), s3.set(sx, sy, sz)); m.setMatrixAt(i, M4); m.setColorAt(i, col.setRGB(r, g, b)); }, done = (m, n, close = n) => { m.count = m.all = n; m.close = close; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; };
  const inHole = (x, z) => hole && x > hole.x0 && x < hole.x1 && z > hole.z0 && z < hole.z1;
  const built = (x, z, r) => !!G.siteClear?.(id, x, z, r);       // floors and pads: nothing loose there, same rule as the physics in explore.js
  function placeBig(x, z) { const C = 24, a = Math.round(x / C), b = Math.round(z / C), key = a + ',' + b; if (key === bigKey) return; bigKey = key; const n = [0, 0, 0], X = a * C, Z = b * C, near = []; let k = 0, kn = 0;       // nearest first: only those can throw a shadow you see
    const list = data.rocks(X, Z, shrubs ? 480 : 420); for (const o of list) o.d = Math.hypot(o.x - X, o.z - Z); list.sort((p, q) => p.d - q.d);
    for (const o of list) { if (inHole(o.x, o.z) || o.r < o.d * .0014 || built(o.x, o.z, o.r)) continue; if (o.d > 62 && !near.length) { near.push(...n); kn = k; } const y = ground(o.x, o.z), u = h3(o.seed, 3, 21), v = .75 + .5 * h3(o.seed, 5, 22);
      if (o.kind === 'shrub') { if (k < 2600) set(shrubs, k++, o.x, y - .06, o.z, o.wide, o.h, o.wide, u * 6.28, v * .95, v * .97, v * .88); }
      else { const t = u * 3 | 0; if (n[t] < 260) set(big[t], n[t]++, o.x, y + (L.round ? .05 : -.12) * o.h, o.z, o.r, o.h, o.r, v * 9, L.rock[0] * v, L.rock[1] * v, L.rock[2] * v); } }
    big.forEach((m, t) => done(m, n[t], near.length ? near[t] : n[t])); if (shrubs) done(shrubs, k, near.length ? kn : k); }
  // stones of a few centimetres right around the vehicle
  const gravel = L.gravel ? inst(rockGeo(T, 9, 0, L.round), rockMat, 1500) : null; let gravKey = ''; if (gravel) gravel.castShadow = false;
  function placeGravel(x, z) { const C = 1.5, ci = Math.round(x / C), cj = Math.round(z / C), key = ci + ',' + cj; if (!gravel || key === gravKey) return; gravKey = key; let n = 0;
    for (let j = cj - 13; j <= cj + 13; j++) for (let i = ci - 13; i <= ci + 13; i++) for (let k = 0; k < L.gravel; k++) { const px = (i + h3(i, j, k * 4 + 31)) * C, pz = (j + h3(i, j, k * 4 + 32)) * C, d = Math.hypot(px - ci * C, pz - cj * C), u = h3(i, j, k * 4 + 33); if (d > 19 || n >= 1500 || inHole(px, pz)) continue;
      if (airless ? h3(i >> 3, j >> 3, 40) < .3 : h3(i, j, k * 4 + 34) * .7 + .1 < data.softAt(px, pz)) continue; const q = Math.min(1, (19 - d) / 5), r = q * .011 / Math.pow(1 - u * .985, .45), v = .7 + .6 * h3(j, i, k); if (r > .003 && !built(px, pz, 0)) set(gravel, n++, px, ground(px, pz) + r * .2, pz, r, r * .7, r * .8, u * 50, L.rock[0] * v, L.rock[1] * v, L.rock[2] * v); }
    done(gravel, n); }
  function placeTiny(x, z) { const later = [], C = 5, ci = Math.round(x / C), cj = Math.round(z / C), key = ci + ',' + cj; if (key === tinyKey) return; tinyKey = key; const n = [0, 0, 0], cap = tiny[0].instanceMatrix.count, Q = 17, X = ci * C, Z = cj * C;
    for (let j = cj - Q; j <= cj + Q; j++) for (let i = ci - Q; i <= ci + Q; i++) for (let k = 0; k < 4; k++) { const u = h3(i, j, k * 5 + 1), r = Math.min(.24, .028 * L.small.size / Math.pow(1 - u * .985, .62)), px = (i + h3(i, j, k * 5 + 2)) * C, pz = (j + h3(i, j, k * 5 + 3)) * C, d = Math.hypot(px - X, pz - Z);
      if (d > 82 || r < d * .0021 || Math.max(Math.abs(px), Math.abs(pz)) > HALF || inHole(px, pz)) continue; if (L.small.sand && h3(i, j, k * 5 + 6) < (data.softAt(px, pz) - .25) * L.small.sand) continue; const t = h3(i, j, k * 5 + 4) * 3 | 0; if (n[t] >= cap || built(px, pz, 0)) continue; const v = .6 + .6 * h3(j, i, k), put = () => { if (n[t] < cap) set(tiny[t], n[t]++, px, ground(px, pz) + r * .08, pz, r, r * (.45 + .4 * h3(i, j, k * 5 + 5)), r * .85, u * 40, L.rock[0] * v, L.rock[1] * v, L.rock[2] * v); }; if (d < 30) put(); else later.push(put); }
    const near = n.slice(); later.forEach(f => f()); tiny.forEach((m, t) => done(m, n[t], near[t])); }

  // ---------- dents ----------
  const patchMat = mat('dent'), dents = []; { const g = own(new T.BufferGeometry()); for (const n of ['position', 'normal']) g.setAttribute(n, new T.Float32BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0, 0], 3)); const o = new T.Mesh(g, patchMat); o.visible = false; o.receiveShadow = true; scene.add(o); }      // never seen: gets the shader ready (G.warm)
  let nextDent = 0;
  function dig(x, z, wide, depth) {                              // bowl with a raised rim, volume pushed outward
    const Rr = wide / 2, out = Rr * 3.2, nr = 30, na = 60, p = [], n = [], ix = [], prof = t => t < 1 ? -depth * (1 - t * t) + depth * .22 * t * t : depth * .22 * Math.exp(-(t - 1) * 3.2);
    for (let i = 0; i <= nr; i++) for (let j = 0; j <= na; j++) { const t = i / nr * 3.2, a = j / na * Math.PI * 2, w = 1 + .1 * Math.sin(a * 3 + x) + .06 * Math.sin(a * 7 + z), e = 1 - Math.max(0, (t - 2.6) / .6), X = x + Math.cos(a) * t * Rr, Z = z + Math.sin(a) * t * Rr, tt = t / w;
      p.push(X, ground(X, Z) + prof(tt) * e, Z); const sl = (prof(tt + .04) - prof(tt - .04)) / (.08 * Rr) * e; n.push(-Math.cos(a) * sl * .5, Math.max(0, (tt < 1 ? .8 : .8 * Math.exp(-(tt - 1) * (1.6 + Math.sin(a * 11) * .7))) * e), -Math.sin(a) * sl * .5);
      if (i < nr && j < na) { const k = i * (na + 1) + j; ix.push(k, k + 1, k + na + 1, k + 1, k + na + 2, k + na + 1); } }
    const k = nextDent++ % ND; if (dents[k]) { scene.remove(dents[k]); dents[k].geometry.dispose(); } const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(n, 3)); g.setIndex(ix);
    const m = dents[k] = new T.Mesh(g, patchMat); m.receiveShadow = true; m.frustumCulled = false; scene.add(m); dentU.value[k].set(x, z, out * .985);
  }
  const clearDents = () => { dents.forEach(m => { if (m) { scene.remove(m); m.geometry.dispose(); } }); dents.length = 0; nextDent = 0; dentU.value.forEach(v => v.set(0, 0, 0)); };
  // Hides the ground, dents, and loose rocks inside one rectangle so another mesh can be drawn there with groundMaterial().
  const setHole = h => { hole = h || null; if (h) holeU.value.set(h.x0, h.z0, h.x1, h.z1); else holeU.value.set(1, 1, 0, 0); bigKey = tinyKey = gravKey = '';
    for (const q of hills.values()) fill(q, h); };
  const groundMaterial = () => mat('own');

  const extra = K?.draw?.({ scene, data, mat, own, junk }) || null;      // things a world draws on its own ground
  const right = new T.Vector3().crossVectors(new T.Vector3(0, 1, 0), SUN).normalize(), upv = new T.Vector3().crossVectors(SUN, right), f3 = new T.Vector3(), tx = 2 * REACH / 2048, FARC = Math.ceil(FARD * 1.5), cp = new T.Vector3();
  function update(camera, focus, dt = 1 / 60) {
    stepWeather(Math.min(.1, dt || 0));
    if (camera.far < FARC) { camera.far = FARC; camera.updateProjectionMatrix(); }
    camera.getWorldPosition(cp); dome.position.copy(cp); lod(cp.x, cp.z); const F = focus || cp; placeBig(cp.x, cp.z); placeTiny(F.x, F.z); placeGravel(cp.x * .5 + F.x * .5, cp.z * .5 + F.z * .5);
    f3.set(F.x, F.y, F.z); const a = Math.round(f3.dot(right) / tx) * tx, b = Math.round(f3.dot(upv) / tx) * tx, d = f3.dot(SUN); f3.copy(right).multiplyScalar(a).addScaledVector(upv, b).addScaledVector(SUN, d);   // whole texels, so shadows do not crawl
    sun.target.position.copy(f3); sun.position.copy(f3).addScaledVector(SUN, 1000);
  }
  function dispose() { setWeather({ dust: 0, storm: 0, flare: 0 }); Object.assign(now, want); applyWeather(); clearDents(); junk.forEach(o => o.dispose && o.dispose()); sun.dispose(); hemi.dispose(); iG.close(); iF.close(); scene.clear(); }
  onProgress(1);
  return { ...data, id, cfg: W, scene, update, setWeather, dig, clearDents, setHole, groundMaterial, dispose, sun, hemi, sunDir: SUN, far: FARC, setLights: extra?.setLights };
};
}
