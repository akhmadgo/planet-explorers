// Shared by the collision tests and pictures: a flat test ground and a vehicle rolling on it.
{ const G = globalThis.G;
  G.testBed = ({ h = () => 0, mu = 1.3, soft = 0, roll = .012 } = {}) => ({ ground: h, normal: () => [0, 1, 0], surface: () => ({ mu, roll, soft }), rocks: () => [], HALF: 1e9 });
  G.testEarth = { g: 9.81, rho: 1.2, a: 344, wind: 0 };
  G.testCar = (kind, x, z, yaw, speed = 0, data = G.testBed(), env = G.testEarth) => { const v = G.makeVehicle(kind, { data, env, seed: 1 }); v.reset(x, z, yaw); v.vx = -Math.sin(yaw) * speed; v.vz = -Math.cos(yaw) * speed; for (const w of v.wheels) w.omega = speed / w.r; v.pose(); return v; };
}
