const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { createServer } = require('../server');

function playwright() {
  for (const name of [process.env.PLAYWRIGHT_PATH, 'playwright', 'playwright-core'].filter(Boolean)) {
    try { return require(name); } catch (error) { if (error.code !== 'MODULE_NOT_FOUND') throw error; }
  }
  const links = path.join(os.homedir(), '.cache/ms-playwright/.links');
  for (const file of fs.readdirSync(links)) {
    const installed = fs.readFileSync(path.join(links, file), 'utf8').trim();
    if (fs.existsSync(installed)) return require(installed);
  }
  throw new Error('An existing Playwright installation is required');
}

async function runBannerGame(page, { game, bannerText, manualKey, nextText, nextSide }) {
  await page.locator('#games').selectOption(game);
  await page.waitForFunction(g => document.body.dataset.game === g, game);
  await page.evaluate(({ bannerText }) => {
    const source = document.createElement('canvas');
    source.width = 1200; source.height = 800;
    const ctx = source.getContext('2d');
    let phase = 'result', label = bannerText;
    const paint = () => {
      ctx.fillStyle = '#222'; ctx.fillRect(0, 0, source.width, source.height);
      if (phase === 'result') {
        ctx.fillStyle = label.includes('A') || label === 'PLAYER' ? '#7a2e9e' : '#b8942e';
        ctx.fillRect(400, 300, 400, 120);
        ctx.fillStyle = '#fff'; ctx.font = 'bold 48px Arial';
        ctx.fillText(label, 480, 375);
      }
      window.__track?.requestFrame?.();
    };
    window.__setScene = (nextPhase, nextLabel = label) => { phase = nextPhase; label = nextLabel; paint(); };
    window.__ocrLabel = () => (phase === 'result' ? label : '');
    const originalFetch = window.fetch.bind(window);
    window.fetch = async (url, options) => {
      if (url !== '/ocr') return originalFetch(url, options);
      const { images } = JSON.parse(options.body);
      const text = window.__ocrLabel();
      return new Response(JSON.stringify(images.map(({ id }) => ({ id, text, confidence: text ? 95 : 0 }))), {
        status: 200, headers: { 'Content-Type': 'application/json' },
      });
    };
    Object.defineProperty(navigator.mediaDevices, 'getDisplayMedia', {
      configurable: true,
      value: async () => {
        const stream = source.captureStream(2);
        window.__track = stream.getVideoTracks()[0];
        paint();
        setTimeout(paint, 60);
        return stream;
      },
    });
  }, { bannerText });

  await page.locator('#settingsBtn').click();
  await page.locator('#tabRecorder').click();
  await page.locator('#screenSelectArea').click();
  await page.waitForFunction(() => document.querySelector('#screenAreaDialog')?.open);
  const editor = await page.locator('#screenAreaPreview').boundingBox();
  await page.mouse.move(editor.x + editor.width * 400 / 1200, editor.y + editor.height * 300 / 800);
  await page.mouse.down();
  await page.mouse.move(editor.x + editor.width * 800 / 1200, editor.y + editor.height * 420 / 800);
  await page.mouse.up();
  await page.waitForFunction(() => !document.querySelector('#screenAreaDialog')?.open);
  await page.locator('#optionsClose').click();

  // Wait for live banner mode to be active, then manually enter the current result.
  await page.waitForFunction(() => document.body.classList.contains('recording'));
  await page.locator(manualKey).click();
  const entries = () => page.evaluate(g => {
    const raw = JSON.parse(localStorage.getItem('betrplayr.v1') || '{}');
    return raw.books?.[`shuff:${g}`]?.entries || [];
  }, game);
  await page.waitForFunction(g => (JSON.parse(localStorage.getItem('betrplayr.v1') || '{}').books?.[`shuff:${g}`]?.entries || []).length === 1, game);
  // Wait briefly with the same banner visible — auto must NOT double-record it.
  await page.waitForTimeout(800);
  assert.equal((await entries()).length, 1, `${game}: manual entry must not be double-recorded by auto`);
  assert.equal(await page.evaluate(() => document.body.classList.contains('recording')), true, `${game}: recording must remain active`);

  // Clear banner for >1.5s, then show the next live result — auto MUST record it.
  await page.evaluate(() => window.__setScene('clear'));
  await page.waitForTimeout(2100);
  await page.evaluate(nextText => window.__setScene('result', nextText), nextText);
  await page.waitForFunction(g => (JSON.parse(localStorage.getItem('betrplayr.v1') || '{}').books?.[`shuff:${g}`]?.entries || []).length === 2, game, { timeout: 6000 });
  const after = await entries();
  assert.equal(after.length, 2, `${game}: auto must keep recording the next live result`);
  assert.equal(after[1].raw.w, nextSide, `${game}: next auto result matches live banner`);
  assert.ok(after[1].screen?.round, `${game}: second entry is auto-recorded`);
}

test('manual entry keeps live auto-recording running for teenpatti and baccarat', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'betr-manual-auto-'));
  const server = createServer({ dataDir: dir });
  let browser;
  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    browser = await playwright().chromium.launch({ headless: true, args: ['--no-sandbox'] });
    const port = server.address().port;

    for (const spec of [
      { game: 'teenpatti', bannerText: 'PLAYER A', manualKey: '#pad [data-key="wa"]', nextText: 'PLAYER B', nextSide: 'B' },
      { game: 'baccarat', bannerText: 'PLAYER', manualKey: '#pad [data-key="wa"]', nextText: 'BANKER', nextSide: 'B' },
    ]) {
      const page = await browser.newPage({ viewport: { width: 1000, height: 900 } });
      const errors = [];
      page.on('pageerror', err => errors.push(err.message));
      await page.goto(`http://127.0.0.1:${port}`);
      await page.waitForFunction(() => document.querySelector('#screenStart')?.disabled === false);
      await runBannerGame(page, spec);
      assert.deepEqual(errors, [], `${spec.game} page errors`);
      await page.close();
    }
  } finally {
    if (browser) await browser.close();
    server.closeAllConnections();
    if (server.listening) await new Promise(resolve => server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
