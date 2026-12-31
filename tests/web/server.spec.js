const { test, expect } = require('@playwright/test');

// HTTP contract of the Blood server against a temp data dir (scripts/test-web.sh).
test.describe('Blood server HTTP contract', () => {
  test('ping returns the app name', async ({ request }) => {
    const res = await request.get('/ping');
    expect(res.status()).toBe(200);
    expect(await res.text()).toBe('Bet-R Play-R');
  });

  test('index serves the host page with security headers', async ({ request }) => {
    const res = await request.get('/');
    expect(res.status()).toBe(200);
    expect(res.headers()['content-type']).toContain('text/html');
    const csp = res.headers()['content-security-policy'] || '';
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self' 'wasm-unsafe-eval'");
    expect(res.headers()['x-content-type-options']).toBe('nosniff');
    expect(res.headers()['cache-control']).toBe('no-store');
  });

  test('static assets are whitelisted and traversal is rejected', async ({ request }) => {
    expect((await request.get('/tokens.css')).status()).toBe(200);
    expect((await request.get('/boot.js')).status()).toBe(200);
    expect((await request.get('/bridge.js')).status()).toBe(200);
    const traversal = await request.get('/../package.json');
    expect(traversal.status()).toBeGreaterThanOrEqual(400);
    expect((await request.get('/nope.css')).status()).toBe(404);
  });

  test('data lifecycle: null, 428, 412, save, reload', async ({ request }) => {
    const fresh = await request.get('/data');
    expect(fresh.status()).toBe(200);
    expect(await fresh.text()).toBe('null');
    const etagNull = fresh.headers()['etag'];
    expect(etagNull).toBeTruthy();

    const noMatch = await request.post('/data', { data: '{"v":1}' });
    expect(noMatch.status()).toBe(428);

    const stale = await request.post('/data', {
      data: JSON.stringify({
        v: 1,
        sites: [{ id: 'test', name: 'Test Site' }],
        cur: { site: 'test', game: 'sicbo' },
        books: {},
        audioFeedback: false,
        voiceEntry: false,
        savedAt: 1735350000000,
      }),
      headers: { 'If-Match': '"definitely-stale"' },
    });
    expect(stale.status()).toBe(412);

    const saved = await request.post('/data', {
      data: JSON.stringify({
        v: 1,
        sites: [{ id: 'test', name: 'Test Site' }],
        cur: { site: 'test', game: 'sicbo' },
        books: {},
        audioFeedback: false,
        voiceEntry: false,
        savedAt: 1735350000000,
      }),
      headers: { 'If-Match': etagNull },
    });
    expect(saved.status()).toBe(200);
    const newEtag = saved.headers()['etag'];
    expect(newEtag).toBeTruthy();
    expect(newEtag).not.toBe(etagNull);

    const reloaded = await request.get('/data');
    expect(reloaded.status()).toBe(200);
    const body = JSON.parse(await reloaded.text());
    expect(body.cur.site).toBe('test');

    // A second save must succeed against the new ETag (backup path exercised).
    const second = await request.post('/data', {
      data: JSON.stringify({
        v: 1,
        sites: [{ id: 'test', name: 'Test Site' }],
        cur: { site: 'test', game: 'kickoff' },
        books: {},
        audioFeedback: true,
        voiceEntry: false,
        savedAt: 1735350001000,
      }),
      headers: { 'If-Match': newEtag },
    });
    expect(second.status()).toBe(200);
  });

  test('invalid JSON body is rejected', async ({ request }) => {
    const etag = (await request.get('/data')).headers()['etag'];
    const res = await request.post('/data', {
      data: 'not-json{',
      headers: { 'If-Match': etag },
    });
    expect(res.status()).toBe(400);
  });

  test('session/end validates the payload', async ({ request }) => {
    const ok = await request.post('/session/end', {
      data: JSON.stringify({
        game: 'sicbo',
        entries: [{
          t: 0,
          s: 'session-1',
          raw: [2, 4, 6],
          cfg: { n: 5, prog: 'double', unit: 1, payout: 1 },
        }],
      }),
    });
    expect([200, 201, 202]).toContain(ok.status());
    const bad = await request.post('/session/end', { data: '{"game":42}' });
    expect(bad.status()).toBe(400);
    const empty = await request.post('/session/end', { data: '{"game":"sicbo","entries":[]}' });
    expect(empty.status()).toBe(400);
  });
});