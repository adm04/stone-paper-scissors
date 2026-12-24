import { test } from 'node:test';
import assert from 'node:assert/strict';

const box = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
const listeners = {};
Object.assign(globalThis, { window: globalThis, matchMedia: () => ({ matches: false }), devicePixelRatio: 3, addEventListener: (n, f) => { listeners[n] = f; }, document: { hidden: false, addEventListener() {} } });
Object.defineProperty(globalThis, 'navigator', { value: { deviceMemory: 8, hardwareConcurrency: 8 }, configurable: true });
for (const k of ['localStorage', 'sessionStorage']) Object.defineProperty(globalThis, k, { value: box(), configurable: true });
let n = 0;
const load = async () => (await import(`../src/quality.js?${n++}`)).quality;

test('detail drops after a crash and stays down, but not after a normal visit', async () => {
  const first = await load();
  assert.equal(first.level, 0);
  assert.ok(first.ratio(3840, 2160) ** 2 * 3840 * 2160 <= 2.6e6 + 1); // never more pixels than allowed
  listeners.pagehide();
  assert.equal((await load()).level, 0);
  assert.equal((await load()).level, 1); // the visit before never closed
  sessionStorage.removeItem('running');
  assert.equal((await load()).level, 1);
  for (let i = 0; i < 9; i++) assert.ok((await load()).level <= 3);
});
