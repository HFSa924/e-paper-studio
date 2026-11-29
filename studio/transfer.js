'use strict';

const StudioTransfer = (() => {
  const bitmap = typeof module !== 'undefined' ? require('./bitmap.js') : StudioBitmap;

  function packets(planes, {reported, requested, modern, rle}) {
    const limit = Math.max(20, Math.min(244, reported, requested));
    const output = [];
    let encodedBytes = 0, compressed = false;
    planes.forEach((plane, layer) => {
      const size = limit - 2;
      const candidate = modern && rle ? bitmap.encodeWireChunks(plane, size) : [];
      let useRle = candidate.length && candidate.reduce((bytes, block) => bytes + block.length, 0) < plane.length;
      const chunks = useRle ? candidate : [];
      if (!useRle) for (let offset = 0; offset < plane.length; offset += size) {
        chunks.push(plane.subarray(offset, offset + size));
      }
      const reconstructed = useRle ? bitmap.decodeWireChunks(chunks, plane.length) : bitmap.concatenate(chunks);
      if (reconstructed.length !== plane.length || bitmap.crc32(reconstructed) !== bitmap.crc32(plane)) {
        throw Error('傳輸資料的本機完整性檢查失敗');
      }
      chunks.forEach((block, i) => {
        const flags = modern ? layer | (i === 0 ? 2 : 0) | (useRle ? 4 : 0) :
          (layer === 0 ? 0x0f : 0) | (i === 0 ? 0 : 0xf0);
        const packet = new Uint8Array(block.length + 2);
        packet.set([0x30, flags]);
        packet.set(block, 2);
        output.push({packet, endsPlane:i === chunks.length - 1});
        encodedBytes += block.length;
      });
      compressed ||= !!useRle;
    });
    return {limit, output, compressed, encodedBytes, crc:bitmap.crc32(...planes)};
  }

  // In batched mode the Nth write and the last write of each plane request an ATT response.
  async function send(plan, {ackEvery = 1, write, progress, connected}) {
    let count = 0, responses = 0, sinceResponse = 0, bytes = 0;
    for (const {packet, endsPlane} of plan.output) {
      if (!connected()) throw Error('連線已中斷。請重新開始完整傳輸');
      sinceResponse++;
      const response = sinceResponse >= ackEvery || endsPlane;
      await write(packet, response);
      count++;
      bytes += packet.length;
      if (response) { responses++; sinceResponse = 0; }
      progress({count, responses, bytes, total:plan.output.length});
    }
    return {count, responses, bytes};
  }

  return Object.freeze({packets, send});
})();
if (typeof module !== 'undefined') module.exports = StudioTransfer;
