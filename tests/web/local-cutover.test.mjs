import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { installBridge } from '../../web/bridge.js';
import { openWindow } from '../../web/vendor/blood-ui/window.js';

const wasm = readFileSync(new URL('../../web/surface.wasm', import.meta.url));
const decoder = new TextDecoder();
const encoder = new TextEncoder();
const games = [
  ['SIC', 'sicbo', '146', 'BIG 11'],
  ['TEEN', 'teenpatti', '2hah2dqs2sks', 'PLAYER B'],
  ['BAC', 'baccarat', '4h3h4d3d', 'BANKER'],
  ['KICK', 'kickoff', '22', 'RED WIN'],
];

test('all four games save and reload manual and screen results', async () => {
  let stored = null;
  let version = 0;
  const failures = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, request = {}) => {
    if (url === '/session/end') return new Response(null);
    assert.equal(url, '/data');
    const etag = () => ({ ETag: `"${version}"` });
    if (!request.method) return new Response(JSON.stringify(stored), { headers: etag() });
    if (request.headers['If-Match'] !== etag().ETag) {
      failures.push('save used stale ETag');
      return new Response(null, { status: 412 });
    }
    const candidate = JSON.parse(request.body);
    for (const [key, book] of Object.entries(candidate.books)) {
      if (!key.endsWith(':kickoff') && book.entries.some(entry => 'scoreHit' in entry)) {
        failures.push(`scoreHit leaked into ${key}`);
        return new Response(null, { status: 400 });
      }
    }
    stored = candidate;
    version += 1;
    return new Response(null, { headers: etag() });
  };
  const ui = await openWindow(wasm, 1080, 900, true);
  const bridge = installBridge({ ui });
  ui.callExport('set_clock_origin', performance.timeOrigin);
  let time = performance.now();

  const click = name => {
    const control = ui.step(time++).controls.find(item => item.name === name);
    assert.ok(control, `Missing control ${name}`);
    ui.step(time++, 17, 1, Number(control.id & 0xffffffffn), Number(control.id >> 32n));
  };
  const key = char => ui.step(time++, 7, 0, char.codePointAt(0));
  const event = (op, data) => {
    const bytes = encoder.encode(JSON.stringify(data));
    const ptr = ui.allocBytes(bytes);
    try { return ui.callExport('bridge_op', op, ptr, bytes.length); }
    finally { ui.freeBytes(ptr, bytes.length); }
  };
  const output = (name, size = 65536) => {
    const ptr = ui.allocBytes(new Uint8Array(size));
    try {
      const written = ui.callExport(name, ptr, size);
      return decoder.decode(new Uint8Array(ui.memory.buffer, ptr, written));
    } finally { ui.freeBytes(ptr, size); }
  };
  const state = () => JSON.parse(output('state_json'));
  const settle = async () => {
    for (let i = 0; i < 8 && state().save.saving; i += 1) await bridge.drain();
    assert.equal(state().save.saving, false);
    assert.equal(state().save.error, null);
  };

  try {
    await bridge.drain();
    for (const [control, game, keys, banner] of games) {
      click(control);
      for (const char of keys) key(char);
      await settle();
      const getBook = () => stored.books[`${stored.cur.site}:${game}`];
      assert.equal(getBook().entries.length, 1, game);
      assert.ok(getBook().entries[0].t >= 1700000000000, game);
      assert.equal(state().stats.entries, 1, game);

      const captureStart = Date.now();
      const round = String(2026122800 + games.findIndex(item => item[1] === game));
      for (const offset of [0, 1800]) {
        const frame = { frameId: `fixture-${offset}`, capturedAt: captureStart + offset };
        const image = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
        assert.equal(event(3, { ...frame, image }), 1);
        assert.equal(JSON.parse(output('bridge_drain').trim()).op, 'ocr.request');
        assert.equal(event(4, { ...frame, data: { text: `12:30:45 · ${round}\n${banner}`, confidence: 96 } }), 1);
      }
      await settle();
      assert.equal(getBook().entries.length, 2, game);
      assert.equal(getBook().entries[1].screen.round, round);
      await bridge.dispatch({ op: 'store.load' });
      assert.equal(state().stats.entries, 2, game);
    }
    const sicboKey = `${stored.cur.site}:sicbo`;
    const history = stored.books[sicboKey];
    history.cfg.waitWin = 4;
    const prior = 1700000000000;
    const closedSession = { id: 'older', start: prior, endedAt: prior + 520, endReason: 'missed-roll' };
    history.sessions.unshift(closedSession);
    history.entries.unshift(...Array.from({ length: 520 }, (_, i) => ({
      t: prior + i,
      s: closedSession.id,
      cfg: history.cfg,
      raw: [1, 4, 6],
    })));
    const expectedRound = history.entries.at(-1).screen.round;
    assert.ok(JSON.stringify(stored).length > 65536);
    version += 1;
    await bridge.dispatch({ op: 'store.load' });
    click('SIC');
    click('SET');
    const group = state().settings.group;
    click('GROUP +');
    click('GROUP +');
    await settle();
    const saved = stored.books[sicboKey];
    assert.equal(saved.cfg.waitWin, 4);
    assert.equal(saved.cfg.n, 4 + (group - 4 + 2) % 4);
    assert.equal(saved.entries.length, 522);
    assert.equal(saved.entries.at(-1).screen.round, expectedRound);
    assert.deepEqual(saved.sessions[0], closedSession);
    assert.deepEqual(failures, []);
  } finally {
    bridge.dispose();
    ui.close();
    globalThis.fetch = originalFetch;
  }
});
