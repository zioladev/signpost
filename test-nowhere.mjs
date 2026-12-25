import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildIndex, resolve, GLUE, GENERAL } from './retrieve.js';
import { MADE_UP, OTHERS, SHOPS, STILL_WRONG } from './nowhere-probes.mjs';

const shops = buildIndex(['deckhouse', 'chairandcomb', 'hexregistry'].map((n) => JSON.parse(readFileSync(new URL(`./fixtures/${n}.json`, import.meta.url)))));
const others = buildIndex(OTHERS);
const hosts = (index, q) => resolve(index, q).matches.map((m) => new URL(m.surface_url).host);

for (const [name, index, probes] of [['the three demo shops', shops, SHOPS], ['four providers unlike them', others, MADE_UP]]) {
  test(`${name}: a declared need is found`, () => {
    for (const [q, want] of probes.yes) assert.equal(hosts(index, q)[0], want, q);
  });
  test(`${name}: an undeclared need is nowhere`, () => {
    for (const q of probes.no) assert.deepEqual(hosts(index, q), [], q);
  });
}

test('sharing only a verb is never enough, whoever the provider is', () => {
  for (const index of [shops, others]) for (const verb of ['book', 'order', 'check', 'rent', 'find', 'renew', 'buy', 'read']) {
    assert.deepEqual(hosts(index, `${verb} a zeppelin`), [], verb);
  }
});

test('nothing asked, nowhere', () => {
  for (const q of ['', '   ', 'please', 'I need something', 'book', 'help me']) assert.deepEqual(hosts(shops, q), [], q);
});

test('the word lists don\'t name what any provider here does', () => {
  for (const w of ['coffee', 'hair', 'haircut', 'beard', 'palette', 'hex', 'color', 'bike', 'dog', 'cat', 'constellation', 'plumber', 'dentist', 'flight']) {
    assert.ok(!GLUE.has(w) && !GENERAL.has(w), w);
  }
});

test('known wrong, and still wrong', () => {
  for (const [q, host, word] of STILL_WRONG.points) {
    const top = resolve(shops, q).matches[0];
    assert.ok(top && top.hits.some((h) => h.matched_term === word), q);
    assert.ok(hosts(shops, q).includes(host), q);
  }
  for (const [q] of STILL_WRONG.misses) assert.deepEqual(hosts(shops, q), [], q);
});
