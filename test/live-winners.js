// Generated display streams, real OCR and file persistence, no casino interaction.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

module.exports = async function liveWinners(page, file, waitFor, openRecorder) {
  await page.setViewportSize({ width: 522, height: 828 });
  for (const game of ['teenpatti', 'baccarat', 'kickoff']) {
    await page.locator('#games').selectOption(game);
    await openRecorder(page);
    const entries = () => JSON.parse(fs.readFileSync(file)).books[`shuff:${game}`]?.entries || [];
    await page.evaluate(async ({ image, zen, gold }) => {
      const source = document.createElement('canvas');
      const bitmap = image && await createImageBitmap(new Blob([Uint8Array.from(atob(image), c => c.charCodeAt(0))], { type: 'image/png' }));
      source.width = bitmap ? bitmap.width : 1024; source.height = bitmap ? bitmap.height : 576;
      const ctx = source.getContext('2d');
      const decode = data => createImageBitmap(new Blob([Uint8Array.from(atob(data), c => c.charCodeAt(0))], { type: 'image/png' }));
      const purple = zen && await decode(zen), yellow = gold && await decode(gold);
      window.scene = text => {
        if (bitmap) { ctx.drawImage(bitmap, 0, 0); return; }
        ctx.fillStyle = '#1d529c'; ctx.fillRect(0, 0, 1024, 576);
        if (purple) {
          if (text === 'PLAYER B') ctx.drawImage(yellow, 555, 330, 1276, 530, 100, 120, 506, 210);
          else ctx.drawImage(purple, 100, 120);
          if (!text) ctx.fillRect(302, 190, 193, 30);
          return;
        }
        if (!text) return;
        ctx.fillStyle = '#9c821d'; ctx.fillRect(100, 120, 360, 95);
        ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.font = 'bold 54px Arial'; ctx.fillText(text, 280, 190);
      };
      navigator.mediaDevices.getDisplayMedia = async () => {
        const stream = source.captureStream(10);
        setTimeout(() => scene('TIE'), 50);
        return stream;
      };
    }, {
      image: game === 'kickoff' && fs.readFileSync(path.join(__dirname, 'fixtures/kickoff-screen.png')).toString('base64'),
      zen: game === 'teenpatti' && fs.readFileSync(path.join(__dirname, 'fixtures/teenpatti-zen-a.png')).toString('base64'),
      gold: game === 'teenpatti' && fs.readFileSync(path.join(__dirname, 'fixtures/teenpatti-screen.png')).toString('base64'),
    });
    if (game === 'kickoff') {
      await page.locator('#screenStart').click();
      await waitFor(() => entries().length === 1, 'Kickoff did not save the visible dice');
      assert.deepEqual(entries()[0].raw, [6, 4]);
    } else {
      await page.getByRole('button', { name: 'Watch winner' }).click();
      const preview = page.locator('#screenAreaPreview');
      await preview.waitFor({ state: 'visible' });
      const box = await preview.boundingBox();
      const point = (x, y) => [box.x + box.width * x / 1024, box.y + box.height * y / 576];
      await page.mouse.move(...point(100, 120)); await page.mouse.down();
      await page.mouse.move(...(game === 'teenpatti' ? point(606, 330) : point(460, 215))); await page.mouse.up();
      const status = text => page.waitForFunction(t => document.querySelector('#screenStatus').textContent.includes(t), text);
      await status('banner to clear');
      assert.equal(entries().length, 0, 'the initial banner is not a new result');
      const labels = game === 'teenpatti' ? ['PLAYER A', 'PLAYER B', 'PLAYER B'] : ['PLAYER', 'BANKER', 'TIE'];
      for (const [i, label] of labels.entries()) {
        await page.evaluate(() => scene(''));
        await page.waitForFunction(() => document.querySelector('#screenStatus').textContent === 'Waiting for the winner');
        await page.evaluate(text => scene(text), label);
        await waitFor(() => entries().length === i + 1, `${game} missed ${label}`);
        await status('banner to clear');
        assert.equal(entries().length, i + 1, 'a held banner cannot repeat');
      }
      assert.deepEqual(entries().map(e => e.raw.w), ['A', 'B', game === 'teenpatti' ? 'B' : 'T']);
    }
    await page.locator('#screenStop').click();
    await page.locator('#optionsClose').click();
    console.log(`${game}: live results saved`);
  }
};
