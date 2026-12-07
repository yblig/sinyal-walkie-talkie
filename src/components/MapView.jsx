import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import { Crosshair, Maximize, Layers as LayersIcon } from 'lucide-react';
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

function markerHtml(card, online, talking) {
  const room = card.room?.name ? `<small>· ${esc(card.room.name)}</small>` : '';
  const ago = online ? '' : `<small style="color:#ccc">· ${esc(timeAgo(card.loc?.ts || card.ts))}</small>`;
  return `<div class="mk ${online ? '' : 'off'} ${talking ? 'talk' : ''}">
    <div class="av" style="background:radial-gradient(circle at 30% 25%, color-mix(in srgb, ${card.color} 55%, #fff), ${card.color} 60%)">${esc(initials(card.name))}</div>
    <div class="tail"></div><div class="lbl">${esc(card.name)}${room}${ago}</div></div>`;
}

// people: [{ key, uid, gid, card }]
export default function MapView({ people, onSelect, fitKey }) {
  const box = useRef(null);
  const mapRef = useRef(null);
  const layer = useRef({ markers: new Map(), circles: new Map(), trails: new Map(), me: null, meCircle: null, tiles: null, mode: null });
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
    setTimeout(() => map.invalidateSize(), 120);
    const ro = new ResizeObserver(() => map.invalidateSize());
    ro.observe(box.current);
    return () => { ro.disconnect(); map.remove(); mapRef.current = null; layer.current.markers.clear(); layer.current.circles.clear(); };
  }, []);

  function setTiles(mode) {
    const map = mapRef.current, l = layer.current;
    if (!map || l.mode === mode) return;
    if (l.tiles) map.removeLayer(l.tiles);
    l.tiles = L.tileLayer(TILES[mode], { maxZoom: 21, maxNativeZoom: mode === 'esri' ? 18 : 19, attribution: ATTR[mode], className: mode === 'dark' ? 'tiles-dark' : '' }).addTo(map);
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
      const tr = (p.card.trail || []).map(t => [t[0], t[1]]);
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
      <div className="map-fabs">
        <button className="map-fab" aria-label="Lokasi saya" onClick={() => { tapFx(); const l = layer.current; if (l.me) mapRef.current.setView(l.me.getLatLng(), 19); }}><Crosshair size={20} /></button>
        <button className="map-fab" aria-label="Semua" onClick={() => { tapFx(); fit(true); }}><Maximize size={19} /></button>
        <button className="map-fab" aria-label="Satelit" onClick={() => { tapFx(); styleIdx = (styleIdx + 1) % STYLES.length; try { localStorage.setItem('app:mapStyle', STYLES[styleIdx]); } catch { /* ignore */ } setTiles(resolveMode()); }}><LayersIcon size={19} /></button>
      </div>
    </div>
  );
}
