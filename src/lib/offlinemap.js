// Save map tiles of an area into Cache Storage so the map works without internet.
import L from 'leaflet';
export const TILE_CACHE = 'sinyal-tiles-v1';
const hasCache = () => typeof caches !== 'undefined';

// Tile layer that prefers cached tiles (offline) and falls back to the network.
export const CachedTileLayer = L.TileLayer.extend({
  createTile(coords, done) {
    const img = document.createElement('img');
    img.alt = ''; img.setAttribute('role', 'presentation');
    img.onload = () => done(null, img);
    img.onerror = e => done(e, img);
    const url = this.getTileUrl(coords);
    if (!hasCache()) { img.src = url; return img; }
    caches.open(TILE_CACHE).then(c => c.match(url)).then(r => (r ? r.blob() : null)).then(b => { img.src = b ? URL.createObjectURL(b) : url; }).catch(() => { img.src = url; });
    return img;
  }
});

function tilesFor(bounds, z) {
  const n = 2 ** z;
  const x = lng => Math.floor(((lng + 180) / 360) * n);
  const y = lat => { const r = lat * Math.PI / 180; return Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n); };
  const out = [];
  for (let tx = x(bounds.getWest()); tx <= x(bounds.getEast()); tx++) for (let ty = y(bounds.getNorth()); ty <= y(bounds.getSouth()); ty++) out.push([z, tx, ty]);
  return out;
}

export async function saveArea(bounds, template, onProgress, maxTiles = 700) {
  if (!hasCache()) throw new Error('NO_CACHE');
  let list = [];
  for (let z = 12; z <= 18; z++) { const t = tilesFor(bounds, z); if (list.length + t.length > maxTiles) break; list = list.concat(t); }
  const cache = await caches.open(TILE_CACHE);
  let done = 0, ok = 0;
  const urls = list.map(([z, x, y]) => template.replace('{z}', z).replace('{x}', x).replace('{y}', y).replace('{s}', 'a').replace('{r}', ''));
  const worker = async () => {
    while (urls.length) {
      const u = urls.shift();
      try { if (!(await cache.match(u))) { const r = await fetch(u, { mode: 'cors' }); if (r.ok) { await cache.put(u, r); ok++; } } else ok++; } catch { /* skip */ }
      onProgress?.(++done / list.length);
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  return { tiles: ok, total: list.length };
}

export async function cachedCount() {
  if (!hasCache()) return 0;
  try { return (await (await caches.open(TILE_CACHE)).keys()).length; } catch { return 0; }
}
export async function clearArea() { if (hasCache()) await caches.delete(TILE_CACHE); }
