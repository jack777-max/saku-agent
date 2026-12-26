'use strict';
// Saku: a pocket chief of staff that lives on a Fly Sprite.
// Paste a messy note from your phone. Saku extracts tasks, deadlines and
// money, remembers them on the Sprite's persistent disk, files the actions
// as GitHub issues through a Sprites connector, and writes a daily digest.
// The GitHub token never enters this machine.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { parseNote } = require('./lib/parser');
const { discoverConnectors, createGithubIssue } = require('./lib/connectors');

const PORT = Number(process.env.PORT || 8080);
const DATA_DIR = process.env.SAKU_DATA_DIR || path.join(__dirname, 'data');
const STORE = path.join(DATA_DIR, 'saku.json');
const GITHUB_REPO = process.env.SAKU_GITHUB_REPO || ''; // owner/repo, issues land here

function load() {
  try { return JSON.parse(fs.readFileSync(STORE, 'utf8')); }
  catch { return { entries: [], outbox: [], audit: [] }; }
}
function save(state) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = STORE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2));
  fs.renameSync(tmp, STORE);
}
function audit(state, event, detail) {
  state.audit.push({ at: new Date().toISOString(), event, detail });
  state.audit = state.audit.slice(-200);
}
function json(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) });
  res.end(body);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', c => { data += c; if (data.length > 1e6) req.destroy(); });
    req.on('end', () => { try { resolve(data ? JSON.parse(data) : {}); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
}

function digest(state) {
  const today = new Date().toISOString().slice(0, 10);
  const open = state.entries.flatMap(e => e.items.filter(i => i.kind === 'task' && !i.done).map(i => ({ ...i, entry: e.id })));
  const overdue = open.filter(i => i.due && i.due < today);
  const dueToday = open.filter(i => i.due === today);
  const totals = {};
  for (const e of state.entries) for (const [cur, v] of Object.entries(e.totals || {})) totals[cur] = (totals[cur] || 0) + v;
  return { date: today, open_tasks: open.length, overdue, due_today: dueToday, money_mentioned: totals, outbox_pending: state.outbox.filter(o => !o.sent).length };
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (req.method === 'GET' && url.pathname === '/') {
      const html = fs.readFileSync(path.join(__dirname, 'public', 'index.html'));
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      return res.end(html);
    }
    if (req.method === 'GET' && url.pathname === '/health') {
      const discovery = await discoverConnectors();
      return json(res, 200, {
        ok: true, agent: 'saku', on_sprite: discovery.reachable,
        connector_gateway: discovery.reachable ? discovery.base : null,
        connectors_seen: (discovery.connections || []).map(c => c.provider || c.name).filter(Boolean),
        secrets_on_this_machine: 'none by design: provider keys stay in the Sprites gateway',
        github_repo: GITHUB_REPO || null,
      });
    }
    if (req.method === 'GET' && url.pathname === '/api/digest') return json(res, 200, digest(load()));
    if (req.method === 'GET' && url.pathname === '/api/entries') return json(res, 200, load());
    if (req.method === 'POST' && url.pathname === '/api/capture') {
      const { note, file_issues } = await readBody(req);
      if (!note || !String(note).trim()) return json(res, 400, { error: 'note is required' });
      const state = load();
      const parsed = parseNote(String(note));
      const entry = { id: crypto.randomUUID().slice(0, 8), ...parsed };
      state.entries.push(entry);
      audit(state, 'capture', `${entry.items.length} item(s), ${entry.items.filter(i => i.kind === 'task').length} task(s)`);
      const filed = [];
      if (file_issues !== false) {
        const discovery = await discoverConnectors();
        for (const item of entry.items.filter(i => i.kind === 'task')) {
          const title = item.text.slice(0, 120);
          const body = `Filed by Saku from a phone note.\n\n- Due: ${item.due || 'not set'}\n- Priority: ${item.priority}\n- Money mentioned: ${item.money.map(m => m.raw).join(', ') || 'none'}\n\nThe GitHub credential never touched the Sprite. This issue arrived through a Sprites connector.`;
          if (discovery.reachable && GITHUB_REPO) {
            const r = await createGithubIssue({ discovery, repo: GITHUB_REPO, title, body });
            filed.push({ title, ...r });
            audit(state, r.sent ? 'issue_filed' : 'issue_failed', r.sent ? r.url : r.reason);
            if (!r.sent) state.outbox.push({ title, body, repo: GITHUB_REPO, sent: false, reason: r.reason });
          } else {
            state.outbox.push({ title, body, repo: GITHUB_REPO || null, sent: false, reason: discovery.reachable ? 'SAKU_GITHUB_REPO not set' : 'connector gateway unreachable (not running on a Sprite)' });
            filed.push({ title, sent: false, reason: 'queued in local outbox' });
            audit(state, 'issue_queued', title);
          }
        }
      }
      save(state);
      return json(res, 201, { entry, filed, digest: digest(state) });
    }
    if (req.method === 'POST' && url.pathname === '/api/done') {
      const { entry_id, text } = await readBody(req);
      const state = load();
      let changed = 0;
      for (const e of state.entries) if (!entry_id || e.id === entry_id) for (const i of e.items) if (i.text === text) { i.done = true; changed++; }
      audit(state, 'done', `${changed} item(s)`);
      save(state);
      return json(res, 200, { changed, digest: digest(state) });
    }
    return json(res, 404, { error: 'not found' });
  } catch (err) {
    return json(res, 500, { error: String(err && err.message || err) });
  }
});

if (require.main === module) server.listen(PORT, () => console.log(`saku listening on :${PORT}, data in ${DATA_DIR}`));
module.exports = { server, digest };
