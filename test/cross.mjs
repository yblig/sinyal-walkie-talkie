// Android (Chromium) creates a group, iPhone (WebKit) joins via the shared link.
import { chromium, webkit, devices } from 'playwright';
import fs from 'node:fs';
const OUT = 'shots/cross'; fs.mkdirSync(OUT, { recursive: true });
const BASE = 'http://localhost:4300/?broker=ws://localhost:8888/mqtt';
const shot = async (p, n) => { await p.waitForTimeout(500); await p.screenshot({ path: `${OUT}/${n}.png` }); console.log('shot', n); };
const btn = async (p, t) => { await p.locator('button', { hasText: t }).first().click(); await p.waitForTimeout(350); };
const cb = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
const A = await (await cb.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, permissions: ['microphone', 'geolocation'], geolocation: { latitude: -5.1477, longitude: 119.4327, accuracy: 6 } })).newPage();
const errs = [];
A.on('pageerror', e => errs.push('A ' + e.message));
await A.goto(BASE); await A.waitForTimeout(800);
async function onboard(p, name, phone) {
  await btn(p, 'Lewati');
  await p.locator('input').first().fill(name);
  await p.locator('input[inputmode=tel]').fill(phone);
  await btn(p, 'Simpan & lanjut'); await p.waitForTimeout(400);
  await btn(p, 'Masuk ke Sinyal'); await p.waitForTimeout(1200);
}
await onboard(A, 'Andi', '81234567890');
await btn(A, 'Bikin grup');
await A.locator('.sheet input').fill('Keluarga');
await btn(A, 'Buat grup'); await A.waitForTimeout(1500);
const code = (await A.locator('.code-box').innerText()).trim();
await A.keyboard.press('Escape');

const wk = await webkit.launch();
const ctxB = await wk.newContext({ ...devices['iPhone 13'], permissions: ['geolocation'], geolocation: { latitude: -5.1474, longitude: 119.4330, accuracy: 8 } });
const B = await ctxB.newPage();
B.on('pageerror', e => errs.push('B ' + e.message + ' ' + (e.stack || '').slice(0, 300)));
B.on('console', m => { if (m.type() === 'error') errs.push('B console ' + m.text()); });
await B.goto(BASE + '#join=' + code); await B.waitForTimeout(1500);
await shot(B, 'ios-01-start');
await onboard(B, 'Mama', '81311112222');
await B.waitForTimeout(3000);
await shot(B, 'ios-02-joined');
// A talks
const pa = A.locator('[data-ptt]'); const ab = await pa.boundingBox();
await A.mouse.move(ab.x + ab.width / 2, ab.y + ab.height / 2); await A.mouse.down(); await A.waitForTimeout(2200); await A.mouse.up();
await A.waitForTimeout(3000);
await shot(B, 'ios-03-received');
const st = await B.evaluate(() => { const s = window.__sinyal.S(); const g = Object.values(s.groups)[0]; return { group: g?.name, msgs: (s.messages[g?.gid] || []).map(m => m.type + ':' + m.mime + ':heard=' + m.heard), members: Object.keys(s.members[g?.gid] || {}).length, playing: !!s.playing }; });
const amsg = await A.evaluate(() => { const s = window.__sinyal.S(); const g = Object.values(s.groups)[0]; return (s.messages[g.gid] || []).map(m => m.type + ':' + m.mime + ':' + m.status); });
console.log('Android msgs', JSON.stringify(amsg));
console.log('iOS state', JSON.stringify(st));
const sa = await A.evaluate(() => { const s = window.__sinyal.S(); const g = Object.values(s.groups)[0]; return Object.values(s.members[g.gid]).map(m => m.name + (m.loc ? ' loc' : '')); });
console.log('Android sees', JSON.stringify(sa));
await A.locator('.seg button', { hasText: 'Peta' }).click(); await A.waitForTimeout(2000);
await shot(A, 'android-map');
console.log('ERRORS', errs.join('\n'));
await cb.close(); await wk.close(); process.exit(0);
