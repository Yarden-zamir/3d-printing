// PLV1 holds normalized positions and triangle indices only. The build checks the
// compressed bytes against the reviewed manifest before calling this decoder.
export function decodePart(data, decoder) {
  const header = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const count = header.getUint32(4, true),
    size = header.getUint32(8, true);
  const split = 16 + header.getUint32(12, true);
  if (
    header.getUint32(0) !== 0x504c5631 ||
    !count ||
    count > 250000 ||
    !size ||
    size > 1500000 ||
    size % 3 ||
    split <= 16 ||
    split >= data.length
  )
    throw Error('Invalid preview header');
  const positions = new Float32Array(count * 3),
    indices = new Uint32Array(size);
  decoder.decodeVertexBuffer(new Uint8Array(positions.buffer), count, 12, data.subarray(16, split));
  decoder.decodeIndexBuffer(new Uint8Array(indices.buffer), size, 4, data.subarray(split));
  for (const p of positions) if (!(Math.abs(p) <= 0.501)) throw Error('Invalid preview position');
  for (const i of indices) if (i >= count) throw Error('Invalid preview index');
  return { positions, indices };
}
