const { test, expect } = require('@playwright/test');
const { readState, openApp, waitForSaveIdle, resetApp, clickControl } = require('./helpers');

test.describe('Settings and data sheet', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page);
    await resetApp(page);
  });

  test('settings opens as an overlay sheet and closes with Escape', async ({ page }) => {
    await openApp(page);
    await clickControl(page, 'SETTINGS');
    let state = await readState(page);
    expect(state.settings.open).toBe(true);
    // Overlay sheet declares a dialog on the a11y overlay container.
    await expect(page.locator('#access-overlay[role="dialog"], #access[role="dialog"]').first()).toBeAttached();
    await page.keyboard.press('Escape');
    state = await readState(page);
    expect(state.settings.open).toBe(false);
  });

  test('sheet tabs switch between strategy and data', async ({ page }) => {
    await openApp(page);
    await clickControl(page, 'SETTINGS');
    await clickControl(page, 'DATA');
    let state = await readState(page);
    expect(state.settings.tab).toBe(1);
    await clickControl(page, 'STRAT');
    state = await readState(page);
    expect(state.settings.tab).toBe(0);
  });

  test('group and unit steppers persist through saves', async ({ page }) => {
    await openApp(page);
    await clickControl(page, 'SETTINGS');
    await clickControl(page, 'GROUP +');
    await clickControl(page, 'GROUP +');
    await clickControl(page, 'UNIT +');
    const state = await readState(page);
    expect(state.settings.group).toBe(7);
    expect(state.settings.unit).toBe(2);
    await waitForSaveIdle(page);
  });

  test('audio toggle and reset data actions work', async ({ page }) => {
    await openApp(page);
    await page.keyboard.press('a'); // record one entry so reset has something to clear
    let state = await readState(page);
    expect(state.stats.entries).toBe(1);
    await clickControl(page, 'SETTINGS');
    await clickControl(page, 'AUDIO OFF');
    state = await readState(page);
    expect(state.settings.audioFeedback).toBe(true);
    await clickControl(page, 'RESET');
    await clickControl(page, 'CONFIRM RESET');
    state = await readState(page);
    expect(state.stats.entries).toBe(0);
    expect(state.game).toBe('sicbo');
  });
});