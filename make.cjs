// node make.cjs <game folder> [out folder] [--no-online] [--low] [--only=name,name] [--cut]      run it through ../turn.cjs
// Films the game shot by shot, plays each shot's sound through the game's own js/audio.js, composes the track, writes captions and joins it all.
// Result: <out>/planet-racers-trailer.mp4, poster.jpg, contact.jpg.   --low: 640x360 test.  --only: film just these again.  --cut: film nothing, join what is there.
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process'), M = require('./music.cjs'), wav = require('./wav.cjs');
const av = process.argv.slice(2), flag = n => { const a = av.find(a => a === '--' + n || a.startsWith('--' + n + '=')); return a && (a.split('=')[1] || true); }, [game, outDir = __dirname + '/out'] = av.filter(a => !a.startsWith('--'));
const low = !!flag('low'), H = low ? 360 : 1080, W = low ? 640 : 1920, TAKES = `${__dirname}/work/takes${low ? '-low' : ''}`, online = !flag('no-online'), BEAT = M.BEAT, SR = 48000; fs.mkdirSync(TAKES, { recursive: true }); fs.mkdirSync(outDir, { recursive: true });
// ---------- the cut: [take, beats, from second, game sound level] ----------
const SIDE = { l: 110, b: 100 };
const CUT = [
  ['hookC', 4, .1, 1.1], ['hookB', 4, .1, 1.2],
  ['lights', 8, .0, .9],
  ['wheel', 4, .1, .7], ['cockpit', 4, .2, 1.1], ['side2', 3, .25, 1.3], ['pit', 5, .35, .9],
  ['crash', 6, 0, 2],
  ...(online ? [['duo', 8, .1, .7]] : []),
  ['moon', 4, .1, 1], ['marsJ', 3, .35, 1], ['drone', 3, .75, 1], ['titan', 4, .2, 1], ['launch', 3, .5, 1], ['star', 3, .3, 1],
  ['end', 10, .1, .35]
];
const at = n => { let b = 0; for (const c of CUT) { if (c[0] === n) return b; b += c[1]; } return null; }, len = n => CUT.find(c => c[0] === n)[1], beats = CUT.reduce((a, c) => a + c[1], 0), DUR = beats * BEAT;
// captions: [id, first take, beats after it, beats long, html]
const cap = (...l) => l.map(t => `<b>${t}</b>`).join('<br>');
const CAPS = [
  ['c1', 'hookC', 0, 8, cap('Single-seater racing in your browser')], ['c2', 'lights', 4.5, 3.5, cap('Five rivals')], ['c3', 'wheel', .25, 3.75, cap('Wheel to wheel')], ['c4', 'pit', .25, 4.75, cap('Pit stops')], ['c5', 'crash', 2, 4, cap('Crashes break parts')],
  ...(online ? [['c6', 'duo', .25, 3.75, cap('Race your friends live'), 'mid'], ['c6b', 'duo', 4, 4, cap('Send a link. No account.'), 'mid']] : []),
  ['c7', 'moon', 0, 4, cap('Then race on the Moon')], ['c8', 'marsJ', 0, 3, cap('Mars')], ['c9', 'drone', 0, 3, cap('Fly a drone')], ['c10', 'titan', 0, 4, cap('Titan')], ['c11', 'launch', 0, 3, cap('Take off')], ['c12', 'star', 0, 3, cap('Reach another star')],
  ['end', 'end', 1, 9, `<h1>Planet racers</h1><h2>Free in your browser</h2><h3>akhmadgo.github.io/planet-racers</h3><p>Open source. Filmed in the game with extra cameras.</p>`, 'end']
];
const ff = a => execFileSync('ffmpeg', ['-v', 'error', '-y', ...a], { stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 1 << 30 });
const TAKE = { args: ['-c:v', 'libx264rgb', '-preset', 'veryfast', '-crf', '8', '-g', '30', '-pix_fmt', 'rgb24'] };

async function film() {
  const st = await require('./studio.cjs').open(game), only = flag('only') && String(flag('only')).split(','), t0 = Date.now();
  try {
    const L = [...new Set(CUT.map(c => c[0]))].filter(n => !only || only.includes(n)).sort((a, b) => (b === 'duo') - (a === 'duo'));
    const one = async n => { const t = Date.now(), d = n === 'duo' ? await st.duo([`${TAKES}/ann.mkv`, `${TAKES}/bo.mkv`], [W / 2, H], TAKE) : await st.film(n, `${TAKES}/${n}.mkv`, [W, H], TAKE); fs.writeFileSync(`${TAKES}/${n}.json`, JSON.stringify(d)); console.log(`${n} filmed in ${((Date.now() - t) / 1000).toFixed(0)} s`); };
    await Promise.all([0, 1].map(async () => { while (L.length) { const n = L.shift(); try { await one(n); } catch (e) { console.log(`${n} once more: ${e.message.slice(0, 200)}`); await one(n); } } }));
    // sounds of the scenes
    const p = await st.page([320, 180]); await p.addScriptTag({ path: __dirname + '/sound.page.js' });
    for (const [n, b, from] of CUT) { if (only && !only.includes(n)) continue; const d = JSON.parse(fs.readFileSync(`${TAKES}/${n}.json`)); if (!d.tele.length) { fs.rmSync(`${TAKES}/${n}.f32`, { force: true }); continue; } const s = await p.evaluate(([d, l]) => SOUND(d, l), [d, d.dur]); fs.writeFileSync(`${TAKES}/${n}.f32`, Buffer.from(s, 'base64')); }
    // captions, in the game's own font, as transparent pictures
    await p.setViewportSize({ width: 1920, height: 1080 });
    for (const [id, , , , html, kind = ''] of CAPS) { await p.evaluate(async ([h, k]) => { const L = [...document.querySelectorAll('link[rel=stylesheet]')].filter(l => /barlow/i.test(l.href)).map(l => l.outerHTML).join('');
      document.documentElement.className = ''; document.head.innerHTML = `${L}<style>
      *{margin:0;box-sizing:border-box}html,body{background:transparent!important;width:1920px;height:1080px;overflow:hidden;font-family:Barlow,sans-serif;color:#fff}
      .c{position:absolute;left:100px;bottom:92px;line-height:1.28}.c b{display:inline-block;font-weight:700;font-size:104px;letter-spacing:-.01em;background:rgba(18,20,24,.86);padding:0 32px 12px;margin-bottom:10px;border-left:14px solid #e6542c}.c i{display:inline-block;font-style:normal;font-weight:600;font-size:64px;background:rgba(18,20,24,.86);padding:2px 32px 10px;border-left:14px solid #2f7fd6}
      .mid{left:0;right:0;text-align:center;bottom:56px}.mid b,.mid i{border:0;border-radius:0}.mid b{border-bottom:10px solid #e6542c}
      .end{inset:0;background:linear-gradient(90deg,rgba(12,14,18,.9),rgba(12,14,18,.78) 46%,rgba(12,14,18,0) 78%);padding:236px 0 0 110px;line-height:1.1}h1{font-size:176px;font-weight:700;letter-spacing:-.02em;border-left:18px solid #e6542c;padding-left:36px}h2{font-size:84px;font-weight:600;margin:44px 0 0 54px}h3{display:inline-block;font-size:66px;font-weight:700;margin:40px 0 0 54px;background:#e6542c;padding:14px 30px 18px}p{font-size:44px;font-weight:600;margin:70px 0 0 54px;opacity:.85}</style>`;
      document.body.innerHTML = `<div class="c ${k}">${h}</div>`; for (let i = 0; i < 80 && !(await Promise.all([600, 700].map(w => document.fonts.load(`${w} 60px Barlow`)))).every(f => f.length); i++) await new Promise(r => setTimeout(r, 50)); await document.fonts.ready; await new Promise(r => setTimeout(r, 60)); }, [html, kind]); await p.screenshot({ path: `${TAKES}/${id}.png`, omitBackground: true }); }
    console.log('fonts: ' + await p.evaluate(() => [...document.fonts].filter(f => f.status === 'loaded').map(f => f.family + f.weight).join())); console.log(`filming took ${((Date.now() - t0) / 60000).toFixed(1)} min`);
  } finally { await st.close(); }
}

function sound() {
  const secs = [{ style: 'hook', beats: 8, chords: ['Em', 'C'], lead: [[0, 1.5, 76], [1.5, 1.5, 79], [3, 1, 78], [4, 1.5, 76], [5.5, 1.5, 74], [7, 1, 71]] }, { style: 'wait', beats: 4, go: 3.75, ticks: [] },
    { style: 'drive', beats: at('crash') - 12 + 1, chords: ['Em', 'Em', 'C', 'D', 'Em', 'C'], arp: true, lead: [[4, 1.5, 76], [5.5, 1.5, 79], [7, 1, 83], [8, 1.5, 81], [9.5, 1.5, 79], [11, 1, 78], [12, 3, 76], [16, 1.5, 79], [17.5, 1.5, 78], [19, 1, 74]] }, { style: 'drop', beats: 5, rise: 2 },
    ...(online ? [{ style: 'drive', beats: 8, chords: ['C', 'D'], arp: true, lead: [[0, 1.5, 79], [1.5, 1.5, 76], [3, 1, 79], [4, 1.5, 81], [5.5, 1.5, 78], [7, 1, 74]], rise: 3 }] : []),
    { style: 'space', beats: at('end') - at('moon'), chords: ['Em', 'C', 'G', 'D', 'C'], lead: [[0, 3, 83], [3, 1, 81], [4, 3, 79], [7, 1, 76], [8, 3, 74], [11, 1, 79], [12, 3, 78], [15, 1, 74], [16, 2, 76], [18, 2, 78]], rise: 3 }, { style: 'end', beats: len('end') }];
  const N = Math.round(DUR * SR), m = M.render(secs), out = { L: new Float32Array(N), R: new Float32Array(N) }, sfx = { L: new Float32Array(N), R: new Float32Array(N) }; let b = 0;
  for (const [n, k, from, g] of CUT) { const i0 = Math.round(b * BEAT * SR), L = Math.round(k * BEAT * SR), F = Math.round(from * SR), f = `${TAKES}/${n}.f32`; b += k; if (!fs.existsSync(f)) continue; const q = fs.readFileSync(f), d = new Float32Array(q.buffer.slice(q.byteOffset, q.byteOffset + q.length)), fi = .006 * SR, fo = .012 * SR;
    for (let i = 0; i < L && F + i < d.length / 2 && i0 + i < N; i++) { const e = Math.min(1, i / fi, (L - i) / fo) * g; sfx.L[i0 + i] += d[(F + i) * 2] * e; sfx.R[i0 + i] += d[(F + i) * 2 + 1] * e; } }
  // the music steps back a little when the cars are loud, and fully for the crash and the start
  let env = 0; const quiet = [[12, 13, .85], [at('crash') + 1, at('crash') + 5, 1.7]]; for (let i = 0; i < N; i++) { const a = Math.max(Math.abs(sfx.L[i]), Math.abs(sfx.R[i])); env += (a - env) * (a > env ? .002 : .00012); const bt = i / SR / BEAT, q = quiet.find(q => bt >= q[0] && bt < q[1]), g = .52 * (1 - .35 * Math.min(1, env * 1.6)) * (q ? q[2] : 1); out.L[i] = Math.tanh(m.L[i] * g + sfx.L[i] * .85); out.R[i] = Math.tanh(m.R[i] * g + sfx.R[i] * .85); const end = Math.min(1, (N - i) / (.35 * SR)); out.L[i] *= end; out.R[i] *= end; }
  wav.write(`${TAKES}/mix.wav`, out); wav.write(`${TAKES}/music.wav`, m); wav.write(`${TAKES}/sfx.wav`, sfx);
  // loudness: measure, then one fixed gain and a limiter
  const meas = f => { const r = require('child_process').spawnSync('ffmpeg', ['-hide_banner', '-i', f, '-af', 'ebur128=peak=true', '-f', 'null', '-'], { encoding: 'utf8' }).stderr; const t = r.slice(r.lastIndexOf('Summary')); return { I: +/I:\s+(-?[\d.]+)/.exec(t)[1], TP: +/Peak:\s+(-?[\d.]+)/.exec(t)[1] }; };
  let g = -14 - meas(`${TAKES}/mix.wav`).I; for (let k = 0; k < 4; k++) { ff(['-i', `${TAKES}/mix.wav`, '-af', `volume=${g}dB,aresample=192000,alimiter=limit=0.79:attack=2:release=60:level=disabled,aresample=48000`, '-c:a', 'pcm_f32le', `${TAKES}/master.wav`]); const r = meas(`${TAKES}/master.wav`); console.log('sound', r); if (Math.abs(r.I + 14) < .15) break; g += -14 - r.I; }
}

function join() {
  const inp = [], fl = [], f6 = v => v.toFixed(6), sc = H / 1080; let n = 0; const add = (...a) => { inp.push(...a); return n++; };
  const seg = CUT.map(([t, k, from], i) => { const fr = Math.round(k * BEAT * 60), a = Math.round(from * 60), cutf = `trim=start_frame=${a}:end_frame=${a + fr},setpts=PTS-STARTPTS`; if (t === 'duo') { const x = add('-i', `${TAKES}/ann.mkv`), y = add('-i', `${TAKES}/bo.mkv`); fl.push(`[${x}]${cutf}[d${i}a];[${y}]${cutf}[d${i}b];[d${i}a][d${i}b]hstack,drawbox=x=${W / 2 - Math.round(6 * sc)}:y=0:w=${Math.round(12 * sc)}:h=${H}:color=white:t=fill,setsar=1[s${i}]`); } else { const x = add('-i', `${TAKES}/${t}.mkv`); fl.push(`[${x}]${cutf},setsar=1[s${i}]`); } return `[s${i}]`; });
  fl.push(`${seg.join('')}concat=n=${seg.length}:v=1:a=0,fps=60[v0]`); let v = 'v0';
  CAPS.forEach(([id, take, off, long, , kind], i) => { const a = (at(take) + off) * BEAT, l = long * BEAT, x = add('-loop', '1', '-framerate', '60', '-t', f6(l), '-i', `${TAKES}/${id}.png`), first = a === 0, fin = kind === 'end' ? .3 : .1; fl.push(`[${x}]format=rgba,scale=${W}:${H}${first ? '' : `,fade=in:st=0:d=${fin}:alpha=1`}${kind === 'end' ? '' : `,fade=out:st=${f6(l - .084)}:d=0.084:alpha=1`},setpts=PTS+${f6(a)}/TB[k${i}]`); fl.push(`[${v}][k${i}]overlay=x='${kind || first ? 0 : `-${Math.round(46 * sc)}*pow(max(0,1-(t-${f6(a)})/.2),3)`}':y=0:format=gbrp:eof_action=pass:enable='between(t,${f6(a - .004)},${f6(a + l - .012)})'[w${i}]`); v = 'w' + i; });
  fl.push(`[${v}]scale=out_color_matrix=bt709:out_range=tv:flags=accurate_rnd+full_chroma_int,format=yuv420p[out]`); const A = add('-i', `${TAKES}/master.wav`), file = `${outDir}/planet-racers-trailer${low ? '-low' : ''}.mp4`;
  ff([...inp, '-filter_complex', fl.join(';'), '-map', '[out]', '-map', `${A}:a`, '-r', '60', '-frames:v', String(Math.round(DUR * 60)), '-c:v', 'libx264', '-profile:v', 'high', '-level', '4.2', '-preset', low ? 'fast' : 'slow', '-crf', '17', '-maxrate', '24M', '-bufsize', '36M', '-g', '60', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv', '-c:a', 'aac', '-b:a', '256k', '-ar', '48000', '-ac', '2', '-movflags', '+faststart', file]);
  ff(['-ss', '0.9', '-i', file, '-frames:v', '1', '-q:v', '2', '-update', '1', `${outDir}/poster.jpg`]); const cells = Math.ceil(DUR * 2); ff(['-i', file, '-vf', `fps=2,scale=480:-2,tile=8x${Math.ceil(cells / 8)}:padding=4`, '-frames:v', '1', '-q:v', '3', '-update', '1', `${outDir}/contact.jpg`]); console.log(`${file}  ${DUR.toFixed(1)} s  ${(fs.statSync(file).size / 1e6).toFixed(1)} MB`);
}
(async () => { if (!flag('cut')) await film(); sound(); join(); process.exit(); })().catch(e => { console.error(e); process.exit(1); });
