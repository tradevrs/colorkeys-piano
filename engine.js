/* Runs the piano-listening model on 16-second pieces of audio. Works as a Web Worker and in node (for tests).
   Model: Transkun 2.0 by Yujia Yan (MIT licence), converted to ONNX. Runtime: onnxruntime-web. */
(function factory(root) {
  'use strict';
  var SR = 44100, HOP = 1024, WIN = 4096, SEG = 705600, T = 691, MELS = 229, NW = 6, NP = 90, D = 256, FD = HOP / SR;
  var ort, core, score, attr, win, fbIdx, device = 'wasm';

  // ---- FFT (two real signals at once)
  var N = WIN, rev = new Uint16Array(N), cs = new Float64Array(N / 2), sn = new Float64Array(N / 2), re = new Float64Array(N), im = new Float64Array(N);
  (function () { var b = Math.log2(N), i, k; for (i = 0; i < N; i++) { var r = 0; for (k = 0; k < b; k++) r = (r << 1) | ((i >> k) & 1); rev[i] = r; } for (i = 0; i < N / 2; i++) { cs[i] = Math.cos(2 * Math.PI * i / N); sn[i] = Math.sin(2 * Math.PI * i / N); } })();
  function fft() {
    for (var size = 2; size <= N; size <<= 1) {
      var half = size >> 1, step = N / size;
      for (var i = 0; i < N; i += size) for (var j = i, k = 0; j < i + half; j++, k += step) {
        var l = j + half, c = cs[k], s = sn[k], tr = re[l] * c + im[l] * s, ti = im[l] * c - re[l] * s;
        re[l] = re[j] - tr; im[l] = im[j] - ti; re[j] += tr; im[j] += ti;
      }
    }
  }
  function features(x) {
    var out = new Float32Array(T * MELS * NW), t, i, w, m, half = WIN / 2, sum = 0, sq = 0, cnt = T * WIN;
    // same loudness normalisation the model was trained with: statistics over the overlapping frames
    for (t = 0; t < T; t++) { var a = t * HOP - half; for (i = 0; i < WIN; i++) { var q = a + i; if (q >= 0 && q < SEG) { var v = x[q]; sum += v; sq += v * v; } } }
    var mean = sum / cnt, std = Math.sqrt(Math.max(0, sq / cnt - mean * mean)) + 1e-8, L = Math.log(1e-5), pw = [new Float64Array(N / 2 + 1), new Float64Array(N / 2 + 1)];
    var fr = new Float64Array(WIN);
    for (t = 0; t < T; t++) {
      var st = t * HOP - half;
      for (i = 0; i < WIN; i++) { var p = st + i; fr[i] = ((p >= 0 && p < SEG ? x[p] : 0) - mean) / std; }
      for (w = 0; w < NW; w += 2) {
        var wa = w * WIN, wb = (w + 1) * WIN;
        for (i = 0; i < WIN; i++) { var r = rev[i]; re[r] = fr[i] * win[wa + i]; im[r] = fr[i] * win[wb + i]; }
        fft();
        for (i = 0; i <= N / 2; i++) {
          var n = (N - i) % N, ar = (re[i] + re[n]) / 2, ai = (im[i] - im[n]) / 2, br = (im[i] + im[n]) / 2, bi = (re[n] - re[i]) / 2;
          pw[0][i] = (ar * ar + ai * ai) / N; pw[1][i] = (br * br + bi * bi) / N;
        }
        for (m = 0; m < MELS; m++) {
          var f = fbIdx[m], s0 = 0, s1 = 0;
          for (i = 0; i < f.w.length; i++) { s0 += pw[0][f.a + i] * f.w[i]; s1 += pw[1][f.a + i] * f.w[i]; }
          var o = (t * MELS + m) * NW + w;
          out[o] = (Math.log(s0 + 1e-5) - L) / -L; out[o + 1] = (Math.log(s1 + 1e-5) - L) / -L;
        }
      }
    }
    return out;
  }
  function cbMean(l) { // mean of a continuous Bernoulli
    var p = 1 / (1 + Math.exp(-l)); if (Math.abs(p - 0.5) < 1e-3) return 0.5 + (p - 0.5) / 3;
    return p / (2 * p - 1) + 1 / (2 * Math.atanh(1 - 2 * p));
  }
  // best set of non-overlapping notes for one key (Viterbi, backwards)
  function decode(S, so, d, dof) {
    var q = new Float64Array(T), ptr = new Int32Array(T).fill(-1), j, i, out = [];
    q[T - 1] = Math.max(0, d[dof + T - 1]);
    for (j = T - 2; j >= 0; j--) {
      var best = q[j + 1], bi = -1;
      for (i = j + 1; i < T; i++) { var v = q[i] + S[so + i * T + j] * (i - j); if (v > best) { best = v; bi = i; } }
      q[j] = best + Math.max(0, d[dof + j]); ptr[j] = bi;
    }
    j = 0;
    while (j < T - 1) { if (d[dof + j] > 0) out.push([j, j]); if (ptr[j] < 0) j++; else { out.push([j, ptr[j]]); j = ptr[j]; } }
    if (d[dof + T - 1] > 0) out.push([T - 1, T - 1]);
    return out;
  }
  async function transcribe(pcm) {
    var mel = new ort.Tensor('float32', features(pcm), [1, T, MELS, NW]);
    var r = await core.run({ mel: mel }), ctx = await r.ctx.getData(); if (r.ctx.dispose) r.ctx.dispose();
    var hits = [], B = 11;
    for (var p0 = 2; p0 < NP; p0 += B) { // outputs 0 and 1 are pedals
      var n = Math.min(B, NP - p0), slice = ctx.slice(p0 * T * D, (p0 + n) * T * D);
      var o = await score.run({ ctx: new ort.Tensor('float32', slice, [n, T, D]) }), S = await o.s.getData(), d = await o.d.getData();
      for (var k = 0; k < n; k++) decode(S, k * T * T, d, k * T).forEach(function (iv) { hits.push({ p: p0 + k, a: iv[0], b: iv[1] }); });
      if (o.s.dispose) { o.s.dispose(); o.d.dispose(); }
    }
    if (!hits.length) return [];
    var A = new Float32Array(hits.length * D), Bf = new Float32Array(hits.length * D);
    hits.forEach(function (h, i) { var u = (h.p * T + h.a) * D, v = (h.p * T + h.b) * D; A.set(ctx.subarray(u, u + D), i * D); Bf.set(ctx.subarray(v, v + D), i * D); });
    var z = await attr.run({ a: new ort.Tensor('float32', A, [hits.length, D]), b: new ort.Tensor('float32', Bf, [hits.length, D]) });
    var vel = await z.vel.getData(), of = await z.of.getData(), lastEnd = {};
    return hits.map(function (h, i) {
      var c = function (l) { return Math.max(-0.5, Math.min(0.5, (cbMean(l) - 0.5) / 0.99)); };
      var s = (h.a + c(of[i * 4])) * FD, e = (h.b + c(of[i * 4 + 1])) * FD;
      s = Math.max(s, lastEnd[h.p] || 0); e = Math.max(e, s); lastEnd[h.p] = e;
      return { midi: h.p - 2 + 21, t0: s, t1: e, vel: vel[i] / 127, on: h.a > 0 || of[i * 4 + 2] > 0, off: h.b < T - 2 || of[i * 4 + 3] > 0 };
    });
  }
  // a graphics card must reproduce known answers, and quickly, before it is trusted
  var KNOWN = [-0.066,0.047,0.163,-0.024,-0.059,-0.053,-2.028,0.664,-0.464,0.062,0.26,-0.221,-0.069,-0.306,1.064,0.462,-0.344,0.051,-0.107,0.214,-0.16,-0.512,-0.191,0.846,0.485,-0.028,0.096,-0.187,-0.259,0.014,-0.621,0.077,0.344,-0.083,0.213,2.856,0.623,-0.725,-0.225,0.083,-0.085,0.103,-0.051,-0.414,-0.293,0.679,-0.081,0.3];
  async function trust() {
    try {
      var x = new Float32Array(T * MELS * NW), i, err = 0, t = Date.now(); for (i = 0; i < x.length; i++) x[i] = ((i * 7919) % 1000) / 1000;
      var run = core.run({ mel: new ort.Tensor('float32', x, [1, T, MELS, NW]) }).then(function (r) { return r.ctx.getData(); });
      var c = await Promise.race([run, new Promise(function (r) { setTimeout(function () { r(null); }, 20000); })]); if (!c) return false;
      for (i = 0; i < 48; i++) err += Math.abs(c[i * 331777] - KNOWN[i]); return err / 48 < 0.04;
    } catch (e) { return false; }
  }
  async function init(o) { // o: {ort, core, score, attr, win, fb, webgpu}
    ort = o.ort; win = new Float32Array(o.win); var m, k; fbIdx = o.mel;

    var cpu = { executionProviders: ['wasm'], enableCpuMemArena: false, enableMemPattern: false };
    device = 'wasm';
    core = null; if (o.webgpu) { try { core = await ort.InferenceSession.create(new Uint8Array(o.core), { executionProviders: ['webgpu'] }); device = 'webgpu'; } catch (e) { core = null; if (o.log) o.log('webgpu: ' + e.message); } }
    if (core && !(await trust())) { try { await core.release(); } catch (e) {} core = null; device = 'wasm'; }
    if (!core) core = await ort.InferenceSession.create(new Uint8Array(o.core), cpu);
    score = await ort.InferenceSession.create(new Uint8Array(o.score), cpu);
    attr = await ort.InferenceSession.create(new Uint8Array(o.attr), cpu);
    return device;
  }

  // ---- stitching 16-second pieces into one list (used by the page, not the worker)
  function plan(nSamples, hopSec) {
    var hop = Math.round(hopSec * SR / HOP) * HOP, lead = Math.round((16 - hopSec) / 2 * SR / HOP) * HOP, segs = [], s = -lead;
    for (; s + lead < nSamples; s += hop) segs.push({ start: s, from: (s + lead) / SR, to: (s + lead + hop) / SR });
    return segs;
  }
  function cut(x, start) { var y = new Float32Array(SEG), a = Math.max(0, start), b = Math.min(x.length, start + SEG); if (b > a) y.set(x.subarray(a, b), a - start); return y; }
  function stitch(segs, results) { // every note belongs to the piece whose middle it starts in
    var out = [], open = {};
    segs.forEach(function (sg, i) {
      var ev = results[i]; if (!ev) { open = {}; return; } var off = sg.start / SR, next = {};
      ev.forEach(function (n) {
        var t0 = n.t0 + off, t1 = n.t1 + off;
        if (open[n.midi] && !n.used && t0 < open[n.midi].t1 - 0.05 && t1 > open[n.midi].t1) { open[n.midi].t1 = t1; if (n.off) delete open[n.midi]; else next[n.midi] = open[n.midi]; return; }
        if (!n.on || t0 < sg.from || t0 >= sg.to) return;
        var o = { midi: n.midi, t0: Math.max(0, t0), t1: t1, vel: n.vel }; out.push(o); if (!n.off) next[n.midi] = o;
      });
      open = next;
    });
    out.sort(function (a, b) { return a.t0 - b.t0 || a.midi - b.midi; });
    var last = {}, res = [];
    out.forEach(function (n) { var l = last[n.midi]; if (l) { if (n.t0 - l.t0 < 0.03) { l.t1 = Math.max(l.t1, n.t1); return; } if (l.t1 > n.t0) l.t1 = n.t0; } last[n.midi] = n; res.push(n); });
    return res.filter(function (n) { return n.t1 - n.t0 > 0.005; });
  }
  var api = { init: init, transcribe: transcribe, features: features, plan: plan, cut: cut, stitch: stitch, SR: SR };
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }
  if (typeof document !== 'undefined') { api.source = '(' + factory.toString() + ')(self)'; root.Engine = api; return; }

  // ---- worker side
  root.addEventListener('unhandledrejection', function (e) { postMessage({ type: 'error', message: String(e.reason && e.reason.message || e.reason) }); });
  root.onmessage = async function (e) {
    var m = e.data;
    try {
      if (m.type === 'init') {
        var url = function (b) { return URL.createObjectURL(new Blob([b], { type: 'text/javascript' })); };
        try { importScripts(url(m.ortjs)); } catch (e) { (0, eval)(new TextDecoder().decode(m.ortjs)); }
        root.ort.env.wasm.numThreads = root.crossOriginIsolated ? Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 4) - 1)) : 1;
        root.ort.env.wasm.wasmBinary = m.wasm; root.ort.env.wasm.wasmPaths = { mjs: url(new TextDecoder().decode(m.ortmjs).replace(/new URL\(("ort-wasm[^"]*"),import\.meta\.url\)/g, '{ href: $1 }')) };
        root.ort.env.logLevel = 'error'; m.ort = root.ort;
        postMessage({ type: 'ready', device: await init(m) });
      } else if (m.type === 'seg') { var ev = await transcribe(m.pcm); postMessage({ type: 'done', id: m.id, notes: ev }); }
    } catch (err) { postMessage({ type: 'error', id: m.id, stage: m.type, message: String(err && err.message || err) }); }
  };
})(typeof self !== 'undefined' ? self : this);
