// One shape that is drawn many times, and a line that somebody moves along.
import type { Point } from "@jamlong/schema-types";
import {
  type BufferGeometry,
  Color,
  DoubleSide,
  DynamicDrawUsage,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  MeshBasicMaterial,
} from "three/webgpu";
import { Batch } from "./batch";
import { pairs } from "./geometry";

/** One shape, drawn many times in a single call. */
export class Swarm {
  readonly group = new Group();
  #mesh: InstancedMesh;
  #count = 0;
  readonly #geometry: BufferGeometry;
  readonly #material = new MeshBasicMaterial({
    vertexColors: true,
    side: DoubleSide,
  });
  readonly #known = new Map<string, Color>();

  constructor(shape: BufferGeometry | ((batch: Batch) => void)) {
    if (typeof shape === "function") {
      const batch = new Batch(0);
      shape(batch);
      this.#geometry = batch.build();
      batch.dispose();
    } else this.#geometry = shape;
    this.#mesh = this.#make(256);
  }

  #make(capacity: number) {
    const mesh = new InstancedMesh(this.#geometry, this.#material, capacity);
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    const colors = new Float32Array(capacity * 3);
    mesh.instanceColor = new InstancedBufferAttribute(colors, 3);
    mesh.instanceColor.setUsage(DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.renderOrder = 1;
    this.group.add(mesh);
    return mesh;
  }

  /**
   * `dx` and `dy` are the direction in which it points on the floor, and `tall`
   * how many times higher it is.
   */
  add(
    x: number,
    y: number,
    z: number,
    color: string,
    dx = 1,
    dy = 0,
    tall = 1,
  ) {
    if (this.#count === this.#mesh.instanceMatrix.count) this.#grow();
    const i = this.#count++;
    const m = this.#mesh.instanceMatrix.array;
    const at = i * 16;
    // On the floor y points to the front; in the scene it points away.
    m[at] = dx;
    m[at + 1] = -dy;
    m[at + 4] = dy;
    m[at + 5] = dx;
    m[at + 10] = tall;
    m[at + 12] = x;
    m[at + 13] = -y;
    m[at + 14] = z;
    m[at + 15] = 1;
    let known = this.#known.get(color);
    if (!known) {
      known = new Color(color);
      this.#known.set(color, known);
    }
    this.#mesh.instanceColor?.setXYZ(i, known.r, known.g, known.b);
  }

  #grow() {
    const old = this.#mesh;
    this.#mesh = this.#make(old.instanceMatrix.count * 4);
    this.#mesh.instanceMatrix.array.set(old.instanceMatrix.array);
    this.#mesh.instanceColor?.array.set(old.instanceColor?.array ?? []);
    this.group.remove(old);
    old.dispose();
  }

  /** Shows what was added since the last call. */
  finish() {
    const mesh = this.#mesh;
    mesh.count = this.#count;
    mesh.visible = this.#count > 0;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    this.#count = 0;
  }

  dispose() {
    this.#mesh.dispose();
    this.#geometry.dispose();
    this.#material.dispose();
  }
}

export const box = (
  x: number,
  y: number,
  width: number,
  length: number,
): Point[] => [
  { x: x - width / 2, y: y - length / 2 },
  { x: x + width / 2, y: y - length / 2 },
  { x: x + width / 2, y: y + length / 2 },
  { x: x - width / 2, y: y + length / 2 },
];

/** A line that is quick to look up. */
export class Path {
  readonly #points: Point[];
  readonly #ends: number[] = [];
  /** In metres. */
  readonly length: number;
  // The last place that was asked for.
  x = 0;
  y = 0;
  dx = 1;
  dy = 0;
  /** The piece of the way where that is, counted from 0. */
  piece = 0;

  /** `room` is what each order takes up on a conveyor, or null elsewhere. */
  constructor(
    points: Point[],
    readonly room: number | null = null,
  ) {
    this.#points = points;
    let sum = 0;
    for (const [a, b] of pairs(points)) {
      sum += Math.hypot(b.x - a.x, b.y - a.y);
      this.#ends.push(sum);
    }
    this.length = sum;
  }

  /** `inset` metres at both ends stay free. */
  find(share: number, inset = 0) {
    const room = Math.max(0, this.length - 2 * inset);
    this.findAt(inset + Math.max(0, Math.min(1, share)) * room);
  }

  /** The place so many metres from its beginning. */
  findAt(at: number) {
    let i = 0;
    while (i < this.#ends.length - 1 && (this.#ends[i] ?? 0) < at) i++;
    const [a, b] = [this.#points[i], this.#points[i + 1]];
    if (!a || !b) return;
    this.piece = i;
    const start = i > 0 ? (this.#ends[i - 1] ?? 0) : 0;
    const long = (this.#ends[i] ?? 0) - start || 1;
    this.dx = (b.x - a.x) / long;
    this.dy = (b.y - a.y) / long;
    this.x = a.x + this.dx * (at - start);
    this.y = a.y + this.dy * (at - start);
    if (this.dx === 0 && this.dy === 0) this.dx = 1;
  }
}
