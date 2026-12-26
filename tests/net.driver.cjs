// A simple driver for the online browser test: looks at the race and says where to steer and how fast. Holds W, taps A and D, presses R when stuck,
// and turns back for a gate it missed, as the game asks. Runs in Node (net.end.cjs) and as a script in the page (net.browser.cjs).
module.exports = ev => {
  const v = ev.player, L = ev.line, u = ev.units.find(q => q.player), sp = v.speed, ahead = 7 + sp * .75, n = L.length, i = Math.round(u.i / 2), near = Math.round((ahead + sp * 1.6) / 6);
  const to = q => { const a = Math.atan2(-(q[0] - v.x), -(q[1] - v.z)) - v.yaw; return Math.atan2(Math.sin(a), Math.cos(a)); };
  let k = L[(i + Math.max(1, Math.round(ahead / 6))) % n], far = L[(i + near) % n], top = 99;
  if (u.missed) {                                          // first to a point 24 m before the gate, then through its middle
    const g = ev.gates[u.next], fx = -Math.sin(g.yaw), fz = -Math.cos(g.yaw), side = (v.x - g.x) * fx + (v.z - g.z) * fz, back = [g.x - fx * 24, g.z - fz * 24]; if (u !== ev.missFor?.u || g !== ev.missFor.g) ev.missFor = { u, g, in: false };
    if (Math.hypot(back[0] - v.x, back[1] - v.z) < 9) ev.missFor.in = true; else if (side > 3) ev.missFor.in = false; k = far = ev.missFor.in ? [g.x + fx * 4, g.z + fz * 4] : back; top = 8;
  } else ev.missFor = null;
  return { st: ev.state, a: to(k), f: Math.abs(to(far)), top, sp, down: v.state === 'crashed' || v.q && 1 - 2 * (v.q[0] ** 2 + v.q[2] ** 2) < .35, missed: !!u.missed, passed: u.passed, x: v.x, z: v.z, done: !!ev.result };
};
