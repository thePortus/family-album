// The opening message: plays the first time the album opens on a device, and again from its button.
// The words come from config.yaml (site.intro), inside the encryption. Each part fades in a few seconds
// after the one before; a part that starts with a number counts up to it.
const GAP = 3400; // ms between parts

export function createIntro({ parts, sign, esc, player }) {
  const el = document.createElement('div');
  el.className = 'intro';
  el.hidden = true;
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', 'Welcome');
  document.body.append(el);
  let timers = [], done = null, next = null;

  const lines = (s) => s.split('\n').map((l) => esc(l)).join('<br>');
  function part(s, k) {
    const m = s.match(/^([\d,]+)(\s.*)$/s); // "1,309 photos": the number counts up
    if (m) { // a note in brackets after the label, "(so far)", stays in small lower case
      const [, label, aside] = m[2].match(/^(.*?)(\s*\(.*\))?$/s);
      return `<p class="i-part i-num" data-k="${k}"><b data-n="${m[1].replace(/,/g, '')}">0</b>${lines(label)}${aside ? ` <span class="i-aside">${esc(aside.trim())}</span>` : ''}</p>`;
    }
    return `<p class="i-part${k === 0 ? ' i-first' : ''}" data-k="${k}">${lines(s)}</p>`;
  }
  function count(b) {
    const n = +b.dataset.n, t0 = performance.now(), dur = 1600;
    const step = (t) => {
      const f = Math.min(1, (t - t0) / dur), e = 1 - (1 - f) ** 3;
      b.textContent = Math.round(n * e).toLocaleString();
      if (f < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  // go: the first time, the last button starts the slideshow (and does by itself after a while)
  function open(onClose, go = null) {
    done = onClose || null;
    next = go;
    timers.forEach(clearTimeout); timers = [];
    el.innerHTML = `
      <button class="i-skip">Skip</button>
      <button class="i-music" hidden>♪ Tap for music</button>
      <div class="i-body">${parts.map(part).join('')}${sign ? `<p class="i-part i-sign" data-k="${parts.length}">${esc(sign)}</p>` : ''}</div>
      <button class="i-go">${go ? `▶ ${esc(go.label)}` : 'Open the album'}</button>`;
    el.hidden = false;
    document.body.classList.add('noscroll');
    const ps = [...el.querySelectorAll('.i-part')];
    ps.forEach((p, k) => {
      const at = k === 0 ? 300 : k === parts.length ? (k - 1) * GAP + 300 + 1800 : k * GAP + 300; // the name follows the last words
      timers.push(setTimeout(() => { p.classList.add('on'); const b = p.querySelector('b[data-n]'); if (b) count(b); }, at));
    });
    const end = (parts.length - 1) * GAP + 300 + 3600;
    timers.push(setTimeout(() => el.querySelector('.i-go').classList.add('on'), end));
    if (go?.auto) timers.push(setTimeout(() => finish(true), end + go.auto));
    el.querySelector('.i-skip').onclick = () => finish(false);
    // the songs start over with the message; if the browser wants a tap first, offer one
    player?.restart();
    const mus = el.querySelector('.i-music');
    timers.push(setTimeout(() => { if (player?.needsTap()) mus.hidden = false; }, 1200));
    mus.onclick = () => { player.play(); mus.hidden = true; };
    el.querySelector('.i-go').onclick = () => finish(true);
  }
  function finish(play) { const g = next; next = null; close(play && g ? g.run : null); }
  function close(run = null) {
    timers.forEach(clearTimeout); timers = [];
    el.classList.add('leaving');
    setTimeout(() => { el.hidden = true; el.classList.remove('leaving'); document.body.classList.remove('noscroll'); const d = done; done = null; if (run) run(d); else d?.(); }, 700);
  }
  document.addEventListener('keydown', (e) => { if (!el.hidden && e.key === 'Escape') finish(false); });
  // any tap lets the music start; then the music button goes
  el.addEventListener('pointerdown', () => setTimeout(() => { const m = el.querySelector('.i-music'); if (m && !player?.needsTap()) m.hidden = true; }, 600));
  return { open, isOpen: () => !el.hidden };
}
