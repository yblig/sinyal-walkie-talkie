import { chromium } from 'playwright';
import fs from 'node:fs';
fs.mkdirSync('shots/game', { recursive: true });
const BASE = 'http://localhost:4300/?broker=ws://localhost:8888/mqtt&cloud=http://localhost:8899/api/kv';
const errs = [];
const btn = async (p, t) => { await p.locator('button', { hasText: t }).first().click(); await p.waitForTimeout(400); };
const shot = async (p, n) => { await p.waitForTimeout(400); await p.screenshot({ path: `shots/game/${n}.png` }); console.log('shot', n); };
async function onboard(p, name, phone) {
  await btn(p, 'Lewati'); await p.locator('input').first().fill(name); await p.locator('input[inputmode=tel]').fill(phone);
  await btn(p, 'Simpan & lanjut'); await p.waitForTimeout(400); await btn(p, 'Masuk ke Sinyal'); await p.waitForTimeout(1200);
}
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
const mk = async (lat, lng, n) => { const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, permissions: ['geolocation', 'microphone'], geolocation: { latitude: lat, longitude: lng, accuracy: 5 } }); const p = await ctx.newPage(); p.ctx = ctx; p.on('pageerror', e => errs.push(n + ' ' + e.message)); await p.goto(BASE); await p.waitForTimeout(800); return p; };
const A = await mk(-5.14770, 119.43270, 'A'), B = await mk(-5.14760, 119.43260, 'B'), C = await mk(-5.14700, 119.43330, 'C');
await onboard(A, 'Andi', '81234567890'); await onboard(B, 'Budi', '81298765432'); await onboard(C, 'Cici', '81311112222');
await btn(A, 'Bikin grup'); await A.locator('.sheet input').fill('Geng Main'); await btn(A, 'Buat grup'); await A.waitForTimeout(1200);
const code = (await A.locator('.code-box').innerText()).trim(); await A.keyboard.press('Escape');
for (const P of [B, C]) { await btn(P, 'Gabung pakai kode'); await P.locator('.sheet textarea').fill(code); await P.locator('.sheet button.primary').click(); await P.waitForTimeout(2500); }
for (const P of [A, B, C]) { await P.locator('.seg button', { hasText: 'Main' }).click(); await P.waitForTimeout(500); }
await shot(A, '01-lobby');
await A.locator('.game-card', { hasText: 'Petak Umpet' }).locator('button', { hasText: 'Cara main' }).click(); await A.waitForTimeout(500);
await shot(A, '02-howto'); await A.keyboard.press('Escape'); await A.waitForTimeout(300);
await A.locator('.game-card', { hasText: 'Petak Umpet' }).locator('button.primary').click(); await A.waitForTimeout(500);
await A.locator('.sheet .chip', { hasText: 'Budi' }).click();
await shot(A, '03-setup'); await A.keyboard.press('Escape'); await A.waitForTimeout(300);
const ids = {};
for (const [k, P] of [['A', A], ['B', B], ['C', C]]) ids[k] = await P.evaluate(() => window.__sinyal.S().profile.uid);
const gid = await A.evaluate(() => Object.keys(window.__sinyal.S().groups)[0]);
await A.evaluate(([gid, ids]) => window.__game.startGame(gid, 'hide', { roles: { [ids.A]: 'hider', [ids.B]: 'seeker', [ids.C]: 'hider' }, minutes: 3, hideSec: 6, radius: 150 }), [gid, ids]);
await B.waitForTimeout(1500);
await shot(B, '04-seeker-blind');
await shot(C, '05-hider-hiding');
await B.waitForTimeout(6000);
await shot(B, '06-seeker-play');
await B.locator('.skill', { hasText: 'Radar' }).click(); await B.waitForTimeout(500);
await B.locator('.skill', { hasText: 'Nguping' }).click(); await B.waitForTimeout(2500);
await shot(A, '07-hider-eavesdrop');
await shot(B, '08-seeker-listening');
await B.waitForTimeout(11000);
console.log('B clips', await B.evaluate(gid => window.__game.useGame.getState().hud[gid]?.clips, gid));
await C.locator('.skill', { hasText: 'Intip' }).click(); await C.waitForTimeout(600);
await shot(C, '09-hider-peek');
// seeker walks to Cici and catches her
await B.ctx.setGeolocation({ latitude: -5.14701, longitude: 119.43328, accuracy: 5 }); await B.waitForTimeout(4500);
await shot(B, '10-catch-ready');
await B.locator('button', { hasText: 'TANGKAP' }).click(); await B.waitForTimeout(1500);
await shot(C, '11-hider-caught');
await A.locator('button', { hasText: 'Aku ketangkep' }).click(); await A.waitForTimeout(400); await A.locator('.dialog button', { hasText: 'Iya' }).click(); await A.waitForTimeout(2000);
await shot(B, '12-results');
// treasure hunt solo-ish
await btn(A, 'Main lagi').catch(() => {}); await A.keyboard.press('Escape'); await A.waitForTimeout(800);
await A.evaluate(([gid, ids]) => window.__game.startGame(gid, 'treasure', { roles: { [ids.A]: 'player', [ids.B]: 'player', [ids.C]: 'player' }, minutes: 5, radius: 100 }), [gid, ids]);
await A.waitForTimeout(1500);
await A.locator('.skill', { hasText: 'Pindai' }).click(); await A.waitForTimeout(600);
await shot(A, '13-treasure');
const t = await A.evaluate(gid => window.__game.useGame.getState().games[gid].treasures[0], gid);
await A.ctx.setGeolocation({ latitude: t.lat, longitude: t.lng, accuracy: 5 }); await A.waitForTimeout(4000);
await shot(A, '14-treasure-hot');
await A.locator('button', { hasText: 'AMBIL' }).click(); await A.waitForTimeout(1500);
console.log('A score', await A.evaluate(([gid, uid]) => window.__game.useGame.getState().games[gid].scores[uid], [gid, ids.A]));
await A.evaluate(gid => window.__game.endGame(gid), gid); await A.waitForTimeout(1200);
await A.locator('button', { hasText: 'Tutup' }).click().catch(() => {}); await A.waitForTimeout(800);
// zone + zombie quick looks
await A.evaluate(([gid, ids]) => window.__game.startGame(gid, 'zone', { roles: { [ids.A]: 'player', [ids.B]: 'player', [ids.C]: 'player' }, minutes: 5, radius: 100 }), [gid, ids]);
await A.waitForTimeout(1500); await shot(A, '15-zone');
await A.evaluate(gid => window.__game.endGame(gid), gid); await A.waitForTimeout(800); await A.locator('button', { hasText: 'Tutup' }).click().catch(() => {});
await A.waitForTimeout(800);
await A.evaluate(([gid, ids]) => window.__game.startGame(gid, 'zombie', { roles: { [ids.A]: 'human', [ids.B]: 'zombie', [ids.C]: 'human' }, minutes: 5, radius: 150 }), [gid, ids]);
await A.waitForTimeout(1500); await shot(A, '16-zombie-human'); await shot(B, '17-zombie-zombie');
console.log('ERRORS', errs.join(' | '));
await b.close(); process.exit(0);
