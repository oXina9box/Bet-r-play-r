const EVENT = Object.freeze({
  store_loaded: 1, store_saved: 2, capture_observation: 3, ocr_text: 4,
  speech_result: 5, speech_state: 6, file_exported: 7, file_imported: 8,
  live_synced: 9, bridge_error: 10, capture_stopped: 11,
  capture_area: 12, capture_area_cancelled: 13
});
const CACHE_KEY = 'betr.bridge.transport';

export function installBridge({ ui, onReady, onEvent } = {}) {
  if (!ui?.callExport || !ui?.allocBytes || !ui?.freeBytes || !ui?.memory) {
    throw new TypeError('installBridge requires the ui.web host ABI');
  }
  const env = globalThis;
  let stream = null;
  let video = null;
  let area = null;
  let rotation = 0;
  let recognition = null;
  let worker = null;
  let closed = false;
  let frameTimer = null;
  let frameSequence = 0;
  let captureEpoch = 0;
  let pendingFrame = null;
  let ocrInFlight = false;
  let areaChooser = null;
  let areaDrag = null;
  let requireArea = false;

  function send(id, payload) {
    const bytes = new TextEncoder().encode(JSON.stringify(payload));
    const ptr = ui.allocBytes(bytes);
    try {
      const accepted = ui.callExport('bridge_op', id, ptr, bytes.length);
      onEvent?.();
      return accepted;
    } finally {
      ui.freeBytes(ptr, bytes.length);
    }
  }
  const emit = (name, payload) => send(EVENT[name], payload);
  const error = (op, message, status) => emit('bridge_error', {
    op, message, ...(status === undefined ? {} : { status })
  });
  const jsonText = value => typeof value === 'string' ? value : JSON.stringify(value);
  const parseFrame = text => {
    if (text === '') return null;
    return JSON.parse(text);
  };

  async function load() {
    try {
      const response = await env.fetch('/data');
      if (!response.ok) throw Object.assign(new Error(`GET /data failed (${response.status})`), { status: response.status });
      const text = await response.text();
      parseFrame(text);
      const etag = response.headers?.get?.('ETag') ?? null;
      try { env.localStorage?.setItem(CACHE_KEY, JSON.stringify({ text, etag })); } catch {}
      emit('store_loaded', { json: text, etag });
    } catch (cause) {
      try {
        const cached = JSON.parse(env.localStorage?.getItem(CACHE_KEY) ?? 'null');
        if (cached && typeof cached.text === 'string') {
          parseFrame(cached.text);
          emit('store_loaded', { json: cached.text, etag: cached.etag ?? null, cached: true });
          return;
        }
      } catch {}
      error('store.load', cause?.message || 'Storage unavailable', cause?.status);
    }
  }

  async function save(command) {
    const headers = { 'Content-Type': 'application/json' };
    if (command.etag != null) headers['If-Match'] = command.etag;
    try {
      const response = await env.fetch('/data', {
        method: 'POST', headers, body: jsonText(command.data)
      });
      if (response.status === 412 || response.status === 428) {
        error('store.save', 'Storage version conflict; data was not overwritten', response.status);
        return;
      }
      if (!response.ok) throw Object.assign(new Error(`POST /data failed (${response.status})`), { status: response.status });
      const etag = response.headers?.get?.('ETag') ?? null;
      try { env.localStorage?.setItem(CACHE_KEY, JSON.stringify({ text: jsonText(command.data), etag })); } catch {}
      emit('store_saved', { etag });
    } catch (cause) {
      error('store.save', cause?.message || 'Storage unavailable', cause?.status);
    }
  }

  function sourceDimensions() {
    return video && video.readyState >= 2 && video.videoWidth && video.videoHeight
      ? { width: video.videoWidth, height: video.videoHeight } : null;
  }

  function frameCanvas() {
    const source = sourceDimensions();
    if (!source) throw new Error('Display capture has no current frame');
    const crop = area || { x: 0, y: 0, width: source.width, height: source.height };
    const width = Math.max(1, Math.floor(crop.width));
    const height = Math.max(1, Math.floor(crop.height));
    const scale = requireArea ? Math.min(2, 1600 / Math.max(width, height)) : 1;
    const drawWidth = Math.max(1, Math.round(width * scale));
    const drawHeight = Math.max(1, Math.round(height * scale));
    const canvas = env.document.createElement('canvas');
    canvas.width = rotation % 180 ? drawHeight : drawWidth;
    canvas.height = rotation % 180 ? drawWidth : drawHeight;
    const ctx = canvas.getContext('2d');
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate(rotation * Math.PI / 180);
    ctx.drawImage(video, crop.x, crop.y, width, height, -drawWidth / 2, -drawHeight / 2, drawWidth, drawHeight);
    return canvas;
  }

  function drawAreaPreview() {
    const source = sourceDimensions();
    if (!areaChooser || !source) return;
    const rotated = rotation % 180 !== 0;
    const width = rotated ? source.height : source.width;
    const height = rotated ? source.width : source.height;
    const canvas = areaChooser.preview;
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.save();
    ctx.translate(width / 2, height / 2);
    ctx.rotate(rotation * Math.PI / 180);
    ctx.drawImage(video, -source.width / 2, -source.height / 2);
    ctx.restore();
    areaChooser.message.textContent = `Drag a crop · ${source.width} × ${source.height} source pixels · ${rotation}°`;
    areaChooser.selection.hidden = true;
  }

  function areaPreviewBounds() {
    const source = sourceDimensions();
    const canvas = areaChooser?.preview;
    if (!source || !canvas) return null;
    const width = rotation % 180 ? source.height : source.width;
    const height = rotation % 180 ? source.width : source.height;
    const rect = canvas.getBoundingClientRect();
    const scale = Math.min(rect.width / width, rect.height / height);
    const displayWidth = width * scale;
    const displayHeight = height * scale;
    return {
      left: rect.left + (rect.width - displayWidth) / 2,
      top: rect.top + (rect.height - displayHeight) / 2,
      width: displayWidth,
      height: displayHeight,
      scale,
      sourceWidth: width,
      sourceHeight: height
    };
  }

  function areaPreviewPoint(event, clamp = false) {
    const bounds = areaPreviewBounds();
    if (!bounds) return null;
    if (!clamp && (event.clientX < bounds.left || event.clientY < bounds.top
      || event.clientX > bounds.left + bounds.width || event.clientY > bounds.top + bounds.height)) return null;
    return {
      x: Math.max(0, Math.min(bounds.sourceWidth, (event.clientX - bounds.left) / bounds.scale)),
      y: Math.max(0, Math.min(bounds.sourceHeight, (event.clientY - bounds.top) / bounds.scale))
    };
  }

  function sourceAreaFromPreview(start, end, source) {
    const left = Math.min(start.x, end.x), right = Math.max(start.x, end.x);
    const top = Math.min(start.y, end.y), bottom = Math.max(start.y, end.y);
    const points = [[left, top], [right, top], [left, bottom], [right, bottom]].map(([x, y]) => {
      if (rotation === 90) return [y, source.height - x];
      if (rotation === 180) return [source.width - x, source.height - y];
      if (rotation === 270) return [source.width - y, x];
      return [x, y];
    });
    const x = Math.max(0, Math.floor(Math.min(...points.map(point => point[0]))));
    const y = Math.max(0, Math.floor(Math.min(...points.map(point => point[1]))));
    const rightEdge = Math.min(source.width, Math.ceil(Math.max(...points.map(point => point[0]))));
    const bottomEdge = Math.min(source.height, Math.ceil(Math.max(...points.map(point => point[1]))));
    return {
      x, y, width: rightEdge - x, height: bottomEdge - y,
      sourceWidth: source.width, sourceHeight: source.height, rotation
    };
  }

  function finishAreaSelection(start, end) {
    const source = sourceDimensions();
    if (!source) return;
    const selected = sourceAreaFromPreview(start, end, source);
    if (selected.width < 8 || selected.height < 8) {
      areaChooser.message.textContent = 'Drag a larger crop (at least 8 × 8 source pixels).';
      areaChooser.selection.hidden = true;
      return;
    }
    area = selected;
    pendingFrame = null;
    const chooser = areaChooser;
    areaChooser = null;
    areaDrag = null;
    env.document.removeEventListener('keydown', chooser.onKeyDown);
    chooser.root.remove();
    emit('capture_area', selected);
  }

  function cancelAreaChooser(notify = true) {
    if (!areaChooser) return;
    const chooser = areaChooser;
    areaChooser = null;
    areaDrag = null;
    env.document.removeEventListener('keydown', chooser.onKeyDown);
    chooser.root.remove();
    if (notify) emit('capture_area_cancelled', {});
  }

  function openAreaChooser() {
    if (!sourceDimensions()) return error('capture.draw_area', 'Display capture has no current frame');
    cancelAreaChooser(false);
    const root = env.document.createElement('div');
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', 'Select captured-screen crop');
    root.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:#0d1014;color:#e8eef5;font:500 14px "IBM Plex Sans",sans-serif;';
    const preview = env.document.createElement('canvas');
    preview.tabIndex = 0;
    preview.setAttribute('aria-label', 'Captured screen crop selection');
    preview.style.cssText = 'display:block;width:100%;height:100%;object-fit:contain;touch-action:none;cursor:crosshair;';
    const selection = env.document.createElement('div');
    selection.style.cssText = 'position:fixed;pointer-events:none;border:2px solid #f2a33a;background:rgba(242,163,58,.12);box-sizing:border-box;';
    selection.hidden = true;
    const toolbar = env.document.createElement('div');
    toolbar.style.cssText = 'position:fixed;top:12px;left:12px;right:12px;z-index:1;display:flex;align-items:center;gap:8px;padding:10px;background:#151a20;border:1px solid #2b343e;';
    const message = env.document.createElement('span');
    message.style.cssText = 'flex:1;min-width:0;';
    const makeButton = (label, action) => {
      const button = env.document.createElement('button');
      button.type = 'button';
      button.textContent = label;
      button.style.cssText = 'min-height:36px;padding:6px 12px;border:1px solid #2b343e;background:#1d242c;color:#e8eef5;font:600 14px "IBM Plex Sans",sans-serif;cursor:pointer;';
      button.addEventListener('click', action);
      return button;
    };
    const rotateButton = makeButton('Rotate 90°', () => rotateCapture(90));
    const cancelButton = makeButton('Cancel', () => cancelAreaChooser());
    toolbar.append(message, rotateButton, cancelButton);
    root.append(preview, selection, toolbar);
    areaChooser = { root, preview, selection, message };
    env.document.body.append(root);
    drawAreaPreview();

    const updateSelection = point => {
      if (!areaDrag || !point) return;
      const bounds = areaPreviewBounds();
      const left = Math.min(areaDrag.x, point.x), top = Math.min(areaDrag.y, point.y);
      selection.style.left = `${bounds.left + left * bounds.scale}px`;
      selection.style.top = `${bounds.top + top * bounds.scale}px`;
      selection.style.width = `${Math.abs(point.x - areaDrag.x) * bounds.scale}px`;
      selection.style.height = `${Math.abs(point.y - areaDrag.y) * bounds.scale}px`;
      selection.hidden = false;
    };
    preview.addEventListener('pointerdown', event => {
      if (event.button !== 0) return;
      const point = areaPreviewPoint(event);
      if (!point) return;
      event.preventDefault();
      areaDrag = point;
      preview.setPointerCapture(event.pointerId);
      updateSelection(point);
    });
    preview.addEventListener('pointermove', event => {
      if (areaDrag) updateSelection(areaPreviewPoint(event, true));
    });
    preview.addEventListener('pointerup', event => {
      if (!areaDrag) return;
      const start = areaDrag;
      const end = areaPreviewPoint(event, true);
      finishAreaSelection(start, end);
    });
    preview.addEventListener('pointercancel', () => {
      areaDrag = null;
      selection.hidden = true;
    });
    const onKeyDown = event => {
      if (event.key === 'Escape') {
        event.preventDefault();
        cancelAreaChooser();
      }
    };
    areaChooser.onKeyDown = onKeyDown;
    env.document.addEventListener('keydown', onKeyDown);
    cancelButton.focus();
  }

  function rotateCapture(degrees = 90) {
    if (!Number.isFinite(degrees) || degrees % 90 !== 0) {
      return error('capture.rotate', 'Rotation must be a multiple of 90 degrees');
    }
    rotation = ((rotation + degrees) % 360 + 360) % 360;
    if (area) {
      area = { ...area, rotation };
      pendingFrame = null;
      emit('capture_area', area);
    }
    if (areaChooser) drawAreaPreview();
  }

  function emitCaptureFrame(epoch = captureEpoch) {
    if (closed || epoch !== captureEpoch || pendingFrame || ocrInFlight || areaChooser) return;
    const source = sourceDimensions();
    if (!source) return;
    try {
      if (area && (area.sourceWidth !== source.width || area.sourceHeight !== source.height)) {
        area = null;
        emit('capture_area', { cleared: true });
      }
      if (requireArea && !area) return;
      const canvas = frameCanvas();
      const capturedAt = Date.now();
      const frame = {
        frameId: `capture-${capturedAt}-${++frameSequence}`,
        capturedAt,
        source: 'display',
        area,
        ...(requireArea ? {} : { image: canvas.toDataURL('image/png') })
      };
      pendingFrame = {
        ...frame,
        image: frame.image || canvas.toDataURL('image/png'),
        psm: canvas.width > canvas.height * 3 ? '7' : '11',
        canvas,
        epoch
      };
      const accepted = emit('capture_observation', frame);
      if (accepted === false || accepted === 0) pendingFrame = null;
    } catch (cause) {
      stopCapture();
      error('capture.start', cause?.message || 'Capture frame unavailable');
    }
  }

  async function startCapture(command) {
    if (!env.navigator?.mediaDevices?.getDisplayMedia) return error('capture.start', 'Display capture is unsupported');
    captureEpoch += 1;
    const epoch = captureEpoch;
    if (frameTimer !== null) env.clearInterval(frameTimer);
    frameTimer = null;
    stream?.getTracks?.().forEach(track => track.stop());
    stream = null;
    video = null;
    pendingFrame = null;
    cancelAreaChooser(false);
    area = null;
    rotation = 0;
    requireArea = command.requireArea === true;
    try {
      const nextStream = await env.navigator.mediaDevices.getDisplayMedia(command.constraints || { video: true, audio: false });
      if (epoch !== captureEpoch || closed) {
        nextStream?.getTracks?.().forEach(track => track.stop());
        return;
      }
      stream = nextStream;
      for (const track of stream.getTracks()) {
        track.addEventListener?.('ended', () => {
          if (epoch === captureEpoch && !closed) stopCapture();
        }, { once: true });
      }
      video = env.document.createElement('video');
      video.srcObject = stream;
      await video.play();
      if (epoch !== captureEpoch || closed) return;
      if (requireArea) openAreaChooser();
      else emitCaptureFrame(epoch);
      frameTimer = env.setInterval(() => emitCaptureFrame(epoch), 250);
    } catch (cause) {
      if (epoch === captureEpoch && !closed) {
        stopCapture();
        error('capture.start', cause?.message || 'Display capture failed');
      }
    }
  }

  function stopCapture() {
    captureEpoch += 1;
    if (frameTimer !== null) env.clearInterval(frameTimer);
    frameTimer = null;
    pendingFrame = null;
    stream?.getTracks?.().forEach(track => track.stop());
    stream = null;
    video = null;
    area = null;
    cancelAreaChooser(false);
    emit('capture_stopped', {});
  }

  async function withinOcrTimeout(operation, message) {
    let timer;
    try {
      return await Promise.race([
        operation,
        new Promise((_, reject) => { timer = env.setTimeout(() => reject(new Error(message)), 15000); })
      ]);
    } finally { env.clearTimeout(timer); }
  }

  async function getOcrWorker() {
    if (worker) return worker;
    let api = env.Tesseract;
    if (!api) {
      try { api = (await import('/vendor/tesseract/tesseract.esm.min.js')).default; }
      catch (cause) { throw new Error(`Local OCR worker is unavailable: ${cause?.message || cause}`); }
    }
    if (!api?.createWorker) throw new Error('OCR is unsupported: local Tesseract worker is unavailable');
    // Tesseract can leave its initialization promise pending on language-load errors.
    let rejectInitialization;
    const initializationError = new Promise((_, reject) => { rejectInitialization = reject; });
    let expired = false;
    const initialization = api.createWorker('eng', 1, {
      workerPath: '/vendor/tesseract/worker.min.js',
      corePath: '/vendor/tesseract',
      langPath: '/vendor/tesseract/lang-data',
      cacheMethod: 'none',
      workerBlobURL: false,
      errorHandler: cause => rejectInitialization(new Error(`Local OCR initialization failed: ${cause}`))
    }).then(candidate => {
      if (expired || closed) void Promise.resolve(candidate.terminate()).catch(() => {});
      return candidate;
    });
    try {
      worker = await withinOcrTimeout(Promise.race([initialization, initializationError]), 'Local OCR initialization timed out');
      return worker;
    } catch (cause) {
      expired = true;
      throw cause;
    }
  }

  async function ocr(command) {
    const frame = pendingFrame;
    const frameId = command.frameId;
    const capturedAt = command.capturedAt;
    if (typeof frameId !== 'string' || !Number.isFinite(capturedAt)) {
      return error('ocr.request', 'OCR request is missing frame correlation');
    }
    if (frameId.startsWith('capture-') && !frame) return;
    if (ocrInFlight || (stream && (!frame || frame.frameId !== frameId || frame.capturedAt !== capturedAt
      || (command.image !== undefined && frame.image !== command.image)))) {
      return error('ocr.request', 'OCR request does not match the outstanding capture frame');
    }
    if (frame && frame.epoch !== captureEpoch) return;
    const image = frame?.image ?? command.image;
    if (typeof image !== 'string') return error('ocr.request', 'OCR request has no image');
    const epoch = captureEpoch;
    ocrInFlight = true;
    try {
      const api = await getOcrWorker();
      const result = await withinOcrTimeout((async () => {
        if (frame?.psm && api.setParameters) {
          await api.setParameters({ tessedit_pageseg_mode: frame.psm });
        }
        return api.recognize(image);
      })(), 'Local OCR read timed out');
      if (closed || epoch !== captureEpoch || (frame && pendingFrame !== frame)) return;
      pendingFrame = null;
      const { text, confidence } = result.data;
      const dice = command.readDice && frame ? readScreenDice(frame.canvas) : 0;
      emit('ocr_text', { frameId, capturedAt, data: { text, confidence, ...(dice ? { dice } : {}) } });
    } catch (cause) {
      const failed = worker;
      worker = null;
      if (failed) void Promise.resolve(failed.terminate()).catch(() => {});
      if (!closed && epoch === captureEpoch && (!frame || pendingFrame === frame)) {
        pendingFrame = null;
        emit('bridge_error', {
          op: 'ocr.request', frameId, capturedAt,
          message: cause?.message || 'OCR failed'
        });
      }
    } finally { ocrInFlight = false; }
  }

  function readScreenDice(canvas) {
    const { width, height } = canvas;
    const rgba = canvas.getContext('2d').getImageData(0, 0, width, height).data;
    const bytes = new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength);
    const ptr = ui.allocBytes(bytes);
    try {
      return ui.callExport('read_screen_dice', width, height, ptr, bytes.length);
    } finally { ui.freeBytes(ptr, bytes.length); }
  }

  function startSpeech() {
    const Recognition = env.SpeechRecognition || env.webkitSpeechRecognition;
    if (!Recognition) return error('speech.start', 'Speech recognition is unsupported');
    try {
      recognition = new Recognition();
      recognition.continuous = true;
      recognition.interimResults = false;
      recognition.onstart = () => emit('speech_state', { state: 'started' });
      recognition.onend = () => emit('speech_state', { state: 'stopped' });
      recognition.onerror = event => emit('speech_state', { state: 'error', error: event.error });
      recognition.onresult = event => {
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const item = event.results[i];
          if (item.isFinal) emit('speech_result', { transcript: item[0].transcript });
        }
      };
      recognition.start();
    } catch (cause) { error('speech.start', cause?.message || 'Speech recognition failed'); }
  }

  function stopSpeech() {
    if (!recognition) return error('speech.stop', 'Speech recognition is not running');
    recognition.stop();
    recognition = null;
  }

  async function importFile() {
    if (!env.document?.createElement) return error('file.import', 'File import is unsupported');
    const input = env.document.createElement('input');
    input.type = 'file';
    input.accept = 'application/json,.json';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      if (file.size > 16 * 1024 * 1024) return error('file.import', 'Backup exceeds 16 MiB');
      try { const json = await file.text(); parseFrame(json); emit('file_imported', { json }); }
      catch (cause) { error('file.import', cause?.message || 'Invalid JSON file'); }
    };
    input.click();
  }

  function exportFile(command) {
    if (!env.Blob || !env.URL?.createObjectURL) return error('file.export', 'File export is unsupported');
    const blob = new env.Blob([jsonText(command.data)], { type: 'application/json' });
    const url = env.URL.createObjectURL(blob);
    const anchor = env.document.createElement('a');
    anchor.href = url;
    anchor.download = command.filename || 'betrplayr.json';
    anchor.click();
    env.URL.revokeObjectURL(url);
    emit('file_exported', { filename: anchor.download });
  }

  async function liveSync(command) {
    try {
      const response = await env.fetch('/session/end', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: jsonText(command.data)
      });
      if (!response.ok) throw Object.assign(new Error(`POST /session/end failed (${response.status})`), { status: response.status });
      emit('live_synced', { status: response.status });
    } catch (cause) { error('live.sync', cause?.message || 'Live sync failed', cause?.status); }
  }

  async function dispatch(command) {
    if (closed || !command || typeof command.op !== 'string') return;
    try {
      switch (command.op) {
        case 'store.load': return await load();
        case 'store.save': return await save(command);
        case 'capture.start': return await startCapture(command);
        case 'capture.stop': return stopCapture();
        case 'capture.draw_area': return openAreaChooser();
        case 'capture.rotate': return rotateCapture(command.degrees ?? 90);
        case 'ocr.request': return await ocr(command);
        case 'speech.start': return startSpeech();
        case 'speech.stop': return stopSpeech();
        case 'file.export': return exportFile(command);
        case 'file.import': return importFile();
        case 'live.sync': return await liveSync(command);
        case 'announce':
          if (!env.speechSynthesis?.speak || !env.SpeechSynthesisUtterance) return error('announce', 'Speech output is unsupported');
          env.speechSynthesis.speak(new env.SpeechSynthesisUtterance(String(command.text ?? '')));
          return;
        default: error(command.op, 'Unsupported bridge command');
      }
    } catch (cause) { error(command.op, cause?.message || 'Bridge operation failed'); }
  }

  function readCommands(capacity) {
    const ptr = ui.allocBytes(new Uint8Array(capacity));
    try {
      const written = ui.callExport('bridge_drain', ptr, capacity);
      if (!Number.isInteger(written) || written < 0 || written > 64 * 1024 * 1024) {
        throw new Error('Invalid bridge_drain byte count');
      }
      if (written > capacity) return written;
      return new TextDecoder().decode(new Uint8Array(ui.memory.buffer, ptr, written));
    } finally {
      ui.freeBytes(ptr, capacity);
    }
  }

  async function drain() {
    try {
      let text = readCommands(65536);
      if (typeof text === 'number') text = readCommands(text);
      if (typeof text !== 'string') throw new Error('Bridge command size changed during drain');
      for (const line of text.split('\n')) {
        if (!line.trim()) continue;
        try { await dispatch(JSON.parse(line)); }
        catch (cause) { error('bridge_drain', cause?.message || 'Invalid bridge command'); }
      }
    } catch (cause) {
      error('bridge_drain', cause?.message || 'Bridge command drain failed');
    }
  }

  const bridge = {
    dispatch,
    drain,
    dispose() {
      closed = true;
      captureEpoch += 1;
      if (frameTimer !== null) env.clearInterval(frameTimer);
      frameTimer = null;
      pendingFrame = null;
      cancelAreaChooser(false);
      stream?.getTracks?.().forEach(track => track.stop());
      recognition?.stop?.();
      worker?.terminate?.();
      stream = video = recognition = worker = null;
    }
  };
  onReady?.(bridge);
  return bridge;
}
