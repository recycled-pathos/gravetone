import { createAudio } from './audio.js';
import { createWorld } from './world.js';
import { createUI } from './ui.js';
import { METALS, SITES, ORDER, CLIENT, INTRO } from './content.js';

const Q = new URLSearchParams(location.search);
const AUTO = Q.get('auto');                    // ?auto=1 plays itself (demo and tests), ?auto=bad plays badly
const FIRST_SITE = Math.max(0, +(Q.get('site') || 0));
const QUICK = Q.has('again') || Q.has('site');

const PERFECT = 0.06, GOOD = 0.13, REACH = 0.17; // seconds
const TAKEN = Symbol('taken');
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const sleep = ms => new Promise(r => setTimeout(r, ms));

const ui = createUI(document.getElementById('ui'));
const audio = createAudio();
const T = audio.transport;
let world;

const S = {
  phase: 'load', beat: 0, unrest: 0, unrestShown: 0, metal: null, signal: 0, notes: [], barStart: 0, dial: 'hidden',
  parity: 0, judged: -1, progress: 0, target: 0, sweepQ: 0, combo: 0, maxCombo: 0, walkFrom: 0,
  stats: { perfect: 0, good: 0, miss: 0, wrong: 0 }, finds: [], keen: 0, ironDug: 0, played: [], swings: 0, passed: 0,
};

// ---------- time ----------
// The audio clock advances in blocks; follow it with the smooth performance clock instead of reading it raw.
let clockOff = null, cal = clamp(+(safeGet('gt_cal') || 0), -0.09, 0.09);
function safeGet(k) { try { return localStorage.getItem(k); } catch { return null; } }
function safeSet(k, v) { try { localStorage.setItem(k, v); } catch { /* storage blocked */ } }
function ctxTimeAt(perfMs) { return perfMs / 1000 + (clockOff ?? audio.ctx.currentTime - performance.now() / 1000); }
function syncClock() {
  const raw = audio.ctx.currentTime - performance.now() / 1000;
  if (clockOff === null || Math.abs(raw - clockOff) > 0.05) clockOff = raw; else clockOff += (raw - clockOff) * 0.04;
}
const latency = () => { const l = audio.ctx.outputLatency || audio.ctx.baseLatency || 0; return (l > 0 && l < 0.4 ? l : 0) + 0.014; }; // 14 ms: look-ahead of the master compressor
const heardBeat = (perfMs = performance.now()) => T.timeToBeat(ctxTimeAt(perfMs) - latency());
const secs = beats => beats * 60 / T.bpmAt(S.beat);
const nextBar = (lead = 1) => Math.ceil((S.beat + lead) / 4) * 4;

// ---------- coroutine helpers, resolved from the frame loop ----------
let waits = [], cues = [];
const until = fn => new Promise((res, rej) => waits.push({ fn, res, rej }));
const untilBeat = b => until(() => S.beat >= b);
const at = (beat, fn) => cues.push({ beat, fn });
let keyWait = null;
const spaceKey = () => new Promise(r => { keyWait = r; });

function addUnrest(d) {
  const was = S.unrest; S.unrest = clamp(S.unrest + d, 0, 1);
  if (Math.floor(was * 4) < Math.floor(S.unrest * 4)) { audio.sfx('unrest'); world.flash('#c8402f', 0.35); }
}
function setCombo(n) { S.combo = n; S.maxCombo = Math.max(S.maxCombo, n); ui.setCombo(n); }

// ---------- scheduling a bar of the metal's song ----------
function singBar(bar, notes, metal, { gain = 1, visual = true, pan = 0, tint = metal } = {}) {
  for (const n of notes) {
    const b = bar + n.pos * 4;
    audio.note(n.ghost ? 'ghost' : metal, n.voice, T.beatToTime(b), { gain, pan: pan + (n.voice ? 0.25 : -0.25) });
    at(b, () => { if (n.state === 'hidden') n.state = 'heard'; if (visual) world.callNote(n.voice, tint, !!n.ghost); });
  }
}
const fresh = (notes, state = 'hidden') => notes.map(n => ({ ...n, state }));

// ---------- input ----------
const KEYS = { ArrowLeft: 0, KeyA: 0, KeyF: 0, ArrowRight: 1, KeyD: 1, KeyJ: 1, Space: 2, Enter: 2, ArrowUp: 3, KeyW: 3 };
let paused = false, started = false;
addEventListener('keydown', e => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.code in KEYS) e.preventDefault();
  if (e.repeat) return;
  if ((e.code === 'Escape' || e.code === 'KeyP') && started) return togglePause();
  if (e.code === 'KeyM') { S.muted = !S.muted; audio.setMuted(S.muted); return; }
  if (paused) { if (e.code === 'Space') togglePause(); return; }
  if (e.code in KEYS) press(KEYS[e.code], e.timeStamp || performance.now());
});
async function togglePause() {
  paused = !paused;
  if (paused) { S.pausePrompt = S.prompt; await audio.ctx.suspend(); ui.prompt('Paused. <k>SPACE</k> to go on'); }
  else { await audio.ctx.resume(); clockOff = null; ui.prompt(S.pausePrompt || null); }
}
document.addEventListener('visibilitychange', () => { if (document.hidden && started && !paused) togglePause(); });
function prompt(h) { S.prompt = h; ui.prompt(h); }
function note(h, ms = 3200) { prompt(h); setTimeout(() => { if (S.prompt === h) prompt(null); }, ms); } // a line that clears itself

function press(k, perfMs) {
  if (keyWait && k === 2) { const r = keyWait; keyWait = null; r(); return; }
  if (!started) return;
  const b = heardBeat(perfMs) - cal * T.bpmAt(S.beat) / 60;
  if (S.phase === 'sweep' && k < 2) return pressSweep(k ? 1 : -1, b);
  if (S.phase === 'listen') return pressListen(k, b);
  if (S.phase === 'answer' && k < 2) return pressAnswer(k, b);
  if (S.phase === 'free' && k < 2) return pressFree(k, b);
  if (S.phase === 'hush') { S.broke = true; if (k < 2) audio.note('bone', k, audio.ctx.currentTime, { player: true }); }
}

const sideOf = n => ((n + S.parity) % 2 === 0 ? -1 : 1);
const qualityOf = s => { const a = Math.abs(s); return a <= PERFECT ? 'perfect' : a <= GOOD ? 'good' : 'miss'; };

const errs = [];
function pressSweep(dir, b) {
  const n = Math.round(b);
  if (n <= S.judged) return;
  if (S.combo === 0 && sideOf(n) !== dir) S.parity ^= 1;           // lead with whichever foot you like
  const err = secs(b - n);
  if (Math.abs(err) < 0.2) {                                       // quiet calibration while walking
    errs.push(err); if (errs.length > 14) errs.shift();
    if (errs.length >= 6) { const m = [...errs].sort((x, y) => x - y)[errs.length >> 1]; const d = clamp(m * 0.25, -0.012, 0.012); cal = clamp(cal + d, -0.09, 0.09); for (let i = 0; i < errs.length; i++) errs[i] -= d; safeSet('gt_cal', cal); }
  }
  const q = sideOf(n) === dir ? qualityOf(err) : 'miss';
  S.judged = n;
  audio.sweep(dir, q, audio.ctx.currentTime); world.sweep(dir, q);
  S.stats[q]++;
  if (q === 'miss') { setCombo(0); S.sweepQ *= 0.6; ui.judge('miss', Math.sign(err)); }
  else {
    S.progress++; setCombo(S.combo + 1); S.sweepQ = Math.min(1, S.sweepQ + (q === 'perfect' ? 0.16 : 0.09));
    world.step(q); audio.sfx('step', T.beatToTime(n + 0.5)); ui.judge(q, q === 'good' ? Math.sign(err) : 0);
  }
  audio.setSweepQuality(S.sweepQ);
}
const choice = (line, nudge) => `<em>${line}</em><br><span class="choice${nudge ? ' nudge' : ''}"><span><k>SPACE</k> Dig here</span><span><k>↑</k> Walk on</span></span>`;
function pressListen(k, b) {
  if (S.decision) return;
  if (k === 2) { S.decision = 'dig'; audio.sfx('uiConfirm'); return; }
  if (k === 3) { S.decision = 'leave'; audio.sfx('uiMove'); return; }
  world.sweep(k ? 1 : -1, 'good');                                 // swinging here only moves the coil: walking momentum must never make the choice
  if (++S.swings === 3) prompt(choice('You have stopped. Dig, or leave it?', true));
}
function pressAnswer(k, b) {
  const rel = n => secs(b - (S.barStart + n.pos * 4));
  let best = null;
  for (const n of S.notes) if (!n.done && !n.ghost && Math.abs(rel(n)) < REACH && (!best || Math.abs(rel(n)) < Math.abs(rel(best)))) best = n;
  const now = audio.ctx.currentTime;
  if (best && best.voice === k) {
    const e = rel(best); let q = qualityOf(e); if (q === 'miss') q = 'good';
    best.done = true; best.state = q; S.stats[q]++; setCombo(S.combo + 1);
    audio.note(S.metal, k, now, { player: true }); audio.strike(k, q, now); world.strike(k, q); ui.judge(q, q === 'good' ? Math.sign(e) : 0);
    return;
  }
  const ghost = S.notes.find(n => n.ghost && !n.done && Math.abs(rel(n)) < REACH);
  if (best) { best.done = true; best.state = 'wrong'; }
  if (ghost && !best) { ghost.done = true; ghost.state = 'wrong'; audio.sfx('breath'); addUnrest(0.06); }
  S.stats.wrong++; setCombo(0); addUnrest(0.02); audio.strike(k, 'miss', now); world.strike(k, 'miss'); ui.judge('wrong', 0);
}
function pressFree(k, b) {
  const slot = Math.round((b - S.barStart) * 4);
  if (slot < 0 || slot > 15 || S.played.some(n => n.pos * 16 === slot)) return;
  const n = { pos: slot / 16, voice: k, state: 'good' }; S.played.push(n); S.notes.push(n);
  audio.note('bone', k, audio.ctx.currentTime, { player: true }); world.strike(k, 'good');
}

// ---------- phases ----------
async function walk(site, first, line) {
  audio.setScene('walk'); world.setMode('walk'); S.dial = 'sweep'; S.metal = null; ui.setRound(null);
  if (S.beat > 8) T.setBpmAt(nextBar(4), site.bpm);
  S.progress = 0; S.target = site.steps + (first ? 4 : 0); S.judged = Math.floor(S.beat) + 1; S.phase = 'sweep'; S.walkFrom = S.beat;
  if (first) prompt('Swing on the beat: <k>←</k> then <k>→</k>. Good swings carry you forward.');
  let bled = 0, bar = nextBar(1), placed = false;
  while (S.progress < S.target && S.beat - S.walkFrom < 96) {
    await until(() => S.beat >= bar - 0.6 || S.progress >= S.target || (!placed && S.target - S.progress <= 5));
    const left = S.target - S.progress;
    if (first && S.progress >= 4 && !placed && S.prompt) prompt(null);
    if (!first && !S.progress && S.beat - S.walkFrom > 5 && !S.prompt) note('Walk on the beat: <k>←</k> <k>→</k>', 5000);
    if (left <= 5 && !placed) { placed = true; note(line || 'Something underfoot. Nearly there.', 4000); world.beginSite(site.metal, site.kind || 'grave', Math.max(0, left)); }
    if (left <= 5 && S.beat >= bar - 0.6) { bled++; audio.setSignal(site.metal, 0.25 * bled, 0); singBar(bar, METALS[site.metal].motif, site.metal, { gain: 0.22 * Math.min(2, bled), visual: false }); }
    if (S.beat >= bar - 0.6) bar += 4;
  }
  if (!placed) world.beginSite(site.metal, site.kind || 'grave', 0);
  prompt(null); S.phase = 'idle';
}

async function listen(site, first) {
  audio.setScene('listen'); world.setMode('listen'); S.metal = site.metal; S.signal = 0.7; world.setSignal('unknown', 0.8); audio.setSignal(site.metal, 0.7, 0);
  S.dial = 'listen'; S.decision = null; S.swings = 0; S.notes = []; ui.setBook(book());
  // arrival: a bell, a flare from the coil, and the music drops away
  audio.sfx('bell', T.beatToTime(Math.ceil(S.beat + 0.1))); world.flash('#6fe3c1', 0.3); world.sweep(1, 'perfect');
  let bar = nextBar(0.6), loops = 0; S.barStart = bar;
  prompt(choice(first ? 'Stop and listen. Silver limps, iron marches.' : site.metal === 'bone' ? 'Something is awake here.' : 'Something is buried here. What is it?'));
  S.phase = 'listen';
  while (!S.decision) {
    await until(() => S.beat >= bar - 0.5 || S.decision);
    if (S.decision) break;
    const notes = fresh(METALS[site.metal].motif); const shown = loops >= 2; const b = bar;
    singBar(b, notes, site.metal, { tint: 'unknown' }); // nothing on screen may name the metal
    at(b, () => { if (S.phase === 'listen') { S.barStart = b; S.notes = shown ? notes : []; } });
    loops++; bar += 4;
  }
  S.phase = 'idle'; S.notes = []; prompt(null); ui.setBook(null);
  const right = (S.decision === 'dig') === (site.metal !== 'iron');
  if (loops <= 2 && right && !first && site.metal !== 'bone') { S.keen++; ui.judge('perfect', 0); S.keenNow = true; }
  if (S.keenNow && S.decision === 'dig') note('A keen ear.', 1500); S.keenNow = false;
  world.setSignal(null, 0); audio.setSignal(null, 0, 0); S.signal = 0;
  return S.decision;
}

async function answerBar(bar, notes, { memory = false } = {}) {
  S.notes = notes; at(bar - 0.35, () => { S.phase = 'answer'; S.dial = 'answer'; S.barStart = bar; for (const n of notes) if (memory && !n.ghost) n.state = 'hidden'; });
  await untilBeat(bar + 0.01);
  let i = 0;
  while (S.beat < bar + 3.6) {
    await until(() => S.beat >= bar + 3.6 || notes.some(n => !n.done && !n.ghost && secs(S.beat - bar - n.pos * 4) > REACH));
    for (const n of notes) if (!n.done && !n.ghost && secs(S.beat - bar - n.pos * 4) > REACH) { n.done = true; n.state = 'miss'; S.stats.miss++; setCombo(0); addUnrest(0.015); ui.judge('miss', 0); }
    if (++i > 60) break;
  }
  for (const n of notes) if (!n.done && !n.ghost) { n.done = true; n.state = 'miss'; S.stats.miss++; setCombo(0); addUnrest(0.015); }
  S.phase = 'idle';
  if (S.unrest >= 1) throw TAKEN;
  const real = notes.filter(n => !n.ghost), slips = notes.filter(n => n.ghost && n.done).length;
  return clamp((real.reduce((a, n) => a + (n.state === 'perfect' ? 1 : n.state === 'good' ? 0.75 : 0), 0) - slips * 0.5) / real.length, 0, 1);
}

async function dig(site, idx) {
  audio.setScene('dig'); audio.sfx('digOpen'); world.setMode('dig');
  let bar = nextBar(1.5), sum = 0; const R = site.rounds; S.dial = 'call'; S.barStart = bar; // needle waits at the left for the first bar
  if (idx === 0) prompt('It sings, then you answer. <k>←</k> low &nbsp; <k>→</k> high');
  else if (site.ghosts && !S.ghostTaught) { S.ghostTaught = true; prompt('Not every note is the metal’s. Leave the red ones unanswered.'); }
  for (let r = 0; r < R.length; r++) {
    const notes = fresh(R[r]);
    await untilBeat(bar - 0.5);
    ui.setRound(r, R.length); S.phase = 'call'; S.dial = 'call'; S.notes = notes; S.barStart = bar;
    singBar(bar, notes, site.metal);
    const last = r === R.length - 1;
    if (last && site.memory) at(bar + 2, () => prompt('Last layer. From memory.'));
    const score = await answerBar(bar + 4, notes, { memory: last && site.memory });
    sum += score; world.setDig((r + 1) / R.length); audio.sfx(score > 0.6 ? 'goodRound' : 'badRound');
    if (score >= 0.95) addUnrest(-0.04);
    if (r === 0 || last) prompt(null);
    bar += 8;
  }
  ui.setRound(null); S.notes = []; S.dial = 'hidden';
  return sum / R.length;
}

const condition = a => a >= 0.92 ? ['Pristine', 1.5] : a >= 0.7 ? ['Sound', 1] : a >= 0.4 ? ['Worn', 0.6] : ['Ruined', 0.15];
async function reveal(site, acc) {
  const [cond, mult] = condition(acc), value = Math.round(site.value * mult);
  audio.setScene('reveal'); world.setMode('reveal'); world.reveal(site.item, site.metal); audio.sfx(mult < 0.3 ? 'ruined' : 'reveal');
  S.finds.push({ metal: site.metal, name: site.name, value, acc, cond });
  if (site.metal === 'iron') { S.ironDug++; addUnrest(0.2); audio.sfx('breath'); }
  ui.setOrder(order()); ui.setBook(null);
  ui.itemCard({ name: site.name, metal: site.metal, condition: cond, value: site.metal === 'iron' ? 'Nothing she would pay for' : `${value} guineas`, text: site.text });
  await sleep(700); prompt('<k>SPACE</k> to walk on'); await spaceKey();
  ui.itemCard(null); prompt(null); world.hideItem();
  if (S.unrest >= 1) throw TAKEN;           // the pit must still be there for that ending
  world.endSite();
}
const have = m => S.finds.filter(f => f.metal === m).length;
const order = () => ORDER.map(o => ({ ...o, have: Math.min(o.need, have(o.metal)) }));
const book = () => ['silver', 'iron', 'gold', 'bronze'].map(m => ({ metal: m, pattern: METALS[m].motif, note: METALS[m].note, known: m === 'silver' || m === 'iron' || have(m) > 0 }));

// The last grave: it learns your rhythm, then offers it back. The right answer is nothing.
async function finale() {
  const site = { metal: 'bone', kind: 'caller', bpm: 80, steps: 8 };
  await walk(site, false, 'This one is not on her list.'); audio.sfx('heartbeat'); world.finale(0);
  if (await listen(site, false) === 'leave') return 'walked';
  audio.setScene('finale'); world.setMode('finale'); audio.sfx('digOpen');
  let bar = nextBar(1.5);
  await untilBeat(bar - 0.5);
  const n0 = fresh(METALS.bone.motif); S.phase = 'call'; S.dial = 'call'; S.notes = n0; S.barStart = bar; singBar(bar, n0, 'bone');
  await answerBar(bar + 4, n0); world.setDig(0.6); world.finale(1); bar += 8;
  let tune = METALS.bone.motif;
  for (let i = 0; i < 2; i++) {
    prompt(i ? 'Again. Anything you like.' : 'It has stopped. It is waiting for you to play.');
    const b = bar; S.played = []; S.notes = [];
    at(b - 0.4, () => { S.phase = 'free'; S.dial = 'answer'; S.notes = []; S.barStart = b; });
    await untilBeat(b + 3.7); S.phase = 'idle'; prompt(null);
    if (S.played.length) tune = S.played.map(({ pos, voice }) => ({ pos, voice }));
    const echo = fresh(tune); S.dial = 'call'; S.notes = echo; S.barStart = b + 4; singBar(b + 4, echo, 'bone', { gain: 1.1 });
    await untilBeat(b + 7.6); world.setDig(1); bar += 8;
  }
  world.finale(2); audio.sfx('breath'); S.broke = false;
  for (let i = 0; i < 2; i++) {               // your own tune, twice, each time closer
    const b = bar, call = fresh(tune); S.phase = 'idle'; S.dial = 'call'; S.notes = call; S.barStart = b; singBar(b, call, 'bone', { gain: 1.2 });
    at(b + 3.9, () => { S.phase = 'hush'; S.dial = i ? 'silence' : 'answer'; S.barStart = b + 4; });
    await untilBeat(b + 3.9); if (i) { audio.mute(2700); world.finale(3); }
    await until(() => S.beat >= b + 8 || S.broke);
    if (S.broke) throw TAKEN;
    bar += 8;
  }
  S.phase = 'idle'; S.dial = 'hidden'; audio.sfx('silence');
  return 'dawn';
}

async function ending(kind) {
  S.phase = 'end'; S.dial = 'hidden'; S.notes = []; prompt(null); ui.setBook(null); ui.setRound(null); ui.itemCard(null); world.setSignal(null, 0); audio.setSignal(null, 0, 0);
  const st = S.stats, tot = st.perfect + st.good + st.miss + st.wrong || 1, acc = (st.perfect + st.good * 0.7) / tot;
  const got = order().reduce((a, o) => a + o.have, 0), need = 4, gold = S.finds.reduce((a, f) => a + f.value, 0) + S.keen * 2;
  let title, body, endingName;
  if (kind === 'taken') {
    world.setMode('taken'); audio.sfx('breath'); audio.sfx('bell'); await sleep(2600); await ui.fade(0.75, 900);
    title = 'Taken'; endingName = 'The ground kept you';
    body = S.broke ? 'You answered. It had only ever wanted someone to play with.' : 'Too much noise, too close to the sleepers. In the morning there is one more plot, and no name on it.';
  } else {
    S.unrest = 0; world.setMode('dawn'); audio.setScene('dawn'); audio.sfx('bell'); await sleep(1800);
    if (kind === 'dawn') {
      world.reveal('item_tooth', 'gold');
      ui.itemCard({ name: 'Jawbone, One Gold Tooth', metal: 'gold', condition: 'Freely given', value: 'Not for sale', text: 'It was on the grass when the fog lifted, smiling. You had not asked for it.' });
      await sleep(600); prompt('<k>SPACE</k>'); await spaceKey(); ui.itemCard(null); world.hideItem(); prompt(null);
      title = 'Dawn'; endingName = 'You let it finish alone';
    } else { title = 'Walked On'; endingName = 'You left the last one singing'; }
    ui.say(CLIENT, S.ironDug ? 'You brought up iron. I heard them from the house. We shall both sleep badly now.' : got === need ? 'All of it. And the iron still in the ground. You do listen.' : got ? 'Not everything I asked for. Still, more than the last one brought back.' : 'Empty hands. Perhaps that is the wiser trade.');
    await sleep(700); prompt('<k>SPACE</k>'); await spaceKey(); ui.say(null); prompt(null);
    body = kind === 'dawn' ? 'Two bars of nothing, played perfectly. The fog went out over the moor and took the tune with it.' : 'You can still hear it from the road. By the second mile it is playing your footsteps.';
  }
  const score = acc * 0.65 + got / need * 0.25 + (kind === 'dawn' ? 0.1 : 0) - S.ironDug * 0.05;
  const rank = kind === 'taken' ? 'D' : score >= 0.93 ? 'S' : score >= 0.82 ? 'A' : score >= 0.68 ? 'B' : 'C';
  const verdict = { title, body, ending: endingName, rank, rows: [['Order filled', `${got} of ${need}`], ['Paid', `${gold} guineas`], ['Timing', `${Math.round(acc * 100)}%`], ['Longest run', `${S.maxCombo}`], ['Keen ear', `${S.keen}`], ['Iron disturbed', `${S.ironDug}`]] };
  ui.results(verdict); window.__gt.result = verdict; ui.fade(0, 1200);
  await sleep(900); await spaceKey(); await ui.fade(1, 600);
  const u = new URL(location.href); u.searchParams.delete('site'); u.searchParams.set('again', '1'); location.href = u;
}

async function run() {
  ui.setLoading(0);
  world = await createWorld(document.getElementById('view'), p => ui.setLoading(p));
  addEventListener('resize', () => world.resize()); world.resize(); world.setMode('title');
  ui.setLoading(null); ui.showTitle(); S.phase = 'title'; requestAnimationFrame(frame);
  await spaceKey();
  await audio.start(); started = true; clockOff = null; audio.setScene('title'); audio.sfx('bell'); ui.hideTitle();
  await sleep(900);
  if (!QUICK) for (const line of INTRO) { ui.say(CLIENT, line); await sleep(350); prompt('<k>SPACE</k>'); await spaceKey(); audio.sfx('uiMove'); }
  ui.say(null); prompt(null); ui.setOrder(order());
  let kind;
  try {
    for (let i = FIRST_SITE; i < SITES.length; i++) {
      const site = SITES[i], first = i === FIRST_SITE && i === 0;
      await walk(site, first);
      if (await listen(site, first) === 'leave') {
        world.endSite(); note(site.metal === 'iron' ? 'You leave it where it lies. The ground settles.' : 'It rings a little longer behind you, then stops.');
        if (site.metal === 'iron') addUnrest(-0.05); else S.passed++;
        continue;
      }
      const acc = await dig(site, i); await untilBeat(S.beat + 0.5); await reveal(site, acc);
    }
    kind = await finale();
  } catch (e) { if (e !== TAKEN) throw e; kind = 'taken'; }
  await ending(kind);
}

// ---------- frame ----------
const dial = { mode: 'hidden', beatPhase: 0, nextDir: -1, barPhase: 0, notes: [], unrest: 0, metal: null, signal: 0 };
const ws = { beat: 0, beatPhase: 0, barPhase: 0, unrest: 0, time: 0 };
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, Math.max(0, (now - last) / 1000)); last = now;
  if (started && !paused) { syncClock(); S.beat = heardBeat(); } else if (!started) S.beat = now / 1000 * 1.1;
  if (started && !paused) {
    if (cues.length) { const due = cues.filter(c => c.beat <= S.beat); if (due.length) { cues = cues.filter(c => c.beat > S.beat); for (const c of due) if (S.beat - c.beat < 1.5) c.fn(); } }
    if (S.phase === 'sweep') {
      const n = Math.floor(S.beat - 0.35);
      if (n > S.judged) { S.judged = n; if (S.combo) { S.stats.miss++; setCombo(0); } S.sweepQ *= 0.7; audio.setSweepQuality(S.sweepQ); }
    }
    if (waits.length) { const w = waits; waits = []; for (const x of w) { let ok; try { ok = x.fn(); } catch (e) { x.rej(e); continue; } ok ? x.res() : waits.push(x); } }
    if (AUTO) bot(now);
  }
  S.unrestShown += (S.unrest - S.unrestShown) * Math.min(1, dt * 3); audio.setUnrest(S.unrestShown); ui.setUnrest(S.unrestShown);
  const f = S.beat - Math.floor(S.beat);
  ws.beat = S.beat; ws.beatPhase = f; ws.barPhase = (S.beat / 4) % 1; ws.unrest = S.unrestShown; ws.time = now / 1000;
  if (!paused) world.render(dt, ws);
  dial.mode = S.dial; dial.beatPhase = f; dial.nextDir = sideOf(Math.floor(S.beat) + 1); dial.barPhase = clamp((S.beat - S.barStart) / 4, 0, 1);
  dial.notes = S.notes; dial.unrest = S.unrestShown; dial.metal = S.phase === 'listen' ? null : S.metal; dial.signal = S.signal;
  ui.drawDial(dial);
}

// ---------- autoplayer ----------
let botBeat = -1, botWait = 0, botListen = 0;
function bot(now) {
  const bad = AUTO === 'bad', j = () => (bad ? (Math.random() - 0.5) * 0.5 : (Math.random() - 0.5) * 0.05);
  if (keyWait) { if (!botWait) botWait = now + 1500; else if (now > botWait + (window.__gt.result ? 15000 : 0)) { botWait = 0; press(2, now); } return; }
  if (S.phase === 'sweep') { const n = Math.round(S.beat); if (S.beat >= n && n > botBeat && n > S.judged) { botBeat = n; if (!bad || Math.random() < 0.7) pressSweep(sideOf(n), n + j()); } }
  else if (S.phase === 'listen') { if (!botListen) botListen = S.beat + 6; else if (S.beat > botListen) { botListen = 0; if ((S.metal === 'iron' && !bad) || (S.metal === 'bone' && AUTO === 'walk')) pressListen(3, S.beat); else pressListen(2, S.beat); } }
  else if (S.phase === 'answer') { for (const n of S.notes) if (!n.done && !n.bot && (!n.ghost || bad) && S.beat >= S.barStart + n.pos * 4) { n.bot = true; if (!bad || Math.random() < 0.6) pressAnswer(n.voice, S.barStart + n.pos * 4 + j()); } }
  else if (S.phase === 'hush' && bad && S.beat > S.barStart + 1) press(0, now);
  else if (S.phase === 'free') { const s = Math.round((S.beat - S.barStart) * 4); if ([0, 3, 6, 10, 12].includes(s)) pressFree(s % 2, S.barStart + s / 4); }
}
window.__gt = { S, T, audio, world: () => world, result: null, errors: [] };
run().catch(e => { console.error(e); window.__gt.errors.push(String(e)); ui.setLoading(null); prompt('Something went wrong. Reload to try again.'); });
