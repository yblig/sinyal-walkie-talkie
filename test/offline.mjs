import { chromium } from 'playwright';
const BASE = 'http://localhost:4300/?broker=ws://localhost:8888/mqtt';
const btn = async (p, t) => { await p.locator('button', { hasText: t }).first().click(); await p.waitForTimeout(350); };
async function onboard(p, name, phone) {
  await btn(p, 'Lewati'); await p.locator('input').first().fill(name); await p.locator('input[inputmode=tel]').fill(phone);
  await btn(p, 'Simpan & lanjut'); await p.waitForTimeout(400); await btn(p, 'Masuk ke Sinyal'); await p.waitForTimeout(1200);
}
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
const mk = async (lat, lng) => { const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, permissions: ['geolocation'], geolocation: { latitude: lat, longitude: lng, accuracy: 5 } }); const p = await ctx.newPage(); p.ctx = ctx; await p.goto(BASE); await p.waitForTimeout(800); return p; };
const A = await mk(-5.1477, 119.4327), B = await mk(-5.1470, 119.4335);
await onboard(A, 'Andi', '81234567890'); await onboard(B, 'Budi', '81298765432');
await btn(A, 'Bikin grup'); await A.locator('.sheet input').fill('Hiking'); await btn(A, 'Buat grup'); await A.waitForTimeout(1200);
const code = (await A.locator('.code-box').innerText()).trim(); await A.keyboard.press('Escape');
await btn(B, 'Gabung pakai kode'); await B.locator('.sheet textarea').fill(code); await B.locator('.sheet button.primary').click(); await B.waitForTimeout(3000);
// B walks into the forest with no internet
await B.ctx.setOffline(true);
for (let i = 1; i <= 8; i++) { await B.ctx.setGeolocation({ latitude: -5.1470 + i * 0.0004, longitude: 119.4335 + i * 0.0003, accuracy: 6 }); await B.waitForTimeout(1600); }
await B.locator('.seg button', { hasText: 'Peta' }).click(); await B.waitForTimeout(6000);
await B.screenshot({ path: 'shots/off-1-map.png' });
await B.locator('button', { hasText: 'SMS lokasi' }).first().click(); await B.waitForTimeout(800);
await B.screenshot({ path: 'shots/off-2-sms.png' });
await B.keyboard.press('Escape'); await B.waitForTimeout(400);
console.log('A sees B trail while offline:', await A.evaluate(() => { const s = window.__sinyal.S(); const g = Object.keys(s.groups)[0]; const m = Object.values(s.members[g]).find(x => x.name === 'Budi'); return m?.trail?.length || 0; }));
await B.ctx.setOffline(false);
await B.waitForTimeout(9000);
console.log('A sees B trail after back online:', await A.evaluate(() => { const s = window.__sinyal.S(); const g = Object.keys(s.groups)[0]; const m = Object.values(s.members[g]).find(x => x.name === 'Budi'); return [m?.trail?.length || 0, m?.phone]; }));
await A.locator('.seg button', { hasText: 'Peta' }).click(); await A.waitForTimeout(2500);
await A.screenshot({ path: 'shots/off-3-A-map.png' });
await b.close(); process.exit(0);
