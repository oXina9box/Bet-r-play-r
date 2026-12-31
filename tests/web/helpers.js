const { expect } = require('@playwright/test');

async function readState(page) {
  return page.evaluate(() => {
    const ui = window.__betr.ui;
    const ptr = ui.callExport('blood_alloc', 16384, 16);
    try {
      const n = ui.callExport('state_json', ptr, 16384);
      if (!n) throw new Error('state_json returned no bytes');
      const bytes = new Uint8Array(ui.memory.buffer, ptr, n).slice();
      return JSON.parse(new TextDecoder().decode(bytes));
    } finally {
      ui.callExport('blood_free', ptr, 16384);
    }
  });
}

async function waitForSaveIdle(page) {
  await page.waitForFunction(() => {
    const ui = window.__betr?.ui;
    if (!ui) return false;
    const ptr = ui.callExport('blood_alloc', 16384, 16);
    try {
      const n = ui.callExport('state_json', ptr, 16384);
      if (!n) return false;
      const state = JSON.parse(new TextDecoder().decode(new Uint8Array(ui.memory.buffer, ptr, n)));
      return state.save?.loading === false && state.save?.saving === false;
    } finally {
      ui.callExport('blood_free', ptr, 16384);
    }
  }, null, { timeout: 10000 });
}

async function openApp(page) {
  await page.goto('/?test=1');
  await page.waitForFunction(() => !!window.__betr, null, { timeout: 15000 });
  await page.waitForFunction(() => document.querySelectorAll('#access button').length > 0, null, { timeout: 15000 });
  await waitForSaveIdle(page);
}

async function resetApp(page) {
  const before = await readState(page);
  if (!before.settings.open) await clickControl(page, 'SETTINGS');
  await clickControl(page, 'RESET');
  await clickControl(page, 'CONFIRM RESET');
  await waitForSaveIdle(page);
}

// The host routes pointer input through the surface canvas; the a11y mirror
// buttons are keyboard/AT surfaces. Click at the control's mirror coordinates.
async function clickControl(page, name) {
  const button = page.getByRole('button', { name, exact: true }).first();
  await expect(button).toBeAttached({ timeout: 10000 });
  const box = await button.boundingBox();
  if (!box) throw new Error(`control ${name} has no bounding box`);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

async function emitEvent(page, op, payload) {
  await page.evaluate(({ op, payload }) => {
    const ui = window.__betr.ui;
    const bytes = new TextEncoder().encode(JSON.stringify(payload));
    const ptr = ui.allocBytes(bytes);
    try {
      // bridge_op returns false for "handled but needs review" branches; the
      // state assertion in each spec is the real contract check.
      ui.callExport('bridge_op', op, ptr, bytes.length);
    } finally {
      ui.freeBytes(ptr, bytes.length);
    }
  }, { op, payload });
}

module.exports = { readState, openApp, waitForSaveIdle, resetApp, clickControl, emitEvent };