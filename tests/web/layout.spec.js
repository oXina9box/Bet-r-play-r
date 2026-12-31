const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

function connect(ws) {
  let nextId = 0;
  const pending = new Map();
  ws.onmessage = event => {
    const message = JSON.parse(event.data);
    if (!message.id) return;
    const wait = pending.get(message.id);
    if (!wait) return;
    pending.delete(message.id);
    if (message.error) wait.reject(new Error(message.error.message));
    else wait.resolve(message.result);
  };
  return (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const id = ++nextId;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
  });
}

test('Command Deck fits narrow viewports without page scroll', async () => {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'betr-layout-'));
  const chrome = spawn(process.env.CHROME || 'chromium', [
    '--headless=new', '--no-sandbox', '--disable-gpu', '--no-first-run',
    '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'
  ], { stdio: ['ignore', 'ignore', 'pipe'] });
  let stderr = '';
  chrome.stderr.setEncoding('utf8');
  chrome.stderr.on('data', chunk => { stderr += chunk; });
  let ws;
  try {
    const deadline = Date.now() + 10000;
    let endpoint;
    while (!endpoint && Date.now() < deadline) {
      endpoint = stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/)?.[1];
      if (!endpoint) await new Promise(resolve => setTimeout(resolve, 50));
    }
    assert.ok(endpoint, `Chromium did not start: ${stderr}`);
    ws = new WebSocket(endpoint);
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
    const cdp = connect(ws);
    const { targetId } = await cdp('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await cdp('Target.attachToTarget', { targetId, flatten: true });
    await cdp('Page.enable', {}, sessionId);
    await cdp('Runtime.enable', {}, sessionId);
    await cdp('Accessibility.enable', {}, sessionId);
    const screenshotDir = process.env.BETR_LAYOUT_OUT || os.tmpdir();
    await fs.mkdir(screenshotDir, { recursive: true });
    const url = process.env.BETR_URL || 'http://127.0.0.1:48671/?test=1';
    for (const { width, height } of [{ width: 522, height: 828 }, { width: 390, height: 900 }]) {
      await cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false }, sessionId);
      await cdp('Page.navigate', { url }, sessionId);
      let state;
      const loadDeadline = Date.now() + 10000;
      do {
        const result = await cdp('Runtime.evaluate', {
          expression: `(() => ({ ready: !!window.__betr, width: innerWidth, height: innerHeight, scrollWidth: document.documentElement.scrollWidth, scrollHeight: document.documentElement.scrollHeight, surface: (() => { const r = document.querySelector('#surface').getBoundingClientRect(); return [r.width, r.height]; })(), error: document.querySelector('#error')?.textContent }))()` ,
          returnByValue: true
        }, sessionId);
        state = result.result.value;
        if (state.ready) break;
        await new Promise(resolve => setTimeout(resolve, 100));
      } while (Date.now() < loadDeadline);
      assert.ok(state.ready, `Wasm UI did not start at ${width}x${height}: ${state.error || ''}`);
      assert.equal(state.scrollWidth, width, `horizontal page overflow at ${width}x${height}`);
      assert.equal(state.scrollHeight, height, `vertical page overflow at ${width}x${height}`);
      assert.deepEqual(state.surface, [width, height], `surface does not fill viewport at ${width}x${height}`);
      const { nodes } = await cdp('Accessibility.getFullAXTree', {}, sessionId);
      const labels = nodes.filter(node => node.role?.value === 'button').map(node => node.name?.value);
      for (const label of ['NO BET', 'UNDO', 'CLEAR', 'SETTINGS', 'RECORDER']) {
        assert.ok(labels.includes(label), `missing accessible ${label} control at ${width}x${height}`);
      }
      const { data } = await cdp('Page.captureScreenshot', { format: 'png', fromSurface: true }, sessionId);
      await fs.writeFile(path.join(screenshotDir, `betr-layout-${width}x${height}.png`), Buffer.from(data, 'base64'));
    }
  } finally {
    ws?.close();
    if (chrome.exitCode === null) {
      await new Promise(resolve => {
        chrome.once('exit', resolve);
        chrome.kill();
      });
    }
    await fs.rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});
