importScripts('./rendering.js');
self.onmessage = (event) => {
  const { id, width, height, buffer, settings } = event.data;
  try {
    const frame = { width, height, data: new Uint8ClampedArray(buffer) };
    StudioRender.quantize(frame, {}, settings);
    self.postMessage({ id, buffer: frame.data.buffer }, [frame.data.buffer]);
  } catch (error) {
    self.postMessage({ id, error: error.message });
  }
};
