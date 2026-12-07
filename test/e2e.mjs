import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
const OUT = process.env.LAND ? 'shots/land' : 'shots'; fs.mkdirSync(OUT, { recursive: true });
const srv = { kill() {} };
const URL = 'http://localhost:4300/?broker=ws://localhost:8888/mqtt';
for (let i = 0; i < 40; i++) { try { await fetch('http://localhost:4300/'); break; } catch { await new Promise(r => setTimeout(r, 250)); } }
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
const FP = { kamar: { 'aa:01': -44, 'bb:02': -71, 'cc:03': -82, 'dd:04': -60 }, dapur: { 'aa:01': -76, 'bb:02': -47, 'cc:03': -64, 'dd:04': -85 }, tamu: { 'aa:01': -63, 'bb:02': -62, 'cc:03': -50, 'dd:04': -72 } };
async function mk(name, lat, lng) {
  const ctx = await browser.newContext({ viewport: process.env.LAND ? { width: 844, height: 390 } : { width: 390, height: 844 }, deviceScaleFactor: 2, permissions: ['microphone', 'geolocation', 'clipboard-read', 'clipboard-write'], geolocation: { latitude: lat, longitude: lng, accuracy: 6 }, hasTouch: false });
  await ctx.addInitScript(fp => { window.__wifiRoom = 'kamar'; window.__mockWifi = () => { const b = fp[window.__wifiRoom]; const o = {}; for (const k in b) o[k] = b[k] + Math.round((Math.random() - .5) * 6); return o; }; }, FP);
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(name + ': ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errs.push(name + ' console: ' + m.text()); });
  page.errs = errs;
  await page.goto(URL);
  await page.waitForTimeout(800);
  return page;
}
const shot = async (p, n) => { await p.waitForTimeout(500); await p.screenshot({ path: `${OUT}/${n}.png` }); console.log('shot', n); };
const tapText = async (p, t) => { await p.locator('button', { hasText: t }).first().click(); await p.waitForTimeout(350); };

async function onboard(p, name, phone, tag) {
  if (tag) await shot(p, tag + '-01-slide');
  await tapText(p, 'Lanjut');
  if (tag) await shot(p, tag + '-02-slide2');
  await tapText(p, 'Lewati');
  await p.locator('input').first().fill(name);
  await p.locator('input[inputmode=tel]').fill(phone);
  if (tag) await shot(p, tag + '-03-profile');
  await tapText(p, 'Simpan & lanjut');
  await p.waitForTimeout(500);
  if (tag) await shot(p, tag + '-04-perms');
  await tapText(p, 'Masuk ke Sinyal');
  await p.waitForTimeout(1200);
}

const A = await mk('A', -5.14770, 119.43270);
const B = await mk('B', -5.14735, 119.43305);
await onboard(A, 'Andi', '81234567890', 'a');
await onboard(B, 'Budi Santoso', '81298765432');
await shot(A, 'a-05-empty');
await tapText(A, 'Bikin grup');
await A.locator('.sheet input').fill('Tim Futsal');
await shot(A, 'a-06-create');
await tapText(A, 'Buat grup');
await A.waitForTimeout(1500);
await shot(A, 'a-07-invite');
const code = (await A.locator('.code-box').innerText()).trim();
console.log('code', code.slice(0, 12));
await A.keyboard.press('Escape'); await A.waitForTimeout(600);

// B finds A from contacts by number, then joins
await B.getByText('Kontak', { exact: true }).click(); await B.waitForTimeout(400);
await B.locator('input[inputmode=tel]').fill('81234567890');
await B.locator('button[aria-label=Cek]').click();
await B.waitForTimeout(1500);
await shot(B, 'b-01-contact-found');
await B.getByText('Kanal', { exact: true }).click(); await B.waitForTimeout(400);
await tapText(B, 'Gabung pakai kode');
await B.locator('.sheet textarea').fill(code);
await B.locator('.sheet button.primary').click();
await B.waitForTimeout(2500);
await shot(A, 'a-08-joined-toast');
// B talks
const ptt = B.locator('[data-ptt]');
const bb = await ptt.boundingBox();
await B.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2);
await B.mouse.down(); await B.waitForTimeout(1200);
await shot(B, 'b-02-recording');
await B.waitForTimeout(1500);
await B.mouse.up();
await B.waitForTimeout(2500);
await shot(A, 'a-09-rx');
await A.waitForTimeout(3000);
// A replies
const pa = A.locator('[data-ptt]'); const ab = await pa.boundingBox();
await A.mouse.move(ab.x + ab.width / 2, ab.y + ab.height / 2); await A.mouse.down(); await A.waitForTimeout(2200); await A.mouse.up();
await A.waitForTimeout(2000);
await shot(A, 'a-10-feed');
await shot(B, 'b-03-feed');
// map
await A.locator('.seg button', { hasText: 'Peta' }).click(); await A.waitForTimeout(2500);
await shot(A, 'a-11-map');
// floor plan
await A.locator('.seg button', { hasText: 'Denah' }).click(); await A.waitForTimeout(600);
await shot(A, 'a-12-plan-empty');
await tapText(A, 'Daftarin ruangan');
await A.waitForTimeout(600);
await shot(A, 'a-13-wiz-pick');
async function addRoom(label, wifi, s1, s2, last) {
  await A.evaluate(w => { window.__wifiRoom = w; }, wifi);
  await A.locator('.room-tile', { hasText: new RegExp('^' + label + '$') }).first().click();
  await A.waitForTimeout(700);
  if (label === 'Kamar') await shot(A, 'a-14-wiz-ready');
  await tapText(A, 'Mulai');
  await A.evaluate(n => window.__walkStep(n), s1);
  await A.waitForTimeout(2500);
  if (label === 'Kamar') await shot(A, 'a-15-wiz-walk');
  await tapText(A, 'Sampai pojok');
  await A.evaluate(n => window.__walkStep(n), s2);
  await A.waitForTimeout(2500);
  await tapText(A, 'Selesai');
  await A.waitForTimeout(600);
  if (label === 'Kamar') await shot(A, 'a-16-wiz-done');
  await tapText(A, last ? 'Simpan & selesai' : 'Simpan & daftarin');
  await A.waitForTimeout(900);
}
await addRoom('Kamar', 'kamar', 6, 5);
await addRoom('Dapur', 'dapur', 5, 4);
await addRoom('Ruang Tamu', 'tamu', 7, 6, true);
await A.waitForTimeout(800);
// B detects being in the kitchen
await B.evaluate(() => { window.__wifiRoom = 'dapur'; });
await B.waitForTimeout(1000);
await A.evaluate(() => { window.__wifiRoom = 'tamu'; });
await B.evaluate(async () => { await window.__sinyal.detectOnce(); await window.__sinyal.detectOnce(); });
await A.evaluate(async () => { await window.__sinyal.detectOnce(); await window.__sinyal.detectOnce(); });
await B.waitForTimeout(2500);
await shot(A, 'a-17-plan-people');
await A.locator('button', { hasText: 'Bukan' }).first().click(); await A.waitForTimeout(700);
await shot(A, 'a-18-teach');
await A.keyboard.press('Escape'); await A.waitForTimeout(500);
await B.locator('.seg button', { hasText: 'Denah' }).click(); await B.waitForTimeout(800);
await shot(B, 'b-04-plan');
await A.locator('.seg button', { hasText: 'Tim' }).click(); await A.waitForTimeout(600);
await shot(A, 'a-19-members');
await A.locator('.screen').last().locator('.header .icon-btn').first().click(); await A.waitForTimeout(600);
await shot(A, 'a-20-channels');
await A.getByText('Peta', { exact: true }).last().click(); await A.waitForTimeout(2000);
await shot(A, 'a-21-worldmap');
await A.getByText('Profil', { exact: true }).last().click(); await A.waitForTimeout(600);
await shot(A, 'a-22-profile');
console.log('ERRORS:\n' + [...A.errs, ...B.errs].join('\n'));
await browser.close(); srv.kill();
process.exit(0);
