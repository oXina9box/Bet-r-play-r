const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const net = require('node:net');
const { spawn } = require('node:child_process');

const root = path.resolve(__dirname, '../..');
const vendor = path.join(root, 'web/vendor/tesseract');
const requests = [];
const html = `<!doctype html><meta charset="utf-8"><pre id="result">running</pre>
<script type="module">
import { installBridge } from '/bridge.js';
const mem = new WebAssembly.Memory({ initial: 1 });
let events = [];
const ui = {
  memory: mem,
  allocBytes(bytes) { const ptr = 128; new Uint8Array(mem.buffer, ptr, bytes.length).set(bytes); return ptr; },
  freeBytes() {},
  callExport(_name, id, ptr, len) { events.push({ id, payload: JSON.parse(new TextDecoder().decode(new Uint8Array(mem.buffer, ptr, len))) }); }
};
const bridge = installBridge({ ui });
const canvas = document.createElement('canvas');
canvas.width = 1000; canvas.height = 240;
const ctx = canvas.getContext('2d');
ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
ctx.fillStyle = '#111'; ctx.font = 'bold 100px Arial'; ctx.fillText('OFFLINE OCR 4729', 30, 165);
try {
  await bridge.dispatch({ op: 'ocr.request', frameId: 'manual-ocr-1', capturedAt: Date.now(), image: canvas.toDataURL('image/png') });
  const event = events.at(-1);
  if (event?.id !== 4) throw new Error(JSON.stringify(event));
  document.querySelector('#result').textContent = event.payload.data.text.trim();
  document.querySelector('#result').dataset.status = 'ok';
} catch (error) {
  document.querySelector('#result').textContent = String(error);
  document.querySelector('#result').dataset.status = 'error';
}
bridge.dispose();
</script>`;

const mime = file => file.endsWith('.js') ? 'text/javascript; charset=utf-8'
  : file.endsWith('.wasm') ? 'application/wasm'
    : file.endsWith('.gz') ? 'application/gzip' : 'application/octet-stream';
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  requests.push(url.pathname);
  if (url.pathname === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(html); return;
  }
  const file = url.pathname === '/bridge.js' ? path.join(root, 'web/bridge.js')
    : url.pathname.startsWith('/vendor/tesseract/') ? path.join(vendor, url.pathname.slice('/vendor/tesseract/'.length))
      : null;
  if (!file || !file.startsWith(vendor + path.sep) && file !== path.join(root, 'web/bridge.js')) {
    res.writeHead(404); res.end('missing'); return;
  }
  fs.createReadStream(file).on('error', () => { res.writeHead(404); res.end('missing'); })
    .on('open', () => res.writeHead(200, { 'Content-Type': mime(file), 'Access-Control-Allow-Origin': '*' }))
    .pipe(res);
});

function findChromium() {
  const env = process.env.CHROMIUM || process.env.BETR_CHROME;
  if (env) return env;
  try {
    const pw = require('@playwright/test').chromium.executablePath();
    if (fs.existsSync(pw)) return pw;
  } catch {}
  return ['/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome']
    .find(candidate => fs.existsSync(candidate)) || 'chromium';
}
(async () => {
  assert.equal(fs.existsSync(path.join(vendor, 'worker.min.js')), true);
  assert.equal(fs.existsSync(path.join(vendor, 'lang-data/eng.traineddata.gz')), true);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const profile = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'ocr-chromium-'));
  const portProbe = net.createServer();
  await new Promise(resolve => portProbe.listen(0, '127.0.0.1', resolve));
  const debugPort = portProbe.address().port;
  await new Promise(resolve => portProbe.close(resolve));
  const browser = spawn(findChromium(), [
    '--headless', '--no-sandbox', '--disable-gpu', '--disable-background-networking',
    '--disable-component-update', '--no-first-run', '--no-default-browser-check',
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', `--user-data-dir=${profile}`,
    `--remote-debugging-port=${debugPort}`, `http://127.0.0.1:${address.port}/`
  ], { stdio: ['ignore', 'ignore', 'pipe'] });
  let stderr = '';
  browser.stderr.on('data', chunk => { stderr += chunk; });
  let pages;
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${debugPort}/json/list`);
      if (response.ok) { pages = await response.json(); break; }
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert(pages, `Chromium DevTools did not start\n${stderr}`);
  const page = pages.find(item => item.type === 'page' && item.url.includes(`:${address.port}/`));
  assert(page, `OCR browser page not found\n${stderr}`);
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let commandId = 0;
  const pending = new Map();
  socket.onmessage = event => {
    const message = JSON.parse(event.data);
    const waiting = pending.get(message.id);
    if (waiting) { pending.delete(message.id); waiting(message); }
  };
  const evaluate = expression => new Promise((resolve, reject) => {
    const id = ++commandId;
    pending.set(id, message => message.error ? reject(new Error(message.error.message)) : resolve(message.result.result.value));
    socket.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, returnByValue: true, awaitPromise: true } }));
  });
  try {
    let status;
    const deadline = Date.now() + 120000;
    while (Date.now() < deadline) {
      status = await evaluate(`({status:document.querySelector('#result')?.dataset.status || 'pending',text:document.querySelector('#result')?.textContent || ''})`);
      if (status.status !== 'pending') break;
      await new Promise(resolve => setTimeout(resolve, 200));
    }
    assert.equal(status.status, 'ok', `browser OCR failed: ${status.text}\n${stderr}`);
    assert.match(status.text, /OFFLINE OCR 4729/i, `unexpected OCR output: ${status.text}`);
    assert(requests.includes('/vendor/tesseract/worker.min.js'));
    assert(requests.includes('/vendor/tesseract/lang-data/eng.traineddata.gz'));
    assert(requests.some(url => /^\/vendor\/tesseract\/tesseract-core-(?:relaxedsimd|simd|lstm)?(?:-lstm)?\.wasm\.js$/.test(url)));
    assert(requests.every(url => url === '/' || url === '/favicon.ico' || url === '/bridge.js' || url.startsWith('/vendor/tesseract/')), requests.join(', '));
    console.log(`ocr-offline.test.js: local browser recognized text; ${requests.length} same-origin requests`);
  } finally {
    socket.close();
    if (browser.exitCode === null && browser.signalCode === null) {
      await new Promise(resolve => {
        const timer = setTimeout(() => { browser.kill('SIGKILL'); }, 3000);
        browser.once('exit', () => { clearTimeout(timer); resolve(); });
        browser.kill('SIGTERM');
      });
    }
    server.close();
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
})().catch(error => { console.error(error); process.exitCode = 1; server.close(); });
