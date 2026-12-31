const { test, expect } = require('@playwright/test');
const { readState, openApp, resetApp, clickControl, emitEvent } = require('./helpers');

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

test.describe('Visual recorder sheet', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page);
    await resetApp(page);
  });

  test('recorder opens as an overlay sheet', async ({ page }) => {
    await openApp(page);
    await clickControl(page, 'RECORDER');
    const state = await readState(page);
    expect(state.recorder.open).toBe(true);
    await expect(page.locator('#access-overlay[role="dialog"], #access[role="dialog"]').first()).toBeAttached();
  });

  test('capture observation queues an OCR request', async ({ page }) => {
    await openApp(page);
    await clickControl(page, 'RECORDER');
    // Emit capture and drain synchronously in one JS turn so rAF cannot steal ocr.request.
    const { state, commands } = await page.evaluate((png) => {
      const ui = window.__betr.ui;
      const payload = {
        frameId: 'frame-1',
        capturedAt: 1735350000000,
        image: png,
        area: { x: 0, y: 0, width: 320, height: 120, sourceWidth: 640, sourceHeight: 240, rotation: 0 },
      };
      const enc = new TextEncoder().encode(JSON.stringify(payload));
      const p1 = ui.allocBytes(enc);
      try { ui.callExport('bridge_op', 3, p1, enc.length); } finally { ui.freeBytes(p1, enc.length); }
      const p2 = ui.callExport('blood_alloc', 16384, 16);
      let state;
      try {
        const n = ui.callExport('state_json', p2, 16384);
        if (!n) throw new Error('state_json returned no bytes');
        state = JSON.parse(new TextDecoder().decode(new Uint8Array(ui.memory.buffer, p2, n)));
      } finally { ui.callExport('blood_free', p2, 16384); }
      const p3 = ui.allocBytes(new Uint8Array(65536));
      let commands;
      try {
        const n = ui.callExport('bridge_drain', p3, 65536);
        const text = new TextDecoder().decode(new Uint8Array(ui.memory.buffer, p3, n));
        commands = text.split('\n').filter(Boolean).map(line => JSON.parse(line));
      } finally { ui.freeBytes(p3, 65536); }
      return { state, commands };
    }, PNG);
    expect(state.toast).toContain('Reading capture');
    const ocr = commands.find(c => c.op === 'ocr.request');
    expect(ocr).toBeTruthy();
    expect(ocr.frameId).toBe('frame-1');
    expect(ocr.image).toBe(PNG);
  });

  test('OCR result below confidence 80 is sent to review', async ({ page }) => {
    await openApp(page);
    await emitEvent(page, 3, { frameId: 'frame-2', capturedAt: 1735350001000, image: PNG });
    await emitEvent(page, 4, { frameId: 'frame-2', capturedAt: 1735350001000, data: { text: 'BIG 14', confidence: 62 } });
    const state = await readState(page);
    expect(state.toast).toContain('review required');
  });

  test('valid stable OCR read is recognized', async ({ page }) => {
    await openApp(page);
    await emitEvent(page, 3, { frameId: 'frame-3', capturedAt: 1735350002000, image: PNG });
    await emitEvent(page, 4, { frameId: 'frame-3', capturedAt: 1735350002000, data: { text: 'BIG 14\n12:30:45 20261228', confidence: 91 } });
    const state = await readState(page);
    expect(state.toast).toContain('recognized');
  });

  test('stable repeat read across frames is recognized', async ({ page }) => {
    await openApp(page);
    const text = '12:30:45 · 2026122801\nBIG 14';
    await emitEvent(page, 3, { frameId: 'frame-4', capturedAt: 1735350003000, image: PNG });
    await emitEvent(page, 4, { frameId: 'frame-4', capturedAt: 1735350003000, data: { text, confidence: 95 } });
    let state = await readState(page);
    expect(state.toast).toContain('waiting for stable read');
    await emitEvent(page, 3, { frameId: 'frame-5', capturedAt: 1735350005500, image: PNG });
    await emitEvent(page, 4, { frameId: 'frame-5', capturedAt: 1735350005500, data: { text, confidence: 95 } });
    state = await readState(page);
    expect(state.toast).toContain('Recorded ');
  });

  test('capture area selection is validated', async ({ page }) => {
    await openApp(page);
    await emitEvent(page, 12, { x: 0, y: 0, width: 100, height: 100, sourceWidth: 50, sourceHeight: 50, rotation: 0 });
    let state = await readState(page);
    expect(state.toast).toContain('outside the source frame');
    await emitEvent(page, 12, { x: 10, y: 10, width: 200, height: 150, sourceWidth: 640, sourceHeight: 480, rotation: 90 });
    state = await readState(page);
    expect(state.toast).toContain('Capture area selected');
  });

  test('voice stub records dice through speech pipeline', async ({ page }) => {
    await openApp(page);
    await emitEvent(page, 6, { state: 'started' });
    let state = await readState(page);
    expect(state.voice.listening).toBe(true);
    await emitEvent(page, 5, { transcript: 'two five one' });
    state = await readState(page);
    expect(state.stats.entries).toBe(1);
    expect(state.pending.dice).toBe(0);
    await emitEvent(page, 6, { state: 'stopped' });
    state = await readState(page);
    expect(state.voice.listening).toBe(false);
  });
});