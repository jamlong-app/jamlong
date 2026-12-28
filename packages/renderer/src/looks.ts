// Models and pictures that stand on the floor in place of the standard tiles.
import type { Point } from "@jamlong/schema-types";
import {
  BufferGeometry,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  SRGBColorSpace,
  TextureLoader,
} from "three/webgpu";
import { Batch } from "./batch";
import type { FloorBlock, FloorLook } from "./floor";
import { modelArea } from "./geometry";
import { boundsOf, readGlb, type Shape } from "./glb";
import { OWN, starterModels } from "./models";
import { groupColors } from "./symbols";

/** A shape around the origin that stands on the floor. */
export interface Model {
  geometry: BufferGeometry;
  width: number;
  length: number;
  height: number;
  repeats: boolean;
  /** Its size is right, so it never gets larger than it is. */
  isReal: boolean;
  /** Where a load lies on it: how far to the front of its middle, and up. */
  carries: [number, number];
}

/** Turned off. */
const DIM = new Color(0.45, 0.45, 0.45);
const FULL = new Color(1, 1, 1);

export class Looks {
  readonly group = new Group();
  readonly #material = new MeshBasicMaterial({
    vertexColors: true,
    side: DoubleSide,
  });
  readonly #models = new Map<string, Model | null>();
  readonly #pictures = new Map<string, MeshBasicMaterial>();
  readonly #plane = new PlaneGeometry(1, 1);
  readonly #onLoad: () => void;

  constructor(onLoad: () => void) {
    this.#onLoad = onLoad;
  }

  /** Draws what has a look, and says which ones it could not draw. */
  show(blocks: FloorBlock[]): Set<string> {
    this.#empty();
    const failed = new Set<string>();
    const places = new Map<string, { at: Matrix4; color: Color }[]>();
    const used = new Set<string>();
    for (const block of blocks) {
      const { look } = block;
      if (!look) continue;
      if (look.is === "picture") {
        used.add(look.url);
        this.#drawPicture(block, look);
        continue;
      }
      const color = block.color ?? groupColors[block.spec.group];
      const key = look.is === "supplied" ? `${look.name} ${color}` : look.url;
      used.add(key);
      if (!this.#models.has(key)) {
        const model =
          look.is === "supplied"
            ? supplied(look.name, color)
            : imported(look.url);
        this.#models.set(key, model);
      }
      const model = this.#models.get(key);
      if (!model) {
        failed.add(block.id);
        continue;
      }
      const all = places.get(key) ?? [];
      places.set(key, all);
      for (const at of placesOf(block, look.turn, model)) {
        all.push({ at, color: block.off ? DIM : FULL });
      }
    }
    for (const [key, all] of places) {
      const model = this.#models.get(key);
      if (!model) continue;
      const mesh = new InstancedMesh(
        model.geometry,
        this.#material,
        all.length,
      );
      all.forEach(({ at, color }, i) => {
        mesh.setMatrixAt(i, at);
        mesh.setColorAt(i, color);
      });
      mesh.frustumCulled = false;
      mesh.renderOrder = 1;
      this.group.add(mesh);
    }
    for (const [key, model] of this.#models) {
      if (used.has(key)) continue;
      model?.geometry.dispose();
      this.#models.delete(key);
    }
    for (const [url, material] of this.#pictures) {
      if (used.has(url)) continue;
      material.map?.dispose();
      material.dispose();
      this.#pictures.delete(url);
    }
    return failed;
  }

  /** It lies flat, as large as it fits, and keeps its shape. */
  #drawPicture(block: FloorBlock, { url, turn }: FloorLook & { url: string }) {
    let material = this.#pictures.get(url);
    if (!material) {
      const made = new MeshBasicMaterial({ transparent: true, visible: false });
      new TextureLoader().load(url, (texture) => {
        texture.colorSpace = SRGBColorSpace;
        texture.anisotropy = 4;
        made.map = texture;
        made.visible = true;
        made.needsUpdate = true;
        for (const fit of this.#waiting.get(url) ?? []) fit();
        this.#waiting.delete(url);
        this.#onLoad();
      });
      this.#pictures.set(url, made);
      material = made;
    }
    const mesh = new Mesh(this.#plane, material);
    mesh.renderOrder = 1;
    const { x, y, width, length } = modelArea(block);
    const fit = () => {
      const image = material.map?.image as HTMLImageElement | undefined;
      if (!image) return;
      const isAcross = turn % 180 !== 0;
      const [w, l] = isAcross
        ? [image.height, image.width]
        : [image.width, image.height];
      const size = Math.min(width / w, length / l);
      mesh.scale.set(image.width * size, image.height * size, 1);
    };
    mesh.position.set(x + width / 2, -(y + length / 2), block.height + 0.02);
    mesh.rotation.z = (-turn * Math.PI) / 180;
    this.group.add(mesh);
    if (material.map) fit();
    else this.#waiting.set(url, [...(this.#waiting.get(url) ?? []), fit]);
  }
  readonly #waiting = new Map<string, (() => void)[]>();

  #empty() {
    this.#waiting.clear();
    for (const it of this.group.children) {
      if (it instanceof InstancedMesh) it.dispose();
    }
    this.group.clear();
  }

  dispose() {
    this.show([]);
    this.#plane.dispose();
    this.#material.dispose();
  }
}

/** Where copies of a model stand in the area of an object. */
function placesOf(block: FloorBlock, turn: number, model: Model): Matrix4[] {
  const area = modelArea(block);
  const isAcross = turn % 180 !== 0;
  const [wide, long] = isAcross
    ? [area.length, area.width]
    : [area.width, area.length];
  const fits = Math.min(wide / model.width, long / model.length);
  const size = model.isReal ? Math.min(1, fits) : fits;
  const each = model.width * size;
  const count = model.repeats ? Math.max(1, Math.floor(wide / each + 1e-6)) : 1;
  const up = block.tall === null ? size : block.tall / model.height;
  const angle = (-turn * Math.PI) / 180;
  const middle: Point = {
    x: area.x + area.width / 2,
    y: area.y + area.length / 2,
  };
  return Array.from({ length: count }, (_, i) => {
    const along = (i - (count - 1) / 2) * each;
    return new Matrix4()
      .makeRotationZ(angle)
      .scale({ x: size, y: size, z: up } as never)
      .setPosition(
        middle.x + along * Math.cos(angle),
        -middle.y + along * Math.sin(angle),
        0,
      );
  });
}

export function supplied(name: string, own: string): Model | null {
  const model = Object.hasOwn(starterModels, name) && starterModels[name];
  if (!model) return null;
  const { width, length, repeats = false, parts, carries } = model;
  const batch = new Batch(0);
  let height = 0;
  for (const [x, y, z, w, l, h, color] of parts) {
    const [left, back] = [x - width / 2, y - length / 2];
    const outline = [
      { x: left, y: back },
      { x: left + w, y: back },
      { x: left + w, y: back + l },
      { x: left, y: back + l },
    ];
    batch.prism(outline, z, h, color === OWN ? own : color);
    height = Math.max(height, z + h);
  }
  const geometry = batch.build();
  batch.dispose();
  return {
    ...{ geometry, width, length, height, repeats, isReal: true },
    carries: carries ?? [0, height],
  };
}

export function imported(url: string): Model | null {
  const text = atob(url.split(",")[1] ?? "");
  const shape = readGlb(Uint8Array.from(text, (it) => it.charCodeAt(0)));
  return shape && lit(shape);
}

/** Each triangle gets its light here, as the tiles do, so the floor needs none. */
function lit({ positions, colors, indices }: Shape): Model {
  const [min, max] = boundsOf(positions);
  const at = (axis: 0 | 1 | 2) => (min[axis] ?? 0) / 2 + (max[axis] ?? 0) / 2;
  const [midX, midZ, low] = [at(0), at(2), min[1] ?? 0];
  const places = new Float32Array(indices.length * 3);
  const shades = new Float32Array(indices.length * 3);
  for (let i = 0; i < indices.length; i += 3) {
    const p = [0, 1, 2].map((k) => {
      const c = (indices[i + k] ?? 0) * 3;
      // From glTF, where y is up and z comes to the front.
      return [
        (positions[c] ?? 0) - midX,
        midZ - (positions[c + 2] ?? 0),
        (positions[c + 1] ?? 0) - low,
      ] as const;
    });
    const [a, b, c] = p as [(typeof p)[0], (typeof p)[0], (typeof p)[0]];
    const [ux, uy, uz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const [vx, vy, vz] = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const [nx, ny, nz] = [
      uy * vz - uz * vy,
      uz * vx - ux * vz,
      ux * vy - uy * vx,
    ];
    const long = Math.hypot(nx, ny, nz) || 1;
    const light = 0.76 + (0.24 * nz - 0.14 * ny) / long;
    p.forEach((it, k) => {
      places.set(it, (i + k) * 3);
      const c = (indices[i + k] ?? 0) * 4;
      for (let part = 0; part < 3; part++) {
        shades[(i + k) * 3 + part] = ((colors[c + part] ?? 0) / 65535) * light;
      }
    });
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(places, 3));
  geometry.setAttribute("color", new Float32BufferAttribute(shades, 3));
  const size = (axis: 0 | 1 | 2) =>
    Math.max(1e-3, (max[axis] ?? 0) - (min[axis] ?? 0));
  return {
    ...{ geometry, repeats: false, isReal: false },
    ...{ width: size(0), length: size(2), height: size(1) },
    carries: [0, size(1)],
  };
}
