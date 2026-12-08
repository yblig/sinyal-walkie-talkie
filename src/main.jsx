import React from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import '@fontsource/space-grotesk/500.css';
import '@fontsource/space-grotesk/700.css';
import '@fontsource/jetbrains-mono/500.css';
import '@fontsource/jetbrains-mono/700.css';
import 'leaflet/dist/leaflet.css';
import './theme.css';
import { storage } from './lib/storage.js';
import { native } from './lib/native.js';
import { loadPersisted, toast } from './store.js';
import { loadSfx } from './lib/sfx.js';
import App from './App.jsx';
import { registerSW } from './lib/push.js';
import { S, set } from './store.js';
import { detectOnce } from './lib/rooms.js';
window.__sinyal = { S, set, detectOnce };

async function boot() {
  await storage.init();
  loadPersisted();
  await native.init();
  native.toast = msg => toast(msg === 'Press back again to exit' ? 'Tekan kembali sekali lagi buat keluar' : msg);
  loadSfx();
  registerSW();
  createRoot(document.getElementById('app')).render(<App />);
  setTimeout(() => native.hideSplash(), 150);
}
boot();
