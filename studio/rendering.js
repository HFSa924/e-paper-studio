'use strict';

const StudioRender = (() => {
  const algorithms = Object.freeze({
    none: 'None',
    bayer: 'Bayer',
    floyd: 'Floyd–Steinberg',
    jjn: 'Jarvis–Judice–Ninke',
    stucki: 'Stucki',
    burkes: 'Burkes',
    sierra: 'Sierra',
    atkinson: 'Atkinson',
  });
  // Offsets are for a left-to-right row. Serpentine mirrors the offsets.
  const kernels = {
    floyd: [
      16,
      [
        [1, 0, 7],
        [-1, 1, 3],
        [0, 1, 5],
        [1, 1, 1],
      ],
    ],
    jjn: [
      48,
      [
        [1, 0, 7],
        [2, 0, 5],
        [-2, 1, 3],
        [-1, 1, 5],
        [0, 1, 7],
        [1, 1, 5],
        [2, 1, 3],
        [-2, 2, 1],
        [-1, 2, 3],
        [0, 2, 5],
        [1, 2, 3],
        [2, 2, 1],
      ],
    ],
    stucki: [
      42,
      [
        [1, 0, 8],
        [2, 0, 4],
        [-2, 1, 2],
        [-1, 1, 4],
        [0, 1, 8],
        [1, 1, 4],
        [2, 1, 2],
        [-2, 2, 1],
        [-1, 2, 2],
        [0, 2, 4],
        [1, 2, 2],
        [2, 2, 1],
      ],
    ],
    burkes: [
      32,
      [
        [1, 0, 8],
        [2, 0, 4],
        [-2, 1, 2],
        [-1, 1, 4],
        [0, 1, 8],
        [1, 1, 4],
        [2, 1, 2],
      ],
    ],
    sierra: [
      32,
      [
        [1, 0, 5],
        [2, 0, 3],
        [-2, 1, 2],
        [-1, 1, 4],
        [0, 1, 5],
        [1, 1, 4],
        [2, 1, 2],
        [-1, 2, 2],
        [0, 2, 3],
        [1, 2, 2],
      ],
    ],
    atkinson: [
      8,
      [
        [1, 0, 1],
        [2, 0, 1],
        [-1, 1, 1],
        [0, 1, 1],
        [1, 1, 1],
        [0, 2, 1],
      ],
    ],
  };
  const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  const luma = (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b;
  const clamp = (value, min, max) => Math.max(min, Math.min(value, max));
  const formatOptions = (input) => {
    const number = (key, min, max, fallback) =>
      Number.isFinite(input[key]) ? clamp(input[key], min, max) : fallback;
    return {
      black: number('black', 100, 210, 130),
      red: number('red', 20, 100, 55),
      strength: number('strength', 0, 100, 100),
      gamma: number('gamma', 0.3, 3, 1),
      brightness: number('brightness', -50, 50, 0),
      contrast: number('contrast', 50, 200, 100),
      exposure: number('exposure', -2, 2, 0),
      sharpen: number('sharpen', 0, 100, 0),
      saturation: number('saturation', 0, 200, 100),
      white: number('white', 170, 255, 255),
      serpentine: input.serpentine === true,
    };
  };

  function ink(data, index, color, alpha = 255) {
    data[index] = color === 1 ? 0 : 255;
    data[index + 1] = data[index + 2] = color ? 0 : 255;
    data[index + 3] = alpha;
  }

  // Mutates only this content layer. Coordinates and error buffers are in native pixels.
  function quantize(image, { x = 0, y = 0, width = image.width, height = image.height } = {}, input = {}) {
    if (
      ![x, y, width, height].every(Number.isInteger) ||
      x < 0 ||
      y < 0 ||
      width < 0 ||
      height < 0 ||
      x + width > image.width ||
      y + height > image.height
    ) {
      throw new RangeError('量化區域超出影像範圍');
    }
    if (!width || !height) return image;
    const photo = input.content === 'photo' || input.content === 'tone';
    const settings = formatOptions(input);
    const redAllowed = input.redAllowed !== false;
    const algorithm =
      photo && settings.strength > 0 && Object.hasOwn(algorithms, input.algorithm) ? input.algorithm : 'none';
    const kernel = Object.hasOwn(kernels, algorithm) ? kernels[algorithm] : null;
    const strength = settings.strength / 100;
    const data = image.data;
    const errors = kernel ? Array.from({ length: 3 }, () => new Float32Array(width * 3)) : null;
    const base = photo && settings.sharpen > 0 ? data.slice() : data;
    const exposure = 2 ** settings.exposure;
    const tone = Float32Array.from({ length: 256 }, (_, i) =>
      photo
        ? clamp(
            ((255 * (Math.min(i * exposure, settings.white) / settings.white) ** (1 / settings.gamma) -
              127.5) *
              settings.contrast) /
              100 +
              127.5 +
              settings.brightness * 2.55,
            0,
            255,
          )
        : i,
    );
    const whiteBias = 255 * (2 * settings.black - 255);

    for (let row = 0; row < height; row++) {
      const step = settings.serpentine && kernel && row % 2 ? -1 : 1;
      const previousErrors = errors?.[row % 3];
      for (let col = step === 1 ? 0 : width - 1; col >= 0 && col < width; col += step) {
        const index = ((y + row) * image.width + x + col) * 4;
        const alpha = data[index + 3] / 255;
        const channel = (offset) => {
          let sample = base[index + offset];
          if (base !== data && col > 0 && col < width - 1 && row > 0 && row < height - 1) {
            const stride = image.width * 4;
            const average =
              (base[index + offset - 4] +
                base[index + offset + 4] +
                base[index + offset - stride] +
                base[index + offset + stride]) /
              4;
            sample = clamp(Math.round(sample + ((sample - average) * settings.sharpen) / 100), 0, 255);
          }
          return tone[sample] * alpha + 255 * (1 - alpha);
        };
        let sourceR = channel(0),
          sourceG = channel(1),
          sourceB = channel(2);
        if (photo && settings.saturation !== 100) {
          const gray = luma(sourceR, sourceG, sourceB),
            amount = settings.saturation / 100;
          sourceR = clamp(gray + (sourceR - gray) * amount, 0, 255);
          sourceG = clamp(gray + (sourceG - gray) * amount, 0, 255);
          sourceB = clamp(gray + (sourceB - gray) * amount, 0, 255);
        }
        const p = col * 3;
        const r = clamp(sourceR + (previousErrors?.[p] ?? 0), 0, 255);
        const g = clamp(sourceG + (previousErrors?.[p + 1] ?? 0), 0, 255);
        const b = clamp(sourceB + (previousErrors?.[p + 2] ?? 0), 0, 255);
        const vivid = sourceR - Math.max(sourceG, sourceB);
        let color;
        if (
          algorithm === 'bayer' &&
          ((sourceR === 0 && sourceG === 0 && sourceB === 0) ||
            (sourceR === 255 && sourceG === 255 && sourceB === 255) ||
            (redAllowed && sourceR === 255 && sourceG === 0 && sourceB === 0))
        ) {
          color = sourceR === 0 ? 1 : sourceG === 0 ? 2 : 0;
        } else if (algorithm === 'none') {
          const strongRed = redAllowed && r >= 145 && r > 1.25 * Math.max(g, b) && vivid > settings.red;
          color = strongRed ? 2 : luma(r, g, b) < settings.black ? 1 : 0;
        } else if (algorithm === 'bayer') {
          const redCoverage = redAllowed ? clamp((vivid - (settings.red - 20) / 2) / 255, 0, 1) : 0;
          const whiteCoverage = clamp(
            (redCoverage ? luma(0, g, b) / 0.701 : luma(r, g, b)) / 255 - (settings.black - 127.5) / 255,
            0,
            1,
          );
          const threshold =
            0.5 + strength * ((bayer[((y + row) % 4) * 4 + ((x + col) % 4)] + 0.5) / 16 - 0.5);
          color = threshold < whiteCoverage ? 0 : threshold < whiteCoverage + redCoverage ? 2 : 1;
        } else {
          // The same three RGB residuals diffuse to future pixels. Neutral input stays B/W.
          const blackDistance = luma(r * r, g * g, b * b);
          const whiteDistance = luma((r - 255) ** 2, (g - 255) ** 2, (b - 255) ** 2) + whiteBias;
          const redDistance = luma((r - 255) ** 2, g * g, b * b) + (settings.red - 55) * 95;
          color =
            redAllowed &&
            vivid > (settings.red - 20) / 2 &&
            redDistance < Math.min(blackDistance, whiteDistance)
              ? 2
              : blackDistance < whiteDistance
                ? 1
                : 0;
          const dr = r - (color === 1 ? 0 : 255);
          const dg = g - (color === 0 ? 255 : 0);
          const db = b - (color === 0 ? 255 : 0);
          for (const [dx, dy, weight] of kernel[1]) {
            const target = col + step * dx;
            if (target < 0 || target >= width || row + dy >= height) continue;
            const next = errors[(row + dy) % 3],
              offset = target * 3;
            const fraction = (weight * strength) / kernel[0];
            next[offset] += dr * fraction;
            next[offset + 1] += dg * fraction;
            next[offset + 2] += db * fraction;
          }
        }
        ink(data, index, color);
      }
      previousErrors?.fill(0);
    }
    return image;
  }

  function classifyMap(image, threshold = 165) {
    const data = image.data;
    for (let i = 0; i < data.length; i += 4) {
      ink(data, i, data[i + 3] > 0 && luma(data[i], data[i + 1], data[i + 2]) < threshold ? 1 : 0);
    }
    return image;
  }

  // RainViewer color tiles, using the visible tile palette as a qualitative classifier.
  function classifyRadar(image, { redAllowed = true } = {}) {
    let echoes = 0;
    const { data, width } = image;
    for (let i = 0; i < data.length; i += 4) {
      const [r, g, b, a] = [data[i], data[i + 1], data[i + 2], data[i + 3]];
      const echo = a > 40 && Math.max(r, g, b) - Math.min(r, g, b) > 25;
      if (echo) echoes++;
      const strong = echo && r > 100 && r > b * 1.35 && r >= g;
      const p = i / 4;
      const visible = echo && (strong || ((p % width) + Math.floor(p / width)) % 3 === 0);
      ink(data, i, strong && redAllowed ? 2 : 1, visible ? 255 : 0);
    }
    return echoes;
  }

  // Relative luminance classes. Bright/cold IR polarity is selected at the source.
  function classifySatellite(image, { mode = 'standard', polarity = 'bright', redAllowed = true } = {}) {
    const { data } = image;
    const value = (i) => {
      const light = Math.round(luma(data[i], data[i + 1], data[i + 2]));
      return polarity === 'dark' ? 255 - light : light;
    };
    const histogram = new Uint32Array(256);
    let count = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] > 200) {
        histogram[value(i)]++;
        count++;
      }
    }
    const percentile = (q) => {
      let cumulative = 0;
      for (let i = 0; i < histogram.length; i++) {
        cumulative += histogram[i];
        if (cumulative > Math.floor(q * count)) return i;
      }
      return 255;
    };
    const lower = percentile(0.02),
      range = Math.max(32, percentile(0.98) - lower);
    for (let i = 0; i < data.length; i += 4) {
      const tone = (value(i) - lower) / range;
      const visible = data[i + 3] > 200 && tone >= (mode === 'outline' ? 0.6 : 0.4);
      ink(
        data,
        i,
        !visible
          ? 0
          : redAllowed && mode !== 'outline' && tone >= (mode === 'enhanced' ? 0.69 : 0.84)
            ? 2
            : 1,
      );
    }
    return image;
  }

  function nativeRect(ctx, { x, y, w, h }, scale, contained = false) {
    const matrix = ctx.getTransform();
    const lower = contained ? Math.ceil : Math.round;
    const upper = contained ? Math.floor : Math.round;
    const left = lower((matrix.a * x + matrix.e) / scale);
    const top = lower((matrix.d * y + matrix.f) / scale);
    return {
      x: left,
      y: top,
      width: Math.max(0, upper((matrix.a * (x + w) + matrix.e) / scale) - left),
      height: Math.max(0, upper((matrix.d * (y + h) + matrix.f) / scale) - top),
    };
  }

  // Place a classified raster at integer physical coordinates even with SSAA.
  function placeNative(ctx, source, { x, y, width, height }, scale) {
    if (!width || !height) return;
    ctx.save();
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(source, x, y, width, height);
    ctx.restore();
  }

  function compositeInk(image, overlay, allowRed) {
    for (let i = 0; i < image.data.length; i += 4) {
      if (overlay.data[i + 3] < 128) continue;
      const r = overlay.data[i],
        g = overlay.data[i + 1],
        b = overlay.data[i + 2];
      const white = r + g + b >= 500;
      const red = allowRed && r > 140 && r > g + 75 && r > b + 75;
      ink(image.data, i, white ? 0 : red ? 2 : 1);
    }
    return image;
  }

  return Object.freeze({
    algorithms,
    formatOptions,
    quantize,
    classifyMap,
    classifyRadar,
    classifySatellite,
    nativeRect,
    placeNative,
    compositeInk,
  });
})();
if (typeof module !== 'undefined') module.exports = StudioRender;
