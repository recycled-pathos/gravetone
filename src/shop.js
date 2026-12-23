// The shop at the end of the road: sell the night's finds, then spend the purse. Keyboard only, saved between runs.
export const UPGRADES = [
  { id: 'grip', name: 'Felt Grip', price: 40, text: 'Steadier hands. The timing window for a good hit is wider.' },
  { id: 'coil', name: 'Second Coil', price: 55, text: 'The gauge shows a buried rhythm one bar sooner.' },
  { id: 'polish', name: 'Jeweller’s Rouge', price: 70, text: 'Everything you bring back sells for a quarter more.' },
  { id: 'charm', name: 'Blessed Nail', price: 90, text: 'Mistakes disturb the ground half as much.' },
  { id: 'lamp', name: 'Bright Lantern', price: 120, text: 'Layers played from memory stay lit.' },
];
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage blocked */ } };
export const save = { purse: Math.max(0, Number(read('gt_purse', 0)) || 0), owned: [].concat(read('gt_owned', [])) };
export const has = id => save.owned.includes(id);
const sleep = ms => new Promise(r => setTimeout(r, ms));

export function openShop(root, { finds, sfx, sing }) {
  const el = document.createElement('div'); el.className = 'g-shop';
  el.innerHTML = `<div class="in"><header><h2>Harrow &amp; Daughter</h2><p>Curiosities bought. Questions discouraged.</p><b class="purse"><i>${save.purse}</i> guineas</b></header>
    <section class="sale g-paper"><h3>Tonight’s finds</h3>${finds.length ? finds.map(f => `<div class="f ${f.metal}"><s></s><span>${f.name}<em>${f.cond}</em></span><b>${f.value}</b></div>`).join('') : '<div class="f"><span>Nothing but mud.</span></div>'}</section>
    <section class="wares">${UPGRADES.map(u => `<div class="u" data-id="${u.id}"><h4>${u.name}</h4><p>${u.text}</p><b></b></div>`).join('')}<div class="u out"><h4>Back to the churchyard</h4><p>There are other paths, and the night is long.</p><b>Walk again</b></div></section>
    <footer></footer></div>`;
  root.append(el); requestAnimationFrame(() => el.classList.add('on'));
  const $ = q => el.querySelector(q), tiles = [...el.querySelectorAll('.u')], foot = $('footer');
  let stage = 'sale', sel = 0, finish; const done = new Promise(r => { finish = r; });
  foot.innerHTML = finds.length ? '<k>SPACE</k> Sell everything' : '<k>SPACE</k> See the wares';
  const paint = () => {
    $('.purse i').textContent = save.purse;
    tiles.forEach((t, i) => { const u = UPGRADES[i]; t.classList.toggle('sel', stage === 'wares' && i === sel); if (!u) return;
      t.classList.toggle('own', has(u.id)); t.classList.toggle('dear', !has(u.id) && save.purse < u.price); t.querySelector('b').textContent = has(u.id) ? 'Yours' : `${u.price} guineas`; });
    if (stage === 'wares') { const u = UPGRADES[sel]; foot.innerHTML = '<k>←</k><k>→</k> Look &nbsp;&nbsp; ' + (!u ? '<k>SPACE</k> Walk again' : has(u.id) ? 'Already yours' : save.purse >= u.price ? '<k>SPACE</k> Buy' : `${u.price - save.purse} guineas short`); }
  };
  async function sell() {
    stage = 'selling'; foot.textContent = '';
    const rows = [...el.querySelectorAll('.f')], end = save.purse + finds.reduce((a, f) => a + f.value, 0); write('gt_purse', end); // banked first, so closing the tab loses nothing
    for (let i = 0; i < finds.length; i++) { rows[i].classList.add('sold'); sing(finds[i].metal, i); save.purse += finds[i].value; paint(); await sleep(340); }
    save.purse = end; stage = 'wares'; el.classList.add('open'); const first = UPGRADES.findIndex(u => !has(u.id) && save.purse >= u.price); sel = first < 0 ? UPGRADES.length : first; paint();
  }
  function key(k) {
    if (stage === 'sale') { if (k === 2) sell(); return; }
    if (stage !== 'wares') return;
    if (k === 0 || k === 1) { sel = (sel + (k ? 1 : -1) + tiles.length) % tiles.length; sfx('uiMove'); paint(); return; }
    if (k !== 2) return;
    const u = UPGRADES[sel];
    if (!u) { stage = 'out'; sfx('uiConfirm'); finish(); return; }
    if (has(u.id) || save.purse < u.price) { tiles[sel].classList.remove('no'); void tiles[sel].offsetWidth; tiles[sel].classList.add('no'); sfx('badRound'); return; }
    save.purse -= u.price; save.owned.push(u.id); write('gt_purse', save.purse); write('gt_owned', save.owned); sfx('goodRound'); paint();
  }
  paint();
  return { key, done, get stage() { return stage; } };
}
