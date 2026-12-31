import { start } from './vendor/blood-ui/host.js';
import { installBridge } from './bridge.js';

const testMode = new URLSearchParams(location.search).get('test') === '1';
let bridge = null;
let redraw = null;
let teardown = null;

start({
  onFrame() { if (bridge) void bridge.drain(); },
  onReady({ ui, redraw: requestRedraw, teardown: close }) {
    redraw = requestRedraw;
    teardown = close;
    ui.callExport('set_clock_origin', performance.timeOrigin);
    bridge = installBridge({ ui, onEvent: requestRedraw });
    if (testMode) {
      window.__betr = {
        ui,
        bridge,
        redraw: () => redraw?.(),
        teardown: () => { bridge?.dispose(); teardown?.(); }
      };
    }
    void bridge.drain();
  }
}).catch(cause => {
  const error = document.getElementById('error');
  if (error) {
    error.hidden = false;
    error.textContent = cause?.message || String(cause);
  }
});
