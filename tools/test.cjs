// Runs every test that needs no browser, three at a time. npm test
const { spawn } = require('child_process'), path = require('path'), root = path.join(__dirname, '..');
const list = ['pace', 'worlds', 'vehicles', 'collide', 'walker', 'walker.crowd', 'race', 'net', 'net hosts', 'places', 'mining moon', 'mining mars', 'mining titan', 'works', 'travel', 'story', 'story.tour', 'crash', ...['mars', 'moon', 'earth', 'titan', 'proxima'].map(w => 'explore ' + w)]
  .map(q => { const [n, ...a] = q.split(' '); return { name: q, args: [`tests/${n}${/crowd/.test(n) ? '' : '.test'}.cjs`, ...a] }; });
let failed = 0;
const run = t => new Promise(done => { const t0 = Date.now(), p = spawn(process.execPath, t.args, { cwd: root }); let out = ''; p.stdout.on('data', d => out += d); p.stderr.on('data', d => out += d);
  p.on('close', code => { if (code) failed++; console.log(`${code ? 'FAIL' : 'ok  '} ${t.name.padEnd(16)} ${((Date.now() - t0) / 1000).toFixed(0)} s`); if (code) console.log(out.trim().split('\n').slice(-15).join('\n')); done(); }); });
Promise.all([0, 1, 2].map(async () => { while (list.length) await run(list.shift()); })).then(() => { console.log(failed ? `${failed} failed` : 'All passed'); process.exit(failed ? 1 : 0); });
