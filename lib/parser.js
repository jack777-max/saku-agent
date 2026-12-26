'use strict';
// Deterministic note parser. Works with zero API keys so the demo never dies
// when a model provider is down. If a Sprites connector for a model is
// available, server.js can enrich these results, never replace the audit trail.

const MONEY_RE = /(?:(?:\b(?:rp|idr|usd)|us\$|\$)\s?[\d][\d.,]*\s?(?:rb|ribu|jt|juta|k|m)?\b|\b[\d][\d.,]*\s?(?:rb|ribu|jt|juta)\b)/gi;
const DATE_HINTS = [
  { re: /\b(besok|tomorrow)\b/i, days: 1 },
  { re: /\b(lusa)\b/i, days: 2 },
  { re: /\b(minggu depan|next week)\b/i, days: 7 },
  { re: /\b(hari ini|today|malam ini|tonight)\b/i, days: 0 },
];
const MONTHS = { jan:0,feb:1,mar:2,apr:3,mei:4,may:4,jun:5,jul:6,agu:7,aug:7,sep:8,okt:9,oct:9,nov:10,des:11,dec:11 };
const ACTION_VERBS = /\b(bayar|kirim|beli|cek|periksa|telepon|hubungi|buat|bikin|tulis|posting|submit|daftar|ambil|antar|jemput|perbaiki|deploy|review|call|send|buy|pay|check|write|post|book|fix|ship|follow up|ingatkan|remind)\b/i;
const URGENT = /\b(urgent|penting|segera|asap|deadline|tenggat|jangan lupa|wajib)\b/i;

function parseMoney(text) {
  const out = [];
  for (const m of text.matchAll(MONEY_RE)) {
    const raw = m[0].trim();
    const lower = raw.toLowerCase();
    const numPart = raw.replace(/[^0-9.,]/g, '');
    let value = Number(numPart.replace(/\.(?=\d{3}\b)/g, '').replace(',', '.'));
    if (!Number.isFinite(value)) continue;
    if (/(rb|ribu|k)\b/.test(lower)) value *= 1e3;
    if (/(jt|juta|m)\b/.test(lower)) value *= 1e6;
    const currency = /\$|usd/.test(lower) ? 'USD' : 'IDR';
    out.push({ raw, value, currency });
  }
  return out;
}

function parseDue(text, now = new Date()) {
  const iso = text.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const named = text.match(/\b(\d{1,2})\s+(jan|feb|mar|apr|mei|may|jun|jul|agu|aug|sep|okt|oct|nov|des|dec)[a-z]*\b/i);
  if (named) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), MONTHS[named[2].toLowerCase()], Number(named[1])));
    if (d.getTime() < now.getTime() - 864e5) d.setUTCFullYear(d.getUTCFullYear() + 1);
    return d.toISOString().slice(0, 10);
  }
  for (const hint of DATE_HINTS) {
    if (hint.re.test(text)) {
      const d = new Date(now.getTime() + hint.days * 864e5);
      return d.toISOString().slice(0, 10);
    }
  }
  return null;
}

function splitItems(note) {
  return String(note || '')
    .split(/\n+|(?<=[.;])\s+/)
    .map(s => s.replace(/^[-*•\d.)\s]+/, '').trim())
    .filter(s => s.length >= 3);
}

function parseNote(note, now = new Date()) {
  const items = splitItems(note).map(text => {
    const money = parseMoney(text);
    const due = parseDue(text, now);
    const isAction = ACTION_VERBS.test(text) || due !== null;
    return {
      text,
      kind: isAction ? 'task' : 'note',
      due,
      money,
      priority: URGENT.test(text) || (due && due <= new Date(now.getTime() + 864e5).toISOString().slice(0, 10)) ? 'high' : 'normal',
    };
  });
  const totals = {};
  for (const item of items) for (const m of item.money) totals[m.currency] = (totals[m.currency] || 0) + m.value;
  return { items, totals, captured_at: now.toISOString() };
}

module.exports = { parseNote, parseMoney, parseDue, splitItems };
