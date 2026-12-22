// People together and faces through time, all worked out from the photos' named faces (spots and face_h):
//  - often(n): who someone is most often pictured with
//  - crop(): one marked face cut out of its photo, sized so faces line up from picture to picture
//  - open(n): "growing up", someone's face through the years as a slow flip-through
//  - open(n, m): two people side by side at the same age (needs both birth years)
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const DMAX = 1800, TMAX = 480; // the long side of the display and thumbnail images
const SECS = 1.6; // per face when it plays

export function createFaces({ D, media, esc, shown, pics, view }) {
  const born = new Map(D.people.filter((x) => x.born).map((x) => [x.name, x.born]));
  const px = (p, fh, max) => fh * p.h * Math.min(1, max / Math.max(p.w, p.h)); // a face's height in that image, in pixels
  const yr = (p) => p.year || (p.y0 && p.y1 ? (p.y0 + p.y1) / 2 : null);
  const span = (p) => (p.year ? 0 : p.y0 && p.y1 ? p.y1 - p.y0 : 99);

  // how old someone is in a photo: what was written down, else from the year they were born
  function age(p, n) {
    if (p.ages && p.ages[n] != null) return { a: p.ages[n], about: false };
    const b = born.get(n), y = yr(p);
    if (!b || y == null || span(p) > 3) return null;
    const a = Math.round(y - b);
    return a >= 0 ? { a, about: span(p) > 0 } : null;
  }

  // every marked face of someone that's big and clear enough to show on its own
  function facesOf(n) {
    const out = [];
    for (const p of pics()) {
      const s = p.spots?.[n], fh = p.face_h?.[n];
      if (!s || !fh || p.rot) continue;
      const big = px(p, fh, DMAX);
      if (big < 60) continue;
      out.push({ p, n, x: s[0], y: s[1], fh, big });
    }
    return out;
  }

  // one face cut out of its photo: the face fills 40% of the square, centred
  function crop(f, cls = '', size = 'd') {
    const h = 40 / f.fh, w = h * (f.p.w / f.p.h);
    const st = `width:${w.toFixed(2)}%;height:${h.toFixed(2)}%;left:${(50 - f.x * w).toFixed(2)}%;top:${(50 - f.y * h).toFixed(2)}%`;
    return `<span class="fc ${cls}"><img data-id="${f.p.id}" data-size="${size}" style="${st}" alt=""></span>`;
  }
  function fill(root) {
    $$('.fc img:not([src])', root).forEach((im) => media(im.dataset.id, im.dataset.size).then((u) => { im.src = u; im.onload = () => im.classList.add('in'); }));
  }
  // their clearest face, for a small round picture
  function best(n) {
    const all = facesOf(n);
    if (!all.length) return null;
    const f = all.reduce((a, b) => (b.big > a.big ? b : a));
    return { ...f, size: px(f.p, f.fh, TMAX) >= 70 ? 't' : 'd' };
  }

  // who someone appears with most, and in how many photos
  function often(n, k = 8) {
    const c = new Map();
    for (const p of pics()) {
      const ppl = p.people || [];
      if (!ppl.includes(n)) continue;
      for (const m of ppl) if (m !== n) c.set(m, (c.get(m) || 0) + 1);
    }
    return [...c].filter(([, v]) => v >= 2).sort((a, b) => b[1] - a[1]).slice(0, k).map(([name, count]) => ({ name, count }));
  }

  // growing up: one face a year (the clearest), in time order; at most 80, spread evenly
  function frames(n) {
    const by = new Map();
    for (const f of facesOf(n)) {
      if (yr(f.p) == null) continue;
      const k = f.p.year || f.p.when;
      const o = by.get(k);
      if (!o || span(f.p) < span(o.p) || (span(f.p) === span(o.p) && f.big > o.big)) by.set(k, f);
    }
    let out = [...by.values()].sort((a, b) => (a.p.sort || yr(a.p)) - (b.p.sort || yr(b.p)));
    if (out.length > 80) { const step = out.length / 80; out = Array.from({ length: 80 }, (_, i) => out[Math.floor(i * step)]); }
    return out;
  }
  // the same age: for each age both of them have a clear face at, the clearest of each
  function pairs(n, m) {
    const at = (who) => {
      const r = new Map();
      for (const f of facesOf(who)) {
        const g = age(f.p, who);
        if (!g) continue;
        const o = r.get(g.a);
        if (!o || (o.g.about && !g.about) || (o.g.about === g.about && f.big > o.big)) r.set(g.a, { ...f, g });
      }
      return r;
    };
    const A = at(n), B = at(m);
    return [...A.keys()].filter((a) => B.has(a)).sort((a, b) => a - b).map((a) => [A.get(a), B.get(a)]);
  }
  const canCompare = (n) => born.has(n) && facesOf(n).some((f) => age(f.p, n));
  const compareWith = (n) => D.people.filter((x) => x.name !== n && canCompare(x.name) && pairs(n, x.name).length).map((x) => x.name);

  // ---------------------------------------------------------------- the flip-through
  const el = document.createElement('div');
  el.className = 'fx';
  el.hidden = true;
  el.setAttribute('role', 'dialog');
  el.innerHTML = `<button class="fx-x" aria-label="Close">✕</button>
    <header><h2></h2><p class="fx-sub"></p></header>
    <div class="fx-stage"></div>
    <div class="fx-ctl"><button data-a="prev" aria-label="Back">‹</button><button data-a="play" aria-label="Pause">❚❚</button><button data-a="next" aria-label="Next">›</button>
      <input type="range" min="0" value="0" aria-label="Where in time"></div>
    <label class="fx-cmp">See them at the same age as <select></select></label>
    <div class="fx-strip"></div>`;
  document.body.appendChild(el);
  let list = [], i = 0, timer = null, who = null, other = null;

  function slide(k) {
    i = (k + list.length) % list.length;
    const item = list[i], two = Array.isArray(item);
    const cols = two ? item : [item];
    const stage = $('.fx-stage', el);
    // each column keeps two layers so one face fades into the next
    if (stage.children.length !== cols.length) stage.innerHTML = cols.map(() => '<figure><div class="fx-pic"></div><figcaption></figcaption></figure>').join('');
    cols.forEach((f, c) => {
      const fig = stage.children[c], pic = $('.fx-pic', fig);
      const old = $$('.fc', pic);
      pic.insertAdjacentHTML('beforeend', crop(f, 'big'));
      const now = pic.lastElementChild;
      now.onclick = () => { stop(); view(f.p.id, f.n); };
      const im = $('img', now);
      media(f.p.id, 'd').then((u) => { im.src = u; im.onload = () => { now.classList.add('in'); setTimeout(() => old.forEach((o) => o.remove()), 1200); }; });
      const g = age(f.p, f.n), when = f.p.year || f.p.when || '';
      $('figcaption', fig).innerHTML = two
        ? `<b>${esc(shown(f.n))}</b><span>${esc(String(when))}</span>`
        : `<b>${esc(String(when))}${g ? ` · ${g.about ? 'about ' : ''}${g.a} years old` : ''}</b><span>${esc(f.p.caption || '')}</span>`;
    });
    if (two) $('.fx-sub', el).textContent = `At ${age(item[0].p, item[0].n).a}`;
    $('input', el).value = i;
    $$('.fx-strip .fc', el).forEach((s, k2) => s.classList.toggle('on', k2 === i));
    $$('.fx-strip .fc', el)[i]?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
    // the next few, so they're ready when it gets there
    for (let k2 = 1; k2 <= 3; k2++) { const nx = list[(i + k2) % list.length]; (Array.isArray(nx) ? nx : [nx]).forEach((f) => media(f.p.id, 'd')); }
  }
  const playing = () => !!timer;
  function play() { stop(); timer = setInterval(() => { if (i === list.length - 1) return stop(); slide(i + 1); }, SECS * 1000); $('[data-a=play]', el).textContent = '❚❚'; }
  function stop() { clearInterval(timer); timer = null; $('[data-a=play]', el).textContent = '▶'; }

  function load(n, m) {
    who = n; other = m || null;
    list = other ? pairs(who, other) : frames(who);
    $('h2', el).textContent = other ? `${shown(who)} and ${shown(other)} at the same age` : `${shown(who)}, growing up`;
    $('.fx-sub', el).textContent = other ? '' : `${list.length} faces${list.length ? `, ${list[0].p.year || list[0].p.when} to ${list.at(-1).p.year || list.at(-1).p.when}` : ''}`;
    const sel = $('select', el), opts = canCompare(who) ? compareWith(who) : [];
    $('.fx-cmp', el).hidden = !opts.length;
    sel.innerHTML = `<option value="">no one, just ${esc(shown(who))}</option>` + opts.map((o) => `<option value="${esc(o)}"${o === other ? ' selected' : ''}>${esc(shown(o))}</option>`).join('');
    sel.onchange = () => load(who, sel.value);
    $('input', el).max = Math.max(0, list.length - 1);
    $('.fx-stage', el).innerHTML = '';
    $('.fx-strip', el).innerHTML = list.map((it) => crop(Array.isArray(it) ? it[0] : it, 'small', 't')).join('');
    fill($('.fx-strip', el));
    $$('.fx-strip .fc', el).forEach((s, k) => (s.onclick = () => { stop(); slide(k); }));
    el.classList.toggle('two', !!other);
    if (!list.length) { $('.fx-stage', el).innerHTML = '<p class="none">No clear faces to show yet.</p>'; return; }
    slide(0);
    play();
  }
  function open(n, m) {
    el.hidden = false;
    document.body.classList.add('noscroll');
    load(n, m);
  }
  function close() { stop(); el.hidden = true; document.body.classList.remove('noscroll'); $('.fx-stage', el).innerHTML = ''; }

  $('.fx-x', el).onclick = close;
  $('[data-a=prev]', el).onclick = () => { stop(); slide(i - 1); };
  $('[data-a=next]', el).onclick = () => { stop(); slide(i + 1); };
  $('[data-a=play]', el).onclick = () => (playing() ? stop() : (i === list.length - 1 && slide(0), play()));
  $('input', el).oninput = (e) => { stop(); slide(+e.target.value); };
  document.addEventListener('keydown', (e) => {
    if (el.hidden || !document.getElementById('viewer').hidden) return;
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowRight') { stop(); slide(i + 1); }
    else if (e.key === 'ArrowLeft') { stop(); slide(i - 1); }
    else if (e.key === ' ') { e.preventDefault(); $('[data-a=play]', el).click(); }
  });

  return { often, best, crop, fill, open, close, frames: (n) => frames(n).length, canCompare, compareWith };
}
