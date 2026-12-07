import mqtt from 'mqtt';
const mode = process.env.MODE; const topic = 'sinyal/v1/check/durable-yblig-1';
const c = mqtt.connect('wss://broker.emqx.io:8084/mqtt', { clientId: 'snydur' + Math.random().toString(16).slice(2, 8), reconnectPeriod: 0 });
await new Promise(r => c.on('connect', r));
if (mode === 'write') {
  await new Promise(r => c.publish(topic, Buffer.from(JSON.stringify({ ts: Date.now() })), { retain: true, qos: 1 }, r));
  await new Promise(r => c.publish(topic + '/big', Buffer.alloc(60000, 3), { retain: true, qos: 1 }, r));
  console.log('WROTE', new Date().toISOString());
} else {
  const got = [];
  c.on('message', (t, p, pk) => got.push([t.split('/').pop(), p.length, pk.retain, p.length < 100 ? p.toString() : '']));
  c.subscribe([topic, topic + '/big'], { qos: 1 });
  await new Promise(r => setTimeout(r, 5000));
  console.log('READ', new Date().toISOString(), JSON.stringify(got));
}
process.exit(0);
