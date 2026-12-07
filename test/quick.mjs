import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
const srv = { kill() {} };
for (let i = 0; i < 120; i++) { try { await fetch('http://localhost:4300/'); break; } catch { await new Promise(r => setTimeout(r, 250)); } }
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
const p = await ctx.newPage();
p.on('pageerror', e => console.log('ERR', e.message, e.stack?.split('\n').slice(0,4).join(' | ')));
p.on('console', m => { if (m.type() === 'error' || m.type()==='warning') console.log('CONSOLE', m.text().slice(0,300)); });
await p.addInitScript(() => { localStorage.setItem('app:st:onboarded', 'true'); localStorage.setItem('app:st:profile', JSON.stringify({ uid: 'abc123abc123', name: 'Test', phone: '', color: '#ff7a1a', phoneHash: null })); });
await p.goto('http://localhost:4300/?broker=ws://localhost:8888/mqtt');
await p.waitForTimeout(2500);
await p.screenshot({ path: 'shots/quick.png' });
await browser.close(); srv.kill(); process.exit(0);
