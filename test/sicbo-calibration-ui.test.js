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

test('Sic Bo calibrates a history section and its three explicit rolls', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'betr-calibration-ui-'));
  const server = createServer({ dataDir: dir });
  let browser;
  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    browser = await playwright().chromium.launch({ headless: true, args: ['--no-sandbox'] });
    const page = await browser.newPage({ viewport: { width: 650, height: 900 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`http://127.0.0.1:${server.address().port}`);
    await page.waitForFunction(() => document.querySelector('#screenStart')?.disabled === false);
    await page.locator('#settingsBtn').click();
    await page.locator('#tabRecorder').click();
    assert.equal(await page.locator('#screenHistorySelect').isVisible(), true, 'history can be selected directly');
    assert.equal(await page.locator('#screenHistorySelect').getAttribute('data-screen-region'), 'history');
    assert.equal(await page.locator('#screenHistoryPreview').isVisible(), true, 'history crop is visible');
    assert.ok(await page.locator('#screenHistoryPreview').getAttribute('aria-label'), 'history crop is named');
    assert.equal(await page.locator('#screenHistoryCalibrationPreview').isVisible(), true, 'enlarged history crop is visible');
    for (const roll of ['Newest', 'Previous', 'TwoBack']) {
      assert.equal(await page.locator(`#screenRoll${roll}Select`).isVisible(), true, `${roll} can be selected`);
      assert.equal(await page.locator(`#screenRoll${roll}Preview`).isVisible(), true, `${roll} crop is previewed`);
      assert.equal(await page.locator(`#screenRoll${roll}Status`).isVisible(), true, `${roll} decode has a status`);
    }
    assert.equal(await page.locator('#screenHistoryStatus').isVisible(), true, 'history evidence has its own status');
    assert.equal(await page.locator('#screenSicBoCalibration [data-screen-region]').count(), 1,
      'history is the only calibration area');
    for (const removed of ['screenDiceSelect', 'screenDicePreview', 'screenDiceStatus', 'screenBannerSelect', 'screenBannerPreview', 'screenBannerStatus']) {
      assert.equal(await page.locator(`#${removed}`).count(), 0, `${removed} is not shown`);
    }
    const hint = await page.locator('.reader-history-hint').innerText();
    assert.match(hint, /three visible rolls form a baseline/i);
    assert.match(hint, /identical images alone never establish a new roll/i);
    assert.equal(await page.locator('#screenSyncStart').isVisible(), true);
    assert.equal(await page.locator('#screenSyncStart').isEnabled(), false);
    assert.equal(await page.locator('#screenDetails').getAttribute('open'), null,
      'direct calibration does not require the advanced dropdown');
    assert.equal(await page.locator('#screenCaptureIndicator').isVisible(), true);
    assert.equal(await page.locator('#screenSyncStart').isEnabled(), false, 'sync waits for all three decoded boxes');
    assert.equal(await page.locator('#screenAreaUseSaved').count(), 1, 'saved calibration requires an explicit confirmation control');
    assert.equal(await page.locator('#screenAreaUseSaved').isVisible(), false, 'reuse is offered only for a compatible saved profile');
    assert.equal(await page.locator('#screenSelectArea').isVisible(), true, 'Sic Bo also offers Start watching');
    assert.equal(await page.locator('#screenSelectArea').textContent(), 'Start watching');
    assert.equal(await page.locator('#screenHistoryDirection').inputValue(), 'left');
    await page.locator('#screenHistoryDirection').selectOption('right');
    assert.equal(await page.locator('#screenHistoryDirection').inputValue(), 'right');
    for (const width of [650, 600, 390]) {
      await page.setViewportSize({ width, height: 800 });
      const layout = await page.locator('#screenSicBoCalibration').evaluate(element => {
        const bounds = element.getBoundingClientRect();
        return { left: bounds.left, right: bounds.right, content: element.scrollWidth, width: element.clientWidth };
      });
      assert.ok(layout.left >= 0 && layout.right <= width && layout.content <= layout.width,
        `calibration overflows ${width}px: ${JSON.stringify(layout)}`);
    }
    await page.setViewportSize({ width: 650, height: 900 });
    await page.screenshot({ path: '/tmp/betr-sicbo-calibration-ui.png' });
    await page.locator('#optionsClose').click();
    await page.keyboard.press('2');
    assert.equal(await page.locator('#pending .slot.filled').count(), 1, 'manual dice remain available');
    await page.locator('#games').selectOption('kickoff');
    await page.locator('#settingsBtn').click();
    await page.locator('#tabRecorder').click();
    assert.equal(await page.locator('#screenSicBoCalibration').isVisible(), false,
      'Sic Bo calibration does not appear for other games');
    assert.deepEqual(errors, []);
  } finally {
    if (browser) await browser.close();
    server.closeAllConnections();
    if (server.listening) await new Promise(resolve => server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('enlarged history preview maps far-left drags accurately and avoids false unreadable state', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'betr-calibration-drag-'));
  const server = createServer({ dataDir: dir });
  let browser;
  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    browser = await playwright().chromium.launch({ headless: true, args: ['--no-sandbox'] });
    const page = await browser.newPage({ viewport: { width: 1000, height: 900 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`http://127.0.0.1:${server.address().port}`);
    await page.waitForFunction(() => document.querySelector('#screenStart')?.disabled === false);
    await page.evaluate(() => {
      const source = document.createElement('canvas');
      source.width = 1420; source.height = 932;
      const ctx = source.getContext('2d');
      const paintSource = () => {
        ctx.fillStyle = '#181818'; ctx.fillRect(0, 0, source.width, source.height);
        // Draw a realistic 220x110 Sic Bo history strip with distinct left/middle/right columns.
        for (let i = 0; i < 6; i++) {
          ctx.fillStyle = i % 2 ? '#c9b37e' : '#3a4a68';
          ctx.fillRect(600 + i * 36, 700, 34, 110);
          ctx.fillStyle = '#fff';
          ctx.fillRect(608 + i * 36, 712, 18, 18);
        }
      };
      paintSource();
      const profile = {
        v: 2, width: 1420, height: 932, revision: 1, direction: 'left',
        regions: { history: [600 / 1420, 700 / 932, 220 / 1420, 110 / 932] },
        rolls: {},
      };
      localStorage.setItem('betrplayr.sicbo.regions.shuff', JSON.stringify(profile));
      Object.defineProperty(navigator.mediaDevices, 'getDisplayMedia', {
        configurable: true,
        value: async () => {
          const stream = source.captureStream(2);
          const track = stream.getVideoTracks()[0];
          setTimeout(() => { paintSource(); track.requestFrame?.(); }, 80);
          return stream;
        },
      });
    });
    await page.locator('#settingsBtn').click();
    await page.locator('#tabRecorder').click();
    await page.locator('#screenStart').click();
    await page.waitForFunction(() => document.querySelector('#screenAreaDialog')?.open);
    await page.locator('#screenAreaCancel').click();
    await page.waitForFunction(() => document.querySelector('#screenHistoryCalibrationPreview').width === 220);

    const preview = page.locator('#screenHistoryCalibrationPreview');
    await preview.scrollIntoViewIfNeeded();
    const box = await preview.evaluate(el => {
      const r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, width: r.width, height: r.height, bitmapW: el.width, bitmapH: el.height, objectFit: getComputedStyle(el).objectFit };
    });
    // Must be enlarged and not letterboxed.
    assert.ok(box.height >= 160, `history preview too small: ${JSON.stringify(box)}`);
    assert.notEqual(box.objectFit, 'contain', `history preview must not letterbox: ${JSON.stringify(box)}`);
    const displayedRatio = box.width / box.height;
    const bitmapRatio = box.bitmapW / box.bitmapH;
    assert.ok(Math.abs(displayedRatio - bitmapRatio) < 0.05, `aspect ratio mismatch: ${displayedRatio} vs ${bitmapRatio}`);

    // Drag over the far-left roll (first 16% of the history strip).
    await page.locator('#screenRollNewestSelect').click();
    assert.equal(await page.locator('#screenRollNewestSelect').getAttribute('aria-pressed'), 'true');
    await page.mouse.move(box.left + box.width * 0.01, box.top + box.height * 0.05);
    await page.mouse.down();
    await page.mouse.move(box.left + box.width * 0.16, box.top + box.height * 0.95);
    await page.mouse.up();
    await page.waitForFunction(() => Boolean(JSON.parse(localStorage.getItem('betrplayr.sicbo.regions.shuff')).rolls.newest));

    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('betrplayr.sicbo.regions.shuff')));
    const newestPxX = saved.rolls.newest[0] * 1420;
    assert.ok(newestPxX >= 598 && newestPxX <= 610, `far-left drag should map near x=602, got ${newestPxX}`);
    assert.equal(await page.locator('#screenRollNewestSelect').getAttribute('aria-pressed'), 'false');

    await page.waitForTimeout(400);
    assert.notEqual(await page.locator('#screenRollNewestStatus').textContent(), 'Checking…', 'partial setup must not stay stuck on Checking…');
    assert.notEqual(await page.locator('#screenCaptureIndicator').textContent(), 'History not readable', 'incomplete roll marking must not say History not readable');
    assert.deepEqual(errors, []);
  } finally {
    if (browser) await browser.close();
    server.closeAllConnections();
    if (server.listening) await new Promise(resolve => server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
