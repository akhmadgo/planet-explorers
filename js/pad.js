// The handheld controller shown while flying the drone: its own small scene, drawn over the world.
{ globalThis.G ??= {};
G.makePad = R => {
  const THREE = G.THREE, M = (c, r = .6, m = 0) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m }), box = (a, b, c) => new THREE.BoxGeometry(a, b, c);
  const cs = new THREE.Scene(), cc = new THREE.PerspectiveCamera(32, 1, .1, 50), pad = new THREE.Group(); cs.add(pad); cc.position.z = 8;
  const add = (g, m, x, y, z, par) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); par.add(o); return o; };
  const key = new THREE.DirectionalLight(0xffe3c2, 2.6), hemi = new THREE.HemisphereLight(0xe2b78f, 0x8a5233, .7); key.position.set(-3, 5, 4); cs.add(key, hemi);
  const feed = new THREE.WebGLRenderTarget(512, 288, { samples: 4, colorSpace: THREE.SRGBColorSpace }), feedCam = new THREE.PerspectiveCamera(70, 16 / 9, .1, 16000);
  feed.isXRRenderTarget = true; feed.texture.internalFormat = 'RGBA8';      // finished screen colours, as in js/pace.js: the ground and the houses need no second set of shaders for this small picture
  const sc2 = document.createElement('canvas'); sc2.width = 768; sc2.height = 432; const x = sc2.getContext('2d'), sT = new THREE.CanvasTexture(sc2); sT.colorSpace = THREE.SRGBColorSpace; sT.anisotropy = 4;
  const sticks = [];
  { const shell = M(0x2a2c30, .55, .1), trim = M(0x15161a, .45, .2), met = M(0xb9bdc4, .3, .9), rub = M(0x101114, .85), lamp = c => new THREE.MeshBasicMaterial({ color: c }), suit = M(0xd9d4cb, .9), cuff = M(0xc4552d, .7), palm = M(0x55585e, .9);
    const at = (g, m, x, y, z, p = pad) => add(g, m, x, y, z, p), flatC = (r, h, n = 40) => new THREE.CylinderGeometry(r, r, h, n).rotateX(Math.PI / 2);
    const rr = (w, h, q) => { const a = new THREE.Shape(), x = -w / 2, y = -h / 2; a.moveTo(x + q, y); a.lineTo(x + w - q, y); a.quadraticCurveTo(x + w, y, x + w, y + q); a.lineTo(x + w, y + h - q); a.quadraticCurveTo(x + w, y + h, x + w - q, y + h); a.lineTo(x + q, y + h); a.quadraticCurveTo(x, y + h, x, y + h - q); a.lineTo(x, y + q); a.quadraticCurveTo(x, y, x + q, y); return a; };
    const slab = (w, h, q, d, b = .02) => new THREE.ExtrudeGeometry(rr(w - 2 * b, h - 2 * b, q), { depth: d, bevelEnabled: true, bevelSize: b, bevelThickness: b, bevelSegments: 4, curveSegments: 12 });
    // body with two hand grips
    const o = new THREE.Shape(); o.moveTo(-1.2, .6); o.lineTo(1.2, .6); o.bezierCurveTo(1.42, .6, 1.47, .44, 1.48, .25); o.bezierCurveTo(1.52, -.15, 1.56, -.5, 1.5, -.74); o.bezierCurveTo(1.44, -.95, 1.12, -.95, 1.04, -.76); o.bezierCurveTo(.98, -.6, .9, -.56, .74, -.56); o.lineTo(-.74, -.56);
    o.bezierCurveTo(-.9, -.56, -.98, -.6, -1.04, -.76); o.bezierCurveTo(-1.12, -.95, -1.44, -.95, -1.5, -.74); o.bezierCurveTo(-1.56, -.5, -1.52, -.15, -1.48, .25); o.bezierCurveTo(-1.47, .44, -1.42, .6, -1.2, .6);
    at(new THREE.ExtrudeGeometry(o, { depth: .22, bevelEnabled: true, bevelSize: .05, bevelThickness: .07, bevelSegments: 6, curveSegments: 20 }), shell, 0, 0, -.29);
    at(slab(1.5, .9, .05, .05), trim, 0, .06, 0);
    const scr = new THREE.PlaneGeometry(1.38, .776), f = at(scr, new THREE.ShaderMaterial({ toneMapped: false, uniforms: { t: { value: feed.texture } }, vertexShader: 'varying vec2 u;void main(){u=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'varying vec2 u;uniform sampler2D t;void main(){gl_FragColor=vec4(texture2D(t,u).rgb,1.);}' }), 0, .07, .073), t = at(scr, new THREE.MeshBasicMaterial({ map: sT, transparent: true, toneMapped: false }), 0, .07, .075); f.castShadow = t.castShadow = false;
    for (const s of [-1, 1]) {
      const X = s * 1.09, Y = .2; at(flatC(.27, .03), trim, X, Y, .0); at(new THREE.TorusGeometry(.265, .018, 12, 48), met, X, Y, .018); at(flatC(.225, .01), rub, X, Y, .018);
      const g = new THREE.Group(); g.position.set(X, Y, -.02); pad.add(g); at(new THREE.SphereGeometry(.15, 28, 14, 0, 6.2832, 0, 1.25).rotateX(Math.PI / 2), rub, 0, 0, -.02, g); at(flatC(.028, .24, 16), met, 0, 0, .2, g); at(flatC(.075, .05, 28), met, 0, 0, .33, g); at(flatC(.06, .02, 28), rub, 0, 0, .36, g);
      for (let i = 0; i < 10; i++) at(box(.012, .012, .03), trim, Math.cos(i * .628) * .066, Math.sin(i * .628) * .066, .362, g);
      // antennas, shoulder dials
      const an = at(slab(.2, .62, .06, .03), trim, s * .95, .98, -.24); an.rotation.set(.35, 0, -s * .16); at(new THREE.CylinderGeometry(.05, .05, .24, 20).rotateZ(Math.PI / 2), met, s * .9, .66, -.2);
      at(new THREE.CylinderGeometry(.09, .09, .16, 24).rotateZ(Math.PI / 2), met, s * 1.28, .62, -.16);
      // gloved hand: forearm, cuff, palm around the grip, thumb that follows the stick
      const arm = at(new THREE.CylinderGeometry(.3, .4, 2.2, 28), suit, s * 1.98, -1.9, -.4); arm.rotation.z = s * .34; const cu = at(new THREE.CylinderGeometry(.315, .325, .16, 28), cuff, s * 1.66, -.98, -.4); cu.rotation.z = s * .34;
      const pl = at(new THREE.SphereGeometry(.34, 28, 20), suit, s * 1.56, -.5, -.24); pl.scale.set(.74, 1.25, .8); pl.rotation.z = s * .2;
      for (let i = 0; i < 3; i++) { const fg = at(new THREE.CapsuleGeometry(.085, .16, 6, 14), palm, s * 1.55, .12 - i * .19, -.27); fg.rotation.set(0, s * .5, Math.PI / 2 - s * .15); }
      const th = [[.12, .15], [.1, .118]].map(([a, b]) => at(new THREE.CylinderGeometry(a, b, 1, 24, 1, true), suit, 0, 0, 0)), jn = [[.15, suit], [.119, suit], [.1, suit], [.088, palm]].map(([a, m]) => at(new THREE.SphereGeometry(a, 24, 18), m, 0, 0, 0));
      sticks.push({ g, th, jn, base: new THREE.Vector3(s * 1.55, -.45, .06), x: 0, y: 0, s });
    }
    for (const [x, y] of [[-.06, 0], [.06, 0], [0, .06], [0, -.06]]) at(flatC(.032, .03, 20), trim, -1.02 + x, -.3 + y, .0);
    at(flatC(.075, .03, 28), met, 1.02, -.3, 0); at(flatC(.05, .035, 28), lamp(0xe0452f), 1.02, -.3, .004);
    for (const x of [-.42, -.28, .28, .42]) at(slab(.1, .05, .02, .02, .006), trim, x, -.48, -.005);
    for (let i = 0; i < 4; i++) at(flatC(.013, .02, 12), lamp(0x9fe0ff), -.075 + i * .05, -.48, .0);
  }
  const Vup = new THREE.Vector3(0, 1, 0), va = new THREE.Vector3(), vb = new THREE.Vector3(), vc = new THREE.Vector3();
  const bone = (m, a, b) => { const d = vc.copy(b).sub(a), L = d.length(); m.position.copy(a).addScaledVector(d, .5); m.quaternion.setFromUnitVectors(Vup, d.divideScalar(L)); m.scale.set(1, L, 1); };
  const e = new THREE.Euler(0, 0, 0, 'YXZ'); let n = 0, drawn = 0;
  const T = (t, X, Y, z, al = 'left', c = '#fff', w = 600) => { x.font = `${w} ${z}px Barlow, sans-serif`; x.textAlign = al; x.fillStyle = c; x.fillText(t, X, Y); };
  return {
    setWorld(w) { cs.environment = w.scene.environment; },
    layout(bottom = 0) { const w = innerWidth, h = innerHeight; cc.aspect = w / h; cc.updateProjectionMatrix(); const H = 16 * Math.tan(16 * Math.PI / 180), W = H * w / h, k = Math.min(W * .97 / 3.5, H * .42 / 1.9 * 1.12); pad.scale.setScalar(k); pad.rotation.x = -.42; pad.position.set(0, -H / 2 + k * (w < 600 ? 1.15 : .84) + H * bottom / h, 0); },
    // input: drone input. lever: throttle position 0..1 in manual mode, null when assisted
    render(dt, u, lever) {
      const k = 1 - Math.exp(-dt * 16), T = [[u.turn, lever == null ? u.up : lever * 2 - 1], [u.right, u.fwd]];
      sticks.forEach((q, i) => { q.x += (T[i][0] - q.x) * k; q.y += (T[i][1] - q.y) * k; q.g.rotation.set(-q.y * .46, q.x * .46, 0); q.g.updateMatrix(); va.set(q.s * .02, -.02, .43).applyMatrix4(q.g.matrix); vb.copy(q.base).lerp(va, .52); vb.z += .17; vb.x += q.s * .07;
        bone(q.th[0], q.base, vb); bone(q.th[1], vb, va); q.jn[0].position.copy(q.base); q.jn[1].position.copy(vb); q.jn[2].position.copy(va); q.jn[3].position.copy(va); q.jn[3].position.z -= .03; });
      const a = R.autoClear; R.autoClear = false; R.clearDepth(); R.render(cs, cc); R.autoClear = a;
    },
    stickPositions() { pad.updateMatrixWorld(); return sticks.map(q => { va.setFromMatrixPosition(q.g.matrixWorld).project(cc); return [(va.x + 1) / 2 * innerWidth, (1 - va.y) / 2 * innerHeight]; }); },
    // the drone's own camera, shown on the controller screen; hide: objects that must not appear in it
    feed(world, v, hide, every = 2) {
      if (n++ % every) return; feedCam.position.set(v.x - Math.sin(v.yaw) * .14, v.y + .2, v.z - Math.cos(v.yaw) * .14); feedCam.quaternion.setFromEuler(e.set(-v.pitch - .1, v.yaw, -v.roll));
      const was = hide.map(o => o.visible); hide.forEach(o => o.visible = false); const s = R.shadowMap.autoUpdate; R.shadowMap.autoUpdate = false; R.setRenderTarget(feed); R.render(world.scene, feedCam); R.setRenderTarget(null); R.shadowMap.autoUpdate = s; hide.forEach((o, i) => o.visible = was[i]);
    },
    // s: { mode, battery 0..1, target, height, speed, lift, weight, lost }
    screen(s) {
      if (drawn++ % 4) return;                                  // 15 times a second is enough to read numbers
      x.clearRect(0, 0, 768, 432); x.fillStyle = 'rgba(12,10,10,.72)'; x.fillRect(0, 0, 768, 58); x.fillRect(0, 318, 768, 114);
      T(s.mode, 20, 40, 30); T(`${Math.round(s.battery * 100)}%`, 748, 40, 30, 'right', s.battery < .2 ? '#ff8d75' : '#fff'); T(s.target, 444, 40, 30, 'center', '#8fd4ff');
      T(s.height.toFixed(1) + ' m', 20, 368, 46); T('height', 20, 408, 26, 'left', '#e0bfa3', 500); T(s.speed.toFixed(1) + ' m/s', 212, 368, 46); T('speed', 212, 408, 26, 'left', '#e0bfa3', 500);
      const X = 452, L = 296, mx = Math.max(s.weight * 1.6, s.lift, .1); x.fillStyle = 'rgba(255,255,255,.22)'; x.fillRect(X, 346, L, 22); x.fillStyle = '#fff'; x.fillRect(X, 346, L * s.lift / mx, 22); x.fillStyle = '#8fd4ff'; x.fillRect(X + L * s.weight / mx - 3, 338, 6, 38);
      T('lift, weight in blue', X, 408, 26, 'left', '#e0bfa3', 500); if (s.lost) { x.fillStyle = 'rgba(12,10,10,.6)'; x.fillRect(0, 58, 768, 260); T('Signal lost', 384, 205, 54, 'center', '#ff8d75'); } sT.needsUpdate = true;
    },
    compile() { R.compile(cs, cc); }
  };
};
}
