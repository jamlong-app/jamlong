// Models as Jamlong saves them: one shape with a colour at each corner, in a
// plain .glb file that other programs open too. Imported files are rewritten to
// this, so a project holds no scripts, links or hidden pictures.

/** As in glTF: metres, `y` up, `z` to the front. */
export interface Shape {
  /** Three numbers for each corner. */
  positions: Float32Array;
  /** Four for each corner: linear red, green and blue up to 65535, and one more
   * that is always full. */
  colors: Uint16Array;
  /** Three corners for each triangle. */
  indices: Uint32Array;
}

export const trianglesOf = ({ indices }: Shape) => indices.length / 3;

const MAGIC = 0x46546c67;
const [JSON_CHUNK, BINARY_CHUNK] = [0x4e4f534a, 0x004e4942];
const MAKER = "Jamlong";
const [FLOAT, SHORT, INT] = [5126, 5123, 5125];

export function writeGlb({ positions, colors, indices }: Shape): Uint8Array {
  const count = positions.length / 3;
  const parts = [positions, colors, indices];
  let at = 0;
  const views = parts.map((part) => {
    const view = { buffer: 0, byteOffset: at, byteLength: part.byteLength };
    at += part.byteLength;
    return view;
  });
  const [min, max] = boundsOf(positions);
  const text = JSON.stringify({
    asset: { version: "2.0", generator: MAKER },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [
      { primitives: [{ attributes: { POSITION: 0, COLOR_0: 1 }, indices: 2 }] },
    ],
    accessors: [
      {
        ...{ bufferView: 0, componentType: FLOAT, count, type: "VEC3" },
        ...{ min, max },
      },
      {
        ...{ bufferView: 1, componentType: SHORT, count, type: "VEC4" },
        normalized: true,
      },
      {
        ...{ bufferView: 2, componentType: INT, type: "SCALAR" },
        count: indices.length,
      },
    ],
    bufferViews: views,
    buffers: [{ byteLength: at }],
  });
  const json = new TextEncoder().encode(
    text.padEnd(Math.ceil(text.length / 4) * 4),
  );
  const file = new Uint8Array(28 + json.length + at);
  const head = new DataView(file.buffer);
  [MAGIC, 2, file.length, json.length, JSON_CHUNK].forEach((value, i) => {
    head.setUint32(i * 4, value, true);
  });
  file.set(json, 20);
  head.setUint32(20 + json.length, at, true);
  head.setUint32(24 + json.length, BINARY_CHUNK, true);
  parts.forEach((part, i) => {
    const bytes = new Uint8Array(part.buffer, part.byteOffset, part.byteLength);
    file.set(bytes, 28 + json.length + (views[i]?.byteOffset ?? 0));
  });
  return file;
}

/** Null if Jamlong did not write the file, or if it is damaged. */
export function readGlb(file: Uint8Array): Shape | null {
  try {
    const head = new DataView(file.buffer, file.byteOffset, file.byteLength);
    const long = head.getUint32(12, true);
    const json = JSON.parse(
      new TextDecoder().decode(file.subarray(20, 20 + long)),
    );
    if (head.getUint32(0, true) !== MAGIC) return null;
    if (json.asset.generator !== MAKER) return null;
    const count: number = json.accessors[0].count;
    const corners: number = json.accessors[2].count;
    const start = 28 + long;
    const size = count * 20 + corners * 4;
    if (file.length !== start + size || corners % 3 !== 0) return null;
    // A copy begins at 0, where every kind of number can be read.
    const { buffer } = file.slice(start);
    const shape = {
      positions: new Float32Array(buffer, 0, count * 3),
      colors: new Uint16Array(buffer, count * 12, count * 4),
      indices: new Uint32Array(buffer, count * 20, corners),
    };
    const isGood =
      shape.indices.every((it) => it < count) &&
      shape.positions.every(Number.isFinite);
    return isGood ? shape : null;
  } catch {
    return null;
  }
}

/** The lowest and the highest corner. */
export function boundsOf(positions: Float32Array) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  positions.forEach((value, i) => {
    min[i % 3] = Math.min(min[i % 3] as number, value);
    max[i % 3] = Math.max(max[i % 3] as number, value);
  });
  return [min, max] as const;
}
