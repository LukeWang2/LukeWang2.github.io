// The part of the map on screen: a centre in map units and a zoom, where zoom 1 shows the whole world.
// `size` is the map element in pixels and `world` is the map in map units; both are { width, height }.

export const MAX_ZOOM = 48;

const within = (n, low, high) => Math.min(Math.max(n, low), high);

// Pixels per map unit.
export const scale = (view, size, world) => Math.min(size.width / world.width, size.height / world.height) * view.zoom;

// Keeps the zoom in range and the screen filled with map wherever the map is larger than the screen.
export const clamp = (view, size, world) => {
  const zoom = within(view.zoom, 1, MAX_ZOOM);
  const s = scale({ zoom }, size, world);
  const centre = (c, shown, total) => (shown >= total ? total / 2 : within(c, shown / 2, total - shown / 2));
  return { x: centre(view.x, size.width / s, world.width), y: centre(view.y, size.height / s, world.height), zoom };
};

export const viewBox = (view, size, world) => {
  const s = scale(view, size, world);
  return [view.x - size.width / s / 2, view.y - size.height / s / 2, size.width / s, size.height / s];
};

// Moves the map with a drag of (dx, dy) pixels.
export const pan = (view, dx, dy, size, world) => {
  const s = scale(view, size, world);
  return clamp({ ...view, x: view.x - dx / s, y: view.y - dy / s }, size, world);
};

// Zooms by `factor` and keeps the map point under the pixel (px, py) in place.
export const zoom = (view, factor, px, py, size, world) => {
  const next = within(view.zoom * factor, 1, MAX_ZOOM);
  const before = scale(view, size, world);
  const after = scale({ zoom: next }, size, world);
  const offsetX = px - size.width / 2, offsetY = py - size.height / 2;
  return clamp({
    x: view.x + offsetX / before - offsetX / after,
    y: view.y + offsetY / before - offsetY / after,
    zoom: next,
  }, size, world);
};

// Applies a pinch from {x, y, apart} to the next midpoint and distance.
// The map point under the old midpoint follows the fingers to the new midpoint.
export const pinch = (view, from, to, size, world) => {
  const enlarged = zoom(view, to.apart / from.apart, from.x, from.y, size, world);
  return pan(enlarged, to.x - from.x, to.y - from.y, size, world);
};
