const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createServer } = require('../server');

function playwright() {
  for (const name of [process.env.PLAYWRIGHT_PATH, 'playwright', 'playwright-core'].filter(Boolean)) {
    try { return require(name); } catch (e) { if (e.code !== 'MODULE_NOT_FOUND') throw e; }
  }
  const links = path.join(os.homedir(), '.cache/ms-playwright/.links');
  for (const file of fs.readdirSync(links)) {
    const installed = fs.readFileSync(path.join(links, file), 'utf8').trim();
    if (fs.existsSync(installed)) return require(installed);
  }
  throw new Error('Playwright not found');
}

async function withApp(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'betr-watch-e2e-'));
  const server = createServer({ dataDir: dir });
  let browser;
  try {
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
    browser = await playwright().chromium.launch({ headless: true, args: ['--no-sandbox'] });
    const page = await browser.newPage({ viewport: { width: 960, height: 900 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(`http://127.0.0.1:${server.address().port}`);
    await page.waitForFunction(() => document.querySelector('#screenStart')?.disabled === false);
    await fn(page, dir, errors);
    assert.deepEqual(errors, [], `unexpected page errors: ${errors.join('; ')}`);
  } finally {
    await browser?.close();
    await new Promise(resolve => server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

async function openRecorder(page) {
  if (!await page.locator('#optionsMenu').evaluate(el => el.matches(':popover-open')).catch(() => false)) {
    await page.locator('#settingsBtn').click();
  }
  await page.locator('#tabRecorder').click();
}

async function waitEntries(file, game, count, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (fs.existsSync(file)) {
      const data = JSON.parse(fs.readFileSync(file, 'utf8'));
      const list = data.books[`shuff:${game}`]?.entries || [];
      if (list.length >= count) return list;
    }
    await new Promise(r => setTimeout(r, 150));
  }
  const actual = fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, 'utf8')).books[`shuff:${game}`]?.entries || []).length : 0;
  throw new Error(`Timed out waiting for ${count} ${game} entries (got ${actual})`);
}

async function testUiOnly() {
  await withApp(async (page) => {
    await openRecorder(page);
    assert.equal(await page.locator('#screenSicBoCalibration').isVisible(), false, 'Sic Bo history calibration must be hidden');
    assert.equal(await page.locator('#screenSyncStart').isVisible(), false, 'Start synced must be hidden');
    assert.equal(await page.locator('#screenSelectArea').isVisible(), true, 'Watch winner must be visible');
    assert.equal(await page.locator('#screenSelectArea').textContent(), 'Watch winner');
    assert.equal(await page.locator('#screenRotate').isVisible(), true, 'Rotate button must be visible');
  });
  console.log('UI_GATES_PASSED');
}

async function testSicBoMulti() {
  await withApp(async (page, dir) => {
    const file = path.join(dir, 'betrplayr.json');
    const b64 = fs.readFileSync(path.join(__dirname, 'fixtures/sicbo-screen.png')).toString('base64');
    await openRecorder(page);
    await page.evaluate(async (b64) => {
      const bmp = await createImageBitmap(new Blob([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], { type: 'image/png' }));
      const c = document.createElement('canvas'); c.width = 1280; c.height = 720;
      const ctx = c.getContext('2d');
      window.setScene = (mode, label = '') => {
        if (mode === 'real') { ctx.drawImage(bmp, 0, 0, 1280, 720); return; }
        ctx.fillStyle = '#c8864b'; ctx.fillRect(0, 0, 1280, 720);
        if (mode === 'noise') {
          // Simulate brief noisy stray digit during betting phase
          ctx.fillStyle = '#fff'; ctx.font = 'bold 28px Arial'; ctx.fillText('7', 520, 310);
          return;
        }
        if (mode === 'banner') {
          ctx.fillStyle = '#1f9d99'; ctx.fillRect(440, 260, 400, 90);
          ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.font = 'bold 52px Arial';
          ctx.fillText(label, 640, 323);
        }
      };
      navigator.mediaDevices.getDisplayMedia = async () => {
        const s = c.captureStream(10);
        setTimeout(() => window.setScene('banner', 'BIG 14'), 50);
        return s;
      };
    }, b64);

    await page.getByRole('button', { name: 'Watch winner' }).click();
    await page.locator('#screenAreaPreview').waitFor({ state: 'visible' });
    const box = await page.locator('#screenAreaPreview').boundingBox();
    // Loose bowl-sized box
    await page.mouse.move(box.x + box.width * 0.32, box.y + box.height * 0.14);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.68, box.y + box.height * 0.58);
    await page.mouse.up();
    // Must start immediately without any Step 2/2 history dialog
    await page.waitForFunction(() => !document.querySelector('#screenAreaDialog').open);
    await page.waitForFunction(() => document.querySelector('#screenStatus').textContent.includes('banner to clear'), { timeout: 10000 });

    const sequence = [
      { mode: 'banner', label: 'BIG 14', expect: { w: 'A', total: 14 } },
      { mode: 'banner', label: 'BIG 14', expect: { w: 'A', total: 14 } }, // identical back-to-back
      { mode: 'banner', label: 'SMALL 8', expect: { w: 'B', total: 8 } },
      { mode: 'banner', label: 'TRIPLE 18', expect: { w: 'T', total: 18 } },
      { mode: 'real', label: '', expect: { w: 'A', total: 16 } }, // real sicbo-screen.png bowl!
    ];
    for (let i = 0; i < sequence.length; i++) {
      await page.evaluate(() => window.setScene('clear'));
      await page.waitForFunction(() => document.querySelector('#screenStatus').textContent === 'Waiting for the winner', { timeout: 10000 });
      // Inject a transient noise glitch mid-betting on round 2 & 4 to prove it does NOT disarm!
      if (i === 1 || i === 3) {
        await page.evaluate(() => window.setScene('noise'));
        await page.waitForTimeout(350);
        await page.evaluate(() => window.setScene('clear'));
        await page.waitForTimeout(250);
      }
      const step = sequence[i];
      await page.evaluate(({ mode, label }) => window.setScene(mode, label), step);
      let list;
      try { list = await waitEntries(file, 'sicbo', i + 1, 15000); }
      catch (err) {
        const st = await page.locator('#screenStatus').textContent();
        throw new Error(`${err.message} (round ${i + 1}, status="${st}")`);
      }
      assert.deepEqual(list[i].raw, step.expect, `round ${i + 1} mismatch`);
    }
    await page.locator('#screenStop').click();
  });
  console.log('SICBO_MULTI_PASSED');
}

async function testNewSession() {
  await withApp(async (page, dir) => {
    const file = path.join(dir, 'betrplayr.json');
    // Enter one roll manually, then start New Session
    await page.locator('#pad [data-key="4"]').click();
    await page.locator('#pad [data-key="5"]').click();
    await page.locator('#pad [data-key="6"]').click();
    await waitEntries(file, 'sicbo', 1);
    const before = JSON.parse(fs.readFileSync(file, 'utf8')).books['shuff:sicbo'].sessions.length;
    await page.locator('#settingsBtn').click();
    await page.locator('#tabSettings').click();
    await page.locator('#newSession').click();
    await page.waitForFunction(() => document.querySelector('#toast').textContent.includes('New session started'), { timeout: 5000 });
    await page.waitForTimeout(400);
    const after = JSON.parse(fs.readFileSync(file, 'utf8')).books['shuff:sicbo'].sessions.length;
    assert.equal(after, before + 1, 'New session must increment session count');

    // Also verify New Session works after recording via Watch winner + Stop
    await openRecorder(page);
    await page.evaluate(() => {
      const c = document.createElement('canvas'); c.width = 1280; c.height = 720;
      const ctx = c.getContext('2d');
      window.drawNS = (t) => {
        ctx.fillStyle = '#1b2838'; ctx.fillRect(0, 0, 1280, 720);
        if (!t) return;
        ctx.fillStyle = '#1f9d99'; ctx.fillRect(440, 260, 400, 90);
        ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.font = 'bold 52px Arial'; ctx.fillText(t, 640, 323);
      };
      navigator.mediaDevices.getDisplayMedia = async () => { const s = c.captureStream(10); setTimeout(() => window.drawNS(''), 50); return s; };
    });
    await page.getByRole('button', { name: 'Watch winner' }).click();
    await page.locator('#screenAreaPreview').waitFor({ state: 'visible' });
    const box = await page.locator('#screenAreaPreview').boundingBox();
    await page.mouse.move(box.x + box.width * 0.32, box.y + box.height * 0.34);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.68, box.y + box.height * 0.52);
    await page.mouse.up();
    await page.waitForFunction(() => document.querySelector('#screenStatus').textContent === 'Waiting for the winner', { timeout: 10000 });
    await page.evaluate(() => window.drawNS('SMALL 9'));
    await waitEntries(file, 'sicbo', 2);
    await page.locator('#tabSettings').click();
    await page.locator('#newSession').click();
    await page.waitForFunction(() => document.querySelector('#toast').textContent.includes('New session started'), { timeout: 5000 });
    await page.waitForTimeout(400);
    const after2 = JSON.parse(fs.readFileSync(file, 'utf8')).books['shuff:sicbo'].sessions.length;
    assert.equal(after2, after + 1, 'New session must work during active Watch winner');
  });
  console.log('NEW_SESSION_PASSED');
}

async function testAllGames() {
  await withApp(async (page, dir) => {
    const file = path.join(dir, 'betrplayr.json');
    const cases = [
      { game: 'sicbo', label: 'BIG 15', expect: { w: 'A', total: 15 }, rotate: true },
      { game: 'teenpatti', label: 'PLAYER B', expect: { w: 'B' }, rotate: false },
      { game: 'baccarat', label: 'BANKER', expect: { w: 'B' }, rotate: false },
      { game: 'kickoff', label: 'RED', expect: { w: 'A' }, rotate: false },
    ];
    for (const tc of cases) {
      await page.locator('#games').selectOption(tc.game);
      await openRecorder(page);
      // Reset rotation to 0 before each case
      await page.evaluate(() => localStorage.setItem('betrplayr.screen.rotation', '0'));
      await page.reload();
      await page.waitForFunction(() => document.querySelector('#screenStart')?.disabled === false);
      await page.locator('#games').selectOption(tc.game);
      await openRecorder(page);
      await page.evaluate(({ rotate }) => {
        const c = document.createElement('canvas'); c.width = 1280; c.height = 720;
        const ctx = c.getContext('2d');
        window.drawG = (t) => {
          ctx.fillStyle = '#1b2838'; ctx.fillRect(0, 0, 1280, 720);
          if (!t) return;
          ctx.save();
          if (rotate) { ctx.translate(640, 360); ctx.rotate(-Math.PI / 2); ctx.fillStyle = '#9c821d'; ctx.fillRect(-190, -48, 380, 96); ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.font = 'bold 50px Arial'; ctx.fillText(t, 0, 16); }
          else { ctx.fillStyle = '#9c821d'; ctx.fillRect(450, 310, 380, 96); ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.font = 'bold 50px Arial'; ctx.fillText(t, 640, 376); }
          ctx.restore();
        };
        navigator.mediaDevices.getDisplayMedia = async () => { const s = c.captureStream(10); setTimeout(() => window.drawG(''), 50); return s; };
      }, { rotate: tc.rotate });
      await page.getByRole('button', { name: 'Watch winner' }).click();
      await page.locator('#screenAreaPreview').waitFor({ state: 'visible' });
      if (tc.rotate) await page.locator('#screenAreaRotate').click();
      const box = await page.locator('#screenAreaPreview').boundingBox();
      await page.mouse.move(box.x + box.width * 0.22, box.y + box.height * 0.40);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width * 0.78, box.y + box.height * 0.60);
      await page.mouse.up();
      await page.waitForFunction(() => document.querySelector('#screenStatus').textContent === 'Waiting for the winner', { timeout: 10000 });
      await page.evaluate(t => window.drawG(t), tc.label);
      const list = await waitEntries(file, tc.game, 1, 15000);
      assert.deepEqual(list[0].raw, tc.expect, `${tc.game} mismatch`);
      await page.locator('#screenStop').click();
      await page.locator('#optionsClose').click();
    }
  });
  console.log('ALL_GAMES_PASSED');
}

(async () => {
  const arg = process.argv[2] || '--all';
  if (arg === '--ui-only') await testUiOnly();
  else if (arg === '--sicbo-multi') await testSicBoMulti();
  else if (arg === '--new-session') await testNewSession();
  else if (arg === '--all-games') await testAllGames();
  else { await testUiOnly(); await testSicBoMulti(); await testNewSession(); await testAllGames(); }
})().catch(e => { console.error(e); process.exit(1); });
