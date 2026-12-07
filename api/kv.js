// Tiny durable store for Sinyal: opaque, end-to-end encrypted blobs keyed by group id.
// The server never sees keys or plaintext; it only keeps bytes so a group survives
// when no member is online. Backed by Vercel Blob (BLOB_READ_WRITE_TOKEN).
import { put, head, list } from '@vercel/blob';

const KEY = /^g\/[a-f0-9]{24}\/(meta|plans|m\/[a-f0-9]{6,32})$/;
const LIST = /^g\/[a-f0-9]{24}\/m\/$/;
const MAX = 300 * 1024;

async function readBody(req) {
  if (Buffer.isBuffer(req.body)) return req.body;
  const chunks = [];
  let size = 0;
  for await (const c of req) { size += c.length; if (size > MAX) throw new Error('too-big'); chunks.push(c); }
  return Buffer.concat(chunks);
}

async function fetchBlob(url, uploadedAt) {
  const r = await fetch(`${url}?v=${encodeURIComponent(uploadedAt || Date.now())}`, { cache: 'no-store' });
  if (!r.ok) throw new Error('fetch ' + r.status);
  return Buffer.from(await r.arrayBuffer());
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,PUT,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'content-type');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (!process.env.BLOB_READ_WRITE_TOKEN) return res.status(501).json({ error: 'no-store' });
  const k = String(req.query.k || '');
  try {
    if (req.method === 'GET' && req.query.list) {
      if (!LIST.test(k)) return res.status(400).json({ error: 'bad-key' });
      const { blobs } = await list({ prefix: 'kv/' + k, limit: 60 });
      const out = await Promise.all(blobs.map(async b => {
        try { return { k: b.pathname.slice(3), d: (await fetchBlob(b.url, b.uploadedAt)).toString('base64') }; } catch { return null; }
      }));
      return res.status(200).json(out.filter(Boolean));
    }
    if (!KEY.test(k)) return res.status(400).json({ error: 'bad-key' });
    if (req.method === 'GET') {
      let h;
      try { h = await head('kv/' + k); } catch { return res.status(404).json({ error: 'not-found' }); }
      const buf = await fetchBlob(h.url, h.uploadedAt);
      res.setHeader('Content-Type', 'application/octet-stream');
      return res.status(200).send(buf);
    }
    if (req.method === 'PUT') {
      const body = await readBody(req);
      if (!body.length || body.length > MAX) return res.status(413).json({ error: 'size' });
      await put('kv/' + k, body, { access: 'public', addRandomSuffix: false, allowOverwrite: true, contentType: 'application/octet-stream', cacheControlMaxAge: 60 });
      return res.status(200).json({ ok: true });
    }
    return res.status(405).json({ error: 'method' });
  } catch (e) {
    return res.status(e.message === 'too-big' ? 413 : 500).json({ error: String(e.message || e) });
  }
}
