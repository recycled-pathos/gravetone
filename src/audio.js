// GRAVETONE audio: 100% synthesised WebAudio. Everything musical is scheduled from Transport beats.
import { Transport } from './transport.js';

const mtof = m => 440 * Math.pow(2, (m - 69) / 12);
const clamp = (v, a, b) => Math.min(b, Math.max(a, Number.isFinite(+v) ? +v : a));
const EPS = 0.0001;

// layer levels per scene
const SCENES = {
  title:  { drone: .55, pad: .5,  kick: 0,   groove: 0,   bass: 0,   box: .5,  bell: .8, choir: 0,   wind: .8 },
  walk:   { drone: .4,  pad: .42, kick: .95, groove: .9,  bass: .95, box: .5,  bell: .5, choir: 0,   wind: .45 },
  listen: { drone: .24, pad: .05, kick: .3,  groove: 0,   bass: 0,   box: 0,   bell: 0,  choir: 0,   wind: .22 },
  dig:    { drone: .28, pad: .22, kick: .85, groove: .55, bass: .6,  box: 0,   bell: 0,  choir: 0,   wind: .25 },
  reveal: { drone: .4,  pad: .75, kick: 0,   groove: 0,   bass: .5,  box: .75, bell: 0,  choir: .18, wind: .3 },
  boss:   { drone: .45, pad: .4,  kick: 1,   groove: .8,  bass: .95, box: .4,  bell: .6, choir: .36, wind: .3 },
  finale: { drone: .6,  pad: 0,   kick: .6,  groove: 0,   bass: 0,   box: .3,  bell: .7, choir: .32,  wind: .7 },
  dawn:   { drone: .3,  pad: .85, kick: .3,  groove: .15, bass: .75, box: .75, bell: .6, choir: .32, wind: .3 },
};
// bass root, pad voicing (close voice leading), music-box figure [16th, midi]
const MINOR = [
  { root: 38, fifth: 45, pad: [50, 57, 62, 65], box: [[0, 74], [6, 77], [12, 81]] },
  { root: 34, fifth: 41, pad: [53, 58, 62, 65], box: [[0, 77], [6, 74], [11, 70]] },
  { root: 43, fifth: 38, pad: [50, 58, 62, 67], box: [[2, 74], [8, 79], [12, 82]] },
  { root: 33, fifth: 40, pad: [52, 57, 61, 64], box: [[0, 81], [6, 76], [12, 73]] },
];
const MAJOR = [
  { root: 38, fifth: 45, pad: [50, 57, 62, 66], box: [[0, 74], [4, 78], [8, 81], [12, 86]] },
  { root: 43, fifth: 38, pad: [50, 59, 62, 67], box: [[0, 79], [4, 83], [10, 81]] },
  { root: 35, fifth: 42, pad: [50, 59, 62, 66], box: [[0, 78], [6, 74], [10, 81]] },
  { root: 33, fifth: 40, pad: [52, 57, 61, 64], box: [[0, 81], [4, 76], [8, 73], [12, 76]] },
];
const SWING = [0, .29, .5, .79];   // swung 16ths; 8ths stay straight so metals' rhythms always sit on the grid
const METAL_F = { silver: 587.33, iron: 146.83, gold: 293.66, bronze: 220, bone: 174.61, moon: 293.66, ghost: 155.56 };

export function createAudio() {
  const AC = window.AudioContext || window.webkitAudioContext;
  const ctx = new AC({ latencyHint: 'interactive' });
  const transport = new Transport(88);
  const now = () => ctx.currentTime;
  const at = t => Math.max(now(), Number.isFinite(t) ? t : now());

  const gainNode = (v = 1, to) => { const g = ctx.createGain(); g.gain.value = v; if (to) g.connect(to); return g; };
  const filter = (type, f, q = .7, to) => {
    const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; if (to) b.connect(to); return b;
  };

  // ---------- master chain ----------
  const clip = ctx.createWaveShaper();            // transparent to -3 dB, then a knee that can never reach 0 dBFS
  { const n = 4097, c = new Float32Array(n);
    for (let i = 0; i < n; i++) { const x = i / 2048 - 1, a = Math.abs(x);
      c[i] = Math.sign(x) * (a < .7 ? a : .7 + .25 * Math.tanh((a - .7) / .25)); }
    clip.curve = c; }
  clip.connect(ctx.destination);
  const userMute = gainNode(1, clip);
  const hush = gainNode(1, userMute);
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -5; limiter.knee.value = 2; limiter.ratio.value = 20; limiter.attack.value = .002; limiter.release.value = .12;
  limiter.connect(hush);
  const master = gainNode(.86, limiter);
  const glue = ctx.createDynamicsCompressor();
  glue.threshold.value = -16; glue.knee.value = 14; glue.ratio.value = 2; glue.attack.value = .02; glue.release.value = .22;
  glue.connect(master);

  const duck = gainNode(1, glue);
  const music = gainNode(.62, duck);
  const voices = gainNode(.78, glue);
  const sfxBus = gainNode(.75, glue);

  // chapel impulse: early stone reflections, then a diffuse tail whose top end dies first
  const verb = ctx.createConvolver();
  { const sr = ctx.sampleRate, len = Math.floor(sr * 3.1), ir = ctx.createBuffer(2, len, sr);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch); let lp = 0, pre = Math.floor(sr * .018);
      for (let i = pre; i < len; i++) {
        const t = (i - pre) / sr, a = .62 * Math.exp(-t * 2.2) + .035;
        lp += a * ((Math.random() * 2 - 1) - lp);
        d[i] = lp * Math.exp(-t * 2.15) * Math.min(1, t / .012) * (1 - i / len);
      }
      [.021, .034, .047, .061, .083].forEach((s, k) => { d[Math.floor(sr * (s + ch * .0037))] += (k % 2 ? -1 : 1) * .5 / (k + 1); });
    }
    verb.buffer = ir; }
  const verbHP = filter('highpass', 160, .5, verb);
  verb.connect(gainNode(.9, glue));

  // tempo-synced dotted-eighth echo for the voices, darkening each pass
  const delay = ctx.createDelay(2); delay.delayTime.value = .75 * 60 / 88;
  const dlLP = filter('lowpass', 1900, .4, delay), dlFb = gainNode(.3, dlLP);
  delay.connect(dlFb); delay.connect(gainNode(.45, glue)); delay.connect(gainNode(.3, verbHP));

  const send = (from, amt) => from.connect(gainNode(amt, verbHP));
  send(duck, .16); send(sfxBus, .16);

  // ---------- noise ----------
  const noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
  { const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }

  // ---------- one-shot voice groups: all nodes are disconnected once the last source ends ----------
  let live = 0;
  const CAP_MUSIC = 90, CAP_ALL = 170;
  class Shot {
    constructor(out, { pan = 0, gain = 1, verbSend = 0, echo = 0, important = false } = {}) {
      this.dead = live > (important ? CAP_ALL : CAP_MUSIC);
      this.nodes = []; this.pending = 0;
      if (this.dead) return;
      this.in = this.keep(gainNode(gain));
      const p = this.pan = this.keep(ctx.createStereoPanner()); p.pan.value = clamp(pan, -1, 1);
      this.in.connect(p); p.connect(out);
      if (verbSend) { const s = this.keep(gainNode(verbSend, verbHP)); p.connect(s); }
      if (echo) { const s = this.keep(gainNode(echo, dlLP)); p.connect(s); }
    }
    keep(n) { this.nodes.push(n); return n; }
    run(src, t, end) {
      live++; this.pending++; this.keep(src);
      src.onended = () => { live--; if (--this.pending === 0) { for (const n of this.nodes) n.disconnect(); this.nodes.length = 0; } };
      src.start(t, src.buffer ? Math.random() * 1.5 : undefined); src.stop(end);
    }
    env(t, peak, a, d, to) {               // linear attack, exponential decay
      const g = this.keep(gainNode(0, to || this.in)), p = Math.max(EPS, peak);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(p, t + a);
      g.gain.exponentialRampToValueAtTime(EPS, t + a + d); return g;
    }
    tone(type, f, t, peak, a, d, o = {}) {
      if (this.dead) return null;
      const osc = ctx.createOscillator(); osc.type = type; osc.frequency.setValueAtTime(f, t);
      if (o.to) osc.frequency.exponentialRampToValueAtTime(Math.max(1, o.to), t + (o.glide || d));
      if (o.detune) osc.detune.value = o.detune;
      let dest = this.env(t, peak, a, d);
      if (o.lp) { const f2 = this.keep(filter('lowpass', o.lp, o.q || .7, dest)); if (o.lpTo) { f2.frequency.setValueAtTime(o.lp, t); f2.frequency.exponentialRampToValueAtTime(o.lpTo, t + d * .6); } dest = f2; }
      osc.connect(dest); this.run(osc, t, t + a + d + .02); return osc;
    }
    fm(osc, ratio, index, f, t, d) {
      if (this.dead || !osc) return;
      const m = ctx.createOscillator(); m.frequency.value = f * ratio;
      const g = this.keep(gainNode(0)); g.gain.setValueAtTime(f * index, t); g.gain.exponentialRampToValueAtTime(.01, t + d);
      m.connect(g); g.connect(osc.frequency); this.run(m, t, t + d + .02);
    }
    noise(type, f, q, t, peak, a, d, o = {}) {
      if (this.dead) return;
      const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
      const b = this.keep(filter(type, f, q, this.env(t, peak, a, d)));
      if (o.to) { b.frequency.setValueAtTime(f, t); b.frequency.exponentialRampToValueAtTime(o.to, t + a + d); }
      s.connect(b); this.run(s, t, t + a + d + .02);
    }
  }

  // ---------- music layers ----------
  const layers = {}, level = {};
  for (const k of Object.keys(SCENES.title)) { layers[k] = gainNode(0, music); level[k] = 0; }
  send(layers.box, .5); send(layers.bell, .8); send(layers.choir, .55); send(layers.pad, .25);

  const drones = [], padOsc = [], choirOsc = [];
  let signal, rumble, built = false;
  const constant = (type, f, to, det = 0) => {
    const o = ctx.createOscillator(); o.type = type; o.frequency.value = f; o.detune.value = det; o.connect(to); o.start(); return o;
  };
  const loopNoise = to => { const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true; s.connect(to); s.start(0, Math.random()); return s; };

  function buildBeds() {
    if (built) return; built = true;
    // drone: D/A organ-pipe floor, slow filter breathing
    const dl = filter('lowpass', 260, 1.2, layers.drone);
    [[38, 'sawtooth', .16, -4], [38, 'sawtooth', .16, 5], [45, 'triangle', .16, 2], [26, 'sine', .15, 0]].forEach(([m, ty, g, det]) =>
      drones.push({ o: constant(ty, mtof(m), gainNode(g, dl), det), det }));
    constant('sine', .07, gainNode(110, dl.frequency));
    // pad: four voices, each a detuned stereo pair
    const pl = filter('lowpass', 900, .6, layers.pad);
    constant('sine', .11, gainNode(260, pl.frequency));
    for (let i = 0; i < 4; i++) for (const s of [-1, 1]) {
      const p = ctx.createStereoPanner(); p.pan.value = s * .6; p.connect(pl);
      padOsc.push({ o: constant('sawtooth', mtof(MINOR[0].pad[i]), gainNode(.036, p), s * (5 + i)), det: s * (5 + i), i });
    }
    // choir: glottal saws + breath through "ah" formants
    const cin = gainNode(1);
    [[620, 7, 1], [1080, 9, .55], [2600, 10, .16]].forEach(([f, q, g]) => cin.connect(filter('bandpass', f, q, gainNode(g, layers.choir))));
    const vib = constant('sine', 4.7, gainNode(9)), vibG = gainNode(9); vib.connect(vibG);
    for (let i = 0; i < 4; i++) for (const s of [-1, 1]) {
      const o = constant('sawtooth', mtof(MINOR[0].pad[i] + 12), gainNode(.12, cin), s * 9); vibG.connect(o.detune);
      choirOsc.push({ o, det: s * 9, i });
    }
    loopNoise(gainNode(.12, cin));
    // wind: two wandering resonances, left and right
    [[340, -.6, .053], [610, .6, .081]].forEach(([f, pan, r]) => {
      const p = ctx.createStereoPanner(); p.pan.value = pan; p.connect(layers.wind);
      const g = gainNode(.13, p), b = filter('bandpass', f, 2.4, g); loopNoise(b);
      constant('sine', r, gainNode(f * .4, b.frequency)); constant('sine', r * 1.7, gainNode(.07, g.gain));
    });
    // unrest: sub rumble
    rumble = gainNode(0, music);
    loopNoise(filter('lowpass', 62, 2, gainNode(2.2, rumble))); constant('sine', 34, gainNode(.4, rumble)); constant('sine', 36.3, gainNode(.4, rumble));
    // detector bed: a warbling hum whose tremor quickens with proximity
    const sp = ctx.createStereoPanner(); sp.connect(sfxBus);
    const out = gainNode(0, sp), trem = gainNode(.6, out), sf = filter('lowpass', 1500, 1, trem);
    const a = constant('triangle', 293.66, gainNode(.6, sf)), b = constant('square', 293.66, gainNode(.12, sf), 11);
    const lfo = constant('sine', 3, gainNode(.4, trem.gain));
    signal = { pan: sp, out, a, b, lfo, sf };
  }

  // ---------- state ----------
  let scene = 'title', unrest = 0, qTarget = .5, q = .5, step = 0, running = false, timer = 0, lastBpm = 0;
  const chordAt = bar => (scene === 'dawn' ? MAJOR : MINOR)[((bar % 4) + 4) % 4];

  function applyScene(tc = .35) {
    const s = SCENES[scene], t = now();
    for (const k in layers) {
      level[k] = s[k]; layers[k].gain.cancelScheduledValues(t); layers[k].gain.setValueAtTime(layers[k].gain.value, t);
      layers[k].gain.setTargetAtTime(s[k], t, ['kick', 'groove', 'bass'].includes(k) ? .12 : tc);
    }
  }
  function applyUnrest(t = now()) {
    if (!built) return;
    drones.forEach((d, i) => d.o.detune.setTargetAtTime(d.det + (i % 2 ? 1 : -1) * unrest * 26, t, .6));
    padOsc.forEach(p => p.o.detune.setTargetAtTime(p.det * (1 + unrest * 2.2), t, .6));
    rumble.gain.setTargetAtTime(unrest * unrest * .32, t, .8);
  }

  // ---------- instruments ----------
  const kick = (t, g, out = layers.kick) => {
    const s = new Shot(out); s.tone('sine', 118, t, g, .003, .3, { to: 44, glide: .09 }); s.noise('lowpass', 700, .5, t, g * .22, .001, .03);
  };
  const heart = (t, g) => { const s = new Shot(music); s.tone('sine', 72, t, g, .008, .2, { to: 40, glide: .1 }); };
  const gravel = (t, g, pan, f = 3400, d = .07) => { const s = new Shot(layers.groove, { pan }); s.noise('bandpass', f, .9, t, g, .012, d); s.noise('highpass', 6800, .5, t + .008, g * .35, .006, d * .6); };
  const stone = (t, g) => { const s = new Shot(layers.groove, { pan: .12, verbSend: .22 }); s.noise('bandpass', 1750, 2.2, t, g, .001, .09); s.tone('triangle', 415, t, g * .45, .001, .05, { to: 300 }); };
  const tick = (t, g) => { const s = new Shot(layers.groove); s.tone('sine', 1175, t, g * .3, .001, .035); s.noise('bandpass', 2900, 4, t, g, .001, .03); };
  const pluck = (t, m, g, d = .42) => {
    const s = new Shot(layers.bass), f = mtof(m);
    s.tone('triangle', f, t, g, .004, d); s.tone('sawtooth', f, t, g * .5, .003, d * .7, { lp: 1300, lpTo: 180, q: 2 });
    s.tone('sine', f * 2, t, g * .22, .002, d * .4); s.noise('bandpass', 900, 1.5, t, g * .12, .001, .02);
  };
  const box = (t, m, g, det = 0) => {
    const s = new Shot(layers.box, { pan: (m - 77) / 22 }), f = mtof(m) * Math.pow(2, det / 1200);
    s.tone('sine', f, t, g, .002, 1.5); s.tone('sine', f * 3.01, t, g * .22, .001, .35); s.tone('sine', f * 6.2, t, g * .08, .001, .09);
  };
  const toll = (t, m, g, out = layers.bell) => {
    const s = new Shot(out, { pan: -.35, verbSend: .3 }), f = mtof(m);
    [[.5, .5, 5], [1, .6, 3.6], [1.19, .42, 2.8], [1.5, .22, 2], [2, .45, 1.7], [2.67, .16, 1], [3.02, .13, .8], [4.1, .07, .4]]
      .forEach(([r, a, d], i) => s.tone('sine', f * r * (1 + (i % 2 ? .0012 : 0)), t, g * a * .5, .005, d));
  };

  // ---------- sequencer ----------
  function playStep(n) {
    const bar = Math.floor(n / 16), s = n % 16, beat = s >> 2, sub = s & 3, ch = chordAt(bar);
    const t = at(transport.beatToTime((n >> 2) + SWING[sub]));
    const b16 = .25 * 60 / transport.bpmAt(n / 4), hum = () => .92 + Math.random() * .16;
    q += (qTarget - q) * .12;

    if (s === 0) {
      const v = (scene === 'listen' ? MINOR[0] : ch).pad;
      padOsc.forEach(p => p.o.frequency.setTargetAtTime(mtof(v[p.i]), t, .09));
      const fin = [50, 57, 62, 63];        // finale: a semitone rubbing at the top of an open fifth
      choirOsc.forEach(p => p.o.frequency.setTargetAtTime(mtof((scene === 'finale' ? fin[p.i] - (bar % 2 && p.i === 3 ? 2 : 0) : v[p.i]) + 12), t, .25));
    }
    if (unrest > .3 && scene !== 'finale' && beat % 2 === 0 && (sub === 0 || sub === 1)) heart(t, (unrest - .2) * (sub ? .32 : .5));

    if (scene === 'walk') {
      // nod: 1, the "a" of 2, the "and" of 3
      if (s === 0) kick(t, .85); if (s === 8) kick(t, .62 + q * .1);
      if (s === 7 && q > .3) kick(t, .28 + q * .25); if (s === 10 && q > .6) kick(t, .5);
      if (s === 15 && q > .8 && bar % 2) kick(t, .3);
      if ((s === 4 || s === 12)) stone(t, .2 + q * .5);
      if (s === 14 && q > .75 && bar % 4 === 3) stone(t, .22);
      const pan = beat % 2 ? .4 : -.4;
      if (sub === 0) gravel(t, .26 * hum(), pan, 2700, .1);
      else if (sub === 2) gravel(t, (.09 + q * .13) * hum(), pan * .5);
      else if (q > .4) gravel(t, (sub === 3 ? .16 : .08) * q * hum(), -pan * .5, 4300, .045);
      if (s === 0) pluck(t, ch.root, .7); if (s === 6) pluck(t, ch.fifth, .5, .28);
      if (s === 3 && q > .55) pluck(t, ch.root + 12, .28, .15);
      if (s === 8 && q > .25) pluck(t, ch.root, .45, .25);
      if (s === 11) pluck(t, ch.root + 12, .3 + q * .2, .22);
      if (s === 14 && q > .45) { const nx = chordAt(bar + 1).root; pluck(t, nx + (nx > ch.root ? -1 : 2), .4, .18); }
      if (bar % 8 >= 4 || q > .82) ch.box.forEach(([p, m], i) => { if (p === s && (i < 2 || q > .5)) box(t, m, .2); });
      if (s === 0 && bar % 8 === 0) toll(t, 50, .5);
    } else if (scene === 'listen') {
      if (s === 0) kick(t, .8); else if (sub === 0) kick(t, .3);
    } else if (scene === 'dig' || scene === 'boss') {
      if (scene === 'boss') {                                // the last dig drives: off-beat kicks and an eighth-note bass
        if (s === 6 || s === 14) kick(t, .5); if (s === 4 || s === 12) stone(t, .5);
        if (sub === 2) pluck(t, ch.root + (s === 14 ? 7 : 12), .3, .14); if (s === 0 && bar % 4 === 0) toll(t, 50, .6);
      }
      if (sub === 0) { kick(t, beat === 0 ? .85 : .55); tick(t, beat === 0 ? .5 : .32); pluck(t, beat === 0 ? ch.root : ch.root + (beat === 2 ? 12 : 0), beat === 0 ? .6 : .32, .2); }
      else if (sub === 2) gravel(t, .09, beat % 2 ? .3 : -.3, 4200, .04);
    } else if (scene === 'title') {
      if (bar % 2 === 0 || bar % 8 === 7) ch.box.forEach(([p, m]) => { if (p === s) box(t, m, .22); });
      if (s === 0 && bar % 4 === 0) toll(t, 50, .6);
    } else if (scene === 'reveal') {
      ch.box.forEach(([p, m], i) => { if (p === s) { box(t, m, .22); if (i === 2) box(t + b16 * 2, m + 12, .09); } });
      if (s === 0) pluck(t, ch.root, .5, 1.1);
    } else if (scene === 'finale') {
      // heartbeat that drags a little further behind every other bar; music box running down
      if (s === 0 || s === 2) kick(t + (bar % 2) * .03, s ? .4 : .65);
      if (bar % 2) MINOR[0].box.forEach(([p, m], i) => { if (p === s) box(t + i * .05, m - (i === 2 ? 1 : 0), .2, -18 - i * 22); });
      if (s === 0 && bar % 4 === 0) toll(t, 51, .6);
    } else if (scene === 'dawn') {
      ch.box.forEach(([p, m]) => { if (p === s) box(t, m, .24); });
      if (s === 0) { pluck(t, ch.root, .6, 1.2); kick(t, .5); if (bar % 2 === 0) toll(t, bar % 4 ? 57 : 62, .4); }
      if (s === 8) pluck(t, ch.fifth, .4, .9);
      if (sub === 2) gravel(t, .15, 0, 5000, .06);
    }
  }

  function tickScheduler() {
    if (ctx.state !== 'running') return;
    const t = now(), hidden = typeof document !== 'undefined' && document.hidden, horizon = t + (hidden ? 1.3 : .18);
    const cur = Math.ceil(transport.timeToBeat(t - .03) * 4);
    if (step < cur) step = Math.max(0, cur);                 // throttled: drop what we missed, never burst
    let guard = 0;
    while (guard++ < 32 && transport.beatToTime(step / 4) < horizon) {
      try { playStep(step); } catch (e) { console.warn('audio step', e); }
      step++;
    }
    const bpm = transport.bpmAt(transport.timeToBeat(t));
    if (bpm !== lastBpm) { lastBpm = bpm; delay.delayTime.setTargetAtTime(clamp(.75 * 60 / bpm, .05, 1.9), t, .1); }
  }

  function duckMusic(t, depth) {
    duck.gain.setTargetAtTime(1 - depth, Math.max(now(), t - .01), .012);
    duck.gain.setTargetAtTime(1, t + .13, .16);
  }

  // ---------- the metals ----------
  function note(metal, voice = 0, time, opts) {
    if (metal === 'moon') { const g = opts?.gain ?? 1; note('silver', voice, time, { ...opts, gain: g * .75 }); note('gold', voice, time, { ...opts, gain: g * .7 }); return; }
    const { gain = 1, player = false } = opts || {}, hi = voice ? 1 : 0;
    const pan = opts && Number.isFinite(opts.pan) ? opts.pan : (hi ? .22 : -.22);
    const t = at(time), k = player ? .6 : 1;                 // player: closer, drier, shorter
    const s = new Shot(voices, { pan, gain: clamp(gain, 0, 2) * (player ? 1.08 : 1) * (metal === 'iron' ? 1.3 : 1), verbSend: player ? .1 : .42, echo: player || metal === 'iron' ? 0 : .2, important: true });
    if (s.dead) return;
    const f = hi ? 440 : 293.66;                             // D4 / A4
    if (metal !== 'ghost') duckMusic(t, player ? .42 : .34);
    if (player && metal !== 'ghost') s.noise('bandpass', 1600, 1, t, .1, .001, .018);
    switch (metal) {
      case 'silver': {
        const F = f * 2, o = s.tone('sine', F, t, .36, .0015, 1.7 * k); s.fm(o, 3.51, 2.1, F, t, .5 * k);
        s.tone('sine', F * 1.002, t, .13, .002, 2.1 * k); s.tone('sine', F * 2.76, t, .13, .001, .8 * k); s.tone('sine', F * 5.4, t, .06, .001, .25);
        s.noise('highpass', 7000, .7, t, .09, .001, .02); break;
      }
      case 'iron': {
        [[1, .3, .3], [1.47, .2, .2], [2.09, .22, .16], [2.56, .16, .12], [3.39, .12, .09], [4.63, .1, .06]]
          .forEach(([r, a, d]) => s.tone(r === 1 ? 'triangle' : 'square', f * r, t, a * (r === 1 ? 1.2 : .5), .001, d * (player ? .8 : 1)));
        s.noise('bandpass', hi ? 3000 : 2000, 1.6, t, .5, .001, .055);
        s.noise('bandpass', 4200, 5, t + .037, .22, .001, .04); s.tone('square', f * 3.1, t + .037, .05, .001, .05);
        if (!player) s.noise('bandpass', 3500, 6, t + .071, .13, .001, .04); break;
      }
      case 'gold': {
        s.tone('sine', f, t, .34, .022, 2.6 * k); s.tone('sine', f + 2.4, t, .26, .022, 2.6 * k);
        s.tone('sine', f * 2.71, t, .12, .014, 1.5 * k); s.tone('sine', f * 2.71 + 3.7, t, .1, .014, 1.5 * k);
        s.tone('sine', f * 5.05, t, .045, .008, .6 * k); s.tone('triangle', f * 2, t, .06, .02, 1 * k);
        s.tone('sine', f * 1.5, t, .1, .001, .035); s.noise('lowpass', 1100, .6, t, .2, .001, .025); break;
      }
      case 'bronze': {
        s.tone('sine', f / 2, t, .36, .004, 1.7 * k);
        [[1, .34, 1.2], [1.2, .15, .8], [1.5, .12, .7], [2, .28, .8], [2.52, .11, .4], [3.01, .12, .32], [4.17, .08, .18]].forEach(([r, a, d]) => s.tone('sine', f * r, t, a, .0015, d * k));
        s.tone('triangle', f * 2, t, .16, .001, .07); s.noise('bandpass', 3300, 2, t, .16, .001, .025); break;
      }
      case 'bone': {
        s.tone('sine', f, t, .55, .0015, .42 * (player ? .8 : 1)); s.tone('triangle', f * 1.004, t, .16, .002, .22);
        s.tone('sine', f * 3.93, t, .17, .001, .09); s.tone('sine', f * 9.1, t, .06, .001, .025);
        s.noise('bandpass', 1000, 1.2, t, .3, .001, .02);
        s.noise('bandpass', f * 2, 9, t + .02, .55, .07, .4 * k); s.noise('bandpass', f * 4, 7, t + .03, .22, .08, .3 * k); break;
      }
      case 'ghost': {
        const a = Math.min(.36, t - now()), a0 = Math.max(.008, a), t0 = t - a, F = f * (hi ? .972 : 1.031);
        const swell = (src, peak, to) => {
          const g = s.keep(gainNode(0, to)); g.gain.setValueAtTime(EPS, t0);
          g.gain.exponentialRampToValueAtTime(peak, t0 + a0); g.gain.exponentialRampToValueAtTime(EPS, t0 + a0 + .13);
          src.connect(g); s.run(src, t0, t0 + a0 + .15);
        };
        [[F * 2, 8, 1.2], [1500, 5, .65], [3300, 4, .45]].forEach(([c, Q, p]) => {
          const n = ctx.createBufferSource(); n.buffer = noiseBuf; n.loop = true; swell(n, p, s.keep(filter('bandpass', c, Q, s.in)));
        });
        for (const [d, p] of [[-14, .2], [17, .2]]) {
          const o = ctx.createOscillator(); o.type = 'triangle'; o.detune.value = d;
          o.frequency.setValueAtTime(F * .93, t0); o.frequency.exponentialRampToValueAtTime(F, t0 + a0); swell(o, p * 1.4, s.in);
        }
        break;
      }
      default: s.tone('triangle', f, t, .35, .002, .5);
    }
  }

  function sweep(dir = 1, quality = 'good', time) {
    const t = at(time), d = dir < 0 ? -1 : 1, miss = quality === 'miss', perf = quality === 'perfect';
    const s = new Shot(sfxBus, { gain: miss ? .7 : 1, important: true }); if (s.dead) return;
    s.pan.pan.setValueAtTime(-d * .45, t); s.pan.pan.linearRampToValueAtTime(d * .75, t + .2);
    s.noise('bandpass', miss ? 420 : 650, 1.3, t, miss ? .3 : .42, .05, .2, { to: miss ? 260 : 1900 });
    if (miss) { s.tone('sawtooth', 104, t, .16, .004, .16, { to: 82, lp: 500 }); s.tone('sine', 111, t, .2, .004, .18, { to: 78 }); return; }
    // the coil sings a chord tone, so good sweeping literally plays along
    const ch = chordAt(Math.floor(transport.timeToBeat(t) / 4 + .02)), f = mtof((d < 0 ? ch.root : ch.fifth) + (ch.root > 40 && d < 0 ? 12 : 24));
    s.tone('triangle', f, t, perf ? .26 : .15, .004, perf ? .3 : .16); s.tone('sine', f * 2.005, t, perf ? .13 : .04, .003, .2);
    s.tone('sine', 98, t, .22, .012, .18);
    if (perf) { s.tone('sine', f * 4, t, .07, .002, .4); s.noise('highpass', 6000, .7, t, .07, .001, .03); }
  }

  function strike(voice = 0, quality = 'good', time) {
    const t = at(time), hi = voice ? 1 : 0;
    const s = new Shot(sfxBus, { pan: hi ? .25 : -.25, important: true }); if (s.dead) return;
    if (quality === 'miss' || quality === 'wrong') {
      s.noise('bandpass', 900, 3, t, .5, .012, .2, { to: 380 }); s.tone('sawtooth', 139, t, .16, .006, .2, { to: 98, lp: 900 });
      s.tone('sawtooth', 147.5, t, .16, .006, .2, { to: 104, lp: 900 }); return;
    }
    const p = quality === 'perfect' ? 1 : .7;
    s.tone('sine', hi ? 165 : 120, t, .55 * p, .002, .14, { to: hi ? 70 : 48, glide: .07 });
    s.noise('lowpass', hi ? 1500 : 900, .7, t, .5 * p, .001, .07);
    for (let i = 1; i < 4; i++) s.noise('bandpass', 1800 + Math.random() * 2200, 2, t + .03 + i * .024 + Math.random() * .012, .1 * p, .002, .04);   // crumbs of earth
    if (p === 1) s.tone('sine', hi ? 2637 : 2093, t, .05, .001, .12);
  }

  function setSignal(metal, strength = 0, pan = 0) {
    if (!built) return;
    const t = now(), v = metal ? clamp(strength, 0, 1) : 0, f = METAL_F[metal] || 220;
    signal.out.gain.setTargetAtTime(v ? .02 + v * .09 : 0, t, .12);
    if (metal) { signal.a.frequency.setTargetAtTime(f * (.94 + v * .06), t, .1); signal.b.frequency.setTargetAtTime(f * (.94 + v * .06), t, .1); }
    signal.lfo.frequency.setTargetAtTime(2.2 + v * 8, t, .1); signal.sf.frequency.setTargetAtTime(500 + v * 1700, t, .1);
    signal.pan.pan.setTargetAtTime(clamp(pan, -1, 1), t, .08);
  }

  // ---------- one-shots ----------
  const chime = (s, t, ms, gap, g, d = .9) => ms.forEach((m, i) => { const f = mtof(m); s.tone('sine', f, t + i * gap, g, .003, d); s.tone('sine', f * 2.76, t + i * gap, g * .25, .001, d * .3); });
  const SFX = {
    uiMove: (s, t) => { s.tone('sine', 880, t, .16, .002, .07); s.noise('bandpass', 2400, 3, t, .12, .001, .02); },
    uiConfirm: (s, t) => chime(s, t, [62, 69, 74], .07, .24, .8),
    digOpen: (s, t) => { s.tone('sine', 92, t, .7, .004, .5, { to: 34 }); s.noise('lowpass', 700, .8, t, .7, .02, .55, { to: 140 }); for (let i = 0; i < 7; i++) s.noise('bandpass', 1200 + Math.random() * 2400, 2, t + .1 + i * .06 + Math.random() * .03, .13, .002, .05); },
    reveal: (s, t) => { s.noise('bandpass', 700, 1.2, t, .22, .4, .5, { to: 5200 }); chime(s, t + .06, [62, 69, 74, 77, 81, 86], .075, .2, 1.8); s.tone('triangle', 73.4, t, .4, .02, 1.6); },
    ruined: (s, t) => { [146.8, 155.6, 207.6].forEach(f => s.tone('sawtooth', f, t, .15, .006, .9, { to: f * .7, lp: 1100, lpTo: 200 })); s.noise('lowpass', 900, 1, t, .5, .002, .35, { to: 160 }); },
    unrest: (s, t) => { s.noise('bandpass', 260, 5, t, .75, .5, .8, { to: 620 }); s.tone('sine', 55, t, .45, .3, 1, { to: 41 }); [311, 329].forEach(f => s.tone('sine', f, t, .07, .45, .8, { to: f * .94 })); },
    step: (s, t) => { s.tone('sine', 82, t, .22, .003, .09, { to: 50 }); for (let i = 0; i < 5; i++) s.noise('bandpass', 1500 + Math.random() * 2600, 1.6, t + i * .017 + Math.random() * .01, .15, .002, .045); },
    bell: (s, t) => toll(t, 50, .9, sfxBus),
    breath: (s, t) => { [[540, 5, .6], [1250, 6, .38], [2700, 5, .2]].forEach(([f, Q, g]) => { s.noise('bandpass', f, Q, t, g, .5, .35, { to: f * 1.15 }); s.noise('bandpass', f * .9, Q, t + 1, g * .8, .18, 1, { to: f * .7 }); }); },
    heartbeat: (s, t) => { s.tone('sine', 76, t, .8, .008, .2, { to: 40, glide: .1 }); s.tone('sine', 68, t + .19, .55, .008, .24, { to: 36, glide: .1 }); },
    silence: (s, t) => { s.noise('bandpass', 2600, 1, t, .4, .02, .5, { to: 120 }); s.tone('sine', 220, t, .3, .01, .5, { to: 30 }); },
    goodRound: (s, t) => chime(s, t, [74, 81, 86], .06, .19, .9),
    badRound: (s, t) => { s.tone('triangle', 146.8, t, .34, .004, .35); s.tone('triangle', 138.6, t + .13, .34, .004, .55, { to: 130 }); s.noise('lowpass', 400, .7, t, .3, .002, .15); },
  };
  function sfx(name, time) {
    if (!Object.prototype.hasOwnProperty.call(SFX, name)) return;
    const s = new Shot(sfxBus, { verbSend: name === 'step' || name === 'uiMove' ? .04 : .28, important: true });
    if (s.dead) return;
    SFX[name](s, at(time));
    if (!s.pending) s.nodes.forEach(n => n.disconnect());
  }

  const api = {
    ctx, transport, master,
    start() {
      const p = ctx.resume().catch(() => {});
      if (running) return p;
      running = true; buildBeds(); transport.start(now() + .3); step = 0;
      applyScene(1.2); applyUnrest(); timer = setInterval(tickScheduler, 25); tickScheduler();
      return p;
    },
    setScene(name) { if (!Object.prototype.hasOwnProperty.call(SCENES, name) || name === scene) return; scene = name; if (running) applyScene(name === 'dawn' ? 1 : .35); },
    setUnrest(u) { const v = clamp(u, 0, 1); if (Math.abs(v - unrest) < .001) return; unrest = v; applyUnrest(); },
    setSweepQuality(v) { qTarget = clamp(v, 0, 1); },
    note, sweep, strike, setSignal, sfx,
    mute(ms = 1000) {
      const t = now(), g = hush.gain; g.cancelScheduledValues(t); g.setValueAtTime(g.value, t);
      g.setTargetAtTime(.004, t, .035); g.setTargetAtTime(1, t + Math.max(.05, clamp(ms, 0, 60000) / 1000), .3);
    },
    setMuted(b) { userMute.gain.setTargetAtTime(b ? 0 : 1, now(), .03); },
    get live() { return live; }, get scene() { return scene; },
    dispose() { clearInterval(timer); ctx.close(); },
  };
  return api;
}
