// Pictures of crashes: node tests/collide.shot.cjs <out dir> [scene names...]
const path = require('path'), fs = require('fs'), http = require('http'), root = path.join(__dirname, '..'), nm = path.join(root, 'node_modules'), { chromium } = require(path.join(nm, 'playwright-core'));
const [, , out = 'shots/crash', ...want] = process.argv, MT = { html: 'text/html', js: 'text/javascript', cjs: 'text/javascript', png: 'image/png' }; fs.mkdirSync(out, { recursive: true });
const s = http.createServer((q, r) => { const u = q.url.split('?')[0], f = u.startsWith('/three/') ? path.join(nm, u) : path.join(root, u); if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': MT[f.split('.').pop()] || 'application/octet-stream' }); r.end(fs.readFileSync(f)); }).listen(0, '127.0.0.1', async () => {
  const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] }), p = await b.newPage({ viewport: { width: 1280, height: 720 } });
  p.on('console', m => m.type() === 'error' && !/404/.test(m.text()) && console.log('error', m.text().slice(0, 900))); p.on('pageerror', e => console.log('PAGEERR', e.message));
  const B = 'buggy', Q = 'quad';
  // cars [kind, x, z, yaw, speed], [seconds to run, inputs], camera [car, distance, angle, height angle]
  const S = { rear: [[[B, 0, 0, 0, 24], [B, .5, -6, 0, 12]], [1.2, []], [0, 11, 2.2, .3]], side: [[[B, 0, 0, 0, 22], [Q, .3, -6, 1.57, 0]], [.8, []], [0, 10, 1.6, .3]], quad: [[[Q, 0, 0, 0, 20], [Q, .3, -5, 0, 8]], [1.2, []], [0, 8, 2.2, .3]] };
  await p.goto(`http://127.0.0.1:${s.address().port}/tests/collide.view.html?w=${process.env.WORLD || 'earth'}`); await p.waitForFunction(() => window.ready, null, { timeout: 60000 });
  for (const n of want.length ? want : Object.keys(S)) { const info = await p.evaluate(([cars, [t, u], cam]) => { setup(cars); const r = run(t, u); look(...cam); return r; }, S[n]); await p.screenshot({ path: path.join(out, n + '.png') }); console.log(n + '\n     ' + info); }
  await b.close(); s.close(); });
