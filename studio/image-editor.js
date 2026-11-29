'use strict';

function bindImageEditor() {
  const section = $('imageEditor');
  section.insertAdjacentHTML(
    'beforeend',
    `
    <div class="row"><label>匯入圖片<input id="studioPhotoFile" type="file" accept="image/*"></label><button id="usePhotoCurrent">編輯目前相片</button></div>
    <canvas id="photoSurface" width="400" height="300" tabindex="0" aria-label="圖片裁剪及繪畫畫布"></canvas>
    <canvas id="photoQuantized" width="400" height="300" hidden aria-label="墨水屏原生量化比較"></canvas>
    <div class="form-row">
      <label>比例<select id="photoFit"><option value="contain">Fit</option><option value="cover">Fill／裁剪</option><option value="stretch">Stretch</option></select></label>
      <label>工具<select id="photoTool"><option value="pan">平移</option><option value="brush">畫筆</option><option value="eraser">橡皮擦</option><option value="box">矩形</option><option value="text">置入文字</option></select></label>
      <label>縮放<input type="range" id="photoScale" min="0.25" max="4" step="0.05" value="1"></label>
      <label>顏色<select id="photoInk"><option value="#000000">黑</option><option value="#ff0000">紅</option><option value="#ffffff">白</option></select></label>
      <label>置入文字<input id="photoText" maxlength="70"></label>
      <label>厚度<input id="photoWidth" type="number" min="1" max="18" value="3"></label>
      <label>渲染預設<select id="photoPreset"><option value="">沿用顯示設定</option><option value="portrait">人像</option><option value="landscape">風景</option><option value="mono">黑白</option><option value="document">文件</option><option value="art">藝術海報</option><option value="street">街景</option></select></label>
      <label>曝光<input id="photoExposure" type="number" min="-2" max="2" step=".1" value="0"></label>
      <label>銳化<input id="photoSharpen" type="number" min="0" max="100" step="5" value="0"></label>
      <label>飽和度<input id="photoSaturation" type="number" min="0" max="200" step="5" value="100"></label>
    </div><div class="row"><button id="photoRotate">旋轉 90°</button><button id="photoUndo">撤銷</button><button id="photoRedo">重做</button><button id="photoCompare">量化比較</button><button id="photoApply" class="primary">用於墨水屏</button></div>
    <p id="photoEditStatus" class="note" role="status"></p>`,
  );
  const input = $('studioPhotoFile'),
    surface = $('photoSurface'),
    view = surface.getContext('2d', { willReadFrequently: true });
  const marks = blankRaster(),
    ink = marks.getContext('2d', { willReadFrequently: true });
  const photoBase = blankRaster(),
    base = photoBase.getContext('2d', { willReadFrequently: true });
  let original = null,
    state = { fit: 'contain', rotate: 0, x: 0, y: 0, scale: 1, marks: [] },
    back = [],
    forward = [],
    stroke = null,
    start = null;
  let worker = null,
    workerId = 0,
    queued = null,
    comparisonOverlay = null;
  const snapshot = () => ({ ...state, marks: [...state.marks] });
  function save(before = snapshot()) {
    back.push(before);
    if (back.length > 24) back.shift();
    forward = [];
  }
  function pixel(event) {
    const r = surface.getBoundingClientRect();
    return [
      Math.round(((event.clientX - r.left) * W) / r.width),
      Math.round(((event.clientY - r.top) * H) / r.height),
    ];
  }
  function marksRender(command) {
    ink.save();
    ink.strokeStyle = ink.fillStyle = command.color;
    ink.lineWidth = command.width;
    ink.lineCap = 'round';
    ink.lineJoin = 'round';
    const [x, y] = command.points[0];
    if (command.kind === 'box') {
      const [u, v] = command.points.at(-1);
      ink.strokeRect(x, y, u - x, v - y);
    } else if (command.kind === 'text') {
      ink.font = '20px "Studio Serif",serif';
      ink.fillText(command.text, x, y, Math.max(1, W - x));
    } else {
      if (command.kind === 'eraser') {
        ink.globalCompositeOperation = 'destination-out';
        ink.lineWidth *= 3;
      }
      ink.beginPath();
      ink.moveTo(x, y);
      if (command.points.length === 1) ink.lineTo(x + 0.1, y + 0.1);
      for (const [u, v] of command.points.slice(1)) ink.lineTo(u, v);
      ink.stroke();
    }
    ink.restore();
  }
  function draw() {
    base.fillStyle = '#fff';
    base.fillRect(0, 0, W, H);
    if (original) {
      const w = original.width,
        h = original.height,
        swapped = state.rotate % 180 !== 0;
      const rx = W / (swapped ? h : w),
        ry = H / (swapped ? w : h),
        ratio = state.fit === 'cover' ? Math.max(rx, ry) : Math.min(rx, ry);
      base.save();
      base.translate(W / 2 + state.x, H / 2 + state.y);
      base.rotate((state.rotate * Math.PI) / 180);
      base.scale(
        state.scale * (state.fit === 'stretch' ? (swapped ? ry : rx) : ratio),
        state.scale * (state.fit === 'stretch' ? (swapped ? rx : ry) : ratio),
      );
      base.imageSmoothingQuality = 'high';
      base.drawImage(original, -w / 2, -h / 2, w, h);
      base.restore();
    }
    ink.clearRect(0, 0, W, H);
    for (const command of state.marks) marksRender(command);
    if (stroke) marksRender(stroke);
    view.drawImage(photoBase, 0, 0);
    view.drawImage(marks, 0, 0);
  }
  function schedule() {
    if (queued === null)
      queued = requestAnimationFrame(() => {
        queued = null;
        draw();
      });
  }
  async function load(file) {
    if (!file || !file.type.startsWith('image/')) return;
    if (file.size > 28 * 1024 * 1024) {
      changeText('photoEditStatus', '圖片上限 28 MiB');
      return;
    }
    const url = URL.createObjectURL(file);
    try {
      const next = new Image();
      next.src = url;
      await next.decode();
      if (next.width * next.height > 32_000_000) throw Error('圖片像素超出上限');
      original = next;
      state = { fit: 'contain', rotate: 0, x: 0, y: 0, scale: 1, marks: [] };
      back = [];
      forward = [];
      $('photoFit').value = 'contain';
      $('photoScale').value = '1';
      draw();
    } catch (error) {
      changeText('photoEditStatus', error.message || '無法解碼圖片');
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  input.onchange = () => load(input.files[0]);
  surface.ondragover = (event) => event.preventDefault();
  surface.ondrop = (event) => {
    event.preventDefault();
    void load(event.dataTransfer.files[0]);
  };
  section.addEventListener('paste', (event) => {
    const file = [...event.clipboardData.files].find((file) => file.type.startsWith('image/'));
    if (file) {
      event.preventDefault();
      void load(file);
    }
  });
  $('usePhotoCurrent').onclick = () => {
    if (photo) {
      original = photo;
      draw();
    }
  };
  surface.onpointerdown = (event) => {
    const p = pixel(event),
      kind = $('photoTool').value;
    surface.setPointerCapture(event.pointerId);
    start = { point: p, before: snapshot(), kind };
    if (kind !== 'pan')
      stroke = {
        kind,
        points: [p],
        color: $('photoInk').value,
        text: $('photoText').value,
        width: StudioCore.clamp($('photoWidth').value, 1, 18, 3),
      };
    schedule();
  };
  surface.onpointermove = (event) => {
    if (!start) return;
    const p = pixel(event);
    if (start.kind === 'pan') {
      state.x = start.before.x + p[0] - start.point[0];
      state.y = start.before.y + p[1] - start.point[1];
    } else if (stroke.points.length < 2500) stroke.points.push(p);
    schedule();
  };
  const finish = () => {
    if (!start) return;
    save(start.before);
    if (stroke && state.marks.length < 140) state.marks.push(stroke);
    stroke = null;
    start = null;
    draw();
  };
  surface.onpointerup = surface.onpointercancel = finish;
  $('photoFit').onchange = () => {
    save();
    state.fit = $('photoFit').value;
    draw();
  };
  $('photoScale').onchange = () => {
    save();
    state.scale = Number($('photoScale').value);
    draw();
  };
  $('photoRotate').onclick = () => {
    save();
    state.rotate = (state.rotate + 90) % 360;
    draw();
  };
  $('photoUndo').onclick = () => {
    if (back.length) {
      forward.push(snapshot());
      state = back.pop();
      draw();
    }
  };
  $('photoRedo').onclick = () => {
    if (forward.length) {
      back.push(snapshot());
      state = forward.pop();
      draw();
    }
  };
  const tone = () => {
    const preset =
      {
        portrait: { dither: 'floyd', gamma: 1.15, contrast: 105 },
        landscape: { dither: 'sierra', contrast: 115 },
        mono: { dither: 'burkes', redAllowed: false },
        document: { dither: 'none', contrast: 160 },
        art: { dither: 'stucki', red: 35, contrast: 120 },
        street: { dither: 'atkinson', redAllowed: false, contrast: 118 },
      }[$('photoPreset').value] || {};
    const p = {
      ...activeProfile,
      ...preset,
      exposure: Number($('photoExposure').value),
      sharpen: Number($('photoSharpen').value),
      saturation: Number($('photoSaturation').value),
    };
    return {
      ...p,
      algorithm: p.dither,
      content: 'photo',
      redAllowed: p.redAllowed !== false && cfg.accent === 'yes',
    };
  };
  function showComparison(buffer) {
    const target = $('photoQuantized');
    target.hidden = false;
    const image = new ImageData(new Uint8ClampedArray(buffer), W, H);
    StudioRender.compositeInk(image, comparisonOverlay, comparisonOverlay.redAllowed);
    target.getContext('2d').putImageData(image, 0, 0);
  }
  function photoWorker() {
    if (worker || !globalThis.Worker) return worker;
    try {
      worker = new Worker('studio/photo-worker.js');
    } catch {
      return null;
    }
    worker.onmessage = (event) => {
      if (event.data.id !== workerId) return;
      if (event.data.error) changeText('photoEditStatus', event.data.error);
      else showComparison(event.data.buffer);
    };
    return worker;
  }
  $('photoCompare').onclick = () => {
    draw();
    const frame = base.getImageData(0, 0, W, H),
      settings = tone();
    comparisonOverlay = ink.getImageData(0, 0, W, H);
    comparisonOverlay.redAllowed = cfg.accent === 'yes';
    if (photoWorker()) {
      const buffer = frame.data.buffer;
      worker.postMessage({ id: ++workerId, width: W, height: H, buffer, settings }, [buffer]);
    } else showComparison(StudioRender.quantize(frame, {}, settings).data.buffer);
  };
  $('photoApply').onclick = () => {
    if (!original && !state.marks.length) return;
    draw();
    photo = blankRaster();
    photo.getContext('2d').drawImage(photoBase, 0, 0);
    photo.editorOverlay = blankRaster();
    photo.editorOverlay.getContext('2d').drawImage(marks, 0, 0);
    photo.editorTone = tone();
    cfg.imageRotation = '0';
    cfg.imageFit = 'contain';
    for (const key of ['imageRotation', 'imageFit']) $(key).value = cfg[key];
    setTemplate('image');
    changeText('photoEditStatus', '已套用裁剪與圖層');
  };
  draw();
}
