// Putting the album on a home screen. Chrome and Edge can do it from a button; an iPhone or iPad never offers, so it gets the steps.
const ua = navigator.userAgent, touch = navigator.maxTouchPoints > 1;
const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touch); // an iPad says it's a Mac
const android = /Android/.test(ua), firefox = /Firefox|FxiOS/.test(ua);
const macSafari = !ios && /Macintosh/.test(ua) && /Version\/.*Safari/.test(ua);
const ipad = ios && !/iPhone|iPod/.test(ua), phone = ios || android;

let offer = null, done = false; // the browser's own offer, kept until it's asked for
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); offer = e; });
window.addEventListener('appinstalled', () => { offer = null; done = true; document.querySelectorAll('.install').forEach((x) => x.remove()); });

const SHARE = '<svg class="ic" viewBox="0 0 24 24" role="img" aria-label="a square with an arrow pointing up"><path d="M8 9H6v11h12V9h-2M12 15V3m-4 4l4-4 4 4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const MORE = '<b class="ic-txt" aria-label="three dots">⋮</b>';

export const installed = () => done || navigator.standalone === true || ['standalone', 'fullscreen', 'minimal-ui'].some((m) => matchMedia(`(display-mode: ${m})`).matches);
export const label = phone ? 'Put this album on your home screen' : 'Put this album on this computer';
export const why = phone ? 'It gets its own picture to tap, and opens like an app.' : 'It gets its own icon, and opens in its own window.';
// On Apple devices the new icon starts fresh: what's been typed in the browser doesn't come along.
const fresh = ios || macSafari;

function steps() {
  if (ios) return [`Tap the Share button ${SHARE}. It’s at the ${ipad ? 'top' : 'bottom or top'} of the screen. If you don’t see it, tap the three dots <b>•••</b> first.`,
    'Slide the list up and tap <b>Add to Home Screen</b>. You may have to tap <b>View More</b> to see it.', 'If you see a switch called <b>Open as Web App</b>, turn it on. Then tap <b>Add</b>.'];
  if (android) return [`Tap the three dots ${MORE} in the corner of the screen.`, 'Tap <b>Add to Home screen</b> or <b>Install</b>.', 'Tap <b>Install</b> or <b>Add</b> to finish.'];
  if (macSafari) return ['At the top of the screen, click <b>File</b>.', 'Click <b>Add to Dock</b>.', 'Click <b>Add</b>.'];
  if (firefox) return [`Press <b>${/Mac/.test(ua) ? 'Command' : 'Ctrl'}</b> and <b>D</b> together.`, 'Click <b>Save</b>. The album will be in your bookmarks.'];
  return [`Click the three dots ${/Edg\//.test(ua) ? '<b>…</b>' : MORE} at the top right of the window.`, 'Look for <b>Install</b> or <b>Install page as app</b>. It may be under <b>Cast, save, and share</b> or <b>Apps</b>.', 'Click <b>Install</b>.'];
}

export async function install({ unsent, sendTo, esc, openSheet, closeSheet }) {
  if (offer) {
    const o = offer;
    offer = null; // it can only be asked once
    o.prompt();
    return;
  }
  const n = fresh ? unsent : 0;
  document.querySelector('#sheet .sheet-body').innerHTML = `<div class="help steps"><h2>${label}</h2>
    ${n ? `<p class="heads-up"><b>First, send your ${n === 1 ? 'change' : `${n} changes`} to ${esc(sendTo)}</b> from the Review page. The new icon starts fresh, so what you’ve typed here won’t be in it.</p>` : ''}
    <ol>${steps().map((s) => `<li>${s}</li>`).join('')}</ol>
    ${fresh ? '<p>The first time you open it, it asks for the password once more. After that, always open the album from there.</p>' : ''}
    ${ios ? '<p class="muted">No Add to Home Screen in the list? Open this page in Safari and try again.</p>' : ''}
    <button class="big">OK</button></div>`;
  document.querySelector('#sheet .big').onclick = closeSheet;
  openSheet();
}
