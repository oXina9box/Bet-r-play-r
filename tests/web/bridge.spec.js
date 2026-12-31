const assert = require('node:assert/strict');
const fs = require('node:fs');
(async () => {
  const source = fs.readFileSync(new URL('../../web/bridge.js', `file://${__filename}`), 'utf8');
  const { installBridge } = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
  const original = {};
  for (const key of ['fetch', 'localStorage', 'navigator', 'document', 'Tesseract', 'SpeechRecognition', 'webkitSpeechRecognition', 'Blob', 'URL', 'speechSynthesis', 'SpeechSynthesisUtterance']) original[key] = globalThis[key];
  const events = [];
  const memory = new WebAssembly.Memory({ initial: 1 });
  let commandText = '{"op":"announce","text":"ready"}\n';
  let drainAttempts = [];
  const ui = {
    memory,
    allocBytes: bytes => {
      const ptr = bytes.length === 65536 ? 0 : 64;
      if (ptr + bytes.length > memory.buffer.byteLength) {
        memory.grow(Math.ceil((ptr + bytes.length - memory.buffer.byteLength) / 65536));
      }
      new Uint8Array(memory.buffer, ptr, bytes.length).set(bytes);
      return ptr;
    },
    freeBytes: () => {},
    callExport(name, ...args) {
      if (name === 'bridge_drain') {
        const bytes = new TextEncoder().encode(commandText);
        drainAttempts.push(args[1]);
        if (args[1] < bytes.length) return bytes.length;
        new Uint8Array(memory.buffer, args[0], bytes.length).set(bytes);
        return bytes.length;
      }
      assert.equal(name, 'bridge_op');
      const bytes = new Uint8Array(memory.buffer, args[1], args[2]);
      events.push({ id: args[0], payload: JSON.parse(new TextDecoder().decode(bytes)) });
    }
  };
  const response = (status, text = '', etag = null) => ({
    ok: status >= 200 && status < 300, status, text: async () => text,
    headers: { get: name => name === 'ETag' ? etag : null }
  });
  const bridge = installBridge({ ui });
  try {
    let called;
    globalThis.localStorage = { value: null, setItem(_key, value) { this.value = value; }, getItem() { return this.value; } };
    globalThis.fetch = async (...args) => { called = args; return response(200, '{"opaque":[1]}', 'v1'); };
    await bridge.dispatch({ op: 'store.load' });
    assert.deepEqual(events.pop(), { id: 1, payload: { json: '{"opaque":[1]}', etag: 'v1' } });

    globalThis.fetch = async (...args) => { called = args; return response(412); };
    await bridge.dispatch({ op: 'store.save', data: { opaque: true }, etag: 'v1' });
    const conflict = events.pop();
    assert.equal(conflict.id, 10);
    assert.deepEqual(conflict.payload, { op: 'store.save', message: 'Storage version conflict; data was not overwritten', status: 412 });
    assert.equal(called[1].headers['If-Match'], 'v1');
    assert.equal(called[1].body, '{"opaque":true}');

    globalThis.fetch = async (...args) => { called = args; return response(428); };
    await bridge.dispatch({ op: 'store.save', data: { untouched: 1 } });
    assert.equal(events.pop().payload.status, 428);
    assert.equal(Object.hasOwn(called[1].headers, 'If-Match'), false);

    globalThis.fetch = async () => { throw new Error('offline'); };
    await bridge.dispatch({ op: 'store.load' });
    assert.deepEqual(events.pop(), { id: 1, payload: { json: '{"opaque":[1]}', etag: 'v1', cached: true } });

    globalThis.navigator = {};
    await bridge.dispatch({ op: 'capture.start' });
    assert.deepEqual(events.pop(), { id: 10, payload: { op: 'capture.start', message: 'Display capture is unsupported' } });

    globalThis.fetch = async (url, options) => {
      called = [url, options];
      return response(200);
    };
    await bridge.dispatch({ op: 'live.sync', data: { game: 'opaque', entries: [] } });
    assert.deepEqual(events.pop(), { id: 9, payload: { status: 200 } });
    assert.equal(called[0], '/session/end');
    assert.equal(called[1].body, '{"game":"opaque","entries":[]}');

    await bridge.dispatch({ op: 'unrecognized' });
    assert.deepEqual(events.pop(), { id: 10, payload: { op: 'unrecognized', message: 'Unsupported bridge command' } });
    await bridge.drain();
    assert.deepEqual(events.pop(), { id: 10, payload: { op: 'announce', message: 'Speech output is unsupported' } });

    const extended = 'R'.repeat(90000);
    commandText = JSON.stringify({ op: 'announce', text: extended }) + '\n';
    drainAttempts = [];
    let announcement;
    globalThis.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
    globalThis.speechSynthesis = { speak(message) { announcement = message.text; } };
    await bridge.drain();
    assert.deepEqual(drainAttempts, [65536, commandText.length]);
    assert.equal(announcement, extended);

    let workerOptions;
    globalThis.Tesseract = { createWorker: async (_lang, _oem, options) => {
      workerOptions = options;
      return { recognize: async () => ({ data: { text: 'raw OCR', confidence: 0, result: 'unmodified' } }) };
    } };
    await bridge.dispatch({ op: 'ocr.request', frameId: 'manual-ocr-1', capturedAt: 123, image: 'data:image/png;base64,AA==' });
    assert.deepEqual(workerOptions, {
      workerPath: '/vendor/tesseract/worker.min.js',
      corePath: '/vendor/tesseract',
      langPath: '/vendor/tesseract/lang-data',
      cacheMethod: 'none',
      workerBlobURL: false,
      errorHandler: workerOptions.errorHandler
    });
    assert.equal(typeof workerOptions.errorHandler, 'function');
    assert.deepEqual(events.pop(), {
      id: 4,
      payload: { frameId: 'manual-ocr-1', capturedAt: 123, data: { text: 'raw OCR', confidence: 0 } }
    });

    await bridge.dispose();
    globalThis.Tesseract = { createWorker: async (_lang, _oem, options) => {
      options.errorHandler('local language file missing');
      return new Promise(() => {});
    } };
    const failedBridge = installBridge({ ui });
    await failedBridge.dispatch({ op: 'ocr.request', frameId: 'manual-ocr-2', capturedAt: 124, image: 'data:image/png;base64,AA==' });
    assert.deepEqual(events.pop(), {
      id: 10,
      payload: { op: 'ocr.request', frameId: 'manual-ocr-2', capturedAt: 124, message: 'Local OCR initialization failed: local language file missing' }
    });
    failedBridge.dispose();

    const text = fs.readFileSync(new URL('../../web/bridge.js', `file://${__filename}`), 'utf8');
    for (const rule of [/\bBIG\b/, /\bSMALL\b/, /\bPLAYER\b/, /\bBANKER\b/, /Martingale/, /nextBet/]) {
      assert.equal(rule.test(text), false, `adapter contains forbidden game-rule text ${rule}`);
    }
  } finally {
    bridge.dispose();
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete globalThis[key]; else globalThis[key] = value;
    }
  }
  console.log('bridge.spec.js: all assertions passed');
})().catch(error => { console.error(error); process.exitCode = 1; });
