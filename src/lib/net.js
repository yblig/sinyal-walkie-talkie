// Thin MQTT-over-WebSocket transport with wildcard routing.
import mqtt from 'mqtt';

export const BROKERS = {
  emqx: { name: 'EMQX Public', url: 'wss://broker.emqx.io:8084/mqtt' },
  hivemq: { name: 'HiveMQ Public', url: 'wss://broker.hivemq.com:8884/mqtt' },
  mosquitto: { name: 'Eclipse Mosquitto', url: 'wss://test.mosquitto.org:8081/mqtt' }
};
export const PREFIX = 'sinyal/v1';

function match(pattern, topic) {
  const p = pattern.split('/'), t = topic.split('/');
  for (let i = 0; i < p.length; i++) {
    if (p[i] === '#') return true;
    if (i >= t.length) return false;
    if (p[i] !== '+' && p[i] !== t[i]) return false;
  }
  return p.length === t.length;
}

class Net {
  constructor() {
    this.client = null;
    this.routes = new Map(); // pattern -> handler(topic, payload, packet)
    this.statusFns = new Set();
    this.status = 'offline';
    this.connectFns = new Set();
    // react to the phone losing / regaining internet right away instead of waiting for keepalive
    window.addEventListener('offline', () => { this.setStatus('offline'); try { this.client?.stream?.destroy?.(); } catch { /* ignore */ } });
    window.addEventListener('online', () => { if (this.client && !this.client.connected) { this.setStatus('connecting'); try { this.client.reconnect(); } catch { /* ignore */ } } });
  }

  setStatus(s) { if (this.status === s) return; this.status = s; this.statusFns.forEach(f => f(s)); }
  onStatus(fn) { this.statusFns.add(fn); return () => this.statusFns.delete(fn); }
  onConnect(fn) { this.connectFns.add(fn); return () => this.connectFns.delete(fn); }

  connect(url, { clientId, will } = {}) {
    this.disconnect();
    this.setStatus('connecting');
    const c = mqtt.connect(url, {
      clientId, clean: true, keepalive: 20, reconnectPeriod: 3000, connectTimeout: 12000,
      protocolVersion: 4, resubscribe: false, will
    });
    this.client = c;
    c.on('connect', () => {
      this.setStatus('online');
      const topics = [...this.routes.keys()];
      for (let i = 0; i < topics.length; i += 40) c.subscribe(topics.slice(i, i + 40), { qos: 1 });
      this.connectFns.forEach(f => { try { f(); } catch (e) { console.warn(e); } });
    });
    c.on('reconnect', () => this.setStatus('connecting'));
    c.on('offline', () => this.setStatus('offline'));
    c.on('close', () => { if (this.status !== 'connecting') this.setStatus('offline'); });
    c.on('error', e => console.warn('[net]', e?.message || e));
    c.on('message', (topic, payload, packet) => {
      for (const [pat, fn] of this.routes) {
        if (match(pat, topic)) { try { fn(topic, payload, packet); } catch (e) { console.warn('[route]', e); } }
      }
    });
  }

  disconnect() {
    if (this.client) { try { this.client.end(true); } catch { /* ignore */ } this.client = null; }
    this.setStatus('offline');
  }

  subscribe(pattern, handler) {
    const fresh = !this.routes.has(pattern);
    this.routes.set(pattern, handler);
    if (fresh && this.client?.connected) this.client.subscribe(pattern, { qos: 1 });
  }

  subscribeMany(map) {
    const add = [];
    for (const [pat, fn] of Object.entries(map)) { if (!this.routes.has(pat)) add.push(pat); this.routes.set(pat, fn); }
    if (add.length && this.client?.connected) for (let i = 0; i < add.length; i += 40) this.client.subscribe(add.slice(i, i + 40), { qos: 1 });
  }

  unsubscribe(pattern) {
    if (!this.routes.delete(pattern)) return;
    if (this.client?.connected) this.client.unsubscribe(pattern);
  }

  unsubscribeMany(patterns) {
    const rm = patterns.filter(p => this.routes.delete(p));
    if (rm.length && this.client?.connected) for (let i = 0; i < rm.length; i += 40) this.client.unsubscribe(rm.slice(i, i + 40));
  }

  publish(topic, payload, { retain = false, qos = 1 } = {}) {
    return new Promise(resolve => {
      if (!this.client) return resolve(false);
      // mqtt.js queues while reconnecting
      this.client.publish(topic, payload, { retain, qos }, err => resolve(!err));
    });
  }

  clear(topic) { return this.publish(topic, new Uint8Array(0), { retain: true, qos: 1 }); }
}

export const net = new Net();
