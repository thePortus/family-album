// Our Family Album: a river of decades, the people in it, and a slideshow. Everything but the lock
// screen is encrypted; photos decrypt on demand as they scroll into view.
import * as C from './crypto.js?v=04f1e3e965';
import { createShow } from './show.js?v=04f1e3e965';
import { createHelp, drawSpots } from './help.js?v=04f1e3e965';
import { createTree } from './tree.js?v=04f1e3e965';
import { createPlayer, prime } from './player.js?v=04f1e3e965';
import { createIntro } from './intro.js?v=04f1e3e965';
import { createFaces } from './faces.js?v=04f1e3e965';
import { createSearch } from './search.js?v=04f1e3e965';
import { installed, label as installLabel } from './install.js?v=04f1e3e965';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let meta, key = null, D;
const S = { list: [], filter: null, family: null, viewer: -1, opened: new Set() };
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
    prime(); // the Open tap lets the music start once the album is ready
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
  const s = shown(n);
  if (p.ages && p.ages[n] != null) return `${s}, ${p.ages[n]}`;
  const b = !p.record && born(n);
  if (b && p.year) return `${s}, ${p.year - b}`;
  if (b && p.y0) { const a = Math.round((p.y0 + p.y1) / 2 - b); if (a >= 0) return `${s}, about ${a}`; }
  return s;
}
let shown = (n) => n;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function whenLong(p) {
  if (p.date) { const [y, m, d] = p.date.split('-').map(Number); return d ? `${MONTHS[m - 1]} ${d}, ${y}` : `${MONTHS[m - 1]} ${y}`; }
  return p.when ? p.when[0].toUpperCase() + p.when.slice(1) : 'Sometime';
}
const tally = (list) => { const r = list.filter((p) => p.record).length; return [(list.length > r || !r) && plural(list.length - r, 'photograph'), r && plural(r, 'family record')].filter(Boolean).join(' and '); };
const plural = (n, w) => `${n.toLocaleString()} ${w}${n === 1 ? '' : 's'}`;
// Families: a photo belongs to the family of its folder and of everyone named in it ('*' is all of them),
// unless it was set on the photo itself. One we can't place shows only when every family does.
const hasFamily = (list, k) => (list || []).some((f) => f === k || f === '*');
function inFamily(p, k) {
  if (!k) return true;
  if (p.fam) return hasFamily(p.fam, k);
  return hasFamily(p.famf, k) || (p.people || []).some((n) => hasFamily(D.people.find((x) => x.name === n)?.family, k));
}
const visible = () => D.photos.filter((p) => !p.hidden && inFamily(p, S.family));
const isKeepsake = (p) => p.kind === 'document' || p.kind === 'art';
// Family records (census pages, certificates, obituaries) live with the keepsakes and the person they're about.
const who = (n) => S.help.kin.people.get(n) || {};
const lived = (x) => (x.born && x.died ? `${x.born}–${x.died}` : x.born ? `born ${x.born}` : x.died ? `died ${x.died}` : '');

// ------------------------------------------------------------------ album
async function start(data) {
  D = data;
  const nick = D.site.display || {};
  shown = (n) => nick[n] || n; // the name someone goes by (Bill Mullen Jr. is just Bill Mullen in the album)
  S.help = createHelp({ D, meta, key, media, esc, whenLong, decadeOf, inFamily, observe: (im) => io.observe(im), occasions: OCC, openSheet, closeSheet, openTree: (n) => S.tree.open(n), onChange: (redraw) => { if (redraw) render(); helpBadge(); } });
  await S.help.load();
  S.faces = createFaces({ D, media, esc, shown, pics: () => D.photos.filter((p) => !p.hidden && !p.record),
    view: (id, n) => { if (!openPhoto(id)) { setFilter(personFilter(n)); openPhoto(id); } } });
  S.tree = createTree({ D, help: S.help, media, esc, fileUrl, photosOf: (n) => D.photos.filter((p) => !p.hidden && (p.people || []).includes(n)), showPerson: (n) => setFilter(personFilter(n)), openSheet, closeSheet });
  S.search = createSearch({ D, esc, media, shown, occasions: OCC, decadeOf, faces: S.faces, info: () => S.help.kin.people,
    toPerson: (n) => setFilter(personFilter(n)), toTree: (n) => S.tree.open(n), toResults: (t) => setFilter(S.search.filter(t)), toPhoto: openPhoto });
  $('#loading').hidden = true;
  $('#app').hidden = false;
  document.title = D.site.title;
  $('#title').textContent = D.site.title;
  const pics = D.photos.filter((p) => !p.record), yrs = pics.map((p) => p.year || p.y0).filter(Boolean);
  const first = Math.min(...yrs);
  $('#hero-span').textContent = `${Math.floor(first / 10) * 10}s to today`;
  $('#subtitle').textContent = D.site.subtitle || `${pics.length.toLocaleString()} photographs, ${D.people.length ? `${D.people.length} people, ` : ''}one family`;
  S.player = createPlayer({ fileUrl, esc, music: D.site.music || [] });
  S.show = createShow({ media, esc, whenLong, player: S.player, noLabels: D.site.no_labels || [], crowd: D.site.label_crowd || 0, shown });
  const num = { people: D.people.length, photos: pics.length, years: new Date().getFullYear() - first };
  S.intro = createIntro({ esc, player: S.player, sign: D.site.intro_sign || '', parts: (D.site.intro || []).map((s) => s.replace(/\{(people|photos|years)\}/g, (_, k) => num[k].toLocaleString())) });
  $('#btn-intro').hidden = !D.site.intro?.length;
  $('#btn-intro').onclick = () => S.intro.open();
  $('#btn-play').onclick = () => playAlbum();
  $('#btn-search').onclick = () => S.search.open();
  $('#tb-search').onclick = () => S.search.open(S.filter?.search || '');
  $('#btn-people').onclick = peopleSheet;
  $('#btn-tree').onclick = () => S.tree.open();
  $('#btn-occ').onclick = occasionSheet;
  $('#btn-keep').onclick = () => setFilter({ label: 'Letters & keepsakes', papers: true, test: isKeepsake });
  $('#btn-random').onclick = () => { const i = Math.floor(Math.random() * S.list.length); openViewer(i); };
  $('#btn-help').onclick = () => S.help.review();
  helpBadge();
  $('#filter .home').onclick = goHome;
  $('#title').onclick = goHome;
  const play = () => playAlbum();
  $('#tb-play').onclick = play;
  $('#filter .play').onclick = play;
  // the bar at the top stays put while scrolling; decade jumps land just below it
  // once the bar is stuck to the top, phones show it slimmer (just Whole album and Play)
  new IntersectionObserver(([e]) => $('#topbar').classList.toggle('stuck', !e.isIntersecting && e.boundingClientRect.top < 0)).observe($('#top-anchor'));
  new ResizeObserver(() => document.documentElement.style.setProperty('--topbar', `${$('#topbar').offsetHeight}px`)).observe($('#topbar'));
  $('#filter .in-tree').onclick = () => S.tree.open(S.filter.person);
  $('#filter .about').onclick = () => S.help.person(S.filter.person);
  const fams = Object.entries(D.site.families || {});
  $('#families').hidden = !fams.length;
  $('#families').innerHTML = [['', fams.length > 2 ? 'Everyone' : 'Both families'], ...fams].map(([k, l]) => `<button data-k="${esc(k)}">${esc(l)}</button>`).join('');
  $$('#families button').forEach((b) => (b.onclick = () => { S.family = b.dataset.k || null; render(); }));
  $('#about').hidden = !D.site.welcome?.length;
  $('#about').onclick = welcome;
  $('#install').hidden = installed();
  $('#install').textContent = installLabel;
  $('#install').onclick = () => S.help.install();
  setupViewer();
  render();
  window.addEventListener('hashchange', () => location.reload()); // a link pasted into an album that's already open
  const h = decodeURIComponent(location.hash.slice(1));
  if (h === 'review') return S.help.review(); // a link straight to the review page
  if (h === 'tree') return S.tree.open();
  if (h.startsWith('photo=') && openPhoto(h.slice(6))) return;
  if (h.startsWith('person=')) setFilter(personFilter(h.slice(7)));
  if (h.startsWith('together=')) { const [a, b] = h.slice(9).split('|'); if (a && b) setFilter(togetherFilter(a, b)); }
  if (h.startsWith('search=') && h.length > 7) setFilter(S.search.filter(h.slice(7)));
  // a link to someone or to a search lands on the pictures (browsers drop the smooth scroll while a page is still loading)
  if (S.filter) (document.fonts?.ready || Promise.resolve()).then(() => setTimeout(() => { if (S.filter && scrollY < 10) window.scrollTo({ top: $('#top-anchor').offsetTop, behavior: 'instant' }); }, 100));
  const seen = `memories:welcomed:${meta.kdf?.salt || 'plain'}`, intro = `memories:intro:${meta.kdf?.salt || 'plain'}`;
  const note = () => { if (D.site.welcome?.length && !localStorage.getItem(seen)) { welcome(); localStorage.setItem(seen, '1'); } };
  // the first time on a device: the opening message, then the note about looking after the album
  if (D.site.intro?.length && !localStorage.getItem(intro)) {
    localStorage.setItem(intro, '1');
    // then the slideshow plays by itself; the note waits until it's closed
    S.intro.open(note, { label: 'Play the album', auto: 7000, run: (then) => playFrom(highlights(), 'all', 0, then) });
  } else note();
}

function welcome() {
  $('#sheet .sheet-body').innerHTML = `<div class="help welcome"><h2>${esc(D.site.title)}</h2>${D.site.welcome.map((t) => `<p>${esc(t)}</p>`).join('')}
    <button class="big">Look through the album</button><button class="big quiet">Show me what needs reviewing</button></div>`;
  const [look, work] = $$('#sheet .big');
  look.onclick = closeSheet;
  work.onclick = () => { closeSheet(); S.help.review(); };
  openSheet();
}

function helpBadge() {
  const n = S.help.unsent();
  const b = $('#btn-help'), label = n ? `Review the pictures · ${n} to send` : 'Review the pictures';
  b.title = label; b.setAttribute('aria-label', label);
  $('.badge', b).hidden = !n; $('.badge', b).textContent = n;
}

function groupsFor(list) {
  // decade -> groups of (event, when-label), each group in time order
  const decades = new Map();
  for (const p of list) {
    const d = decadeOf(p);
    if (!decades.has(d)) decades.set(d, new Map());
    const g = decades.get(d);
    const k = `${p.event}|${p.year || p.when}`;
    if (!g.has(k)) g.set(k, { key: `${d}|${k}`, event: p.event, when: p.year ? String(p.year) : p.when, photos: [], sort: p.sort });
    g.get(k).photos.push(p);
  }
  return [...decades.entries()].sort((a, b) => (a[0] ?? 9999) - (b[0] ?? 9999))
    .map(([d, g]) => ({ decade: d, groups: [...g.values()].sort((a, b) => a.sort - b.sort) }));
}

function render() {
  const all = visible(), list = S.filter ? all.filter(S.filter.test) : all.filter((p) => !p.record);
  const dec = groupsFor(S.filter?.papers ? list.filter((p) => !p.record) : list);
  if (S.filter?.papers) { // family records first, under the ancestor each one is about, oldest ancestor first
    const of = new Map();
    for (const p of list) if (p.record) of.set(p.record, [...(of.get(p.record) || []), p]);
    const groups = [...of].map(([n, photos]) => ({ key: `r|${n}`, event: n, when: lived(who(n)), photos, tree: n })).sort((a, b) => (who(a.tree).born || 9999) - (who(b.tree).born || 9999));
    if (groups.length) dec.unshift({ decade: 'records', groups });
  }
  S.list = dec.flatMap((d) => d.groups.flatMap((g) => g.photos));
  const idx = new Map(S.list.map((p, i) => [p.id, i]));
  $('#decades').innerHTML = dec.map((d) => `<button data-d="${d.decade}">${d.decade == null ? 'Undated' : d.decade === 'records' ? 'Our ancestors' : `${d.decade}s`}</button>`).join('');
  $('#album').innerHTML = (S.filter?.note ? `<p class="found-note">${S.filter.note}</p>` : '') + personMore() + dec.map((d) => `
    <section class="decade era-${d.decade === 'records' ? 'old' : era(d.decade)}" id="d-${d.decade}">
      <div class="d-head"><h2>${d.decade == null ? 'Sometime' : d.decade === 'records' ? 'Our ancestors' : `The ${d.decade}s`}</h2>
        <p>${tally(d.groups.flatMap((g) => g.photos))}</p></div>
      ${d.groups.map((g) => { const clip = g.photos.length > 16 && !S.opened.has(g.key); return `
        <div class="group">
          <h3>${esc(g.event || 'Family')}<span>${esc(g.when || '')}</span>${g.tree ? `<button class="to-tree" data-n="${esc(g.tree)}">See in the family tree</button>` : ''}</h3>
          <div class="grid${clip ? ' clip' : ''}">${g.photos.map((p, k) => {
            const ar = Math.max(0.5, Math.min(2.2, p.w / p.h));
            return `<button class="tile${p.record ? ' paper' : ''}${k >= 12 && clip ? ' extra' : ''}" data-i="${idx.get(p.id)}" style="flex:${ar} 1 ${Math.round(ar * 190)}px;aspect-ratio:${ar}" aria-label="${esc(p.caption || p.when || 'photo')}"><img data-id="${p.id}" alt="">${p.record ? `<b>${esc([p.caption, p.year && !p.caption.includes(p.year) && p.year].filter(Boolean).join(', '))}</b>` : ''}</button>`;
          }).join('')}<i class="fill"></i></div>${clip ? `<button class="more" data-g="${esc(g.key)}">Show all ${g.photos.length}</button>` : ''}
        </div>`; }).join('')}
    </section>`).join('');
  $$('#album .grid:not(.clip) img, #album .grid.clip .tile:not(.extra) img').forEach((im) => io.observe(im));
  const other = $('#album .found-more');
  if (other) other.onclick = () => setFilter(S.search.filter(other.dataset.q));
  $$('#album .more').forEach((b) => (b.onclick = () => {
    const g = b.previousElementSibling;
    S.opened.add(b.dataset.g);
    g.classList.remove('clip');
    $$('.extra img', g).forEach((im) => io.observe(im));
    b.remove();
  }));
  wirePersonMore();
  $$('#album .to-tree').forEach((b) => (b.onclick = () => S.tree.open(b.dataset.n)));
  $$('#album .tile').forEach((t) => (t.onclick = () => openViewer(+t.dataset.i)));
  $$('#decades button').forEach((b) => (b.onclick = () => document.getElementById(`d-${b.dataset.d}`)?.scrollIntoView({ behavior: 'smooth' })));
  $$('#families button').forEach((b) => { const on = (b.dataset.k || null) === S.family; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  if (!S.list.length) $('#album').innerHTML = '<p class="none">No pictures here yet.</p>';
  const f = $('#filter');
  f.hidden = !S.filter;
  if (S.filter) {
    const x = S.filter.person && who(S.filter.person);
    $('span', f).textContent = [S.filter.label, x?.about, x && lived(x), tally(list)].filter(Boolean).join(' · ');
    $('.about', f).hidden = $('.in-tree', f).hidden = !S.filter.person;
    $('.play b', f).textContent = S.filter.person ? `Play ${shown(S.filter.person)}’s photos` : S.filter.pair ? 'Play them together' : 'Play these';
  }
  $('#tb-play').hidden = !!S.filter;
}

// The whole album as a show: every photo before 2000 (they're the treasures), then from each later
// event its favourites and an even spread of up to 6 more, so 40 near-identical yard shots become a few.
// The slideshow remembers, for the whole album and for each person or page, the photo it was on when
// closed; Play then offers to carry on from there.
const RESUME = 'memories:resume';
const showKey = () => (S.filter ? S.filter.hash || S.filter.label : 'all');
const resumes = () => { try { return JSON.parse(localStorage.getItem(RESUME)) || {}; } catch { return {}; } };
function playFrom(list, key, start = 0, then = null) {
  S.show.open(list, start, () => {
    const id = S.show.current(), all = resumes();
    if (id && list.findIndex((p) => p.id === id) > 0) all[key] = id; else all[key] = undefined;
    localStorage.setItem(RESUME, JSON.stringify(all));
    then?.();
  });
}
function playAlbum() {
  const list = S.filter ? S.list : highlights(), key = showKey(), id = resumes()[key], k = id ? list.findIndex((p) => p.id === id) : -1;
  if (k <= 0) return playFrom(list, key, 0);
  const p = list[k];
  $('#sheet .sheet-body').innerHTML = `<div class="help resume"><h2>Pick up where you left off?</h2>
    <p>You stopped at this one${p.when ? `, from ${esc(p.when)}` : ''}.</p><img alt="">
    <button class="big">▶ Carry on from here</button><button class="big quiet">Start from the beginning</button></div>`;
  media(p.id, 't').then((u) => { const im = $('#sheet .resume img'); if (im) im.src = u; });
  const [on, fresh] = $$('#sheet .big');
  on.onclick = () => { closeSheet(); playFrom(list, key, k); };
  fresh.onclick = () => { closeSheet(); playFrom(list, key, 0); };
  openSheet();
}

function highlights() {
  const out = [];
  for (const d of groupsFor(visible().filter((p) => !p.record))) {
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

const restAddress = () => history.replaceState(null, '', S.filter?.hash ? `#${S.filter.hash}` : location.pathname);
function setFilter(f, top = false) {
  S.filter = f;
  if (f?.person || f?.pair || f?.search) S.family = null; // someone's whole life, whichever family is showing; a search looks everywhere
  render();
  restAddress();
  window.scrollTo({ top: top ? 0 : $('#top-anchor').offsetTop, behavior: 'smooth' });
}
// back to the whole album, at the top of the page
function goHome() { setFilter(null, true); }
const personFilter = (n) => ({ label: shown(n), person: n, hash: `person=${encodeURIComponent(n)}`, test: (p) => (p.people || []).includes(n) });
// two people's photos together, oldest first
const togetherFilter = (a, b) => ({ label: `${shown(a)} and ${shown(b)}`, pair: [a, b], hash: `together=${encodeURIComponent(a)}|${encodeURIComponent(b)}`,
  test: (p) => (p.people || []).includes(a) && (p.people || []).includes(b) });

// above someone's photos: who they're most often pictured with, their face growing up, and the same age as someone else;
// above two people's photos: back to either of them, and the two of them at the same age
function personMore() {
  const f = S.filter;
  if (!f?.person && !f?.pair) return '';
  const chip = (n, sub) => { const b = S.faces.best(n); return `<button class="with-one" data-n="${esc(n)}">${b ? S.faces.crop(b, 'chip', b.size) : '<span class="fc chip"></span>'}<b>${esc(shown(n))}</b><span>${sub}</span></button>`; };
  if (f.pair) {
    const [a, b] = f.pair, same = S.faces.canCompare(a) && S.faces.compareWith(a).includes(b);
    return `<section class="person-more"><div class="pm-with">${f.pair.map((n) => chip(n, 'all their photos')).join('')}</div>
      ${same ? `<div class="pm-btns"><button class="pm-same" data-a="${esc(a)}" data-b="${esc(b)}">${esc(shown(a))} and ${esc(shown(b))} at the same age</button></div>` : ''}</section>`;
  }
  const n = f.person, w = S.faces.often(n), grow = S.faces.frames(n) >= 4, same = S.faces.canCompare(n) && S.faces.compareWith(n).length;
  if (!w.length && !grow) return '';
  return `<section class="person-more">
    ${w.length ? `<h3>Often pictured with</h3><div class="pm-with">${w.map((x) => chip(x.name, `${x.count} photos together`)).join('')}</div>` : ''}
    ${grow || same ? `<div class="pm-btns">${grow ? `<button class="pm-grow" data-n="${esc(n)}">▶ ${esc(shown(n))}, growing up</button>` : ''}${same ? `<button class="pm-same" data-a="${esc(n)}">${esc(shown(n))} at the same age as…</button>` : ''}</div>` : ''}
  </section>`;
}
function wirePersonMore() {
  const box = $('#album .person-more');
  if (!box) return;
  S.faces.fill(box);
  $$('.with-one', box).forEach((b) => (b.onclick = () => setFilter(S.filter.pair ? personFilter(b.dataset.n) : togetherFilter(S.filter.person, b.dataset.n))));
  $$('.pm-grow', box).forEach((b) => (b.onclick = () => S.faces.open(b.dataset.n)));
  $$('.pm-same', box).forEach((b) => (b.onclick = () => S.faces.open(b.dataset.a, b.dataset.b || S.faces.compareWith(b.dataset.a)[0])));
}

// ------------------------------------------------------------------ people
function peopleSheet() {
  const first = new Map();
  for (const p of visible()) if (!p.record) for (const n of p.people || []) if (!first.has(n) || (p.kind === 'portrait' && first.get(n).kind !== 'portrait')) first.set(n, p);
  const sheet = $('#sheet');
  $('.sheet-body', sheet).innerHTML = `<h2>The people in these pictures</h2>
    <p class="muted">Tap someone to see their life in photographs.</p>
    <div class="people">${D.people.filter((x) => first.has(x.name) && (!S.family || !x.family?.length || hasFamily(x.family, S.family))).map((x) => `<button data-n="${esc(x.name)}"><img data-id="${x.photo || first.get(x.name)?.id}" alt=""><b>${esc(shown(x.name))}</b><span>${x.count} photo${x.count > 1 ? 's' : ''}${x.born ? ` · born ${x.born}` : ''}</span></button>`).join('')}</div>`;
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
    const ps = visible().filter((p) => p.occasion === k);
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
let onSheetClose = null; // runs only when the sheet is dismissed, not when a button in it closes it
function openSheet(dismissed = null) {
  const s = $('#sheet');
  onSheetClose = dismissed;
  s.hidden = false;
  $('.sheet-card', s).scrollTop = 0;
  $('.sheet-x', s).onclick = dismissSheet;
  s.onclick = (e) => e.target === s && dismissSheet();
}
function closeSheet() { $('#sheet').hidden = true; onSheetClose = null; }
function dismissSheet() { const f = onSheetClose; closeSheet(); f?.(); }

// ------------------------------------------------------------------ viewer
function setupViewer() {
  const v = $('#viewer');
  v.addEventListener('click', (e) => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (a === 'close') closeViewer();
    else if (a === 'map') S.help.seeMap(S.list[S.viewer]);
    else if (a === 'prev') openViewer(S.viewer - 1);
    else if (a === 'next') openViewer(S.viewer + 1);
    else if (a === 'who') { v.classList.toggle('named'); }
    else if (a === 'big' || (e.target.closest('.v-stage img') && S.list[S.viewer].kind === 'document')) enlarge();
    else if (a === 'fav') { S.help.favorite(S.list[S.viewer].id); favLabel(); }
    else if (a === 'link') copyLink(e.target);
    else if (a === 'fix') {
      const { id } = S.list[S.viewer];
      closeViewer();
      S.help.fix(id, () => { const i = S.list.findIndex((p) => p.id === id); if (i >= 0) openViewer(i); });
    } else if (a === 'play') { const i = S.viewer; closeViewer(); playFrom(S.list, showKey(), i); }
    else if (e.target.closest('.v-people button')) { const n = e.target.closest('button').dataset.n; closeViewer(); setFilter(personFilter(n)); }
  });
  const spots = () => { if (S.viewer >= 0) drawSpots($('.v-stage', v), $('.v-stage img', v), S.list[S.viewer].spots, esc, shown); };
  $('.v-stage img', v).addEventListener('load', spots);
  window.addEventListener('resize', spots);
  let x0 = null;
  v.addEventListener('touchstart', (e) => { x0 = v.classList.contains('big') || e.touches.length > 1 ? null : e.touches[0].clientX; }, { passive: true });
  v.addEventListener('touchend', (e) => {
    if (x0 == null) return;
    const dx = e.changedTouches[0].clientX - x0;
    if (Math.abs(dx) > 50) openViewer(S.viewer + (dx < 0 ? 1 : -1));
    x0 = null;
  });
  document.addEventListener('keydown', (e) => {
    if (S.show.isOpen() || document.body.classList.contains('mapping')) return;
    if (!$('#sheet').hidden && e.key === 'Escape') return dismissSheet();
    if (v.hidden) return;
    if (e.key === 'Escape') closeViewer();
    if (e.key === 'ArrowLeft') openViewer(S.viewer - 1);
    if (e.key === 'ArrowRight') openViewer(S.viewer + 1);
  });
}
// Papers can be read up close: full size, to push around with a finger or scroll.
function enlarge(on = !$('#viewer').classList.contains('big')) {
  const v = $('#viewer'), s = $('.v-stage', v);
  v.classList.toggle('big', on);
  $('[data-a=big]', v).textContent = on ? 'Fit it on the screen' : 'Make it bigger';
  if (on) s.scrollTo(0, 0);
}
function favLabel() {
  const on = !!S.list[S.viewer].fav, b = $('#viewer [data-a=fav]');
  b.textContent = on ? '♥ A favorite' : '♡ Favorite';
  b.setAttribute('aria-pressed', on);
}
// Every photo has its own address, #photo=<id>. The id comes from the picture file, so the link keeps working
// whatever is changed about the photo. It opens with the album behind it at the place the photo belongs.
function openPhoto(id) {
  let i = S.list.findIndex((p) => p.id === id);
  if (i < 0 && D.photos.some((p) => p.id === id && p.record && !p.hidden)) { // a family record is with the keepsakes
    $('#btn-keep').click();
    i = S.list.findIndex((p) => p.id === id);
  }
  if (i < 0) return false;
  const t = $(`#album .tile[data-i="${i}"]`);
  if (t.classList.contains('extra')) t.closest('.group').querySelector('.more')?.click();
  t.scrollIntoView({ block: 'center' });
  openViewer(i);
  return true;
}
async function copyLink(b) {
  const url = `${location.origin}${location.pathname}#photo=${S.list[S.viewer].id}`;
  let ok = false;
  try { await navigator.clipboard.writeText(url); ok = true; } catch { // not allowed in some browsers; the older way still is
    const t = Object.assign(document.createElement('textarea'), { value: url });
    t.style.cssText = 'position:fixed;top:0;opacity:0';
    document.body.append(t);
    t.select();
    ok = document.execCommand('copy');
    t.remove();
  }
  b.textContent = ok ? 'Link copied' : 'Couldn’t copy it';
}
async function openViewer(i) {
  if (!S.list.length) return;
  i = (i + S.list.length) % S.list.length;
  S.viewer = i;
  const p = S.list[i], v = $('#viewer');
  v.hidden = false;
  history.replaceState(null, '', `#photo=${p.id}`);
  $('[data-a=link]', v).textContent = 'Copy link';
  document.body.classList.add('noscroll');
  const img = $('.v-stage img', v);
  img.classList.remove('in');
  $$('.spot', v).forEach((x) => x.remove());
  enlarge(false);
  $('[data-a=big]', v).hidden = p.kind !== 'document';
  $('[data-a=map]', v).hidden = !S.help.where(p);
  $('[data-a=who]', v).hidden = !Object.keys(p.spots || {}).length;
  img.src = await media(p.id, 't');
  media(p.id, 'd').then((u) => { if (S.list[S.viewer] === p) img.src = u; });
  img.classList.add('in');
  $('.v-when', v).textContent = whenLong(p);
  $('.v-cap', v).textContent = p.caption || '';
  $('.v-event', v).textContent = [p.event, p.place].filter(Boolean).join(' · ');
  $('.v-people', v).innerHTML = (p.people || []).map((n) => `<button data-n="${esc(n)}">${esc(ageText(p, n))}</button>`).join('');
  $('.v-writing', v).innerHTML = p.writing ? `<span>Written on it</span><q>${esc(p.writing)}</q>` : '';
  $('.v-story', v).textContent = p.story || '';
  favLabel();
  $('.v-guess', v).textContent = p.approx && p.y0 && p.src?.when === 'guess' ? 'The date is our best guess from the picture itself.' : '';
  [S.list[i + 1], S.list[i - 1]].forEach((q) => q && media(q.id, 'd'));
}
function closeViewer() { $('#viewer').hidden = true; document.body.classList.remove('noscroll'); S.viewer = -1; restAddress(); }

boot().catch((e) => { console.error(e); $('#loading').textContent = 'Something went wrong loading the album.'; });
