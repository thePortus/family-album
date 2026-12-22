// The map: put a pin where a picture was taken, or see where it is. Loaded only when someone opens it.
// The town search runs on this device (vendor/towns.txt). The map drawing itself comes from OpenFreeMap,
// which sees which area is on screen, and nothing about the picture.
import * as maplibregl from '../vendor/maplibre/maplibre-gl.mjs';
import { makeStyle } from './mapstyle.js?v=5f416fd249';

const fold = (s) => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const far = ([a, b], [c, d]) => Math.hypot(a - c, (b - d) * Math.cos((a * Math.PI) / 180));

// ------------------------------------------------------------------ towns: name, state, county, country, lat, lon
let towns = null;
async function loadTowns() {
  const r = await fetch('vendor/towns.txt');
  if (!r.ok) throw new Error('towns');
  const country = new Intl.DisplayNames(['en'], { type: 'region' });
  return (await r.text()).trim().split('\n').map((l) => {
    const [name, state, county, cc, lat, lon] = l.split('\t');
    return { key: fold(name), name, state, county, cc, at: [+lat, +lon],
      get label() { return `${name}, ${cc === 'US' || cc === 'CA' ? state : country.of(cc)}`; },
      get more() { return cc === 'US' ? county : cc === 'CA' ? 'Canada' : state; } };
  });
}
function search(q, near) {
  const parts = q.split(',').map(fold).filter(Boolean);
  if (!parts.length || parts[0].length < 2) return [];
  const find = (name, rest) => {
    const hits = towns.filter((t) => t.key.startsWith(name) && (!rest || fold(`${t.label} ${t.state} ${t.county}`).includes(rest)));
    return hits.map((t) => ({ t, s: (t.key === name ? 0 : 1000) + (near ? far(near, t.at) : 0) })).sort((a, b) => a.s - b.s).slice(0, 7).map((x) => x.t);
  };
  // "Elgin, Illinois" is a town and its state; "Some Park, DeKalb" is only findable by its town
  let hits = find(parts[0], parts[1]);
  for (let i = parts.length - 1; !hits.length && i > 0; i--) hits = find(parts[i], '');
  return hits;
}

// ------------------------------------------------------------------ the window
export function createMap({ esc }) {
  const css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = 'vendor/maplibre/maplibre-gl.css';
  document.head.append(css);

  const el = document.createElement('div');
  el.className = 'mapper';
  el.hidden = true;
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', 'Map');
  el.innerHTML = `<div class="map-top"><h2></h2>
      <input type="text" placeholder="Search for a town" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="search" aria-label="Search for a town">
      <div class="map-hits"></div></div>
    <div class="map-box"></div>
    <div class="map-foot"><p role="status"></p><div class="map-btns"></div></div>`;
  document.body.append(el);
  const $ = (s) => el.querySelector(s);
  const input = $('input'), hits = $('.map-hits'), say = $('.map-foot p');
  let map = null, pin = null, at = null, town = '', opt = {};

  function place(lat, lon) {
    at = [+lat.toFixed(5), +lon.toFixed(5)];
    if (!pin) {
      pin = new maplibregl.Marker({ color: '#a6533a', scale: 1.4, draggable: !opt.view });
      pin.on('dragend', () => { const p = pin.getLngLat(); place(p.lat, p.lng); });
    }
    pin.setLngLat([lon, lat]).addTo(map);
    if (!opt.view) { say.textContent = 'Tap the exact spot, or drag the pin.'; buttons(); }
  }
  function buttons() {
    const b = [['cancel', opt.view ? 'Close' : 'Cancel']];
    if (!opt.view) {
      if (opt.at?.length) b.push(['remove', opt.shared ? `Remove from all at ${opt.name}` : 'Remove the pin']);
      if (at && opt.others) b.push(['all', `Save for all ${opt.others + 1} at ${opt.name}`]);
      if (at) b.push(['save', opt.others ? 'Save for this picture' : 'Save this spot']);
    }
    $('.map-btns').innerHTML = b.map(([k, l], i) => `<button data-k="${k}"${i === b.length - 1 && (k === 'save' || opt.view) ? ' class="primary"' : ''}>${esc(l)}</button>`).join('');
  }
  $('.map-btns').onclick = (e) => {
    const k = e.target.closest('button')?.dataset.k;
    if (!k) return;
    const done = opt.save, where = at, label = town;
    close();
    if (k === 'save' || k === 'all') done(where, k === 'all', label);
    if (k === 'remove') done([], opt.shared, '');
  };

  function showHits() {
    if (!towns) return;
    const q = input.value.trim(), near = opt.near;
    const found = search(q, near);
    hits.innerHTML = found.map((t, i) => `<button data-i="${i}">${esc(t.label)}${t.more ? ` <small>${esc(t.more)}</small>` : ''}</button>`).join('')
      || (q.length > 1 ? '<p>No town by that name. Move the map and tap the spot instead.</p>' : '');
    hits.querySelectorAll('button').forEach((b) => (b.onclick = () => {
      const t = found[+b.dataset.i];
      town = t.label;
      input.value = t.label;
      input.blur();
      hits.innerHTML = '';
      map.jumpTo({ center: [t.at[1], t.at[0]], zoom: 12 });
      place(...t.at);
    }));
  }
  input.oninput = showHits;
  input.onfocus = () => { input.select(); showHits(); };
  input.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); hits.querySelector('button')?.click(); } };

  // o: at (pin so far), near (where to look first), name + others (same-named place), shared (the pin came from
  // the place, not the picture), title, view (just looking), save(at, forAll, town)
  function open(o) {
    opt = o; at = null; town = '';
    el.hidden = false;
    document.body.classList.add('mapping');
    $('h2').textContent = o.title;
    input.hidden = !!o.view;
    input.value = '';
    hits.innerHTML = '';
    say.textContent = o.view ? '' : 'Search for a town, or tap the map where the picture was taken.';
    pin?.remove(); pin = null;
    const start = o.at?.length ? o.at : o.near;
    const cam = { center: start ? [start[1], start[0]] : [-95, 39], zoom: o.at?.length ? 13 : start ? 6 : 3 };
    if (!map) {
      try {
        map = new maplibregl.Map({ container: $('.map-box'), style: makeStyle(), ...cam, dragRotate: false, pitchWithRotate: false, maxPitch: 0, attributionControl: { compact: true, customAttribution: 'Towns: <a href="https://www.geonames.org">GeoNames</a>' } });
      } catch (e) {
        console.warn(e);
        say.textContent = 'The map can’t open on this device. You can still type where it was.';
        return buttons();
      }
      map.touchZoomRotate.disableRotation();
      map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right');
      map.on('click', (e) => { if (!opt.view) { hits.innerHTML = ''; input.blur(); place(e.lngLat.lat, e.lngLat.lng); } });
      map.on('error', (e) => { console.warn('map:', e.error?.message || e); if (!navigator.onLine) say.textContent = 'The map needs the internet. Please try again when you’re connected.'; });
    } else { map.resize(); map.jumpTo(cam); }
    if (o.at?.length) place(...o.at);
    buttons();
    if (o.view) return;
    (towns ? Promise.resolve() : loadTowns().then((t) => { towns = t; })).then(() => {
      if (opt !== o || el.hidden) return;
      // the place is already written down: look it up straight away
      if (!input.value && !at && o.name) input.value = o.name;
      if (input.value && !at) { showHits(); if (!hits.querySelector('button')) { hits.innerHTML = ''; input.value = ''; } }
    }).catch((e) => console.warn('towns:', e.message));
  }
  function close() { el.hidden = true; document.body.classList.remove('mapping'); }
  // on window, so it runs after the screens underneath have seen that the map is open
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !el.hidden) close(); });
  return { open };
}
