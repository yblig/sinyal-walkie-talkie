// Creator leaves, broker forgets everything (restart). A new member must still get name, floor plan and roster.
import { chromium } from 'playwright';
import { spawn, execSync } from 'node:child_process';
const BASE = 'http://localhost:4300/?broker=ws://localhost:8888/mqtt&cloud=http://localhost:8899/api/kv';
const btn = async (p, t) => { await p.locator('button', { hasText: t }).first().click(); await p.waitForTimeout(400); };
async function onboard(p, name, phone) {
  await btn(p, 'Lewati'); await p.locator('input').first().fill(name); await p.locator('input[inputmode=tel]').fill(phone);
  await btn(p, 'Simpan & lanjut'); await p.waitForTimeout(400); await btn(p, 'Masuk ke Sinyal'); await p.waitForTimeout(1200);
}
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
const A = await (await b.newContext({ viewport: { width: 390, height: 844 }, permissions: ['geolocation'], geolocation: { latitude: -5.1477, longitude: 119.4327, accuracy: 5 } })).newPage();
await A.goto(BASE); await A.waitForTimeout(800); await onboard(A, 'Mama', '81311112222');
await btn(A, 'Bikin grup'); await A.locator('.sheet input').fill('Keluarga'); await btn(A, 'Buat grup'); await A.waitForTimeout(1500);
const code = (await A.locator('.code-box').innerText()).trim(); await A.keyboard.press('Escape');
await A.locator('.seg button', { hasText: 'Denah' }).click(); await A.waitForTimeout(500);
await btn(A, 'Daftarin ruangan'); await A.locator('.room-tile', { hasText: /^Dapur$/ }).click(); await A.waitForTimeout(500);
await btn(A, 'Lewati, isi ukuran sendiri'); await btn(A, 'Simpan & selesai'); await A.waitForTimeout(7000); // cloud plan debounce
await A.close();
// broker loses all retained data
try { execSync("pkill -f 'test/[b]roker.mjs'"); } catch {}
await new Promise(r => setTimeout(r, 800));
execSync('nohup node test/broker.mjs > /tmp/broker.log 2>&1 &');
await new Promise(r => setTimeout(r, 1500));
const B = await (await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 })).newPage();
await B.goto(BASE); await B.waitForTimeout(800); await onboard(B, 'Andi', '81234567890');
await btn(B, 'Gabung pakai kode'); await B.locator('.sheet textarea').fill(code); await B.locator('.sheet button.primary').click();
await B.waitForTimeout(8000);
const st = await B.evaluate(() => { const s = window.__sinyal.S(); const g = Object.values(s.groups)[0]; return { name: g.name, unknown: !!g.unknown, plans: Object.values(s.plans).map(p => p.name + ':' + p.rooms.map(r => r.name).join(',')), members: Object.values(s.members[g.gid] || {}).map(m => m.name + (m.loc ? '@loc' : '')) }; });
console.log('B sees', JSON.stringify(st));
await B.locator('.seg button', { hasText: 'Denah' }).click(); await B.waitForTimeout(800);
await B.screenshot({ path: 'shots/res2-plan.png' });
await B.locator('.seg button', { hasText: 'Tim' }).click(); await B.waitForTimeout(600);
await B.screenshot({ path: 'shots/res2-team.png' });
await b.close(); process.exit(0);
