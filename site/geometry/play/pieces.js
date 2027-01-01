// Reads a public shape the same way in the tool, the build and the browser.
// A printed-in-place model keeps its links as separate pieces of one mesh. Their order is the order of
// their first triangle, so play data can name a piece by its number.
export function piecesOf(indices, count) {
  const parent = Int32Array.from({ length: count }, (_, i) => i);
  const root = (i) => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  for (let i = 0; i < indices.length; i += 3) {
    const a = root(indices[i]);
    parent[root(indices[i + 1])] = a;
    parent[root(indices[i + 2])] = a;
  }
  const number = new Map(),
    piece = new Int32Array(indices.length / 3);
  for (let i = 0; i < piece.length; i++) {
    const r = root(indices[i * 3]);
    if (!number.has(r)) number.set(r, number.size);
    piece[i] = number.get(r);
  }
  return { piece, count: number.size };
}

// Two blocks can be one piece of a mesh, joined inside a hinge. `splits` cut such a piece with a plane: what lies above
// gets the next free number. `point(i)` gives a corner in the play frame.
export function splitPieces({ piece, count }, indices, splits = [], point) {
  for (const { piece: n, axis, at } of splits) {
    for (let f = 0; f < piece.length; f++)
      if (piece[f] === n && (point(indices[f * 3])[axis] + point(indices[f * 3 + 1])[axis] + point(indices[f * 3 + 2])[axis]) / 3 > at) piece[f] = count;
    count++;
  }
  return { piece, count };
}

export const turn = (q, [x, y, z]) => {
  const tx = 2 * (q.y * z - q.z * y),
    ty = 2 * (q.z * x - q.x * z),
    tz = 2 * (q.x * y - q.y * x);
  return [x + q.w * tx + q.y * tz - q.z * ty, y + q.w * ty + q.z * tx - q.x * tz, z + q.w * tz + q.x * ty - q.y * tx];
};
export const mul = (a, b) => ({
  w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
  y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
  z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
});
export const about = (axis, angle) => {
  const s = Math.sin(angle / 2);
  return { x: axis[0] * s, y: axis[1] * s, z: axis[2] * s, w: Math.cos(angle / 2) };
};
export const back = (q) => ({ x: -q.x, y: -q.y, z: -q.z, w: q.w });
