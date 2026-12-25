import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { needsIn } from './asking.js';
import { fontUrl, letteredArm, readSign } from './signs.js';

test('a sentence comes apart into needs, and one need stays whole', () => {
  for (const [said, want] of [
    ['Order a coffee, book a haircut, check a hex color, and fix my sink', ['Order a coffee', 'book a haircut', 'check a hex color', 'fix my sink']],
    ['order a coffee and book a haircut', ['order a coffee', 'book a haircut']],
    ['a coffee and a haircut and then find a plumber', ['a coffee', 'a haircut', 'find a plumber']],
    ['book a cut and beard trim', ['book a cut and beard trim']],
    ['print black and white photos', ['print black and white photos']],
    ['Fix my sink. Then walk my dog!', ['Fix my sink', 'walk my dog']],
    ['order a coffee', ['order a coffee']], ['', []], [' , ; ', []],
  ]) assert.deepEqual(needsIn(said), want, said);
});

const decl = (sign) => ({ surface_url: 'https://www.somewhere.example/', capabilities: [], ...(sign === undefined ? {} : { sign }) });

test('a provider with no sign still gets an arm, under its own address', () => {
  for (const s of [undefined, null, 'x', 7, []]) {
    const sign = readSign(decl(s));
    assert.equal(sign.name, 'somewhere.example');
    assert.match(letteredArm(sign, 'do a thing', false), /somewhere\.example/);
    assert.equal(fontUrl(sign), '');
  }
});

test('nothing a provider writes in its sign becomes markup, script or an address', () => {
  const sign = readSign(decl({
    name: '<img src=x onerror=alert(1)>"\'&', font: 'Arial&family=x"><script>', weight: '900;x', board: 'url(https://evil.example)', ink: 'red', accent: '#12345', shape: '__proto__',
    edge: { style: 'chips', colors: ['"/><script>', '#abcdef', 9] },
  }));
  assert.equal(sign.font, ''); assert.equal(sign.shape, 'plank'); assert.deepEqual(sign.edge.colors, ['#abcdef']);
  for (const left of [true, false]) {
    const svg = letteredArm(sign, '<b>x</b>', left);
    assert.ok(!/<(img|script|b)\b|evil|onerror=alert\(1\)>/.test(svg), svg);
  }
});

test('the demo shops each declare a sign, and it never reaches the resolver\'s answer', async () => {
  const { buildIndex, resolve, toPublicContract } = await import('./retrieve.js');
  const all = ['deckhouse', 'chairandcomb', 'hexregistry'].map((n) => JSON.parse(readFileSync(new URL(`./fixtures/${n}.json`, import.meta.url))));
  for (const d of all) assert.notEqual(readSign(d).name, readSign(d).host);
  const bare = all.map(({ sign, ...d }) => d);
  for (const q of ['order a coffee', 'yellowtail', 'chips', 'fix my sink']) {
    assert.deepEqual(toPublicContract(resolve(buildIndex(all), q)), toPublicContract(resolve(buildIndex(bare), q)), q);
  }
});
