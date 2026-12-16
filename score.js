/* Detected notes -> quantized two-staff score + written-notes text. */
(function (root) {
  'use strict';
  var SHARP = ['c', 'c#', 'd', 'd#', 'e', 'f', 'f#', 'g', 'g#', 'a', 'a#', 'b'];
  var FLAT = ['c', 'db', 'd', 'eb', 'e', 'f', 'gb', 'g', 'ab', 'a', 'bb', 'b'];
  var MAJ = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
  var MIN = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
  var MAJ_FIFTHS = [0, -5, 2, -3, 4, -1, 6, 1, -4, 3, -2, 5];
  var KEYNAME = { '0': 'C', '1': 'G', '2': 'D', '3': 'A', '4': 'E', '5': 'B', '6': 'F#', '-1': 'F', '-2': 'Bb', '-3': 'Eb', '-4': 'Ab', '-5': 'Db', '-6': 'Gb' };
  var MINNAME = { '0': 'A', '1': 'E', '2': 'B', '3': 'F#', '4': 'C#', '5': 'G#', '6': 'D#', '-1': 'D', '-2': 'G', '-3': 'C', '-4': 'F', '-5': 'Bb', '-6': 'Eb' };
  var UNITS = [16, 12, 8, 6, 4, 3, 2, 1];
  var DUR_NAME = { 16: 'whole', 12: 'dotted half', 8: 'half', 6: 'dotted quarter', 4: 'quarter', 3: 'dotted eighth', 2: 'eighth', 1: 'sixteenth' };
  var SOLFEGE = { c: 'Do', d: 'Re', e: 'Mi', f: 'Fa', g: 'Sol', a: 'La', b: 'Si' };

  function corr(a, b) {
    var ma = 0, mb = 0, i; for (i = 0; i < 12; i++) { ma += a[i]; mb += b[i]; } ma /= 12; mb /= 12;
    var n = 0, da = 0, db = 0;
    for (i = 0; i < 12; i++) { n += (a[i] - ma) * (b[i] - mb); da += (a[i] - ma) * (a[i] - ma); db += (b[i] - mb) * (b[i] - mb); }
    return n / Math.sqrt(da * db + 1e-9);
  }
  function estimateKey(notes) {
    var hist = new Array(12).fill(0);
    notes.forEach(function (n) { hist[n.midi % 12] += Math.max(0.05, n.t1 - n.t0); });
    var best = -2, fifths = 0, minor = false;
    for (var tonic = 0; tonic < 12; tonic++) {
      var rotated = []; for (var i = 0; i < 12; i++) rotated.push(hist[(tonic + i) % 12]);
      var cM = corr(rotated, MAJ), cm = corr(rotated, MIN);
      if (cM > best) { best = cM; fifths = MAJ_FIFTHS[tonic]; minor = false; }
      if (cm > best) { best = cm; fifths = MAJ_FIFTHS[(tonic + 3) % 12]; minor = true; }
    }
    return { fifths: fifths, minor: minor };
  }

  function spell(midi, fifths) {
    var name = (fifths >= 0 ? SHARP : FLAT)[midi % 12];
    return { name: name, oct: Math.floor(midi / 12) - 1 };
  }
  function vexKey(midi, fifths) { var s = spell(midi, fifths); return s.name + '/' + s.oct; }
  function label(midi, fifths, style) {
    var s = spell(midi, fifths), l = s.name[0], acc = s.name.slice(1).replace('#', '♯').replace('b', '♭');
    if (style === 'solfege') return SOLFEGE[l] + acc + s.oct;
    return l.toUpperCase() + acc + s.oct;
  }

  function fits(pos, d) {
    if (d === 12) return pos % 8 === 0;
    if (d === 6) return pos % 4 === 0;
    if (d === 3) return pos % 2 === 0;
    return pos % d === 0;
  }
  function decompose(pos, len, barUnits) {
    var out = [];
    while (len > 0) {
      var d = 1;
      for (var i = 0; i < UNITS.length; i++) {
        var u = UNITS[i], dotted = (u === 12 || u === 6 || u === 3);
        if (u <= len && u <= barUnits && fits(pos, u) && (!dotted || u === len)) { d = u; break; }
      }
      out.push(d); pos += d; len -= d;
    }
    return out;
  }

  function buildStaff(list, barUnits, step) {
    var groups = {};
    list.forEach(function (n) {
      var g = groups[n.s] || (groups[n.s] = { s: n.s, midis: [], e: 0, ids: {}, ends: {} });
      if (g.midis.indexOf(n.midi) < 0) g.midis.push(n.midi);
      (g.ids[n.midi] = g.ids[n.midi] || []).push(n.i);
      if (n.e > g.e) g.e = n.e;
      g.ends[n.midi] = Math.max(g.ends[n.midi] || 0, n.e); // how long each key stays down, for the fingering
    });
    var starts = Object.keys(groups).map(Number).sort(function (a, b) { return a - b; });
    var evs = [];
    for (var i = 0; i < starts.length; i++) {
      var g = groups[starts[i]], next = i + 1 < starts.length ? starts[i + 1] : null;
      var dur = Math.max(step, g.e - g.s);
      if (next !== null) {
        if (g.s + dur > next) dur = next - g.s;
        else if (next - (g.s + dur) < 4) dur = next - g.s; // close small gaps (legato clean-up)
      }
      g.midis.sort(function (a, b) { return a - b; });
      evs.push({ start: g.s, dur: dur, midis: g.midis, ids: g.ids, ends: g.ends });
    }
    return evs;
  }

  // ---------------- rhythm: when are the beats? ----------------
  function clusters(notes) { // notes struck together = one event
    var out = [], c = null;
    notes.forEach(function (n) {
      if (!c || n.t0 - c.t > 0.04) { c = { t: n.t0, w: 0, low: 128, n: 0, len: 0 }; out.push(c); }
      c.n++; c.w += 0.4 + n.vel; c.low = Math.min(c.low, n.midi); c.len = Math.max(c.len, n.t1 - n.t0);
    });
    return out;
  }
  function coherence(cl, per) { // 1 = every event lands exactly on a grid with this spacing
    var x = 0, y = 0, w = 0; cl.forEach(function (c) { var a = 2 * Math.PI * c.t / per, k = Math.min(3, c.w); x += k * Math.cos(a); y += k * Math.sin(a); w += k; });
    return { r: Math.sqrt(x * x + y * y) / w, ph: Math.atan2(y, x) / (2 * Math.PI) * per };
  }
  function prior(bpm) { return Math.exp(-0.5 * Math.pow(Math.log(bpm / 100) / Math.LN2 / 0.6, 2)); }
  function findBeats(notes, forced) {
    var cl = clusters(notes), end = notes.reduce(function (m, n) { return Math.max(m, n.t1); }, 0) + 1;
    if (cl.length < 6) { var p0 = 60 / (forced || 100), bt = []; for (var z = cl.length ? cl[0].t : 0; z < end + p0; z += p0) bt.push(z); return { beats: bt, bpm: forced || 100, steady: true }; }
    var span = cl[cl.length - 1].t - cl[0].t, best = null, bp, lo = forced ? forced * 0.97 : 55, hi = forced ? forced * 1.03 : 190;
    // 1) one steady tempo for the whole piece?
    for (bp = lo; bp <= hi; bp += Math.max(0.004, bp * bp / 60 / span * 0.03)) {
      var q = 60 / bp, r16 = coherence(cl, q / 4).r; if (r16 < 0.45 && best) continue;
      var sc = (r16 + 0.5 * coherence(cl, q / 2).r + 0.7 * coherence(cl, q).r) * (forced ? 1 : 0.35 + 0.65 * prior(bp));
      if (!best || sc > best.sc) best = { sc: sc, bpm: bp, r: r16 };
    }
    if (best.r > 0.72 || span < 6) {
      var per = 60 / best.bpm, g = coherence(cl, per / 4).ph, bs = -1, off = 0, k;
      for (k = 0; k < 4; k++) { var v = 0; cl.forEach(function (c) { var d = (c.t - g - k * per / 4) / per; d -= Math.round(d); if (Math.abs(d) < 0.12) v += c.w * (1 + Math.min(1, c.len)); }); if (v > bs) { bs = v; off = k; } }
      var s0 = g + off * per / 4; s0 += per * Math.floor((cl[0].t + per * 0.13 - s0) / per); var b2 = [];
      for (k = 0; s0 + k * per < end + per; k++) b2.push(s0 + k * per);
      return { beats: b2, bpm: best.bpm, steady: true };
    }
    // 2) human timing: follow the beat as it speeds up and slows down
    var fps = 100, F = Math.ceil(end * fps) + 1, env = new Float64Array(F), t, i;
    cl.forEach(function (c) { var m = c.t * fps; for (i = Math.max(0, Math.floor(m - 8)); i <= Math.min(F - 1, m + 8); i++) env[i] += Math.min(3, c.w) * Math.exp(-0.5 * Math.pow((i - m) / 2.5, 2)); });
    function ac(l) { var s = 0, f = Math.floor(l), fr = l - f; for (var t = 0; t + f + 1 < F; t++) s += env[t] * ((1 - fr) * env[t + f] + fr * env[t + f + 1]); return s; }
    var lst = []; for (bp = forced ? forced * 0.94 : 50; bp <= (forced ? forced * 1.06 : 190); bp += 1) { var l = 60 / bp * fps; lst.push({ b: bp, s: (ac(l) + 0.5 * ac(2 * l) + 0.25 * ac(4 * l) + 0.35 * ac(l / 2)) * (forced ? 1 : prior(bp)) }); }
    var cand = lst.filter(function (x, i) { return (!i || x.s >= lst[i - 1].s) && (i === lst.length - 1 || x.s > lst[i + 1].s); }).sort(function (a, b) { return b.s - a.s; }).slice(0, 6); if (!cand.length) cand = [lst[0]];
    function track(P) {
      var D = new Float64Array(F), from = new Int32Array(F).fill(-1), t, i;
      for (t = 0; t < F; t++) { var bv = 0, bi = -1; for (i = Math.round(P * 0.7); i <= P * 1.4 && t - i >= 0; i++) { var lg = Math.log(i / P), vv = D[t - i] - 160 * lg * lg; if (vv > bv) { bv = vv; bi = t - i; } } D[t] = env[t] + bv; from[t] = bi; }
      var e = F - 1, out = []; for (t = Math.max(0, F - Math.round(P * 1.5)); t < F; t++) if (D[t] > D[e]) e = t;
      while (e >= 0) { out.unshift(e / fps); e = from[e]; }
      return out.map(function (b) { var bc = null; cl.forEach(function (c) { var d = Math.abs(c.t - b); if (d < 0.05 && (bc == null || d < Math.abs(bc - b))) bc = c.t; }); return bc == null ? b : bc; });
    }
    var bb = null; cand.forEach(function (c) { // the right tempo is the one where notes land on simple fractions of the beat
      var tr = track(60 / c.b * fps); if (tr.length < 3) return; var toU = timeToUnit(tr), bad = 0, w = 0;
      cl.forEach(function (x) { var u = toU(x.t), k = Math.min(3, x.w); bad += k * Math.abs(u - Math.round(u)); w += k; });
      var v = c.s / cand[0].s * Math.pow(Math.max(0.01, 1 - 2 * bad / w), 2); if (!bb || v > bb.v) bb = { v: v, b: c.b, tr: tr };
    });
    var P = 60 / bb.b * fps, bs2 = bb.tr;
    var p = P / fps; while (bs2[0] > cl[0].t + 0.04) bs2.unshift(bs2[0] - p); while (bs2[bs2.length - 1] < end) bs2.push(bs2[bs2.length - 1] + p);
    return { beats: bs2, bpm: bb.b, steady: false };
  }
  function timeToUnit(beats) { // seconds -> sixteenths
    return function (t) {
      var lo = 0, hi = beats.length - 2; if (t <= beats[0]) return (t - beats[0]) / (beats[1] - beats[0]) * 4;
      while (lo < hi) { var m = (lo + hi + 1) >> 1; if (beats[m] <= t) lo = m; else hi = m - 1; }
      return (lo + (t - beats[lo]) / (beats[lo + 1] - beats[lo])) * 4;
    };
  }
  function unitToTime(beats) { return function (u) { var b = u / 4, i = Math.max(0, Math.min(beats.length - 2, Math.floor(b))); return beats[i] + (b - i) * (beats[i + 1] - beats[i]); }; }
  // which beat is beat one, and are there three or four in a bar?
  function findBars(q, nBeats, beats) {
    var acc = new Float64Array(nBeats + 1), low = new Array(nBeats + 1).fill(null);
    q.forEach(function (n) { if (n.s % 4) return; var b = n.s / 4; if (b > nBeats) return; acc[b] += 0.3 + Math.min(1.2, (n.e - n.s) / 8); if (low[b] == null || n.midi < low[b]) low[b] = n.midi; });
    var med = q.map(function (n) { return n.midi; }).sort(function (a, b) { return a - b; })[q.length >> 1] || 60;
    for (var b = 0; b <= nBeats; b++) if (low[b] != null && low[b] < med) acc[b] += Math.min(2.5, (med - low[b]) / 8);
    var res = [2, 3, 4].map(function (m) { var s = new Float64Array(m), c = new Float64Array(m), i, tot = 0; for (i = 0; i <= nBeats; i++) { s[i % m] += acc[i]; c[i % m]++; tot += acc[i]; } var bo = 0; for (i = 0; i < m; i++) { s[i] /= c[i] || 1; if (s[i] > s[bo] * 1.02) bo = i; } return { m: m, off: bo, c: s[bo] / (tot / (nBeats + 1) + 1e-9) }; });
    var pick = beats || (res[1].c > res[2].c * 1.04 && res[1].c > res[0].c * 1.04 ? 3 : 4);
    return { beats: pick, off: (res.filter(function (r) { return r.m === pick; })[0] || res[2]).off };
  }

  // ---------------- which hand plays what ----------------
  function splitHands(notes) {
    var ev = [], c = null;
    notes.forEach(function (n, i) { if (!c || n.t0 - c.t > 0.04) { c = { t: n.t0, n: [] }; ev.push(c); } c.n.push({ m: n.midi, i: i, e: n.t1 }); });
    ev.forEach(function (e) { e.n.sort(function (a, b) { return a.m - b.m; }); });
    // state: centre of each hand after the event, for every possible split point
    var prev = [{ c: 0, L: 48, R: 69, tl: -9, tr: -9, el: [], er: [], b: null }], hist = [];
    ev.forEach(function (e) {
      var cur = [], k = e.n.length;
      for (var s = 0; s <= k; s++) {
        var l = e.n.slice(0, s), r = e.n.slice(s), own = 0;
        [[l, 1], [r, 0]].forEach(function (g) { var a = g[0]; if (!a.length) return; var sp = a[a.length - 1].m - a[0].m; own += sp > 12 ? 2 + (sp - 12) * (sp > 14 ? 6 : 2) : 0; own += Math.max(0, a.length - 4) * 2 + Math.max(0, a.length - 5) * 12; /* a hand reaches about a ninth and has five fingers */ a.forEach(function (n) { own += g[1] ? Math.max(0, n.m - 62) * 0.16 : Math.max(0, 57 - n.m) * 0.16; }); });
        var lm = l.length ? (l[0].m + l[l.length - 1].m) / 2 : null, rm = r.length ? (r[0].m + r[r.length - 1].m) / 2 : null, best = null;
        prev.forEach(function (p) {
          var v = p.c + own, d;
          if (lm != null) { d = Math.abs(lm - p.L); v += Math.max(0, d - 2) * 0.16 / (0.6 + Math.min(2, e.t - p.tl)); p.el.forEach(function (o) { if (o.e > e.t + 0.06) { var x = Math.max(Math.abs(o.m - l[0].m), Math.abs(o.m - l[l.length - 1].m)); if (x > 14) v += 0.8; } }); if (lm > p.R) v += 2; }
          if (rm != null) { d = Math.abs(rm - p.R); v += Math.max(0, d - 2) * 0.16 / (0.6 + Math.min(2, e.t - p.tr)); p.er.forEach(function (o) { if (o.e > e.t + 0.06) { var x = Math.max(Math.abs(o.m - r[0].m), Math.abs(o.m - r[r.length - 1].m)); if (x > 14) v += 0.8; } }); if (rm < p.L) v += 2; }
          if (!best || v < best.v) best = { v: v, p: p };
        });
        var p = best.p;
        cur.push({ c: best.v, s: s, b: p, L: lm == null ? p.L : p.L * 0.35 + lm * 0.65, R: rm == null ? p.R : p.R * 0.35 + rm * 0.65, tl: lm == null ? p.tl : e.t, tr: rm == null ? p.tr : e.t, el: lm == null ? p.el : l, er: rm == null ? p.er : r });
      }
      hist.push(cur); prev = cur;
    });
    var hand = new Array(notes.length), st = prev.reduce(function (a, b) { return b.c < a.c ? b : a; });
    for (var i = ev.length - 1; i >= 0; i--) { ev[i].n.forEach(function (n, j) { hand[n.i] = j < st.s ? 'L' : 'R'; }); st = st.b; }
    return hand;
  }

  // ---------------- fingering (dynamic programming over the whole piece, per hand) ----------------
  // [minimum comfortable, maximum comfortable, maximum stretch] in semitones between two fingers
  var SPAN = { '1-2': [1, 4, 6], '1-3': [2, 5, 7], '1-4': [3, 7, 9], '1-5': [5, 9, 12], '2-3': [1, 2, 4], '2-4': [2, 4, 6], '2-5': [3, 6, 8], '3-4': [1, 2, 3], '3-5': [2, 4, 6], '4-5': [1, 2, 3] };
  function isBlack(m) { var p = ((m % 12) + 12) % 12; return p === 1 || p === 3 || p === 6 || p === 8 || p === 10; }
  function spanCost(f, g, d) {
    var sp = SPAN[f + '-' + g], mn = sp[0], mc = sp[1], mr = sp[2];
    if (d < mn) return (mn - d) * 1.2;
    if (d <= mc) return 0;
    if (d <= mr) return (d - mc) * 1.6;
    return null;
  }
  var OFF = [0, 0, 2, 4, 5, 7]; // where each finger naturally sits over a five-finger position (C D E F G)
  function layout(lo, hi, ad) { return 0.9 * Math.max(0, Math.abs(ad - (OFF[hi] - OFF[lo])) - 1); }
  function noteCost(f, m) {
    var c = f === 4 ? 0.35 : f === 5 ? 0.25 : 0;
    if (isBlack(m)) { if (f === 1) c += 2.2; else if (f === 5) c += 1.5; }
    return c;
  }
  // fa/fb fingers; pa/pb positions (mirrored for the left hand so that a higher finger always means "further along")
  // gap: time between the two notes in sixteenths. Quick notes must flow from finger to finger;
  // only with time to spare may the hand jump, or one finger move to another key.
  function pairCost(fa, fb, pa, pb, gap) {
    if (gap == null) gap = 4;
    var d = pb - pa, ad = Math.abs(d), quick = gap <= 1 ? 3 : gap <= 2 ? 2 : gap <= 4 ? 1 : 0;
    var leap = [4, 7, 11, 16][quick] + 0.2 * ad;
    if (d === 0) return fa === fb ? 0 : 2.2;
    if (fa === fb) return [ad <= 2 ? 6 : 3, ad <= 2 ? 9 : 7, 13, 18][quick] + 0.1 * ad;
    if ((d > 0) === (fb > fa)) {
      var lo = Math.min(fa, fb), hi = Math.max(fa, fb), sc = spanCost(lo, hi, ad);
      return sc == null ? leap : Math.min(sc + layout(lo, hi, ad), leap);
    }
    if (d > 0 && fb === 1) { // thumb under
      var c1 = 3.0 + (fa === 3 ? 0 : fa === 4 ? 0.6 : (fa === 2 ? 2.5 : 3.5)) + Math.max(0, ad - 2) * 2.5;
      return ad > 4 ? Math.min(c1, leap + 1) : c1;
    }
    if (d < 0 && fa === 1) { // finger crosses over the thumb
      var c2 = 3.0 + (fb === 3 ? 0 : fb === 4 ? 0.6 : (fb === 2 ? 2.5 : 3.5)) + Math.max(0, ad - 2) * 2.5;
      return ad > 4 ? Math.min(c2, leap + 1) : c2;
    }
    return ad >= 6 ? Math.min(30 + ad, leap + 2) : 30 + ad;
  }
  var COMBOS = {};
  (function () {
    for (var k = 1; k <= 5; k++) {
      var out = [];
      (function rec(start, cur) {
        if (cur.length === k) { out.push(cur.slice()); return; }
        for (var f = start; f <= 5; f++) { cur.push(f); rec(f + 1, cur); cur.pop(); }
      })(1, []);
      COMBOS[k] = out;
    }
  })();

  function assignFingers(evs, hand) {
    var n = evs.length, res = new Array(n), i, j, a, b;
    if (!n) return res;
    var ev = evs.map(function (e) {
      var ms = e.midis.map(function (m, idx) { return { m: m, idx: idx, p: hand === 'R' ? m : -m, end: e.ends ? e.ends[m] : e.start + e.dur }; });
      ms.sort(function (x, y) { return x.p - y.p; });
      var use = ms;
      if (ms.length > 5) { // more than five notes cannot be played by one hand: keep both ends and spread the rest
        use = [ms[0]]; for (var q = 1; q < 4; q++) use.push(ms[Math.round(q * (ms.length - 1) / 4)]); use.push(ms[ms.length - 1]);
      }
      return { all: ms, use: use, start: e.start };
    });
    var cands = ev.map(function (e) {
      var k = e.use.length, list = [];
      COMBOS[k].forEach(function (fs) {
        var c = 0, x, y;
        for (x = 0; x < k; x++) { c += noteCost(fs[x], e.use[x].m) + 0.05 * fs[x]; }
        for (x = 0; x < k; x++) for (y = x + 1; y < k; y++) {
          var sc = spanCost(fs[x], fs[y], e.use[y].p - e.use[x].p);
          c += sc == null ? 20 + (e.use[y].p - e.use[x].p) : sc + layout(fs[x], fs[y], e.use[y].p - e.use[x].p);
        }
        list.push({ fs: fs, c: c });
      });
      return list;
    });
    function trans(EA, ca, EB, cb) {
      var A = EA.use, B = EB.use, gap = EB.start - EA.start, best = 1e9, x, y, held = 0;
      for (x = 0; x < A.length; x++) for (y = 0; y < B.length; y++) {
        var v = pairCost(ca.fs[x], cb.fs[y], A[x].p, B[y].p, gap);
        if (v < best) best = v;
        // a finger still holding its key cannot also play the next one
        if (ca.fs[x] === cb.fs[y] && A[x].m !== B[y].m && A[x].end > EB.start + 1) held += 16;
        // nor can the fingers cross while a key is held: keep their order
        else if (A[x].end > EB.start + 1 && A[x].m !== B[y].m && (B[y].p - A[x].p) * (cb.fs[y] - ca.fs[x]) < 0) held += 6;
      }
      var ma = 0, mb = 0; A.forEach(function (o) { ma += o.p; }); B.forEach(function (o) { mb += o.p; });
      return best + held + Math.min(3, 0.12 * Math.abs(mb / B.length - ma / A.length));
    }
    var dp = [], back = [];
    dp[0] = cands[0].map(function (c) { return c.c; }); back[0] = [];
    for (i = 1; i < n; i++) {
      dp[i] = []; back[i] = [];
      for (j = 0; j < cands[i].length; j++) {
        var bv = 1e18, bi = 0;
        for (a = 0; a < cands[i - 1].length; a++) {
          var v = dp[i - 1][a] + trans(ev[i - 1], cands[i - 1][a], ev[i], cands[i][j]);
          if (v < bv) { bv = v; bi = a; }
        }
        dp[i][j] = bv + cands[i][j].c; back[i][j] = bi;
      }
    }
    var cur = 0, bv2 = 1e18, pick = new Array(n);
    for (j = 0; j < dp[n - 1].length; j++) if (dp[n - 1][j] < bv2) { bv2 = dp[n - 1][j]; cur = j; }
    for (i = n - 1; i >= 0; i--) { pick[i] = cur; if (i > 0) cur = back[i][cur]; }
    // repair: keys held over several notes. A finger that is still down cannot play, and the others cannot cross it.
    var held = [];
    function clash(i, c) {
      var p = 0, fs = cands[i][c].fs, u = ev[i].use;
      held.forEach(function (h) { for (var y = 0; y < u.length; y++) { if (u[y].m === h.m) continue; if (fs[y] === h.f) p += 16; else if ((u[y].p - h.p) * (fs[y] - h.f) < 0) p += 6; } });
      return p;
    }
    for (i = 0; i < n; i++) {
      held = held.filter(function (h) { return h.end > ev[i].start + 1; });
      if (held.length && clash(i, pick[i]) > 0) {
        var bc = pick[i], bcost = 1e18;
        for (j = 0; j < cands[i].length; j++) {
          var cost = cands[i][j].c + clash(i, j) + (i > 0 ? trans(ev[i - 1], cands[i - 1][pick[i - 1]], ev[i], cands[i][j]) : 0) + (i + 1 < n ? trans(ev[i], cands[i][j], ev[i + 1], cands[i + 1][pick[i + 1]]) : 0);
          if (cost < bcost) { bcost = cost; bc = j; }
        }
        pick[i] = bc;
      }
      var fsel = cands[i][pick[i]].fs;
      ev[i].use.forEach(function (o, x) { held = held.filter(function (h) { return h.f !== fsel[x] && h.m !== o.m; }); held.push({ f: fsel[x], m: o.m, p: o.p, end: o.end }); });
    }
    for (i = 0; i < n; i++) {
      var fs = cands[i][pick[i]].fs, out = new Array(evs[i].midis.length).fill(null);
      ev[i].use.forEach(function (o, x) { out[o.idx] = fs[x]; });
      res[i] = out;
    }
    return res;
  }

  function buildScore(notes, o) {
    o = o || {};
    var step = o.grid === 8 ? 2 : 1, rh = o.rhythm || findBeats(notes, o.bpm), toU = timeToUnit(rh.beats);
    var fifths, minor = false;
    if (o.fifths == null) { var k = estimateKey(notes); fifths = k.fifths; minor = k.minor; } else fifths = o.fifths;
    var hand = o.hand || splitHands(notes);
    var q = notes.map(function (n, i) {
      var s = Math.max(0, Math.round(toU(n.t0) / step) * step), e = Math.round(toU(n.t1) / step) * step;
      return { midi: n.midi, s: s, e: Math.max(e, s + step), i: i, h: hand[i] };
    });
    for (var ci = 1, c0 = 0; ci < q.length; ci++) { if (notes[ci].t0 - notes[c0].t0 <= 0.04) q[ci].s = q[c0].s; else c0 = ci; if (q[ci].e <= q[ci].s) q[ci].e = q[ci].s + step; }
    var bars = findBars(q, rh.beats.length - 1, o.beats), beats = bars.beats, barUnits = beats * 4;
    var off = (((bars.off + (o.shift || 0)) % beats) + beats) % beats, lead = off ? (beats - off) * 4 : 0; // a pickup gets a first bar with rests
    q.forEach(function (n) { n.s += lead; n.e += lead; });
    var maxS = 0; q.forEach(function (n) { if (n.s > maxS) maxS = n.s; });
    var lastBar = (Math.floor(maxS / barUnits) + 1) * barUnits; q.forEach(function (n) { if (n.e > lastBar) n.e = lastBar; });
    var rhEv = buildStaff(q.filter(function (n) { return n.h === 'R'; }), barUnits, step);
    var lhEv = buildStaff(q.filter(function (n) { return n.h === 'L'; }), barUnits, step);
    var nBars = Math.max(1, lastBar / barUnits), total = nBars * barUnits;
    // fingers for the whole piece, per hand; also kept per recorded note so the falling notes match the page
    var finger = new Array(notes.length).fill(null);
    [[rhEv, 'R'], [lhEv, 'L']].forEach(function (pr) {
      var fs = assignFingers(pr[0], pr[1]);
      pr[0].forEach(function (e, j) {
        var f = fs[j] || [];
        for (var x = 0; x < e.midis.length; x++) { // more than five notes: borrow the nearest assigned finger
          if (f[x] == null) { for (var d = 1; d < e.midis.length && f[x] == null; d++) f[x] = f[x - d] != null ? f[x - d] : f[x + d] != null ? f[x + d] : null; }
        }
        e.fingers = f; e.midis.forEach(function (m, x) { (e.ids[m] || []).forEach(function (i) { finger[i] = f[x] || null; }); });
      });
    });

    function toMeasures(evs) {
      var meas = []; for (var b = 0; b < nBars; b++) meas.push([]);
      function add(pos, len, midis, fingers) {
        var rest = !midis, first = true;
        while (len > 0) {
          var bar = Math.floor(pos / barUnits), room = (bar + 1) * barUnits - pos, seg = Math.min(len, room);
          var parts = decompose(pos - bar * barUnits, seg, barUnits);
          for (var i = 0; i < parts.length; i++) {
            var last = (len - parts[i]) <= 0 && i === parts.length - 1 && seg === len;
            meas[bar].push({ midis: midis, fingers: fingers || null, dur: parts[i], tiePrev: !rest && !first, tieNext: !rest && !(i === parts.length - 1 && seg === len) });
            first = false; pos += parts[i]; len -= parts[i]; seg -= parts[i];
          }
        }
      }
      var cursor = 0;
      evs.forEach(function (e) {
        if (e.start > cursor) add(cursor, e.start - cursor, null);
        add(e.start, e.dur, e.midis, e.fingers);
        cursor = e.start + e.dur;
      });
      if (cursor < total) add(cursor, total - cursor, null);
      return meas;
    }
    var R = toMeasures(rhEv), L = toMeasures(lhEv), measures = [];
    for (var b = 0; b < nBars; b++) measures.push({ rh: R[b], lh: L[b] });
    // exact link between the recording's clock and the page: every struck note is a fixed point
    var pts = [], lastU = -1, lastT = -1;
    q.map(function (n, i) { return { u: n.s, t: notes[i].t0 }; }).sort(function (a, b) { return a.t - b.t; }).forEach(function (p) { if (p.u > lastU && p.t > lastT + 0.01) { pts.push(p); lastU = p.u; lastT = p.t; } });
    var bt = unitToTime(rh.beats), first = pts[0] || { u: 0, t: 0 };
    for (var gu = lastU + barUnits; gu < total + barUnits; gu += barUnits) pts.push({ u: gu, t: lastT + bt(gu - lead) - bt(lastU - lead) });
    if (pts.length && total > pts[pts.length - 1].u) pts.push({ u: total, t: lastT + bt(total - lead) - bt(lastU - lead) });
    if (first.u > 0) pts.unshift({ u: 0, t: first.t - (bt(first.u) - bt(0)) });
    if (pts.length < 2) pts.push({ u: pts[0].u + 16, t: pts[0].t + 2 });
    function lin(key, val) { return function (x) { var lo = 0, hi = pts.length - 2; while (lo < hi) { var m = (lo + hi + 1) >> 1; if (pts[m][key] <= x) lo = m; else hi = m - 1; } var a = pts[lo], c = pts[lo + 1]; return a[val] + (x - a[key]) / (c[key] - a[key]) * (c[val] - a[val]); }; }
    return { measures: measures, fifths: fifths, minor: minor, keyName: (minor ? MINNAME : KEYNAME)[fifths] + (minor ? ' minor' : ' major'), beats: beats, barUnits: barUnits, rhythm: rh, bpm: rh.bpm, hand: hand, finger: finger, unitAt: lin('t', 'u'), timeAt: lin('u', 't'), start: q.map(function (n) { return n.s; }) };
  }

  function toText(score, style) {
    var out = [];
    function line(pieces) {
      return pieces.map(function (p) {
        var nm = p.midis ? (p.midis.length > 1 ? '[' + p.midis.map(function (m) { return label(m, score.fifths, style); }).join(' + ') + ']' : label(p.midis[0], score.fifths, style)) : 'rest';
        return nm + ' (' + DUR_NAME[p.dur] + (p.tieNext ? ', tied' : '') + ')';
      }).join('  →  ');
    }
    score.measures.forEach(function (m, i) {
      out.push('Bar ' + (i + 1));
      out.push('  Right hand:  ' + line(m.rh));
      out.push('  Left hand:   ' + line(m.lh));
      out.push('');
    });
    return out.join('\n');
  }

  var api = { assignFingers: assignFingers, findBeats: findBeats, splitHands: splitHands, buildScore: buildScore, toText: toText, estimateKey: estimateKey, vexKey: vexKey, label: label, KEYNAME: KEYNAME };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Score = api;
})(typeof self !== 'undefined' ? self : this);
