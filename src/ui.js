// GRAVETONE UI: DOM overlay plus one canvas gauge. Never handles keys.
const METAL = { silver: '#cfe3f2', iron: '#a8968a', gold: '#ffc65a', bronze: '#d9934c', bone: '#e8dfc8', moon: '#c4b2ff', ghost: '#c8402f' };
const SIGNAL = '#6fe3c1', AMBER = '#ffb45a', WRONG = '#ff5a44', BONE = '#e8dfc8';
const TAU = Math.PI * 2;
const num = (v, d = 0) => (Number.isFinite(+v) && v !== null ? +v : d);
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, num(v, a)));
const rgba = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const colour = (m) => METAL[m] || SIGNAL;

// ---------------------------------------------------------------- the gauge
// Drawn in a 620x190 space. Needle pivot is far below the case, which gives the shallow arc.
const W = 620, H = 190, CX = 310, CY = 450, SPAN = 36 * Math.PI / 180;
const R_TICK = 434, R_NUM = 412, R_HI = 389, R_LO = 350;
const pt = (r, a) => [CX + r * Math.sin(a), CY - r * Math.cos(a)];
const angleOf = (pos) => (clamp(pos) * 2 - 1) * SPAN;

function casePath(c, inset) {
  const R = 445 - inset, x = 297 - inset, yb = 188 - inset, r = Math.max(4, 16 - inset);
  const a = Math.asin(x / R), y = CY - R * Math.cos(a);
  c.beginPath();
  const [lx, ly] = pt(R, -a + 0.018);
  c.moveTo(CX - x, y + r); c.quadraticCurveTo(CX - x, y, lx, ly);
  c.arc(CX, CY, R, -Math.PI / 2 - a + 0.018, -Math.PI / 2 + a - 0.018);
  c.quadraticCurveTo(CX + x, y, CX + x, y + r);
  c.lineTo(CX + x, yb - r); c.quadraticCurveTo(CX + x, yb, CX + x - r, yb);
  c.lineTo(CX - x + r, yb); c.quadraticCurveTo(CX - x, yb, CX - x, yb - r);
  c.closePath();
}

// deterministic cracks spreading from two impact points
const CRACKS = (() => {
  let s = 77; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const out = [];
  const grow = (x, y, a, len, at) => {
    const p = [[x, y]];
    for (let i = 0; i < len; i++) {
      a += (rnd() - 0.5) * 0.85; const d = 9 + rnd() * 15;
      x += Math.cos(a) * d; y += Math.sin(a) * d; p.push([x, y]);
      if (i > 1 && rnd() < 0.28 && len > 4) grow(x, y, a + (rnd() < 0.5 ? 1 : -1) * 0.9, len - i - 1, at + 0.12);
    }
    out.push({ p, at });
  };
  for (let i = 0; i < 6; i++) grow(520, 74, i * 1.05 + 0.4, 8, 0.1 + i * 0.11);
  for (let i = 0; i < 5; i++) grow(150, 128, i * 1.25 + 0.2, 8, 0.42 + i * 0.1);
  return out;
})();

function createDial(canvas, reduced) {
  const g = canvas.getContext('2d');
  const base = document.createElement('canvas');
  let k = 1, alpha = 0, last = 0, mode = 'hidden', modeT = 0, frameCol = SIGNAL, lastD = null;
  const recs = [], trail = [], glows = new Map();

  function glow(hex) {
    let s = glows.get(hex);
    if (!s) {
      s = document.createElement('canvas'); s.width = s.height = 96;
      const c = s.getContext('2d'), r = c.createRadialGradient(48, 48, 0, 48, 48, 48);
      r.addColorStop(0, rgba(hex, 0.9)); r.addColorStop(0.28, rgba(hex, 0.38)); r.addColorStop(1, rgba(hex, 0));
      c.fillStyle = r; c.fillRect(0, 0, 96, 96); glows.set(hex, s);
    }
    return s;
  }
  function halo(hex, x, y, r, a) {
    if (a <= 0.004) return;
    const old = g.globalAlpha, op = g.globalCompositeOperation;
    g.globalAlpha = old * Math.min(1, a); g.globalCompositeOperation = 'lighter';
    g.drawImage(glow(hex), x - r, y - r, r * 2, r * 2);
    g.globalAlpha = old; g.globalCompositeOperation = op;
  }

  function resize() {
    const vh = innerHeight || 720, vw = innerWidth || 1280;
    const h = Math.min(vh * 0.255, vw * 0.62 * H / W), w = h * W / H, dpr = Math.min(2, devicePixelRatio || 1);
    canvas.width = base.width = Math.max(1, Math.round(w * dpr));
    canvas.height = base.height = Math.max(1, Math.round(h * dpr));
    canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
    k = canvas.width / W;
    drawBase();
  }

  function drawBase() {
    const c = base.getContext('2d');
    c.setTransform(k, 0, 0, k, 0, 0); c.clearRect(0, 0, W, H);
    // brass case: stacked bevels
    const brass = c.createLinearGradient(0, 4, 0, 188);
    [[0, '#f3d797'], [0.12, '#b98a44'], [0.4, '#7b5526'], [0.62, '#a87a3a'], [0.85, '#5b3c1a'], [1, '#2f1e0d']].forEach(([o, s]) => brass.addColorStop(o, s));
    casePath(c, 0); c.fillStyle = '#1a1008'; c.fill();
    casePath(c, 1.2); c.fillStyle = brass; c.fill();
    const across = c.createLinearGradient(0, 0, W, 0);
    [[0, 'rgba(20,10,2,.55)'], [0.22, 'rgba(255,226,160,.28)'], [0.4, 'rgba(20,10,2,.12)'], [0.68, 'rgba(255,226,160,.2)'], [1, 'rgba(20,10,2,.6)']].forEach(([o, s]) => across.addColorStop(o, s));
    c.fillStyle = across; c.fill();
    c.save(); casePath(c, 1.2); c.clip();
    for (let i = 0; i < 260; i++) { // tarnish
      const x = (i * 97.3) % W, y = (i * 53.9 + (i % 7) * 11) % H;
      c.fillStyle = i % 3 ? 'rgba(25,14,4,.16)' : 'rgba(80,130,110,.13)';
      c.beginPath(); c.arc(x, y, 0.5 + (i % 5) * 0.5, 0, TAU); c.fill();
    }
    c.restore();
    casePath(c, 7.5); c.strokeStyle = 'rgba(28,15,4,.8)'; c.lineWidth = 1; c.stroke();
    casePath(c, 8.6); c.strokeStyle = 'rgba(255,228,165,.4)'; c.lineWidth = 0.8; c.stroke();
    // enamel face
    casePath(c, 13); c.fillStyle = '#05070a'; c.fill();
    const f = c.createRadialGradient(CX, 210, 30, CX, 150, 330);
    f.addColorStop(0, '#26343a'); f.addColorStop(0.5, '#141d23'); f.addColorStop(1, '#080c10');
    casePath(c, 14.5); c.fillStyle = f; c.fill();
    c.save(); c.clip();
    // two track grooves
    for (const r of [R_HI, R_LO]) {
      c.beginPath(); c.arc(CX, CY, r, -Math.PI / 2 - SPAN - 0.03, -Math.PI / 2 + SPAN + 0.03);
      c.strokeStyle = 'rgba(0,0,0,.5)'; c.lineWidth = 23; c.lineCap = 'round'; c.stroke();
      c.strokeStyle = 'rgba(232,223,200,.2)'; c.lineWidth = 0.8; c.stroke();
    }
    c.lineCap = 'butt';
    c.textAlign = 'center'; c.textBaseline = 'middle';
    for (let i = 0; i <= 16; i++) {
      const a = angleOf(i / 16), beat = i % 4 === 0, half = i % 2 === 0, L = beat ? 15 : half ? 9 : 6;
      const [x1, y1] = pt(R_TICK - 6, a), [x2, y2] = pt(R_TICK - 6 - L, a);
      c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2);
      c.strokeStyle = beat ? '#efe5cc' : 'rgba(232,223,200,.6)'; c.lineWidth = beat ? 2.2 : 1; c.stroke();
      if (beat) {
        const [x3, y3] = pt(R_HI + 11, a), [x4, y4] = pt(R_LO - 12, a);
        c.beginPath(); c.moveTo(x3, y3); c.lineTo(x4, y4); c.strokeStyle = 'rgba(232,223,200,.2)'; c.lineWidth = 1; c.stroke();
      }
      if (beat && i < 16) {
        const [x, y] = pt(R_NUM, a + 0.027); c.save(); c.translate(x, y); c.rotate(a);
        c.font = "12px 'Fell', Georgia, serif"; c.fillStyle = 'rgba(239,229,204,.85)'; c.fillText(['I', 'II', 'III', 'IV'][i / 4], 0, 0); c.restore();
      }
    }
    c.restore();
    // screws
    for (const x of [27, 593]) {
      const y = 173; c.beginPath(); c.arc(x, y, 4.2, 0, TAU); c.fillStyle = '#d8ac62'; c.fill(); c.strokeStyle = '#2f1e0d'; c.lineWidth = 1; c.stroke();
      c.beginPath(); c.moveTo(x - 2.6, y - 1.8); c.lineTo(x + 2.6, y + 1.8); c.stroke();
    }
  }

  // voice 1 is a sharp arrowhead pointing right, voice 0 a round drop pointing left: the shape is the key.
  function mark(voice, s) {
    g.beginPath();
    if (voice) { g.moveTo(-8 * s, -9 * s); g.lineTo(11 * s, 0); g.lineTo(-8 * s, 9 * s); g.lineTo(-4 * s, 0); g.closePath(); }
    else { g.arc(2 * s, 0, 7.6 * s, -2.2, 2.2); g.lineTo(-11 * s, 0); g.closePath(); }
  }

  function drawNote(n, i, now, col, needle, m) {
    const key = `${n.pos}|${n.voice}|${n.ghost ? 1 : 0}`;
    let r = recs[i];
    if (!r || r.key !== key) r = recs[i] = { key, state: 'hidden', t: -9 };
    const st = n.state || 'hidden';
    if (st !== r.state) { r.state = st; r.t = now; }
    if (st === 'hidden') return;
    const voice = n.voice ? 1 : 0, a = angleOf(n.pos), [x, y] = pt(voice ? R_HI : R_LO, a);
    const age = now - r.t, pop = reduced ? 0 : Math.exp(-age * 7), bad = st === 'wrong' || n.ghost;
    g.save(); g.translate(x, y);
    if (bad && st !== 'miss' && st !== 'good' && st !== 'perfect') {
      const t = reduced ? 0 : now * 9 + i;
      halo(WRONG, 0, 0, 24 + pop * 16, 0.34 + 0.12 * Math.sin(t * 0.7));
      g.lineWidth = 1.3;
      for (let j = -1; j <= 1; j++) {
        g.save(); g.translate(Math.sin(t + j * 2) * 2.2, Math.cos(t * 0.8 + j) * 1.6);
        g.strokeStyle = rgba(WRONG, j ? 0.45 : 1); g.setLineDash(j ? [2, 3] : [5, 2.4]); mark(voice, 1 + j * 0.13); g.stroke(); g.restore();
      }
      if (st === 'wrong') { g.strokeStyle = WRONG; g.lineWidth = 2.2; g.setLineDash([]); g.beginPath(); g.moveTo(-6, -6); g.lineTo(6, 6); g.moveTo(6, -6); g.lineTo(-6, 6); g.stroke(); }
    } else if (st === 'miss') {
      g.translate(0, reduced ? 0 : Math.min(3, age * 14)); g.globalAlpha *= 0.85;
      mark(voice, 1.1); g.fillStyle = 'rgba(5,7,10,.8)'; g.fill(); g.strokeStyle = '#b9c5ca'; g.lineWidth = 1.7; g.setLineDash([7, 2.5]); g.stroke(); g.setLineDash([]);
      g.beginPath(); g.moveTo(-1, -9); g.lineTo(2, -3); g.lineTo(-2.5, 1.5); g.lineTo(1.5, 9); g.strokeStyle = '#c8d2d6'; g.lineWidth = 1.2; g.stroke();
    } else if (st === 'perfect') {
      halo('#ffe9bd', 0, 0, 30 + pop * 46, 0.75 + pop);
      if (age < 0.5 && !reduced) {
        const q = age / 0.5; g.strokeStyle = rgba('#ffe9bd', (1 - q) * 0.9); g.lineWidth = 2.4 * (1 - q) + 0.3;
        g.beginPath(); g.arc(0, 0, 9 + 26 * (1 - (1 - q) ** 3), 0, TAU); g.stroke();
        for (let j = 0; j < 8; j++) { const b = j * TAU / 8 + 0.3, d = 12 + 22 * q; g.beginPath(); g.moveTo(Math.cos(b) * d, Math.sin(b) * d); g.lineTo(Math.cos(b) * (d + 7 * (1 - q)), Math.sin(b) * (d + 7 * (1 - q))); g.stroke(); }
      }
      mark(voice, 1.08 + pop * 0.5); g.fillStyle = '#fff4d8'; g.fill(); g.strokeStyle = AMBER; g.lineWidth = 1.4; g.stroke();
    } else if (st === 'good') {
      halo(col, 0, 0, 20 + pop * 12, 0.35 + pop * 0.4); mark(voice, 1 + pop * 0.3); g.fillStyle = col; g.fill(); g.strokeStyle = 'rgba(5,7,10,.7)'; g.lineWidth = 1; g.stroke();
    } else { // heard
      const near = m === 'answer' ? Math.max(0, 1 - Math.abs(a - needle) / 0.16) : 0;
      halo(col, 0, 0, 22 + pop * 22 + near * 8, (m === 'answer' ? 0.2 : 0.45) + pop * 0.6 + near * 0.35);
      mark(voice, 1 + pop * 0.4 + near * 0.12);
      g.fillStyle = m === 'answer' ? rgba(col, 0.22 + near * 0.3) : col; g.fill(); g.strokeStyle = col; g.lineWidth = 1.7; g.stroke();
    }
    g.restore();
  }

  function keycap(x, y, dir, want, press) {
    const s = 17, dy = press * 4;
    halo(AMBER, x, y, 48, want * 0.6 + press * 0.5);
    g.beginPath(); g.roundRect(x - s, y - s + 5, s * 2, s * 2, 5); g.fillStyle = '#3f3018'; g.fill();
    g.beginPath(); g.roundRect(x - s, y - s + dy, s * 2, s * 2, 5);
    g.fillStyle = want > 0.02 || press > 0.05 ? '#f3dcaa' : '#6d6450'; g.fill(); g.strokeStyle = 'rgba(255,248,225,.55)'; g.lineWidth = 1; g.stroke();
    g.strokeStyle = '#17110a'; g.lineWidth = 2.6; g.lineCap = g.lineJoin = 'round';
    g.beginPath(); g.moveTo(x - 8 * dir, y + dy); g.lineTo(x + 8 * dir, y + dy); g.moveTo(x + 2.5 * dir, y + dy - 6); g.lineTo(x + 8.5 * dir, y + dy); g.lineTo(x + 2.5 * dir, y + dy + 6); g.stroke();
    g.lineCap = 'butt';
  }

  function text(s, y, size, col, sp = '0px', face = "'Fell SC'") {
    g.font = `${size}px ${face}, Georgia, serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    if ('letterSpacing' in g) g.letterSpacing = sp;
    g.lineWidth = 4; g.lineJoin = 'round'; g.strokeStyle = 'rgba(8,12,16,.85)'; g.strokeText(s, CX, y);
    g.fillStyle = col; g.fillText(s, CX, y);
    if ('letterSpacing' in g) g.letterSpacing = '0px';
  }

  function draw(d, hud) {
    const now = performance.now() / 1000, dt = Math.min(0.1, now - last || 0.016); last = now;
    d = d || {};
    let m = d.mode || 'hidden';
    alpha += ((m === 'hidden' ? 0 : 1) - alpha) * Math.min(1, dt * 7);
    if (m === 'hidden') {
      if (alpha < 0.02) { if (alpha) { alpha = 0; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, canvas.width, canvas.height); recs.length = trail.length = 0; mode = 'hidden'; } return; }
      d = lastD || d; m = mode === 'hidden' ? 'sweep' : mode;
    } else lastD = d;
    if (m !== mode) { if (m !== 'answer' && m !== 'call') recs.length = 0; trail.length = 0; mode = m; modeT = now; }
    const since = now - modeT, turn = reduced ? 0 : Math.exp(-since * 4);
    const metalCol = colour(d.metal), bp = clamp(d.beatPhase), beat = Math.exp(-bp * 5), unrest = clamp(d.unrest ?? hud.unrest);
    const dir = num(d.nextDir, 1) < 0 ? -1 : 1, bar = m === 'call' || m === 'answer' || m === 'listen';
    frameCol = m === 'answer' ? AMBER : m === 'silence' ? '#4a565c' : metalCol;

    let needle = bar ? angleOf(d.barPhase) : m === 'sweep' ? -dir * Math.cos(Math.PI * bp) * 34 * Math.PI / 180 : 0;
    const shake = (m === 'silence' ? 0.012 : unrest * unrest * 0.004) * (reduced ? 0.15 : 1);
    needle += (Math.sin(now * 47) + Math.sin(now * 71.3)) * shake;

    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, canvas.width, canvas.height);
    g.globalAlpha = alpha; g.drawImage(base, 0, 0);
    g.setTransform(k, 0, 0, k, 0, 0);

    // rim light: whose turn it is
    const lit = m === 'silence' ? 0.12 : m === 'answer' ? 1 : m === 'call' ? 0.9 : 0.35 + clamp(d.signal) * 0.45;
    casePath(g, 11.5); g.strokeStyle = rgba(frameCol, lit * 0.28); g.lineWidth = 9 + turn * 9 + beat * 2; g.stroke();
    g.strokeStyle = rgba(frameCol, lit); g.lineWidth = m === 'answer' ? 3.4 : 2.2; g.stroke();

    g.save(); casePath(g, 14.5); g.clip();
    if (m !== 'silence') halo(frameCol, CX, 205, 250, (m === 'answer' ? 0.2 : 0.09) + clamp(d.signal) * 0.14 + beat * 0.05 + turn * 0.3);

    if (m === 'sweep') {
      const pull = bp * bp;
      for (const s of [-1, 1]) {
        const w = s === dir ? 0.25 + 0.75 * pull : 0, hit = s === -dir ? Math.exp(-bp * 9) : 0;
        // the gate the needle must meet exactly on the beat
        const e = s * 34 * Math.PI / 180, [hx, hy] = pt(380, e), [ax, ay] = pt(R_TICK - 6, e), [cx, cy] = pt(300, e);
        halo(AMBER, hx, hy, 74 + hit * 40, w * 0.6 + hit * 0.8);
        g.beginPath(); g.moveTo(ax, ay); g.lineTo(cx, cy); g.strokeStyle = rgba(AMBER, 0.25 + w * 0.65 + hit * 0.7 > 1 ? 1 : 0.25 + w * 0.65 + hit * 0.7); g.lineWidth = 2 + hit * 4; g.stroke();
      }
    }

    // needle, with an afterglow fan
    const tip = R_TICK - 8, tail = 262;
    if (trail.length && Math.abs(trail[0].a - needle) > 0.35) trail.length = 0;
    trail.unshift({ a: needle, t: now }); while (trail.length > 24 || (trail.length && now - trail[trail.length - 1].t > 0.22)) trail.pop();
    const nCol = m === 'silence' ? '#6d7b82' : m === 'answer' ? AMBER : m === 'sweep' ? SIGNAL : metalCol;
    if (!reduced && m !== 'silence') for (let i = 1; i < trail.length; i++) {
      const p = trail[i - 1], q = trail[i], o = 1 - (now - q.t) / 0.22; if (o <= 0) break;
      const [x1, y1] = pt(tip, p.a), [x2, y2] = pt(tip, q.a), [x3, y3] = pt(tail, q.a), [x4, y4] = pt(tail, p.a);
      g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.lineTo(x3, y3); g.lineTo(x4, y4); g.closePath(); g.fillStyle = rgba(nCol, 0.3 * o * o); g.fill();
    }

    if (bar) { const ns = Array.isArray(d.notes) ? d.notes : []; recs.length = Math.min(recs.length, ns.length); ns.forEach((n, i) => n && drawNote(n, i, now, metalCol, needle, m)); }

    // legend and small readouts, engraved in the lower middle
    if (m === 'sweep') text(hud.combo > 1 ? `In step: ${hud.combo}` : 'Sweep', 153, 19, BONE, '0px', hud.combo > 1 ? "'Garamond'" : undefined);
    else if (m === 'call') text('LISTEN', hud.total ? 140 : 150, 25, metalCol, '3px');
    else if (m === 'answer') text('ANSWER', hud.total ? 140 : 150, 25 + turn * 5, '#ffcf8f', '3px');
    else if (m === 'listen') text('What sings here?', 150, 18, BONE);
    if (hud.total > 0 && (m === 'call' || m === 'answer')) for (let i = 0; i < hud.total; i++) {
      const x = CX + (i - (hud.total - 1) / 2) * 15, cur = i === hud.round;
      g.beginPath(); g.arc(x, 163, cur ? 4.2 : 3.2, 0, TAU); g.lineWidth = 1.2;
      g.strokeStyle = cur ? frameCol : 'rgba(232,223,200,.65)'; g.stroke(); if (i <= hud.round) { g.fillStyle = cur ? frameCol : 'rgba(232,223,200,.65)'; g.fill(); }
    }

    const [tx, ty] = pt(tip, needle), [bx, by] = pt(tail, needle);
    g.beginPath(); g.moveTo(bx + 2, by + 3); g.lineTo(tx + 2, ty + 3); g.strokeStyle = 'rgba(0,0,0,.5)'; g.lineWidth = 3; g.stroke();
    g.beginPath(); g.moveTo(bx, by); g.lineTo(tx, ty); g.strokeStyle = rgba(nCol, 0.35); g.lineWidth = 6; g.stroke();
    g.beginPath(); g.moveTo(bx, by); g.lineTo(tx, ty); g.strokeStyle = m === 'silence' ? '#87959c' : '#fff8e6'; g.lineWidth = 2; g.stroke();
    if (m !== 'silence') halo(nCol, tx, ty, 18, 0.7);

    if (m === 'sweep') { const y = 147; for (const s of [-1, 1]) keycap(CX + s * 252, y, s, s === dir ? 0.2 + 0.8 * bp * bp : 0, s === -dir ? Math.exp(-bp * 8) : 0); }
    if (m === 'silence') { g.fillStyle = 'rgba(3,5,7,.6)'; g.fillRect(0, 0, W, H); }

    // glass: cracks, then the reflection
    if (unrest > 0.08) {
      g.lineJoin = 'round';
      for (const c of CRACKS) {
        const q = clamp((unrest - c.at) / 0.22); if (!q) continue;
        const nseg = (c.p.length - 1) * q;
        for (const [o, col, w] of [[0.9, 'rgba(0,0,0,.6)', 1.6], [0, `rgba(225,238,244,${0.6})`, 0.8]]) {
          g.beginPath(); g.moveTo(c.p[0][0] + o, c.p[0][1] + o);
          for (let i = 1; i <= Math.ceil(nseg); i++) { const f = Math.min(1, nseg - i + 1), A = c.p[i - 1], B = c.p[i]; g.lineTo(A[0] + (B[0] - A[0]) * f + o, A[1] + (B[1] - A[1]) * f + o); }
          g.strokeStyle = col; g.lineWidth = w; g.stroke();
        }
      }
      halo(WRONG, CX, 200, 280, unrest * unrest * 0.22);
    }
    g.beginPath(); g.arc(CX, CY + 6, 424, -Math.PI / 2 - 0.62, -Math.PI / 2 - 0.12); { const s = g.createLinearGradient(70, 0, 270, 0); s.addColorStop(0, 'rgba(220,236,244,0)'); s.addColorStop(0.45, 'rgba(220,236,244,.09)'); s.addColorStop(1, 'rgba(220,236,244,0)'); g.strokeStyle = s; } g.lineWidth = 22; g.stroke();
    g.restore();
    g.globalAlpha = 1;
  }
  return { resize, draw, rebuild: drawBase };
}

// ---------------------------------------------------------------- DOM layer
export function createUI(root) {
  root = root || document.getElementById('ui') || document.body.appendChild(Object.assign(document.createElement('div'), { id: 'ui' }));
  const reduced = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  root.innerHTML = `
  <div class="g-scrim"></div><div class="g-unrest"></div>
  <canvas class="g-dial" aria-hidden="true"></canvas>
  <div class="g-judge"></div><div class="g-prompt" role="status"></div>
  <div class="g-say" aria-live="polite"><b></b><p><span></span><i aria-hidden="true"></i></p></div>
  <div class="g-order g-paper"></div><div class="g-book g-paper"></div><div class="g-card g-paper"></div>
  <div class="g-title"><div class="in"><h1>GRAVETONE</h1>
    <svg viewBox="0 0 1000 50" preserveAspectRatio="none" aria-hidden="true"><path class="rule" vector-effect="non-scaling-stroke" d="M0 25H1000"/><path class="wave" vector-effect="non-scaling-stroke" d="M0 25H250l8-10 10 24 12-34 11 30 9-10H560l7-6 9 14 10-20 9 18 7-6H1000"/></svg>
    <p class="tag">Listen before you dig.</p><p class="go">Press <k>SPACE</k></p></div>
    <div class="foot"><span>Headphones recommended</span><span>Keyboard only: <k>←</k><k>→</k><k>↑</k><k>SPACE</k></span></div></div>
  <div class="g-load">Lighting the lanterns<span></span></div>
  <div class="g-fade"></div><div class="g-res"></div>`;
  const $ = (s) => root.querySelector(s);
  const el = { unrest: $('.g-unrest'), judge: $('.g-judge'), prompt: $('.g-prompt'), say: $('.g-say'), who: $('.g-say b'), shown: $('.g-say span'), rest: $('.g-say i'), order: $('.g-order'), book: $('.g-book'), card: $('.g-card'), title: $('.g-title'), load: $('.g-load'), fade: $('.g-fade'), res: $('.g-res') };
  const dial = createDial($('.g-dial'), reduced);
  const hud = { round: -1, total: 0, unrest: 0, combo: 0 };
  let typing = 0, judgeAnim = null, hasDial = false, promptHtml = null, orderKey = '', bookKey = '';
  dial.resize();
  addEventListener('resize', () => dial.resize());
  if (document.fonts) Promise.all(["12px 'Fell'", "20px 'Fell SC'", "19px 'Garamond'"].map((f) => document.fonts.load(f))).then(() => dial.rebuild()).catch(() => {});

  const api = {
    setLoading(p) {
      const on = p !== null && p !== undefined;
      el.load.classList.toggle('on', on); el.title.classList.toggle('loading', on);
      if (on) el.load.style.setProperty('--p', clamp(p));
    },
    showTitle() { el.title.classList.add('on'); },
    hideTitle() { el.title.classList.remove('on'); },
    drawDial(d) {
      const vis = !!d && !!d.mode && d.mode !== 'hidden';
      if (vis !== hasDial) { hasDial = vis; root.classList.toggle('has-dial', vis); }
      dial.draw(d, hud);
    },
    judge(q, early) {
      const word = { perfect: 'Perfect', good: 'Good', miss: 'Missed', wrong: 'Not that one' }[q];
      if (!word) return;
      const e = num(early); el.judge.className = `g-judge ${q}`;
      el.judge.innerHTML = word + (e && q !== 'perfect' && q !== 'wrong' ? `<small>${e < 0 ? '‹ early' : 'late ›'}</small>` : '');
      judgeAnim?.cancel();
      const x = reduced || q === 'wrong' ? 0 : e * 14;
      judgeAnim = el.judge.animate?.([{ opacity: 0, transform: `translate(${x}px,${reduced ? 0 : 7}px)` }, { opacity: 1, transform: `translate(${x}px,0)`, offset: 0.12 }, { opacity: 1, transform: `translate(${x}px,0)`, offset: 0.6 }, { opacity: 0, transform: `translate(${x}px,0)` }], { duration: 620, easing: 'ease-out' });
    },
    prompt(html) {
      html = html || null; if (html === promptHtml) return; promptHtml = html;
      if (html) el.prompt.innerHTML = html;
      el.prompt.classList.toggle('on', !!html);
    },
    say(speaker, text) {
      clearInterval(typing);
      const on = text !== undefined && text !== null && text !== '';
      el.say.classList.toggle('on', on); root.classList.toggle('has-say', on);
      if (!on) return;
      text = String(text); el.who.textContent = speaker || '';
      let i = reduced ? text.length : 0;
      const put = () => { el.shown.textContent = text.slice(0, i); el.rest.textContent = text.slice(i); };
      put(); if (!reduced) typing = setInterval(() => { i += 1; put(); if (i >= text.length) clearInterval(typing); }, 22);
    },
    setOrder(list) {
      const l = Array.isArray(list) ? list.filter(Boolean) : [], key = JSON.stringify(l);
      if (key === orderKey) return; orderKey = key;
      el.order.classList.toggle('on', l.length > 0);
      if (l.length) el.order.innerHTML = '<h2>To be fetched</h2>' + l.map((o) => {
        const need = clamp(o.need, 0, 12), have = clamp(o.have, 0, need);
        return `<div class="${have >= need ? 'done' : ''}" style="--m:${colour(o.metal)}"><span>${esc(o.metal)}</span><span class="pips">${Array.from({ length: need }, (_, i) => `<span class="pip${i < have ? ' f' : ''}"></span>`).join('')}</span></div>`;
      }).join('');
    },
    setBook(list) {
      const l = Array.isArray(list) ? list.filter(Boolean) : [], key = JSON.stringify(l);
      if (key === bookKey) return; bookKey = key;
      el.book.classList.toggle('on', l.length > 0);
      if (l.length) el.book.innerHTML = '<h2>Field book</h2>' + l.map((b) => {
        const X = (i) => 6 + i * 11.8;
        let s = '<path d="M0 10H200M0 26H200" stroke="#3a2c1c" stroke-width="1" opacity=".65"/>';
        for (let i = 0; i < 16; i++) s += `<path d="M${X(i)} ${i % 4 ? '16v4' : '5v26'}" stroke="#3a2c1c" stroke-width="1" opacity="${i % 4 ? 0.5 : 0.4}"/>`;
        for (const n of b.pattern || []) { const x = X(clamp(n?.pos) * 16); s += n?.voice ? `<path d="M${x - 5} 4.5L${x + 7} 10L${x - 5} 15.5Z" fill="#1c140c"/>` : `<path d="M${x - 7} 26L${x - 1} 20.6A5.4 5.4 0 1 1 ${x - 1} 31.4Z" fill="#1c140c"/>`; }
        const note = b.known && b.note ? `<span class="note">${esc(b.note)}</span>` : '';
        return `<div class="r${note ? ' noted' : ''}" style="--m:${colour(b.metal)}"><span class="n">${esc(b.metal)}</span>${b.known ? `<svg viewBox="0 0 200 36">${s}</svg>` : '<em>not yet heard</em>'}${note}</div>`;
      }).join('');
    },
    setRound(i, total) { const none = i === null || i === undefined; hud.round = none ? -1 : num(i); hud.total = none ? 0 : clamp(total, 0, 12); },
    setUnrest(u) { hud.unrest = clamp(u); el.unrest.style.opacity = (hud.unrest ** 1.4 * 0.9).toFixed(3); },
    setCombo(n) { hud.combo = Math.max(0, Math.round(num(n))); },
    itemCard(c) {
      el.card.classList.toggle('on', !!c); root.classList.toggle('has-card', !!c);
      if (!c) return;
      el.card.style.setProperty('--m', colour(c.metal));
      const cell = (t, v) => (v === undefined || v === null || v === '' ? '' : `<div><dt>${t}</dt><dd>${esc(v)}</dd></div>`);
      el.card.innerHTML = `<div class="m">${esc(c.metal)}</div><h2>${esc(c.name)}</h2><p>${esc(c.text)}</p><dl>${cell('Condition', c.condition)}${cell('Value', c.value)}</dl>`;
    },
    results(r) {
      el.res.classList.toggle('on', !!r); root.classList.toggle('has-res', !!r);
      if (!r) return;
      const rank = String(r.rank ?? '');
      el.res.innerHTML = `<div class="page"><div class="l"><h2>${esc(r.title)}</h2><p class="b">${esc(r.body)}</p>${r.ending ? `<p class="e">${esc(r.ending)}</p>` : ''}</div>
        <div class="r${r.rows?.length > 7 ? ' many' : ''}">${(Array.isArray(r.rows) ? r.rows : []).filter(Array.isArray).map(([a, b]) => `<div class="row"><span>${esc(a)}</span><b>${esc(b)}</b></div>`).join('')}${rank ? `<div class="stamp${rank.length < 3 ? ' one' : ''}"><span>${esc(rank)}</span></div>` : ''}</div></div><p class="again"><k>SPACE</k> to the shop</p>`;
    },
    fade(to, ms = 600, col = '#07090c') {
      ms = Math.max(0, num(ms, 600)); const v = clamp(to);
      const from = getComputedStyle(el.fade).opacity;
      el.fade.style.transition = 'none'; el.fade.style.opacity = from; el.fade.style.background = col || '#07090c'; void el.fade.offsetWidth;
      el.fade.style.setProperty('transition', `opacity ${ms}ms ease-in-out`, 'important'); el.fade.style.opacity = v;
      return new Promise((ok) => setTimeout(ok, ms));
    },
  };
  // presentation must never take the game down
  for (const name of Object.keys(api)) {
    const fn = api[name]; let warned = false;
    api[name] = (...a) => { try { return fn(...a); } catch (e) { if (!warned) { warned = true; console.warn(`ui.${name}`, e); } return name === 'fade' ? Promise.resolve() : undefined; } };
  }
  return api;
}
