import type { Point } from "@jamlong/schema-types";
import {
  BufferGeometry,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  Mesh,
  MeshBasicMaterial,
} from "three/webgpu";
import { pairs } from "./geometry";

/** Coloured triangles that are drawn in one call. Heights are in metres. */
export class Batch {
  readonly mesh: Mesh<BufferGeometry, MeshBasicMaterial>;
  #positions: number[] = [];
  #colors: number[] = [];
  readonly #known = new Map<string, Color>();

  /** `opacity` below 1 lets what is underneath shine through. */
  constructor(order: number, onTop = false, opacity = 1) {
    const material = new MeshBasicMaterial({
      vertexColors: true,
      side: DoubleSide,
      depthTest: !onTop,
      depthWrite: !onTop && opacity === 1,
      ...{ transparent: opacity < 1, opacity },
    });
    this.mesh = new Mesh(new BufferGeometry(), material);
    this.mesh.renderOrder = order;
    this.mesh.frustumCulled = false;
  }

  /** Any convex outline. */
  polygon(points: Point[], z: number, color: string, light = 1) {
    const [first] = points;
    if (!first) return;
    for (const [a, b] of pairs(points.slice(1))) {
      this.#triangle([first, z], [a, z], [b, z], color, light);
    }
  }

  /** A line of a fixed width with round corners. */
  ribbon(points: Point[], width: number, z: number, color: string) {
    for (const [a, b] of pairs(points)) {
      const d = Math.hypot(b.x - a.x, b.y - a.y);
      if (d === 0) continue;
      const x = (((b.y - a.y) / d) * width) / 2;
      const y = (((b.x - a.x) / d) * width) / 2;
      this.polygon(
        [
          { x: a.x + x, y: a.y - y },
          { x: b.x + x, y: b.y - y },
          { x: b.x - x, y: b.y + y },
          { x: a.x - x, y: a.y + y },
        ],
        z,
        color,
      );
    }
    for (const p of points) this.disc(p, width / 2, z, color, 8);
  }

  dashes(
    points: Point[],
    width: number,
    z: number,
    color: string,
    dash: number,
  ) {
    for (const [a, b] of pairs(points)) {
      const d = Math.hypot(b.x - a.x, b.y - a.y);
      const count = Math.max(1, Math.round(d / dash / 2));
      const at = (t: number) => ({
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
      });
      for (let i = 0; i < count; i++) {
        this.ribbon(
          [at((i + 0.2) / count), at((i + 0.8) / count)],
          width,
          z,
          color,
        );
      }
    }
  }

  disc(p: Point, radius: number, z: number, color: string, sides = 20) {
    const points = Array.from({ length: sides }, (_, i) => {
      const a = (i * 2 * Math.PI) / sides;
      return { x: p.x + radius * Math.cos(a), y: p.y + radius * Math.sin(a) };
    });
    this.polygon(points, z, color);
  }

  /** A thick tile, with sides that are darker the more they face away. */
  prism(points: Point[], z: number, height: number, color: string) {
    const top = z + height;
    for (const [a, b] of pairs([...points, ...points.slice(0, 1)])) {
      const facing = (b.x - a.x) / (Math.hypot(b.x - a.x, b.y - a.y) || 1);
      const light = 0.76 - 0.14 * facing;
      this.#triangle([a, z], [b, z], [b, top], color, light);
      this.#triangle([a, z], [b, top], [a, top], color, light);
    }
    this.polygon(points, top, color);
  }

  /** Shows what was added since the last call. */
  finish() {
    this.mesh.geometry.dispose();
    this.mesh.visible = this.#positions.length > 0;
    this.mesh.geometry = this.build();
  }

  /** What was added since the last call, as a shape of its own. */
  build(): BufferGeometry {
    const geometry = new BufferGeometry();
    geometry.setAttribute(
      "position",
      new Float32BufferAttribute(this.#positions, 3),
    );
    geometry.setAttribute("color", new Float32BufferAttribute(this.#colors, 3));
    this.#positions = [];
    this.#colors = [];
    return geometry;
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }

  #triangle(
    a: [Point, number],
    b: [Point, number],
    c: [Point, number],
    color: string,
    light: number,
  ) {
    let known = this.#known.get(color);
    if (!known) {
      known = new Color(color);
      this.#known.set(color, known);
    }
    // On the floor y points to the front; in the scene it points away.
    for (const [p, z] of [a, b, c]) {
      this.#positions.push(p.x, -p.y, z);
      this.#colors.push(known.r * light, known.g * light, known.b * light);
    }
  }
}
