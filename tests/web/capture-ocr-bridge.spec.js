const assert = require('node:assert/strict');
const fs = require('node:fs');

(async () => {
  const source = fs.readFileSync(new URL('../../web/bridge.js', `file://${__filename}`), 'utf8');
  const { installBridge } = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const original = Object.fromEntries(['document', 'Tesseract', 'setInterval', 'clearInterval'].map(key => [key, globalThis[key]]));
  const events = [];
  const memory = new WebAssembly.Memory({ initial: 1 });
  const ui = {
    memory,
    allocBytes(bytes) { const ptr = 64; new Uint8Array(memory.buffer, ptr, bytes.length).set(bytes); return ptr; },
    freeBytes() {},
    callExport(_name, id, ptr, len) {
      events.push({ id, payload: JSON.parse(new TextDecoder().decode(new Uint8Array(memory.buffer, ptr, len))) });
    }
  };
  let tick;
  let imageId = 0;
  const track = { stopped: false, stop() { this.stopped = true; } };
  const resolvers = [];
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { mediaDevices: { getDisplayMedia: async () => ({ getTracks: () => [track] }) } }
  });
  globalThis.document = {
    createElement(tag) {
      if (tag === 'video') return { readyState: 2, videoWidth: 640, videoHeight: 480, play: async () => {} };
      return {
        width: 0, height: 0,
        getContext: () => ({ translate() {}, rotate() {}, drawImage() {} }),
        toDataURL: () => `data:image/png;base64,frame${++imageId}`
      };
    }
  };
  globalThis.setInterval = fn => { tick = fn; return 41; };
  globalThis.clearInterval = id => assert.equal(id, 41);
  globalThis.Tesseract = {
    createWorker: async () => ({
      recognize: image => new Promise(resolve => resolvers.push({ image, resolve })),
      terminate() {}
    })
  };
  const bridge = installBridge({ ui });
  const frameCommand = frame => ({ op: 'ocr.request', frameId: frame.frameId, capturedAt: frame.capturedAt, image: frame.image });
  try {
    await bridge.dispatch({ op: 'capture.start' });
    const firstEvent = events.pop();
    const first = firstEvent.payload;
    assert.equal(firstEvent.id, 3, JSON.stringify(firstEvent));
    assert.match(first.frameId, /^capture-\d+-1$/);
    assert.equal(typeof first.capturedAt, 'number');
    assert.equal(first.source, 'display');
    assert.equal(first.image, 'data:image/png;base64,frame1');

    tick();
    assert.equal(events.length, 0, 'unanswered frame must hold the capture slot');
    await bridge.dispatch({ ...frameCommand(first), frameId: `${first.frameId}-wrong` });
    assert.equal(events.at(-1).payload.message, 'OCR request does not match the outstanding capture frame');
    const wrongCorrelation = events.pop();
    assert.equal(wrongCorrelation.id, 10);

    const firstOcr = bridge.dispatch(frameCommand(first));
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(resolvers[0].image, first.image);
    tick();
    assert.equal(events.length, 0, 'capture slot must remain held during OCR');
    resolvers[0].resolve({ data: { text: 'ROUND 42 A', confidence: 94 } });
    await firstOcr;
    assert.deepEqual(events.pop(), {
      id: 4,
      payload: { frameId: first.frameId, capturedAt: first.capturedAt, data: { text: 'ROUND 42 A', confidence: 94 } }
    });

    tick();
    const secondEvent = events.pop();
    const second = secondEvent.payload;
    assert.equal(secondEvent.id, 3);
    assert.notEqual(second.frameId, first.frameId);
    assert.notEqual(second.image, first.image);
    const staleOcr = bridge.dispatch(frameCommand(second));
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(resolvers[1].image, second.image);
    await bridge.dispatch({ op: 'capture.stop' });
    assert.equal(track.stopped, true);
    await bridge.dispatch({ op: 'capture.start' });
    assert.equal(events.length, 1, 'restart must wait for the old OCR to finish');
    resolvers[1].resolve({ data: { text: 'ROUND 42 A', confidence: 95 } });
    await staleOcr;
    assert.deepEqual(events.pop(), { id: 11, payload: {} });

    tick();
    const restarted = events.pop();
    assert.equal(restarted.id, 3);
    assert.notEqual(restarted.payload.frameId, second.frameId, 'restart must allocate a new frame id');
    await bridge.dispatch({ op: 'capture.stop' });
    const beforeStaleRequest = events.length;
    await bridge.dispatch(frameCommand(second));
    assert.equal(events.length, beforeStaleRequest, 'stopped frame OCR must be ignored');
    tick();
    assert.equal(events.length, beforeStaleRequest, 'stopped timer must not emit frames');
  } finally {
    bridge.dispose();
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete globalThis[key]; else globalThis[key] = value;
    }
    if (originalNavigator) Object.defineProperty(globalThis, 'navigator', originalNavigator);
    else delete globalThis.navigator;
  }
  console.log('capture-ocr-bridge.spec.js: frame correlation assertions passed');
})().catch(error => { console.error(error); process.exitCode = 1; });
