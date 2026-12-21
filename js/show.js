// Full-screen slideshow: slow pan & zoom, crossfades, a title card at the start of every decade,
// the date and caption on each photo, and music when the album has songs.
const MOVES = [
  ['1.02', '0%', '0%', '1.12', '-2%', '-1.5%'],
  ['1.12', '2%', '1%', '1.02', '0%', '0%'],
  ['1.03', '-1.5%', '1%', '1.13', '1.5%', '-1%'],
  ['1.13', '-1%', '-1.5%', '1.03', '1%', '1%'],
];

// A tenth of a second of silence. iPads only let sound start during a tap, and a song takes a moment to
// decrypt, so the tap starts this and the song takes over the same player.
const le = (n, bytes) => Array.from({ length: bytes }, (_, i) => String.fromCharCode((n >> (8 * i)) & 255)).join('');
const SILENCE = `data:audio/wav;base64,${btoa(`RIFF${le(836, 4)}WAVEfmt ${le(16, 4)}${le(1, 2)}${le(1, 2)}${le(8000, 4)}${le(8000, 4)}${le(1, 2)}${le(8, 2)}data${le(800, 4)}${'\x80'.repeat(800)}`)}`;

export function createShow({ media, fileUrl, esc, whenLong, music }) {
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
      <button data-a="music" aria-label="Music on or off" hidden>♪</button>
      <button data-a="close" aria-label="Close">✕</button>
    </div>
    <div class="bar"><i></i></div>`;
  document.body.append(el);
  const $ = (s) => el.querySelector(s);
  const slides = [...el.querySelectorAll('.slide')];
  let items = [], i = 0, layer = 0, playing = true, timer = null, tok = 0, idle = null, audio = null, song = 0, muted = false, wake = null;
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
    await new Promise((r) => { const im = new Image(); im.onload = im.onerror = r; im.src = url; });
    if (t !== tok) return;
    layer ^= 1;
    const s = slides[layer], o = slides[layer ^ 1];
    const m = MOVES[(i * 7) % MOVES.length];
    s.style.backgroundImage = `url("${url}")`;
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

  function setPlaying(v) {
    playing = v;
    $('[data-a=play]').textContent = v ? '❚❚' : '▶';
    if (v) showAt(i); else clearTimeout(timer);
    if (v) playSong(); else audio?.pause();
  }

  async function startMusic() {
    if (!music.length) return;
    $('[data-a=music]').hidden = false;
    if (audio?.song) return playSong(); // carry on where the last show stopped
    audio = new Audio(SILENCE);
    audio.play().catch(() => {});
    await loadSong();
  }
  const urls = new Map();
  const songUrl = (n) => { if (!urls.has(n)) urls.set(n, fileUrl(music[n].file, music[n].type)); return urls.get(n); };
  function playSong() { if (audio?.song && !muted && playing && !el.hidden && !document.hidden) audio.play().catch(() => {}); }
  async function loadSong(tries = 0) {
    const n = song, next = () => { song = (n + 1) % music.length; loadSong(tries + 1); };
    if (tries >= music.length) return; // none of them can be played
    let url;
    try { url = await songUrl(n); } catch { urls.delete(n); return next(); }
    audio.onended = () => { song = (n + 1) % music.length; loadSong(); };
    audio.onerror = next;
    audio.src = url;
    audio.volume = 0.7;
    audio.song = true;
    playSong();
    if (music.length > 1) songUrl((n + 1) % music.length).catch(() => {});
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) audio?.pause(); else playSong(); });

  el.addEventListener('click', (e) => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    poke();
    if (a === 'close') close();
    else if (a === 'play') setPlaying(!playing);
    else if (a === 'back') showAt(i - 1);
    else if (a === 'fwd') showAt(i + 1);
    else if (a === 'music') { muted = !muted; $('[data-a=music]').classList.toggle('off', muted); if (muted) audio?.pause(); else playSong(); }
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

  function open(list, start = 0) {
    if (!list.length) return;
    const b = buildItems(list, start);
    items = b.out;
    el.hidden = false;
    document.body.classList.add('noscroll');
    playing = true;
    $('[data-a=play]').textContent = '❚❚';
    el.requestFullscreen?.().catch(() => {});
    navigator.wakeLock?.request('screen').then((w) => (wake = w)).catch(() => {});
    poke();
    showAt(b.at);
    startMusic();
  }
  function close() {
    tok++;
    clearTimeout(timer);
    el.hidden = true;
    document.body.classList.remove('noscroll');
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    audio?.pause();
    wake?.release?.(); wake = null;
  }
  return { open, close, isOpen: () => !el.hidden };
}
