'use strict';

let lastPreviewPage = null,
  previewJob = null,
  fontReady = false;
let renderCount = 0,
  firstPreviewMs = 0,
  lastRenderMs = 0;
const renderTimes = [];

function renderFrame(spec, { at = Date.now(), detached = true } = {}) {
  const saved = {
    planes: lastPlanes,
    minute: previewMinute,
    error: templateRenderError,
    context: renderContext,
  };
  const started = performance.now();
  const page = spec.page;
  renderContext = {
    at: new Date(at),
    detached,
    image: null,
    theme: spec.theme,
    flightBatch: spec.flightBatch,
    settings: { ...editorSettings, ...spec.options, template: page },
  };
  try {
    drawLegacyFrame();
    const ms = Math.round((performance.now() - started) * 10) / 10;
    renderCount++;
    if (!firstPreviewMs) firstPreviewMs = performance.now();
    lastRenderMs = ms;
    renderTimes.push({ page, ms, detached });
    if (renderTimes.length > 80) renderTimes.shift();
    return {
      template: page,
      at,
      planes: lastPlanes,
      image: renderContext.image,
      renderMs: ms,
      invalid: page === 'variable' && templateRenderError,
    };
  } catch (error) {
    if (!detached) status(StudioCore.normalizeError(error, '預覽').message, 'err');
    return null;
  } finally {
    renderContext = saved.context;
    lastPlanes = saved.planes;
    previewMinute = saved.minute;
    if (detached) templateRenderError = saved.error;
    ctx = outCtx;
  }
}

function render() {
  if (previewJob !== null) {
    cancelAnimationFrame(previewJob);
    previewJob = null;
  }
  const page = previewSelection || cfg.template;
  const frame = renderFrame({ page }, { detached: false });
  if (!frame?.image) {
    lastPreviewPage = page;
    previewMinute = Math.floor(Date.now() / 60000);
    appState.update('preview', { page, valid: false });
    return;
  }
  outCtx.putImageData(frame.image, 0, 0);
  lastPlanes = frame.planes;
  previewMinute = Math.floor(frame.at / 60000);
  lastPreviewPage = page;
  appState.update('preview', { page, at: frame.at, renderMs: frame.renderMs, valid: !frame.invalid });
  updateZoom16();
}

function requestPreview(page = null) {
  if (page && page !== (previewSelection || cfg.template)) return;
  if (previewJob !== null) return;
  previewJob = requestAnimationFrame(() => {
    previewJob = null;
    render();
  });
}

function transmit(auto = false, retryFrame = null, spec = queueSpec(previewSelection || cfg.template)) {
  if (!readyDevice() || (auto && safeMode)) return Promise.resolve(false);
  const revision = appState.state.edit.revision,
    epoch = deviceSession.epoch,
    generation = automationGeneration;
  const valid = () =>
    epoch === deviceSession.epoch &&
    (!spec.latestAt || Date.now() < spec.latestAt) &&
    (auto ? generation === automationGeneration : !!retryFrame || revision === appState.state.edit.revision);
  return refreshQueue.enqueue({
    key: spec.entryId,
    auto,
    label: StudioCore.PAGE_NAMES[spec.page] || spec.page,
    expires: spec.latestAt ?? Date.now() + Math.max(waitSeconds() * 1000 + 25000, 90000),
    valid,
    run: () => performTransfer(auto, retryFrame, spec),
    onError: (error) => status(StudioCore.normalizeError(error, 'TRANSFERRING').message, 'err'),
  });
}

async function loadDisplayFonts() {
  if (document.fonts?.load) {
    try {
      await Promise.allSettled([
        document.fonts.load('20px "Studio Serif"', '資訊時鐘澳門'),
        document.fonts.load('20px "Studio Sans"', '0123456789'),
        document.fonts.load('700 18px "Studio Ink TC"', '廣州澳門深圳香港降雨'),
      ]);
      await document.fonts.ready;
    } catch {}
  }
  fontReady = true;
  requestPreview();
  foregroundLoop.wake();
}
