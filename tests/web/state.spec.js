const { test, expect } = require('@playwright/test');
const { readState, openApp, clickControl } = require('./helpers');

test.describe('App state and update loop', () => {
  test('initial state is a fresh Sic Bo book', async ({ page }) => {
    await openApp(page);
    const state = await readState(page);
    expect(state.game).toBe('sicbo');
    expect(state.stats.entries).toBe(0);
    expect(state.settings.open).toBe(false);
    expect(state.recorder.open).toBe(false);
    expect(state.next.phase).toBeTruthy();
  });

  test('keyboard dice entry records a Sic Bo roll', async ({ page }) => {
    await openApp(page);
    await page.keyboard.press('1');
    await page.keyboard.press('4');
    await page.keyboard.press('6');
    const state = await readState(page);
    expect(state.stats.entries).toBe(1);
    expect(state.pending.dice).toBe(0);
  });

  test('undo restores the popped entry and its flags', async ({ page }) => {
    await openApp(page);
    await page.keyboard.press('x'); // arm No Bet
    await page.keyboard.press('a'); // record side A
    let state = await readState(page);
    expect(state.stats.entries).toBe(1);
    await page.keyboard.press('u'); // undo (host forwards char keys; Backspace is not forwarded)
    state = await readState(page);
    expect(state.stats.entries).toBe(0);
  });

  test('Fibonacci progressions lock recovery to zero', async ({ page }) => {
    await openApp(page);
    await clickControl(page, 'SETTINGS');
    await clickControl(page, 'FIB');
    await clickControl(page, 'REC 2');
    const state = await readState(page);
    expect(state.settings.progression).toBe('FIBONACCI');
    expect(state.settings.recovery).toBe(0);
  });

  test('game switching loads the right book', async ({ page }) => {
    await openApp(page);
    await clickControl(page, 'KICK');
    let state = await readState(page);
    expect(state.game).toBe('kickoff');
    await clickControl(page, 'TEEN');
    state = await readState(page);
    expect(state.game).toBe('teenpatti');
    await clickControl(page, 'BAC');
    state = await readState(page);
    expect(state.game).toBe('baccarat');
  });

  test('card entry builds a Teen Patti hand from keys', async ({ page }) => {
    await openApp(page);
    await clickControl(page, 'TEEN');
    await page.keyboard.press('1'); // rank A
    await page.keyboard.press('s'); // spades
    await page.keyboard.press('k'); // rank K
    await page.keyboard.press('h'); // hearts
    await page.keyboard.press('q'); // rank Q
    await page.keyboard.press('d'); // diamonds
    let state = await readState(page);
    expect(state.pending.cards).toBe(3);
    await page.keyboard.press('j');
    await page.keyboard.press('c');
    await page.keyboard.press('9');
    await page.keyboard.press('s');
    await page.keyboard.press('8');
    await page.keyboard.press('d');
    state = await readState(page);
    expect(state.stats.entries).toBe(1);
  });

  test('settings changes persist through the save queue', async ({ page }) => {
    await openApp(page);
    await clickControl(page, 'SETTINGS');
    await clickControl(page, 'GROUP +');
    await clickControl(page, 'GROUP +');
    await clickControl(page, 'UNIT +');
    let state = await readState(page);
    expect(state.settings.group).toBe(7);
    expect(state.settings.unit).toBe(2);
    // Let the bridge flush the save, then prove persistence across a reload.
    await page.waitForFunction(() => {
      const ui = window.__betr.ui;
      const ptr = ui.callExport('blood_alloc', 16384, 16);
      try {
        const n = ui.callExport('state_json', ptr, 16384);
        const text = new TextDecoder().decode(new Uint8Array(ui.memory.buffer, ptr, n));
        return text.includes('"saving":false');
      } finally { ui.callExport('blood_free', ptr, 16384); }
    }, null, { timeout: 10000 });
    await page.reload();
    await page.waitForFunction(() => !!window.__betr, null, { timeout: 15000 });
    state = await readState(page);
    expect(state.settings.group).toBe(7);
    expect(state.settings.unit).toBe(2);
  });

  test('site add and cycling updates the active site', async ({ page }) => {
    await openApp(page);
    const before = await readState(page);
    expect(before.site).toBe('shuff');
    await clickControl(page, '+SITE');
    let after = await readState(page);
    expect(after.site).toBe('site-2');
    await clickControl(page, 'site-2');
    after = await readState(page);
    expect(after.site).toBe('shuff');
  });
});