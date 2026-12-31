'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');

(async () => {
  const bytes = fs.readFileSync('web/surface.wasm');
  const module = await WebAssembly.compile(bytes);
  assert.deepEqual(WebAssembly.Module.imports(module), []);
  const instance = await WebAssembly.instantiate(module, {});
  const e = instance.exports;
  for (const name of ['open_surface', 'close_surface', 'step_surface', 'edit_surface', 'read_surface_quads', 'read_surface_runs', 'read_screen_dice']) {
    assert.equal(typeof e[name], 'function', `missing Wasm export ${name}`);
  }
  if (typeof e.__wasm_call_ctors === 'function') e.__wasm_call_ctors();
  const handle = e.open_surface(522, 828, 1);
  assert.notEqual(handle, 0n);
  const ptr = e.blood_alloc(128, 16) >>> 0;
  const pxPtr = e.blood_alloc(64, 16) >>> 0;
  try {
    const ok = e.step_surface(handle, 0n, 0, 0, 0, 0, ptr, 32);
    assert.equal(ok, 1);
    const header = new Uint32Array(e.memory.buffer, ptr, 32);
    assert.equal(header[0], 2, 'ui.web ABI version must stay 2');
    assert.equal(header.length, 32, 'frame header buffer must stay 32 words');
    const windowSource = fs.readFileSync('web/vendor/blood-ui/window.js', 'utf8');
    assert.match(windowSource, /name === 'read_screen_dice'/, 'window.js callExport must prepend handle for read_screen_dice');
    assert.equal(e.read_screen_dice(handle, 4, 4, pxPtr, 64), 0);
  } finally {
    e.close_surface(handle);
    e.blood_free(ptr, 128);
    e.blood_free(pxPtr, 64);
  }
  console.log('ABI_OK');
})().catch(error => { console.error(error); process.exitCode = 1; });
