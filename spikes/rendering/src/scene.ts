// The test floor: entities on paths, and optionally tiles, lanes and labels.
import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  type Camera,
  CylinderGeometry,
  DirectionalLight,
  DynamicDrawUsage,
  HemisphereLight,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  OrthographicCamera,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  TorusGeometry,
  Vector3,
} from "three";
import { loop, Motion, type Path, type Pose, poseAt, random } from "./motion";
import { height, width } from "./options";

export const entityCount = 10_000;
const columns = 20;
const rows = 15;
const cellX = 7;
const cellZ = 5;
const floorX = columns * cellX;
const floorZ = rows * cellZ;

export type View = "plan" | "3d";

export interface Load {
  name: string;
  /** Triangles per entity: 12 is a box, the "far" detail level; 300 is "mid". */
  triangles: 12 | 300;
  /** Tiles, lanes and HTML labels. */
  floor: boolean;
  /** Turns the camera, so every label moves in every frame. */
  turning: boolean;
}

export interface World {
  scene: Scene;
  camera: Camera;
  /** Moves everything to a time in seconds. */
  update(time: number): void;
  drawnTriangles: number;
  /** Milliseconds spent on segments and matrices so far. */
  motionTime: number;
  dispose(): void;
}

function makePaths(): Path[] {
  const next = random(3);
  return Array.from({ length: 80 }, () => {
    const w = 2 + Math.floor(next() * 5);
    const d = 2 + Math.floor(next() * 4);
    const x = Math.floor(next() * (columns - w));
    const z = Math.floor(next() * (rows - d));
    // Each loop sits a little off the grid lines, as parallel lanes do.
    const shift = (next() - 0.5) * 1.6;
    return loop(
      x * cellX - floorX / 2 + shift,
      z * cellZ - floorZ / 2 + shift,
      w * cellX,
      d * cellZ,
      1,
    );
  });
}

/** A flat ribbon along every path, as one mesh. */
function laneGeometry(paths: Path[]) {
  const positions: number[] = [];
  const normals: number[] = [];
  const index: number[] = [];
  const pose: Pose = { x: 0, z: 0, cos: 1, sin: 0 };
  for (const path of paths) {
    const steps = Math.ceil(path.length / 0.5);
    const base = positions.length / 3;
    for (let i = 0; i <= steps; i++) {
      poseAt(path, (path.length * (i % steps)) / steps, pose);
      const nx = -pose.sin * 0.12;
      const nz = pose.cos * 0.12;
      positions.push(pose.x + nx, 0.02, pose.z + nz);
      positions.push(pose.x - nx, 0.02, pose.z - nz);
      normals.push(0, 1, 0, 0, 1, 0);
      if (i === steps) continue;
      const v = base + i * 2;
      index.push(v, v + 2, v + 1, v + 1, v + 2, v + 3);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    "position",
    new BufferAttribute(new Float32Array(positions), 3),
  );
  geometry.setAttribute(
    "normal",
    new BufferAttribute(new Float32Array(normals), 3),
  );
  geometry.setIndex(index);
  return geometry;
}

const triangles = (geometry: BufferGeometry) =>
  (geometry.index?.count ?? geometry.getAttribute("position").count) / 3;

export function makeWorld(view: View, load: Load, stage: HTMLElement): World {
  const scene = new Scene();
  const flat = view === "plan";
  const material = (color: number) =>
    flat
      ? new MeshBasicMaterial({ color })
      : new MeshLambertMaterial({ color });
  if (!flat) {
    const sun = new DirectionalLight(0xffffff, 2);
    sun.position.set(30, 60, 20);
    scene.add(new HemisphereLight(0xffffff, 0x99a0a8, 2), sun);
  }

  const ground = new Mesh(
    new PlaneGeometry(floorX + 10, floorZ + 10).rotateX(-Math.PI / 2),
    material(0xd9dce0),
  );
  scene.add(ground);

  const paths = makePaths();
  const motion = new Motion(entityCount, paths);
  // The check in main.ts looks for this colour.
  const parts = load.triangles === 12 ? 1 : 5;
  const entities = new InstancedMesh(
    new BoxGeometry(0.6, 0.4, 0.4, parts, parts, parts),
    material(0xff00ff),
    entityCount,
  );
  entities.instanceMatrix.setUsage(DynamicDrawUsage);
  // Otherwise Three.js computes a bounding sphere over all instances.
  entities.frustumCulled = false;
  scene.add(entities);

  const anchors: Vector3[] = [];
  if (load.floor) addFloor();

  function addFloor() {
    scene.add(new Mesh(laneGeometry(paths), material(0xf2b705)));
    // Six group shapes and thirty symbols, as in the default models of UX.md.
    const shapes = [
      new BoxGeometry(2.6, 0.2, 1.8),
      new CylinderGeometry(1.2, 1.2, 0.2, 4),
      new CylinderGeometry(1.2, 1.2, 0.2, 6),
      new CylinderGeometry(1.2, 1.2, 0.2, 32),
      new BoxGeometry(2.2, 0.2, 1.2),
      new CylinderGeometry(1.2, 1.2, 0.2, 5),
    ];
    const colours = [
      0x2f6db5, 0x7b52ab, 0x2a8c82, 0x56606b, 0xa8552f, 0x4f7a3a,
    ];
    const count = columns * rows;
    const place = new Matrix4();
    const position = (i: number) =>
      new Vector3(
        ((i % columns) + 0.5) * cellX - floorX / 2,
        0.1,
        (Math.floor(i / columns) + 0.5) * cellZ - floorZ / 2,
      );
    shapes.forEach((shape, s) => {
      const tiles = new InstancedMesh(
        shape,
        material(colours[s] as number),
        count / shapes.length,
      );
      for (let i = 0; i < tiles.count; i++) {
        tiles.setMatrixAt(
          i,
          place.setPosition(position(i * shapes.length + s)),
        );
      }
      scene.add(tiles);
    });
    const white = material(0xffffff);
    for (let k = 0; k < 30; k++) {
      const symbol = new TorusGeometry(0.3 + k * 0.01, 0.08, 6, 3 + k);
      const symbols = new InstancedMesh(
        symbol.rotateX(-Math.PI / 2),
        white,
        count / 30,
      );
      for (let i = 0; i < symbols.count; i++) {
        const at = position(i * 30 + k);
        symbols.setMatrixAt(i, place.setPosition(at.x, 0.25, at.z));
      }
      scene.add(symbols);
    }
    for (let i = 0; i < count; i++) {
      const at = position(i);
      anchors.push(new Vector3(at.x, 0, at.z + 1.1));
    }
  }

  const aspect = width / height;
  const half = Math.max(floorZ + 6, (floorX + 6) / aspect) / 2;
  const camera = flat
    ? new OrthographicCamera(-half * aspect, half * aspect, half, -half, 1, 200)
    : new PerspectiveCamera(35, aspect, 1, 500);

  function aim(angle: number) {
    if (flat) {
      camera.up.set(Math.sin(angle), 0, -Math.cos(angle));
      camera.position.set(0, 100, 0);
    } else {
      const reach = 120;
      camera.position.set(
        Math.sin(angle) * reach,
        110,
        Math.cos(angle) * reach,
      );
    }
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
  }
  aim(0);

  const layer = document.createElement("div");
  layer.className = "labels";
  stage.append(layer);
  const labels = anchors.map((_, i) => {
    const label = document.createElement("div");
    label.className = "label";
    label.append(`Object ${i + 1}: `, "0");
    layer.append(label);
    return label;
  });
  const point = new Vector3();
  function placeLabels() {
    anchors.forEach((anchor, i) => {
      point.copy(anchor).project(camera);
      const x = ((point.x + 1) * width) / 2;
      const y = ((1 - point.y) * height) / 2;
      (labels[i] as HTMLElement).style.transform =
        `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translateX(-50%)`;
    });
  }
  placeLabels();

  let counted = -1;
  let drawnTriangles = 0;
  scene.traverse((object) => {
    if (object instanceof InstancedMesh) {
      drawnTriangles += triangles(object.geometry) * object.count;
    } else if (object instanceof Mesh) {
      drawnTriangles += triangles(object.geometry);
    }
  });

  const world: World = {
    scene,
    camera,
    drawnTriangles,
    motionTime: 0,
    update(time) {
      const began = performance.now();
      const matrices = entities.instanceMatrix;
      motion.write(time, 0.25, matrices.array as Float32Array);
      matrices.needsUpdate = true;
      world.motionTime += performance.now() - began;
      if (load.turning) {
        aim(time * 0.2);
        placeLabels();
      }
      const tick = Math.floor(time * 10);
      if (labels.length > 0 && tick !== counted) {
        counted = tick;
        labels.forEach((label, i) => {
          (label.lastChild as Text).data = `${(tick * (i + 7)) % 1000}`;
        });
      }
      // Forces layout here, so its cost counts as main-thread work.
      if (labels.length > 0) void layer.lastElementChild?.clientWidth;
    },
    dispose() {
      layer.remove();
      scene.traverse((object) => {
        if (!(object instanceof Mesh)) return;
        object.geometry.dispose();
        object.material.dispose();
        if (object instanceof InstancedMesh) object.dispose();
      });
    },
  };
  return world;
}
