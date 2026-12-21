// Working on the album: name a face, fix a date, set a place, tell the story, leave a note. Changes are kept on this device
// (encrypted with the album's key), show in the album straight away, and go home as one encrypted file.
//
// A bundle always holds every change this device still has, so a lost message costs nothing. Once a
// published album includes them (site.merged[device] >= the change's time) the local copy is dropped.
import * as C from './crypto.js?v=1edd0c8cc7';

const TEXT = ['place', 'event', 'occasion', 'caption', 'story'];
const FIELDS = ['when', 'people', 'spots', 'pin', ...TEXT, 'note', 'favorite', 'hide'];
const NOTE = '#album'; // changes are keyed by photo id, '@Name' for a person, '~Place' for a place, or this for the note about the whole album
const OVERLAID = ['lat', 'lon', 'spots', 'event', 'occasion', 'year', 'y0', 'y1', 'when', 'approx', 'date', 'sort', 'people', 'place', 'caption', 'story', 'fav', 'hidden'];
const BEGIN = '-----BEGIN ALBUM CHANGES-----', END = '-----END ALBUM CHANGES-----';
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Name labels over a picture. `spots` are fractions of the picture, which sits somewhere inside `box`.
export function drawSpots(box, img, spots, esc) {
  box.querySelectorAll('.spot').forEach((x) => x.remove());
  const b = box.getBoundingClientRect(), r = img.getBoundingClientRect();
  if (!r.width) return;
  box.insertAdjacentHTML('beforeend', Object.entries(spots || {}).map(([n, [x, y]]) => `<span class="spot" style="left:${Math.round(r.left - b.left + x * r.width)}px;top:${Math.round(r.top - b.top + y * r.height)}px">${esc(n)}</span>`).join(''));
}

export function createHelp({ D, meta, key, media, esc, whenLong, decadeOf, occasions, onChange, openSheet, closeSheet }) {
  const store = `memories:changes:${meta.kdf?.salt || 'plain'}`;
  const sendTo = D.site.send_to || 'the family';
  const byId = new Map(D.photos.map((p) => [p.id, p]));
  const base = new Map(D.photos.map((p) => [p.id, { ...p }]));
  const basePeople = new Map(D.people.map((x) => [x.name, x]));
  const peopleInfo = new Map(basePeople);
  const basePlaces = new Map(Object.entries(D.places || {})); // place name -> [lat, lon], for every picture taken there
  const places = new Map(basePlaces);
  let E = { v: 1, dev: '', last: 0, sent: 0, edits: {}, skips: {} };

  // ---------------------------------------------------------------- saving
  async function load() {
    const raw = localStorage.getItem(store);
    if (raw) {
      try {
        E = { ...E, ...JSON.parse(meta.encrypted ? new TextDecoder().decode(await C.decrypt(key, C.fromB64(raw))) : raw) };
      } catch {
        localStorage.setItem(`${store}:unreadable:${Date.now()}`, raw); // never throw someone's work away
      }
    }
    E.dev ||= [...crypto.getRandomValues(new Uint8Array(4))].map((b) => b.toString(16).padStart(2, '0')).join('');
    const merged = D.site.merged?.[E.dev] || 0;
    for (const [id, e] of Object.entries(E.edits)) {
      for (const f of Object.keys(e)) if (e[f].t <= merged) delete e[f];
      if (!Object.keys(e).length) delete E.edits[id];
    }
    Object.keys(E.edits).forEach(apply);
    settle();
  }
  let saving = Promise.resolve();
  function save() {
    // one at a time, so an older write can never land on top of a newer one
    saving = saving.then(async () => {
      const json = JSON.stringify(E);
      localStorage.setItem(store, meta.encrypted ? C.toB64(await C.encrypt(key, new TextEncoder().encode(json))) : json);
      navigator.storage?.persist?.().catch(() => {});
      el.classList.remove('unsaved');
    }).catch(() => el.classList.add('unsaved'));
    return saving;
  }

  // ---------------------------------------------------------------- changes
  function baseValue(id, f) {
    if (id === NOTE || f === 'note') return '';
    if (id[0] === '@') { const x = basePeople.get(id.slice(1)) || {}; return f === 'family' ? x.family || [] : x[f] || ''; }
    if (id[0] === '~') return basePlaces.get(id.slice(1)) || [];
    const b = base.get(id);
    if (f === 'pin') return b.lat != null ? [b.lat, b.lon] : [];
    if (f === 'spots') return { at: b.spots || {}, rot: b.rotate || 0 };
    if (f === 'when') {
      if (b.date) return { date: b.date };
      if (b.year) return { year: b.year };
      return b.y0 && b.y0 % 10 === 0 && b.y1 === b.y0 + 9 ? { decade: b.y0 } : null;
    }
    if (f === 'people') return b.people || [];
    if (f === 'favorite') return !!b.fav;
    if (f === 'hide') return !!b.hidden;
    return b[f] || '';
  }
  function put(id, f, v) {
    const e = E.edits[id] || {};
    const back = same(v, baseValue(id, f));
    if (back && !e[f]) return;
    if (!back && e[f] && same(e[f].v, v)) return;
    E.last = Math.max(E.last + 1, Date.now());
    // Undone before it was ever sent: forget it. Already sent: the original value has to be sent too.
    if (back && !e[f].s) delete e[f];
    else e[f] = { v, t: E.last, ...(e[f]?.s ? { s: 1 } : {}) };
    if (Object.keys(e).length) E.edits[id] = e; else delete E.edits[id];
    apply(id);
    save();
  }
  function apply(id) {
    const p = byId.get(id), b = base.get(id), e = E.edits[id] || {};
    if (id[0] === '@') {
      const x = { ...basePeople.get(id.slice(1)) };
      for (const f of ['born', 'about', 'family']) if (e[f]) x[f] = e[f].v;
      peopleInfo.set(id.slice(1), x);
    }
    if (id[0] === '~') {
      const v = e.pin ? e.pin.v : basePlaces.get(id.slice(1)) || [];
      if (v.length) places.set(id.slice(1), v); else places.delete(id.slice(1));
    }
    if (!p) return;
    for (const k of OVERLAID) if (b[k] === undefined) delete p[k]; else p[k] = b[k];
    const w = e.when?.v;
    if (w) delete p.date;
    if (w?.date) { const y = +w.date.slice(0, 4); Object.assign(p, { date: w.date, year: y, y0: y, y1: y, when: String(y), approx: false, sort: y + w.date.slice(5, 7) / 13 }); }
    else if (w?.year) Object.assign(p, { year: w.year, y0: w.year, y1: w.year, when: String(w.year), approx: false, sort: w.year + 0.5 });
    else if (w?.decade) Object.assign(p, { year: null, y0: w.decade, y1: w.decade + 9, when: `about the ${w.decade}s`, approx: true, sort: w.decade + 5 });
    if (e.people) p.people = e.people.v;
    if (e.spots) p.spots = e.spots.v.at;
    if (e.pin) { const [lat, lon] = e.pin.v; if (lat == null) { delete p.lat; delete p.lon; } else Object.assign(p, { lat, lon }); }
    for (const f of TEXT) if (e[f]) p[f] = e[f].v;
    if (e.favorite) p.fav = e.favorite.v;
    if (e.hide) p.hidden = e.hide.v;
  }
  function settle() {
    // put the photos back in time order and count everyone again
    D.photos.sort((a, b) => a.sort - b.sort || (a.event < b.event ? -1 : a.event > b.event ? 1 : a.file < b.file ? -1 : 1));
    const n = new Map();
    for (const p of D.photos) if (!p.hidden) for (const x of p.people || []) n.set(x, (n.get(x) || 0) + 1);
    D.people = [...n].sort((a, b) => b[1] - a[1]).map(([name, count]) => ({ ...peopleInfo.get(name), name, count }));
  }
  const changed = () => Object.keys(E.edits).filter((id) => byId.has(id) || '@~'.includes(id[0]) || id === NOTE);

  // ---------------------------------------------------------------- the map
  // A picture's own pin wins over the pin its place has.
  const where = (p) => (p.lat != null ? [p.lat, p.lon] : (p.place && places.get(p.place)) || null);
  let mapper = null;
  async function openMap(o) {
    try { (await (mapper ||= import('./map.js?v=1edd0c8cc7').then((m) => m.createMap({ esc })))).open(o); } catch (e) { mapper = null; console.warn(e); return false; }
    return true;
  }
  const seeMap = (p) => openMap({ view: true, at: where(p), title: p.place || p.event || 'Where it was' });
  function nearest() {
    // where to look first: the middle of what's already on the map
    const all = D.photos.map(where).filter(Boolean), mid = (k) => all.map((x) => x[k]).sort((a, b) => a - b)[all.length >> 1];
    return all.length ? [mid(0), mid(1)] : null;
  }
  function pinPlace(name, done) {
    openMap({ title: name, name, at: places.get(name) || null, near: nearest(), save: (v) => { put(`~${name}`, 'pin', v); done(); } });
  }
  const unsent = () => changed().filter((id) => Object.values(E.edits[id]).some((x) => x.t > E.sent)).length;

  // ---------------------------------------------------------------- sending
  async function bundle() {
    const edits = {};
    for (const id of changed()) edits[id] = Object.fromEntries(Object.entries(E.edits[id]).map(([f, x]) => [f, { v: x.v, t: x.t }]));
    const upTo = E.last;
    const json = new TextEncoder().encode(JSON.stringify({ v: 1, dev: E.dev, t: upTo, edits }));
    const b64 = C.toB64(meta.encrypted ? await C.encrypt(key, json) : json).replace(/.{76}/g, '$&\n');
    const d = new Date(), pad = (x) => String(x).padStart(2, '0');
    const name = `album-changes-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.txt`;
    return { upTo, file: new File([`${BEGIN}\n${b64}\n${END}\n`], name, { type: 'text/plain' }) };
  }
  function markSent(upTo) {
    E.sent = Math.max(E.sent, upTo);
    for (const e of Object.values(E.edits)) for (const x of Object.values(e)) if (x.t <= upTo) x.s = 1;
    save();
    onChange(false);
  }

  // ---------------------------------------------------------------- what still needs a hand
  const needsWho = (p) => !(p.people || []).length && ['snapshot', 'portrait', 'group'].includes(p.kind);
  const needsWhen = (p) => p.approx && p.src?.when === 'guess' && !E.edits[p.id]?.when;
  const needs = (p) => !p.hidden && !E.edits[p.id] && (needsWho(p) || needsWhen(p));
  function queue(decade) {
    const all = D.photos.filter((p) => needs(p) && (decade == null ? (decadeOf(p) ?? 0) < 2000 : decadeOf(p) === decade));
    const fresh = all.filter((p) => !E.skips[p.id]);
    return (fresh.length ? fresh : all).map((p) => p.id);
  }

  async function sheet() {
    const body = document.querySelector('#sheet .sheet-body');
    const decs = new Map();
    for (const p of D.photos) if (needs(p)) decs.set(decadeOf(p), (decs.get(decadeOf(p)) || 0) + 1);
    const mine = changed().sort((a, b) => Math.max(...Object.values(E.edits[b]).map((x) => x.t)) - Math.max(...Object.values(E.edits[a]).map((x) => x.t)));
    const n = unsent();
    const b = mine.length ? await bundle() : null; // ready before the tap: the share sheet must open at once
    body.innerHTML = `<div class="help"><h2>Work on the album</h2>
      <p>This album is yours to look after. Go through the pictures that are missing something, and skip any you like.</p>
      ${decs.size ? `<button class="big go">Show me a picture</button>
      <p class="help-label">Or choose a time</p>
      <div class="chips">${[...decs].sort((x, y) => x[0] - y[0]).map(([d]) => `<button data-d="${d}">${d}s</button>`).join('')}</div>` : ''}
      <p class="muted">You can also open any picture in the album and tap “Edit or add to this”. To say more about someone, find them under People.</p>
      <h3>A note about the album</h3>
      <textarea class="album-note" rows="3" placeholder="Anything you’d like to add, change or ask. Only ${esc(sendTo)} sees this." aria-label="A note about the album"></textarea>
      ${mine.length ? `<div class="help-mine"><h3>Your changes</h3>
        <p>${n ? `${n} change${n > 1 ? 's' : ''} to send to ${esc(sendTo)}.` : `All sent to ${esc(sendTo)}. Thank you!`}</p>
        <button class="big send${n ? '' : ' quiet'}">${n ? `Send to ${esc(sendTo)}` : 'Send again'}</button>
        <p class="send-msg" role="status"></p>
        <div class="mine">${mine.map((id) => `<button data-id="${esc(id)}">${id === NOTE ? '' : '<img alt="">'}<span>${esc(describe(id))}</span></button>`).join('')}</div></div>` : ''}</div>`;
    const q = (s) => body.querySelector(s);
    if (q('.go')) q('.go').onclick = () => begin(queue(null).length ? queue(null) : queue([...decs.keys()][0]));
    body.querySelectorAll('.chips button').forEach((c) => (c.onclick = () => begin(queue(+c.dataset.d))));
    const note = q('.album-note');
    note.value = E.edits[NOTE]?.note?.v || '';
    note.onchange = () => { put(NOTE, 'note', note.value.trim()); onChange(false); sheet(); };
    body.querySelectorAll('.mine button').forEach((c) => {
      const { id } = c.dataset;
      if (id === NOTE) { c.onclick = () => { note.scrollIntoView({ block: 'center' }); note.focus(); }; return; }
      if (id[0] === '@') {
        const p = D.photos.find((x) => (x.people || []).includes(id.slice(1)));
        if (p) media(p.id, 't').then((u) => (c.querySelector('img').src = u));
        c.onclick = () => person(id.slice(1), () => sheet());
        return;
      }
      if (id[0] === '~') {
        const p = D.photos.find((x) => x.place === id.slice(1));
        if (p) media(p.id, 't').then((u) => (c.querySelector('img').src = u));
        c.onclick = () => pinPlace(id.slice(1), () => { onChange(false); sheet(); });
        return;
      }
      media(c.dataset.id, 't').then((u) => (c.querySelector('img').src = u));
      c.onclick = () => { closeSheet(); open([c.dataset.id], { done: () => sheet() }); };
    });
    if (b) q('.send').onclick = () => send(b, q('.send-msg'));
    openSheet();
  }
  function begin(ids) { closeSheet(); open(ids, { asking: true, done: () => sheet() }); }
  function describe(id) {
    const e = E.edits[id], out = [];
    if (id === NOTE) return `Note: ${e.note.v}`;
    if (id[0] === '~') return `${id.slice(1)} · ${e.pin.v.length ? 'pinned on the map' : 'pin removed'}`;
    if (id[0] === '@') return [id.slice(1), e.about?.v, e.born?.v && `born ${e.born.v}`, e.family && 'family'].filter(Boolean).join(' · ');
    if (e.hide?.v) out.push('Hidden');
    if (e.when) out.push(whenLong(byId.get(id)));
    if (e.people?.v.length) out.push(e.people.v.join(', '));
    if (e.spots) out.push('Who is where');
    if (e.pin) out.push(e.pin.v.length ? 'Pinned on the map' : 'Pin removed');
    for (const f of [...TEXT, 'note']) if (e[f]?.v) out.push(f === 'occasion' ? occasions.find((o) => o[0] === e[f].v)?.[1] || e[f].v : e[f].v);
    if (e.favorite?.v) out.push('Favorite');
    return out.join(' · ') || 'Changed';
  }
  async function send(b, msg) {
    if (navigator.canShare?.({ files: [b.file] })) {
      try {
        await navigator.share({ files: [b.file] });
        markSent(b.upTo);
        return sheet();
      } catch (e) {
        if (e.name === 'AbortError') return; // closed the share sheet: nothing was sent
      }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(b.file);
    a.download = b.file.name;
    a.click();
    msg.innerHTML = `Saved to your downloads as <b>${esc(b.file.name)}</b>. Attach it to an email or a text to ${esc(sendTo)}. <button>I’ve sent it</button>`;
    msg.querySelector('button').onclick = () => { markSent(b.upTo); sheet(); };
  }

  // ---------------------------------------------------------------- one person
  function person(name, done) {
    const body = document.querySelector('#sheet .sheet-body'), id = `@${name}`, x = peopleInfo.get(name) || {};
    const fams = Object.entries(D.site.families || {});
    const has = (k) => (x.family || []).some((f) => f === k || f === '*');
    const pick = new Set(fams.map(([k]) => k).filter(has));
    body.innerHTML = `<div class="help person"><h2>${esc(name)}</h2>
      <label>Who are they?<input class="about" type="text" autocomplete="off" placeholder="For example, Grandpa’s sister"></label>
      <label>Year they were born<input class="born" type="text" inputmode="numeric" maxlength="4" autocomplete="off"></label><p class="yr-msg" role="alert"></p>
      ${fams.length ? `<p class="help-label">Which family?</p><div class="chips fams">${fams.map(([k, l]) => `<button data-k="${esc(k)}">${esc(l)}</button>`).join('')}</div>` : ''}
      <button class="big">Done</button></div>`;
    const q = (s) => body.querySelector(s);
    q('.about').value = x.about || '';
    q('.born').value = x.born || '';
    const mark = () => body.querySelectorAll('.fams button').forEach((b) => { b.classList.toggle('on', pick.has(b.dataset.k)); b.setAttribute('aria-pressed', pick.has(b.dataset.k)); });
    body.querySelectorAll('.fams button').forEach((b) => (b.onclick = () => {
      const { k } = b.dataset;
      if (pick.has(k)) pick.delete(k); else pick.add(k);
      const all = pick.size === fams.length && (basePeople.get(name)?.family || [])[0] === '*';
      put(id, 'family', all ? ['*'] : fams.map(([f]) => f).filter((f) => pick.has(f)));
      mark();
    }));
    mark();
    const commit = () => {
      put(id, 'about', q('.about').value.trim());
      const v = q('.born').value.trim();
      if (v && (!/^\d{4}$/.test(v) || +v < 1750 || +v > thisYear)) { q('.yr-msg').textContent = 'That needs to be a year like 1947.'; return false; }
      q('.yr-msg').textContent = '';
      put(id, 'born', v ? +v : '');
      return true;
    };
    q('.about').onchange = commit;
    q('.born').onchange = commit;
    q('.big').onclick = () => { if (!commit()) return; closeSheet(); settle(); onChange(true); done?.(); };
    openSheet(() => { commit(); settle(); onChange(true); });
  }

  // ---------------------------------------------------------------- the picture and its questions
  const el = document.createElement('div');
  el.className = 'fix';
  el.hidden = true;
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', 'Edit or add to this picture');
  el.innerHTML = `<div class="fix-photo"><img alt="The picture, tap to see it larger"><p class="fix-tap">Tap a face</p></div>
    <div class="fix-form"><div class="fix-body"></div>
      <div class="fix-nav"><button data-a="back">‹ Back</button><button data-a="done">Done</button><button data-a="next" class="primary"></button></div></div>`;
  document.body.append(el);
  const $ = (s) => el.querySelector(s);
  let ids = [], at = 0, opt = {}, dirty = false, flush = () => {};
  let pointing = false, pending = null, redrawNames = () => {};
  const spotsNow = () => { const p = byId.get(ids[at]); drawSpots($('.fix-photo'), $('.fix-photo img'), { ...p.spots, ...(pending ? { '?': pending } : {}) }, esc); };
  function setPointing(on) { pointing = on; pending = null; el.classList.toggle('pointing', on); spotsNow(); redrawNames(); }
  $('.fix-photo img').addEventListener('load', () => { if (!el.hidden) spotsNow(); });
  window.addEventListener('resize', () => { if (!el.hidden) spotsNow(); });

  function open(list, o = {}) {
    if (!list.length) return;
    ids = list; at = 0; opt = o; dirty = false;
    el.hidden = false;
    document.body.classList.add('noscroll');
    show();
  }
  function close() {
    flush();
    el.hidden = true;
    el.classList.remove('zoom');
    document.body.classList.remove('noscroll');
    if (dirty) { settle(); onChange(true); }
    opt.done?.();
  }
  function step(d) {
    flush();
    const id = ids[at];
    if (d > 0 && opt.asking && !E.edits[id]) { E.skips[id] = Date.now(); save(); }
    if (at + d >= ids.length) return close();
    at = Math.max(0, at + d);
    show();
  }
  function navLabels() {
    $('[data-a=back]').hidden = !opt.asking || at === 0;
    $('[data-a=next]').hidden = !opt.asking;
    $('[data-a=next]').textContent = E.edits[ids[at]] ? 'Next ›' : 'Skip ›';
    $('[data-a=done]').classList.toggle('primary', !opt.asking);
    if ($('.fix-undo')) $('.fix-undo').hidden = !E.edits[ids[at]];
  }
  function change(f, v) { put(ids[at], f, v); dirty = true; navLabels(); }

  function show() {
    const id = ids[at], p = byId.get(id);
    el.classList.remove('zoom', 'pointing');
    pointing = false; pending = null; redrawNames = () => {};
    el.querySelectorAll('.spot').forEach((x) => x.remove());
    const img = $('.fix-photo img');
    img.removeAttribute('src');
    media(id, 't').then((u) => { if (ids[at] === id && !img.src) img.src = u; });
    media(id, 'd').then((u) => { if (ids[at] === id) img.src = u; });
    if (ids[at + 1]) media(ids[at + 1], 'd');
    form(p, opt.asking ? [needsWho(p) && 'people', needsWhen(p) && 'when', 'story'].filter(Boolean) : ALL);
    $('.fix-form').scrollTop = 0;
  }

  const ALL = ['people', 'when', 'place', 'event', 'caption', 'story', 'note', 'keep'];
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const minDecade = Math.floor(Math.min(...D.photos.map((p) => p.y0 || 9999)) / 10) * 10;
  const thisYear = new Date().getFullYear();
  function form(p, fields) {
    const id = p.id, b = base.get(id);
    const decades = [];
    for (let d = minDecade; d <= thisYear; d += 10) decades.push(d);
    const block = {
      people: () => `<section><h3>Who is in it?</h3><div class="names"></div>
        <div class="add"><input class="who" type="text" placeholder="Type a name" autocapitalize="words" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="done" aria-label="Add a name"><button class="add-name">Add</button></div>
        <div class="chips suggest"></div><button class="point"></button></section>`,
      when: () => `<section><h3>When was it?</h3><p class="was">${b.approx ? `Our guess is ${esc(b.when)}.` : `The album says ${esc(whenLong(b))}.`}</p>
        <div class="chips decs">${decades.map((d) => `<button data-d="${d}">${d}s</button>`).join('')}</div>
        <div class="yr"><label>Year<input class="year" type="text" inputmode="numeric" maxlength="4" autocomplete="off"></label>
          <label>Month<select class="month"><option value="">Not sure</option>${MONTHS.map((m, i) => `<option value="${i + 1}">${m}</option>`).join('')}</select></label>
          <label>Day<input class="day" type="text" inputmode="numeric" maxlength="2" autocomplete="off"></label></div><p class="yr-msg" role="alert"></p></section>`,
      place: () => '<section><h3>Where was it?</h3><input class="t" data-f="place" type="text" autocapitalize="words" autocomplete="off" aria-label="Where was it?" placeholder="A town, a house, a lake…"><div class="chips sug-place"></div><button class="pin"></button><p class="pin-msg" role="status"></p></section>',
      event: () => `<section><h3>What was the occasion?</h3><div class="chips occs">${occasions.map(([k, l]) => `<button data-k="${k}">${esc(l)}</button>`).join('')}</div>
        <label class="below">The heading it sits under in the album<input class="t" data-f="event" type="text" autocomplete="off"></label><div class="chips sug-event"></div></section>`,
      caption: () => '<section><h3>What does the picture show?</h3><textarea class="t" data-f="caption" rows="2" aria-label="What does the picture show?"></textarea></section>',
      story: () => '<section><h3>Is there a story?</h3><textarea class="t" data-f="story" rows="4" placeholder="Type it, or tap the microphone on the keyboard and just talk." aria-label="Is there a story?"></textarea></section>',
      note: () => `<section><h3>A note for ${esc(sendTo)}</h3><textarea class="t" data-f="note" rows="2" placeholder="This one doesn’t show in the album." aria-label="A note for ${esc(sendTo)}"></textarea></section>`,
      keep: () => `<section class="keep"><button data-t="favorite"></button><button data-t="hide"></button><button class="fix-undo">Undo my changes to this picture</button></section>`,
    };
    const all = ALL;
    $('.fix-body').innerHTML = `<p class="fix-event">${esc([p.event, p.caption].filter(Boolean).join(': '))}</p>
      <p class="fix-warn">This device isn’t letting the album save. Please send your changes before you close it.</p>
      ${fields.map((f) => block[f]()).join('')}${fields.length < all.length ? '<button class="fix-more">Add more about this picture</button>' : ''}`;
    if ($('.fix-more')) $('.fix-more').onclick = () => { flush(); form(p, all); };

    // free text saves as it is typed
    const pend = new Map();
    const areas = [...el.querySelectorAll('.t')];
    for (const t of areas) {
      const f = t.dataset.f;
      t.value = f === 'note' ? E.edits[id]?.note?.v || '' : p[f] || '';
      const go = () => { clearTimeout(pend.get(t)); pend.delete(t); change(f, t.value.trim()); };
      const sug = $(`.sug-${f}`);
      const suggest = () => {
        if (!sug) return;
        const typed = t.value.trim().toLowerCase(), n = new Map();
        for (const q of D.photos) if (q[f] && q[f] !== p[f] && (typed && typed !== (p[f] || '').toLowerCase() ? q[f].toLowerCase().includes(typed) : f === 'place' && q.folder === p.folder)) n.set(q[f], (n.get(q[f]) || 0) + 1);
        sug.innerHTML = [...n].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([v]) => `<button>${esc(v)}</button>`).join('');
        sug.querySelectorAll('button').forEach((c) => (c.onclick = () => { t.value = c.textContent; go(); suggest(); }));
      };
      suggest();
      t.oninput = () => { suggest(); clearTimeout(pend.get(t)); pend.set(t, setTimeout(go, 500)); };
      t.onchange = go;
      t.commit = go;
    }

    if (fields.includes('place')) {
      const btn = $('.pin'), msg = $('.pin-msg');
      const draw = () => {
        const at = where(p), shared = at && p.lat == null;
        btn.textContent = at ? 'Move the pin on the map' : 'Pin it on a map';
        msg.textContent = at ? (shared ? `Pinned, with every picture at ${p.place}.` : 'Pinned.') : '';
      };
      btn.onclick = async () => {
        flush();
        const at = where(p), name = p.place || '';
        const others = name ? D.photos.filter((q) => q !== p && q.place === name && q.lat == null).length : 0;
        const ok = await openMap({ title: 'Where was it?', name, others, at, shared: !!at && p.lat == null, near: nearest(), save: (v, all, town) => {
          if (all) { put(`~${name}`, 'pin', v); change('pin', []); } else change('pin', v);
          const t = $('.t[data-f=place]');
          if (town && !p.place && t) { t.value = town; t.commit(); }
          draw();
        } });
        if (!ok) msg.textContent = 'The map couldn’t open. Check the internet connection and try again.';
      };
      draw();
      $('.t[data-f=place]').addEventListener('change', draw);
      $('.sug-place').addEventListener('click', draw);
    }
    if (fields.includes('event')) {
      const mark = () => el.querySelectorAll('.occs button').forEach((c) => { c.classList.toggle('on', c.dataset.k === p.occasion); c.setAttribute('aria-pressed', c.dataset.k === p.occasion); });
      el.querySelectorAll('.occs button').forEach((c) => (c.onclick = () => { change('occasion', p.occasion === c.dataset.k ? '' : c.dataset.k); mark(); }));
      mark();
    }

    let commitName = () => {};
    if (fields.includes('people')) {
      const who = $('.who');
      const near = new Map(); // people in the same set of photos are the likeliest
      for (const q of D.photos) if (q.folder === p.folder) for (const n of q.people || []) near.set(n, (near.get(n) || 0) + 1);
      const order = D.people.map((x) => x.name).sort((x, y) => (near.get(y) || 0) - (near.get(x) || 0));
      const point = $('.point');
      point.onclick = () => setPointing(!pointing);
      const spot = (n, xy) => { const at = { ...p.spots }; if (xy) at[n] = xy; else delete at[n]; change('spots', { at, rot: base.get(id).rotate || 0 }); spotsNow(); };
      const draw = () => {
        point.textContent = pointing ? 'Done pointing' : 'Show who is where in the picture';
        who.placeholder = pending ? 'Who is this?' : 'Type a name';
        const cur = p.people || [], typed = who.value.trim().toLowerCase();
        $('.names').innerHTML = cur.map((n) => `<button data-n="${esc(n)}" aria-label="${pending ? 'This is' : 'Remove'} ${esc(n)}">${esc(n)}${pending ? '' : ' <i>✕</i>'}</button>`).join('');
        const sug = order.filter((n) => !cur.includes(n) && (!typed || n.toLowerCase().split(/\s+/).some((w) => w.startsWith(typed)) || n.toLowerCase().startsWith(typed))).slice(0, 8);
        $('.suggest').innerHTML = sug.map((n) => { const about = peopleInfo.get(n)?.about; return `<button data-n="${esc(n)}">+ ${esc(n)}${about ? ` <small>${esc(about)}</small>` : ''}</button>`; }).join('');
        el.querySelectorAll('.names button').forEach((c) => (c.onclick = () => {
          const { n } = c.dataset;
          if (pending) { const xy = pending; pending = null; spot(n, xy); } else { if (p.spots?.[n]) spot(n, null); change('people', cur.filter((y) => y !== n)); }
          draw();
        }));
        el.querySelectorAll('.suggest button').forEach((c) => (c.onclick = () => { who.value = ''; add(c.dataset.n); }));
      };
      const add = (raw) => {
        const cur = [...(p.people || [])];
        for (const x of raw.split(',').map((s) => s.trim().replace(/\s+/g, ' ')).filter(Boolean)) {
          const n = D.people.find((y) => y.name.toLowerCase() === x.toLowerCase())?.name || x;
          if (!cur.includes(n)) cur.push(n);
          if (pending) { const xy = pending; pending = null; spot(n, xy); }
        }
        change('people', cur);
        draw();
      };
      commitName = () => { const v = who.value; if (v.trim()) { who.value = ''; add(v); } };
      who.oninput = draw;
      who.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); commitName(); } };
      $('.add-name').onclick = commitName;
      redrawNames = draw;
      draw();
    }

    let commitYear = () => {};
    if (fields.includes('when')) {
      const yr = $('.year'), mo = $('.month'), day = $('.day'), msg = $('.fix .yr-msg');
      const mark = () => {
        const w = E.edits[id]?.when?.v || (b.approx ? null : b.date ? { date: b.date } : { year: b.year });
        const y = w?.date ? +w.date.slice(0, 4) : w?.year, d = y ? Math.floor(y / 10) * 10 : w?.decade;
        el.querySelectorAll('.decs button').forEach((c) => { c.classList.toggle('on', +c.dataset.d === d); c.setAttribute('aria-pressed', +c.dataset.d === d); });
        return { y, m: w?.date?.slice(5, 7), d: w?.date?.slice(8, 10) };
      };
      const now = mark();
      yr.value = now.y || ''; mo.value = now.m ? +now.m : ''; day.value = now.d ? +now.d : '';
      el.querySelectorAll('.decs button').forEach((c) => (c.onclick = () => { yr.value = ''; mo.value = ''; day.value = ''; msg.textContent = ''; change('when', { decade: +c.dataset.d }); mark(); }));
      commitYear = () => {
        const v = yr.value.trim(), w = E.edits[id]?.when?.v;
        msg.textContent = '';
        if (!v) { if (mo.value || day.value) msg.textContent = 'Please add the year too.'; else if (w?.year || w?.date) { change('when', baseValue(id, 'when')); mark(); } return; }
        const y = +v;
        if (!/^\d{4}$/.test(v) || y < 1850 || y > thisYear) { msg.textContent = `That needs to be a year like 1962, up to ${thisYear}.`; return; }
        const m = +mo.value, dd = +day.value.trim();
        if (day.value.trim() && (!m || !(dd >= 1 && dd <= new Date(y, m, 0).getDate()))) { msg.textContent = m ? `${MONTHS[m - 1]} doesn’t have that day.` : 'Please pick the month too.'; return; }
        const two = (n) => String(n).padStart(2, '0');
        change('when', m ? { date: `${y}-${two(m)}${dd ? `-${two(dd)}` : ''}` } : { year: y });
        mark();
      };
      yr.oninput = () => { if (/^\d{4}$/.test(yr.value.trim())) commitYear(); };
      yr.onchange = commitYear; mo.onchange = commitYear; day.onchange = commitYear;
    }

    if (fields.includes('keep')) {
      const fav = $('[data-t=favorite]'), hide = $('[data-t=hide]');
      const draw = () => {
        fav.textContent = p.fav ? '♥ A favorite' : '♡ Make it a favorite';
        hide.textContent = p.hidden ? 'Put it back in the album' : 'Leave it out of the album';
        fav.classList.toggle('on', !!p.fav); hide.classList.toggle('on', !!p.hidden);
      };
      fav.onclick = () => { change('favorite', !p.fav); draw(); };
      hide.onclick = () => { change('hide', !p.hidden); draw(); };
      $('.fix-undo').onclick = () => { for (const t of pend.values()) clearTimeout(t); pend.clear(); for (const f of FIELDS) change(f, baseValue(id, f)); form(p, fields); spotsNow(); };
      draw();
    }
    flush = () => { for (const t of areas) if (pend.has(t)) t.commit(); commitName(); if (fields.includes('when')) commitYear(); };
    navLabels();
  }

  el.addEventListener('click', (e) => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (a === 'next') step(1);
    else if (a === 'back') step(-1);
    else if (a === 'done') close();
    else if (pointing && e.target.closest('.fix-photo')) {
      const r = $('.fix-photo img').getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
      if (x < 0 || x > 1 || y < 0 || y > 1) return;
      pending = [+x.toFixed(3), +y.toFixed(3)];
      spotsNow(); redrawNames();
      $('.names').scrollIntoView({ block: 'nearest' });
    } else if (e.target.closest('.fix-photo')) el.classList.toggle('zoom');
  });
  document.addEventListener('keydown', (e) => {
    if (el.hidden || e.key !== 'Escape' || document.body.classList.contains('mapping')) return;
    if (el.classList.contains('zoom')) el.classList.remove('zoom'); else close();
  });
  // an iPad can drop a page in the background without warning: save what is half typed
  document.addEventListener('visibilitychange', () => { if (document.hidden && !el.hidden) flush(); });

  return {
    load, sheet, person, unsent, where, seeMap,
    fix: (id, done) => open([id], { done }),
    favorite: (id) => { put(id, 'favorite', !byId.get(id).fav); onChange(false); },
  };
}
