// Keeps the picture smooth: chooses how many dots are drawn (all tracks), saves work when the computer is busy, and gets everything ready before the race
// so that nothing is built, compiled or uploaded for the first time while driving.
//   pace.step(ms, work)   once a picture: time since the last one and what the script needed. The dots go down after a few late pictures and up again when there is room.
//   G.thrift              0 normal, 1 and 2: the script itself is too slow (weak or busy computer). Read it to do less work a picture, never to change the game.
//   G.dots                { w, h } size of the picture that is drawn now. The buffers stay as large as the largest picture: changing their size costs 25 to 70 ms, drawing a smaller part of them nothing.
//                         k: how large a dot-sized thing has to be, 1 when nothing is saved
//   G.flat(R)             draws a scene with 4 samples a dot and the same colours as straight to the screen. over(): draws more on top of it, before it is shown
//   G.warm(R, scene, draw)  shows every hidden thing once behind the loading screen
{ globalThis.G ??= {}; G.thrift = 0; G.dots = { w: 1, h: 1, x: 1, y: 1, k: 1 };
const { min, max, sqrt, round } = Math, LATE = 20, SPAN = 45;
// The colours of the page for drawing on a canvas, asked for once a second: asking makes the browser work out all styles again.
{ let at = -1e9, now; G.inks = () => { const t = performance.now(); if (t - at > 1000) { at = t; const s = getComputedStyle(document.documentElement), v = n => s.getPropertyValue(n); now = { ink: v('--ink'), hot: v('--hot'), gr: v('--ground') }; } return now; }; }
G.makePace = R => {
  const gl = R.getContext(), clock = gl.getExtension('EXT_disjoint_timer_query_webgl2'); let ratio = 0, key = '', cap = 2, n = 0, late = 0, sum = 0, time = 0, rest = 0, calm = 0, wait = 4, up = 1e9, tests = [], blind = 0, blindFor = 600, asked = null, on = false, count = 0, gpu = [], long = 0, longN = 0, before = 0, trust = true;
  const area = () => innerWidth * innerHeight, top = () => min(devicePixelRatio || 1, cap), low = () => min(top(), .7), start = () => min(top(), max(low(), sqrt(4.2e6 / area())));
  const memory = v => { try { const o = JSON.parse(localStorage.getItem('planetgame.scale') || '{}'); if (v === undefined) return +o[key] || 0; o[key] = +v.toFixed(3); localStorage.setItem('planetgame.scale', JSON.stringify(o)); } catch {} return 0; };
  const place = () => { const c = R.domElement, D = G.dots, k = min(1, ratio / R.getPixelRatio()); D.w = max(2, round(c.width * k)); D.h = max(2, round(c.height * k)); D.x = D.w / c.width; D.y = D.h / c.height; D.k = min(1, ratio / min(2, devicePixelRatio || 1)); };      // x, y: share of the buffers in use
  const buffers = v => { v = min(top(), v); if (Math.abs(R.getPixelRatio() - v) > .001) R.setPixelRatio(v); place(); };
  const use = v => { ratio = max(low(), min(top(), R.getPixelRatio(), v)); place(); n = late = sum = time = 0; rest = 4; gpu = []; };
  const mid = l => l.length ? l.slice().sort((a, b) => a - b)[l.length >> 1] : 0;
  function down(rate, work, each) {                                   // late pictures. More dots than the graphics chip can do, or a script that is too slow?
    calm = 0; const back = up < 240 && ratio > before ? before : 0; if (back) { wait = min(60, wait * 2); trust = false; } up = 1e9;
    if (work > 9 && G.thrift < 2) { G.thrift++; rest = 20; n = late = sum = time = 0; return; }
    if (back) return use(back);                                 // the last step up was too much, whatever the timer says
    if (blind > 0) { n = late = sum = time = 0; return; }
    // Down to 60 % in some steps, then the question: did it help? If not, something else is slow, and the picture gets its dots back.
    const end = ratio <= low() * 1.01, o = tests[0]; if (o && (end || ratio < o.ratio * .62) && rate > o.rate * .65 && each > o.each * .9) { tests = []; blind = blindFor; blindFor = min(7200, blindFor * 2); if (G.thrift < 2) G.thrift++; return use(o.ratio); }
    if (end) { if (G.thrift < 2) G.thrift++; n = late = sum = time = 0; rest = 20; return; } tests.push({ ratio, rate, each }); use(ratio * (rate > .8 ? .75 : rate > .4 ? .82 : .89));
  }
  const self = {
    get ratio() { return ratio; }, get state() { return { ratio, top: top(), wait, blind, thrift: G.thrift, gpu: mid(gpu) }; }, get gpu() { return mid(gpu); },
    fit(world, most) { if (most) cap = most; const k = `${world || ''} ${G.settings?.quality} ${innerWidth}x${innerHeight}`; if (k === key && ratio && R.getPixelRatio() <= top()) return place(); key = k; buffers(top()); tests = []; up = 1e9; wait = 4; blind = 0; blindFor = 600; trust = true; use(memory() || start()); },
    step(ms, work) {
      if (blind > 0) blind--; if (ms > 120) return; if (rest > 0) { rest--; return; } n++; if (++up === 240) { trust = true; wait = max(4, wait * .7); } sum += work; time += ms; if (ms > LATE) late++;
      if (late > 3) return down(late / n, sum / n, time / n); if (++longN > 400) { if (long > 14 && mid(gpu) > 9) { const r = long / longN; longN = long = 0; return down(r, sum / n, time / n); } longN = long = 0; } if (ms > LATE) long++;
      if (n < SPAN) return; const g = mid(gpu), w = sum / n, room = min(top(), R.getPixelRatio()); if (!late) calm += n; else if (late > 1) calm = 0; n = late = sum = time = 0; tests = [];
      if (calm > 1200) { if (up > 1200) memory(ratio); wait = max(4, wait * .7); }
      if (G.thrift && calm > 600 && w < 6) { G.thrift--; calm = 0; return; }
      if (ratio < room * .995 && (trust && g && g < 7 && calm > 60 || calm > wait * 60)) { calm = 0; up = 0; before = ratio; const v = ratio * (g && g < 4.5 ? 1.15 : 1.07); use(v > room * .97 ? room : v); }
    },
    force(v) { buffers(v); use(v); rest = 1e9; },               // for pictures and tests: exactly this many dots, and no more changes
    begin() { if (!clock) return; if (asked) { if (!gl.getQueryParameter(asked, gl.QUERY_RESULT_AVAILABLE)) return; if (!gl.getParameter(clock.GPU_DISJOINT_EXT)) { gpu.push(gl.getQueryParameter(asked, gl.QUERY_RESULT) / 1e6); if (gpu.length > 15) gpu.shift(); } gl.deleteQuery(asked); asked = null; } if (++count % 5) return; asked = gl.createQuery(); gl.beginQuery(clock.TIME_ELAPSED_EXT, asked); on = true; },
    end() { if (on) { gl.endQuery(clock.TIME_ELAPSED_EXT); on = false; } },
    // on the loading screen: a few pictures at two sizes give the price of a picture and of a dot. goal: ms a picture in a row without pause
    tune(draw, goal = 10.5) { const px = new Uint8Array(4), row = k => { const t = performance.now(); for (let i = 0; i < k; i++) draw(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); return (performance.now() - t) / k; }, time = r => { use(r); row(2); return [ratio * ratio, min(row(3), row(3))]; };
      buffers(top()); const [x1, y1] = time(max(ratio, start())), a = ratio; let r = a; if (y1 > goal) { const [x2, y2] = time(a * .7), k = max(.1, (y1 - y2) / (x1 - x2 || 1)); r = max(a * .6, sqrt(max(.1, x2 + (goal - y2) / k))); } else r = min(top(), a * sqrt(goal / y1)); self.log = [a, y1, r].map(v => +v.toFixed(2)); if (r < top() * .6) buffers(max(r * 1.5, low())); use(r); draw(); calm = 0; }      // a weak chip gets smaller buffers too
  };
  return self;
};

G.flat = R => {
  const T = G.THREE, sz = new T.Vector2(), cam0 = new T.Camera(), sc = new T.Scene(), m = new T.ShaderMaterial({ depthTest: false, depthWrite: false, toneMapped: false, uniforms: { t: { value: null }, k: { value: new T.Vector4() } }, vertexShader: 'varying vec2 u;void main(){u=position.xy*.5+.5;gl_Position=vec4(position.xy,0.,1.);}', fragmentShader: 'varying vec2 u;uniform sampler2D t;uniform vec4 k;void main(){gl_FragColor=vec4(textureLod(t,min(u*k.xy,k.zw),0.).rgb,1.);}' }), quad = new T.Mesh(new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)), m); quad.frustumCulled = false; sc.add(quad); let rt = null;
  return { render(scene, cam, over) { const D = G.dots; R.getDrawingBufferSize(sz); if (!rt || rt.width !== sz.x || rt.height !== sz.y) { rt?.dispose(); rt = new T.WebGLRenderTarget(sz.x, sz.y, { samples: 4, resolveDepthBuffer: false, colorSpace: T.SRGBColorSpace }); rt.isXRRenderTarget = true; rt.texture.internalFormat = 'RGBA8'; }      // this mark makes three.js write finished screen colours, exactly as it does for the screen itself
      rt.viewport.set(0, 0, D.w, D.h); R.setRenderTarget(rt); R.render(scene, cam); if (over) over(); R.setRenderTarget(null); const sh = R.shadowMap.autoUpdate; R.shadowMap.autoUpdate = false; m.uniforms.t.value = rt.texture; m.uniforms.k.value.set(D.x, D.y, (D.w - .5) / sz.x, (D.h - .5) / sz.y); R.render(sc, cam0); R.shadowMap.autoUpdate = sh; },
    dispose() { rt?.dispose(); quad.geometry.dispose(); m.dispose(); } };
};

G.warm = (R, scene, draw) => { const back = []; scene.traverse(o => { const s = [o, o.visible, o.frustumCulled, o.count, o.all, o.close]; o.visible = true; if (o.geometry) o.frustumCulled = false; if (o.isInstancedMesh && !o.count) { if (!o.instanceColor && o.all !== undefined) o.setColorAt(0, new G.THREE.Color(1, 1, 1)); o.count = 1; if (o.all !== undefined) o.all = o.close = 1; } back.push(s); }); try { draw(); } finally { for (const [o, v, f, c, a, b] of back) { o.visible = v; if (o.geometry) o.frustumCulled = f; if (o.isInstancedMesh) { o.count = c; if (a !== undefined) { o.all = a; o.close = b; } } } } };
}
