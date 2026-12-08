import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import { Crosshair, Maximize, Layers as LayersIcon, Footprints } from 'lucide-react';
import { getTrail, distM, fmtDist } from '../lib/location.js';
import { CachedTileLayer } from '../lib/offlinemap.js';
export { TILES };
import { useStore, isOnline } from '../store.js';
import { initials } from './ui.jsx';
import { tapFx } from '../lib/sfx.js';
import { timeAgo } from '../lib/location.js';

const TILES = {
  dark: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  light: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  sat: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
  esri: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}'
};
const STYLES = ['base', 'sat', 'esri'];
let styleIdx = 0;
try { styleIdx = Math.max(0, STYLES.indexOf(localStorage.getItem('app:mapStyle') || 'base')); } catch { /* ignore */ }
const ATTR = {
  dark: '© OpenStreetMap', light: '© OpenStreetMap', sat: '© Esri, Maxar, Earthstar', esri: '© Esri, HERE, OpenStreetMap'
};

function esc(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

function arrowHtml(loc) {
  if (loc?.heading == null || !(loc.speed > 0.6)) return '';
  return `<div class="hdg" style="transform:rotate(${Math.round(loc.heading)}deg)"></div>`;
}
function markerHtml(card, online, talking) {
  const room = card.room?.name ? `<small>· ${esc(card.room.name)}</small>` : '';
  const ago = online ? '' : `<small style="color:#ccc">· ${esc(timeAgo(card.loc?.ts || card.ts))}</small>`;
  return `<div class="mk ${online ? '' : 'off'} ${talking ? 'talk' : ''}">
    <div class="av" style="background:radial-gradient(circle at 30% 25%, color-mix(in srgb, ${card.color} 55%, #fff), ${card.color} 60%)">${esc(initials(card.name))}</div>
    ${arrowHtml(card.loc)}<div class="tail"></div><div class="lbl">${esc(card.name)}${room}${ago}</div></div>`;
}

// people: [{ key, uid, gid, card }]
export default function MapView({ people, onSelect, fitKey, places = [], meet = null, onLongPress, extras = [], noMe = false, noTrails = false, onMap, measure = false }) {
  const box = useRef(null);
  const mapRef = useRef(null);
  const layer = useRef({ markers: new Map(), circles: new Map(), trails: new Map(), me: null, meCircle: null, tiles: null, mode: null, places: [], meet: null, myTrail: null, extras: [] });
  const [showTrail, setShowTrail] = React.useState(false);
  const lpRef = useRef(onLongPress); lpRef.current = onLongPress;
  const onMapRef = useRef(onMap); onMapRef.current = onMap;
  const measureRef = useRef(measure); measureRef.current = measure;
  const meas = useRef({ pts: [], line: null, dots: [], label: null });
  const [measTotal, setMeasTotal] = React.useState(0);
  function addMeasure(ll) {
    const map = mapRef.current, m = meas.current;
    m.pts.push(ll);
    m.dots.push(L.circleMarker(ll, { radius: 6, color: '#fff', weight: 2, fillColor: '#ff7a1a', fillOpacity: 1 }).addTo(map));
    if (m.line) m.line.setLatLngs(m.pts); else m.line = L.polyline(m.pts, { color: '#ff7a1a', weight: 4, dashArray: '8 6' }).addTo(map);
    let d = 0; for (let i = 1; i < m.pts.length; i++) d += distM({ lat: m.pts[i - 1].lat, lng: m.pts[i - 1].lng }, { lat: m.pts[i].lat, lng: m.pts[i].lng });
    setMeasTotal(d);
  }
  useEffect(() => {
    if (measure) return;
    const map = mapRef.current, m = meas.current;
    if (!map) return;
    m.dots.forEach(x => map.removeLayer(x)); if (m.line) map.removeLayer(m.line);
    meas.current = { pts: [], line: null, dots: [] }; setMeasTotal(0);
  }, [measure]);
  const myLoc = useStore(s => s.myLoc);
  const themeSetting = useStore(s => s.settings.theme);
  const rx = useStore(s => s.rx);
  useStore(s => s.pres);
  const fitted = useRef(false);
  const modeRef = useRef(null);

  const themeMode = () => document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';

  useEffect(() => {
    const map = L.map(box.current, { zoomControl: false, attributionControl: true, maxZoom: 21, zoomSnap: 0.5 }).setView([-2.5, 118], 4);
    mapRef.current = map;
    map.on('contextmenu', e => lpRef.current?.(e.latlng));
    map.on('click', e => { if (measureRef.current) addMeasure(e.latlng); });
    onMapRef.current?.(map);
    setTimeout(() => map.invalidateSize(), 120);
    const ro = new ResizeObserver(() => map.invalidateSize());
    ro.observe(box.current);
    return () => { ro.disconnect(); map.remove(); mapRef.current = null; layer.current.markers.clear(); layer.current.circles.clear(); };
  }, []);

  function setTiles(mode) {
    const map = mapRef.current, l = layer.current;
    if (!map || l.mode === mode) return;
    if (l.tiles) map.removeLayer(l.tiles);
    l.tiles = new CachedTileLayer(TILES[mode], { maxZoom: 21, maxNativeZoom: mode === 'esri' ? 18 : 19, attribution: ATTR[mode], className: mode === 'dark' ? 'tiles-dark' : '' }).addTo(map);
    l.mode = mode;
  }
  const resolveMode = () => (STYLES[styleIdx] === 'base' ? themeMode() : STYLES[styleIdx]);
  useEffect(() => { setTiles(resolveMode()); }, [themeSetting]);

  // members
  useEffect(() => {
    const map = mapRef.current, l = layer.current;
    if (!map) return;
    const seen = new Set();
    for (const p of people) {
      if (!p.card.loc) continue;
      seen.add(p.key);
      const ll = [p.card.loc.lat, p.card.loc.lng];
      const online = isOnline(p.uid, p.card);
      const html = markerHtml(p.card, online, rx?.uid === p.uid);
      let m = l.markers.get(p.key);
      if (!m) {
        m = L.marker(ll, { icon: L.divIcon({ html, className: '', iconSize: [46, 46], iconAnchor: [23, 53] }), zIndexOffset: 100 }).addTo(map);
        m.on('click', () => { tapFx(); onSelect?.(p); });
        l.markers.set(p.key, m);
      } else {
        m.setLatLng(ll);
        if (m._html !== html) m.setIcon(L.divIcon({ html, className: '', iconSize: [46, 46], iconAnchor: [23, 53] }));
      }
      m._html = html;
      const tr = noTrails ? [] : (p.card.trail || []).map(t => [t[0], t[1]]);
      if (tr.length > 1) {
        tr.push(ll);
        let pl = l.trails.get(p.key);
        if (!pl) { pl = L.polyline(tr, { color: p.card.color, weight: 3.5, opacity: 0.75, dashArray: '2 8', lineCap: 'round' }).addTo(map); l.trails.set(p.key, pl); }
        else pl.setLatLngs(tr);
      } else if (l.trails.has(p.key)) { map.removeLayer(l.trails.get(p.key)); l.trails.delete(p.key); }
      let c = l.circles.get(p.key);
      const r = Math.max(2, p.card.loc.acc || 10);
      if (!c) { c = L.circle(ll, { radius: r, color: p.card.color, weight: 1.5, fillOpacity: 0.12, opacity: 0.6 }).addTo(map); l.circles.set(p.key, c); }
      else { c.setLatLng(ll); c.setRadius(r); }
    }
    for (const [k, m] of l.markers) if (!seen.has(k)) { map.removeLayer(m); l.markers.delete(k); }
    for (const [k, c] of l.circles) if (!seen.has(k)) { map.removeLayer(c); l.circles.delete(k); }
    for (const [k, t] of l.trails) if (!seen.has(k)) { map.removeLayer(t); l.trails.delete(k); }
    if (!fitted.current) { if (fit(false)) fitted.current = true; }
  }, [people, rx]);

  // me
  useEffect(() => {
    const map = mapRef.current, l = layer.current;
    if (!map || !myLoc) return;
    const ll = [myLoc.lat, myLoc.lng];
    if (!l.me) {
      l.me = L.marker(ll, { icon: L.divIcon({ html: '<div class="me-dot"></div>', className: '', iconSize: [22, 22], iconAnchor: [11, 11] }), zIndexOffset: 50 }).addTo(map);
      l.meCircle = L.circle(ll, { radius: myLoc.acc, color: '#35a8ff', weight: 1, fillOpacity: 0.12 }).addTo(map);
    } else { l.me.setLatLng(ll); l.meCircle.setLatLng(ll); l.meCircle.setRadius(myLoc.acc); }
    if (!fitted.current) { if (fit(false)) fitted.current = true; }
  }, [myLoc]);

  useEffect(() => { if (fitKey) fit(true); }, [fitKey]);

  // saved places (geofences) and meeting point
  useEffect(() => {
    const map = mapRef.current, l = layer.current;
    if (!map) return;
    l.places.forEach(x => map.removeLayer(x));
    l.places = [];
    for (const p of places) {
      l.places.push(L.circle([p.lat, p.lng], { radius: p.r, color: '#35d0ff', weight: 1.5, dashArray: '4 6', fillOpacity: 0.06 }).addTo(map));
      l.places.push(L.marker([p.lat, p.lng], { icon: L.divIcon({ html: `<div class="place-lbl">${esc(p.name)}</div>`, className: '', iconSize: [0, 0] }), interactive: false }).addTo(map));
    }
    if (l.meet) { map.removeLayer(l.meet); l.meet = null; }
    if (meet) l.meet = L.marker([meet.lat, meet.lng], { icon: L.divIcon({ html: `<div class="meet-flag"><span>🚩</span><b>${esc(meet.label || 'Titik kumpul')}</b></div>`, className: '', iconSize: [30, 30], iconAnchor: [8, 30] }), zIndexOffset: 400 }).addTo(map);
  }, [JSON.stringify(places), JSON.stringify(meet)]);

  // game overlays (area, zone, reveals…)
  useEffect(() => {
    const map = mapRef.current, l = layer.current;
    if (!map) return;
    l.extras.forEach(x => map.removeLayer(x));
    l.extras = [];
    for (const e of extras) {
      l.extras.push(L.circle([e.lat, e.lng], { radius: e.r, color: e.color, weight: e.dash ? 2 : 2.5, dashArray: e.dash ? '6 8' : null, fillOpacity: e.fill ?? (e.dash ? 0.03 : 0.18) }).addTo(map));
      if (e.label) l.extras.push(L.marker([e.labelTop ? e.lat + e.r / 111320 : e.lat, e.lng], { icon: L.divIcon({ html: `<div class="place-lbl" style="color:${e.color}">${esc(e.label)}</div>`, className: '', iconSize: [0, 0] }), interactive: false }).addTo(map));
    }
    if (!fitted.current && extras.length && !l.markers.size) { const a = extras[0]; map.setView([a.lat, a.lng], 17); fitted.current = true; }
  }, [JSON.stringify(extras)]);

  // my own breadcrumb trail
  useEffect(() => {
    const map = mapRef.current, l = layer.current;
    if (!map) return;
    if (l.myTrail) { map.removeLayer(l.myTrail); l.myTrail = null; }
    if (showTrail) {
      const t = getTrail(300).map(p => [p[0], p[1]]);
      if (t.length > 1) l.myTrail = L.polyline(t, { color: '#35a8ff', weight: 4, opacity: 0.85 }).addTo(map);
    }
  }, [showTrail, myLoc]);

  function fit(anim = true) {
    const map = mapRef.current, l = layer.current;
    if (!map) return false;
    const pts = [...l.markers.values()].map(m => m.getLatLng());
    if (l.me) pts.push(l.me.getLatLng());
    if (!pts.length) return false;
    if (pts.length === 1) map.setView(pts[0], 18, { animate: anim });
    else map.fitBounds(L.latLngBounds(pts).pad(0.3), { animate: anim, maxZoom: 19 });
    return true;
  }

  return (
    <div className="map-wrap">
      <div ref={box} className="map" />
      {measure && <div className="measure-pill">📏 {measTotal ? fmtDist(measTotal) : 'Tap titik-titik di peta'}</div>}
      <div className="map-fabs">
        <button className="map-fab" aria-label="Lokasi saya" onClick={() => { tapFx(); const l = layer.current; if (l.me) mapRef.current.setView(l.me.getLatLng(), 19); }}><Crosshair size={20} /></button>
        <button className="map-fab" aria-label="Semua" onClick={() => { tapFx(); fit(true); }}><Maximize size={19} /></button>
        <button className="map-fab" aria-label="Jejak saya" style={showTrail ? { background: 'var(--primary)', color: 'var(--primary-ink)' } : undefined} onClick={() => { tapFx(); setShowTrail(v => !v); }}><Footprints size={19} /></button>
        <button className="map-fab" aria-label="Satelit" onClick={() => { tapFx(); styleIdx = (styleIdx + 1) % STYLES.length; try { localStorage.setItem('app:mapStyle', STYLES[styleIdx]); } catch { /* ignore */ } setTiles(resolveMode()); }}><LayersIcon size={19} /></button>
      </div>
    </div>
  );
}
