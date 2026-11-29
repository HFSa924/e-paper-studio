'use strict';

const StudioBitmap = (() => {
  const WHITE = 0,
    BLACK = 1,
    RED = 2;
  const crcTable = Uint32Array.from({ length: 256 }, (_, byte) => {
    let crc = byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    return crc;
  });

  function crc32(...blocks) {
    let crc = 0xffffffff;
    for (const data of blocks) for (const byte of data) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255];
    return ~crc >>> 0;
  }
  const hex32 = (n) => n.toString(16).padStart(8, '0');
  const stride = (width, pixelsPerByte = 8) => Math.ceil(width / pixelsPerByte);

  function concatenate(blocks) {
    const data = new Uint8Array(blocks.reduce((size, block) => size + block.length, 0));
    let offset = 0;
    for (const block of blocks) {
      data.set(block, offset);
      offset += block.length;
    }
    return data;
  }

  function imageIndices({ width, height, data }) {
    const pixels = new Uint8Array(width * height);
    for (let p = 0; p < pixels.length; p++) {
      const i = p * 4;
      if (data[i + 3] !== 255) throw new RangeError('像素必須為不透明的黑、白或紅');
      const rgb = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
      if (rgb === 0xff0000) pixels[p] = RED;
      else if (rgb === 0) pixels[p] = BLACK;
      else if (rgb !== 0xffffff) throw new RangeError('請先將影像轉成 BWR');
    }
    return pixels;
  }

  function planesFromIndices(pixels, width, height) {
    if (pixels.length !== width * height) throw new RangeError('像素數目與尺寸不符');
    const rowStride = stride(width);
    const black = new Uint8Array(rowStride * height).fill(255);
    const red = new Uint8Array(black.length).fill(255);
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const pixel = pixels[y * width + x];
        const index = y * rowStride + (x >> 3);
        const mask = ~(0x80 >> (x & 7));
        // Match processImageData(threeColor) in upstream v1.9 and current Web clients.
        // Pure red is dark in the black plane, with the active-low red plane taking precedence.
        if (pixel !== WHITE) black[index] &= mask;
        if (pixel === RED) red[index] &= mask;
        if (pixel > RED) throw new RangeError('未知的 BWR 色碼');
      }
    return [black, red];
  }

  function indicesFromPlanes([black, red], width, height) {
    const rowStride = stride(width);
    if (black.length !== rowStride * height || red.length !== black.length) {
      throw new RangeError('位元平面長度與尺寸不符');
    }
    const pixels = new Uint8Array(width * height);
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const index = y * rowStride + (x >> 3),
          mask = 0x80 >> (x & 7);
        pixels[y * width + x] = !(red[index] & mask) ? RED : !(black[index] & mask) ? BLACK : WHITE;
      }
    return pixels;
  }

  function packed2(pixels, width, height) {
    const rowStride = stride(width, 4);
    const data = new Uint8Array(rowStride * height);
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        data[y * rowStride + (x >> 2)] |= pixels[y * width + x] << (6 - (x & 3) * 2);
      }
    return data;
  }

  function encodePaletteRuns(pixels) {
    const data = [];
    for (let offset = 0; offset < pixels.length; ) {
      let count = 1;
      while (count < 255 && pixels[offset + count] === pixels[offset]) count++;
      data.push(count, pixels[offset]);
      offset += count;
    }
    return Uint8Array.from(data);
  }

  function decodePaletteRuns(bytes, expected) {
    if (bytes.length % 2) throw new RangeError('RLE 資料截斷');
    const pixels = new Uint8Array(expected);
    let offset = 0;
    for (let i = 0; i < bytes.length; i += 2) {
      const count = bytes[i],
        color = bytes[i + 1];
      if (!count || color > RED || offset + count > expected) throw new RangeError('無效的 BWR RLE');
      pixels.fill(color, offset, offset + count);
      offset += count;
    }
    if (offset !== expected) throw new RangeError('解壓像素數目不符');
    return pixels;
  }

  // EPD-nRF5 wire RLE is a different codec from palette runs. Keep each code within one GATT value.
  function encodeWireChunks(data, limit) {
    if (!Number.isInteger(limit) || limit < 2) throw new RangeError('RLE payload 過小');
    const blocks = [];
    let block = [];
    function append(code) {
      if (block.length + code.length > limit) {
        blocks.push(Uint8Array.from(block));
        block = [];
      }
      block.push(...code);
    }
    for (let i = 0; i < data.length; ) {
      let run = 1;
      while (run < 130 && data[i + run] === data[i]) run++;
      if (run >= 3) {
        append([0x80 | (run - 3), data[i]]);
        i += run;
        continue;
      }
      const start = i++;
      while (
        i - start < Math.min(limit - 1, 128) &&
        i < data.length &&
        !(i + 2 < data.length && data[i] === data[i + 1] && data[i] === data[i + 2])
      )
        i++;
      append([i - start - 1, ...data.subarray(start, i)]);
    }
    if (block.length) blocks.push(Uint8Array.from(block));
    return blocks;
  }

  function decodeWireChunks(chunks, expected) {
    const data = new Uint8Array(expected);
    let offset = 0;
    for (const block of chunks) {
      for (let i = 0; i < block.length; ) {
        const control = block[i++];
        const repeated = control & 128;
        const count = repeated ? (control & 127) + 3 : control + 1;
        const size = repeated ? 1 : count;
        if (i + size > block.length || offset + count > expected) throw new RangeError('上游 RLE 長度錯誤');
        if (repeated) data.fill(block[i], offset, offset + count);
        else data.set(block.subarray(i, i + count), offset);
        i += size;
        offset += count;
      }
    }
    if (offset !== expected) throw new RangeError('上游 RLE 解壓長度不符');
    return data;
  }

  function encodeBmp(pixels, width, height) {
    const rowStride = Math.ceil((width * 3) / 4) * 4;
    const headerSize = 54;
    const data = new Uint8Array(headerSize + rowStride * height);
    const header = new DataView(data.buffer);
    header.setUint16(0, 0x4d42, true);
    header.setUint32(2, data.length, true);
    header.setUint32(10, headerSize, true);
    header.setUint32(14, 40, true);
    header.setInt32(18, width, true);
    header.setInt32(22, -height, true);
    header.setUint16(26, 1, true);
    header.setUint16(28, 24, true);
    header.setUint32(34, rowStride * height, true);
    for (let y = 0; y < height; y++) {
      const row = headerSize + y * rowStride;
      for (let x = 0; x < width; x++) {
        const color = pixels[y * width + x];
        const offset = row + x * 3;
        const white = color === WHITE ? 255 : 0;
        data[offset] = data[offset + 1] = white;
        data[offset + 2] = color === BLACK ? 0 : 255;
      }
    }
    return { data, rowStride };
  }

  function compile(planes, width, height) {
    const pixels = indicesFromPlanes(planes, width, height);
    const [black, red] = planes;
    const raw = concatenate(planes);
    const packed = packed2(pixels, width, height);
    const rle = encodePaletteRuns(pixels);
    const bmp = encodeBmp(pixels, width, height);
    const describe = (data, format, rowStride) => ({
      format,
      rowStride,
      bytes: data.length,
      crc32: hex32(crc32(data)),
    });
    const metadata = {
      schema: 1,
      width,
      height,
      origin: 'top-left',
      rowOrder: 'top-to-bottom',
      palette: ['#FFFFFF', '#000000', '#FF0000'],
      bitOrder: 'MSB-first',
      planeOrder: ['black', 'red'],
      polarity: 'active-low',
      redPrecedence: true,
      compression: { reference: 'packed2', ratio: packed.length / rle.length },
      files: {
        'screen.bin': describe(raw, 'B1+R1', stride(width)),
        'screen.black.bin': describe(black, 'B1', stride(width)),
        'screen.red.bin': describe(red, 'R1', stride(width)),
        'screen.bwr2.bin': describe(packed, 'BWR2 00=W 01=B 10=R', stride(width, 4)),
        'screen.bmp': describe(bmp.data, 'BMP 24-bit BGR, top-down', bmp.rowStride),
        'screen.rle': describe(rle, 'BWR palette runs: count byte then index byte', null),
      },
    };
    return { raw, black, red, packed, rle, bmp: bmp.data, metadata };
  }

  function cArray(black, red, width, height) {
    const array = (name, data) => {
      const rows = [];
      for (let i = 0; i < data.length; i += 16) {
        rows.push(
          '    ' +
            Array.from(data.subarray(i, i + 16), (b) => '0x' + b.toString(16).padStart(2, '0')).join(', ') +
            ',',
        );
      }
      return `static const uint8_t ${name}[${data.length}] = {\n${rows.join('\n')}\n};\n`;
    };
    return (
      `#ifndef STUDIO_SCREEN_ASSET_H\n#define STUDIO_SCREEN_ASSET_H\n#include <stdint.h>\n\n/* ${width}x${height}, stride ${stride(width)}, row-major MSB first. */\n#define SCREEN_WIDTH ${width}\n#define SCREEN_HEIGHT ${height}\n#define SCREEN_PLANE_STRIDE ${stride(width)}\n#define SCREEN_BWR_CRC32 UINT32_C(0x${hex32(crc32(black, red))})\n\n` +
      array('screen_black', black) +
      '\n' +
      array('screen_red', red) +
      '#endif\n'
    );
  }

  return Object.freeze({
    crc32,
    hex32,
    concatenate,
    imageIndices,
    planesFromIndices,
    indicesFromPlanes,
    encodePaletteRuns,
    decodePaletteRuns,
    encodeWireChunks,
    decodeWireChunks,
    compile,
    cArray,
  });
})();
if (typeof module !== 'undefined') module.exports = StudioBitmap;
