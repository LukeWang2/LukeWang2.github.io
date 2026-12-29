import assert from 'node:assert/strict';
import { test } from 'node:test';
import { visited } from './places.js';
import { MAX_ZOOM, clamp, pan, pinch, scale, viewBox, zoom } from './view.js';
import { world } from './world.js';

const size = { width: 800, height: 600 };
const whole = { x: world.width / 2, y: world.height / 2, zoom: 1 };
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} is not ${expected}`);

test('every visited country is on the map once', () => {
  const names = world.countries.map((country) => country.name);
  for (const name of visited) assert.equal(names.filter((n) => n === name).length, 1, name);
  assert.equal(new Set(visited).size, visited.length);
});

test('zoom 1 shows the whole world, centred', () => {
  const [x, y, width, height] = viewBox(whole, size, world);
  close(width, world.width);
  close(x, 0);
  close(y + height / 2, world.height / 2);
  assert.deepEqual(clamp({ x: 0, y: 0, zoom: 0.2 }, size, world), whole);
});

test('zooming keeps the point under the pointer in place', () => {
  const at = (view, px, py) => {
    const [x, y] = viewBox(view, size, world);
    const s = scale(view, size, world);
    return [x + px / s, y + py / s];
  };
  const start = { x: 5200, y: 800, zoom: 6 };
  const next = zoom(start, 2.5, 610, 140, size, world);
  assert.equal(next.zoom, 15);
  at(next, 610, 140).forEach((value, i) => close(value, at(start, 610, 140)[i]));
});

test('a translated pinch keeps the old midpoint under the new midpoint', () => {
  const at = (view, px, py) => {
    const [x, y] = viewBox(view, size, world);
    const s = scale(view, size, world);
    return [x + px / s, y + py / s];
  };
  const start = { x: 5200, y: 800, zoom: 6 };
  const from = { x: 300, y: 240, apart: 80 };
  const to = { x: 350, y: 220, apart: 160 };
  const next = pinch(start, from, to, size, world);
  at(next, to.x, to.y).forEach((value, i) => close(value, at(start, from.x, from.y)[i]));
});

test('zoom and pan stop at the limits', () => {
  assert.equal(zoom(whole, 1000, 400, 300, size, world).zoom, MAX_ZOOM);
  assert.equal(zoom(whole, 0.5, 400, 300, size, world).zoom, 1);
  const edge = pan({ x: 5000, y: 2400, zoom: 4 }, 1e6, 1e6, size, world);
  const [x, y] = viewBox(edge, size, world);
  close(x, 0);
  close(y, 0);
});
