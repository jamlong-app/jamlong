// Reads a .glb file and makes it simple enough to draw many times. It runs in a
// worker, so that a large file does not stop the studio.
import { MeshoptDecoder } from "meshoptimizer/decoder";
import { MeshoptSimplifier } from "meshoptimizer/simplifier";
import {
  Color,
  InstancedMesh,
  LoadingManager,
  Matrix4,
  Mesh,
  type MeshStandardMaterial,
  SRGBColorSpace,
  type Texture,
  Vector2,
  Vector3,
} from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { readGlb, type Shape, trianglesOf, writeGlb } from "./glb";
import type { ImportAnswer, ImportRequest } from "./importer";

/** Much more than any object needs, so that a mistake does not fill the memory. */
const MOST = 3_000_000;

self.onmessage = async ({ data }: MessageEvent<ImportRequest>) => {
  let answer: ImportAnswer;
  try {
    const shape =
      readGlb(new Uint8Array(data.file)) ?? (await flatten(data.file));
    const simple = await simplify(shape, data.most);
    answer = {
      file: writeGlb(simple),
      ...{ triangles: trianglesOf(simple), before: trianglesOf(shape) },
    };
  } catch (error) {
    const reason = error instanceof Error ? error.message : `${error}`;
    answer = {
      error: /draco/i.test(reason)
        ? "packed"
        : reason === "large"
          ? "large"
          : "wrong",
    };
  }
  self.postMessage(answer);
};

/** All meshes of a file as one shape, with textures as colours. */
async function flatten(file: ArrayBuffer): Promise<Shape> {
  const manager = new LoadingManager();
  // A model never loads anything from the network.
  manager.setURLModifier((url) =>
    /^(blob|data):/.test(url) ? url : "data:,blocked",
  );
  const loader = new GLTFLoader(manager);
  loader.setMeshoptDecoder(MeshoptDecoder);
  const { scene } = await loader.parseAsync(file, "");
  scene.updateMatrixWorld(true);
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  /** Corners with the same place and colour are one. */
  const known = new Map<string, number>();
  const corner = (p: Vector3, color: Color) => {
    const parts = [color.r, color.g, color.b].map((it) =>
      Math.round(Math.min(1, Math.max(0, it)) * 65535),
    );
    const key = [p.x, p.y, p.z, ...parts.map((it) => it >> 8)].join();
    const found = known.get(key);
    if (found !== undefined) return found;
    const index = known.size;
    known.set(key, index);
    positions.push(p.x, p.y, p.z);
    colors.push(...parts, 65535);
    return index;
  };
  const pixels = new Map<Texture, ReturnType<typeof readerOf>>();
  const places = [new Vector3(), new Vector3(), new Vector3()] as const;
  const spots = [new Vector2(), new Vector2(), new Vector2()] as const;
  const moved = new Vector3();
  const colour = new Color();
  const tint = new Color();

  scene.traverse((it) => {
    if (!(it instanceof Mesh)) return;
    const material = it.material as MeshStandardMaterial;
    if (material.transparent && material.opacity < 0.1) return;
    const { index, attributes } = it.geometry;
    const count = (index ?? attributes.position)?.count ?? 0;
    if (indices.length + count > MOST * 3) throw new Error("large");
    const { map } = material;
    if (map && !pixels.has(map)) pixels.set(map, readerOf(map));
    const pixel = map && pixels.get(map);
    const uv = attributes[map?.channel ? `uv${map.channel}` : "uv"];
    const base = material.color ?? tint.set("#ffffff");
    const glow =
      base.r + base.g + base.b === 0 && material.emissive
        ? material.emissive
        : base;
    const wheres =
      it instanceof InstancedMesh
        ? Array.from({ length: it.count }, (_, i) => {
            const own = new Matrix4();
            it.getMatrixAt(i, own);
            return own.premultiply(it.matrixWorld);
          })
        : [it.matrixWorld];
    for (const where of wheres) {
      const isMirrored = where.determinant() < 0;
      for (let i = 0; i + 2 < count; i += 3) {
        const ids = [0, 1, 2].map((k) => index?.getX(i + k) ?? i + k);
        ids.forEach((id, k) => {
          // Also in the pose of a skeleton.
          it.getVertexPosition(id, places[k as 0]).applyMatrix4(where);
          if (uv) spots[k as 0].fromBufferAttribute(uv, id);
        });
        const [a, b, c] = places;
        if (a.equals(b) || b.equals(c) || a.equals(c)) continue;
        const [middleU, middleV] = [
          (spots[0].x + spots[1].x + spots[2].x) / 3,
          (spots[0].y + spots[1].y + spots[2].y) / 3,
        ];
        const at = ids.map((id, k) => {
          colour.copy(glow);
          if (attributes.color) {
            colour.multiply(tint.fromBufferAttribute(attributes.color, id));
          }
          if (pixel && uv) {
            // A little inside the triangle, so that the next colour on the
            // picture does not show at its edge.
            const { x, y } = spots[k as 0];
            pixel(x + (middleU - x) * 0.2, y + (middleV - y) * 0.2, tint);
            colour.multiply(tint);
          }
          return corner(moved.copy(places[k as 0]), colour);
        });
        if (isMirrored) at.reverse();
        indices.push(...at);
      }
    }
  });
  if (indices.length === 0) throw new Error("empty");
  const shape = {
    positions: new Float32Array(positions),
    colors: new Uint16Array(colors),
    indices: new Uint32Array(indices),
  };
  if (!shape.positions.every(Number.isFinite)) throw new Error("wrong");
  return shape;
}

/** Reads single pixels of a picture. */
function readerOf(texture: Texture) {
  const image = texture.image as ImageBitmap | undefined;
  if (!image?.width) return null;
  // Colours need no more than this.
  const size = Math.min(1, 1024 / Math.max(image.width, image.height));
  const width = Math.max(1, Math.round(image.width * size));
  const height = Math.max(1, Math.round(image.height * size));
  const pen = new OffscreenCanvas(width, height).getContext("2d");
  if (!pen) return null;
  pen.drawImage(image, 0, 0, width, height);
  const { data } = pen.getImageData(0, 0, width, height);
  const at = new Vector2();
  return (u: number, v: number, into: Color) => {
    texture.transformUv(at.set(u, v));
    const x = Math.min(width - 1, Math.floor(at.x * width));
    const y = Math.min(height - 1, Math.floor(at.y * height));
    const i = (y * width + x) * 4;
    const [r = 0, g = 0, b = 0] = data.subarray(i, i + 3);
    into.setRGB(r / 255, g / 255, b / 255, SRGBColorSpace);
  };
}

/** The same shape with at most so many triangles, or a few more. */
async function simplify(shape: Shape, most: number): Promise<Shape> {
  const { positions, colors, indices } = shape;
  if (trianglesOf(shape) <= most) return shape;
  await MeshoptSimplifier.ready;
  const count = positions.length / 3;
  const looks = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    for (let k = 0; k < 3; k++) {
      looks[i * 3 + k] = Math.sqrt((colors[i * 4 + k] ?? 0) / 65535);
    }
  }
  const [fine] = MeshoptSimplifier.simplifyWithAttributes(
    ...([indices, positions, 3, looks, 3] as const),
    [0.3, 0.3, 0.3],
    ...([null, most * 3, 1] as const),
    ["Permissive", "Prune"],
  );
  // Models of many loose parts need the rougher way.
  const [found] =
    fine.length <= most * 3 * 1.2
      ? [fine]
      : MeshoptSimplifier.simplifySloppy(
          ...([fine, positions, 3, null, most * 3, 1] as const),
        );
  const kept = found.length > 0 ? found : fine;
  const [remap, unique] = MeshoptSimplifier.compactMesh(kept);
  const next = {
    positions: new Float32Array(unique * 3),
    colors: new Uint16Array(unique * 4),
    indices: kept,
  };
  remap.forEach((to, from) => {
    if (to >= unique) return;
    next.positions.set(positions.subarray(from * 3, from * 3 + 3), to * 3);
    next.colors.set(colors.subarray(from * 4, from * 4 + 4), to * 4);
  });
  return next;
}
