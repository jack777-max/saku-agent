'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const { parseNote, parseMoney, parseDue } = require('../lib/parser');

const NOW = new Date('2026-12-26T02:00:00Z');

test('extracts tasks, money and deadlines from a messy Indonesian note', () => {
  const r = parseNote('besok bayar listrik Rp450rb, jangan lupa. kirim invoice ke klien $300 hari ini. beli susu.', NOW);
  assert.equal(r.items.length, 3);
  assert.equal(r.items[0].kind, 'task');
  assert.equal(r.items[0].due, '2026-12-27');
  assert.equal(r.items[0].priority, 'high');
  assert.deepEqual(r.totals, { IDR: 450000, USD: 300 });
});

test('money formats', () => {
  assert.equal(parseMoney('Rp1,5jt')[0].value, 1500000);
  assert.equal(parseMoney('$2.500')[0].value, 2500);
  assert.equal(parseMoney('300 ribu')[0].value, 300000);
});

test('due dates', () => {
  assert.equal(parseDue('deadline 1 jan', NOW), '2027-01-01');
  assert.equal(parseDue('submit 2027-01-01', NOW), '2027-01-01');
  assert.equal(parseDue('minggu depan cek', NOW), '2027-01-02');
  assert.equal(parseDue('tidak ada tanggal', NOW), null);
});

test('plain notes stay notes', () => {
  const r = parseNote('cuaca cerah sekali', NOW);
  assert.equal(r.items[0].kind, 'note');
});
