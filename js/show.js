// Full-screen slideshow: slow pan & zoom, crossfades, a title card at the start of every decade,
// the date and caption on each photo. The album's music (player.js) plays on; ♪ here is its mute.
const MOVES = [
  ['1.02', '0%', '0%', '1.12', '-2%', '-1.5%'],
  ['1.12', '2%', '1%', '1.02', '0%', '0%'],
  ['1.03', '-1.5%', '1%', '1.13', '1.5%', '-1%'],
  ['1.13', '-1%', '-1.5%', '1.03', '1%', '1%'],
];

export function createShow({ media, esc, whenLong, player, noLabels = [], crowd = 0, shown = (n) => n }) {
  const quiet = new Set(noLabels); // labelled only in a crowd: everyone knows who they are
  const NAMES = 'memories:show-names';
  let names = localStorage.getItem(NAMES) !== '0';
  const el = document.createElement('div');
  el.className = 'show';
  el.hidden = true;
  el.innerHTML = `
    <div class="slide"></div><div class="slide"></div>
    <div class="card"><p class="eyebrow"></p><h2></h2><p class="sub"></p></div>
    <div class="cap"><p class="when"></p><p class="txt"></p></div>
    <div class="ui">
      <button data-a="back" aria-label="Previous">‹</button>
      <button data-a="play" class="big" aria-label="Pause or play">❚❚</button>
      <button data-a="fwd" aria-label="Next">›</button>
      <button data-a="names" aria-label="Names on or off" title="Names on or off">Aa</button>
      <button data-a="music" aria-label="Music on or off" hidden>♪</button>
      <button data-a="close" aria-label="Close">✕</button>
    </div>
    <div class="bar"><i></i></div>`;
  document.body.append(el);
  const $ = (s) => el.querySelector(s);
  const slides = [...el.querySelectorAll('.slide')];
  let items = [], i = 0, layer = 0, playing = true, timer = null, tok = 0, idle = null, wake = null;
  const SECS = 6;

  function buildItems(list, start) {
    // a decade card wherever the decade changes (and before the first photo)
    const out = [];
    let last;
    list.forEach((p, k) => {
      const d = p.year ? Math.floor(p.year / 10) * 10 : p.y0 ? Math.floor((p.y0 + p.y1) / 2 / 10) * 10 : null;
      if (d !== last && d != null) out.push({ card: true, decade: d, k });
      last = d;
      out.push({ p, k });
    });
    return { out, at: Math.max(0, out.findIndex((x) => !x.card && x.k === start) - (start === 0 ? 1 : 0)) };
  }

  function poke() { el.classList.add('show-ui'); clearTimeout(idle); idle = setTimeout(() => el.classList.remove('show-ui'), 2500); }

  async function showAt(n) {
    const t = ++tok;
    clearTimeout(timer);
    i = (n + items.length) % items.length;
    const it = items[i];
    $('.bar i').style.width = `${((i + 1) / items.length) * 100}%`;
    if (it.card) {
      el.classList.add('carding');
      $('.card .eyebrow').textContent = 'Our family in';
      $('.card h2').textContent = `the ${it.decade}s`;
      const cnt = items.filter((x) => !x.card && (x.p.year ? Math.floor(x.p.year / 10) * 10 : Math.floor((x.p.y0 + x.p.y1) / 2 / 10) * 10) === it.decade).length;
      $('.card .sub').textContent = `${cnt} photograph${cnt > 1 ? 's' : ''}`;
      slides.forEach((s) => s.classList.remove('on'));
      $('.cap').classList.remove('on');
      if (playing) timer = setTimeout(() => showAt(i + 1), 3200);
      return;
    }
    el.classList.remove('carding');
    const p = it.p;
    let url;
    try { url = await media(p.id, 'd'); } catch { url = await media(p.id, 't'); }
    if (t !== tok) return;
    const im = new Image();
    await new Promise((r) => { im.onload = im.onerror = r; im.src = url; });
    if (t !== tok) return;
    layer ^= 1;
    const s = slides[layer], o = slides[layer ^ 1];
    s.style.backgroundImage = `url("${url}")`;
    // with names showing, ease in toward the faces being named; otherwise one of the gentle drifts
    const focus = label(s, p, im, t);
    const m = focus ? ['1', '0%', '0%', String(focus.s1), '0%', '0%'] : MOVES[(i * 7) % MOVES.length];
    s.style.transformOrigin = focus ? `${focus.x}px ${focus.y}px` : '';
    s.style.setProperty('--s0', m[0]); s.style.setProperty('--x0', m[1]); s.style.setProperty('--y0', m[2]);
    s.style.setProperty('--s1', m[3]); s.style.setProperty('--x1', m[4]); s.style.setProperty('--y1', m[5]);
    s.style.setProperty('--dur', `${SECS + 2}s`);
    s.classList.remove('move'); void s.offsetWidth; s.classList.add('on', 'move');
    o.classList.remove('on');
    $('.cap .when').textContent = whenLong(p);
    $('.cap .txt').textContent = [p.caption, (p.people || []).join(', ')].filter(Boolean)[0] || p.event || '';
    $('.cap').classList.add('on');
    const nx = items[i + 1];
    if (nx && !nx.card) media(nx.p.id, 'd');
    if (playing) timer = setTimeout(() => showAt(i + 1), SECS * 1000);
  }

  // Who is who: each known face gets its name just below it, fading in a moment after the photo
  // arrives and out again before it goes. The labels ride on the slide, so they drift with the pan.
  function label(s, p, im, t) {
    let box = s.querySelector('.names');
    if (!box) { box = document.createElement('div'); box.className = 'names'; s.append(box); }
    box.classList.remove('on');
    box.innerHTML = '';
    const all = Object.entries(p.spots || {}), core = all.filter(([n]) => quiet.has(n)).length;
    const big = crowd > 0 && (p.faces_n || all.length) - core >= crowd; // plenty of other faces: name everyone
    const who = all.filter(([n]) => big || !quiet.has(n));
    if (!names || !who.length || !im.naturalWidth) return null;
    const W = s.clientWidth, H = s.clientHeight, k = Math.min(W / im.naturalWidth, H / im.naturalHeight);
    const w = im.naturalWidth * k, h = im.naturalHeight * k, x0 = (W - w) / 2, y0 = (H - h) / 2;
    // a face's height (from the face scan) puts the name just under the chin; a guess when it's unknown
    const hs = Object.values(p.face_h || {}).sort((a, b) => a - b), usual = hs.length ? hs[hs.length >> 1] : 0.06;
    const at = who.map(([n, [x, y]]) => [n, x0 + x * w, y0 + y * h, (p.face_h?.[n] || usual) * h]);
    box.innerHTML = at.map(([n, x, y, fh]) => `<span style="left:${Math.round(x)}px;top:${Math.round(y + fh * 0.62 + 4)}px">${esc(shown(n))}</span>`).join('');
    setTimeout(() => { if (t === tok && names) box.classList.add('on'); }, 1300);
    setTimeout(() => { if (t === tok) box.classList.remove('on'); }, (SECS - 1.4) * 1000);
    // where to zoom: the middle of the named faces, closer for one face than for a crowd
    const xs = at.map((a) => a[1]), ys = at.map((a) => a[2] + a[3] * 0.4);
    const bw = Math.max(...xs) - Math.min(...xs) + at[0][3] * 3, bh = Math.max(...ys) - Math.min(...ys) + at[0][3] * 3;
    return { x: (Math.max(...xs) + Math.min(...xs)) / 2, y: (Math.max(...ys) + Math.min(...ys)) / 2, s1: Math.max(1.08, Math.min(1.35, (W * 0.7) / bw, (H * 0.7) / bh)) };
  }

  function setPlaying(v) {
    playing = v;
    $('[data-a=play]').textContent = v ? '❚❚' : '▶';
    if (v) showAt(i); else clearTimeout(timer);
  }

  if (player?.has) {
    $('[data-a=music]').hidden = false;
    player.onChange((m) => $('[data-a=music]').classList.toggle('off', m));
  }

  el.addEventListener('click', (e) => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    poke();
    if (a === 'close') close();
    else if (a === 'play') setPlaying(!playing);
    else if (a === 'back') showAt(i - 1);
    else if (a === 'fwd') showAt(i + 1);
    else if (a === 'music') player?.toggle();
    else if (a === 'names') { names = !names; localStorage.setItem(NAMES, names ? '1' : '0'); $('[data-a=names]').classList.toggle('off', !names); if (!names) slides.forEach((x) => x.querySelector('.names')?.classList.remove('on')); }
  });
  el.addEventListener('mousemove', poke);
  document.addEventListener('keydown', (e) => {
    if (el.hidden) return;
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowRight') showAt(i + 1);
    else if (e.key === 'ArrowLeft') showAt(i - 1);
    else if (e.key === ' ') { e.preventDefault(); setPlaying(!playing); }
    poke();
  });
  let x0 = null;
  el.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; }, { passive: true });
  el.addEventListener('touchend', (e) => { if (x0 == null) return; const dx = e.changedTouches[0].clientX - x0; if (Math.abs(dx) > 50) showAt(i + (dx < 0 ? 1 : -1)); x0 = null; });

  let after = null;
  function open(list, start = 0, then = null) { // then: called once the show is closed
    if (!list.length) return then?.();
    after = typeof then === 'function' ? then : null;
    const b = buildItems(list, start);
    items = b.out;
    el.hidden = false;
    document.body.classList.add('noscroll');
    playing = true;
    $('[data-a=play]').textContent = '❚❚';
    $('[data-a=names]').classList.toggle('off', !names);
    el.requestFullscreen?.().catch(() => {});
    navigator.wakeLock?.request('screen').then((w) => (wake = w)).catch(() => {});
    poke();
    showAt(b.at);
  }
  function close() {
    tok++;
    clearTimeout(timer);
    el.hidden = true;
    document.body.classList.remove('noscroll');
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    wake?.release?.(); wake = null;
    const f = after; after = null; f?.();
  }
  return { open, close, isOpen: () => !el.hidden, current: () => items[i]?.p?.id || items[i + 1]?.p?.id || null };
}
