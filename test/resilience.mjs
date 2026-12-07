import { chromium } from 'playwright';
import mqtt from 'mqtt';
const BASE = 'http://localhost:4300/?broker=ws://localhost:8888/mqtt';
const btn = async (p, t) => { await p.locator('button', { hasText: t }).first().click(); await p.waitForTimeout(350); };
async function onboard(p, name, phone) {
  await btn(p, 'Lewati'); await p.locator('input').first().fill(name); await p.locator('input[inputmode=tel]').fill(phone);
  await btn(p, 'Simpan & lanjut'); await p.waitForTimeout(400); await btn(p, 'Masuk ke Sinyal'); await p.waitForTimeout(1200);
}
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
const ctxA = await b.newContext({ viewport: { width: 390, height: 844 }, permissions: ['microphone'] });
let A = await ctxA.newPage();
await A.goto(BASE); await A.waitForTimeout(800); await onboard(A, 'Mama', '81311112222');
await btn(A, 'Bikin grup'); await A.locator('.sheet input').fill('Keluarga'); await btn(A, 'Buat grup'); await A.waitForTimeout(1500);
const code = (await A.locator('.code-box').innerText()).trim();
const gid = await A.evaluate(() => Object.keys(window.__sinyal.S().groups)[0]);
await A.close();
// broker forgets everything about the group
const c = mqtt.connect('ws://localhost:8888/mqtt');
await new Promise(r => c.on('connect', r));
c.publish(`sinyal/v1/g/${gid}/meta`, Buffer.alloc(0), { retain: true });
await new Promise(r => setTimeout(r, 300));
const B = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage();
await B.goto(BASE); await B.waitForTimeout(800); await onboard(B, 'Andi', '81234567890');
await btn(B, 'Gabung pakai kode'); await B.locator('.sheet textarea').fill(code); await B.locator('.sheet button.primary').click();
await B.waitForTimeout(7000);
console.log('B after join (creator offline):', JSON.stringify(await B.evaluate(() => Object.values(window.__sinyal.S().groups).map(g => [g.name, !!g.unknown]))));
await B.screenshot({ path: 'shots/res-1-waiting.png' });
// creator comes back
A = await ctxA.newPage(); await A.goto(BASE); await A.waitForTimeout(4000);
console.log('B after creator online:', JSON.stringify(await B.evaluate(() => Object.values(window.__sinyal.S().groups).map(g => [g.name, !!g.unknown, Object.keys(window.__sinyal.S().members[g.gid] || {}).length]))));
// long voice (35 s) from A -> chunked
await A.locator('.ch-card').first().click(); await A.waitForTimeout(800);
const pb = await A.locator('[data-ptt]').boundingBox();
await A.mouse.move(pb.x + pb.width / 2, pb.y + pb.height / 2); await A.mouse.down(); await A.waitForTimeout(35000); await A.mouse.up();
await A.waitForTimeout(4000);
console.log('A msg', JSON.stringify(await A.evaluate(() => Object.values(window.__sinyal.S().messages)[0]?.map(m => [m.dur, m.status]))));
console.log('B msg', JSON.stringify(await B.evaluate(() => Object.values(window.__sinyal.S().messages)[0]?.map(m => [m.dur, m.heard]))));
await B.screenshot({ path: 'shots/res-2-after.png' });
await b.close(); c.end(); process.exit(0);
