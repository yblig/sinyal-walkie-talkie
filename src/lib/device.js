// Contacts, notifications, share, clipboard — native with browser fallbacks.
import { Capacitor } from '@capacitor/core';
import { Contacts } from '@capacitor-community/contacts';
import { LocalNotifications } from '@capacitor/local-notifications';
import { Share } from '@capacitor/share';
import { Clipboard } from '@capacitor/clipboard';
import { S } from '../store.js';

const isNative = Capacitor.isNativePlatform();

export function normalizePhone(raw, cc = S().settings.countryCode || '62') {
  let d = String(raw || '').replace(/[^\d+]/g, '');
  if (!d) return '';
  if (d.startsWith('+')) d = d.slice(1);
  else if (d.startsWith('00')) d = d.slice(2);
  else if (d.startsWith('0')) d = cc + d.slice(1);
  else if (!d.startsWith(cc) && d.length <= 11) d = cc + d;
  d = d.replace(/\D/g, '');
  return d.length >= 8 && d.length <= 15 ? d : '';
}

export function prettyPhone(d) {
  if (!d) return '';
  const cc = S().settings.countryCode || '62';
  if (d.startsWith(cc)) { const r = d.slice(cc.length); return `+${cc} ${r.replace(/(\d{3})(\d{4})(\d+)/, '$1-$2-$3')}`; }
  return '+' + d;
}

export const contactsAvailable = () => isNative;

export async function readContacts() {
  if (!isNative) throw new Error('NATIVE_ONLY');
  const perm = await Contacts.requestPermissions();
  if (perm.contacts !== 'granted') throw new Error('DENIED');
  const { contacts } = await Contacts.getContacts({ projection: { name: true, phones: true } });
  const out = [];
  const seen = new Set();
  for (const c of contacts || []) {
    const name = c.name?.display || [c.name?.given, c.name?.family].filter(Boolean).join(' ') || '';
    for (const p of c.phones || []) {
      const n = normalizePhone(p.number);
      if (!n || seen.has(n)) continue;
      seen.add(n);
      out.push({ name: name || prettyPhone(n), phone: n });
    }
  }
  out.sort((a, b) => a.name.localeCompare(b.name, 'id'));
  return out;
}

let notifReady = null;
export async function requestNotif() {
  if (!isNative) { try { if ('Notification' in window && Notification.permission === 'default') await Notification.requestPermission(); } catch { /* ignore */ } return; }
  try { const r = await LocalNotifications.requestPermissions(); notifReady = r.display === 'granted'; } catch { notifReady = false; }
}

let nid = 100;
export async function notify(title, body) {
  if (!S().settings.notif) return;
  if (!isNative) { try { if (Notification.permission === 'granted') new Notification(title, { body }); } catch { /* ignore */ } return; }
  try {
    if (notifReady === null) { const p = await LocalNotifications.checkPermissions(); notifReady = p.display === 'granted'; }
    if (!notifReady) return;
    await LocalNotifications.schedule({ notifications: [{ id: ++nid, title, body, smallIcon: 'ic_stat_notify', iconColor: '#ff7a1a' }] });
  } catch (e) { console.warn('notify', e); }
}

export async function shareText(text, title = 'Sinyal') {
  try {
    if (isNative) { await Share.share({ title, text, dialogTitle: title }); return true; }
    if (navigator.share) { await navigator.share({ title, text }); return true; }
  } catch { return false; }
  await copyText(text);
  return 'copied';
}

export async function copyText(text) {
  try { if (isNative) await Clipboard.write({ string: text }); else await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

export async function readClipboard() {
  try { if (isNative) { const r = await Clipboard.read(); return r.value || ''; } return await navigator.clipboard.readText(); } catch { return ''; }
}

export function openExternal(url) { window.open(url, '_blank'); }
export const APP_URL = 'https://github.com/yblig/sinyal-walkie-talkie/releases/latest';
export const WEB_URL = 'https://sinyal-walkie-talkie.vercel.app/';
export const joinLink = (code, name) => `${WEB_URL}#join=${code}${name ? '&n=' + encodeURIComponent(name) : ''}`;
export function nameFromLink(text) { const m = String(text || '').match(/[#&]n=([^&\s]+)/); try { return m ? decodeURIComponent(m[1]).slice(0, 28) : ''; } catch { return ''; } }
export const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
export const isWeb = !isNative;

// Opens the SMS app with recipients + text. SMS works with weak signal and no mobile data.
export function openSms(numbers, body) {
  const nums = numbers.filter(Boolean).map(n => '+' + n.replace(/^\+/, ''));
  const b = encodeURIComponent(body);
  const url = isIOS() ? `sms:/open?addresses=${nums.join(',')}&body=${b}` : `sms:${nums.join(',')}?body=${b}`;
  window.location.href = url;
}

// invite code from a link like https://…/#join=SNY-xxxx (the fragment never reaches any server)
export let pendingJoin = null;
try {
  const m = location.hash.match(/join=(SNY-[A-Za-z0-9_-]{43})/);
  if (m) { pendingJoin = m[1] + (location.hash.match(/&n=[^&]*/)?.[0] || ''); history.replaceState(null, '', location.pathname + location.search); }
} catch { /* ignore */ }
export function takePendingJoin() { const c = pendingJoin; pendingJoin = null; return c; }

// Input next to a fixed "+<cc>" prefix → full number digits
export function phoneFromLocal(input, cc = S().settings.countryCode || '62') {
  const d = String(input || '').replace(/[^\d+]/g, '');
  if (!d) return '';
  if (d.startsWith('+') || d.startsWith('0')) return normalizePhone(d, cc);
  if (d.startsWith(cc) && d.length >= cc.length + 8) return normalizePhone('+' + d, cc);
  return normalizePhone('0' + d, cc);
}
export function phoneToLocal(full, cc = S().settings.countryCode || '62') {
  return full && full.startsWith(cc) ? full.slice(cc.length) : (full || '');
}
