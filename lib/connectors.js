'use strict';
// Sprites connector client.
//
// The whole point of a Sprites connector: the provider credential lives in
// Fly's control plane, never on this Sprite. This code only knows a gateway
// URL and a connection id. There is no token to leak, rotate, or commit.
//
// Gateway bases (Fly docs, Connectors):
//   Sprites 2: http://sprite.internal/v1/gateway/<provider>/<connection_id>/<path>
//   Sprites 1: https://api.sprites.dev/v1/gateway/<provider>/<connection_id>/<path>
// Discovery: GET <gateway>/v1/gateway/list returns connected providers with
// gateway_base_url and usage_snippet. Outside a Sprite (local dev, CI) the
// gateway is unreachable, so Saku falls back to a local outbox and says so.

const GATEWAY_CANDIDATES = [
  process.env.SPRITES_GATEWAY_BASE,
  'http://sprite.internal/v1/gateway',
  'https://api.sprites.dev/v1/gateway',
].filter(Boolean);

async function fetchJson(url, options = {}, timeoutMs = 4000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: ctrl.signal, headers: { 'content-type': 'application/json', accept: 'application/json', ...(options.headers || {}) } });
    const text = await res.text();
    let body = null;
    try { body = JSON.parse(text); } catch { body = { raw: text.slice(0, 500) }; }
    return { ok: res.ok, status: res.status, body };
  } finally { clearTimeout(timer); }
}

let discoveryCache = null;
async function discoverConnectors() {
  if (discoveryCache && Date.now() - discoveryCache.at < 60000) return discoveryCache.value;
  for (const base of GATEWAY_CANDIDATES) {
    try {
      const r = await fetchJson(`${base.replace(/\/$/, '')}/list`, {}, 1500);
      if (r.ok) {
        const value = { reachable: true, base, connections: r.body.connections || r.body || [] };
        discoveryCache = { at: Date.now(), value };
        return value;
      }
    } catch { /* not inside a Sprite, try next */ }
  }
  const value = { reachable: false, base: null, connections: [] };
  discoveryCache = { at: Date.now(), value };
  return value;
}

function findConnection(discovery, provider) {
  const list = Array.isArray(discovery.connections) ? discovery.connections : [];
  return list.find(c => String(c.provider || c.name || '').toLowerCase() === provider.toLowerCase()) || null;
}

// Create a GitHub issue through the connector gateway. No Authorization
// header: the gateway authenticates this Sprite by identity and attaches
// the stored OAuth token itself.
async function createGithubIssue({ discovery, repo, title, body, labels }) {
  const conn = findConnection(discovery, 'github');
  if (!conn) return { sent: false, reason: 'github connector not connected or not granted to this sprite' };
  const base = (conn.gateway_base_url || '').replace(/\/$/, '');
  if (!base) return { sent: false, reason: 'github connector has no gateway_base_url' };
  const r = await fetchJson(`${base}/repos/${repo}/issues`, {
    method: 'POST',
    body: JSON.stringify({ title, body, labels: labels || ['saku'] }),
  }, 10000);
  if (!r.ok) return { sent: false, reason: `gateway returned ${r.status}`, detail: r.body };
  return { sent: true, url: r.body.html_url || null, number: r.body.number || null };
}

module.exports = { discoverConnectors, findConnection, createGithubIssue, GATEWAY_CANDIDATES };
