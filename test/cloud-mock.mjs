// Local stand-in for /api/kv (same contract as api/kv.js)
import http from 'node:http';
const store = new Map();
http.createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*'); res.setHeader('Access-Control-Allow-Methods', 'GET,PUT,OPTIONS'); res.setHeader('Access-Control-Allow-Headers', 'content-type');
  if (req.method === 'OPTIONS') return res.writeHead(204).end();
  const u = new URL(req.url, 'http://x'); const k = u.searchParams.get('k') || '';
  if (req.method === 'GET' && u.searchParams.get('list')) {
    const out = [...store.entries()].filter(([key]) => key.startsWith(k)).map(([key, v]) => ({ k: key, d: v.toString('base64') }));
    return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(out));
  }
  if (req.method === 'GET') { const v = store.get(k); if (!v) return res.writeHead(404).end(); return res.writeHead(200).end(v); }
  if (req.method === 'PUT') { const c = []; for await (const x of req) c.push(x); store.set(k, Buffer.concat(c)); console.log('PUT', k, store.get(k).length); return res.writeHead(200).end('{"ok":true}'); }
  res.writeHead(405).end();
}).listen(8899, () => console.log('cloud mock :8899'));
