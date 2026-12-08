import { chromium } from 'playwright';
import fs from 'node:fs';
fs.mkdirSync('shots/v3', { recursive: true });
const BASE = 'http://localhost:4300/?broker=ws://localhost:8888/mqtt&cloud=http://localhost:8899/api/kv';
const errs = [];
const step = async (n, f) => { try { await f(); console.log('ok', n); } catch (e) { console.log('FAIL', n, e.message.split('\n')[0]); } };
const btn = async (p, t) => { await p.locator('button', { hasText: t }).first().click(); await p.waitForTimeout(400); };
const shot = async (p, n) => { await p.waitForTimeout(500); await p.screenshot({ path: `shots/v3/${n}.png` }); };
async function onboard(p, name, phone) {
  await btn(p, 'Lewati'); await p.locator('input').first().fill(name); await p.locator('input[inputmode=tel]').fill(phone);
  await btn(p, 'Simpan & lanjut'); await p.waitForTimeout(400); await btn(p, 'Masuk ke Sinyal'); await p.waitForTimeout(1200);
}
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
const mk = async (lat, lng) => { const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, permissions: ['geolocation', 'microphone'], geolocation: { latitude: lat, longitude: lng, accuracy: 5 } }); const p = await ctx.newPage(); p.ctx = ctx; p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => d.accept('Ambil jemuran')); await p.goto(BASE); await p.waitForTimeout(800); return p; };
const A = await mk(-5.1477, 119.4327), B = await mk(-5.1440, 119.4370);
await onboard(A, 'Andi', '81234567890'); await onboard(B, 'Mama', '81311112222');
await btn(A, 'Bikin grup'); await A.locator('.sheet input').fill('Keluarga'); await btn(A, 'Buat grup'); await A.waitForTimeout(1200);
const code = (await A.locator('.code-box').innerText()).trim(); await A.keyboard.press('Escape');
await btn(B, 'Gabung pakai kode'); await B.locator('.sheet textarea').fill(code); await B.locator('.sheet button.primary').click(); await B.waitForTimeout(3000);

await step('sticker', async () => { await B.locator('[aria-label=Stiker]').click(); await B.waitForTimeout(400); await shot(B, '01-stickers'); await B.locator('.sticker-grid button, .sticker-grid > *').first().click(); await B.waitForTimeout(1200); });
await step('poll', async () => {
  await A.locator('[aria-label=Panggil]').click(); await A.waitForTimeout(400);
  await A.locator('.sheet .row', { hasText: 'Bikin voting' }).click(); await A.waitForTimeout(700);
  const ins = A.locator('.sheet input'); await ins.nth(0).fill('Makan malam di mana?'); await ins.nth(1).fill('Bakso'); await ins.nth(2).fill('Coto');
  await btn(A, 'Kirim voting'); await A.waitForTimeout(1500);
  await B.locator('.poll-opt', { hasText: 'Coto' }).first().click(); await B.waitForTimeout(1500);
});
await step('photo', async () => {
  const png = await A.screenshot({ clip: { x: 0, y: 0, width: 390, height: 300 } }); fs.writeFileSync('/tmp/pic.png', png);
  await A.locator('input[type=file]').first().setInputFiles('/tmp/pic.png'); await A.waitForTimeout(800);
  const send = A.locator('.sheet button.primary'); if (await send.count()) { await send.first().click(); }
  await A.waitForTimeout(2500);
});
await step('reply+mention', async () => {
  await B.locator('.bubble').last().click({ button: 'right' }); await B.waitForTimeout(400);
  await btn(B, 'Balas'); await B.waitForTimeout(300);
  if (!(await B.locator('.text-row input').count())) await B.locator('.quick-row .chip', { hasText: 'Ketik' }).click();
  await B.locator('.text-row input').fill('Coto aja @Andi'); await B.keyboard.press('Enter'); await B.waitForTimeout(1500);
});
await shot(A, '02-feed-A'); await shot(B, '03-feed-B');
await step('map chips', async () => {
  await A.locator('.seg button', { hasText: 'Peta' }).click(); await A.waitForTimeout(1500);
  await A.locator('.map-actions .chip', { hasText: 'Ukur' }).click(); await A.waitForTimeout(300);
  const mb = await A.locator('.map').boundingBox();
  await A.mouse.click(mb.x + mb.width * 0.3, mb.y + mb.height * 0.3); await A.waitForTimeout(200);
  await A.mouse.click(mb.x + mb.width * 0.7, mb.y + mb.height * 0.5); await A.waitForTimeout(500);
  await shot(A, '04-measure');
  await A.locator('.map-actions .chip', { hasText: 'Selesai ukur' }).click(); await A.waitForTimeout(300);
  await A.locator('.map-actions .chip', { hasText: 'Timer aman' }).click(); await A.waitForTimeout(500);
  await shot(A, '05-timer-sheet');
  await A.locator('.sheet .chip', { hasText: '15 mnt' }).click(); await A.locator('.sheet input').fill('Pulang les'); await btn(A, 'Mulai timer'); await A.waitForTimeout(1200);
  await shot(A, '06-timer-banner');
  console.log('banner', await A.locator('.safe-banner').count());
  await A.locator('.safe-banner button.ok').click(); await A.waitForTimeout(500);
  console.log('banner after', await A.locator('.safe-banner').count());
});
await step('team tools', async () => {
  await A.locator('.seg button', { hasText: 'Tim' }).click(); await A.waitForTimeout(800);
  await A.locator('.row', { hasText: 'Statistik grup' }).click(); await A.waitForTimeout(600); await shot(A, '07-stats'); await A.keyboard.press('Escape'); await A.waitForTimeout(400);
  await A.locator('.row', { hasText: 'Edit grup' }).click(); await A.waitForTimeout(500);
  await A.locator('.sheet .chip', { hasText: '👨‍👩‍👧‍👦' }).click(); await A.locator('.sheet textarea').fill('Grup keluarga, kabarin kalau udah sampai ya');
  await A.locator('.sheet button.primary').click(); await A.waitForTimeout(1500); await shot(A, '08-team');
});
await step('profile', async () => {
  await A.keyboard.press('Escape'); await A.waitForTimeout(400);
  await A.locator('.app-header .icon-btn, header button').first().click().catch(() => {}); await A.waitForTimeout(600);
  await A.getByText('Profil', { exact: true }).last().click(); await A.waitForTimeout(600);
  await A.locator('.row', { hasText: 'Info medis' }).click(); await A.waitForTimeout(500);
  await A.locator('.sheet .chip', { hasText: /^O$/ }).click(); await A.locator('.sheet input').nth(0).fill('Udang'); await shot(A, '09-med');
  await btn(A, 'Simpan'); await A.waitForTimeout(500);
  await A.locator('.row', { hasText: 'Kontak darurat' }).click(); await A.waitForTimeout(500);
  await A.locator('.sheet input').nth(0).fill('Papa'); await A.locator('.sheet input').nth(1).fill('081277778888'); await btn(A, 'Tambah'); await A.waitForTimeout(300);
  await A.keyboard.press('Escape'); await A.waitForTimeout(400);
  await A.locator('.row', { hasText: 'Warna tema' }).click(); await A.waitForTimeout(400); await A.locator('.sheet .row, .sheet button', { hasText: 'Ungu' }).first().click(); await A.waitForTimeout(500);
  await A.keyboard.press('Escape').catch(() => {}); await A.waitForTimeout(400);
  await shot(A, '10-profile');
  await A.locator('.scroll').first().evaluate(e => e.scrollTo(0, 99999)).catch(() => {}); await shot(A, '11-profile-bottom');
});
await step('offline games', async () => {
  await B.keyboard.press('Escape'); await B.waitForTimeout(300);
  await B.locator('[aria-label=Kembali], .back-btn').first().click().catch(() => {}); await B.waitForTimeout(500);
  await B.getByText('Game', { exact: true }).last().click(); await B.waitForTimeout(800); await shot(B, '12-games-hub');
  const card = n => B.locator('.card, .og-card, .list > *', { hasText: n }).filter({ has: B.locator('button', { hasText: 'Main' }) }).first();
  await card('Bom Waktu').getByRole('button', { name: 'Main', exact: true }).click(); await B.waitForTimeout(800); await shot(B, '13-bom-setup');
  await btn(B, 'Mulai'); await B.waitForTimeout(2500); await shot(B, '14-bom-play');
  await B.goBack().catch(() => {}); await B.keyboard.press('Escape'); await B.waitForTimeout(700);
});
console.log('ERRORS', errs.join(' | '));
await b.close(); process.exit(0);
