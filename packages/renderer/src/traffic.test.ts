import type { BlockSpec } from "@jamlong/schema-types";
import blockSpecs from "@jamlong/schema-types/block-specs.json";
import type { InstancedMesh, Object3D } from "three/webgpu";
import { expect, test } from "vitest";
import type { Floor, FloorBlock } from "./floor";
import { type Motion, Traffic } from "./traffic";

const spec = (blockSpecs as unknown as BlockSpec[]).find(
  ({ kind }) => kind === "storage",
);
const racks = {
  ...{ id: "racks", spec, height: 6, tall: null, look: null, color: null },
  place: { x: 0, y: 0, width: 20, length: 4 },
  limits: { incoming: null, outgoing: null },
  draw: { waiting: null, finished: null },
  ...{ off: false, workers: null, stops: null, vehicles: null },
  rack: {
    ...{ sides: 2, bays: 20, levels: 4, width: 1, height: 1.5 },
    machines: null,
  },
} as unknown as FloorBlock;
const floor = {
  ...{ blocks: [racks], links: [], areas: [], colors: { goods: "#ff0000" } },
  ...{ selected: null, also: [], pulling: null, dark: false },
} as unknown as Floor;

/** Orders of the only type, in these places of the racks. */
const motion = (places: number[], run = 1): Motion => ({
  ...{ rate: 60, elements: ["racks"], types: ["goods"], run },
  ...{ inUse: {}, staff: {}, down: [], vehicles: new Float64Array(0) },
  ...{ agents: new Float32Array(0), contacts: new Float32Array(0) },
  values: new Float32Array(places.flatMap((at) => [at, 1, 0, 8, at, 0, 0])),
});
const meshes = (traffic: Traffic) => {
  const found: InstancedMesh[] = [];
  traffic.group.traverse((it: Object3D) => {
    if ("instanceMatrix" in it) found.push(it as InstancedMesh);
  });
  return found.filter(({ visible, count }) => visible && count > 0);
};
/** How many it shows, and how often that was sent to the graphics card. */
const parcels = (traffic: Traffic) => {
  const all = meshes(traffic).filter(({ geometry }) => {
    geometry.computeBoundingBox();
    const { min, max } = geometry.boundingBox ?? {};
    return min && max && max.z - min.z > 0.4 && max.x - min.x < 0.7;
  });
  const sum = (of: (it: InstancedMesh) => number) =>
    all.reduce((all, it) => all + of(it), 0);
  return {
    count: sum(({ count }) => count),
    sent: sum(({ instanceMatrix }) => instanceMatrix.version),
  };
};
const start = (places: number[]) => {
  const traffic = new Traffic();
  traffic.setFloor(floor);
  traffic.setMotion(motion(places));
  traffic.draw();
  return traffic;
};

test("orders in their places are drawn once, and again when one changes", () => {
  const traffic = start([0, 1, 2, 3, 4]);
  const first = parcels(traffic);
  expect(first.count).toBe(5);
  for (let i = 0; i < 5; i++) {
    traffic.setMotion(motion([0, 1, 2, 3, 4]));
    traffic.draw();
  }
  expect(parcels(traffic)).toEqual(first);
  traffic.setMotion(motion([0, 1, 3, 4]));
  traffic.draw();
  const after = parcels(traffic);
  expect(after.count).toBe(4);
  expect(after.sent).toBeGreaterThan(first.sent);
  traffic.setMotion(null);
  traffic.draw();
  expect(parcels(traffic).count).toBe(0);
});

test("orders in their places do not count as orders that glide", () => {
  const traffic = start([0, 1, 2, 3, 4]);
  traffic.gliding = 2;
  traffic.setMotion(motion([0, 1, 2, 3, 4]));
  traffic.draw();
  expect(parcels(traffic).count).toBe(5);
});

test("an order in its place can be found and followed", () => {
  const traffic = start([0, 1, 2, 3, 4]);
  const spots: number[] = [];
  traffic.find((x) => {
    spots.push(x);
    return 2;
  });
  expect(spots).toHaveLength(5);
  const found = traffic.find((x) => Math.abs(x - (spots[2] ?? 0)));
  expect(found?.generation).toBe(1);
  traffic.follow(found);
  traffic.draw();
  // It moves over to those that are drawn in each frame, and is there once.
  expect(parcels(traffic).count).toBe(5);
  traffic.follow(null);
  traffic.draw();
  expect(parcels(traffic).count).toBe(5);
});
