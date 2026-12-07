import { chromium } from 'playwright';
import fs from 'node:fs';
fs.mkdirSync('shots/feat', { recursive: true });
const BASE = 'http://localhost:4300/?broker=ws://localhost:8888/mqtt&cloud=http://localhost:8899/api/kv';
const errs = [];
const btn = async (p, t) => { await p.locator('button', { hasText: t }).first().click(); await p.waitForTimeout(400); };
const shot = async (p, n) => { await p.waitForTimeout(500); await p.screenshot({ path: `shots/feat/${n}.png` }); console.log('shot', n); };
async function onboard(p, name, phone) {
  await btn(p, 'Lewati'); await p.locator('input').first().fill(name); await p.locator('input[inputmode=tel]').fill(phone);
  await btn(p, 'Simpan & lanjut'); await p.waitForTimeout(400); await btn(p, 'Masuk ke Sinyal'); await p.waitForTimeout(1200);
}
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
const mk = async (lat, lng) => { const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, permissions: ['geolocation', 'microphone'], geolocation: { latitude: lat, longitude: lng, accuracy: 5 } }); const p = await ctx.newPage(); p.ctx = ctx; p.on('pageerror', e => errs.push(e.message)); await p.goto(BASE); await p.waitForTimeout(800); return p; };
const A = await mk(-5.1477, 119.4327), B = await mk(-5.1440, 119.4370);
await onboard(A, 'Andi', '81234567890'); await onboard(B, 'Mama', '81311112222');
await btn(A, 'Bikin grup'); await A.locator('.sheet input').fill('Keluarga'); await btn(A, 'Buat grup'); await A.waitForTimeout(1200);
const code = (await A.locator('.code-box').innerText()).trim(); await A.keyboard.press('Escape');
await btn(B, 'Gabung pakai kode'); await B.locator('.sheet textarea').fill(code); await B.locator('.sheet button.primary').click(); await B.waitForTimeout(3000);
// text + quick status
await B.locator('.quick-row .chip', { hasText: 'OTW' }).click(); await B.waitForTimeout(400);
await B.locator('.quick-row .chip', { hasText: 'Ketik' }).click();
await B.locator('.text-row input').fill('Nanti jemput di depan sekolah ya'); await B.keyboard.press('Enter'); await B.waitForTimeout(1200);
// react on A via context menu
await A.locator('.bubble', { hasText: 'Nanti jemput' }).click({ button: 'right' }); await A.waitForTimeout(500);
await shot(A, '01-actions');
await A.locator('.react-btn').first().click(); await A.waitForTimeout(1200);
// roll call from A
await A.locator('[aria-label=Panggil]').click(); await A.waitForTimeout(400);
await shot(A, '02-callsheet');
await A.locator('.sheet .row', { hasText: 'Absen' }).click(); await A.waitForTimeout(1500);
await shot(B, '03-rollcall-banner');
await B.locator('.roll-banner button', { hasText: 'Aman' }).click(); await B.waitForTimeout(1200);
await shot(A, '04-feed');
await shot(B, '05-feed-B');
// places + geofence: A saves "Rumah" at the spot B will walk into
await A.locator('.seg button', { hasText: 'Peta' }).click(); await A.waitForTimeout(1500);
await A.locator('.map-actions .chip', { hasText: 'Tempat' }).click(); await A.waitForTimeout(400);
await A.locator('.sheet input').fill('Rumah'); await A.locator('.sheet .chip', { hasText: '100 m' }).click();
await A.locator('.sheet button.primary').click(); await A.waitForTimeout(800); await A.keyboard.press('Escape');
await B.ctx.setGeolocation({ latitude: -5.14775, longitude: 119.43275, accuracy: 5 }); await B.waitForTimeout(6000);
await A.locator('.map-actions .chip', { hasText: 'Check-in' }).click(); await A.waitForTimeout(800);
// meet point via long-press (contextmenu) on map
const mb = await A.locator('.map').boundingBox();
await A.mouse.click(mb.x + mb.width * 0.3, mb.y + mb.height * 0.4, { button: 'right' }); await A.waitForTimeout(600);
await A.locator('.sheet input').fill('Gerbang'); await btn(A, 'Jadikan titik kumpul'); await A.waitForTimeout(1500);
await shot(A, '06-map');
// compass finder
await A.locator('.map-panel .card', { hasText: 'Mama' }).last().click(); await A.waitForTimeout(600);
await btn(A, 'Cari arah'); await A.waitForTimeout(900);
await shot(A, '07-finder');
await A.keyboard.press('Escape'); await A.waitForTimeout(300);
await A.locator('.seg button', { hasText: 'Radio' }).click(); await A.waitForTimeout(800);
await shot(A, '08-feed-geo');
// SOS from B
await B.locator('[aria-label=SOS]').click(); await B.waitForTimeout(1200);
await shot(B, '09-sos-countdown');
await btn(B, 'Kirim sekarang'); await B.waitForTimeout(1500);
await shot(B, '10-sos-sent');
await shot(A, '11-sos-alert');
console.log('overlays A', await A.locator('.sos-overlay').count(), 'B', await B.locator('.sos-overlay').count()); await A.locator('.sos-overlay button', { hasText: 'Oke' }).click({ timeout: 5000 }).catch(e => console.log('A oke fail', e.message.split('\n')[0])); await B.locator('.sos-overlay button', { hasText: 'Aku udah aman' }).click({ timeout: 5000 }).catch(e => console.log('B close fail', e.message.split('\n')[0])); await A.waitForTimeout(500); console.log('after A', await A.locator('.sos-overlay').count(), 'B', await B.locator('.sos-overlay').count());
// simple mode + text size
await B.keyboard.press('Escape'); await B.waitForTimeout(600); await B.getByText('Profil', { exact: true }).last().click(); await B.waitForTimeout(500);
await B.locator('.row', { hasText: 'Mode Simpel' }).locator('.toggle').click(); await B.waitForTimeout(600);
await shot(B, '12-profile-simple');
await B.getByText('Kanal', { exact: true }).last().click(); await B.waitForTimeout(400);
await B.locator('.ch-card').first().click(); await B.waitForTimeout(900);
await shot(B, '13-simple-channel');
await B.getByText('Profil', { exact: true }).last().click().catch(() => {});
console.log('ERRORS', errs.join(' | '));
await b.close(); process.exit(0);
