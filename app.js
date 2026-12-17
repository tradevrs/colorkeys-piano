/* model loader, kept inside app.js so ad blockers cannot block it as a separate file */
/* Loads the piano model and piano sounds in small pieces: tries again when a piece fails, and has a second way in when the first is blocked. */
(function () {
  'use strict';
  var MAN = {"model":{"n":14,"size":30672438,"files":[["wasm",0,5095569,1],["ortjs",5095569,95010,1],["ortmjs",5190579,15455,1],["score",5206034,253516,1],["attr",5459550,1606036,1],["win",7065586,89049,1],["mel",7154635,7510,1],["core",7162145,23510293,1]]},"piano":{"n":1,"size":600841,"files":[["105",0,32644,0],["21",32644,48527,0],["27",81171,48527,0],["33",129698,48527,0],["39",178225,48527,0],["45",226752,48527,0],["51",275279,48527,0],["57",323806,48527,0],["63",372333,32644,0],["69",404977,32644,0],["75",437621,32644,0],["81",470265,32644,0],["87",502909,32644,0],["93",535553,32644,0],["99",568197,32644,0]]}}, wait = {};
  window.__part = function (n, i, d) { var k = n + '-' + i; if (wait[k]) wait[k](d); };
  function pause(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function b64(t) { if (Uint8Array.fromBase64) return Uint8Array.fromBase64(t); var n = t.length, o = new Uint8Array(n / 4 * 3 - (t.slice(-2) === '==' ? 2 : t.slice(-1) === '=' ? 1 : 0)), p = 0; for (var i = 0; i < n; i += 65536) { var s = atob(t.slice(i, i + 65536)); for (var j = 0; j < s.length; j++) o[p++] = s.charCodeAt(j); } return o; }
  function byTag(k) { return new Promise(function (ok, no) { var s = document.createElement('script'), t = setTimeout(function () { end(); no(new Error('slow')); }, 120000); function end() { clearTimeout(t); delete wait[k]; s.remove(); } wait[k] = function (d) { end(); ok(d); }; s.onerror = function () { end(); no(new Error('blocked')); }; s.src = 'pack/' + k + '.js'; document.head.appendChild(s); }); }
  function byFetch(k) { return fetch('pack/' + k + '.js').then(function (r) { if (!r.ok) throw new Error('status ' + r.status); return r.text(); }).then(function (t) { var a = t.indexOf(',"'), b = t.lastIndexOf('"'); if (a < 0 || b <= a) throw new Error('unexpected answer'); return t.slice(a + 2, b); }); }
  // pieces are kept in this browser, so the model only downloads once
  var BOX = 'piano-model-v2';
  async function saved(k) { try { var r = await (await caches.open(BOX)).match('pack/' + k); return r ? new Uint8Array(await r.arrayBuffer()) : null; } catch (e) { return null; } }
  async function save(k, b) { try { await (await caches.open(BOX)).put('pack/' + k, new Response(b)); } catch (e) {} }
  try { caches.delete('piano-model-v1').catch(function () {}); } catch (e) {}
  async function piece(n, i) { var err, k = n + '-' + i, m = MAN[n], size = Math.min(2250000, m.size - i * 2250000), b = await saved(k); if (b && b.length === size) return b; for (var a = 0; a < 6; a++) { try { b = b64(await (a % 2 ? byFetch : byTag)(k)); if (b.length !== size) throw new Error('the download was cut short'); await save(k, b); return b; } catch (e) { err = e; await pause(300 * (a + 1)); } } throw new Error('Part ' + (i + 1) + ' of the piano model would not download (' + (err && err.message || err) + '). Check your connection and try again.'); }
  async function gunzip(b) { return new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()); }
  var kept = {}; // pieces already here survive a failed attempt
  window.loadPack = async function (n, tick) {
    var m = MAN[n], all = new Uint8Array(m.size), S = 2250000, next = 0, done = 0, out = {}; kept[n] = kept[n] || [];
    async function run() { while (next < m.n) { var i = next++; if (!kept[n][i]) kept[n][i] = await piece(n, i); done++; if (tick) tick(done / m.n); } }
    await Promise.all([run(), run(), run()]); kept[n].forEach(function (p, i) { all.set(p, i * S); });
    for (var j = 0; j < m.files.length; j++) { var f = m.files[j], b = all.slice(f[1], f[1] + f[2]); out[f[0]] = f[3] ? await gunzip(b) : b; }
    kept[n] = null; return out;
  };
})();

(function () {
  'use strict';
  var $ = function (i) { return document.getElementById(i); }, P = Player, NS = 'http://www.w3.org/2000/svg', app = $('app');
  var HC = { R: '#5cc1ff', L: '#ffce5a' }, S = { notes: [], score: null, name: '', sys: [], parts: [], look: 3, shift: 0, bpm: null, busy: false, loopOn: false, lit: [], lastSys: -1, job: 0, demo: null, range: null };
  var css = getComputedStyle.bind(window);

  // ================= opening a song =================
  function say(t, p, f) { $('again').hidden = true; $('msg').hidden = !t; if (!t) return; $('msgT').textContent = t; $('msgP').textContent = p || ''; $('prog').hidden = f == null; if (f != null) $('prog').firstElementChild.style.width = Math.round(f * 100) + '%'; }
  function db() { return new Promise(function (ok, no) { var r = indexedDB.open('piano-sheet', 1); r.onupgradeneeded = function () { r.result.createObjectStore('songs'); }; r.onsuccess = function () { ok(r.result); }; r.onerror = no; }); }
  async function kv(mode, f) { try { var d = await db(); return await new Promise(function (ok, no) { var q = f(d.transaction('songs', mode).objectStore('songs')); q.onsuccess = function () { ok(q.result); }; q.onerror = no; }); } catch (e) { return null; } }
  async function hash(b) { try { var h = await crypto.subtle.digest('SHA-1', b); return Array.prototype.map.call(new Uint8Array(h), function (x) { return x.toString(16).padStart(2, '0'); }).join(''); } catch (e) { return 'n' + b.byteLength; } }

  async function openFile(file) {
    var job = ++S.job; if (P.playing) P.pause(); closeOpts();
    S.name = (file.name || 'Song').replace(/\.[^.]+$/, '').replace(/_/g, ' '); $('title').textContent = S.name; $('sub').textContent = 'Opening…';
    ready(false); S.notes = []; S.full = null; S.score = null; clearSheet(); say('Opening your song…');
    try {
      var bytes = await file.arrayBuffer(), id = await hash(bytes), buf;
      try { buf = await new OfflineAudioContext(1, 1, Engine.SR).decodeAudioData(bytes.slice(0)); } catch (e) { throw new Error('This file could not be read as audio. Try an MP3 or WAV file.'); }
      if (job !== S.job) return;
      P.load({ buf: buf, notes: [], dur: buf.duration }); setSrc(); ready(true); drawMap();
      var old = await kv('readonly', function (s) { return s.get(id); }), notes;
      if (job !== S.job) return;
      if (old && old.v === 1) notes = old.notes; else {
        var x = new Float32Array(buf.length), c, i; for (c = 0; c < buf.numberOfChannels; c++) { var d = buf.getChannelData(c); for (i = 0; i < d.length; i++) x[i] += d[i] / buf.numberOfChannels; }
        notes = await listen(x, job); if (job !== S.job || !notes) return;
        kv('readwrite', function (s) { return s.put({ v: 1, notes: notes }, id); });
      }
      kv('readwrite', function (s) { return s.put({ name: file.name, blob: new Blob([bytes], { type: file.type }) }, 'last'); });
      if (!notes.length) { say('No piano notes found', 'Try a recording with a clear piano in it.'); $('sub').textContent = 'No notes found'; return; }
      S.notes = S.full = notes; S.fullHand = null; S.shift = 0; S.bpm = null; P.setNotes(notes); S.range = null; build();
    } catch (e) { if (job === S.job) { pool.forEach(function (w) { w.terminate(); }); pool = []; say('That did not work', e.message || String(e)); $('again').hidden = false; $('again').onclick = function () { openFile(file); }; $('sub').textContent = 'Something went wrong'; } }
  }

  // ---- the listening model, in the background
  var kit = null, pool = [];
  // two ways to start the background worker, in case the browser refuses one
  var WAYS = [
    function () { return { w: new Worker('engine.js') }; },
    function () { return { w: new Worker(URL.createObjectURL(new Blob([Engine.source], { type: 'text/javascript' }))) }; }
  ], way = 0;
  function start(gpu, f) {
    return new Promise(function (ok, no) {
      var o = f(), w = o.w, t = setTimeout(function () { w.terminate(); no(new Error('The piano model took too long to start.')); }, 90000);
      w.onerror = function (e) { if (e.preventDefault) e.preventDefault(); clearTimeout(t); w.terminate(); no(new Error(e.message || 'The piano model could not start.')); };
      w.onmessage = function (e) { clearTimeout(t); if (e.data.type === 'ready') { w.device = e.data.device; ok(w); } else { w.terminate(); no(new Error(e.data.message)); } };
      w.postMessage({ type: 'init', wasm: kit.wasm.buffer, core: kit.core.buffer, score: kit.score.buffer, attr: kit.attr.buffer, win: kit.win.buffer, mel: kit.melj, ortjs: kit.ortjs, ortmjs: kit.ortmjs, webgpu: gpu });
    });
  }
  async function spawn(gpu) { var err; for (; way < WAYS.length; way++) { try { return await start(gpu, WAYS[way]); } catch (e) { err = e; } } way = 0; throw err; }
  var kitP = null, kitTick = null;
  function loadKit() {
    if (kit) return Promise.resolve(kit);
    if (!kitP) kitP = loadPack('model', function (f) { if (kitTick) kitTick(f); }).then(function (k) { k.melj = JSON.parse(new TextDecoder().decode(k.mel)); kit = k; return k; }).catch(function (e) { kitP = null; throw e; });
    return kitP;
  }
  async function engine(job) {
    if (!kit) { var t = 'Loading the piano model…', s = 'About 40 MB, only the first time. Your song stays on this device.'; say(t, s, 0); kitTick = function (f) { if (job === S.job) say(t, s, f); }; await loadKit(); }
    if (pool.length) return;
    var gpu = false; try { gpu = !!(navigator.gpu && await navigator.gpu.requestAdapter()); } catch (e) {}
    if (job === S.job) say('Starting the piano model…');
    var w; try { w = await spawn(gpu); } catch (e) { if (!gpu) throw e; w = await spawn(false); }
    pool = [w];
    if (w.device === 'wasm') await more();
  }
  async function more() { var n = Math.min(4, Math.floor((navigator.hardwareConcurrency || 2) / 2), Math.floor((navigator.deviceMemory || 4) / 2)); for (var i = pool.length; i < n; i++) { try { pool.push(await spawn(false)); } catch (e) { break; } } }
  async function listen(x, job) {
    await engine(job); if (job !== S.job) return null;
    var segs = Engine.plan(x.length, 13), res = new Array(segs.length), nextSeg = 0, done = 0, began = performance.now();
    function show() {
      var left = done ? (performance.now() - began) / done * (segs.length - done) / 1000 : 0;
      say('Listening to the piano…', done ? Math.round(done / segs.length * 100) + '% done, about ' + (left > 75 ? Math.round(left / 60) + ' min' : Math.max(1, Math.round(left)) + ' seconds') + ' left. You can already press play.' : 'You can already press play.', done / segs.length);
      $('sub').textContent = 'Listening… ' + Math.round(done / segs.length * 100) + '%';
    }
    function ask(w, i) { return new Promise(function (ok, no) { var y = Engine.cut(x, segs[i].start); w.onmessage = function (e) { e.data.type === 'done' ? ok(e.data.notes) : no(new Error(e.data.message)); }; w.onerror = function () { no(new Error('The piano model stopped.')); }; w.postMessage({ type: 'seg', id: i, pcm: y }, [y.buffer]); }); }
    async function run(w) {
      while (nextSeg < segs.length && job === S.job) {
        var i = nextSeg++, r;
        try { r = await ask(w, i); if (r.some(function (n) { return !(n.t0 >= 0 && n.t1 >= n.t0); })) throw new Error('bad numbers'); }
        catch (e) { if (w.device !== 'webgpu') throw e; w.terminate(); w = await spawn(false); pool = [w]; r = await ask(w, i); } // graphics card trouble: use the processor
        res[i] = r; done++; if (job !== S.job) return;
        var k = 0; while (res[k]) k++; var part = Engine.stitch(segs.slice(0, k), res); Score.splitHands(part).forEach(function (h, j) { part[j].h = h; }); fingering(part);
        S.notes = S.full = part; P.setNotes(part); S.range = null; drawMap(); show();
      }
    }
    show(); await Promise.all(pool.slice().map(run)); if (job !== S.job) return null;
    return Engine.stitch(segs, res);
  }

  // ================= example piece: Bach, Prelude in C (1722) =================
  function example() {
    var b = [[60, 64, 67, 72, 76], [60, 62, 69, 74, 77], [59, 62, 67, 74, 77], [60, 64, 67, 72, 76], [60, 64, 69, 76, 81], [60, 62, 66, 69, 74], [59, 62, 67, 74, 79], [59, 60, 64, 67, 72], [57, 60, 64, 67, 72], [50, 57, 62, 66, 72], [55, 59, 62, 67, 71]], n = [], q = 60 / 72 / 4, at = 0.6;
    b.forEach(function (c, i) { for (var h = 0; h < 2; h++) [0, 1, 2, 3, 4, 2, 3, 4].forEach(function (k, j) { var s = i * 16 + h * 8 + j; n.push({ midi: c[k], t0: at + s * q, t1: at + (k === 0 ? s + 8 : k === 1 ? s + 7 : s + 1) * q - 0.02, vel: k === 0 ? 0.6 : 0.5, h: k < 2 ? 'L' : 'R' }); }); });
    n.push({ midi: 55, t0: at + 176 * q, t1: at + 190 * q, vel: 0.5, h: 'L' }, { midi: 59, t0: at + 176 * q, t1: at + 190 * q, vel: 0.5, h: 'R' }, { midi: 67, t0: at + 176 * q, t1: at + 190 * q, vel: 0.6, h: 'R' });
    S.name = 'Example: Prelude in C, J.S. Bach'; $('title').textContent = S.name; S.notes = S.full = n; S.fullHand = null; S.shift = 0; S.bpm = 72; S.demo = n;
    P.load({ notes: n, dur: at + 192 * q }); setSrc(); ready(true); build();
  }

  // ================= sheet =================
  // ================= fingering: 1 = thumb … 5 = little finger, one colour per finger =================
  // the same five colours on both hands: thumb red, index orange, middle yellow, ring green, little finger blue
  var FING = ['', '#ff8080', '#ffad5c', '#ffde59', '#7be0a0', '#72bfff'], FC = { R: FING, L: FING };
  // deeper shades of the same five colours, readable on the white page
  var SHEETC = ['', '#e03131', '#e8590c', '#d9a400', '#2f9e44', '#1c7ed6'];
  function byFinger() { var e = $('colors'); return !e || e.value !== 'hands'; }
  function fcol(n) { return byFinger() && n.f ? FING[n.f] : HC[n.h] || HC.R; }
  function ftxt() { return '#131115'; }
  // a hand covers about a fifth: semitones above the thumb -> finger, and the reverse
  var SPAN = [1, 2, 2, 3, 3, 4, 5, 5], OFF = [0, 0, 2, 4, 5, 7];
  function fingering(notes) {
    ['R', 'L'].forEach(function (hand) {
      // work in "q": pitch for the right hand, mirrored for the left, so the thumb is always the low end of q
      var sg = hand === 'L' ? -1 : 1, list = notes.filter(function (n) { return (n.h === 'L' ? 'L' : 'R') === hand; }).sort(function (a, b) { return a.t0 - b.t0 || a.midi - b.midi; });
      var groups = [], i; for (i = 0; i < list.length; i++) { var gr = groups[groups.length - 1]; if (gr && list[i].t0 - gr[0].t0 < 0.04) gr.push(list[i]); else groups.push([list[i]]); }
      var a = null, lastF = 0, lastQ = null;
      groups.forEach(function (g, gi) {
        g.sort(function (x, y) { return sg * (x.midi - y.midi); });
        var qs = g.map(function (n) { return sg * n.midi; }), q0 = qs[0], qn = qs[qs.length - 1], next = groups[gi + 1], nq = next ? Math.min.apply(null, next.map(function (n) { return sg * n.midi; })) : null;
        if (g.length > 1) { // chord: spread the fingers over it, bottom (in q) to top
          var inHand = a != null && q0 - a >= 0 && qn - a <= 7, base = inHand ? a : q0, span = Math.max(1, qn - base), c = g.length, fs = qs.map(function (q) { return span <= 7 ? SPAN[q - base] : 1 + Math.round((q - base) / span * 4); });
          for (i = 1; i < c; i++) fs[i] = Math.max(fs[i], fs[i - 1] + 1);
          for (i = c - 1; i >= 0; i--) fs[i] = Math.max(1, Math.min(fs[i], 5 - (c - 1 - i)));
          g.forEach(function (n, j) { n.f = fs[j]; }); if (!inHand) a = q0 - OFF[fs[0]]; lastF = 0; lastQ = q0; return;
        }
        var q = q0, f, d = a == null ? null : q - a;
        if (d != null && d >= 0 && d <= 7) f = SPAN[d];
        else { var dir = d == null ? (nq == null || nq >= q ? 1 : -1) : d > 0 ? 1 : -1, goesOn = nq != null && (nq - q) * dir > 0; f = dir > 0 ? (goesOn || d == null ? 1 : 5) : (goesOn ? 5 : 1); a = q - OFF[f]; }
        if (f === lastF && q !== lastQ) { f = q > lastQ ? Math.min(5, f + 1) : Math.max(1, f - 1); if (f === lastF) f = f === 5 ? 4 : 2; a = q - OFF[f]; }
        g[0].f = f; lastF = f; lastQ = q;
      });
    });
    return notes;
  }
  // two hands seen from above (left hand, right hand), each finger in its colour; the fingers playing right now light up
  // the right hand fits a 54×60 box (thumb on the left, as seen from above); the left hand is its mirror image
  // slim coloured fingers on a dark, softly outlined palm with a short wrist
  var HAND = { 1: { x: 14, y: 45, a: -0.62, l: 20, w: 9 }, 2: { x: 17, y: 31, a: -0.08, l: 21, w: 8.5 }, 3: { x: 25.5, y: 31, a: -0.02, l: 24, w: 8.5 }, 4: { x: 34, y: 31, a: 0.03, l: 22, w: 8.5 }, 5: { x: 42.5, y: 31, a: 0.09, l: 17, w: 8 } };
  function path(g, x, y, w, h, r) { g.beginPath(); if (g.roundRect) g.roundRect(x, y, w, h, r); else g.rect(x, y, w, h); }
  function finger(g, f, on, mirror) {
    var s = HAND[f];
    g.save(); g.translate(s.x, s.y); g.rotate(s.a);
    if (on) { g.shadowColor = FING[f]; g.shadowBlur = 12; }
    g.fillStyle = FING[f]; path(g, -s.w / 2, -s.l, s.w, s.l + 8, s.w / 2); g.fill();
    if (on) { g.shadowBlur = 0; g.lineWidth = 2; g.strokeStyle = '#fff'; g.stroke(); }
    if (mirror) g.scale(-1, 1);
    g.fillStyle = '#131115'; g.font = '800 9px Figtree,system-ui,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(f, 0, -s.l + 6.5); g.restore();
  }
  function hand(g, bx, by, side, act) {
    var L = side === 'L'; g.save(); g.globalAlpha = P.hand !== 'both' && P.hand !== side ? 0.28 : 1;
    if (L) { g.translate(bx + 54, by); g.scale(-1, 1); } else g.translate(bx, by);
    for (var f = 1; f <= 5; f++) finger(g, f, act[f], L);
    g.fillStyle = '#2e2a31'; g.strokeStyle = 'rgba(255,255,255,.28)'; g.lineWidth = 1.2;
    path(g, 18, 47, 24, 11, [0, 0, 5, 5]); g.fill(); g.stroke(); // wrist
    path(g, 11, 27, 36, 25, [7, 7, 12, 12]); g.fill(); g.stroke(); // palm over the finger roots
    g.restore();
  }
  function legend(g, W, act, reel) {
    if (!byFinger() || !S.notes.length) return; var k = W < 560 ? 0.85 : 1, bw = 126, bh = 66;
    g.save(); g.translate(W - (bw + 8) * k - (reel ? 62 : 0), reel ? 14 : 6); g.scale(k, k); /* reel: away from the right edge, where TikTok and Shorts put their buttons */
    g.fillStyle = 'rgba(19,17,21,.85)'; path(g, 0, 0, bw, bh, 12); g.fill();
    hand(g, 6, 3, 'L', act.L); hand(g, 66, 3, 'R', act.R); g.restore();
  }

  function build() {
    if (pinKey() !== pinsFor) { pinsFor = pinKey(); loadPins(); from = 0; }
    var k = $('key').value, full = S.full || S.notes, fixed = full === S.demo, lvl = window.Learn ? Learn.level() : 'full';
    var opt = function (hand) { return { bpm: S.bpm, grid: +$('grid').value, beats: +$('ts').value || null, shift: S.shift, fifths: k === 'auto' ? (fixed ? 0 : null) : +k, hand: hand }; };
    if (lvl !== 'full' && full.length) { // a simpler arrangement: hands come from the full one, then it is thinned out
      var base = Score.buildScore(full, opt(fixed ? full.map(function (n) { return n.h; }) : null)); full.forEach(function (n, i) { n.h = base.hand[i]; });
      S.notes = Learn.simplify(full, lvl, base); if (P.src === 'rec') { P.src = 'piano'; setSrc(); }
    } else S.notes = full;
    P.setNotes(S.notes); S.range = null; S.notes.forEach(function (n) { n.room = null; });
    S.score = Score.buildScore(S.notes, opt(fixed || lvl !== 'full' ? S.notes.map(function (n) { return n.h; }) : null));
    S.notes.forEach(function (n, i) { n.h = S.score.hand[i]; }); fingering(S.notes); // quick guess first, then the page's own fingering wins
    S.notes.forEach(function (n, i) { if (S.score.finger && S.score.finger[i]) n.f = S.score.finger[i]; });
    $('sheet').classList.toggle('fing', byFinger()); document.body.classList.toggle('fing', byFinger());
    $('sub').textContent = [S.score.keyName.replace('b ', '♭ ').replace('#', '♯'), Math.round(S.score.bpm) + ' BPM', S.score.beats + '/4', S.score.measures.length + ' bars'].join('  ·  ');
    say(''); drawSheet(); drawMap(); showPins(); dirty = true; if (window.Learn) Learn.rebuilt();
  }
  var DUR = { 16: 'w', 12: 'hd', 8: 'h', 6: 'qd', 4: 'q', 3: '8d', 2: '8', 1: '16' }, KS = { '0': 'C', '1': 'G', '2': 'D', '3': 'A', '4': 'E', '5': 'B', '6': 'F#', '-1': 'F', '-2': 'Bb', '-3': 'Eb', '-4': 'Ab', '-5': 'Db', '-6': 'Gb' };
  function clearSheet() { $('sheet').querySelectorAll('.sys').forEach(function (d) { d.remove(); }); S.sys = []; S.parts = []; S.lit = []; S.lastSys = -1; $('ph').style.display = 'none'; }
  function drawSheet(z) {
    z = z || 1; S.z = z;
    clearSheet(); var sc = S.score; if (!sc || !window.Vex) return; var fingOn = byFinger(), VF = Vex.Flow, host = $('sheet'), style = $('names').value, lab = style !== 'off', SL = 15, ms = sc.measures, W = Math.max(320, host.clientWidth - 28) / z;
    var lead = 70 + 11 * Math.abs(sc.fifths), tsW = 34, widths = ms.map(function (m) { var n = Math.max(m.rh.length, m.lh.length), a = 0; [m.rh, m.lh].forEach(function (p) { p.forEach(function (x) { if (x.midis) a += x.midis.length > 1 ? 5 : 1; }); }); return Math.min(560, Math.max(130, 46 + 29 * n + a)); });
    var rows = [], cur = [], sum = 0, i; for (i = 0; i < ms.length; i++) { var need = widths[i] + (cur.length ? 0 : lead + (i ? 0 : tsW)); if (cur.length && sum + need > W - 20) { rows.push(cur); cur = []; sum = 0; need = widths[i] + lead; } cur.push(i); sum += need; } if (cur.length) rows.push(cur);
    var tie = { rh: null, lh: null }, y0 = 0;
    rows.forEach(function (idx, si) {
      var hi = 0, lo = 99, mR = 0, mL = 0, lowR = 99, lowL = 99, hiL = 0; idx.forEach(function (k) { ms[k].rh.forEach(function (p) { if (p.midis) { mR = Math.max(mR, p.midis.length); hi = Math.max(hi, p.midis[p.midis.length - 1]); lowR = Math.min(lowR, p.midis[0]); } }); ms[k].lh.forEach(function (p) { if (p.midis) { mL = Math.max(mL, p.midis.length); lowL = Math.min(lowL, p.midis[0]); hiL = Math.max(hiL, p.midis[p.midis.length - 1]); } }); });
      var up = Math.max(0, hi - 81) * 2.9, dR = Math.max(0, 62 - lowR) * 2.9, dL = Math.max(0, 41 - lowL) * 2.9, uL = Math.max(0, hiL - 60) * 2.9;
      var tY = up - 14, tB = tY + 80, nR = tB + 42 + dR, bY = nR + (lab ? SL * mR : 0) + 4 + uL - 24, bB = bY + 80, nL = bB + 38 + dL, H = nL + (lab ? SL * mL : 0) + 12;
      var div = document.createElement('div'); div.className = 'sys'; host.appendChild(div); var r = new VF.Renderer(div, VF.Renderer.Backends.SVG); r.resize(W, H);
      var ctx = r.getContext(), svg = div.querySelector('svg'), first = idx[0], last = idx[idx.length - 1], fix = lead + (first ? 0 : tsW), flex = idx.reduce(function (a, k) { return a + widths[k]; }, 0), fill = last === ms.length - 1 ? Math.min(1.5, (W - 22 - fix) / flex) : (W - 22 - fix) / flex, x = 18, an = [];
      idx.forEach(function (k, pos) {
        var w = widths[k] * fill + (pos ? 0 : fix), top = new VF.Stave(x, tY, w), bot = new VF.Stave(x, bY, w); if (k) top.setMeasure(k + 1);
        if (!pos) { top.addClef('treble').addKeySignature(KS[sc.fifths]); bot.addClef('bass').addKeySignature(KS[sc.fifths]); if (!k) { top.addTimeSignature(sc.beats + '/4'); bot.addTimeSignature(sc.beats + '/4'); } }
        var sx = Math.max(top.getNoteStartX(), bot.getNoteStartX()); top.setNoteStartX(sx); bot.setNoteStartX(sx); top.setContext(ctx).draw(); bot.setContext(ctx).draw();
        if (!pos) { new VF.StaveConnector(top, bot).setType('brace').setContext(ctx).draw(); new VF.StaveConnector(top, bot).setType('singleLeft').setContext(ctx).draw(); }
        new VF.StaveConnector(top, bot).setType(k === ms.length - 1 ? 'boldDoubleRight' : 'singleRight').setContext(ctx).draw();
        var mk = function (ps, clef) { return ps.map(function (p) { var rest = !p.midis, n = new VF.StaveNote({ clef: clef, keys: rest ? [clef === 'treble' ? 'b/4' : 'd/3'] : p.midis.map(function (m) { return Score.vexKey(m, sc.fifths); }), duration: DUR[p.dur] + (rest ? 'r' : ''), auto_stem: true }); if (DUR[p.dur].indexOf('d') > 0) VF.Dot.buildAndAttach([n], { all: true });
          if (!rest && fingOn && p.fingers) p.fingers.forEach(function (f, j) { if (f) n.setKeyStyle(j, { fillStyle: SHEETC[f], strokeStyle: SHEETC[f] }); });
          return n; }); };
        var nt = mk(ms[k].rh, 'treble'), nb = mk(ms[k].lh, 'bass'), V = function (n) { return new VF.Voice({ num_beats: sc.beats, beat_value: 4 }).setMode(VF.Voice.Mode.SOFT).addTickables(n); }, vt = V(nt), vb = V(nb);
        VF.Accidental.applyAccidentals([vt], KS[sc.fifths]); VF.Accidental.applyAccidentals([vb], KS[sc.fifths]);
        var beams = VF.Beam.generateBeams(nt).concat(VF.Beam.generateBeams(nb));
        new VF.Formatter().joinVoices([vt]).joinVoices([vb]).format([vt, vb], Math.max(40, top.getNoteEndX() - sx - 14)); vt.draw(ctx, top); vb.draw(ctx, bot); beams.forEach(function (b) { b.setContext(ctx).draw(); });
        [['rh', nt, ms[k].rh], ['lh', nb, ms[k].lh]].forEach(function (t) {
          var T = function (a, b, ix) { new VF.StaveTie({ first_note: a, last_note: b, first_indices: ix, last_indices: ix }).setContext(ctx).draw(); };
          if (tie[t[0]] && t[2][0].tiePrev) T(null, t[1][0], tie[t[0]]); tie[t[0]] = null;
          t[2].forEach(function (p, i) { if (!p.tieNext || !p.midis) return; var ix = p.midis.map(function (_, j) { return j; }); if (i + 1 < t[2].length) T(t[1][i], t[1][i + 1], ix); else { T(t[1][i], null, ix); tie[t[0]] = ix; } });
        });
        var ux = k * sc.barUnits;
        [[nt, ms[k].rh, nR, 'R'], [nb, ms[k].lh, nL, 'L']].forEach(function (g) {
          var cu = ux; g[1].forEach(function (p, i) {
            var nx = g[0][i].getAbsoluteX(), hx = nx + 6; if (p.midis || p.dur < sc.barUnits) an.push({ u: cu, x: hx });
            if (p.midis) { var els = [g[0][i].getSVGElement && g[0][i].getSVGElement()]; if (lab && !p.tiePrev) p.midis.slice().reverse().forEach(function (m, j) { var t = document.createElementNS(NS, 'text'); t.setAttribute('x', hx); t.setAttribute('y', g[2] + SL * j + 4); t.setAttribute('text-anchor', 'middle'); t.setAttribute('font-family', 'Figtree,system-ui,sans-serif'); t.setAttribute('font-size', '13'); t.setAttribute('font-weight', '700'); var fj = fingOn && p.fingers ? p.fingers[p.midis.length - 1 - j] : null; t.setAttribute('fill', fj ? SHEETC[fj] : '#4d464e'); t.textContent = Score.label(m, sc.fifths, style).replace(/-?\d+$/, ''); svg.appendChild(t); els.push(t); });
              S.parts.push({ a: cu, b: cu + p.dur, h: g[3], els: els.filter(Boolean) }); }
            cu += p.dur;
          });
        });
        an.push({ u: ux + sc.barUnits, x: x + w, end: 1 }); if (!pos) an.push({ u: ux, x: sx + 6 }); x += w;
      });
      an.sort(function (a, b) { return a.u - b.u || (b.end ? 1 : 0) - (a.end ? 1 : 0) || a.x - b.x; });
      // one x per moment, always moving right
      var line = []; an.forEach(function (p) { var l = line[line.length - 1]; if (l && p.u === l.u) { if (!p.end && l.end) line[line.length - 1] = p; return; } if (l && p.x <= l.x) return; line.push(p); });
      if (z !== 1) line.forEach(function (p) { p.x *= z; }); S.sys.push({ top: y0, h: H * z, a: first * sc.barUnits, b: (last + 1) * sc.barUnits, an: line }); y0 += H * z; if (z < 1) { svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H); svg.style.width = W * z + 'px'; svg.style.height = H * z + 'px'; }
    });
    if (z === 1) { var hs = S.sys.map(function (q) { return q.h; }).sort(function (a, b) { return a - b; }), want = host.clientHeight / hs[Math.floor((hs.length - 1) * 0.9)]; if (want < 0.97) return drawSheet(Math.max(0.68, want)); }
    S.parts.sort(function (a, b) { return a.a - b.a; });
  }
  function sysAt(u) { for (var i = 0; i < S.sys.length; i++) if (u < S.sys[i].b) return i; return S.sys.length - 1; }
  function xAt(an, u) { for (var j = 0; j < an.length - 1; j++) if (u < an[j + 1].u) return an[j].x + (an[j + 1].x - an[j].x) * Math.max(0, (u - an[j].u) / (an[j + 1].u - an[j].u)); return an[an.length - 1].x; }
  function follow(t) {
    if (!S.score || !S.sys.length) return; var u = Math.max(0, S.score.unitAt(t) + 0.02), si = sysAt(u), s = S.sys[si], ph = $('ph');
    ph.style.display = 'block'; ph.style.height = s.h - 8 + 'px'; ph.style.transform = 'translate(' + (14 + xAt(s.an, u)) + 'px,' + (s.top + 4) + 'px)';
    if (si !== S.lastSys) { S.lastSys = si; var h = $('sheet'); h.scrollTo({ top: s.top + s.h > h.clientHeight || s.top < h.scrollTop ? s.top : 0, behavior: P.playing ? 'smooth' : 'auto' }); }
    var on = P.playing || P.pos > 0 ? S.parts.filter(function (p) { return p.a <= u && u < p.b && (P.hand === 'both' || P.hand === p.h); }) : [];
    S.lit.forEach(function (p) { if (on.indexOf(p) < 0) p.els.forEach(function (e) { e.classList.remove('on' + p.h); }); }); on.forEach(function (p) { if (S.lit.indexOf(p) < 0) p.els.forEach(function (e) { e.classList.add('on' + p.h); }); }); S.lit = on;
    $('where').textContent = 'Bar ' + (Math.min(S.score.measures.length, Math.floor(u / S.score.barUnits) + 1));
  }
  $('sheet').addEventListener('click', function (e) {
    if (!S.sys.length) return; var h = $('sheet'), b = h.getBoundingClientRect(), y = e.clientY - b.top + h.scrollTop, x = e.clientX - b.left + h.scrollLeft - 14, s = S.sys.filter(function (q) { return y >= q.top && y < q.top + q.h; })[0]; if (!s) return;
    var near = s.an.filter(function (p) { return !p.end; }).reduce(function (a, p) { return Math.abs(p.x - x) < Math.abs(a.x - x) ? p : a; }); P.seek(S.score.timeAt(near.u) - 0.02);
  });

  // ================= falling notes and keyboard =================
  var BL = { 1: 1, 3: 1, 6: 1, 8: 1, 10: 1 }, cv = $('roll'), geo = null, dirty = true, held = {};
  function fit(c) { var d = Math.min(2, window.devicePixelRatio || 1), w = c.clientWidth, h = c.clientHeight; if (c.width !== Math.round(w * d) || c.height !== Math.round(h * d)) { c.width = Math.round(w * d); c.height = Math.round(h * d); } var g = c.getContext('2d'); g.setTransform(d, 0, 0, d, 0, 0); return { g: g, w: w, h: h }; }
  function range() {
    if (S.range) return S.range; var a = 48, b = 83; if (S.notes.length) { a = 108; b = 21; S.notes.forEach(function (n) { a = Math.min(a, n.midi); b = Math.max(b, n.midi); }); }
    var lo = Math.max(21, a - 2), hi = Math.min(108, b + 2); while (hi - lo < SPAN) { if (lo > 21) lo--; if (hi < 108) hi++; } if (BL[lo % 12]) lo--; if (BL[hi % 12]) hi++; return S.range = [lo, hi];
  }
  function keys(W) { var r = range(), m, n = 0, i = 0, k = {}; for (m = r[0]; m <= r[1]; m++) if (!BL[m % 12]) n++; var w = W / n, bw = w * 0.6; for (m = r[0]; m <= r[1]; m++) { if (BL[m % 12]) k[m] = { x: i * w - bw / 2, w: bw, b: 1 }; else { k[m] = { x: i * w, w: w }; i++; } } return k; }
  function rr(g, x, y, w, h, r) { g.beginPath(); g.roundRect ? g.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2)) : g.rect(x, y, w, h); g.fill(); }
  function drawRoll(t, tgt) { /* tgt: another canvas to draw on (the reel), else the one on screen */
    var f = tgt || fit(cv), g = f.g, W = f.w, H = f.h; if (!W || !H) return; var K = keys(W), kh = Math.max(84, Math.min(150, H * 0.3)), fall = H - kh, pps = fall / S.look, m, lit = {}, names = $('names').value, fifths = S.score ? S.score.fifths : 0, i;
    var gg = { K: K, fall: fall, kh: kh, pps: pps, H: H }; if (!tgt) geo = gg; g.fillStyle = '#131115'; g.fillRect(0, 0, W, H);
    for (m in K) if (K[m].b) { g.fillStyle = 'rgba(255,255,255,.028)'; g.fillRect(K[m].x, 0, K[m].w, fall); } else if (m % 12 === 0) { g.fillStyle = 'rgba(255,255,255,.13)'; g.fillRect(K[m].x, 0, 1, fall); }
    g.textAlign = 'center'; g.textBaseline = 'middle';
    if (S.score) { var bu = S.score.barUnits, b0 = Math.max(0, Math.floor(S.score.unitAt(t) / bu)); for (i = b0; i < S.score.measures.length; i++) { var y = fall - (S.score.timeAt(i * bu) - t) * pps; if (y < 0) break; if (y > fall) continue; g.fillStyle = 'rgba(255,255,255,.2)'; g.fillRect(0, y, W, 1); g.fillStyle = 'rgba(255,255,255,.5)'; g.font = '600 13px Figtree,system-ui,sans-serif'; g.textAlign = 'left'; g.fillText(i + 1, 6, y - 10); g.textAlign = 'center'; } }
    var act = { R: {}, L: {} }, glow = [], N = S.notes; if (N.length && N[0].room == null) { var nx = {}; for (i = N.length - 1; i >= 0; i--) { N[i].room = (nx[N[i].midi] || 1e9) - N[i].t0; nx[N[i].midi] = N[i].t0; } }
    // black-key notes on screen, so a white-key note next to one at the same time can step aside instead of being covered
    var blk = {}; for (i = 0; i < N.length; i++) { var bn = N[i]; if (bn.t0 > t + S.look) break; if (bn.t1 < t && bn.t0 + 0.2 < t) continue; if (BL[bn.midi % 12]) (blk[bn.midi] = blk[bn.midi] || []).push(bn); }
    function besideBlack(m, n) { var l = blk[m]; if (!l) return false; for (var j = 0; j < l.length; j++) if (l[j].t0 < n.t1 + 0.02 && n.t0 < l[j].t1 + 0.02) return true; return false; }
    for (i = 0; i < N.length; i++) {
      var n = N[i]; if (n.t0 > t + S.look) break; if (n.t1 < t && n.t0 + 0.2 < t) continue; var k = K[n.midi]; if (!k) continue; var off = P.hand !== 'both' && n.h !== P.hand, yb = Math.min(fall, fall - (n.t0 - t) * pps), yt = fall - (n.t1 - t) * pps, h = Math.max(4, yb - yt - 1.5, Math.min(17, n.room * pps - 3) - Math.max(0, (t - n.t0) * pps)), x = k.x + (k.b ? 0 : k.w * 0.1), w = k.b ? k.w : k.w * 0.8, hit = n.t0 <= t && t < n.t1, col = fcol(n), tc = ftxt(n);
      if (!k.b) { var lb = BL[(n.midi + 11) % 12] && besideBlack(n.midi - 1, n), rb = BL[(n.midi + 1) % 12] && besideBlack(n.midi + 1, n), xl = k.x + k.w * (lb ? 0.3 : 0.1) + (lb ? 2 : 0), xr = k.x + k.w * (rb ? 0.7 : 0.9) - (rb ? 2 : 0); x = xl; w = xr - xl; }
      g.globalAlpha = off ? 0.16 : 1; g.fillStyle = hit ? '#fff' : col; rr(g, x, yb - h, w, h, 6); if (hit) { g.fillStyle = col; rr(g, x + 2, yb - h + 2, w - 4, h - 2, 5); if (!off) { lit[n.midi] = col; glow.push([k, col]); if (n.f) act[n.h === 'L' ? 'L' : 'R'][n.f] = 1; } }
      var both = names !== 'off' && h > 34, solo = n.f && byFinger() && !off && w > 11 && h > 12 && names !== 'off' && !both; /* too short for two labels: the finger number goes first, then the note */
      if (solo) { g.fillStyle = tc; g.font = '800 ' + (w > 22 ? 13 : 11) + 'px Figtree,system-ui,sans-serif'; g.fillText(w > 26 ? n.f + ' ' + Score.label(n.midi, fifths, names).replace(/-?\d+$/, '') : String(n.f), x + w / 2, yb - Math.min(11, h / 2)); }
      else if (n.f && byFinger() && !off && w > 11 && h > (names !== 'off' ? 34 : 14)) { g.fillStyle = tc; g.font = '800 ' + (w > 22 ? 13 : 11) + 'px Figtree,system-ui,sans-serif'; g.fillText(n.f, x + w / 2, yb - h + 10); }
      if (!solo && names !== 'off' && w > 11 && h > 12 && !off) { g.fillStyle = tc; g.font = '800 ' + (w > 22 ? 14 : 13) + 'px Figtree,system-ui,sans-serif'; g.fillText(Score.label(n.midi, fifths, names).replace(/-?\d+$/, ''), x + w / 2, yb - Math.min(11, h / 2)); } g.globalAlpha = 1;
    }
    for (m in held) lit[m] = '#fff3';
    var RL = tgt && tgt.reel, fx = RL ? 36 : 10, fy = RL ? 14 : 8; /* a reel keeps both keys inside the phone's safe zone, clear of the app buttons at the edges */
    if (byFinger() && W > 300) { /* finger key, top left: colours are fingers, not hands */ g.save(); if (RL) { g.fillStyle = 'rgba(19,17,21,.94)'; rr(g, fx - 5, fy - 5, 5 * 22 + 6, 28, 9); } g.globalAlpha = RL ? 1 : 0.9; g.font = '800 12px Figtree,system-ui,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; for (var fi = 1; fi <= 5; fi++) { g.fillStyle = FING[fi]; rr(g, fx + (fi - 1) * 22, fy, 18, 18, 5); g.fillStyle = '#131115'; g.fillText(fi, fx + 9 + (fi - 1) * 22, fy + 9.5); } if (W > 640) { g.fillStyle = '#9a939c'; g.textAlign = 'left'; g.font = '600 12px Figtree,system-ui,sans-serif'; g.fillText('fingers: 1 thumb … 5 little', 122, 17.5); } g.restore(); }
    for (m in K) if (!K[m].b) { g.fillStyle = lit[m] && held[m] == null ? lit[m] : held[m] ? '#d9d3cc' : '#faf8f3'; g.fillRect(K[m].x + 0.5, fall, K[m].w - 1, kh); if (m % 12 === 0 || (names !== 'off' && K[m].w > 26)) { g.fillStyle = lit[m] ? '#131115' : '#7b747c'; g.font = '700 13px Figtree,system-ui,sans-serif'; g.fillText(Score.label(+m, fifths, names === 'solfege' ? 'solfege' : 'letters').replace(/-?\d+$/, m % 12 === 0 && names !== 'solfege' ? '$&' : ''), K[m].x + K[m].w / 2, fall + kh - 14); } }
    for (m in K) if (K[m].b) { g.fillStyle = '#131115'; g.fillRect(K[m].x, fall, K[m].w, kh * 0.62); g.fillStyle = lit[m] && held[m] == null ? lit[m] : held[m] ? '#4a444c' : '#2a262c'; g.fillRect(K[m].x + 1.5, fall, K[m].w - 3, kh * 0.62 - 3); }
    glow.forEach(function (q) { g.save(); g.shadowColor = q[1]; g.shadowBlur = RL ? 26 : 16; g.globalAlpha = 0.9; g.fillStyle = q[1]; g.fillRect(q[0].x + 2, fall - 7, q[0].w - 4, 7); g.restore(); }); /* a pressed key glows in its finger colour */
    g.fillStyle = css(document.documentElement).getPropertyValue('--x') || '#a3162b'; g.fillRect(0, fall - 4, W, 5);
    if (window.Learn) Learn.overlay(g, gg, t, W);
    legend(g, W, act, RL);
  }
  function keyAt(x, y) { if (!geo || y < geo.fall) return null; var h = null, m; for (m in geo.K) { var k = geo.K[m]; if (x >= k.x && x < k.x + k.w && (!k.b || y < geo.fall + geo.kh * 0.62)) { if (k.b) return +m; h = +m; } } return h; }
  var drag = null;
  cv.addEventListener('pointerdown', function (e) { if (rec) return; var b = cv.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top, m = keyAt(x, y); cv.setPointerCapture(e.pointerId); if (m != null) { held[m] = 1; drag = { m: m }; P.tap(m); if (window.Learn) Learn.press(m); } else drag = { y: y, t: Math.max(0, P.time()), was: P.playing, moved: false }; dirty = true; });
  cv.addEventListener('pointermove', function (e) { if (!drag || drag.m != null) return; var y = e.clientY - cv.getBoundingClientRect().top; if (!drag.moved && Math.abs(y - drag.y) < 5) return; if (!drag.moved) { drag.moved = true; if (P.playing) P.pause(); } P.seek(drag.t + (y - drag.y) / geo.pps); });
  function up() { if (!drag) return; if (drag.m != null) delete held[drag.m]; else if (!drag.moved) toggle(); else if (drag.was) P.play(); drag = null; dirty = true; }
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', function () { held = {}; drag = null; dirty = true; });

  // ---- the whole song as a small map
  var mc = $('map'), mimg = null;
  function drawMap() { if (!mc.clientWidth) return; var f = fit(mc), r = range(), d = P.dur || 1; mimg = document.createElement('canvas'); mimg.width = mc.width; mimg.height = mc.height; var g = mimg.getContext('2d'); g.scale(mc.width / f.w, mc.height / f.h); S.notes.forEach(function (n) { g.fillStyle = fcol(n); g.fillRect(n.t0 / d * f.w, 4 + (1 - (n.midi - r[0]) / (r[1] - r[0])) * (f.h - 10), Math.max(1, (n.t1 - n.t0) / d * f.w), 2); }); dirty = true; }
  function paintMap(t) { var f = fit(mc), g = f.g, d = P.dur || 1; g.clearRect(0, 0, f.w, f.h); if (P.loop) { g.fillStyle = 'rgba(255,255,255,.25)'; g.fillRect(P.loop[0] / d * f.w, 0, (P.loop[1] - P.loop[0]) / d * f.w, f.h); } if (mimg) g.drawImage(mimg, 0, 0, f.w, f.h); g.fillStyle = '#ffce5a'; pins.forEach(function (p) { var x = p / d * f.w; g.beginPath(); g.moveTo(x - 5, 0); g.lineTo(x + 5, 0); g.lineTo(x, 7); g.fill(); g.fillRect(x - 0.5, 0, 1, f.h); }); g.fillStyle = '#fff'; g.fillRect(Math.max(0, Math.min(f.w - 3, t / d * f.w - 1.5)), 0, 3, f.h); }
  function mapSeek(e, snap) { var b = mc.getBoundingClientRect(), t = (e.clientX - b.left) / b.width * P.dur, near = null; if (snap) pins.forEach(function (p) { if (Math.abs(p - t) / P.dur * b.width < 14 && (near == null || Math.abs(p - t) < Math.abs(near - t))) near = p; }); P.seek(near != null ? near : t); }
  mc.addEventListener('pointerdown', function (e) { mc.setPointerCapture(e.pointerId); mapSeek(e, true); }); mc.addEventListener('pointermove', function (e) { if (e.buttons) mapSeek(e); });

  // ================= controls =================
  var ICON = { play: '<svg viewBox="0 0 30 30"><path d="M8 4.5v21a1.5 1.5 0 0 0 2.300 1.250l16-10.500a1.500 1.500 0 0 0 0-2.500l-16-10.500A1.500 1.500 0 0 0 8 4.500z" fill="currentColor"/></svg>', pause: '<svg viewBox="0 0 30 30"><rect x="6" y="4" width="6.500" height="22" rx="1.500" fill="currentColor"/><rect x="17.500" y="4" width="6.500" height="22" rx="1.500" fill="currentColor"/></svg>' };
  function ready(v) { $('play').disabled = $('stop').disabled = !v; if (!v) { $('where').textContent = ''; } }
  function mmss(t) { t = Math.max(0, t); return Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0'); }
  function toggle() { if ($('play').disabled || rec || reel) return; if (P.playing) { P.pause(); return; } from = P.pos >= P.dur - 0.05 ? 0 : P.pos; if (window.Learn && Learn.beforePlay()) return; P.play(); }
  function press(sel, v, key) { document.querySelectorAll(sel).forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset[key] === v)); }); }
  function setSrc() { press('[data-src]', P.src, 'src'); document.querySelector('[data-src=rec]').disabled = !P.buf; }
  P.onstate = function (s) { if (rec && rec.on && !P.playing && s === 'pause') { rec.on = false; P.pos = P.dur; setTimeout(recStop, 2500); } /* stay on the last bar while the final chord rings */ $('play').innerHTML = P.playing || s === 'wait' ? ICON.pause : ICON.play; $('play').setAttribute('aria-label', P.playing ? 'Pause' : 'Play'); $('loop').setAttribute('aria-pressed', String(!!P.loop)); dirty = true; }; P.onstate('');
  $('play').onclick = toggle; $('stop').onclick = function () { P.stop(); };
  document.querySelectorAll('[data-src]').forEach(function (b) { b.onclick = function () { P.change(function () { P.src = b.dataset.src; if (P.src === 'rec') { P.hand = 'both'; press('[data-hand]', 'both', 'hand'); if (P.speed < 0.25) { P.speed = 0.25; spdText(); } } }); setSrc(); dirty = true; }; });
  document.querySelectorAll('[data-hand]').forEach(function (b) { b.onclick = function () { P.change(function () { P.hand = b.dataset.hand; if (P.hand !== 'both') P.src = 'piano'; }); press('[data-hand]', P.hand, 'hand'); setSrc(); dirty = true; }; });
  var SP = [0.1, 0.15, 0.2, 0.25, 0.3, 0.4, 0.5, 0.6, 0.75, 0.9, 1, 1.25, 1.5]; function spdText() { $('spd').textContent = Math.round(P.speed * 100) / 100 + '×'; } function speed(d) { var at = SP.indexOf(P.speed), i; if (at < 0) { at = 0; while (at < SP.length - 1 && SP[at] < P.speed) at++; if (d > 0 && SP[at] > P.speed) at--; } i = Math.max(0, Math.min(SP.length - 1, at + d)); if (SP[i] === P.speed) return; P.change(function () { P.speed = SP[i]; if (P.speed < 0.25 && P.src === 'rec') { P.src = 'piano'; hint('Below 0.25× the app plays the notes on its own piano, so every note stays clear'); } }); setSrc(); spdText(); }
  $('slow').onclick = function () { speed(-1); }; $('fast').onclick = function () { speed(1); };
  $('loop').onclick = function () { if (P.loop) P.loop = null; else if (S.sys.length) { var s = S.sys[sysAt(Math.max(0, S.score.unitAt(Math.max(0, P.time())) + 0.02))]; P.loop = [Math.max(0, S.score.timeAt(s.a) - 0.03), Math.min(P.dur, S.score.timeAt(s.b) - 0.03)]; } P.onstate('loop'); };
  // ================= getting back to a spot =================
  // back to where you last pressed play, and bars you mark yourself (kept per song), shown as buttons you tap to jump
  var from = 0, pins = [], pinsFor = '';
  function pinKey() { return 'ck-pins:' + S.name; }
  function loadPins() { try { pins = JSON.parse(localStorage.getItem(pinKey()) || '[]'); } catch (e) { pins = []; } dirty = true; showPins(); }
  function savePins() { try { localStorage.setItem(pinKey(), JSON.stringify(pins)); } catch (e) {} dirty = true; showPins(); }
  function showPins() { var box = $('spots'); box.querySelectorAll('.mk').forEach(function (e) { e.remove(); }); pins.forEach(function (p, i) { var w = document.createElement('span'), go = document.createElement('button'), x = document.createElement('button'), name = S.score ? 'Bar ' + barNo(p) : mmss(p); w.className = 'mk'; go.className = 'go'; go.textContent = name; go.title = 'Jump to ' + name + (i < 9 ? ' (' + (i + 1) + ')' : ''); go.onclick = function () { toPin(i); }; x.className = 'x'; x.textContent = '×'; x.setAttribute('aria-label', 'Remove the mark at ' + name); x.onclick = function () { pins.splice(i, 1); savePins(); hint('Mark removed'); }; w.appendChild(go); w.appendChild(x); box.appendChild(w); }); }
  function barNo(t) { return S.score ? Math.min(S.score.measures.length, Math.floor(S.score.unitAt(t + 0.05) / S.score.barUnits) + 1) : 0; }
  function barStart(n) { return S.score.timeAt(Math.max(0, n - 1) * S.score.barUnits); }
  function step(d) { var t = Math.max(0, P.time()); if (S.score) { var bu = S.score.barUnits, b = Math.floor(S.score.unitAt(t + 0.05) / bu); if (d > 0 || t - S.score.timeAt(b * bu) < 0.4) b += d; /* back: first to the start of this bar */ P.seek(S.score.timeAt(Math.max(0, b) * bu)); } else P.seek(t + d * 5); if (!P.playing) from = P.pos; }
  function again() { P.seek(from); hint(S.score ? 'Back to bar ' + barNo(from) : 'Back to ' + mmss(from)); }
  function pin() { if (!S.name) return; var t = Math.max(0, P.time()), bt = S.score ? barStart(barNo(t)) : t, gap = S.score ? (barStart(barNo(t) + 1) - bt) / 2 : 1, i = pins.findIndex(function (p) { return Math.abs(p - bt) < gap; });
    if (i >= 0) { pins.splice(i, 1); hint('Mark removed'); } else { pins.push(bt); pins.sort(function (a, b) { return a - b; }); hint((S.score ? 'Marked bar ' + barNo(bt) : 'Marked') + '. Tap it to come back here'); } savePins(); }
  function toPin(i) { var p = pins[i]; if (p == null) return; P.seek(p); if (!P.playing) from = P.pos; hint(S.score ? 'Bar ' + barNo(p) : mmss(p)); }
  function goBar() { if (!S.score) return; var n = parseInt(prompt('Go to bar (1 to ' + S.score.measures.length + ')', barNo(Math.max(0, P.time()))), 10); if (n > 0) { P.seek(barStart(Math.min(n, S.score.measures.length))); if (!P.playing) from = P.pos; } }
  $('again').onclick = again; $('pin').onclick = pin; $('where').onclick = goBar;
  function closeOpts() { $('opts').hidden = true; $('optBtn').setAttribute('aria-expanded', 'false'); }
  $('optBtn').onclick = function () { var h = $('opts').hidden; $('opts').hidden = !h; this.setAttribute('aria-expanded', String(h)); };
  ['key', 'ts', 'grid'].forEach(function (i) { $(i).onchange = function () { if (S.score) build(); }; }); $('names').onchange = function () { drawSheet(); dirty = true; }; $('colors').onchange = function () { $('sheet').classList.toggle('fing', byFinger()); document.body.classList.toggle('fing', byFinger()); drawSheet(); drawMap(); dirty = true; };
  $('half').onclick = function () { if (S.score) { S.bpm = S.score.bpm / 2; build(); } }; $('dbl').onclick = function () { if (S.score) { S.bpm = S.score.bpm * 2; build(); } };
  $('shL').onclick = function () { S.shift--; if (S.score) build(); }; $('shR').onclick = function () { S.shift++; if (S.score) build(); };
  $('fall').oninput = function () { S.look = 3 / +this.value; dirty = true; }; $('vol').oninput = function () { P.setVol(+this.value); };
  $('room').onchange = function () { P.setRoom(this.value); try { localStorage.setItem('ck-room', this.value); } catch (e) {} };
  try { var rm = localStorage.getItem('ck-room'); if (rm) { $('room').value = rm; P.room = rm; } } catch (e) {}
  // clean view: hides every button so a screen recording shows only the music; C or Esc brings them back
  var hintT = 0;
  function hint(t) { var h = $('hint'); h.textContent = t; h.hidden = false; h.classList.remove('gone'); clearTimeout(hintT); hintT = setTimeout(function () { h.classList.add('gone'); hintT = setTimeout(function () { h.hidden = true; }, 600); }, 2600); }
  function clean(on, quiet) { closeOpts(); if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); app.classList.toggle('clean', on); dirty = true;
    // full screen too, so a recording shows nothing but the app
    try { if (on && !document.fullscreenElement && document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(function () {}); else if (!on && document.fullscreenElement) document.exitFullscreen().catch(function () {}); } catch (e) {} if (on && !quiet) hint('Space to play or pause  ·  ← → to jump a bar  ·  C or Esc to show the buttons'); else $('hint').hidden = true; }
  $('cleanBtn').onclick = function () { clean(true); };
  // leaving full screen with the browser's own Esc also brings the buttons back
  document.addEventListener('fullscreenchange', function () { if (!document.fullscreenElement && rec && rec.mr) { recStop(); return; } if (!document.fullscreenElement && app.classList.contains('clean')) clean(false); });

  // ---- in-app recorder: films this tab at full resolution with the app's own sound, from just before the first note to the end
  var rec = null;
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function recType() { var t = ['video/mp4;codecs=avc1.640032,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']; for (var i = 0; i < t.length; i++) if (MediaRecorder.isTypeSupported(t[i])) return t[i]; return ''; }
  async function recAsk() {
    if (rec) return;
    if (!S.score || !P.dur) { hint('Open a song first'); return; }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia || !window.MediaRecorder) { hint('Recording needs Chrome, Edge or Brave on a computer'); return; }
    if (P.playing) P.pause(); closeOpts();
    var scr;
    try { scr = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 60 }, cursor: 'never' }, audio: false, preferCurrentTab: true, selfBrowserSurface: 'include', surfaceSwitching: 'exclude', monitorTypeSurfaces: 'exclude' }); }
    catch (e) { hint(e && e.name === 'NotAllowedError' ? 'Recording cancelled' : 'Recording is not possible here. Open the app in its own browser tab'); return; }
    rec = { scr: scr, vt: scr.getVideoTracks()[0], chunks: [] };
    rec.vt.addEventListener('ended', function () { recStop(); });
    if (rec.vt.getSettings().displaySurface && rec.vt.getSettings().displaySurface !== 'browser') hint('Tip: pick "This tab" for the sharpest video');
    $('recGo').hidden = false; $('recYes').focus();
  }
  async function recGo() {
    $('recGo').hidden = true; app.classList.add('rec'); clean(true, true);
    await wait(1000); // let full screen settle
    if (!rec) return;
    var w = Math.round(innerWidth * devicePixelRatio), h = Math.round(innerHeight * devicePixelRatio);
    try { await rec.vt.applyConstraints({ width: w, height: h, frameRate: 60 }); } catch (e) {}
    var type = recType(), mr;
    try { mr = new MediaRecorder(new MediaStream([rec.vt, P.stream().getAudioTracks()[0]]), { mimeType: type, videoBitsPerSecond: Math.round(Math.min(40e6, Math.max(10e6, w * h * 60 * 0.12))), audioBitsPerSecond: 320000 }); }
    catch (e) { hint('This browser cannot record video'); recDone(); return; }
    rec.type = mr.mimeType || type; rec.mr = mr;
    mr.ondataavailable = function (e) { if (e.data && e.data.size && rec) rec.chunks.push(e.data); };
    mr.onstop = recSave;
    var first = S.notes.reduce(function (a, n) { return Math.min(a, n.t0); }, P.dur);
    P.loop = null; P.onstate('loop'); P.seek(Math.max(0, first - 1.5)); dirty = true;
    mr.start(1000); await wait(1200); // a still moment before the music starts
    if (!rec || rec.stopping) return;
    rec.on = true; P.play();
  }
  function recStop() { if (!rec || rec.stopping) return; rec.stopping = true; rec.on = false; if (P.playing) P.pause(); if (rec.mr && rec.mr.state !== 'inactive') rec.mr.stop(); else recDone(); }
  function recDone() { if (!rec) return null; var r = rec; rec = null; r.scr.getTracks().forEach(function (t) { t.stop(); }); app.classList.remove('rec'); $('recGo').hidden = true; clean(false); return r; }
  async function recSave() {
    var r = recDone(); if (!r || !r.chunks.length) return;
    var blob = new Blob(r.chunks, { type: r.type.split(';')[0] }), name = 'ColorKeys - ' + (($('title').textContent || 'song').replace(/\.[^.]{2,4}$/, '').replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'song') + (/mp4/.test(r.type) ? '.mp4' : '.webm');
    var size = ' (' + Math.round(blob.size / 1e6) + ' MB)';
    try { if (typeof claude !== 'undefined' && claude.use) { var d = await claude.use('downloads'); if (d) { await d.save({ filename: name, data: blob }); hint('Saved ' + name + size); return; } } } catch (e) {}
    var a = document.createElement('a'), u = URL.createObjectURL(blob); a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(u); }, 120000);
    hint('Saved ' + name + size);
  }
  // ================= reels: a 1080 × 1920 video for YouTube Shorts, TikTok and Instagram Reels =================
  // The app draws it itself, so no screen sharing and full sharpness: the title on top, the falling notes and the
  // keyboard (only the song's own keys) in the middle, room at the bottom for the apps' captions and buttons.
  // A part or loop you picked becomes the reel; with none, the whole song. Always the app's own piano sound.
  var reel = null, SPAN = 24; /* a reel shows at least 2 octaves: big notes on a phone */
  function wrapText(g, s, maxW) { var words = s.split(' '), lines = [], cur = ''; words.forEach(function (w) { var t = cur ? cur + ' ' + w : w; if (g.measureText(t).width > maxW && cur) { lines.push(cur); cur = w; } else cur = t; }); if (cur) lines.push(cur); return lines; }
  /* Shorts formats: a hook from the very first frame, a label (Part 1/2, Level, 50% speed), an end card that gives a reason to follow.
     {s} in a hook becomes the clip's length in seconds. */
  var SHORTS = {
    plain: {},
    learn: { hook: 'LEARN THIS IN {s} SECONDS', end: 'FOLLOW FOR MORE SONGS' },
    rh: { hand: 'R', hook: 'LEARN THE MELODY', tag: 'PART 1/2  ·  RIGHT HAND', end: 'FOLLOW FOR PART 2' },
    lh: { hand: 'L', hook: 'NOW THE LEFT HAND', tag: 'PART 2/2  ·  LEFT HAND', end: 'NOW TRY BOTH HANDS!' },
    slow: { speed: 0.5, hook: 'SLOW & EASY', tag: '50% SPEED', end: 'FOLLOW FOR THE FULL SONG' },
    guess: { guess: true, end: 'FOLLOW FOR MORE' },
    level: { level: true, hook: 'WHICH LEVEL ARE YOU?', end: 'COMMENT YOUR LEVEL' }
  };
  var LVLTAG = { easy: 'LEVEL 1: EASY', medium: 'LEVEL 2: MEDIUM', two: 'LEVEL 3: PRO', full: 'LEVEL 3: PRO' };
  function shortOpt(o) {
    o = Object.assign({}, SHORTS[(o && o.format) || ($('reelFmt') && $('reelFmt').value) || 'plain'] || {}, o || {});
    if (o.level && !o.tag && window.Learn) o.tag = LVLTAG[Learn.level()] || '';
    if (o.theme == null && /christmas|xmas|jingle|carol|silent night|santa|snow|noel|deck the halls|merry|herald|god rest|joy to the world/i.test(S.name)) o.theme = 'xmas';
    return o;
  }
  function songName() { return S.name.replace(/\((piano )?(cover|tutorial|version)[^)]*\)/ig, '').replace(/\s+/g, ' ').trim(); }
  function fitFont(g, txt, maxW, big, small, weight) { var px = big; do { g.font = weight + ' ' + px + 'px Figtree,system-ui,sans-serif'; if (g.measureText(txt).width <= maxW) break; px -= 2; } while (px > small); return px; }
  function reelHead(g, W, H, t, o, a, b) {
    o = o || {}; g.fillStyle = '#131115'; g.fillRect(0, 0, W, H); g.textAlign = 'left'; g.textBaseline = 'middle';
    for (var i = 1; i <= 5; i++) { g.fillStyle = FING[i]; rr(g, 60 + (i - 1) * 14, 60 + (i % 2) * 6, 10, 32 - (i % 2) * 6, 3); }
    g.font = '800 34px Figtree,system-ui,sans-serif'; g.fillStyle = '#ff8080'; g.fillText('ColorKeys', 140, 77); g.fillStyle = '#f4efe9'; g.fillText('Piano', 140 + g.measureText('ColorKeys ').width, 77);
    var name = songName(), secs = a != null && b != null ? Math.max(5, Math.round((b - a) / (P.speed || 1) / 5) * 5) : 30;
    var reveal = o.guess && t != null && b != null && t >= b - 4 * (P.speed || 1), hook = o.guess ? (reveal ? name : 'GUESS THE SONG?') : o.hook ? o.hook.replace('{s}', secs) : '';
    if (hook) {
      g.textAlign = 'center'; fitFont(g, hook, W - 120, 84, 46, 900); g.fillStyle = reveal ? '#ffffff' : '#ffd84d'; g.fillText(hook, W / 2, 168);
      var sub = o.guess ? (reveal ? 'Did you get it right?' : 'Comment your answer before it ends!') : name + (o.tag ? '' : '  ·  piano');
      fitFont(g, sub, W - 140, 38, 26, 600); g.fillStyle = '#d9d3cc'; g.fillText(sub, W / 2, 236);
      if (o.tag) { g.font = '800 30px Figtree,system-ui,sans-serif'; var tw = g.measureText(o.tag).width + 56; g.fillStyle = '#ffd84d'; rr(g, (W - tw) / 2, 268, tw, 46, 23); g.fillStyle = '#131115'; g.fillText(o.tag, W / 2, 292); }
    } else {
      g.font = '800 56px Figtree,system-ui,sans-serif'; var lines = wrapText(g, name, W - 120); if (lines.length > 2) { g.font = '800 44px Figtree,system-ui,sans-serif'; lines = wrapText(g, name, W - 120).slice(0, 3); }
      g.fillStyle = '#ffffff'; lines.forEach(function (l, j) { g.fillText(l, 60, 160 + j * 62); });
      g.font = '600 30px Figtree,system-ui,sans-serif'; g.fillStyle = '#9a939c'; g.fillText(o.tag || 'Piano tutorial  ·  2 hands' + (P.speed !== 1 ? '  ·  ' + Math.round(P.speed * 100) + '% speed' : ''), 60, 160 + lines.length * 62 + 6);
    }
    if (t != null && a != null && b > a) { var f = Math.max(0, Math.min(1, (t - a) / (b - a))); g.fillStyle = 'rgba(255,255,255,.12)'; rr(g, 60, H - 12, W - 120, 6, 3); if (f > 0) { g.fillStyle = '#ff8080'; rr(g, 60, H - 12, Math.max(6, (W - 120) * f), 6, 3); } } /* progress: people stay when they see the end is near */
  }
  function reelEnd(g, W, y0, h, t, o, b) { /* the last 2.5 s: a reason to follow */
    var q = P.speed || 1; if (!o || !o.end || t == null || b == null || t < b - 2.5 * q) return; var k = Math.min(1, (t - (b - 2.5 * q)) / (0.3 * q)), /* in seconds of video, also when slowed down */ y = y0 + h * 0.32;
    g.save(); g.globalAlpha = k; g.fillStyle = 'rgba(19,17,21,.9)'; rr(g, 70, y, W - 140, 230, 34); g.textAlign = 'center'; g.textBaseline = 'middle';
    fitFont(g, o.end, W - 220, 76, 44, 900); g.fillStyle = '#ffd84d'; g.fillText(o.end, W / 2, y + 92);
    g.font = '700 34px Figtree,system-ui,sans-serif'; g.fillStyle = '#f4efe9'; g.fillText(o.end2 || 'A new piano song every day', W / 2, y + 164); g.restore();
  }
  function snow(g, W, H, t) { g.save(); g.fillStyle = '#ffffff'; for (var i = 0; i < 70; i++) { var sp = 38 + (i % 5) * 14, x = ((i * 137.5) % W) + Math.sin(t * 0.9 + i) * 18, y = ((i * 263) % H + t * sp) % H; g.globalAlpha = 0.18 + (i % 3) * 0.08; g.beginPath(); g.arc(x, y, 2 + (i % 3), 0, 7); g.fill(); } g.restore(); }
  function reelFrame(g, W, H, HEAD, FOOT, t, o, a, b, v, rc) {
    reelHead(g, W, HEAD, t, o, a, b); v.rg.setTransform(2, 0, 0, 2, 0, 0); drawRoll(t, { g: v.rg, w: rc.width / 2, h: rc.height / 2, reel: true }); g.drawImage(rc, 0, HEAD); reelFoot(g, W, H, FOOT);
    if (o.theme === 'xmas') snow(g, W, H, t); reelEnd(g, W, HEAD, rc.height, t, o, b);
  }
  function reelFoot(g, W, H, F) { g.fillStyle = '#131115'; g.fillRect(0, H - F, W, F); g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '600 28px Figtree,system-ui,sans-serif'; g.fillStyle = '#7b747c'; g.fillText('Learn it slowly on ColorKeys Piano', W / 2, H - F + 46); }
  // ================= the 16:9 video, also drawn by the app (no screen sharing, nothing to film) =================
  // The page is laid out at 1920 × 1080 (shown scaled down) and every frame is painted from it: the header, the sheet
  // music (each line as a sharp picture, the notes now playing ringed, the red play line) and the falling notes.
  function svgImg(el) { var s = new XMLSerializer().serializeToString(el); if (s.indexOf('xmlns="http://www.w3.org/2000/svg"') < 0) s = s.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"'); var im = new Image(); im.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(s); return im; }
  function paintWide(g, t, v) {
    var A = app.getBoundingClientRect(), k = v.k;
    function lr(el) { var r = el.getBoundingClientRect(); return { x: (r.left - A.left) / k, y: (r.top - A.top) / k, w: r.width / k, h: r.height / k }; }
    function font(c) { return c.fontWeight + ' ' + c.fontSize + ' ' + c.fontFamily; }
    g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#131115'; g.fillRect(0, 0, 1920, 1080); g.textAlign = 'left'; g.textBaseline = 'middle';
    var bs = document.querySelector('.brand svg'), r; if (!v.brand) v.brand = svgImg(bs); r = lr(bs); if (v.brand.complete && v.brand.naturalWidth) g.drawImage(v.brand, r.x, r.y, r.w, r.h);
    var b = document.querySelector('.brand b'); if (b.offsetParent) { r = lr(b); var cb = getComputedStyle(b), x = r.x; g.font = font(cb); b.childNodes.forEach(function (nd) { var tx = nd.textContent; g.fillStyle = nd.nodeType === 1 ? getComputedStyle(nd).color : cb.color; g.fillText(tx, x, r.y + r.h / 2); x += g.measureText(tx).width; }); }
    var so = document.querySelector('.song'); if (so.offsetParent) { r = lr(so); g.fillStyle = getComputedStyle(so).borderLeftColor; g.fillRect(r.x, r.y, 1, r.h); }
    ['title', 'sub'].forEach(function (id) { var e = $(id); if (!e.offsetParent) return; var q = lr(e), c = getComputedStyle(e); g.font = font(c); g.fillStyle = c.color; g.fillText(e.textContent, q.x, q.y + q.h / 2); });
    var sh = $('sheet'), sr = lr(sh); g.save(); g.fillStyle = '#ffffff'; rr(g, sr.x, sr.y, sr.w, sr.h, 14); g.beginPath(); g.rect(sr.x, sr.y, sr.w, sr.h); g.clip();
    sh.querySelectorAll('.sys svg').forEach(function (sv) { var q = lr(sv); if (q.y > sr.y + sr.h || q.y + q.h < sr.y) return; var im = v.imgs.get(sv); if (!im) { im = svgImg(sv); v.imgs.set(sv, im); } if (im.complete && im.naturalWidth) g.drawImage(im, q.x, q.y, q.w, q.h); else v.wait = im; });
    g.strokeStyle = '#a3162b'; g.lineWidth = 2.5; g.shadowColor = '#a3162b'; g.shadowBlur = 6;
    S.lit.forEach(function (p) { p.els.forEach(function (e) { var q = lr(e); if (!q.w || q.w > 40 || q.h > 40) return; g.beginPath(); g.ellipse(q.x + q.w / 2, q.y + q.h / 2, q.w / 2 + 3, q.h / 2 + 3, 0, 0, 7); g.stroke(); }); });
    g.shadowBlur = 0; var ph = $('ph'); if (ph.style.display !== 'none') { var q2 = lr(ph); g.globalAlpha = 0.75; g.fillStyle = '#a3162b'; rr(g, q2.x, q2.y, q2.w, q2.h, 2); g.globalAlpha = 1; }
    g.restore();
    var st = lr($('stage')), w = Math.round(st.w), h = Math.round(st.h); if (v.rc.width !== w || v.rc.height !== h) { v.rc.width = w; v.rc.height = h; }
    v.rg.setTransform(1, 0, 0, 1, 0, 0); drawRoll(t, { g: v.rg, w: w, h: h }); g.drawImage(v.rc, Math.round(st.x), Math.round(st.y));
  }
  // kind 'reel': 1080 × 1920 for Shorts, TikTok and Reels (a part or loop you picked, else the whole song);
  // kind 'wide': 1920 × 1080 for YouTube, always the whole song. Both use the app's own piano sound and save an MP4.
  async function movieGo(kind) {
    if (rec || reel) return; if (!S.score || !S.notes.length || $('play').disabled) { hint('Open a song first'); return; }
    if ($('waitBtn') && $('waitBtn').getAttribute('aria-pressed') === 'true') { hint('Turn Wait off first: the video plays by itself'); return; }
    if (typeof MediaRecorder === 'undefined' || !HTMLCanvasElement.prototype.captureStream) { hint('This browser cannot make videos'); return; }
    var isReel = kind === 'reel'; if (!isReel && innerWidth < 900) { hint('Use a computer (or a wider window) for the YouTube video, or make a Reel'); return; }
    var W = isReel ? 1080 : 1920, H = isReel ? 1920 : 1080, HEAD = 330, FOOT = 300, c = document.createElement('canvas'), g = c.getContext('2d'), rc = document.createElement('canvas'); c.width = W; c.height = H;
    var v = { k: 1, rc: rc, rg: rc.getContext('2d'), imgs: new Map(), brand: null }; if (isReel) { rc.width = W; rc.height = H - HEAD - FOOT; }
    var o = isReel ? shortOpt() : {}, was = { hand: P.hand, speed: P.speed }; if (o.hand) P.hand = o.hand; if (o.speed) P.speed = o.speed;
    var first = S.notes.reduce(function (a, n) { return Math.min(a, n.t0); }, P.dur), last = S.notes.reduce(function (a, n) { return Math.max(a, n.t1); }, 0), keep = P.loop, part = isReel && P.loop;
    var a = part ? P.loop[0] : Math.max(0, first - (isReel ? 0.12 : 1.5)), b = part ? P.loop[1] : Math.min(P.dur, last + 0.5);
    if (isReel) { var fn = S.notes.reduce(function (x, n) { return n.t0 >= a - 0.01 && n.t0 < b && (P.hand === 'both' || n.h === P.hand) ? Math.min(x, n.t0) : x; }, b); if (fn < b && fn - a > 0.2) a = fn - 0.12; }
    if (P.playing) P.pause(); P.loop = null; P.onstate('loop'); if (P.src === 'rec') { P.src = 'piano'; setSrc(); }
    if (!isReel) { v.k = Math.min(innerWidth / 1920, innerHeight / 1080); app.classList.add('clean', 'rec'); app.style.cssText = 'position:fixed;left:0;top:0;width:1920px;height:1080px;min-height:0;transform:scale(' + v.k + ');transform-origin:0 0;z-index:40'; await wait(900); }
    if (isReel) { var lo = 108, hi = 21; S.notes.forEach(function (n) { if (n.t1 > a && n.t0 < b && (P.hand === 'both' || n.h === P.hand)) { lo = Math.min(lo, n.midi); hi = Math.max(hi, n.midi); } }); if (lo <= hi) { lo = Math.max(21, lo - 2); hi = Math.min(108, hi + 2); while (hi - lo < SPAN) { if (lo > 21) lo--; if (hi < 108) hi++; } if (BL[lo % 12]) lo--; if (BL[hi % 12]) hi++; S.range = [lo, hi]; } } /* a reel shows only the keys this clip uses: bigger notes, finger numbers readable on a phone */
    P.seek(a); dirty = true;
    var type = recType(), stream = c.captureStream(60), mr; stream.addTrack(P.stream().getAudioTracks()[0]);
    try { mr = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: isReel ? 16000000 : 20000000, audioBitsPerSecond: 320000 }); } catch (e) { movieEnd(); hint('This browser cannot make videos'); return; }
    reel = { mr: mr, chunks: [], type: mr.mimeType || type, b: b, keep: keep, done: false, kind: kind, was: was };
    mr.ondataavailable = function (e) { if (e.data && e.data.size && reel) reel.chunks.push(e.data); };
    mr.onstop = reelSave;
    (function frame() {
      if (!reel) return; var t = P.playing ? P.time() : P.pos;
      if (isReel) reelFrame(g, W, H, HEAD, FOOT, t, o, a, b, v, rc); /* drawn as on a phone screen: big, readable notes */
      else paintWide(g, t, v);
      if (!reel.done && reel.started && (t >= reel.b + (isReel ? 1 : 2.5) || !P.playing)) { reel.done = true; if (P.playing) P.pause(); setTimeout(reelStop, isReel ? 400 : 1500); }
      requestAnimationFrame(frame);
    })();
    mr.start(1000); $(isReel ? 'reelBtn' : 'recBtn').setAttribute('aria-pressed', 'true');
    hint((isReel ? (part ? 'Making a reel of this part' : 'Making a reel of the whole song (tip: pick a part first for a short one)') : 'Making the YouTube video of the whole song') + '. Keep this tab in front. Esc stops');
    await wait(isReel ? 700 : 1500); if (!reel) return; reel.started = true; P.play();
  }
  /* movieFile: the same video as movieGo, but drawn frame by frame and encoded with WebCodecs, never filmed in real time,
     so a covered or busy window cannot drop frames. Returns raw H.264 (Annex B); movieSound records the matching piano sound. */
  async function movieFile(kind, opt) {
    var fps = (opt && opt.fps) || 60, isReel = kind === 'reel'; opt = isReel ? shortOpt(opt) : (opt || {});
    var was = { hand: P.hand, speed: P.speed }; if (opt.hand) P.hand = opt.hand; if (opt.speed) P.speed = opt.speed;
    var W = isReel ? 1080 : 1920, H = isReel ? 1920 : 1080, HEAD = 330, FOOT = 300, c = document.createElement('canvas'), g = c.getContext('2d'), rc = document.createElement('canvas'); c.width = W; c.height = H;
    var v = { k: 1, rc: rc, rg: rc.getContext('2d'), imgs: new Map(), brand: null }; if (isReel) { rc.width = W; rc.height = H - HEAD - FOOT; }
    var first = S.notes.reduce(function (x, n) { return Math.min(x, n.t0); }, P.dur), last = S.notes.reduce(function (x, n) { return Math.max(x, n.t1); }, 0);
    var a = opt.a != null ? opt.a : Math.max(0, first - (isReel ? 0.12 : 1.5)), b = opt.b != null ? opt.b : Math.min(P.dur, last + 0.5) + (isReel ? 1 : 2.5);
    if (isReel && opt.trim !== false) { var fn = S.notes.reduce(function (x, n) { return n.t0 >= a - 0.01 && n.t0 < b && (P.hand === 'both' || n.h === P.hand) ? Math.min(x, n.t0) : x; }, b); if (fn < b && fn - a > 0.2) a = fn - 0.12; } /* start on the music: no silent first second */
    var bEnd = isReel ? b - 1 : b, sp = P.speed || 1;
    if (P.playing) P.pause(); var keep = P.loop; P.loop = null; P.onstate('loop'); if (P.src === 'rec') { P.src = 'piano'; setSrc(); }
    if (!isReel) { v.k = Math.min(innerWidth / 1920, innerHeight / 1080); app.classList.add('clean', 'rec'); app.style.cssText = 'position:fixed;left:0;top:0;width:1920px;height:1080px;min-height:0;transform:scale(' + v.k + ');transform-origin:0 0;z-index:40'; await wait(900); }
    if (isReel) { var lo = 108, hi = 21; S.notes.forEach(function (n) { if (n.t1 > a && n.t0 < b && (P.hand === 'both' || n.h === P.hand)) { lo = Math.min(lo, n.midi); hi = Math.max(hi, n.midi); } }); if (lo <= hi) { lo = Math.max(21, lo - 2); hi = Math.min(108, hi + 2); while (hi - lo < 35) { if (lo > 21) lo--; if (hi < 108) hi++; } if (BL[lo % 12]) lo--; if (BL[hi % 12]) hi++; S.range = [lo, hi]; } }
    var chunks = [], err = null, enc = new VideoEncoder({ output: function (ch) { var u = new Uint8Array(ch.byteLength); ch.copyTo(u); chunks.push(u); }, error: function (e) { err = e; } });
    enc.configure({ codec: 'avc1.640033', width: W, height: H, bitrate: opt.bitrate || (isReel ? 12e6 : 14e6), framerate: fps, latencyMode: 'quality', avc: { format: 'annexb' } });
    function ready(im) { return new Promise(function (r) { if (im.complete) return r(); im.addEventListener('load', r, { once: true }); im.addEventListener('error', r, { once: true }); setTimeout(r, 1500); }); }
    async function draw(t) {
      P.seek(t); follow(t);
      if (isReel) { reelFrame(g, W, H, HEAD, FOOT, t, opt, a, bEnd, v, rc); return; }
      for (var tries = 0; tries < 3; tries++) { v.wait = null; paintWide(g, t, v); if (v.brand && !v.brand.complete) v.wait = v.brand; if (!v.wait) return; await ready(v.wait); }
    }
    var n = Math.ceil((b - a) / sp * fps), start = performance.now();
    try {
      for (var i = 0; i < n && !err; i++) {
        await draw(a + i / fps * sp);
        if (opt.peek && opt.peek.some(function (q) { return Math.abs(a + i / fps * sp - q) < 0.5 / fps * sp; })) (opt.shots = opt.shots || []).push(c.toDataURL('image/jpeg', 0.8)); /* test pictures of chosen moments */
        var fr = new VideoFrame(c, { timestamp: Math.round(i * 1e6 / fps), duration: Math.round(1e6 / fps) });
        enc.encode(fr, { keyFrame: i % (fps * 2) === 0 }); fr.close();
        while (enc.encodeQueueSize > 6) await wait(2);
        if (i % 20 === 0) { await wait(0); if (opt.progress) opt.progress(i / n); }
      }
      await enc.flush();
    } finally { try { enc.close(); } catch (e) {} movieEnd(); P.loop = keep; P.onstate('loop'); P.hand = was.hand; P.speed = was.speed; P.seek(a); }
    return { video: new Blob(chunks, { type: 'video/h264' }), a: a, b: b, speed: sp, hand: opt.hand || 'both', opt: opt, shots: opt.shots || [], fps: fps, frames: n, secs: Math.round((performance.now() - start) / 1000), err: err ? String(err) : null };
  }
  /* the piano sound from a to b, recorded in real time (audio is never slowed by a covered window). lead = seconds of silence before a */
  async function movieSound(a, b, opt) {
    opt = opt || {}; var was = { hand: P.hand, speed: P.speed }; if (opt.hand) P.hand = opt.hand; if (opt.speed) P.speed = opt.speed;
    if (P.playing) P.pause(); if (P.src === 'rec') { P.src = 'piano'; setSrc(); } var keep = P.loop; P.loop = null; P.seek(a);
    var mr = new MediaRecorder(new MediaStream([P.stream().getAudioTracks()[0]]), { mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 256000 }), ch = [], stopped = new Promise(function (r) { mr.onstop = r; });
    mr.ondataavailable = function (e) { if (e.data && e.data.size) ch.push(e.data); };
    mr.start(1000); var t0 = performance.now(); await wait(400);
    P.play(); while (!P.playing) await wait(5); var lead = (performance.now() - t0) / 1000 - (P.time() - a) / (P.speed || 1);
    while (P.playing && P.time() < b) await wait(100);
    if (P.playing) P.pause(); await wait(500); mr.stop(); await stopped; P.loop = keep; P.onstate('loop'); P.hand = was.hand; P.speed = was.speed;
    return { audio: new Blob(ch, { type: 'audio/webm' }), lead: lead };
  }
  function movieEnd() { S.range = null; app.style.cssText = ''; app.classList.remove('rec', 'clean'); $('reelBtn').setAttribute('aria-pressed', 'false'); $('recBtn').setAttribute('aria-pressed', 'false'); dirty = true; }
  function reelStop() { if (reel && reel.mr.state !== 'inactive') reel.mr.stop(); }
  async function reelSave() {
    var r = reel; reel = null; movieEnd(); if (!r) return; P.loop = r.keep; P.onstate('loop'); if (r.was) { P.hand = r.was.hand; P.speed = r.was.speed; spdText(); }
    if (!r.chunks.length) return; var blob = new Blob(r.chunks, { type: r.type.split(';')[0] });
    var name = (r.kind === 'reel' ? 'ColorKeys reel - ' : 'ColorKeys - ') + (S.name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'song') + (/mp4/.test(r.type) ? '.mp4' : '.webm'), size = ' (' + Math.round(blob.size / 1e6) + ' MB)';
    try { if (typeof claude !== 'undefined' && claude.use) { var d = await claude.use('downloads'); if (d) { await d.save({ filename: name, data: blob }); hint('Saved ' + name + size); return; } } } catch (e) {}
    var el = document.createElement('a'), u = URL.createObjectURL(blob); el.href = u; el.download = name; document.body.appendChild(el); el.click(); el.remove(); setTimeout(function () { URL.revokeObjectURL(u); }, 120000);
    hint('Saved ' + name + size);
  }
  $('reelBtn').onclick = function () { movieGo('reel'); };
  $('recBtn').onclick = function () { movieGo('wide'); }; /* the old screen recording stays below, unused */

   $('recYes').onclick = recGo; $('recNo').onclick = function () { recDone(); };
  $('openBtn').onclick = function () { $('file').click(); }; $('file').onchange = function () { var f = this.files[0]; this.value = ''; if (f) openFile(f); };
  ['dragenter', 'dragover'].forEach(function (n) { addEventListener(n, function (e) { e.preventDefault(); app.classList.add('over'); }); }); addEventListener('dragleave', function (e) { if (!e.relatedTarget) app.classList.remove('over'); }); addEventListener('drop', function (e) { e.preventDefault(); app.classList.remove('over'); var f = e.dataTransfer.files[0]; if (f) openFile(f); });
  // a clicked button lets go of the keyboard, so Space and Enter never repeat it
  document.addEventListener('click', function (e) { var b = e.target.closest && e.target.closest('button'); if (b && e.detail > 0 && !rec) b.blur(); });
  addEventListener('keyup', function (e) { if ((e.key === ' ' || e.key === 'Enter') && e.target.tagName === 'BUTTON' && !rec && !/SELECT|INPUT/.test(e.target.tagName)) e.preventDefault(); });
  addEventListener('keydown', function (e) {
    if (/SELECT|INPUT/.test(e.target.tagName) || e.metaKey || e.ctrlKey || e.altKey) return; var k = e.key;
    if (reel) { e.preventDefault(); if (k === 'Escape') { reel.done = true; if (P.playing) P.pause(); reelStop(); } return; }
    if (rec) { if (k === 'Escape') { e.preventDefault(); if (rec.mr) recStop(); else recDone(); } else if (rec.mr) e.preventDefault(); return; }
    if (k === ' ') { e.preventDefault(); if (!e.repeat) toggle(); } /* Space is always play / pause, never the last button you clicked */
    else if (k === 'Enter') { e.preventDefault(); if (!e.repeat) P.stop(); } /* Enter stops and goes back to the start */
    else if (/^[1-9]$/.test(k)) { if (pins[+k - 1] != null) toPin(+k - 1); }
    else if (k === 'ArrowLeft' || k === 'ArrowRight') { e.preventDefault(); step(k === 'ArrowLeft' ? -1 : 1); }
    else if (k === 'Backspace' || k === 'a' || k === 'A') { e.preventDefault(); again(); } else if (k === 'm' || k === 'M') pin(); else if (k === 'g' || k === 'G') goBar();
    else if (k === '-' || k === '_') speed(-1); else if (k === '=' || k === '+') speed(1);
    else if (k === 'Home') P.stop(); else if (k === 'Escape') { closeOpts(); if (app.classList.contains('clean')) clean(false); }
    else if (k === 'c' || k === 'C') clean(!app.classList.contains('clean'));
    else if (k === 'r' || k === 'R') movieGo('wide'); else if (k === 'v' || k === 'V') movieGo('reel');
  });
  $('save').onclick = async function () {
    var btn = this, sv = $('sheet').querySelectorAll('svg'), note = function (t) { btn.textContent = t; setTimeout(function () { btn.textContent = 'Save the sheet (SVG)'; }, 2200); }; if (!sv.length) return;
    var W = +sv[0].getAttribute('width'), H = 60, body = ''; S.lit.forEach(function (p) { p.els.forEach(function (e) { e.classList.remove('on' + p.h); }); }); S.lit = [];
    sv.forEach(function (s) { body += '<g transform="translate(0,' + H + ')">' + s.innerHTML + '</g>'; H += +s.getAttribute('height'); });
    var esc = S.name.replace(/[<>&"']/g, ' '), xml = '<svg xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '"><rect width="100%" height="100%" fill="#fff"/><text x="' + W / 2 + '" y="34" text-anchor="middle" font-family="sans-serif" font-size="20" font-weight="700">' + esc + '</text>' + body + '</svg>';
    try { var d = await claude.use('downloads'); if (!d) return note('Saving is not available here'); await d.save({ filename: 'sheet-music.svg', data: xml }); note('Saved'); } catch (e) { if (!e || e.code !== 'declined') note('Could not save'); }
  };

  // ================= one picture loop for sheet, map and piano =================
  var lastT = -1;
  (function frame() { requestAnimationFrame(frame); if (window.Learn) Learn.frame(); if (!P.playing && !dirty) return; dirty = false; var t = P.playing ? P.time() : P.pos; drawRoll(t); paintMap(t); follow(t); if (Math.abs(t - lastT) > 0.2 || !P.playing) { lastT = t; $('now').textContent = mmss(t); $('len').textContent = mmss(P.dur); mc.setAttribute('aria-valuemax', Math.round(P.dur)); mc.setAttribute('aria-valuenow', Math.round(t)); mc.setAttribute('aria-valuetext', mmss(t)); } })();
  var rw = 0, rz = 0; var sizeWatch = new ResizeObserver(function () { dirty = true; clearTimeout(rz); rz = setTimeout(function () { drawMap(); if ($('sheet').clientWidth + ':' + $('sheet').clientHeight !== rw) { rw = $('sheet').clientWidth + ':' + $('sheet').clientHeight; if (S.score) drawSheet(); dirty = true; } }, 120); }); sizeWatch.observe($('top')); sizeWatch.observe($('stage'));
  window.__app = { S: S, P: P, open: openFile, build: build, hint: hint, held: function () { return held; }, redraw: function () { dirty = true; }, setSrc: setSrc, spdText: spdText, toggle: toggle, isRec: function () { return !!rec; }, movieFile: movieFile, movieSound: movieSound, shorts: SHORTS, shortOpt: shortOpt };

  // pick up where you left off, or show the example
  (async function () { var last = await Promise.race([kv('readonly', function (s) { return s.get('last'); }), new Promise(function (r) { setTimeout(r, 1500); })]); if (S.job) return; if (last && last.blob) { openFile(new File([last.blob], last.name, { type: last.blob.type })); return; } example();
    // get the piano model ready in the background, so opening a song is quicker
    var keep = $('sub').textContent; kitTick = function (f) { if (!S.job) $('sub').textContent = 'Getting the piano model ready… ' + Math.round(f * 100) + '%'; };
    loadKit().then(function () { if (!S.job) $('sub').textContent = keep; }, function () { if (!S.job) $('sub').textContent = keep; });
  })();
})();
