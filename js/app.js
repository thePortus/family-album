// Our Family Album: a river of decades, the people in it, and a slideshow. Everything but the lock
// screen is encrypted; photos decrypt on demand as they scroll into view.
import * as C from './crypto.js?v=ca1bb9a843';
import { createShow } from './show.js?v=ca1bb9a843';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let meta, key = null, D;
const S = { list: [], filter: null, viewer: -1 };
const storeKey = () => `memories:key:${meta.kdf?.salt || 'plain'}`;

// ------------------------------------------------------------------ unlock
async function fetchJSON(u) { const r = await fetch(u, { cache: 'no-store' }); if (!r.ok) throw new Error(u); return r.json(); }

async function boot() {
  meta = await fetchJSON('meta.json');
  if (!meta.encrypted) return start(await fetchJSON(meta.data));
  const saved = localStorage.getItem(storeKey()) || sessionStorage.getItem(storeKey());
  if (saved) {
    try { key = await C.importKey(C.fromB64(saved)); return start(await loadData()); } catch { forget(); }
  }
  showLock();
}
function forget() { localStorage.removeItem(storeKey()); sessionStorage.removeItem(storeKey()); key = null; }
async function loadData() {
  const buf = await (await fetch(meta.data, { cache: 'no-store' })).arrayBuffer();
  return JSON.parse(new TextDecoder().decode(await C.decrypt(key, buf)));
}
function showLock() {
  $('#loading').hidden = true;
  $('#lock').hidden = false;
  $('#lock-title').textContent = meta.lock_title || 'A little album';
  $('#lock-hint').textContent = meta.lock_hint || '';
  const form = $('#lock form');
  form.onsubmit = async (e) => {
    e.preventDefault();
    const btn = $('button', form);
    btn.disabled = true; btn.textContent = 'Opening…';
    try {
      const raw = await C.deriveRawKey($('#pass').value, meta.kdf);
      key = await C.importKey(raw);
      await C.decrypt(key, C.fromB64(meta.check));
      ($('#remember').checked ? localStorage : sessionStorage).setItem(storeKey(), C.toB64(raw));
      $('#lock').hidden = true;
      start(await loadData());
    } catch {
      key = null;
      $('.lock-error').hidden = false;
      btn.disabled = false; btn.textContent = 'Open';
    }
  };
  $('#pass').focus();
}

// ------------------------------------------------------------------ media
const cache = new Map();
function media(id, size = 't') {
  const k = `${id}.${size}`;
  if (!cache.has(k)) {
    cache.set(k, (async () => {
      if (!meta.encrypted) return `m/${id}.${size}.webp`;
      const r = await fetch(`m/${id}.${size}.bin`);
      return URL.createObjectURL(new Blob([await C.decrypt(key, await r.arrayBuffer())], { type: 'image/webp' }));
    })());
  }
  return cache.get(k);
}
async function fileUrl(path, type) {
  if (!meta.encrypted) return path;
  const r = await fetch(path);
  return URL.createObjectURL(new Blob([await C.decrypt(key, await r.arrayBuffer())], { type }));
}
const io = new IntersectionObserver((ents) => {
  for (const e of ents) {
    if (!e.isIntersecting) continue;
    io.unobserve(e.target);
    const img = e.target;
    media(img.dataset.id, 't').then((u) => { img.src = u; img.onload = () => img.classList.add('in'); });
  }
}, { rootMargin: '600px 0px' });

// ------------------------------------------------------------------ helpers
const decadeOf = (p) => (p.year ? Math.floor(p.year / 10) * 10 : p.y0 ? Math.floor(((p.y0 + p.y1) / 2) / 10) * 10 : null);
const era = (d) => (d == null ? 'none' : d < 1950 ? 'old' : d < 1970 ? 'mid' : d < 1990 ? 'kodak' : d < 2005 ? 'glossy' : 'digital');
const born = (n) => D.people.find((x) => x.name === n)?.born;
function ageText(p, n) {
  if (p.ages && p.ages[n] != null) return `${n}, ${p.ages[n]}`;
  const b = born(n);
  if (b && p.year) return `${n}, ${p.year - b}`;
  if (b && p.y0) { const a = Math.round((p.y0 + p.y1) / 2 - b); if (a >= 0) return `${n}, about ${a}`; }
  return n;
}
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function whenLong(p) {
  if (p.date) { const [y, m, d] = p.date.split('-').map(Number); return `${MONTHS[m - 1]} ${d}, ${y}`; }
  return p.when ? p.when[0].toUpperCase() + p.when.slice(1) : 'Sometime';
}
const plural = (n, w) => `${n.toLocaleString()} ${w}${n === 1 ? '' : 's'}`;
const isKeepsake = (p) => p.kind === 'document' || p.kind === 'art';

// ------------------------------------------------------------------ album
function start(data) {
  D = data;
  $('#loading').hidden = true;
  $('#app').hidden = false;
  document.title = D.site.title;
  $('#title').textContent = D.site.title;
  const yrs = D.photos.map((p) => p.year || p.y0).filter(Boolean);
  const first = Math.min(...yrs);
  $('#hero-span').textContent = `${Math.floor(first / 10) * 10}s to today`;
  $('#subtitle').textContent = D.site.subtitle || `${D.photos.length.toLocaleString()} photographs, ${D.people.length ? `${D.people.length} people, ` : ''}one family`;
  S.show = createShow({ media, fileUrl, esc, whenLong, music: D.site.music || [] });
  $('#btn-play').onclick = () => S.show.open(S.filter ? S.list : highlights(), 0);
  $('#btn-people').onclick = peopleSheet;
  $('#btn-occ').onclick = occasionSheet;
  $('#btn-keep').onclick = () => setFilter({ label: 'Letters & keepsakes', test: isKeepsake });
  $('#btn-random').onclick = () => { const i = Math.floor(Math.random() * S.list.length); openViewer(i); };
  $('#filter button').onclick = () => setFilter(null);
  setupViewer();
  render();
  const h = decodeURIComponent(location.hash.slice(1));
  if (h.startsWith('person=')) setFilter(personFilter(h.slice(7)));
}

function groupsFor(list) {
  // decade -> groups of (event, when-label), each group in time order
  const decades = new Map();
  for (const p of list) {
    const d = decadeOf(p);
    if (!decades.has(d)) decades.set(d, new Map());
    const g = decades.get(d);
    const k = `${p.event}|${p.year || p.when}`;
    if (!g.has(k)) g.set(k, { event: p.event, when: p.year ? String(p.year) : p.when, photos: [], sort: p.sort });
    g.get(k).photos.push(p);
  }
  return [...decades.entries()].sort((a, b) => (a[0] ?? 9999) - (b[0] ?? 9999))
    .map(([d, g]) => ({ decade: d, groups: [...g.values()].sort((a, b) => a.sort - b.sort) }));
}

function render() {
  const list = S.filter ? D.photos.filter(S.filter.test) : D.photos;
  const dec = groupsFor(list);
  S.list = dec.flatMap((d) => d.groups.flatMap((g) => g.photos));
  const idx = new Map(S.list.map((p, i) => [p.id, i]));
  $('#decades').innerHTML = dec.map((d) => `<button data-d="${d.decade}">${d.decade == null ? 'Undated' : `${d.decade}s`}</button>`).join('');
  $('#album').innerHTML = dec.map((d) => `
    <section class="decade era-${era(d.decade)}" id="d-${d.decade}">
      <div class="d-head"><h2>${d.decade == null ? 'Sometime' : `The ${d.decade}s`}</h2>
        <p>${plural(d.groups.reduce((n, g) => n + g.photos.length, 0), 'photograph')}</p></div>
      ${d.groups.map((g) => `
        <div class="group">
          <h3>${esc(g.event || 'Family')}<span>${esc(g.when || '')}</span></h3>
          <div class="grid${g.photos.length > 16 ? ' clip' : ''}">${g.photos.map((p, k) => {
            const ar = Math.max(0.5, Math.min(2.2, p.w / p.h));
            return `<button class="tile${k >= 12 && g.photos.length > 16 ? ' extra' : ''}" data-i="${idx.get(p.id)}" style="flex:${ar} 1 ${Math.round(ar * 190)}px;aspect-ratio:${ar}" aria-label="${esc(p.caption || p.when || 'photo')}"><img data-id="${p.id}" alt=""></button>`;
          }).join('')}<i class="fill"></i></div>${g.photos.length > 16 ? `<button class="more">Show all ${g.photos.length}</button>` : ''}
        </div>`).join('')}
    </section>`).join('');
  $$('#album .grid:not(.clip) img, #album .grid.clip .tile:not(.extra) img').forEach((im) => io.observe(im));
  $$('#album .more').forEach((b) => (b.onclick = () => {
    const g = b.previousElementSibling;
    g.classList.remove('clip');
    $$('.extra img', g).forEach((im) => io.observe(im));
    b.remove();
  }));
  $$('#album .tile').forEach((t) => (t.onclick = () => openViewer(+t.dataset.i)));
  $$('#decades button').forEach((b) => (b.onclick = () => document.getElementById(`d-${b.dataset.d}`)?.scrollIntoView({ behavior: 'smooth' })));
  const f = $('#filter');
  f.hidden = !S.filter;
  if (S.filter) $('span', f).textContent = `${S.filter.label} · ${plural(list.length, 'photograph')}`;
}

// The whole album as a show: every photo before 2000 (they're the treasures), then from each later
// event its favourites and an even spread of up to 6 more, so 40 near-identical yard shots become a few.
function highlights() {
  const out = [];
  for (const d of groupsFor(D.photos)) {
    for (const g of d.groups) {
      if ((d.decade ?? 2000) < 2000 || g.photos.length <= 6) { out.push(...g.photos); continue; }
      const fav = g.photos.filter((p) => p.fav);
      const rest = g.photos.filter((p) => !p.fav);
      const n = Math.max(0, 6 - fav.length), step = rest.length / Math.max(1, n);
      const pick = new Set([...fav, ...Array.from({ length: Math.min(n, rest.length) }, (_, k) => rest[Math.floor(k * step)])]);
      out.push(...g.photos.filter((p) => pick.has(p)));
    }
  }
  return out;
}

function setFilter(f) {
  S.filter = f;
  render();
  history.replaceState(null, '', f?.hash ? `#${f.hash}` : location.pathname);
  window.scrollTo({ top: $('#decades').offsetTop - 4, behavior: 'smooth' });
}
const personFilter = (n) => ({ label: n, hash: `person=${encodeURIComponent(n)}`, test: (p) => (p.people || []).includes(n) });

// ------------------------------------------------------------------ people
function peopleSheet() {
  const first = new Map();
  for (const p of D.photos) for (const n of p.people || []) if (!first.has(n) || (p.kind === 'portrait' && first.get(n).kind !== 'portrait')) first.set(n, p);
  const sheet = $('#sheet');
  $('.sheet-body', sheet).innerHTML = `<h2>The people in these pictures</h2>
    <p class="muted">Tap someone to see their life in photographs.</p>
    <div class="people">${D.people.map((x) => `<button data-n="${esc(x.name)}"><img data-id="${x.photo || first.get(x.name)?.id}" alt=""><b>${esc(x.name)}</b><span>${x.count} photo${x.count > 1 ? 's' : ''}${x.born ? ` · born ${x.born}` : ''}</span></button>`).join('')}</div>`;
  $$('.people img', sheet).forEach((im) => im.dataset.id !== 'undefined' && media(im.dataset.id, 't').then((u) => (im.src = u)));
  $$('.people button', sheet).forEach((b) => (b.onclick = () => { closeSheet(); setFilter(personFilter(b.dataset.n)); }));
  openSheet();
}
const OCC = [['christmas', 'Christmases'], ['thanksgiving', 'Thanksgivings'], ['easter', 'Easters'], ['halloween', 'Halloweens'], ['wedding', 'Weddings'], ['birthday', 'Birthdays'],
  ['anniversary', 'Anniversaries'], ['baby', 'Babies'], ['graduation', 'Graduations'], ['school', 'School days'], ['reunion', 'Reunions'], ['party', 'Parties'],
  ['vacation', 'Trips and vacations'], ['outdoors', 'Outdoors'], ['sports', 'Sports'], ['home', 'At home']];
function occasionSheet() {
  const sheet = $('#sheet');
  const rows = OCC.map(([k, label]) => {
    const ps = D.photos.filter((p) => p.occasion === k);
    if (!ps.length) return '';
    const yrs = ps.map((p) => p.year || p.y0).filter(Boolean);
    const span = yrs.length ? (Math.min(...yrs) === Math.max(...yrs) ? `${Math.min(...yrs)}` : `${Math.min(...yrs)}–${Math.max(...yrs)}`) : '';
    const cover = ps.find((p) => p.fav) || ps[Math.floor(ps.length / 2)];
    return `<button data-k="${k}" data-l="${esc(label)}"><img data-id="${cover.id}" alt=""><b>${label}</b><span>${plural(ps.length, 'photo')}${span ? ` · ${span}` : ''}</span></button>`;
  }).join('');
  $('.sheet-body', sheet).innerHTML = `<h2>Occasions through the years</h2><p class="muted">Every Christmas, wedding and birthday, in order.</p><div class="people occ">${rows}</div>`;
  $$('.occ img', sheet).forEach((im) => media(im.dataset.id, 't').then((u) => (im.src = u)));
  $$('.occ button', sheet).forEach((b) => (b.onclick = () => { closeSheet(); setFilter({ label: b.dataset.l, test: (p) => p.occasion === b.dataset.k }); }));
  openSheet();
}
function openSheet() { const s = $('#sheet'); s.hidden = false; $('.sheet-x', s).onclick = closeSheet; s.onclick = (e) => e.target === s && closeSheet(); }
function closeSheet() { $('#sheet').hidden = true; }

// ------------------------------------------------------------------ viewer
function setupViewer() {
  const v = $('#viewer');
  v.addEventListener('click', (e) => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (a === 'close') closeViewer();
    else if (a === 'prev') openViewer(S.viewer - 1);
    else if (a === 'next') openViewer(S.viewer + 1);
    else if (a === 'play') { const i = S.viewer; closeViewer(); S.show.open(S.list, i, S.filter ? S.filter.label : D.site.title); }
    else if (e.target.closest('.v-people button')) { const n = e.target.closest('button').dataset.n; closeViewer(); setFilter(personFilter(n)); }
  });
  let x0 = null;
  v.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; }, { passive: true });
  v.addEventListener('touchend', (e) => {
    if (x0 == null) return;
    const dx = e.changedTouches[0].clientX - x0;
    if (Math.abs(dx) > 50) openViewer(S.viewer + (dx < 0 ? 1 : -1));
    x0 = null;
  });
  document.addEventListener('keydown', (e) => {
    if (S.show.isOpen()) return;
    if (!$('#sheet').hidden && e.key === 'Escape') return closeSheet();
    if (v.hidden) return;
    if (e.key === 'Escape') closeViewer();
    if (e.key === 'ArrowLeft') openViewer(S.viewer - 1);
    if (e.key === 'ArrowRight') openViewer(S.viewer + 1);
  });
}
async function openViewer(i) {
  if (!S.list.length) return;
  i = (i + S.list.length) % S.list.length;
  S.viewer = i;
  const p = S.list[i], v = $('#viewer');
  v.hidden = false;
  document.body.classList.add('noscroll');
  const img = $('.v-stage img', v);
  img.classList.remove('in');
  img.src = await media(p.id, 't');
  media(p.id, 'd').then((u) => { if (S.list[S.viewer] === p) img.src = u; });
  img.classList.add('in');
  $('.v-when', v).textContent = whenLong(p);
  $('.v-cap', v).textContent = p.caption || '';
  $('.v-event', v).textContent = [p.event, p.place].filter(Boolean).join(' · ');
  $('.v-people', v).innerHTML = (p.people || []).map((n) => `<button data-n="${esc(n)}">${esc(ageText(p, n))}</button>`).join('');
  $('.v-writing', v).innerHTML = p.writing ? `<span>Written on it</span><q>${esc(p.writing)}</q>` : '';
  $('.v-guess', v).textContent = p.approx && p.y0 ? 'The date is our best guess from the picture itself.' : '';
  [S.list[i + 1], S.list[i - 1]].forEach((q) => q && media(q.id, 'd'));
}
function closeViewer() { $('#viewer').hidden = true; document.body.classList.remove('noscroll'); S.viewer = -1; }

boot().catch((e) => { console.error(e); $('#loading').textContent = 'Something went wrong loading the album.'; });
