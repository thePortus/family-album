// The family tree: who is whose parent, partner, brother or sister. Tap someone to connect another person to them.
// Connections are lists of names on each person (parents, partners, siblings) and travel like every other change.
const W = 136, H = 180, FACE = 92, NEAR = 14, GAP = 30, ROW = 96; // a card, the space inside a couple, between families, between rows
const uniq = (a) => [...new Set(a)];

// ------------------------------------------------------------------ who is connected to whom
// info: Map(name -> {parents, partners, siblings, born}). A partner or sibling link counts from either side.
export function relations(info) {
  const R = { parents: new Map(), children: new Map(), partners: new Map(), siblings: new Map() };
  const add = (m, a, b) => { if (a === b) return; if (!m.has(a)) m.set(a, new Set()); m.get(a).add(b); };
  for (const [n, x] of info) {
    for (const p of x.parents || []) { add(R.parents, n, p); add(R.children, p, n); }
    for (const p of x.partners || []) { add(R.partners, n, p); add(R.partners, p, n); }
    for (const p of x.siblings || []) { add(R.siblings, n, p); add(R.siblings, p, n); }
  }
  const of = (k) => (n) => [...(R[k].get(n) || [])];
  const g = { parents: of('parents'), children: of('children'), partners: of('partners'), linked: null };
  g.linked = (n) => of('siblings')(n).filter((m) => !g.parents(m).some((p) => R.parents.get(n)?.has(p))); // once they share a parent, the link has done its job
  g.siblings = (n) => uniq([...g.parents(n).flatMap(g.children), ...g.linked(n)]).filter((x) => x !== n);
  g.near = (n) => [...g.parents(n), ...g.children(n), ...g.partners(n), ...g.linked(n)];
  const walk = (next) => (n) => { const seen = new Set(), todo = [n]; while (todo.length) for (const m of next(todo.pop())) if (!seen.has(m)) { seen.add(m); todo.push(m); } return seen; };
  g.ancestors = walk(g.parents);
  g.descendants = walk(g.children);
  g.names = uniq(Object.values(R).flatMap((m) => [...m.keys()]));
  g.groups = []; // separate trees, biggest first
  const done = new Set();
  for (const n of g.names) if (!done.has(n)) { const all = uniq([n, ...walk(g.near)(n)]); all.forEach((m) => done.add(m)); g.groups.push(all); }
  g.groups.sort((a, b) => b.length - a.length);
  return g;
}

// Which row everyone connected to `start` belongs in, counted from theirs: parents one up, children one down.
export function rowsFrom(start, g) {
  const gen = new Map([[start, 0]]), queue = [start];
  while (queue.length) {
    const n = queue.shift(), k = gen.get(n);
    for (const [list, d] of [[g.partners(n), 0], [g.parents(n), -1], [g.children(n), 1], [g.linked(n), 0]]) for (const m of list) if (!gen.has(m)) { gen.set(m, k + d); queue.push(m); }
  }
  return gen;
}
// The same connections, as if only these people were known.
const only = (g, keep) => Object.fromEntries(['parents', 'children', 'partners', 'linked'].map((k) => [k, (n) => g[k](n).filter((m) => keep.has(m))]));

// Long ago, before there were cameras: who to leave out until someone asks. The tree starts at the first row where at
// least half of the parents have a picture: older people show only if they have one too, and in that row the people with
// neither a picture nor children further down wait as well. A few are no trouble: null.
export function longAgo(start, g, pictured) {
  const gen = rowsFrom(start, g), rows = new Map();
  const parent = (n) => g.children(n).some((c) => gen.get(c) > gen.get(n));
  for (const [n, k] of gen) { if (!rows.has(k)) rows.set(k, []); rows.get(k).push(n); }
  const old = [...rows].sort((a, b) => a[0] - b[0]).filter(([, ns]) => ns.some(pictured));
  if (!old.length) return null;
  const most = ([, ns]) => { const ps = ns.filter(parent); return ps.length > 0 && ps.filter(pictured).length * 2 >= ps.length; };
  const top = (old.find(most) || old[0])[0];
  const near = new Set([...gen].filter(([n, k]) => k > top || pictured(n) || (k === top && parent(n))).map(([n]) => n));
  const from = near.has(start) ? start : [...near][0];
  const seen = new Set(rowsFrom(from, only(g, near)).keys());
  return gen.size - seen.size < 6 ? null : { seen, more: gen.size - seen.size };
}

// ------------------------------------------------------------------ where everyone goes
// Rows are generations, couples stand together, and rows are reordered until the fewest lines cross.
export function layout(start, g, born = () => null) {
  const gen = rowsFrom(start, g);
  const people = [...gen.keys()], top = Math.min(...gen.values());
  for (const n of people) gen.set(n, gen.get(n) - top);

  // families: a set of parents and their children; brothers and sisters whose parents aren't known are one without parents
  const fams = new Map();
  for (const n of people) {
    const ps = g.parents(n).sort();
    if (!ps.length) continue;
    const k = JSON.stringify(ps);
    if (!fams.has(k)) fams.set(k, { parents: ps, kids: [] });
    fams.get(k).kids.push(n);
  }
  const families = [...fams.values()], linked = new Set();
  for (const n of people) {
    if (linked.has(n) || !g.linked(n).length) continue;
    const kids = [n]; linked.add(n);
    for (const m of kids) for (const o of g.linked(m)) if (!linked.has(o)) { linked.add(o); kids.push(o); }
    families.push({ parents: [], kids });
  }

  // couples (and people who had a child together) form one unit
  const mate = new Map(people.map((n) => [n, new Set(g.partners(n).filter((m) => gen.get(m) === gen.get(n)))]));
  for (const { parents } of families) for (const a of parents) for (const b of parents) if (a !== b && gen.get(a) === gen.get(b)) mate.get(a).add(b);
  const unitOf = new Map(), units = [];
  for (const n of [...people].sort((a, b) => (born(a) || 9999) - (born(b) || 9999))) {
    if (unitOf.has(n)) continue;
    const all = [n];
    for (const m of all) for (const o of mate.get(m)) if (!all.includes(o)) all.push(o);
    let line = all;
    if (all.length > 2) { // someone with two partners stands between them
      const end = all.find((m) => mate.get(m).size === 1) || all[0];
      line = [end];
      for (let i = 0; i < line.length; i++) for (const o of mate.get(line[i])) if (!line.includes(o)) line.push(o);
      const hub = all.find((m) => mate.get(m).size > 2);
      if (hub) { const rest = all.filter((m) => m !== hub); line = [...rest.slice(0, rest.length >> 1), hub, ...rest.slice(rest.length >> 1)]; }
    }
    const u = { line, gen: gen.get(n), x: 0, w: line.length * W + (line.length - 1) * NEAR };
    units.push(u);
    line.forEach((m) => unitOf.set(m, u));
  }
  const nRows = Math.max(...gen.values()) + 1;
  const at = (n) => { const u = unitOf.get(n); return u.x - u.w / 2 + W / 2 + u.line.indexOf(n) * (W + NEAR); };
  const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
  const upFam = new Map(), downFam = new Map();
  for (const f of families) { f.kids.forEach((k) => upFam.set(k, [...(upFam.get(k) || []), f])); f.parents.forEach((p) => downFam.set(p, [...(downFam.get(p) || []), f])); }
  const above = (n) => (upFam.get(n) || []).map((f) => mean((f.parents.length ? f.parents : f.kids).map(at)));
  const wantUp = (u) => { const v = u.line.flatMap((n) => above(n).map((x) => x - (at(n) - u.x))); return v.length ? mean(v) : null; };
  const wantDown = (u) => { const v = uniq(u.line.flatMap((n) => downFam.get(n) || [])).map((f) => mean(f.kids.map(at)) - (mean(f.parents.map(at)) - u.x)); return v.length ? mean(v) : null; };

  // Keep a row's order and get everyone as close as possible to where they'd like to be, without overlapping.
  function place(row, want) {
    const blocks = [];
    let off = 0;
    row.forEach((u, i) => {
      if (i) off += (row[i - 1].w + u.w) / 2 + GAP;
      const t = want(u);
      blocks.push({ list: [[u, off]], sum: ((t ?? u.x) - off) * (t == null ? 0.05 : 1), n: t == null ? 0.05 : 1 });
      while (blocks.length > 1 && blocks.at(-2).sum / blocks.at(-2).n > blocks.at(-1).sum / blocks.at(-1).n) {
        const b = blocks.pop(), a = blocks.at(-1);
        a.list.push(...b.list); a.sum += b.sum; a.n += b.n;
      }
    });
    for (const b of blocks) for (const [u, o] of b.list) u.x = b.sum / b.n + o;
  }
  const crossings = (rows) => {
    let c = 0;
    for (let k = 0; k < rows.length; k++) {
      const e = families.filter((f) => f.parents.length && gen.get(f.kids[0]) === k).flatMap((f) => f.kids.map((x) => [mean(f.parents.map(at)), at(x)]));
      for (let i = 0; i < e.length; i++) for (let j = 0; j < i; j++) if ((e[i][0] - e[j][0]) * (e[i][1] - e[j][1]) < -1) c++;
    }
    return c;
  };
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  let best = null;
  for (let tries = 0; tries < 12; tries++) {
    const rows = Array.from({ length: nRows }, (_, k) => units.filter((u) => u.gen === k));
    for (const row of rows) { if (tries) for (let i = row.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [row[i], row[j]] = [row[j], row[i]]; } row.forEach((u) => { u.x = 0; }); place(row, () => null); }
    for (let pass = 0; pass < 14; pass++) {
      const down = pass % 2 === 0, want = down ? wantUp : wantDown;
      for (const row of down ? rows : [...rows].reverse()) {
        if (down) for (const u of row) { // each half of a couple stands on the side of their own parents
          const l = above(u.line[0]), r = above(u.line.at(-1));
          if (u.line.length > 1 && l.length && r.length && mean(l) > mean(r)) u.line.reverse();
        }
        const key = new Map(row.map((u) => [u, want(u) ?? u.x]));
        row.sort((a, b) => key.get(a) - key.get(b));
        place(row, want);
      }
    }
    for (let i = 0; i < 16; i++) { // same order, better spacing
      for (const row of rows) place(row, (u) => { const v = [wantUp(u), wantDown(u)].filter((x) => x != null); return v.length ? mean(v) : null; });
    }
    const spread = Math.max(...units.map((u) => u.x + u.w / 2)) - Math.min(...units.map((u) => u.x - u.w / 2));
    const score = crossings(rows) * 1e5 + spread;
    if (!best || score < best.score - 1) best = { score, pos: units.map((u) => [u, u.x, [...u.line]]) };
  }
  for (const [u, x, line] of best.pos) { u.x = x; u.line = line; }
  const left = Math.min(...units.map((u) => u.x - u.w / 2));
  const pos = new Map(people.map((n) => [n, { x: at(n) - left, y: gen.get(n) * (H + ROW), gen: gen.get(n) }]));

  // lines: couples side by side, then down to a bar over the children; bars that would touch get their own height
  const lines = [], byRow = new Map();
  for (const u of units) for (let i = 1; i < u.line.length; i++) if (mate.get(u.line[i]).has(u.line[i - 1])) lines.push({ d: `M${pos.get(u.line[i - 1]).x} ${pos.get(u.line[i]).y + FACE / 2}H${pos.get(u.line[i]).x}`, k: 'pair' });
  for (const f of families) {
    const xs = f.kids.map((k) => pos.get(k).x), y = Math.min(...f.kids.map((k) => pos.get(k).y));
    f.px = f.parents.length ? mean(f.parents.map((p) => pos.get(p).x)) : mean(xs);
    f.y = y; f.a = Math.min(f.px, ...xs); f.b = Math.max(f.px, ...xs);
    byRow.set(y, [...(byRow.get(y) || []), f]);
  }
  for (const list of byRow.values()) {
    const lanes = [];
    for (const f of list.sort((p, q) => p.a - q.a)) {
      let i = lanes.findIndex((end) => end < f.a - 8);
      if (i < 0) i = lanes.push(0) - 1;
      lanes[i] = f.b;
      const bar = f.y - 26 - (f.parents.length ? (i % 5) * 11 : -12);
      if (f.parents.length) {
        const from = Math.max(...f.parents.map((p) => pos.get(p).y)) + (f.parents.length > 1 ? FACE / 2 : H);
        lines.push({ d: `M${f.px} ${from}V${bar}`, k: 'kid' });
      }
      if (f.b > f.a) lines.push({ d: `M${f.a} ${bar}H${f.b}`, k: f.parents.length ? 'kid' : 'sib' });
      for (const k of f.kids) lines.push({ d: `M${pos.get(k).x} ${bar}V${pos.get(k).y}`, k: f.parents.length ? 'kid' : 'sib' });
    }
  }
  return { pos, lines, w: Math.max(...[...pos.values()].map((p) => p.x)) + W / 2, h: nRows * (H + ROW) - ROW };
}

// ------------------------------------------------------------------ the page
export function createTree({ D, help, media, esc, photosOf, showPerson, openSheet, closeSheet, fileUrl }) {
  const shown = (n) => (D.site.display || {})[n] || n; // the name someone goes by
  const H = D.site.history; // Mike's family history: credited at the top, and a download
  const { kin } = help;
  const get = (n, f) => kin.get(n, f);
  const el = document.createElement('div');
  el.className = 'tree';
  el.hidden = true;
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', 'Family tree');
  document.body.append(el);
  let g, sel = null, root = null, zoom = 0, undo = [], said = '', older = false, added = [];
  const and = (a) => (a.length > 1 ? `${a.slice(0, -1).join(', ')} and ${a.at(-1)}` : a[0] || '');
  const score = (p) => (p.people.length - 1) * 2 + (p.kind === 'portrait' ? 0 : p.kind === 'snapshot' || p.kind === 'group' ? 1 : 9);
  const face = (n) => {
    const id = kin.people.get(n)?.photo, all = pictures(n).filter((p) => p.id === id || p.people.length < 9 || p.spots?.[n]); // in a crowd, only if we know which one they are
    const photos = all.filter((p) => p.id === id || (p.kind !== 'document' && p.kind !== 'art')), ps = photos.length ? photos : all; // not a painting they made, or a letter
    // a picture chosen for them, else the one with the fewest other people in it
    return ps.find((p) => p.id === id) || ((best) => best[best.length >> 1])(ps.filter((p) => score(p) === Math.min(...ps.map(score))));
  };
  const circle = (n) => {
    const p = face(n), at = p?.spots?.[n];
    if (!p) return `<i>${esc([...n][0].toUpperCase())}</i>`;
    if (!at) return `<img data-id="${p.id}" alt="">`;
    // close in on them: the more people in the picture, the closer
    const z = Math.min(3.6, 1 + (p.people.length - 1) * 0.4), short = Math.min(p.w, p.h);
    const side = (len, c) => { const k = (len / short) * z; return [k * 100, Math.min(0, Math.max(1 - k, 0.5 - c * k)) * 100].map((v) => `${v.toFixed(1)}%`); };
    const [w, x] = side(p.w, at[0]), [h, y] = side(p.h, at[1]);
    return `<i class="crop"><img data-id="${p.id}" alt="" style="width:${w};height:${h};left:${x};top:${y}"></i>`;
  };
  const pictures = (n) => photosOf(n).filter((p) => !p.record); // a census page is no portrait
  const life = (x) => (x?.born && x.died ? `${x.born}–${x.died}` : x?.born ? `born ${x.born}` : x?.died ? `died ${x.died}` : '');
  const fill = (box) => box.querySelectorAll('img[data-id]').forEach((im) => media(im.dataset.id, 't').then((u) => (im.src = u)));

  // ---------------------------------------------------------------- changing it
  function put(list) { // [[name, field, value]...], as one step that Undo takes back
    const before = list.map(([n, f]) => [n, f, [...get(n, f)]]);
    list.forEach(([n, f, v]) => kin.put(n, f, v));
    return before;
  }
  function change(text, ...steps) {
    const back = [], had = new Set(g.names);
    for (const s of steps) back.unshift(...put(s()).reverse());
    undo.push(back);
    said = text;
    kin.done();
    added = relations(kin.people).names.filter((m) => !had.has(m));
    draw(true);
  }
  const withParent = (kid, p) => () => { const v = get(kid, 'parents'); return v.includes(p) || v.length > 1 ? [] : [[kid, 'parents', [...v, p]]]; };
  const both = (f, a, b) => () => [[a, f, uniq([...get(a, f), b])], [b, f, uniq([...get(b, f), a])]];
  const without = (f, a, b) => () => [[a, f, get(a, f).filter((x) => x !== b)], [b, f, get(b, f).filter((x) => x !== a)]];

  // kind -> what to call it, who can't be picked and why, extra questions, and what to save
  const KINDS = {
    parent: {
      title: (n) => `Who is a parent of ${n}?`, button: 'A parent',
      no: (n, m) => (g.descendants(n).has(m) ? `is ${n}’s descendant` : ''),
      ask: (n) => { const k = g.siblings(n).filter((s) => g.parents(s).length < 2); return k.length ? [{ label: `Also the parent of ${and(k)}`, on: true, key: 'sibs', list: k }] : []; },
      save: (n, m, a) => [withParent(n, m), ...(a.sibs || []).filter((s) => s !== m).map((s) => withParent(s, m))],
      said: (n, m) => `${m} is now ${n}’s parent.`,
    },
    partner: {
      title: (n) => `Who is ${n} married to, or with?`, button: 'A husband, wife or partner',
      no: () => '',
      ask: (n) => { const k = g.children(n).filter((s) => g.parents(s).length < 2); return k.length ? [{ label: `Also the parent of ${and(k)}`, on: true, key: 'kids', list: k }] : []; },
      save: (n, m, a) => [both('partners', n, m), ...(a.kids || []).filter((k) => k !== m).map((k) => withParent(k, m))],
      said: (n, m) => `${n} and ${m} are now a couple.`,
    },
    child: {
      title: (n) => `Who is a child of ${n}?`, button: 'A child',
      no: (n, m) => (g.ancestors(n).has(m) ? `is ${n}’s ancestor` : g.parents(m).length > 1 ? 'already has two parents' : ''),
      ask: (n) => g.partners(n).map((p, i, all) => ({ label: `${p} is the other parent`, on: all.length === 1, key: 'other', list: [p], one: true })),
      save: (n, m, a) => [withParent(m, n), ...(a.other || []).filter((p) => p !== m).map((p) => withParent(m, p))],
      said: (n, m) => `${m} is now ${n}’s child.`,
    },
    sibling: {
      title: (n) => `Who is a brother or sister of ${n}?`, button: 'A brother or sister',
      no: (n, m) => (g.ancestors(n).has(m) ? `is ${n}’s ancestor` : g.descendants(n).has(m) ? `is ${n}’s descendant` : ''),
      ask: (n) => (g.parents(n).length ? [{ label: `${g.parents(n).length > 1 ? 'Same parents' : 'Same parent'}: ${and(g.parents(n))}`, on: true, key: 'same', list: [1] }] : []),
      save: (n, m, a) => {
        // Parents say it best. Without any to share, or for a half brother or sister, keep the link itself.
        const ps = a.same ? g.parents(n) : g.parents(n).length ? [] : g.parents(m);
        const to = a.same ? m : n, steps = ps.map((p) => withParent(to, p));
        const shares = ps.length && ps.some((p) => g.parents(to).includes(p) || g.parents(to).length < 2);
        return shares ? steps : [both('siblings', n, m)];
      },
      said: (n, m) => `${n} and ${m} are now siblings.`,
    },
  };
  const LINKS = { parent: 'parents', partner: 'partners', child: 'children', sibling: 'siblings' };
  function remove(kind, n, m) {
    if (kind === 'parent') change(`${m} is no longer ${n}’s parent.`, () => [[n, 'parents', get(n, 'parents').filter((x) => x !== m)]]);
    if (kind === 'child') change(`${m} is no longer ${n}’s child.`, () => [[m, 'parents', get(m, 'parents').filter((x) => x !== n)]]);
    if (kind === 'partner') change(`${n} and ${m} are no longer a couple.`, without('partners', n, m));
    if (kind === 'sibling') change(`${n} and ${m} are no longer siblings.`, without('siblings', n, m));
  }

  // ---------------------------------------------------------------- picking someone
  function pick({ title, no = () => '', ask = [], fresh = true, chosen }) {
    const body = document.querySelector('#sheet .sheet-body');
    const all = uniq([...D.people.map((x) => x.name), ...g.names]);
    body.innerHTML = `<div class="help pick"><h2>${esc(title)}</h2>
      ${ask.map((a, i) => `<label class="tick"><input type="checkbox" data-i="${i}"${a.on ? ' checked' : ''}> ${esc(a.label)}</label>`).join('')}
      <input class="find" type="text" autocomplete="off" autocapitalize="words" spellcheck="false" placeholder="${fresh ? 'Type a name, or pick someone below' : 'Type a name'}" aria-label="Name">
      <div class="people"></div></div>`;
    const input = body.querySelector('.find'), box = body.querySelector('.people');
    body.querySelectorAll('.tick input').forEach((c) => (c.onchange = () => { if (c.checked && ask[c.dataset.i].one) body.querySelectorAll('.tick input').forEach((o) => { if (o !== c && ask[o.dataset.i].one) o.checked = false; }); }));
    const go = (m) => {
      const a = {};
      body.querySelectorAll('.tick input').forEach((c) => { if (c.checked) a[ask[c.dataset.i].key] = ask[c.dataset.i].list; });
      closeSheet();
      chosen(m, a);
    };
    const show = () => {
      const typed = input.value.trim().replace(/\s+/g, ' '), t = typed.toLowerCase();
      const hits = all.filter((n) => !t || n.toLowerCase().includes(t) || kin.people.get(n)?.full?.toLowerCase().includes(t)).map((n) => [n, no(n)]).filter(([, why]) => why !== null)
        .sort((a, b) => !!a[1] - !!b[1] || (t ? b[0].toLowerCase().startsWith(t) - a[0].toLowerCase().startsWith(t) : 0)).slice(0, 48);
      box.innerHTML = `${fresh && typed && !all.some((n) => n.toLowerCase() === t) ? `<button class="new"><i>+</i><b>Add “${esc(typed)}”</b><span>someone new</span></button>` : ''}${hits.map(([n, why]) => {
        const x = kin.people.get(n) || {};
        return `<button data-n="${esc(n)}"${why ? ' disabled' : ''}>${circle(n)}<b>${esc(n)}</b><span>${esc(why || x.about || life(x))}</span></button>`;
      }).join('')}`;
      fill(box);
      box.querySelectorAll('button[data-n]').forEach((b) => (b.onclick = () => go(b.dataset.n)));
      if (box.querySelector('.new')) box.querySelector('.new').onclick = () => go(typed.slice(0, 100));
    };
    input.oninput = show;
    show();
    openSheet();
  }
  function connect(kind) {
    const K = KINDS[kind], n = sel, have = new Set(g[LINKS[kind]](n));
    pick({
      title: K.title(n), ask: K.ask(n),
      no: (m) => (m === n || have.has(m) ? null : kind !== 'partner' && g.partners(n).includes(m) ? `is with ${n}` : K.no(n, m)),
      chosen: (m, a) => change(K.said(n, m), ...K.save(n, m, a)),
    });
  }
  function choosePicture(n) {
    const body = document.querySelector('#sheet .sheet-body'), ps = pictures(n);
    body.innerHTML = `<div class="help"><h2>A picture for ${esc(n)}</h2><div class="faces">${ps.slice(0, 120).map((p) => `<button data-p="${p.id}" aria-label="${esc(p.caption || p.when || 'photo')}"><img data-id="${p.id}" alt=""></button>`).join('')}</div></div>`;
    fill(body);
    body.querySelectorAll('.faces button').forEach((b) => (b.onclick = () => { closeSheet(); kin.put(n, 'photo', b.dataset.p); kin.done(); draw(); }));
    openSheet();
  }

  // ---------------------------------------------------------------- drawing it
  function select(n) { sel = n; said = ''; draw(true); }
  function draw(centre = false) {
    g = relations(kin.people);
    const hub = (names) => [...names].sort((a, b) => g.near(b).length - g.near(a).length)[0], born = (n) => kin.people.get(n)?.born;
    const cut = (group) => longAgo(hub(group), g, (n) => !!face(n));
    if (sel) root = sel;
    if (!root || (root !== sel && !g.names.includes(root))) root = g.groups[0] ? hub(cut(g.groups[0])?.seen || g.groups[0]) : null;
    const group = g.groups.find((x) => x.includes(root)) || (root ? [root] : []);
    const others = g.groups.filter((x) => x !== group);
    const old = el.querySelector('.t-pane'), was = old && { x: old.scrollLeft, y: old.scrollTop };
    const split = root ? cut(group) : null;
    if (split && [root, ...added].some((m) => group.includes(m) && !split.seen.has(m))) older = true; // never hide who was just picked or added
    added = [];
    const L = !root ? null : split && !older ? layout(hub(split.seen), only(g, split.seen), born) : layout(hub(group), g, born);
    const n = help.unsent();
    const x = sel && (kin.people.get(sel) || {}), count = sel ? pictures(sel).length : 0, papers = sel ? photosOf(sel).length - count : 0;
    const some = (k, w) => (k === 1 ? `the ${w}` : `${k} ${w}s`);
    const row = (label, kind, names) => (names.length ? `<p class="t-row"><span>${label}</span>${names.map((m) => `<span class="t-link"><button data-go="${esc(m)}">${esc(shown(m))}</button>${kind === 'sibling' && !g.linked(sel).includes(m) ? '' : `<button class="x" data-kind="${kind}" data-m="${esc(m)}" aria-label="Remove ${esc(m)}">✕</button>`}</span>`).join('')}</p>` : '');
    el.innerHTML = `<div class="t-head"><button class="back">‹ Back to the album</button><h2>Family tree</h2>
        <button class="find-one">Find someone</button>${split ? `<button class="older" aria-pressed="${older}">${older ? 'Hide' : 'Show'} older generations</button>` : ''}${undo.length ? '<button class="undo">Undo</button>' : ''}${n ? `<button class="out">${n} to send</button>` : ''}
        ${H ? `<p class="t-credit"><span class="long">Much of this tree comes from <i>${esc(H.title)}</i>, ${esc(H.by)}’s history of the family${H.when ? ` (${esc(H.when)})` : ''}.</span><span class="short">From ${esc(H.by)}’s <i>${esc(H.title)}</i>.</span> <button class="get-history">Download it</button><span class="t-credit-msg" role="status"></span></p>` : ''}</div>
      ${others.length ? `<div class="t-others"><span>Not connected yet:</span>${others.map((o, i) => `<button data-o="${i}">${esc(o[0])}${o.length > 1 ? ` and ${o.length - 1} more` : ''}</button>`).join('')}</div>` : ''}
      <div class="t-pane${split && !older ? ' up' : ''}">${L ? `<div class="t-size"><div class="t-map" style="width:${L.w}px;height:${L.h}px"><svg width="${L.w}" height="${L.h}" aria-hidden="true">${L.lines.map((l) => `<path class="${l.k}" d="${l.d}"/>`).join('')}</svg>
        ${split && !older ? [...L.pos].filter(([m]) => g.parents(m).some((q) => !split.seen.has(q))).map(([m, p]) => `<button class="t-up" data-up="${esc(m)}" aria-label="Show ${esc(m)}’s parents and earlier family" style="left:${p.x - W / 2}px;top:${p.y - 50}px">↑ Earlier family</button>`).join('') : ''}
        ${[...L.pos].map(([m, p]) => `<button class="t-card${m === sel ? ' on' : ''}" data-go="${esc(m)}" aria-pressed="${m === sel}" style="left:${p.x - W / 2}px;top:${p.y}px">${circle(m)}<b>${esc(shown(m).replace(/ \(.*\)$/, ''))}</b><span>${life(kin.people.get(m))}</span></button>`).join('')}</div></div>`
    : '<p class="none">Nobody is connected yet. Tap “Find someone” to start with one person, then add their family.</p>'}</div>
      ${L ? '<div class="t-zoom"><button data-z="1.25" aria-label="Bigger">+</button><button data-z="0.8" aria-label="Smaller">−</button><button data-z="0" class="fit">Fit</button></div>' : ''}
      ${sel ? `<div class="t-panel"><button class="shut" aria-label="Close">✕</button>
        <div class="t-who">${circle(sel)}<div><h3>${esc(shown(sel))}</h3><p>${esc([x.full !== sel && x.full || (shown(sel) !== sel && sel), x.about, life(x)].filter(Boolean).join(' · '))}</p>
          <p class="t-do">${count || papers ? `<button data-do="see">See ${[count && some(count, 'photo'), papers && some(papers, 'record')].filter(Boolean).join(' and ')}</button>` : ''}${count > 1 ? '<button data-do="face">Change picture</button>' : ''}<button data-do="edit">Edit details</button></p></div></div>
        ${x.bio ? x.bio.split(/\n+/).map((t) => `<p class="t-bio">${esc(t)}</p>`).join('') : ''}
        ${row('Parents', 'parent', g.parents(sel))}${row('Married to or with', 'partner', g.partners(sel))}${row('Brothers and sisters', 'sibling', g.siblings(sel))}${row('Children', 'child', g.children(sel))}
        <p class="t-add"><span>Add</span>${Object.entries(KINDS).filter(([k]) => k !== 'parent' || g.parents(sel).length < 2).map(([k, K]) => `<button data-add="${k}">${K.button}</button>`).join('')}</p></div>`
    : L ? '<p class="t-tip">Tap someone to connect more of their family.</p>' : ''}
      <p class="t-said" role="status">${esc(said)}</p>`;
    el.hidden = false;
    document.body.classList.add('desking');
    if (location.hash !== '#tree') history.replaceState(null, '', '#tree');
    fill(el);

    const q = (s) => el.querySelector(s), each = (s, f) => el.querySelectorAll(s).forEach(f);
    const pane = q('.t-pane');
    const aside = () => !!q('.t-panel') && matchMedia('(min-width: 1000px) and (orientation: landscape)').matches; // the panel stands beside the tree
    const fit = () => Math.max(0.14, Math.min(1, (pane.clientWidth - 48) / L.w, (pane.clientHeight - 40 - (parseFloat(pane.style.paddingBottom) || 0)) / L.h));
    const size = (z, hold = true) => {
      const cx = (pane.scrollLeft + pane.clientWidth / 2) / (pane.scrollWidth || 1), cy = (pane.scrollTop + pane.clientHeight / 2) / (pane.scrollHeight || 1);
      zoom = Math.max(0.14, Math.min(1.6, z));
      q('.t-map').style.transform = `scale(${zoom})`;
      Object.assign(q('.t-size').style, { width: `${L.w * zoom}px`, height: `${L.h * zoom}px` });
      if (hold) { pane.scrollLeft = cx * pane.scrollWidth - pane.clientWidth / 2; pane.scrollTop = cy * pane.scrollHeight - pane.clientHeight / 2; }
    };
    const middle = (m) => { // the selected card, in the part of the page the panel doesn't cover
      const c = [...el.querySelectorAll('.t-card')].find((b) => b.dataset.go === m)?.getBoundingClientRect(), r = pane.getBoundingClientRect();
      const p = q('.t-panel')?.getBoundingClientRect(), side = aside();
      const free = (p && !side ? p.top : r.bottom) - r.top, wide = side ? p.left - r.left : r.width;
      if (c) { pane.scrollLeft += c.left + c.width / 2 - r.left - wide / 2; pane.scrollTop += c.top + c.height / 2 - r.top - Math.max(free, 160) / 2; }
    };
    if (L) {
      pane.style.paddingBottom = `${((!aside() && q('.t-panel')?.offsetHeight) || 40) + 40}px`;
      if (aside()) pane.style.paddingRight = `${q('.t-panel').offsetWidth + 40}px`;
      else if (q('.t-panel')) q('.t-zoom').style.bottom = `${q('.t-panel').offsetHeight + 26}px`;
      size(zoom || Math.max(0.75, fit()), false);
      if (was) { pane.scrollLeft = was.x; pane.scrollTop = was.y; }
      if (centre || !was) middle(sel || root);
      each('.t-zoom button', (b) => (b.onclick = () => { size(+b.dataset.z ? zoom * b.dataset.z : fit()); }));
      gestures(pane, q('.t-size'), size, () => zoom);
    }
    q('.back').onclick = leave;
    q('.find-one').onclick = () => pick({ title: 'Who are you looking for?', chosen: select });
    if (q('.get-history')) q('.get-history').onclick = async () => {
      const b = q('.get-history'), msg = q('.t-credit-msg');
      b.disabled = true; msg.textContent = ' Getting it ready…';
      try {
        const a = document.createElement('a');
        a.href = await fileUrl(H.file, H.type);
        a.download = H.name;
        a.click();
        msg.textContent = ' It’s in your downloads.';
      } catch { msg.textContent = ' Sorry, it didn’t download. Try again?'; }
      b.disabled = false;
    };
    if (q('.older')) q('.older').onclick = () => { older = !older; said = ''; if (!older && !split.seen.has(root)) { sel = null; root = hub(split.seen); } draw(true); };
    each('[data-up]', (b) => (b.onclick = () => { older = true; sel = null; root = b.dataset.up; said = ''; draw(true); }));
    if (q('.undo')) q('.undo').onclick = () => { undo.pop().forEach(([m, f, v]) => kin.put(m, f, v)); said = 'Undone.'; kin.done(); draw(true); };
    if (q('.out')) q('.out').onclick = () => { hide(); help.mine(); };
    each('[data-go]', (b) => (b.onclick = () => select(b.dataset.go)));
    each('[data-o]', (b) => (b.onclick = () => { sel = null; root = others[b.dataset.o][0]; said = ''; draw(true); }));
    each('.x', (b) => (b.onclick = () => remove(b.dataset.kind, sel, b.dataset.m)));
    each('[data-add]', (b) => (b.onclick = () => connect(b.dataset.add)));
    each('[data-do]', (b) => (b.onclick = () => {
      if (b.dataset.do === 'see') { leave(); showPerson(sel); } else if (b.dataset.do === 'face') choosePicture(sel); else help.person(sel, () => draw());
    }));
    if (q('.shut')) q('.shut').onclick = () => { sel = null; said = ''; draw(); };
  }
  // Zoom with two fingers (or a trackpad pinch, or Ctrl and the mouse wheel), keeping the spot under
  // the fingers still; one finger scrolls as usual, and on a computer the tree can be dragged.
  function gestures(pane, box, size, now) {
    const at = (z, x, y) => { // zoom to z with the point (x, y) on screen staying where it is
      const r0 = box.getBoundingClientRect(), z0 = now(), mx = (x - r0.left) / z0, my = (y - r0.top) / z0;
      size(z, false);
      const r1 = box.getBoundingClientRect(), z1 = now();
      pane.scrollLeft += r1.left + mx * z1 - x;
      pane.scrollTop += r1.top + my * z1 - y;
    };
    let pinch = null;
    const two = (e) => { const [a, b] = e.touches; return { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 }; };
    pane.addEventListener('touchstart', (e) => { if (e.touches.length === 2) { const p = two(e); pinch = { ...p, z: now() }; } }, { passive: true });
    pane.addEventListener('touchmove', (e) => {
      if (!pinch || e.touches.length !== 2) return;
      e.preventDefault();
      const p = two(e);
      at(pinch.z * (p.d / pinch.d), p.x, p.y);
      pane.scrollLeft -= p.x - pinch.x; pane.scrollTop -= p.y - pinch.y; // two fingers moving together pan
      pinch.x = p.x; pinch.y = p.y;
    }, { passive: false });
    pane.addEventListener('touchend', (e) => { if (e.touches.length < 2) pinch = null; });
    ['gesturestart', 'gesturechange'].forEach((t) => pane.addEventListener(t, (e) => e.preventDefault())); // Safari: no page zoom
    pane.addEventListener('wheel', (e) => { if (!e.ctrlKey) return; e.preventDefault(); at(now() * Math.exp(-e.deltaY * 0.01), e.clientX, e.clientY); }, { passive: false });
    let drag = null, moved = false;
    pane.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'mouse' || e.button !== 0) return; drag = { x: e.clientX, y: e.clientY, l: pane.scrollLeft, t: pane.scrollTop }; moved = false; });
    gestures.off?.(); // the tree redraws often: one set of page-wide listeners
    const move = (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!moved && Math.hypot(dx, dy) < 6) return;
      moved = true; pane.classList.add('dragging');
      pane.scrollLeft = drag.l - dx; pane.scrollTop = drag.t - dy;
    };
    const up = () => { drag = null; pane.classList.remove('dragging'); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    gestures.off = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    pane.addEventListener('click', (e) => { if (moved) { e.stopPropagation(); e.preventDefault(); moved = false; } }, true); // a drag isn't a tap on a card
  }
  function hide() { el.hidden = true; document.body.classList.remove('desking'); }
  function leave() { hide(); history.replaceState(null, '', location.pathname); }
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || el.hidden || e.defaultPrevented || !document.querySelector('#sheet').hidden) return;
    if (sel) { sel = null; said = ''; draw(); } else leave();
  });
  return { open: (n = null) => { sel = n; root = n || root; undo = []; said = ''; draw(true); } };
}
