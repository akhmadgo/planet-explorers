// What marks the course in the world: gates, rings, landing pads and side markers. The next gate is bright, the rest are dim.
{ globalThis.G ??= {};
G.makeCourseView = (scene, data, ev) => {
  const T = G.THREE, root = new T.Group(), junk = [], own = o => (junk.push(o), o); scene.add(root);
  const cssv = (document.documentElement.dataset.world = ev.def.world, getComputedStyle(document.documentElement).getPropertyValue('--hot').trim()), HOT = new T.Color(cssv || '#ff7a2e'); const post = own(new T.MeshStandardMaterial({ color: 0xe9e6df, roughness: .55 })), dim = own(new T.MeshStandardMaterial({ color: 0x9aa3aa, roughness: .7 })), hot = own(new T.MeshBasicMaterial({ color: HOT, toneMapped: false, fog: false })), glow = own(new T.MeshBasicMaterial({ color: HOT, transparent: true, opacity: .28, side: T.DoubleSide, depthWrite: false, toneMapped: false, fog: false }));
  const pole = own(new T.CylinderGeometry(.07, .09, 1, 10)), bar = own(new T.BoxGeometry(1, .5, .06)), foot = own(new T.CylinderGeometry(.35, .42, .12, 16)), drone = ev.def.vehicle === 'drone', add = (g, m, p, x, y, z) => { const o = new T.Mesh(g, m); o.position.set(x, y, z); o.castShadow = true; p.add(o); return o; };
  const gates = ev.gates.map((g, i) => {
    const o = new T.Group(), parts = [], pad = ['pad', 'land', 'drop', 'pickup', 'finish'].includes(g.kind) && drone && ['land', 'deliver'].includes(ev.def.kind); o.position.set(g.x, 0, g.z); root.add(o);
    if (pad || drone && i === 0 && !ev.course) {                          // ring that lies on the ground, following its slope
      const R = g.width / 2, n = 96, p = [], ix = []; for (let k = 0; k <= n; k++) for (const r of [R - .16, R + .16]) { const a = k / n * Math.PI * 2, x = Math.cos(a) * r, z = Math.sin(a) * r; p.push(x, data.ground(g.x + x, g.z + z) + .05, z); }
      for (let k = 0; k < n; k++) { const q = k * 2; ix.push(q, q + 2, q + 1, q + 1, q + 2, q + 3); } const b = own(new T.BufferGeometry()); b.setAttribute('position', new T.Float32BufferAttribute(p, 3)); b.setIndex(ix); b.computeVertexNormals(); const m = new T.Mesh(b, dim); m.material.side = T.DoubleSide; o.add(m); parts.push(m);
      const beam = new T.Mesh(own(new T.CylinderGeometry(.14, .14, 60, 8, 1, true)), glow); beam.position.y = data.ground(g.x, g.z) + 30; o.add(beam); return { g, o, parts, beam };
    }
    if (drone) { const t = add(own(new T.TorusGeometry(g.width / 2, .13, 12, 72)), dim, o, 0, g.y, 0); o.rotation.y = g.yaw; parts.push(t); const y = data.ground(g.x, g.z), h = g.y - g.width / 2 - y; if (h > .2) { const s = add(pole, post, o, 0, y + h / 2, 0); s.scale.y = h; } return { g, o, parts }; }
    const W = g.width / 2, c = Math.cos(g.yaw), s = Math.sin(g.yaw), ys = [-1, 1].map(q => data.ground(g.x + c * W * q, g.z - s * W * q)), top = Math.max(...ys) + 4.4; o.rotation.y = g.yaw;
    [-1, 1].forEach((q, k) => { const p = add(pole, post, o, W * q, (ys[k] + top) / 2, 0); p.scale.y = top - ys[k]; add(foot, post, o, W * q, ys[k] + .05, 0); const f = add(bar, dim, o, W * q, top - .9, 0); f.scale.set(.32, 3.4, 5); parts.push(f); });
    const wide = i === 0 || g.kind === 'finish'; const b = add(bar, dim, o, 0, top - .1, 0); b.scale.set(W * 2, wide ? 1.7 : .55, 1); parts.push(b); return { g, o, parts };
  });
  // small stakes along both edges, so the way ahead reads from the driver's seat
  const c = ev.course; if (c && !drone) { const L = []; for (let i = 0, q = Math.max(4, Math.round(24 / c.ds)); i < c.n; i += q) for (const s of [-1, 1]) L.push([c.pts[i][0] + c.nx[i] * (c.hw + 1) * s, c.pts[i][1] + c.nz[i] * (c.hw + 1) * s, s]);
    const g = own(new T.CylinderGeometry(.035, .05, 1.1, 6)), cap = own(new T.BoxGeometry(.13, .26, .13)), a = new T.InstancedMesh(g, post, L.length), b = new T.InstancedMesh(cap, own(new T.MeshStandardMaterial({ roughness: .5, emissiveIntensity: .35, emissive: 0x552200 })), L.length), m = new T.Matrix4(), k = new T.Color();
    L.forEach(([x, z, s], i) => { const y = data.ground(x, z); a.setMatrixAt(i, m.makeTranslation(x, y + .5, z)); b.setMatrixAt(i, m.makeTranslation(x, y + 1.1, z)); b.setColorAt(i, k.set(s > 0 ? 0xff7a2e : 0xf4f1ea)); }); a.castShadow = b.castShadow = true; a.computeBoundingSphere(); b.computeBoundingSphere(); root.add(a, b); junk.push(a, b); }
  const drop = own(new T.LineBasicMaterial({ color: 0x9fdcff, transparent: true, opacity: .75, toneMapped: false })), lg = own(new T.BufferGeometry()); lg.setAttribute('position', new T.Float32BufferAttribute(new Float32Array(6), 3)); const plumb = new T.Line(lg, drop); plumb.frustumCulled = false; plumb.visible = false; root.add(plumb);
  let was = -1;
  return { root, plumb,
    update(p) {
      const n = ev.state === 'done' ? -1 : ev.next; if (n !== was) { gates.forEach((q, i) => { q.parts.forEach(m => m.material = i === n ? hot : dim); if (q.beam) q.beam.visible = i === n; }); was = n; }
      if (p.kind === 'drone') { const y = data.ground(p.x, p.z), a = lg.attributes.position; plumb.visible = p.state !== 'crashed' && p.y - y > .6; a.setXYZ(0, p.x, p.y, p.z); a.setXYZ(1, p.x, y + .03, p.z); a.needsUpdate = true; }
    },
    dispose() { scene.remove(root); junk.forEach(o => o.dispose()); } };
};
}
