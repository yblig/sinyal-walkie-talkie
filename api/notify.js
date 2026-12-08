// Web Push relay for Sinyal (iPhone home-screen app, Android Chrome, desktop).
// No subscriptions are stored here: the sender passes the recipients' push subscriptions,
// which members share with each other inside their end-to-end encrypted member cards.
// VAPID keys are derived from an existing server secret, so no extra secret has to be configured.
import crypto from 'node:crypto';
import webpush from 'web-push';

function vapid() {
  const seed = process.env.VAPID_SEED || process.env.BLOB_READ_WRITE_TOKEN;
  if (!seed) return null;
  let priv = crypto.createHash('sha256').update('sinyal-vapid-v1:' + seed).digest();
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.setPrivateKey(priv);
  const pub = ecdh.getPublicKey();
  const b64 = b => Buffer.from(b).toString('base64url');
  return { publicKey: b64(pub), privateKey: b64(priv) };
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'content-type');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') return res.status(204).end();
  const keys = vapid();
  if (!keys) return res.status(501).json({ error: 'no-keys' });
  if (req.method === 'GET') return res.status(200).json({ key: keys.publicKey });
  if (req.method !== 'POST') return res.status(405).end();
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = null; } }
  const subs = Array.isArray(body?.subs) ? body.subs.slice(0, 40) : [];
  if (!subs.length) return res.status(400).json({ error: 'no-subs' });
  const payload = JSON.stringify({
    title: String(body.title || 'Sinyal').slice(0, 80),
    body: String(body.body || '').slice(0, 160),
    tag: String(body.tag || 'sinyal').slice(0, 60),
    url: String(body.url || '/').slice(0, 200),
    urgent: !!body.urgent
  });
  webpush.setVapidDetails('mailto:sinyal@example.com', keys.publicKey, keys.privateKey);
  const results = await Promise.all(subs.map(async s => {
    if (!s?.endpoint || !/^https:\/\//.test(s.endpoint) || !s.keys?.p256dh || !s.keys?.auth) return 'bad';
    try {
      await webpush.sendNotification(s, payload, { TTL: body.urgent ? 3600 : 600, urgency: body.urgent ? 'high' : 'normal', topic: body.tag ? String(body.tag).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32) : undefined });
      return 'ok';
    } catch (e) { return e.statusCode === 404 || e.statusCode === 410 ? 'gone' : 'err'; }
  }));
  return res.status(200).json({ results });
}
