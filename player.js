/* One clock for everything. The same decoded samples that the model listened to are the ones you hear,
   so picture time and sound time cannot drift apart. */
(function (root) {
  'use strict';
  var SR = 44100, AC = root.AudioContext || root.webkitAudioContext;
  var P = { ac: null, buf: null, notes: [], src: 'rec', hand: 'both', speed: 1, vol: 0.9, room: 'hall', playing: false, pos: 0, dur: 0, loop: null, onstate: function () {} };
  var node = null, out = null, keys = null, wet = null, t0 = 0, p0 = 0, timer = 0, next = 0, voices = [], stretched = {}, samples = {}, token = 0;
  // rooms: how much reverb, how long it rings, and how much the notes are allowed to blend (a light sustain pedal)
  var ROOMS = { hall: { wet: 0.3, len: 2.6, blend: 1.1 }, studio: { wet: 0.14, len: 1.2, blend: 0.45 }, dry: { wet: 0, len: 0.5, blend: 0 } };

  // a reverb made on the spot: two channels of decaying noise, darker as it fades, like a wooden hall
  function hallIR(ac, sec) {
    var n = Math.floor(ac.sampleRate * sec), b = ac.createBuffer(2, n, ac.sampleRate), c, i;
    for (c = 0; c < 2; c++) {
      var d = b.getChannelData(c), lp = 0, pre = Math.floor(ac.sampleRate * 0.012);
      for (i = pre; i < n; i++) { var t = (i - pre) / ac.sampleRate, k = 0.25 + 0.7 * Math.exp(-t * 3); lp += k * ((Math.random() * 2 - 1) - lp); d[i] = lp * Math.pow(1 - (i - pre) / (n - pre), 2.2) * Math.exp(-t * 1.6); }
    }
    return b;
  }
  function ctx() {
    if (P.ac) return P.ac;
    P.ac = new AC(); var ac = P.ac;
    out = ac.createGain(); out.gain.value = P.vol;
    // gentle tone shaping: a little warmth low down, a little less hiss up top
    var lo = ac.createBiquadFilter(); lo.type = 'lowshelf'; lo.frequency.value = 180; lo.gain.value = 2.5;
    var hi = ac.createBiquadFilter(); hi.type = 'highshelf'; hi.frequency.value = 7500; hi.gain.value = -3;
    var c = ac.createDynamicsCompressor(); c.threshold.value = -14; c.knee.value = 12; c.ratio.value = 3; c.attack.value = 0.01; c.release.value = 0.25;
    out.connect(lo); lo.connect(hi); hi.connect(c); c.connect(ac.destination); master = c;
    // the piano voices go to "keys": straight out, and also through the room
    keys = ac.createGain(); keys.connect(out);
    var rv = ac.createConvolver(); rv.buffer = hallIR(ac, 2.6); wet = ac.createGain(); keys.connect(rv); rv.connect(wet); wet.connect(out); setRoom(P.room);
    loadPiano(); return ac;
  }
  // the finished sound as a stream, for the in-app recorder: digital, straight from the mix, no microphone
  var master = null, tap = null;
  P.stream = function () { ctx(); if (!tap) { tap = P.ac.createMediaStreamDestination(); tap.channelCount = 2; master.connect(tap); } return tap.stream; };
  function setRoom(r) { P.room = ROOMS[r] ? r : 'hall'; if (wet) wet.gain.value = ROOMS[P.room].wet; }
  // ---- piano sound: Salamander Grand Piano by Alexander Holm (CC BY 3.0)
  var KEYS = [21, 27, 33, 39, 45, 51, 57, 63, 69, 75, 81, 87, 93, 99, 105], piano = null;
  function loadPiano() {
    if (piano) return piano;
    return piano = loadPack('piano').then(function (all) { return Promise.all(KEYS.map(function (k) {
      return P.ac.decodeAudioData(all[k].buffer).then(function (a) {
        var d = a.getChannelData(0), mx = 0, i, at = 0; for (i = 0; i < Math.min(d.length, 20000); i++) mx = Math.max(mx, Math.abs(d[i])); for (i = 0; i < d.length; i++) if (Math.abs(d[i]) > mx * 0.05) { at = i; break; }
        samples[k] = { b: a, at: Math.max(0, at / a.sampleRate - 0.001) };
      }).catch(function () {});
    })); }).catch(function () { piano = null; });
  }
  function strike(midi, vel, when, len) {
    var ac = P.ac, g = ac.createGain(), k = null, s, a = 0.1 + 0.72 * vel * vel; KEYS.forEach(function (q) { if (samples[q] && (k == null || Math.abs(q - midi) < Math.abs(k - midi))) k = q; });
    if (k != null) { s = ac.createBufferSource(); s.buffer = samples[k].b; s.playbackRate.value = Math.pow(2, (midi - k) / 12); }
    else { s = ac.createOscillator(); s.type = 'triangle'; s.frequency.value = 440 * Math.pow(2, (midi - 69) / 12); a *= 0.4; }
    // the same key struck again stops the old string first, as a real damper would
    voices.forEach(function (o) { if (o.m === midi && o.end > when) { try { o.g.gain.cancelScheduledValues(when); o.g.gain.setTargetAtTime(0, when, 0.03); o.s.stop(when + 0.2); } catch (e) {} o.end = when; } });
    // soft notes sound darker, hard notes brighter
    var f = ac.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 0.5; f.frequency.value = Math.min(18000, 900 + 14000 * Math.pow(vel, 1.6) + midi * 25);
    // low notes a little to the left, high notes a little to the right, as heard from the bench
    var pan = ac.createStereoPanner ? ac.createStereoPanner() : null; if (pan) pan.pan.value = Math.max(-0.6, Math.min(0.6, (midi - 64) / 40));
    // dampers let go slowly; low strings ring a little longer
    var rel = 0.16 + 0.22 * Math.max(0, (72 - midi) / 50);
    g.gain.setValueAtTime(0, when); g.gain.linearRampToValueAtTime(a, when + 0.003); g.gain.setValueAtTime(a, when + len); g.gain.setTargetAtTime(0, when + len, rel);
    s.connect(f); f.connect(g); if (pan) { g.connect(pan); pan.connect(keys); } else g.connect(keys);
    k != null ? s.start(when, samples[k].at) : s.start(when); s.stop(when + len + rel * 6);
    var v = { s: s, g: g, m: midi, end: when + len }; voices.push(v); s.onended = function () { var i = voices.indexOf(v); if (i >= 0) voices.splice(i, 1); g.disconnect(); };
  }
  // how long a note may keep ringing: in the hall, notes blend into the next one like a light pedal
  function ringFor(i, n) {
    var b = ROOMS[P.room].blend, len = n.t1 - n.t0; if (!b) return len;
    for (var j = i + 1; j < P.notes.length && P.notes[j].t0 < n.t1 + b; j++) { var o = P.notes[j]; if (o.t0 > n.t1 + 0.02 && o.h === n.h && Math.abs(o.midi - n.midi) > 2) return Math.max(len, Math.min(o.t0 + 0.06, n.t1 + b) - n.t0); }
    return len + b * 0.5;
  }
  function hush() { var t = P.ac ? P.ac.currentTime : 0; voices.forEach(function (v) { try { v.g.gain.cancelScheduledValues(t); v.g.gain.setTargetAtTime(0, t, 0.02); v.s.stop(t + 0.12); } catch (e) {} }); if (node) { try { node.g.gain.setTargetAtTime(0, t, 0.008); node.s.stop(t + 0.05); } catch (e) {} node = null; } }
  function schedule() {
    var now = raw(); if (P.src !== 'piano') return;
    while (next < P.notes.length && P.notes[next].t0 < now + 1.3 * P.speed) {
      var n = P.notes[next++]; if (P.loop && n.t0 >= P.loop[1]) { next--; break; }
      if (P.hand !== 'both' && n.h !== P.hand) continue;
      strike(n.midi, n.vel, Math.max(P.ac.currentTime, t0 + (n.t0 - p0) / P.speed), Math.max(0.08, ringFor(next - 1, n) / P.speed));
    }
  }
  // ---- slower or faster without changing the pitch (overlap-add that lines the waves up)
  function stretch(buf, speed) {
    var key = String(speed); if (speed === 1) return Promise.resolve(buf); if (stretched[key]) return Promise.resolve(stretched[key]);
    return new Promise(function (res) {
      var n = buf.length, ch = buf.numberOfChannels, W = 2048, H = 1024, S = 512, DS = 8, L = Math.ceil(n / speed) + W, src = [], dst = [], c, i, win = new Float32Array(W);
      for (c = 0; c < ch; c++) { src.push(buf.getChannelData(c)); dst.push(new Float32Array(L)); }
      for (i = 0; i < W; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / W);
      var m = Math.floor(n / DS), low = new Float32Array(m + 1); for (i = 0; i < m; i++) { var s = 0; for (var j = 0; j < DS; j++) s += src[0][i * DS + j]; low[i] = s; }
      var o = 0, want = -1, my = token;
      (function part() {
        var till = performance.now() + 30;
        while (o + W < L && performance.now() < till) {
          var ideal = Math.round(o * speed) , at = ideal;
          if (want >= 0) { var bs = -1e9, w0 = Math.round(want / DS), c0 = Math.round(ideal / DS); for (var d = -S / DS; d <= S / DS; d++) { var q = c0 + d; if (q < 0) continue; var v = 0; for (i = 0; i < H / DS; i += 1) v += (low[q + i] || 0) * (low[w0 + i] || 0); if (v > bs) { bs = v; at = q * DS + (want - w0 * DS); } } }
          at = Math.max(0, at);
          for (c = 0; c < ch; c++) { var a = src[c], b = dst[c]; for (i = 0; i < W; i++) if (at + i < n) b[o + i] += a[at + i] * win[i]; }
          want = at + H; o += H;
        }
        if (my !== token) return res(null); if (o + W < L) return setTimeout(part, 0);
        var r = ctx().createBuffer(ch, L, buf.sampleRate); for (c = 0; c < ch; c++) r.copyToChannel(dst[c], c); stretched = {}; stretched[key] = r; res(r);
      })();
    });
  }
  function raw() { return P.playing ? p0 + Math.max(0, P.ac.currentTime - t0) * P.speed : P.pos; }
  // what the ear hears right now: take the speaker's or headphone's delay off
  P.time = function () { if (!P.playing) return P.pos; var lag = P.ac.outputLatency || P.ac.baseLatency || 0; return Math.max(p0 - 0.0001, p0 + (P.ac.currentTime - lag - t0) * P.speed); };
  async function begin(at) {
    var my = ++token; hush(); ctx(); if (P.ac.state !== 'running') await P.ac.resume();
    var b = null; if (P.src === 'rec' && P.buf) { P.onstate('wait'); b = await stretch(P.buf, P.speed); if (my !== token) return; } else await Promise.race([loadPiano(), new Promise(function (r) { setTimeout(r, 2500); })]);
    if (my !== token) return;
    p0 = at; t0 = P.ac.currentTime + 0.06; P.playing = true;
    if (b) { var s = P.ac.createBufferSource(), g = P.ac.createGain(); s.buffer = b; s.connect(g); g.connect(out); s.start(t0, Math.max(0, at / P.speed)); node = { s: s, g: g }; }
    for (next = 0; next < P.notes.length && P.notes[next].t0 < at - 0.02;) next++;
    clearInterval(timer); timer = setInterval(tick, 40); tick(); P.onstate('play');
  }
  function tick() { if (!P.playing) return; schedule(); var h = P.time(); if (P.loop && h >= P.loop[1]) { if (P.onloop) P.onloop(); begin(P.loop[0]); return; } if (h >= P.dur) P.stop(); }
  P.play = function () { if (P.pos >= P.dur - 0.05) P.pos = 0; return begin(P.pos); };
  P.pause = function () { P.pos = Math.max(0, P.time()); token++; P.playing = false; clearInterval(timer); hush(); P.onstate('pause'); };
  P.stop = function () { token++; P.playing = false; clearInterval(timer); hush(); P.pos = P.loop ? P.loop[0] : 0; P.onstate('pause'); };
  P.seek = function (t) { t = Math.max(0, Math.min(P.dur, t)); if (P.loop && (t < P.loop[0] || t >= P.loop[1])) { P.loop = null; P.onstate('loop'); } if (P.playing) { P.pos = t; begin(t); } else { P.pos = t; P.onstate('seek'); } };
  P.setNotes = function (n) { var l = next > 0 && P.notes[next - 1] ? P.notes[next - 1].t0 : -1; P.notes = n; for (next = 0; next < n.length && n[next].t0 <= l + 0.001;) next++; };
  P.change = function (f) { var was = P.playing, at = Math.max(0, P.time()); f(); if (was) { P.pos = at; begin(at); } };
  P.setRoom = function (r) { setRoom(r); };
  P.setVol = function (v) { P.vol = v; if (out) out.gain.value = v; };
  P.tap = async function (m) { ctx(); if (P.ac.state !== 'running') await P.ac.resume(); await loadPiano(); strike(m, 0.7, P.ac.currentTime, 0.5); };
  P.load = function (o) { if (P.playing) P.pause(); token++; stretched = {}; P.buf = o.buf || null; P.notes = o.notes; P.dur = o.dur; P.pos = 0; P.loop = null; P.src = P.buf ? 'rec' : 'piano'; };
  root.Player = P;
})(self);
