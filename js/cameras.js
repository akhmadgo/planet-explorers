// Cameras. Ground vehicles: chase, driver's eyes, wide. Drone: standing pilot, follow, onboard, from above.
{ globalThis.G ??= {};
G.VIEWS = { walker: ['Behind you', 'Through your eyes'], ground: ['Chase view', "Driver's view", 'Wide view'], drone: ['Follow view', 'Pilot view', 'Drone camera', 'Top view'] };
G.makeCameras = cam => {
  const T = G.THREE, p = new T.Vector3(), t = new T.Vector3(), tmp = new T.Vector3(), qa = new T.Quaternion(), e = new T.Euler(0, 0, 0, 'YXZ'), UP = new T.Vector3(0, 1, 0);
  const s = { view: 0, orbit: 0, lift: 0, zoom: 1, snap: true, yaw: 0, gy: 0, gp: 0, shake: 0, home: null, near: 8 };
  const wrap = a => Math.atan2(Math.sin(a), Math.cos(a)), ease = (dt, k) => s.snap ? 1 : 1 - Math.exp(-dt * k);
  const aboveGround = (v, d, h) => { const g = d.ground(v.x, v.z) + h; if (v.y < g) v.y = g; };
  // Crash or spin: the picture must not turn with the vehicle, that makes people sick. The view keeps the direction it had, follows softly from outside
  // (also in the driver's view) and comes back slowly once the vehicle runs straight again. Limits are estimates.
  function wild(dt, v, calm) {
    const hv = Math.hypot(v.vx, v.vz), up = v.q ? 1 - 2 * (v.q[0] ** 2 + v.q[2] ** 2) : 1, turn = v.airborne ? 0 : Math.abs(v.oy || 0), off = hv > 10 ? Math.abs(wrap(Math.atan2(-v.vx, -v.vz) - v.yaw)) : 0;
    const lost = v.state === 'crashed' || up < .4 && !v.airborne || turn > 3.5, settled = v.state !== 'crashed' && up > .7 && turn < 1 && off < .5;
    if (s.snap) { s.held = false; s.soft = 1; s.fx = null; } if (lost) { if (!s.held) { s.held = true; s.aim = s.yaw; s.fx = null; s.look0 = 0; } s.rest = 0; } else if (s.held && settled && (s.rest += dt) > .7) { s.held = false; s.soft = 0; if (s.out) { s.out = false; s.soft = 1; s.yaw = v.yaw; s.snap = true; } }
    if (!s.held) s.soft = Math.min(1, (s.soft ?? 1) + dt / (calm ? 2.5 : 1.6)); return s.held;
  }
  function hold(dt, v, d, calm, size) {                         // size: distance behind, height, height looked at
    if (!s.fx) { s.ty = v.y; s.fx = { x: 0, y: 0, z: 0, vx: v.vx, vy: 0, vz: v.vz, ox: v.vx, oz: v.vz }; s.dist = s.sat ? size[0] : Math.max(size[0] * .8, Math.min(size[0] * 1.3, Math.hypot(cam.position.x - v.x, cam.position.z - v.z))); s.rise = s.sat ? size[1] : Math.max(.6, cam.position.y - v.y); }
    const f = s.fx, W = 5, sp = Math.min(dt, .05), mx = calm ? .8 : 1.5;                  // the point looked at trails the vehicle like a weight on a soft spring, never more than mx metres off
    const jx = f.ox - v.vx, jz = f.oz - v.vz; f.ox = v.vx; f.oz = v.vz; f.vx = (s.look0 ? f.vx : 0) + jx * .25; f.vz = (s.look0 ? f.vz : 0) + jz * .25; s.look0 = 1; f.vx += (-W * W * f.x - 2 * W * f.vx) * sp; f.vz += (-W * W * f.z - 2 * W * f.vz) * sp; f.x += f.vx * sp; f.z += f.vz * sp; const l = Math.hypot(f.x, f.z); if (l > mx) { f.x *= mx / l; f.z *= mx / l; f.vx *= .5; f.vz *= .5; }
    s.dist += (size[0] * 1.25 - s.dist) * ease(dt, 1.2); s.rise += (size[1] * 1.25 - s.rise) * ease(dt, 1.2); const cx = v.x + f.x, cz = v.z + f.z;
    s.yaw += Math.max(-1, Math.min(1, wrap(s.aim - s.yaw) * 1.6)) * sp; const a = s.yaw + s.orbit, y = s.ty += (v.y - s.ty) * ease(dt, 5);
    p.set(cx + Math.sin(a) * s.dist, y + s.rise + s.lift * s.dist, cz + Math.cos(a) * s.dist); aboveGround(p, d, .6); cam.position.copy(p); if (s.shake > .002 && !calm) cam.position.y += (Math.random() - .5) * s.shake * .4;
    cam.up.copy(UP); const k = s.dist * .15; t.set(cx - Math.sin(a) * k, y + size[2], cz - Math.cos(a) * k); tmp.copy(cam.position).sub(t); cam.lookAt(t); s.shake *= Math.exp(-dt * 6); s.near = p.distanceTo(t.set(v.x, v.y, v.z)); return { fov: 60, shift: 0 };
  }
  function drive(dt, v, d, calm, eye) {
    const hv = Math.hypot(v.vx, v.vz), travel = hv > 3 ? Math.atan2(-v.vx, -v.vz) : v.yaw, off = wrap(travel - v.yaw);
    // While the driver steers, the view follows faster and looks a little into the bend. Bumps turn the vehicle too, but not the front wheels, so they do not shake the picture more.
    const st = v.airborne ? 0 : Math.max(-1, Math.min(1, (v.steer || 0) * 5)); s.turn = s.snap ? 0 : (s.turn || 0) + (st - (s.turn || 0)) * ease(dt, 14);
    const want = v.yaw + (Math.abs(off) < 1.6 ? off * Math.min(.55, hv / 25) : 0) - .06 * s.turn; s.yaw += wrap(want - s.yaw) * ease(dt, (v.airborne ? 2.2 : 5 + 3 * Math.abs(s.turn)) * s.soft);
    let fov = 58 + Math.min(16, hv * .55);
    if (s.view === 1) {                                        // driver's eyes
      const seat = eye || (v.kind === 'buggy' ? [0, 1.32, .1] : [0, 1.44, .28]); tmp.set(...seat); qa.set(...v.q); p.copy(tmp.applyQuaternion(qa)).add(t.set(v.x, v.y, v.z)); cam.position.copy(p);
      cam.quaternion.slerp(qa.multiply(new T.Quaternion().setFromEuler(e.set(s.lift - .06, s.orbit, 0))), ease(dt, calm ? 10 : 22)); fov = 74;
    } else {
      const wide = s.view === 2, dist = (wide ? 13 : 5.6) * s.zoom, a = s.yaw + s.orbit, up = (wide ? 4.6 : 2.15) * s.zoom + s.lift * dist;
      tmp.set(v.x + Math.sin(a) * dist, v.y + up, v.z + Math.cos(a) * dist); aboveGround(tmp, d, .8); p.lerp(tmp, ease(dt, 9)); if (s.snap) p.copy(tmp);
      // do not let quick acceleration leave the vehicle behind
      const lag = p.distanceTo(t.set(v.x, v.y + .8, v.z)), mx = dist * 1.55; if (lag > mx) p.sub(t).multiplyScalar(mx / lag).add(t); aboveGround(p, d, .6); cam.position.copy(p);
      if (s.shake > .002 && !calm) { cam.position.x += (Math.random() - .5) * s.shake; cam.position.y += (Math.random() - .5) * s.shake; }
      cam.up.copy(UP); t.set(v.x - Math.sin(a) * 2.6, v.y + 1.05, v.z - Math.cos(a) * 2.6); cam.lookAt(t);
    }
    s.shake *= Math.exp(-dt * 6); s.near = p.distanceTo(t.set(v.x, v.y, v.z)); return { fov, shift: 0 };
  }
  function fly(dt, v, d, calm, held) {
    const c = t.set(v.x, v.y + .3, v.z), crashed = v.state === 'crashed'; let fov = 58;
    if (s.view === 1) {                                        // the pilot stands still and turns their head
      s.home ||= { x: v.x + Math.sin(v.yaw) * 9, z: v.z + Math.cos(v.yaw) * 9 }; cam.position.set(s.home.x, d.ground(s.home.x, s.home.z) + 1.7, s.home.z);
      const X = c.x - cam.position.x, Y = c.y - cam.position.y, Z = c.z - cam.position.z, D = Math.hypot(X, Y, Z), ty = Math.atan2(-X, -Z), tp = Math.atan2(Y, Math.hypot(X, Z)), up = Math.max(0, tp) * 180 / Math.PI;
      s.close = (s.close ?? 8) + ((crashed ? 3 : 8) - (s.close ?? 8)) * (crashed ? ease(dt, 2.2) : 1);
      fov = Math.min(80, Math.max(Math.min(58, Math.max(3.5, 2 * Math.atan(s.close / D) * 180 / Math.PI)), up * 1.7 + 6));
      const vf = fov * Math.PI / 180, sm = innerWidth < 600, spot = (sm ? .1 : .27) + .46 * Math.min(1, Math.max(0, tp) / .7), aim = tp - Math.atan((spot - (held ? sm ? .04 : .38 : 0)) * Math.tan(vf / 2));
      if (s.snap) { s.gy = ty; s.gp = aim; } else { const q = wrap(ty - s.gy), l = vf * Math.min(.42, cam.aspect * .3); s.gy += (Math.abs(q) > l ? (q - Math.sign(q) * l) * (1 - Math.exp(-dt * 10)) : 0) + q * dt * .12; s.gp += wrap(aim - s.gp) * (1 - Math.exp(-dt * 9)); }
      cam.quaternion.setFromEuler(e.set(s.gp + s.lift * .3, s.gy + s.orbit, 0));
    } else if (s.view === 0) {
      const a = v.yaw + s.orbit, l = .24 + s.lift, r = 5.2 * s.zoom; tmp.set(Math.sin(a) * Math.cos(l), Math.sin(l), Math.cos(a) * Math.cos(l)).multiplyScalar(r); p.lerp(tmp, ease(dt, 5)); if (s.snap) p.copy(tmp);
      cam.position.copy(c).add(p); aboveGround(cam.position, d, .3); cam.up.copy(UP); cam.lookAt(tmp.copy(c).setY(c.y + r * .1));
    } else if (s.view === 2) { cam.position.set(v.x - Math.sin(v.yaw) * .14, v.y + .2, v.z - Math.cos(v.yaw) * .14); cam.quaternion.setFromEuler(e.set(-v.pitch + .12 + s.lift, v.yaw + s.orbit, -v.roll)); fov = 72;
    } else { cam.position.set(v.x, v.y + 26 * s.zoom, v.z + .01); cam.up.set(-Math.sin(v.yaw), 0, -Math.cos(v.yaw)); cam.lookAt(c); }
    s.near = cam.position.distanceTo(t.set(v.x, v.y, v.z)); return { fov, shift: held && s.view < 2 ? innerWidth < 600 ? .02 : .19 : 0 };
  }
  function watch(dt, w, d) {                                    // follow a launch through a long lens, from beside the player
    const q = s.watch, dx = q.x - w.x, dz = q.z - w.z, L = Math.hypot(dx, dz) || 1, X = w.x - dz / L * 1.5, Z = w.z + dx / L * 1.5; cam.position.set(X, Math.max(w.y, d.ground(X, Z)) + 1.95, Z); cam.up.copy(UP); t.set(q.x, q.y, q.z); cam.lookAt(t);
    const far = cam.position.distanceTo(t), want = Math.max(9, Math.min(42, 2 * Math.atan(q.size / far) * 180 / Math.PI)); s.lens = s.lens ? s.lens + (want - s.lens) * ease(dt, 1.6) : 60; return { fov: s.lens, shift: 0 };
  }
  function walk(dt, w, d, eye) {                                // on foot: behind the shoulder, or from inside the helmet
    if (eye) { cam.position.copy(eye); cam.quaternion.setFromEuler(e.set(w.pitch || 0, w.yaw + s.orbit, 0)); s.near = .1; s.far = .6; return { fov: 70, shift: 0 }; }
    const a = w.yaw + s.orbit, l = Math.max(-.5, Math.min(1.2, .16 - (w.pitch || 0) * .9 + s.lift)), want = 3.5 * s.zoom; t.set(w.x + Math.cos(w.yaw) * .35, w.y + 1.62, w.z - Math.sin(w.yaw) * .35); const room = d.inside?.(w.x, w.z) ?? null; let r = .5;
    for (; r < want; r += .15) { const x = t.x + Math.sin(a) * Math.cos(l) * r, y = t.y + Math.sin(l) * r, z = t.z + Math.cos(a) * Math.cos(l) * r; if (y < d.ground(x, z) + .25 || (d.inside?.(x, z) ?? null) !== room || d.rocks(x, z, .22).some(o => (o.h ?? o.r) + d.ground(o.x, o.z) > y)) break; }   // stop at walls and hills
    r = Math.min(want, Math.max(.6, r - .1)); s.far = s.snap || !(s.far > 0) || r < s.far ? r : s.far + (r - s.far) * ease(dt, 4); cam.position.set(t.x + Math.sin(a) * Math.cos(l) * s.far, t.y + Math.sin(l) * s.far, t.z + Math.cos(a) * Math.cos(l) * s.far); cam.up.copy(UP); cam.lookAt(t); s.near = s.far; return { fov: 60, shift: 0 };
  }
  return { state: s, names: k => G.VIEWS[k === 'drone' || k === 'walker' ? k : 'ground'], eyes: (d, w) => s.view === 1 || !!d.inside?.(w.x, w.z),
    next(kind) { s.view = (s.view + 1) % this.names(kind).length; s.orbit = s.lift = 0; s.snap = true; return this.names(kind)[s.view]; },
    reset(view = 0) { Object.assign(s, { view, orbit: 0, lift: 0, zoom: 1, snap: true, home: null, close: 8, shake: 0 }); },
    look(dx, dy) { s.orbit -= dx * .006; s.lift = Math.max(-.2, Math.min(1.1, s.lift + dy * .004)); },
    // Assisted flying in pilot view: W is away from you and A is your left, whichever way the drone points.
    steer(v, u) { if (!u || v.kind !== 'drone' || s.view !== 1 || u.manual || s.gy === undefined) return u; const a = s.gy + s.orbit - v.yaw, c = Math.cos(a), n = Math.sin(a); return { ...u, fwd: u.fwd * c + u.right * n, right: u.right * c - u.fwd * n }; },
    bump(k) { s.shake = Math.min(.25, s.shake + k); },
    update(dt, v, d, { calm = false, held = false, eye = null } = {}) {
      if (s.snap) s.yaw = v.yaw; const land = v.kind !== 'walker' && v.kind !== 'drone'; s.sat = land && s.view === 1; const was = s.held; if (land && wild(dt, v, calm)) s.out = s.sat; else s.out = false;
      const o = land && s.held ? hold(dt, v, d, calm, s.view === 2 ? [13, 4.6, .9] : [5.6, 2.15, .9]) : v.kind === 'walker' ? s.watch ? watch(dt, v, d) : walk(dt, v, d, eye) : v.kind === 'drone' ? fly(dt, v, d, calm, held) : drive(dt, v, d, calm, eye);
      // into and out of the held view: slide from the last picture to the new one
      if (s.snap || !land || s.sat) s.mix = 0; else if (!!was !== !!s.held && s.off) { s.mix = 1; s.from = { x: s.off.x - cam.position.x + v.x, y: s.off.y - cam.position.y + v.y, z: s.off.z - cam.position.z + v.z, q: s.q0.clone() }; }
      if (s.mix > 0) { const b = s.mix * s.mix * (3 - 2 * s.mix); cam.position.x += s.from.x * b; cam.position.y += s.from.y * b; cam.position.z += s.from.z * b; cam.quaternion.slerp(s.from.q, b); s.mix = Math.max(0, s.mix - dt / (calm ? 2 : 1.2)); }
      if (land) { (s.off ||= new T.Vector3()).set(cam.position.x - v.x, cam.position.y - v.y, cam.position.z - v.z); (s.q0 ||= new T.Quaternion()).copy(cam.quaternion); }
      if (Math.abs(cam.fov - o.fov) > .01) cam.fov = s.snap || v.kind === 'drone' || v.kind === 'walker' ? o.fov : cam.fov + (o.fov - cam.fov) * ease(dt, 4);
      if (o.shift) cam.setViewOffset(innerWidth, innerHeight, 0, innerHeight * o.shift, innerWidth, innerHeight); else cam.clearViewOffset();
      const nr = v.kind === 'walker' ? .05 : .12; if (cam.near !== nr) cam.near = nr; cam.updateProjectionMatrix(); const E = G.eyeAt ||= { x: 0, y: 0, z: 0, v: 0 }; E.x = cam.position.x; E.y = cam.position.y; E.z = cam.position.z; E.v = land ? Math.hypot(v.vx, v.vz) : 0; s.snap = false; } };
};
}
