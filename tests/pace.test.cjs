// The picture size control (js/pace.js) against made-up computers: it has to find a size that holds 60 pictures a second, stay there, and leave the size alone when that does not help.
const assert = require('assert'), path = require('path'); globalThis.innerWidth = 1920; globalThis.innerHeight = 985; globalThis.devicePixelRatio = 2; globalThis.G = { settings: { quality: 'high' } }; require(path.join(__dirname, '../js/pace.js'));
const fake = gpu => { let r = 2; const c = { width: 0, height: 0 }, set = () => { c.width = 1920 * r | 0; c.height = 985 * r | 0; }; set(); const Q = {}; return { domElement: c, getPixelRatio: () => r, setPixelRatio: v => { r = v; set(); }, getContext: () => ({ getExtension: () => gpu.timer ? { TIME_ELAPSED_EXT: 1, GPU_DISJOINT_EXT: 2 } : null, QUERY_RESULT_AVAILABLE: 1, QUERY_RESULT: 2, createQuery: () => Q, deleteQuery() {}, beginQuery() {}, endQuery() {}, getParameter: () => false, getQueryParameter: (q, k) => k === 1 ? true : gpu.now * 1e6 * (gpu.lie || 1) }) }; };
// a: ms for every picture, b: ms for a million dots, js: ms of script, busy: share of late pictures that have nothing to do with the game
function drive({ a, b, js = 3, busy = 0, timer = true, lie = 1, change, secs = 90 }) {
  const g = { now: 5, timer, lie }, P = G.makePace(fake(g)); G.thrift = 0; let seed = 1; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647, seen = []; P.fit('w' + rnd(), 2); let late = 0, moves = 0, was = P.ratio, lateEnd = 0;
  for (let i = 0; i < secs * 60; i++) { if (change && i === change.at * 60) ({ a, b, js, busy } = { a, b, js, busy, ...change }); g.now = a + b * G.dots.w * G.dots.h / 1e6; const need = Math.max(g.now, js), over = need > 16.2 || rnd() < busy, ms = over ? 16.67 * Math.max(2, Math.ceil(need / 16.67)) : 16.67; P.begin(); P.end(); P.step(ms, js); if (over) { late++; if (i > secs * 40) lateEnd++; } if (P.ratio !== was) { moves++; was = P.ratio; } if (i % 60 === 0) seen.push(+P.ratio.toFixed(2)); }
  return { ratio: P.ratio, late, lateEnd: lateEnd / (secs * 20), moves, thrift: G.thrift, seen }; }
const show = (n, r) => { console.log(n.padEnd(44), 'size', r.ratio.toFixed(2), 'late', r.late, 'late at the end', (r.lateEnd * 100).toFixed(1) + '%', 'changes', r.moves, 'thrift', r.thrift); if (process.env.V) console.log(r.seen.join(' ')); return r; };
let r = show('fast chip', drive({ a: 2, b: .8 })); assert(r.ratio > 1.99 && r.late < 5);
for (const timer of [true, false]) { r = show('middle chip, timer ' + timer, drive({ a: 4, b: 2.6, timer })); assert(r.ratio > 1.2 && r.ratio < 1.75 && r.lateEnd < .02, JSON.stringify(r)); }
r = show('timer reads four times too much', drive({ a: 2, b: .8, lie: 4 })); assert(r.ratio > 1.9);
r = show('timer reads far too little', drive({ a: 4, b: 2.6, lie: .1 })); assert(r.lateEnd < .03 && r.moves < 60);
r = show('old laptop', drive({ a: 6, b: 6, js: 7 })); assert(r.lateEnd < .03 && r.ratio >= .7);
r = show('script too slow', drive({ a: 3, b: 1, js: 19 })); assert(r.thrift === 2 && r.ratio > 1.2, JSON.stringify(r));
r = show('another program disturbs, 15% late', drive({ a: 3, b: 1, busy: .15 })); assert(r.ratio > 1.2, 'a smaller picture does not help here');
r = show('chip gets slower after 20 s', drive({ a: 3, b: 1.2, change: { at: 20, a: 6, b: 3.4 } })); assert(r.lateEnd < .02);
r = show('chip gets free again after 20 s', drive({ a: 6, b: 4, change: { at: 20, a: 2, b: .8 } })); assert(r.ratio > 1.8);
r = show('30 pictures a second to save the battery', drive({ a: 2, b: .8, busy: 1 })); assert(r.ratio > 1.2);
console.log('pace: ok');
