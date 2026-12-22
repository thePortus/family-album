// The album's music: the songs play one after another for as long as the album is open, and start over
// after the last one. A small bar in the corner has previous, next and mute; the slideshow's ♪ is the
// same mute. Browsers only let sound start during a tap or key press, so the Open button on the lock
// screen starts a moment of silence (prime) and the first song takes over the same player; when the album
// opens without a tap (a remembered password), music starts at the first tap or key.

// A tenth of a second of silence, to start the player during a tap while the first song decrypts.
const le = (n, bytes) => Array.from({ length: bytes }, (_, i) => String.fromCharCode((n >> (8 * i)) & 255)).join('');
const SILENCE = `data:audio/wav;base64,${btoa(`RIFF${le(836, 4)}WAVEfmt ${le(16, 4)}${le(1, 2)}${le(1, 2)}${le(8000, 4)}${le(8000, 4)}${le(1, 2)}${le(8, 2)}data${le(800, 4)}${'\x80'.repeat(800)}`)}`;
const MUTED = 'memories:muted';

let audio = null;
let unlocked = false;
function ensure() {
  if (!audio) { audio = new Audio(); audio.preload = 'auto'; }
  return audio;
}
// Call during a tap or key press: lets the songs start later without one.
export function prime() {
  if (unlocked) return;
  const a = ensure();
  if (a.src && !a.src.startsWith('data:')) { a.play().then(() => (unlocked = true)).catch(() => {}); return; }
  a.src = SILENCE;
  a.play().then(() => (unlocked = true)).catch(() => {});
}

export function createPlayer({ fileUrl, music, esc }) {
  const el = document.createElement('div');
  el.className = 'player';
  el.hidden = !music.length;
  el.innerHTML = `
    <button data-a="prev" aria-label="Previous song"><svg viewBox="0 0 24 24"><path d="M6 5h2v14H6zM20 5v14L9 12z"/></svg></button>
    <span class="p-title" aria-live="polite"></span>
    <button data-a="next" aria-label="Next song"><svg viewBox="0 0 24 24"><path d="M16 5h2v14h-2zM4 5v14l11-7z"/></svg></button>
    <button data-a="mute" aria-label="Music off"><svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9z"/><path class="wave" d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path class="cross" d="M16 9l5 6M21 9l-5 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></button>`;
  document.body.append(el);
  const $ = (s) => el.querySelector(s);
  const a = ensure();
  a.volume = 0.7;
  let song = 0, muted = localStorage.getItem(MUTED) === '1', loaded = -1, tok = 0;
  const listeners = new Set();
  const urls = new Map();
  const songUrl = (n) => { if (!urls.has(n)) urls.set(n, fileUrl(music[n].file, music[n].type)); return urls.get(n); };

  function draw() {
    el.classList.toggle('muted', muted);
    $('[data-a=mute]').setAttribute('aria-label', muted ? 'Music on' : 'Music off');
    $('.p-title').innerHTML = music[song] ? `♪ ${esc(music[song].title)}` : '';
    listeners.forEach((f) => f(muted));
  }
  function go() { if (!muted && !document.hidden && loaded === song) a.play().then(() => (unlocked = true)).catch(() => {}); }

  async function load(n, tries = 0) {
    if (!music.length || tries >= music.length) return; // none of them can be played
    song = (n + music.length) % music.length;
    draw();
    const t = ++tok, k = song;
    let url;
    try { url = await songUrl(k); } catch { urls.delete(k); if (t === tok) load(k + 1, tries + 1); return; }
    if (t !== tok) return;
    a.onended = () => load(k + 1); // after the last song, the first one again
    a.onerror = () => { if (t === tok) load(k + 1, tries + 1); };
    a.src = url;
    loaded = k;
    go();
    if (music.length > 1) songUrl((k + 1) % music.length).catch(() => {});
  }

  function setMuted(v) {
    muted = v;
    localStorage.setItem(MUTED, v ? '1' : '0');
    if (v) a.pause(); else { prime(); go(); }
    draw();
  }

  el.addEventListener('click', (e) => {
    const act = e.target.closest('[data-a]')?.dataset.a;
    if (act === 'prev') { prime(); load(a.currentTime > 4 && loaded === song ? song : song - 1); }
    else if (act === 'next') { prime(); load(song + 1); }
    else if (act === 'mute') setMuted(!muted);
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) a.pause(); else go(); });
  // no sound until the first tap or key when the album opened without one
  const first = () => { if (!unlocked && !muted) { a.play().then(() => (unlocked = true)).catch(() => {}); } };
  document.addEventListener('pointerdown', first, true);
  document.addEventListener('keydown', first, true);

  draw();
  if (music.length) load(0);
  return {
    muted: () => muted,
    // the opening message starts the songs over from the first one
    restart: () => load(0),
    // true while the browser still wants a tap before it plays sound
    needsTap: () => !unlocked && !muted && music.length > 0,
    play: () => { prime(); go(); },
    setMuted,
    toggle: () => setMuted(!muted),
    onChange: (f) => { listeners.add(f); f(muted); },
    has: music.length > 0,
  };
}
