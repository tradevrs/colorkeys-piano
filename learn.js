/* Practice tools for ColorKeys. Every one has its own switch:
   wait mode (the music waits until you play the right keys: MIDI keyboard, microphone or the keys on screen),
   simpler arrangements (Easy / Medium / Full), a loop that speeds up after each clean pass,
   song sections with a score per section, count-in, metronome, and a preview of the next notes on the keyboard. */
(function () {
  'use strict';
  var $ = function (i) { return document.getElementById(i); };
  var O = { wait: false, mic: false, level: 'two', ramp: false, parts: true, countin: false, metro: false, preview: false };
  try { var saved = JSON.parse(localStorage.getItem('ck-learn') || '{}'); for (var k in saved) if (k in O) O[k] = saved[k]; } catch (e) {}
  function store() { try { localStorage.setItem('ck-learn', JSON.stringify(O)); } catch (e) {} }
  function A() { return window.__app; }
  function now() { return performance.now(); }
  function size(o) { var n = 0; for (var k in o) n++; return n; }
  var L = window.Learn = {};
  L.level = function () { return O.level; };

  // ================= simpler arrangements =================
  // Medium: the melody with at most one note under it, and one bass note per beat.
  // Easy: only the melody, and one bass note per bar, held for the whole bar.
  L.simplify = function (full, lvl, sc) {
    function groups(list) { var out = [], c = null; list.slice().sort(function (a, b) { return a.t0 - b.t0 || a.midi - b.midi; }).forEach(function (n) { if (!c || n.t0 - c[0].t0 > 0.04) { c = [n]; out.push(c); } else c.push(n); }); return out; }
    function copy(n, t1) { return { midi: n.midi, t0: n.t0, t1: t1 == null ? n.t1 : t1, vel: n.vel, h: n.h }; }
    var out = [];
    if (lvl === 'two') return twoHands(full, groups, copy);
    groups(full.filter(function (n) { return n.h !== 'L'; })).forEach(function (g) {
      g.sort(function (a, b) { return b.midi - a.midi; }); out.push(copy(g[0]));
      if (lvl === 'medium' && g[1] && g[0].midi - g[1].midi <= 9) out.push(copy(g[1]));
    });
    var step = lvl === 'easy' ? sc.barUnits : 4, slot = {};
    groups(full.filter(function (n) { return n.h === 'L'; })).forEach(function (g) {
      var k = Math.floor((sc.unitAt(g[0].t0) + 0.5) / step); if (slot[k]) return;
      slot[k] = g.reduce(function (a, n) { return n.midi < a.midi ? n : a; });
    });
    Object.keys(slot).forEach(function (k) { var n = slot[k], end = sc.timeAt((+k + 1) * step) - 0.03; out.push(copy(n, Math.max(n.t0 + 0.15, end))); });
    return out.sort(function (a, b) { return a.t0 - b.t0 || a.midi - b.midi; });
  };

  // 2 hands: many covers are recorded with more notes than two hands can play (overdubs, a "third hand").
  // Walks through the song moment by moment, with a model of both hands: where each one is and when it last played.
  // Every moment the notes are shared out between the hands in the way that loses the least music, given that
  // a hand reaches about an octave, has five fingers, needs time to jump, and the hands never cross.
  // Keys a hand can no longer hold are let go, as a pianist does with the pedal down.
  function twoHands(full, groups, copy) {
    function lo(l) { return l.reduce(function (a, n) { return Math.min(a, n.midi); }, 999); }
    function hi(l) { return l.reduce(function (a, n) { return Math.max(a, n.midi); }, -1); }
    // at most five notes within an octave, starting from the main voice: the top for the right hand, the bottom for the left
    function fit(l, side) {
      var s = l.slice().sort(function (a, b) { return side === 'R' ? b.midi - a.midi : a.midi - b.midi; }), keep = [];
      s.forEach(function (n) { if (keep.length < 5 && Math.abs(n.midi - s[0].midi) <= 12) keep.push(n); });
      return keep;
    }
    // time needed to get there: jumping further than the hand's span takes longer
    // measured from the nearest key the hand just played: in a run or arpeggio the hand slides along, it does not jump
    function canMove(h, keep, t) {
      if (h.t < -1 || !h.keys || !h.keys.length) return true;
      var d = 0; keep.forEach(function (n) { var m = 99; h.keys.forEach(function (k) { m = Math.min(m, Math.abs(n.midi - k)); }); d = Math.max(d, m); });
      var shift = Math.max(0, d - 12);
      return !shift || t - h.t >= 0.11 + 0.013 * shift;
    }
    function far(h, keep) { return h.t < -1 ? 0 : Math.abs((lo(keep) + hi(keep)) / 2 - (h.lo + h.hi) / 2); }
    function hand(h) { return { lo: h.lo, hi: h.hi, t: h.t, keys: h.keys, held: h.held.map(function (o) { return { midi: o.midi, t0: o.t0, t1: o.t1, c: o.c }; }) }; }
    // a hand plays new keys: it lets go of keys that are now out of reach or whose fingers it needs (oldest first)
    function play(h, side, keep, t, out) {
      var a = lo(keep), b = hi(keep);
      h.held = h.held.filter(function (o) { return o.t1 > t + 0.06; }).sort(function (x, y) { return x.t0 - y.t0; });
      h.held = h.held.filter(function (o, i) {
        var keys = h.held.length - i + keep.length, span = Math.max(b, o.midi) - Math.min(a, o.midi), same = keep.some(function (n) { return n.midi === o.midi; });
        if (span > 12 || keys > 5 || same) { o.t1 = Math.max(o.t0 + 0.05, t - 0.01); if (o.c) o.c.t1 = o.t1; return false; }
        return true;
      });
      keep.forEach(function (n) { var c = null; if (out) { c = copy(n); c.h = side; out.push(c); } h.held.push({ midi: n.midi, t0: n.t0, t1: n.t1, c: c }); });
      h.lo = a; h.hi = b; h.t = t; h.keys = keep.map(function (n) { return n.midi; });
    }
    function options(st, g, t) {
      var k = g.length, top = g[k - 1], bot = g[0], res = [];
      for (var s = 0; s <= k; s++) {
        var Lf = fit(g.slice(0, s), 'L'), Rf = fit(g.slice(s), 'R');
        for (var dl = 0; dl < 2; dl++) for (var dr = 0; dr < 2; dr++) {
          var lk = dl ? [] : Lf, rk = dr ? [] : Rf;
          if (dl && !Lf.length || dr && !Rf.length) continue;
          if (lk.length && !canMove(st.L, lk, t) || rk.length && !canMove(st.R, rk, t)) continue;
          if (lk.length && rk.length && hi(lk) >= lo(rk)) continue; // crossing
          if (rk.length && st.L.held.some(function (o) { return o.t1 > t + 0.06 && o.midi >= lo(rk); })) continue;
          if (lk.length && st.R.held.some(function (o) { return o.t1 > t + 0.06 && o.midi <= hi(lk); })) continue;
          var kept = lk.concat(rk), cost = 0;
          g.forEach(function (n) { if (kept.indexOf(n) < 0) cost += n === top ? 10 : n === bot ? 4 : 1.5; }); // losing the melody hurts most, then the bass
          if (lk.length) cost += 0.03 * far(st.L, lk); if (rk.length) cost += 0.03 * far(st.R, rk);
          lk.forEach(function (n) { if (n.h === 'R') cost += 0.6; }); rk.forEach(function (n) { if (n.h === 'L') cost += 0.6; }); /* keep each note in the hand the music gives it, unless that hand cannot play it */
          res.push({ lk: lk, rk: rk, cost: cost });
        }
      }
      return res;
    }
    // search: keep the 40 best ways of playing the song so far, and in the end take the best one
    var G = groups(full).map(function (g) { return g.sort(function (a, b) { return a.midi - b.midi; }); });
    var start = { L: { lo: 43, hi: 50, t: -9, held: [] }, R: { lo: 64, hi: 72, t: -9, held: [] } };
    var beam = [{ st: start, cost: 0, path: null }];
    G.forEach(function (g) {
      var t = g[0].t0, next = {}, list = [];
      beam.forEach(function (b) {
        var opts = options(b.st, g, t); if (!opts.length) opts = [{ lk: [], rk: [], cost: g.length * 3 }];
        opts.forEach(function (o) {
          var st = { L: hand(b.st.L), R: hand(b.st.R) }; if (o.lk.length) play(st.L, 'L', o.lk, t, null); if (o.rk.length) play(st.R, 'R', o.rk, t, null);
          var key = [st.L.lo, st.L.hi, st.R.lo, st.R.hi, Math.round(st.L.t * 20), Math.round(st.R.t * 20)].join(','), c = b.cost + o.cost;
          if (!next[key] || c < next[key].cost) next[key] = { st: st, cost: c, path: { o: o, prev: b.path } };
        });
      });
      for (var key in next) list.push(next[key]);
      beam = list.sort(function (x, y) { return x.cost - y.cost; }).slice(0, 40);
    });
    // play the best way through once more, this time writing the notes
    var choice = [], p = beam[0].path; while (p) { choice.push(p.o); p = p.prev; } choice.reverse();
    var out = [], st = { L: hand(start.L), R: hand(start.R) };
    G.forEach(function (g, i) { var o = choice[i], t = g[0].t0; if (o.lk.length) play(st.L, 'L', o.lk, t, out); if (o.rk.length) play(st.R, 'R', o.rk, t, out); });
    return out.sort(function (a, b) { return a.t0 - b.t0 || a.midi - b.midi; });
  }

  // ================= wait mode =================
  var W = { groups: null, src: null, hand: '', idx: 0, waiting: null, lastT: -1, since: 0, wrong: null };
  function waitGroups() {
    var a = A(), S = a.S, P = a.P;
    if (W.groups && W.src === S.notes && W.hand === P.hand) return W.groups;
    var g = [], c = null;
    S.notes.forEach(function (n) { if (P.hand !== 'both' && n.h !== P.hand) return; if (!c || n.t0 - c.t > 0.04) { c = { t: n.t0, m: {}, need: 0, got: {}, done: false }; g.push(c); } if (!c.m[n.midi]) { c.m[n.midi] = 1; c.need++; } });
    W.groups = g; W.src = S.notes; W.hand = P.hand; W.lastT = -99; return g;
  }
  function resetFrom(g, t) { W.waiting = null; W.idx = g.length; for (var i = 0; i < g.length; i++) { if (g[i].t >= t - 0.01) { if (W.idx === g.length) W.idx = i; g[i].done = false; g[i].got = {}; } } }
  function needed(g, how) { return how === 'mic' && g.need > 2 ? Math.ceil(g.need * 0.6) : g.need; }
  L.press = function (m, how) {
    var a = A(); if (!a || !O.wait || a.isRec()) return; var P = a.P, g = W.waiting;
    if (!g) { // a little early is fine
      var n = W.groups && W.groups[W.idx], t = P.time();
      if (!P.playing || !n) return;
      if (n.m[m] && n.t - t < 0.3) { if (!n.got[m]) { n.got[m] = 1; mark(true); } if (size(n.got) >= needed(n, how)) n.done = true; }
      else if (how !== 'mic') { mark(false); W.wrong = { m: m, until: now() + 350 }; }
      return;
    }
    if (g.m[m]) { if (!g.got[m]) { g.got[m] = 1; mark(true); } }
    else if (how !== 'mic') { mark(false); W.wrong = { m: m, until: now() + 350 }; }
    if (size(g.got) >= needed(g, how)) { g.done = true; W.waiting = null; W.idx++; P.play(); }
    a.redraw();
  };

  // ---- MIDI keyboard
  var midi = null;
  function midiOn() {
    if (midi || !navigator.requestMIDIAccess) return Promise.resolve();
    return navigator.requestMIDIAccess().then(function (acc) {
      midi = acc; function hook() { acc.inputs.forEach(function (i) { i.onmidimessage = onMidi; }); syncUI(); }
      hook(); acc.onstatechange = hook;
    }, function () {});
  }
  function onMidi(e) {
    var d = e.data, c = d[0] & 0xf0, a = A(), held = a.held();
    if (c === 0x90 && d[2] > 0) { held[d[1]] = 1; L.press(d[1], 'midi'); }
    else if (c === 0x80 || (c === 0x90 && d[2] === 0)) delete held[d[1]];
    a.redraw();
  }
  function midiCount() { var n = 0; if (midi) midi.inputs.forEach(function () { n++; }); return n; }

  // ---- microphone, for a real piano: listens only while the music is waiting, so it never hears the app itself
  var mic = null;
  async function micOn() {
    if (mic) return true;
    try {
      var P = A().P; P.stream(); if (P.ac.state !== 'running') await P.ac.resume();
      var st = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      var an = P.ac.createAnalyser(); an.fftSize = 8192; an.smoothingTimeConstant = 0; an.minDecibels = -140; an.maxDecibels = 0;
      P.ac.createMediaStreamSource(st).connect(an);
      mic = { st: st, an: an, d: new Float32Array(an.frequencyBinCount), hits: {}, base: null, lvl: 0 };
      // checked 40 times a second, apart from the screen, so a slow phone or a busy page still hears every note
      mic.timer = setInterval(function () { if (mic && O.wait && W.waiting) listen(W.waiting); }, 25);
      syncUI(); return true;
    } catch (e) { A().hint('The microphone is not available: allow it in the address bar to play along on a real piano'); O.mic = false; store(); syncUI(); return false; }
  }
  function micOff() { if (mic) { clearInterval(mic.timer); mic.st.getTracks().forEach(function (t) { t.stop(); }); mic = null; syncUI(); } }
  // Is this key sounding? A piano note is a stack of tones at 1, 2, 3... times its pitch. Small speakers and phone
  // microphones hardly pick up the lowest one, so every tone of the stack counts, measured against the room's noise.
  function noteScore(d, bin, floor, m) {
    var f = 440 * Math.pow(2, (m - 69) / 12), B = 0.00004 * Math.pow(2, (m - 21) / 18), good = 0, top = -200, low = -200;
    for (var h = 1; h <= 8; h++) {
      var fh = h * f * Math.sqrt(1 + B * h * h); if (fh > 6000) break; // piano strings sit a little sharp in the high tones
      var w = Math.max(1, Math.round(fh * 0.025 / bin)), i0 = Math.round(fh / bin), pk = -200, j;
      for (j = i0 - w; j <= i0 + w; j++) if (j > 0 && j < d.length && d[j] > pk) pk = d[j];
      // a real tone stands out from what sits half a key away on both sides
      var sw = Math.max(w + 1, Math.round(fh * 0.06 / bin)), side = -200;
      for (j = i0 - sw - w; j <= i0 - sw + w; j++) if (j > 0 && d[j] > side) side = d[j];
      for (j = i0 + sw - w; j <= i0 + sw + w; j++) if (j < d.length && d[j] > side) side = d[j];
      var lift = pk - floor;
      if (lift > 14 && pk - side > 4) good++;
      if (h <= 3 && lift > top) top = lift;
      if (h <= 2 && pk > low) low = pk;
    }
    return { good: good, top: top, lvl: low };
  }
  function listen(g) {
    if (!mic) return;
    var d = mic.d, P = A().P, bin = P.ac.sampleRate / mic.an.fftSize, guard = now() - W.since < 250; mic.an.getFloatFrequencyData(d);
    // the room's noise: the middle value of the spectrum between 50 Hz and 5 kHz
    var i0 = Math.round(50 / bin), i1 = Math.round(5000 / bin), s = Array.prototype.slice.call(d, i0, i1).sort(function (x, y) { return x - y; }), floor = s[s.length >> 1];
    mic.lvl = Math.max(0, Math.min(1, (s[s.length - 1] - floor - 10) / 40));
    if (!mic.base) mic.base = {};
    var prev = W.groups && W.groups[W.idx - 1];
    for (var k in g.m) {
      var m = +k; if (g.got[m]) continue;
      // the overtones of a key just played sound like the keys an octave (or a twelfth...) above it:
      // for those, only what comes after the app has gone quiet counts
      if (guard && prev && [12, 19, 24, 28, 31].some(function (x) { return prev.m[m - x]; })) continue;
      var r = noteScore(d, bin, floor, m), b0 = mic.base[m];
      // a piano string rings on for seconds: a key only counts when it is struck, so its sound has to jump up
      // from the quietest it has been since the music stopped here (that also catches a key played a moment early)
      if (b0 == null || r.lvl < b0) mic.base[m] = b0 = r.lvl;
      if (guard) continue; // the app's own sound is still dying away
      // a key really played is loud: tens of decibels above the room, where stray overtones are faint
      var on = r.good >= (m >= 84 ? 1 : 2) && r.top > 24 && r.lvl - floor > 22 && r.lvl > b0 + 9;
      if (on) { mic.hits[m] = (mic.hits[m] || 0) + 1; if (mic.hits[m] >= 2) { mic.hits = {}; L.press(m, 'mic'); return; } }
      else mic.hits[m] = 0;
    }
  }
  L.micLevel = function () { return mic ? mic.lvl : -1; };

  // ================= sections and scores =================
  var SEC = { list: [], cur: -1, best: {}, pass: { c: 0, w: 0 } };
  function secKey() { var S = A().S; return 'ck-sec:' + S.name + ':' + O.level; }
  function jac(a, b) { var i = 0, u = 0, k; for (k in a) { u++; if (b[k]) i++; } for (k in b) if (!a[k]) u++; return u ? i / u : 0; }
  function buildSections() {
    var S = A().S, sc = S.score; SEC.list = []; SEC.cur = -1; SEC.pass = { c: 0, w: 0 };
    try { SEC.best = JSON.parse(localStorage.getItem(secKey()) || '{}'); } catch (e) { SEC.best = {}; }
    if (sc) {
      var bars = sc.measures.length, len = bars > 40 ? 8 : 4, bu = sc.barUnits;
      // the harmony of every bar: how long each of the 12 notes sounds in it, so decorations do not matter much
      var chroma = [], k, i;
      for (k = 0; k < bars; k++) chroma.push([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
      var edge = []; for (k = 0; k <= bars; k++) edge.push(sc.timeAt(k * bu));
      S.notes.forEach(function (n) { for (k = Math.max(0, Math.floor(sc.unitAt(n.t0) / bu)); k < bars && edge[k] < n.t1; k++) { var o = Math.min(n.t1, edge[k + 1]) - Math.max(n.t0, edge[k]); if (o > 0) chroma[k][n.midi % 12] += o * (n.vel || 0.6); } });
      function cos(x, y) { var d = 0, a = 0, b = 0; for (var j = 0; j < 12; j++) { d += x[j] * y[j]; a += x[j] * x[j]; b += y[j] * y[j]; } return a && b ? d / Math.sqrt(a * b) : 0; }
      function same(p, q) { var s = 0, n = 0; for (var j = 0; j < len && p + j < bars && q + j < bars; j++) { s += cos(chroma[p + j], chroma[q + j]); n++; } return n ? s / n : 0; }
      for (var b = 0; b < bars; b += len) {
        var cnt = 0; for (k = b; k < Math.min(bars, b + len); k++) for (i = 0; i < 12; i++) cnt += chroma[k][i];
        var s = { a: b, b: Math.min(bars, b + len), t0: edge[b], t1: edge[Math.min(bars, b + len)], n: cnt, tag: '' };
        if (cnt) { var best = null, bs = 0; SEC.list.forEach(function (o) { if (o.n) { var x = same(b, o.a); if (x > bs) { bs = x; best = o; } } }); s.like = best && bs >= 0.9 ? best : null; }
        SEC.list.push(s);
      }
      // a quiet stretch before the first notes is not a section of its own
      while (SEC.list.length && !SEC.list[0].n) SEC.list.shift();
      SEC.list.forEach(function (s, i) { s.tag = String(i + 1); });
    }
    renderParts();
  }
  function secAt(t) { for (var i = 0; i < SEC.list.length; i++) if (t >= SEC.list[i].t0 - 0.05 && t < SEC.list[i].t1 - 0.05) return i; return -1; }
  function mark(ok) { if (ok) SEC.pass.c++; else SEC.pass.w++; }
  function finishPass() {
    var s = SEC.list[SEC.cur], p = SEC.pass; SEC.pass = { c: 0, w: 0 };
    if (!s || !O.wait || p.c < 4) return p;
    var acc = Math.round(100 * p.c / (p.c + p.w)), id = s.a, P = A().P, o = SEC.best[id] || { best: 0, last: 0, full: false };
    o.last = acc; if (acc > o.best) o.best = acc; if (acc >= 90 && P.speed >= 0.99) o.full = true; SEC.best[id] = o;
    try { localStorage.setItem(secKey(), JSON.stringify(SEC.best)); } catch (e) {}
    renderParts(); return p;
  }
  function renderParts() {
    var box = $('parts'), a = A(); if (!box) return; box.hidden = !O.parts || !SEC.list.length; if (box.hidden) return;
    var d = a.P.dur || 1; box.innerHTML = '';
    SEC.list.forEach(function (s, i) {
      var b = document.createElement('button'), o = SEC.best[s.a];
      b.className = 'part p' + (i % 5 + 1) + (i === SEC.cur ? ' on' : '') + (o && o.full ? ' ok' : '');
      b.style.left = (s.t0 / d * 100) + '%'; b.style.width = Math.max(0.6, (s.t1 - s.t0) / d * 100) + '%';
      b.title = 'Part ' + s.tag + ', bars ' + (s.a + 1) + '–' + s.b + (s.like ? ', sounds like part ' + s.like.tag : '') + (o ? '. Best ' + o.best + '%, last ' + o.last + '%' : '') + '. Click to practise this part on a loop';
      b.textContent = (s.tag || '') + (o && o.full ? ' ✓' : o ? ' ' + o.best + '%' : '');
      b.onclick = function () { var P = a.P; P.loop = [Math.max(0, s.t0 - 0.03), Math.min(P.dur, s.t1 - 0.03)]; SEC.cur = i; SEC.pass = { c: 0, w: 0 }; P.seek(P.loop[0]); P.onstate('loop'); renderParts(); };
      box.appendChild(b);
    });
  }

  // ================= smart loop: starts slow, a little faster after every clean pass =================
  var loopWas = null;
  function rampStart() {
    var a = A(), P = a.P; if (!O.ramp || !P.loop) return;
    if (P.src === 'rec') { P.src = 'piano'; a.setSrc(); }
    P.change(function () { P.speed = 0.6; }); a.spdText(); a.hint('Practice loop: 60% speed, a little faster after each clean pass');
  }
  function onLoop() {
    var a = A(), P = a.P, p = finishPass();
    if (!O.ramp) return;
    var clean = !O.wait || p.w <= 1;
    if (clean && P.speed < 1) { if (P.src === 'rec') { P.src = 'piano'; a.setSrc(); } P.speed = Math.min(1, Math.round((P.speed + 0.05) * 100) / 100); a.spdText(); a.hint(P.speed >= 1 ? 'Full speed!' : 'Clean pass: ' + Math.round(P.speed * 100) + '%'); }
    else if (!clean) a.hint('Again at ' + Math.round(P.speed * 100) + '%: ' + p.w + ' wrong notes');
  }

  // ================= count-in and metronome =================
  function click(when, strong) {
    var ac = A().P.ac, o = ac.createOscillator(), g = ac.createGain();
    o.frequency.value = strong ? 1760 : 1175; g.gain.setValueAtTime(0.0001, when);
    g.gain.exponentialRampToValueAtTime(strong ? 0.45 : 0.28, when + 0.003); g.gain.exponentialRampToValueAtTime(0.0001, when + 0.07);
    o.connect(g); g.connect(ac.destination); o.start(when); o.stop(when + 0.09); // straight to the speakers: never in a recording
  }
  function beatLen(t) { var sc = A().S.score, u = sc.unitAt(t); return Math.max(0.15, sc.timeAt(u + 4) - sc.timeAt(u)); }
  var counting = null;
  L.beforePlay = function () {
    var a = A(), S = a.S, P = a.P;
    if (counting) { counting.timers.forEach(clearTimeout); counting = null; a.hint('Count-in cancelled'); return true; }
    if (!O.countin || !S.score) return false;
    P.stream(); var ac = P.ac; if (ac.state !== 'running') ac.resume();
    var n = S.score.beats, spb = beatLen(P.pos) / P.speed, t0 = ac.currentTime + 0.12, timers = [];
    for (var i = 0; i < n; i++) { click(t0 + i * spb, i === 0); (function (i) { timers.push(setTimeout(function () { a.hint(String(i + 1)); }, (0.12 + i * spb) * 1000)); })(i); }
    timers.push(setTimeout(function () { counting = null; P.play(); }, (0.12 + n * spb) * 1000 - 60));
    counting = { timers: timers }; return true;
  };
  var M = { next: null, lastT: -1 };
  function metroTick(t) {
    var a = A(), P = a.P, sc = a.S.score;
    if (!O.metro || !P.playing || !sc || a.isRec()) { M.next = null; return; }
    if (M.next == null || t < M.lastT - 0.05) M.next = Math.ceil(sc.unitAt(t) / 4 - 1e-6);
    M.lastT = t; var ac = P.ac, lag = ac.outputLatency || ac.baseLatency || 0;
    for (var guard = 0; guard < 8; guard++) {
      var bt = sc.timeAt(M.next * 4); if ((bt - t) / P.speed > 0.25) break;
      if (bt >= t - 0.03) click(Math.max(ac.currentTime + 0.005, ac.currentTime + (bt - t) / P.speed - lag), (M.next * 4) % sc.barUnits === 0);
      M.next++;
    }
  }

  // ================= each frame =================
  var ear = null;
  L.frame = function () {
    if (ear || (ear = document.getElementById('ear'))) { var lv = mic ? mic.lvl : -1; ear.hidden = !(O.wait && mic); if (mic) { ear.style.setProperty('--lv', W.waiting ? lv.toFixed(2) : '0'); ear.classList.toggle('on', !!W.waiting); } }
    var a = A(); if (!a || !a.S) return; var P = a.P, S = a.S, t = P.playing ? P.time() : P.pos;
    metroTick(t);
    // sections: which part are we in, and did we just finish one going forward
    if (SEC.list.length) { var i = secAt(t); if (i !== SEC.cur) { if (i === SEC.cur + 1 && P.playing && !P.loop) finishPass(); else SEC.pass = { c: 0, w: 0 }; SEC.cur = i; renderParts(); } }
    // a new loop starts slow
    var lk = P.loop ? P.loop[0] + ':' + P.loop[1] : null; if (lk !== loopWas) { loopWas = lk; if (lk) rampStart(); }
    if (!O.wait || !S.notes.length || a.isRec()) { W.waiting = null; return; }
    var g = waitGroups();
    if (t < W.lastT - 0.05 || t > W.lastT + 0.6) resetFrom(g, t);
    W.lastT = t;
    if (W.waiting) return; // the microphone is checked on its own timer
    if (!P.playing) return;
    while (W.idx < g.length && g[W.idx].done && g[W.idx].t <= t + 0.005) W.idx++;
    var n = g[W.idx];
    if (n && t >= n.t - 0.005 && !n.done) { P.pause(); P.pos = n.t + 0.003; W.lastT = P.pos; W.waiting = n; W.since = now(); if (mic) { mic.hits = {}; mic.base = null; } a.redraw(); }
  };

  // ================= drawn on the keyboard =================
  var FING = ['', '#ff8080', '#ffad5c', '#ffde59', '#7be0a0', '#72bfff'];
  L.overlay = function (g, geo, t) {
    var a = A(), S = a.S, P = a.P, K = geo.K, fall = geo.fall, kh = geo.kh, m, k;
    function spot(m, col, txt, ring) {
      k = K[m]; if (!k) return; var r = Math.max(4, Math.min(10, k.w * 0.34)), x = k.x + k.w / 2, y = fall + kh * (k.b ? 0.42 : 0.66);
      g.save(); g.beginPath(); g.arc(x, y, r, 0, 7);
      if (ring) { g.lineWidth = 3; g.strokeStyle = col; g.stroke(); } else { g.fillStyle = col; g.fill(); if (txt && r > 6) { g.fillStyle = '#131115'; g.font = '800 ' + Math.round(r * 1.2) + 'px Figtree,system-ui,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(txt, x, y + 0.5); } }
      g.restore();
    }
    // waiting: rings on the keys still to play, a pulse so it is easy to see
    if (W.waiting) { var pulse = 0.55 + 0.45 * Math.sin(now() / 160); g.globalAlpha = pulse; for (m in W.waiting.m) if (!W.waiting.got[m]) spot(+m, '#ffffff', '', true); g.globalAlpha = 1; a.redraw(); }
    if (W.wrong && now() < W.wrong.until) { k = K[W.wrong.m]; if (k) { g.fillStyle = 'rgba(255,77,94,.55)'; g.fillRect(k.x + 1, fall, k.w - 2, kh * (k.b ? 0.62 : 1)); } a.redraw(); }
    if (!O.preview || !S.notes.length) return;
    // the next notes of each hand, as small dots in their finger colour, before they arrive
    var N = S.notes, lo = 0, hi = N.length; while (lo < hi) { var mid = (lo + hi) >> 1; if (N[mid].t0 <= t + 0.03) lo = mid + 1; else hi = mid; }
    var first = {}, i;
    for (i = lo; i < N.length; i++) {
      var n = N[i], h = n.h === 'L' ? 'L' : 'R'; if (n.t0 > t + 2.5) break; if (P.hand !== 'both' && h !== P.hand) continue;
      if (first[h] == null) first[h] = n.t0; if (n.t0 - first[h] > 0.04) { if (first.L != null && first.R != null) break; continue; }
      spot(n.midi, FING[n.f] || '#fff', n.f ? String(n.f) : '', false);
    }
  };

  // ================= switches =================
  // wait mode listens to a MIDI keyboard if there is one, otherwise to the piano in the room through the microphone
  function startListening(quiet) {
    var a = A();
    return midiOn().then(function () {
      if (!O.wait) return;
      if (midiCount()) { if (!quiet) a.hint('Wait mode: play along on your MIDI keyboard'); return; }
      if (!O.mic && navigator.mediaDevices && navigator.mediaDevices.getUserMedia) { O.mic = true; store(); }
      if (O.mic) return micOn().then(function (ok) { if (ok && O.wait) a.hint('Wait mode: listening to your piano. Play the lit keys and the music goes on'); });
      if (!quiet) a.hint('Wait mode: click the lit keys, or connect a MIDI keyboard');
    });
  }
  function set(k, v) {
    var a = A(); O[k] = v; store();
    if (k === 'wait') {
      W.groups = null; W.waiting = null;
      if (v) { a.hint('Wait mode: the music stops at each note until you play it'); startListening(); }
      else { micOff(); a.hint('Wait mode off'); }
    }
    if (k === 'mic') { if (v) micOn().then(function (ok) { if (ok) a.hint('Listening to your piano while the music waits'); }); else micOff(); }
    if (k === 'level' && a.S.full && a.S.full.length) { if (a.P.playing) a.P.pause(); a.build(); a.hint(v === 'full' ? 'Full: every note in the recording, even ones no two hands can play' : v === 'two' ? '2 hands: everything one pianist can really play' : v === 'medium' ? 'Medium: melody, a second note, one bass note per beat' : 'Easy: melody and one bass note per bar'); }
    if (k === 'parts') renderParts();
    if (k === 'ramp' && v) rampStart();
    syncUI(); a.redraw();
  }
  function syncUI() {
    var ids = { wait: 'lWait', mic: 'lMic', ramp: 'lRamp', parts: 'lParts', countin: 'lCount', metro: 'lMetro', preview: 'lNext' };
    for (var k in ids) { var e = $(ids[k]); if (e) e.checked = !!O[k]; }
    if ($('lvl')) $('lvl').value = O.level;
    if ($('waitBtn')) { $('waitBtn').setAttribute('aria-pressed', String(O.wait)); $('waitBtn').title = O.wait ? (midiCount() ? 'Wait mode: listening to your MIDI keyboard (W)' : mic ? 'Wait mode: listening to your piano through the microphone (W)' : 'Wait mode: click the lit keys (W)') : 'Wait mode: the music waits until you play the right keys (W)'; }
    if ($('lvlBtn')) $('lvlBtn').textContent = { full: 'Full', two: '2 hands', medium: 'Medium', easy: 'Easy' }[O.level];
    if ($('lMicRow')) $('lMicRow').hidden = !O.wait;
    if ($('lMidi')) $('lMidi').textContent = midiCount() ? 'MIDI keyboard connected' : 'No MIDI keyboard found';
    renderParts();
  }
  L.rebuilt = function () { W.groups = null; W.waiting = null; buildSections(); };

  // wire up the controls
  var map = { lWait: 'wait', lMic: 'mic', lRamp: 'ramp', lParts: 'parts', lCount: 'countin', lMetro: 'metro', lNext: 'preview' };
  Object.keys(map).forEach(function (id) { var e = $(id); if (e) e.onchange = function () { set(map[id], this.checked); }; });
  if ($('lvl')) $('lvl').onchange = function () { set('level', this.value); };
  if ($('waitBtn')) $('waitBtn').onclick = function () { set('wait', !O.wait); };
  if ($('lvlBtn')) $('lvlBtn').onclick = function () { set('level', { two: 'medium', medium: 'easy', easy: 'full', full: 'two' }[O.level]); };
  addEventListener('keydown', function (e) {
    if (/SELECT|INPUT|TEXTAREA/.test(e.target.tagName) || e.metaKey || e.ctrlKey || e.altKey || !A() || A().isRec()) return;
    if (e.key === 'w' || e.key === 'W') set('wait', !O.wait);
  });
  A().P.onloop = onLoop;
  // wait mode was left on last time: start listening again (the browser asks for the microphone if it has to)
  try {
    if (O.wait) startListening(true);
  } catch (e) {}
  syncUI();
})();
