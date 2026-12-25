// One box to find anything: names, places, years, occasions, any word in a caption, a story or the writing on a photo,
// and what can be seen in the picture itself (p.seen: a pool, a cake, somebody dancing).
// Every word has to fit. It all runs on this device, over the album as it is now (this device's own changes included).
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const TENS = { twenties: 20, thirties: 30, forties: 40, fifties: 50, sixties: 60, seventies: 70, eighties: 80, nineties: 90 };
const SKIP = new Set('a an and at by for from in of on or the to with where who when is are was were people someone everyone photo photos photograph photographs picture pictures pic pics'.split(' '));

// "Ann’s 65th" -> ann 65th: no accents, no possessives, no punctuation
export const wordsOf = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/['’]s\b/g, '').replace(/['’.]/g, '').split(/[^a-z0-9]+/).filter(Boolean);
const stem = (w) => (w.length < 4 || /(ss|as|us|is)$|\d/.test(w) ? w : w.replace(/ies$|(?<=ch|sh|x|ss|mas)es$|s$/, (end) => (end === 'ies' ? 'y' : '')));

// Everyday words for the same thing, so "kids" finds children. The first in each line stands for them all.
const SAME = new Map(`child children kid kids toddler toddlers|gift gifts present presents|sofa sofas couch couches|bicycle bicycles bike bikes|barbecue bbq grill grills grilling cookout
television televisions tv tvs|dog dogs puppy puppies|cat cats kitten kittens|automobile automobiles car cars|airplane airplanes plane planes|cookie cookies|movie movies|picnic picnics picnicking
boat boats sailboat sailboats motorboat motorboats|baby babies infant infants newborn newborns|woman women lady ladies|man men|eyeglasses glasses|yard yards backyard backyards|hug hugs hugging embracing embrace|kiss kisses kissing
guitar guitars|swim swims swimming swimmer swimmers|motorcycle motorcycles motorbike motorbikes|cemetery cemeteries graveyard grave graves gravestone gravestones headstone headstones tombstone tombstones`
  .split(/[|\n]/).flatMap((l) => l.split(' ').map((w, _, a) => [w, a[0]])));
// Two words that make another thing altogether: a hot dog isn't a dog.
const PAIRS = new Set('hot dog,hot dogs,pool table,pool cue,car seat,baseball cap,baseball caps,baseball hat,water bottle,water bottles,tennis shoes,hot tub,teddy bear,ice cream,high chair,playing cards'.split(','));
const COLORS = new Set('red orange yellow green blue purple pink brown black white gray grey silver gold tan teal striped plaid'.split(' '));
// Things, not doings: a parking lot isn't a park
const WHOLE = new Set('parking stocking painting clothing lighting railing wedding building ceiling evening morning'.split(' '));
// The heart of a word, for what's seen: swimming = swim, dancing = dance
function core(w) {
  if (SAME.has(w)) return SAME.get(w);
  const s = stem(w);
  const cut = s.length > 5 && /[aeiouy].*ing$/.test(s) && !WHOLE.has(s) ? s.slice(0, -3).replace(/([bdgmnpt])\1$/, '$1') : s.length > 4 ? s.replace(/e$/, '') : s;
  return SAME.get(cut) || cut;
}
const pairUp = (words) => { // ['hot', 'dog', 'bun'] -> ['hot dog', 'bun']
  const out = [];
  for (let i = 0; i < words.length; i++) PAIRS.has(`${words[i]} ${words[i + 1]}`) ? out.push(`${words[i]} ${words[++i]}`.replace(/s$/, '')) : out.push(words[i]);
  return out;
};

function apart(a, b, max) { // letters changed, missing, added or swapped between two words
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let two = [], one = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(one[j] + 1, row[j - 1] + 1, one[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], two[j - 2] + 1);
    }
    two = one; one = row;
  }
  return one[b.length];
}

export function createSearch({ D, esc, media, shown, occasions, decadeOf, faces, info, toPerson, toTree, toResults, toPhoto }) {
  const $ = (s, el = document) => el.querySelector(s), $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const photos = () => D.photos.filter((p) => !p.hidden);
  const occ = Object.fromEntries(occasions.map(([k, l]) => [k, `${k} ${l}`]));
  let X = null, box = null, found = null;

  // ---------------------------------------------------------------- what there is to find
  function index() {
    const count = new Map();
    for (const p of photos()) for (const n of p.people || []) count.set(n, (count.get(n) || 0) + 1);
    const people = [...info().values()].map((x) => {
      const names = [wordsOf(x.name), wordsOf(shown(x.name)), wordsOf(x.full)];
      return { n: x.name, x, count: count.get(x.name) || 0, names, name: new Set([...names[0], ...names[1]]), all: new Set(names.flat()) };
    });
    const by = new Map(people.map((q) => [q.n, q]));
    const first = new Set(people.flatMap((q) => [q.names[0][0], q.names[1][0]])), last = new Set(people.flatMap((q) => q.names.map((w) => w.at(-1))));
    const vocab = new Map(); // word -> how often it's used
    const things = new Set(); // every word for what's seen, as written
    const seen = (w) => vocab.set(w, (vocab.get(w) || 0) + 1);
    people.forEach((q) => q.all.forEach(seen));
    const rows = photos().map((p) => {
      const who = [...new Set([...(p.people || []), ...(p.record ? [p.record] : [])])].map((n) => by.get(n)).filter(Boolean);
      const event = wordsOf(p.event), text = [p.caption, p.story, p.writing, p.place, occ[p.occasion]].map(wordsOf);
      // an album that's only a first name says whose pictures they were, not who is in them
      // and one that's only a word (Pool, Yard) says little about each picture: it counts, but apart from the rest
      const album = event.length === 1 && !first.has(event[0]) && !last.has(event[0]) ? event[0] : null;
      if (!album && !event.every((w) => first.has(w) || SKIP.has(w))) text.push(event);
      const month = p.date ? MONTHS[p.date.split('-')[1] - 1] : null;
      const words = new Set(text.flat().map(stem));
      text.flat().forEach(seen);
      if (album) { seen(album); seen('album'); }
      const see = (p.seen || []).map((s) => pairUp(wordsOf(s)));
      see.flat().forEach((w) => { things.add(w); if (!w.includes(' ')) seen(w); });
      const said = text.map(pairUp);
      return { p, who: new Set(who.map((q) => q.n)), names: new Set(who.flatMap((q) => [...q.name])), all: new Set(who.flatMap((q) => [...q.all])), words, album, text: text.map((t) => ` ${t.join(' ')} `), month,
        see: new Set([...see, ...said].flat().map(core)), told: new Set(said.flat().map(core)), lines: [...see, ...said].map((l) => new Set(l.map(core))) };
    });
    MONTHS.forEach(seen);
    return { people, first, last, vocab, things, stems: new Set([...vocab.keys()].map(stem)), rows };
  }

  // ---------------------------------------------------------------- what was asked
  const when = (label, y0, y1) => ({ label, y0, y1,
    test: (r) => (r.p.year ? r.p.year >= y0 && r.p.year <= y1 : y1 - y0 >= 9 && r.p.y0 ? (r.p.y0 + r.p.y1) / 2 >= y0 && (r.p.y0 + r.p.y1) / 2 < y1 + 1 : !!r.p.y0 && r.p.y0 >= y0 - 1 && r.p.y1 <= y1 + 1),
    loose: (r) => !r.p.year && !!r.p.y0 && r.p.y0 <= y1 && r.p.y1 >= y0 });
  function timeOf(w) {
    let m = w.match(/^(1[6-9]\d\d|20\d\d)$/);
    if (m) return when(w, +w, +w);
    m = w.match(/^(1[6-9]\d|20\d)0s$/);
    if (m) return when(w, +`${m[1]}0`, +`${m[1]}9`);
    m = w.match(/^([2-9])0s$/);
    const t = m ? +m[1] * 10 : TENS[w];
    return t ? when(`${1900 + t}s`, 1900 + t, 1909 + t) : null;
  }
  // two or more words that are one person's name
  function personOf(run) {
    const k = run.join(' ');
    let q = X.people.filter((x) => x.names.some((n) => n.join(' ') === k));
    if (!q.length) q = X.people.filter((x) => run.every((w) => x.all.has(w)));
    if (!q.length) return null;
    const names = new Set(q.map((x) => x.n));
    return { label: run.join(' '), test: (r) => [...r.who].some((n) => names.has(n)) || r.text.some((t) => t.includes(` ${k} `)) };
  }
  function wordTerm(w) {
    const s = stem(w), whole = X.stems.has(s), month = MONTHS.find((m) => m === w || (w.length === 3 && m.startsWith(w)));
    const full = X.last.has(w) || !X.first.has(w); // a surname finds everyone who has it; a first name, only those who go by it
    const isName = X.first.has(w) || X.last.has(w);
    const thing = !isName && X.things.has(w) && w !== s && (X.first.has(s) || X.last.has(s)); // the plural of a name, but a thing
    const hit = (set) => set.has(w) || (!thing && set.has(s)) || (!whole && [...set].some((x) => x.startsWith(w)));
    const inText = (r) => hit(full ? r.all : r.names) || hit(r.words) || (!!month && r.month === month);
    // someone's name finds only them, never a thing that goes by the same word
    const c = core(w), said = (r) => inText(r) || (!isName && r.told.has(c));
    const own = (r) => said(r) || (!isName && (r.see.has(c) || (!whole && [...r.see].some((x) => x.startsWith(w)))));
    const inAlbum = (r) => !!r.album && (r.album === w || stem(r.album) === s || (!whole && r.album.startsWith(w)));
    return { label: w, said: (r) => said(r) || inAlbum(r), test: (r) => own(r) || inAlbum(r), apart: own };
  }
  // "red car": the car has to be the red thing. "hot dog": not a dog on a hot day
  function pairTerm(a, b) {
    if (!b || X.first.has(b) || X.last.has(b)) return null;
    const label = `${a} ${b}`, two = pairUp([a, b]);
    const test = two.length === 1 ? (r) => r.see.has(core(two[0])) : COLORS.has(a) && !timeOf(b) ? (r) => r.lines.some((l) => l.has(core(a)) && l.has(core(b))) : null;
    return test && (two.length === 1 || X.rows.some(test)) ? { label, test, said: (r) => r.text.some((t) => t.includes(` ${label} `)) } : null;
  }
  function nearest(w) {
    if (w.length < 4 || /\d/.test(w)) return null;
    const max = w.length >= 7 ? 2 : 1;
    let best = null;
    for (const [v, n] of X.vocab) {
      if (v.length < 4 || v[0] !== w[0] && max === 1) continue;
      const d = apart(w, v, max);
      if (d <= max && (!best || d < best.d || (d === best.d && n > best.n))) best = { v, d, n };
    }
    return best?.v || null;
  }
  function find(text) {
    X ||= index();
    const named = wordsOf(text), only = named.length === 2 && named[1] === 'album' && X.rows.filter((r) => r.album === named[0]);
    if (only?.length) return { text: text.trim(), terms: [{ label: named[0], test: (r) => r.album === named[0] }], rows: only, ids: new Set(only.map((r) => r.p.id)), people: [], fixed: [], around: null, guessed: false, album: null };
    const range = String(text).match(/\b(1[6-9]\d\d|20\d\d)\s*(?:-|–|to)\s*(1[6-9]\d\d|20\d\d)\b/i);
    const terms = [], fixed = [];
    if (range) { const [a, b] = [+range[1], +range[2]].sort(); terms.push(when(`${a}–${b}`, a, b)); }
    const words = wordsOf(range ? text.replace(range[0], ' ') : text).filter((w) => !SKIP.has(w));
    for (let i = 0; i < words.length;) {
      let k = Math.min(4, words.length - i), t = null;
      for (; k > 1 && !t; k--) t = personOf(words.slice(i, i + k));
      if (t) { terms.push(t); i += k + 1; continue; }
      t = pairTerm(words[i], words[i + 1]);
      if (t) { terms.push(t); i += 2; continue; }
      t = timeOf(words[i]) || wordTerm(words[i]);
      if (!t.y0 && !X.rows.some(t.test)) {
        const v = nearest(words[i]);
        if (v) { t = wordTerm(v); fixed.push([words[i], v]); }
      }
      terms.push(t);
      i++;
    }
    const all = (f) => (terms.length ? X.rows.filter((r) => terms.every((t) => f(t)(r))) : []);
    let rows = all((t) => t.test), around = null;
    if (!rows.length && terms.some((t) => t.loose)) { rows = all((t) => t.loose || t.test); if (rows.length) around = terms.find((t) => t.loose).label; }
    // an album named for just that word: on its own line if there's enough without it, else in with the others
    let album = null;
    if (terms.length === 1 && terms[0].apart) {
      const own = rows.filter(terms[0].apart), more = rows.filter((r) => !terms[0].apart(r));
      if (own.length >= 3 && more.length) { rows = own; album = { name: more[0].p.event, word: more[0].album, more: more.length }; }
    }
    const guessed = !around && rows.some((r) => !terms.every((t) => (t.said || t.test)(r))); // found only by what's in the picture
    // people whose names begin with what's typed; the whole name first, then those in the most pictures
    const typed = words.map((w) => fixed.find(([a]) => a === w)?.[1] || w);
    const people = typed.length && !range ? X.people.map((q) => {
      const goesBy = typed.every((w) => [...q.name].some((x) => x.startsWith(w)));
      if (!goesBy && !typed.every((w) => [...q.all].some((x) => x.startsWith(w)))) return null;
      const exact = q.names.some((n) => n.join(' ') === typed.join(' '));
      return { ...q, exact, rank: (exact ? 0 : goesBy ? 1 : 2) + (q.count ? 0 : 3) };
    }).filter(Boolean).sort((a, b) => a.rank - b.rank || b.count - a.count) : [];
    // a name with another word ("Ann christmas") is nobody's name, but that person is still worth offering
    if (!people.length) for (const t of terms) people.push(...X.people.filter((q) => q.count && !people.includes(q) && q.names.some((n) => n.join(' ') === wordsOf(t.label).join(' '))));
    return { text: text.trim(), terms, rows, ids: new Set(rows.map((r) => r.p.id)), people, fixed, around, guessed, album };
  }

  // ---------------------------------------------------------------- the panel
  const note = (f) => [f.fixed.length && `Showing ${f.fixed.map(([a, b]) => `“${esc(b)}” for “${esc(a)}”`).join(', ')}.`,
    f.around && `Nothing is dated exactly ${esc(f.around)}, so these are from around then.`,
    f.guessed && 'Some were picked by what’s in the picture, so a few may not fit.'].filter(Boolean).join(' ');
  const more = (f) => (f.album ? `${f.album.more} more ${f.album.more === 1 ? 'is' : 'are'} in the album called “${esc(f.album.name)}”` : '');
  function ideas() { // things to try, all of them from the album itself
    const [top, next] = X.people.filter((q) => q.count).sort((a, b) => b.count - a.count), c = new Map();
    for (const { p } of X.rows) if (p.place) c.set(p.place, (c.get(p.place) || 0) + 1);
    const place = [...c].sort((a, b) => b[1] - a[1])[0]?.[0];
    const xmas = X.rows.filter(({ p }) => p.occasion === 'christmas' && p.year && p.year < 2000)[0]?.p.year;
    const seen = ['swimming pool', 'birthday cake', 'dog', 'boat', 'dancing'].filter((t) => find(t).rows.length > 5).slice(0, 2);
    return [top && shown(top.n), place, ...seen, xmas && `Christmas ${xmas}`, '1960s', next && `${shown(next.n)} birthday`].filter((t) => t && find(t).rows.length);
  }
  function draw() {
    const text = $('input', box).value, out = $('.sr-out', box);
    $('.sr-clear', box).hidden = !text;
    if (!wordsOf(text).length) {
      found = null;
      out.innerHTML = `<p class="sr-hint">Try a name, a place, a year, or something in the picture. Put them together to narrow it down.</p><div class="sr-ideas">${ideas().map((t) => `<button data-t="${esc(t)}">${esc(t)}</button>`).join('')}</div>`;
      return;
    }
    const f = found = find(text), n = f.rows.length, says = note(f);
    const who = f.people.slice(0, 6);
    // a spread from across the years, not twelve from one party
    const step = Math.max(1, n / 12), order = f.rows.map((r) => r.p).sort((a, b) => a.sort - b.sort), some = Array.from({ length: Math.min(12, n) }, (_, i) => order[Math.floor(i * step)]);
    const twin = (q) => who.some((o) => o !== q && shown(o.n) === shown(q.n)); // two people who go by the same name
    const sub = (q) => [twin(q) && (q.x.about || (q.x.born && `born ${q.x.born}`) || (q.n !== shown(q.n) && q.n)), q.count ? `${q.count.toLocaleString()} photo${q.count === 1 ? '' : 's'}` : 'In the family tree'].filter(Boolean).map(esc).join(' · ');
    out.innerHTML = `${says ? `<p class="sr-note">${says}</p>` : ''}
      ${who.length ? `<div class="sr-who">${who.map((q) => { const b = q.count && faces.best(q.n); return `<button data-n="${esc(q.n)}" data-c="${q.count}">${b ? faces.crop(b, 'chip', b.size) : `<span class="fc chip letter">${esc(shown(q.n)[0])}</span>`}<span><b>${esc(shown(q.n))}</b><small>${sub(q)}</small></span></button>`; }).join('')}</div>` : ''}
      ${n ? `<button class="sr-all">See ${n === 1 ? 'the picture' : `all ${n.toLocaleString()} pictures`}</button><div class="sr-pics">${some.map((p) => `<button data-id="${p.id}" aria-label="${esc(p.caption || p.when || 'photo')}"><img data-id="${p.id}" alt=""></button>`).join('')}</div>` : ''}
      ${f.album ? `<div class="sr-ideas"><button data-t="${esc(f.album.word)} album">${more(f)}</button></div>` : ''}
      ${n ? '' : nothing(f, who.length)}`;
    faces.fill(out);
    $$('.sr-pics img', out).forEach((im) => media(im.dataset.id, 't').then((u) => { im.src = u; }));
  }
  function nothing(f, some) {
    if (!f.terms.length) return some ? '' : '<p class="sr-hint">Try a name, a place, a year, or something in the picture.</p>';
    const each = f.terms.map((t) => [t.label, X.rows.filter((r) => t.test(r) || t.loose?.(r)).length]).filter(([, n]) => n);
    if (f.terms.length === 1 || !each.length) return some ? '' : `<p class="sr-hint">No pictures found for “${esc(f.text)}”.</p>`;
    return `<p class="sr-hint">No picture has all of that. On their own:</p><div class="sr-ideas">${each.map(([t, n]) => `<button data-t="${esc(t)}">${esc(t)} <small>${n.toLocaleString()}</small></button>`).join('')}</div>`;
  }
  const close = () => { if (!box) return; box.remove(); box = null; document.body.classList.remove('noscroll'); };
  function go() {
    if (!found) return;
    const f = found, one = f.people.filter((q) => q.exact);
    if (one.length === 1 && (one[0].count || !f.rows.length)) { close(); return one[0].count ? toPerson(one[0].n) : toTree(one[0].n); }
    if (f.rows.length) { close(); toResults(f.text); }
  }
  function open(text = '') {
    if (box) return;
    X = null; // names and captions may have been changed since last time
    X = index();
    box = document.createElement('div');
    box.className = 'finder';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', 'Search the album');
    box.innerHTML = `<div class="sr-card"><form class="sr-top" role="search"><label><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/></svg>
      <input type="text" enterkeyhint="search" placeholder="Search the album" aria-label="Search the album" autocomplete="off" autocorrect="off" autocapitalize="none" spellcheck="false" maxlength="120"></label>
      <button type="button" class="sr-clear" hidden>Clear</button><button type="button" class="sr-x" aria-label="Close">✕</button></form><div class="sr-out" aria-live="polite"></div></div>`;
    document.body.append(box);
    document.body.classList.add('noscroll');
    const input = $('input', box);
    input.value = text;
    let t;
    input.oninput = () => { clearTimeout(t); t = setTimeout(() => box && draw(), 120); };
    $('form', box).onsubmit = (e) => { e.preventDefault(); clearTimeout(t); draw(); go(); };
    $('.sr-clear', box).onclick = () => { input.value = ''; draw(); input.focus(); };
    box.onclick = (e) => {
      if (e.target === box || e.target.closest('.sr-x')) return close();
      const b = e.target.closest('.sr-out button');
      if (!b) return;
      if (b.dataset.t) { input.value = b.dataset.t; draw(); return; }
      if (b.dataset.n) { close(); return +b.dataset.c ? toPerson(b.dataset.n) : toTree(b.dataset.n); }
      const q = found.text;
      close();
      toResults(q);
      if (b.dataset.id) toPhoto(b.dataset.id);
    };
    box.onkeydown = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    draw();
    input.focus(); // straight away, or phones won't bring up the keyboard
    input.select();
  }

  // the results as a page of the album, with its own address
  function filter(text) {
    X = null;
    const f = find(text), ids = f.ids;
    return { label: `“${f.text}”`, search: f.text, note: `<b>“${esc(f.text)}”</b> ${note(f)}${f.album ? ` <button class="found-more" data-q="${esc(f.album.word)} album">${more(f)}</button>` : ''}`, hash: `search=${encodeURIComponent(f.text)}`, test: (p) => ids.has(p.id) };
  }
  return { open, filter, find: (t) => { X = null; return find(t); }, isOpen: () => !!box };
}
