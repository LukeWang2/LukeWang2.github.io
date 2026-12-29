import { visited } from './places.js';
import { clamp, pan, pinch, scale, viewBox, zoom } from './view.js';
import { world } from './world.js';

const map = document.getElementById('map');
const caption = document.getElementById('caption');
const shapes = document.getElementById('countries');
const dots = document.getElementById('dots');

const been = new Set(visited);
const whole = { x: world.width / 2, y: world.height / 2, zoom: 1 };
const size = () => map.getBoundingClientRect();

let view = whole;

// A country narrower than this many pixels on screen gets a dot, so that it can be seen and tapped.
const DOT_BELOW = 7;

const render = () => {
  const s = scale(view, size(), world);
  if (!s) return;
  map.setAttribute('viewBox', viewBox(view, size(), world).join(' '));
  // At zoom 1 a vertical swipe scrolls the page. Zoomed in, every drag moves the map.
  map.style.touchAction = view.zoom > 1 ? 'none' : 'pan-y';
  for (const dot of dots.children) {
    const { box } = world.countries[dot.dataset.i];
    dot.setAttribute('r', 3.5 / s);
    dot.toggleAttribute('hidden', Math.max(box[2], box[3]) * s >= DOT_BELOW);
  }
};

const show = (i) => {
  const country = world.countries[i];
  caption.hidden = !country;
  caption.textContent = country?.name ?? '';
};

const select = (i) => {
  shapes.querySelector('.selected')?.classList.remove('selected');
  const shape = shapes.querySelector(`[data-i="${i}"]`);
  // Drawn last, so that its outline sits on top of its neighbours.
  if (shape) shapes.append(shape);
  shape?.classList.add('selected');
  show(i);
};

const go = (next) => {
  view = next;
  render();
};

// Draw the map.
map.querySelector('.ocean').setAttribute('d', world.outline);
document.getElementById('visited').setAttribute('x2', world.width);
shapes.innerHTML = world.countries
  .map(({ name, d }, i) => `<path class="country${been.has(name) ? ' visited' : ''}" data-i="${i}" d="${d}"/>`)
  .join('');
const found = world.countries.flatMap(({ name }, i) => (been.has(name) ? [i] : []));
dots.innerHTML = found
  .map((i) => {
    const [x, y, width, height] = world.countries[i].box;
    return `<circle class="dot" data-i="${i}" cx="${x + width / 2}" cy="${y + height / 2}"/>`;
  })
  .join('');

map.setAttribute('aria-label', `World map with my visited countries highlighted: ${visited.join(', ')}.`);
const names = new Set(world.countries.map((country) => country.name));
const unknown = visited.filter((name) => !names.has(name));
if (unknown.length) {
  const notice = document.getElementById('unknown');
  notice.textContent = `Not on the map: ${unknown.join(', ')}. Check the spelling in places.js.`;
  notice.hidden = false;
}

// Drag to move, pinch or scroll to zoom, tap to pick a country.
const fingers = new Map();
let travelled = 0, pressed = null;
const spot = (e) => {
  const frame = map.getBoundingClientRect();
  return { x: e.clientX - frame.left, y: e.clientY - frame.top };
};
const spread = () => {
  const [a, b] = [...fingers.values()];
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, apart: Math.hypot(a.x - b.x, a.y - b.y) || 1 };
};

map.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse' && e.button) return;
  show(-1);
  map.setPointerCapture(e.pointerId);
  if (!fingers.size) {
    travelled = 0;
    pressed = e.target.closest('.visited, .dot');
  }
  fingers.set(e.pointerId, spot(e));
  map.classList.add('dragging');
});

map.addEventListener('pointermove', (e) => {
  if (!fingers.has(e.pointerId)) {
    if (!fingers.size) show(e.target.closest('[data-i]')?.dataset.i ?? -1);
    return;
  }
  const at = spot(e);
  if (fingers.size === 1) {
    const was = fingers.get(e.pointerId);
    travelled += Math.abs(at.x - was.x) + Math.abs(at.y - was.y);
    fingers.set(e.pointerId, at);
    go(pan(view, at.x - was.x, at.y - was.y, size(), world));
  } else {
    const was = spread();
    fingers.set(e.pointerId, at);
    const now = spread();
    travelled = Infinity;
    go(pinch(view, was, now, size(), world));
  }
});

const lift = (e) => {
  if (!fingers.delete(e.pointerId) || fingers.size) return;
  map.classList.remove('dragging');
  if (e.type === 'pointerup' && travelled < 6) select(pressed ? Number(pressed.dataset.i) : -1);
};
map.addEventListener('pointerup', lift);
map.addEventListener('pointercancel', lift);
map.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && !fingers.size) show(-1); });

map.addEventListener('wheel', (e) => {
  show(-1);
  const lines = e.deltaMode === 1 ? 33 : 1;
  const at = spot(e);
  const next = zoom(view, Math.exp(-e.deltaY * lines * (e.ctrlKey ? 0.01 : 0.002)), at.x, at.y, size(), world);
  // At a zoom limit the wheel scrolls the page as usual.
  if (next.zoom === view.zoom) return;
  e.preventDefault();
  go(next);
}, { passive: false });

new ResizeObserver(() => go(clamp(view, size(), world))).observe(map);
show(-1);
