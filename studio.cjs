// The film studio: serves a game folder, opens it in Chrome with stage.page.js and shots.page.js, and films shots into files without real time.
const http = require('http'), fs = require('fs'), path = require('path'), { spawn } = require('child_process');
const mime = { html: 'text/html', js: 'text/javascript', css: 'text/css', png: 'image/png', jpg: 'image/jpeg', json: 'application/json' };
exports.open = async (game, { w = 1920, h = 1080 } = {}) => {
  game = path.resolve(game); const sinks = new Map(), { chromium } = require(require.resolve('playwright-core', { paths: [game, path.join(__dirname, '../trailer')] }));
  const srv = http.createServer((q, r) => {
    const u = new URL(q.url, 'http://x');
    if (u.pathname === '/__frame') { const s = sinks.get(u.searchParams.get('shot')), l = []; q.on('data', d => l.push(d)); q.on('end', async () => { try { await s(Buffer.concat(l)); r.writeHead(200); } catch (e) { console.error(e.message); r.writeHead(500); } r.end(); }); return; }
    const f = path.join(game, decodeURIComponent(u.pathname) === '/' ? 'index.html' : decodeURIComponent(u.pathname)); if (!f.startsWith(game) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { 'content-type': mime[f.split('.').pop()] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r); });
  await new Promise(ok => srv.listen(0, '127.0.0.1', ok)); const url = `http://127.0.0.1:${srv.address().port}/`;
  const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--mute-audio', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'] });
  const page = async (size = [w, h], hash = '', ctx) => { ctx ||= await b.newContext({ viewport: { width: size[0], height: size[1] }, deviceScaleFactor: 1 }); const p = await ctx.newPage(); await p.setViewportSize({ width: size[0], height: size[1] }); p.setDefaultTimeout(180000);
    p.on('pageerror', e => console.log('  page error:', e.message)); p.on('console', m => m.type() === 'error' && !/WebGL|GPU stall|404/.test(m.text()) && console.log('  console:', m.text().slice(0, 300)));
    await p.addInitScript({ path: __dirname + '/stage.page.js' }); await p.addInitScript({ path: __dirname + '/shots.page.js' }); await p.goto(url + hash); await p.waitForFunction(() => !!(window.__t && window.G?.THREE && __t.cams), null, { polling: 50 }); return p; };
  // raw pictures (bottom row first, as WebGL gives them) -> a file
  const sink = (name, file, [W, H], out, flip = true) => { const ff = spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-r', '60', '-i', '-', ...(flip ? ['-vf', 'vflip' + (out.vf ? ',' + out.vf : '')] : out.vf ? ['-vf', out.vf] : []), ...out.args, file], { stdio: ['pipe', 'inherit', 'inherit'] }); let n = 0; const end = new Promise((ok, no) => ff.on('exit', c => c ? no(Error('ffmpeg ' + c)) : ok(n)));
    ff.stdin.on('error', () => {}); sinks.set(name, d => { if (d.length !== W * H * 4) throw Error('odd frame ' + d.length); n++; return new Promise(ok => ff.stdin.write(d, ok)); }); return () => { sinks.delete(name); ff.stdin.end(); return end; }; };
  // page pictures with the game's own signs over them (name tags, start lights) -> a file
  const pngs = (file, out) => { const ff = spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'image2pipe', '-c:v', 'png', '-r', '60', '-i', '-', ...(out.vf ? ['-vf', out.vf] : []), ...out.args, file], { stdio: ['pipe', 'inherit', 'inherit'] }), end = new Promise((ok, no) => ff.on('exit', c => c ? no(Error('ffmpeg ' + c)) : ok())); ff.stdin.on('error', () => {}); return { put: d => new Promise(ok => ff.stdin.write(d, ok)), end: () => { ff.stdin.end(); return end; } }; };
  // films one shot; `out` gives the ffmpeg side. Returns what the sound needs.
  const film = async (name, file, [W, H], out, skip = 1) => {
    const p = await page([W, H]); try { const i = await p.evaluate(n => STAGE.setup(n), name), N = Math.round(i.dur * 60); if (i.err.length) throw Error(i.err[0]);
      if (await p.evaluate(n => !!SHOTS[n].hud, name)) { const o = pngs(file, out); for (let k = 0; k < N; k++) { await p.evaluate(k => STAGE.step(k), k); if (k % skip === 0) await o.put(await p.screenshot({ type: 'png' })); } await o.end(); }
      else { const end = sink(name, file, [W, H], out), e = await p.evaluate(([n, N, k, W]) => STAGE.film(n, 0, N, k, W > 1000), [name, N, skip, W]); await end(); if (e.length) throw Error(e[0]); }
      return await p.evaluate(() => ({ tele: STAGE.tele, hits: STAGE.hits, ears: STAGE.ears, world: __t.world?.id, note: STAGE.note, info: STAGE.info, dur: STAGE.cur.dur })); } finally { await p.close(); } };
  // two pages in one online race, filmed in step
  const duo = async (files, [W, H], out, skip = 1, after = 1.5) => {
    const A = await page([W, H]), B = await page([W, H], '', A.context()), P = [A, B], all = (f, a) => Promise.all(P.map((p, i) => p.evaluate(f, a?.[i]))), step = () => all(() => STAGE.tick(1 / 60));
    const till = async (f, what) => { for (let i = 0; i < 6000; i++) { await step(); if ((await all(f)).every(Boolean)) return; await new Promise(r => setTimeout(r, 8)); } throw Error('online: ' + what + ' ' + JSON.stringify(await all(() => [__t.ui.screen, __t.errors]))); };
    try { await all(async ([n, c]) => { STAGE.settings({ name: n, color: c }); await STAGE.netPatch(); STAGE.seed(n.length * 77); }, [['Ann', '#e6542c'], ['Bo', '#2f7fd6']]);
      await A.evaluate(() => { STAGE.H.netHost[0](); }); await step(); await B.evaluate(() => { location.hash = '#room=PLANETRACERS'; }); await till(() => __t.net?.room?.players.length === 2, 'lobby');
      await A.evaluate(() => { STAGE.H.netSetup[0]({ event: 'circuit-gp' }); STAGE.H.netSetup[0]({ bots: 3 }); }); await B.evaluate(() => STAGE.H.netMe[0]({ ready: true })); await till(() => __t.net.room.players.every(p => p.host || p.ready), 'ready');
      await A.evaluate(() => STAGE.H.netStart[0]()); await till(() => __t.run?.net && __t.ui.playing && __t.run.net.time() > 0, 'start'); const shots = ['annView', 'boView'];
      await all(([d, g]) => { STAGE.blind(true); __t.auto = .95; duoLane(STAGE, d, g); }, [[1.4, -8], [-1.4, 8]]); for (let i = 0; i < 3000; i++) { await step(); if (await A.evaluate(() => Math.min(...__t.run.ev.units.filter(u => u.driver).map(u => u.sx)) > 400)) break; } await all(([d, b]) => duoGo(STAGE, d, b), [[1.4, 41], [-1.4, 28]]);
      const durs = await all(async n => { STAGE.hook(); await STAGE.setup(n); return SHOTS[n].dur; }, shots); for (let i = 0; i < after * 60 - 40; i++) await step(); await all(() => { STAGE.blind(false); STAGE.tele = []; STAGE.hits = []; }); for (let i = 0; i < 40; i++) await all(i => { STAGE.t = (i - 40) / 60; STAGE.tick(1 / 60); }, [i, i]);
      const o = files.map(f => pngs(f, out)), N = Math.round(durs[0] * 60); for (let k = 0; k < N; k++) { await all(k => STAGE.step(k), [k, k]); if (k % skip === 0) for (let j = 0; j < 2; j++) await o[j].put(await P[j].screenshot({ type: 'png' })); } await Promise.all(o.map(q => q.end()));
      return await A.evaluate(() => ({ tele: STAGE.tele.filter(r => r.t >= -1), hits: STAGE.hits.filter(h => h[0] >= 0), world: 'earth', dur: STAGE.cur.dur, note: __t.run.ev.units.map(u => [u.name, u.sx]) })); } finally { await A.context().close(); } };
  return { film, duo, url, b, page, sink, sinks, close: async () => { await b.close(); srv.close(); } };
};
