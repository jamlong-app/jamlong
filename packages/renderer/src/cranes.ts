// The machines in the aisles of all Storages. The engine says from where to
// where each one goes; where it is on the way is worked out here.
import type { Point } from "@jamlong/schema-types";
import { Group } from "three/webgpu";
import type { Floor } from "./floor";
import { machineAt, RackPlan } from "./racks";
import { box, Swarm } from "./swarm";
import { groupColors } from "./symbols";
import type { Motion } from "./traffic";
import { type Load, VEHICLE_FIELDS } from "./vehicles";

const DARK = "#3b4146";
const STEEL = "#9aa1a5";
/** How far the mast is above the highest place, in metres. */
const ABOVE = 0.7;
/** The top of the forks. */
const FORKS = 0.08;

interface Aisle {
  plan: RackPlan;
  color: string;
}

export class Cranes {
  readonly group = new Group();
  /** One metre high, and as many times higher as it has to be. */
  readonly #masts = new Swarm((batch) =>
    batch.prism(box(-0.42, 0, 0.12, 0.3), 0, 1, "#ffffff"),
  );
  readonly #feet = new Swarm((batch) =>
    batch.prism(box(0, 0, 1, 0.5), 0.03, 0.17, "#ffffff"),
  );
  readonly #forks = new Swarm((batch) =>
    batch.prism(box(0, 0, 0.74, 0.74), 0, FORKS, "#ffffff"),
  );
  readonly #all = [this.#masts, this.#feet, this.#forks];
  #aisles = new Map<string, Aisle>();

  constructor() {
    for (const swarm of this.#all) this.group.add(swarm.group);
  }

  setFloor({ blocks }: Floor) {
    this.#aisles = new Map(
      blocks.flatMap((block) => {
        if (!block.rack?.machines || block.off) return [];
        const plan = new RackPlan(block, block.rack);
        const color = block.color ?? groupColors[block.spec.group];
        return [[block.id, { plan, color }] as const];
      }),
    );
  }

  /** `ahead` is how many seconds the motion is old. Adds what they carry. */
  draw(motion: Motion | null, ahead: number, loads: Map<number, Load>) {
    const { vehicles = new Float64Array(0), elements = [] } = motion ?? {};
    for (let i = 0; i < vehicles.length; i += VEHICLE_FIELDS) {
      const [block = 0, index = 0] = vehicles.subarray(i);
      const aisle = this.#aisles.get(elements[block] ?? "");
      const machines = aisle?.plan.rack.machines;
      if (!aisle || !machines) continue;
      const { plan, color } = aisle;
      const from: Point = { x: vehicles[i + 5] ?? 0, y: vehicles[i + 6] ?? 0 };
      const to: Point = { x: vehicles[i + 7] ?? 0, y: vehicles[i + 8] ?? 0 };
      const start = vehicles[i + 9] ?? 0;
      const at = machineAt(from, to, ahead - start, machines);
      const { size, tall } = plan;
      const x = plan.along(at.x);
      // They pass each other, so each has a part of the aisle.
      const lane = ((index % machines.count) + 0.5) / machines.count - 0.5;
      const y = plan.aisle.y + lane * 0.6 * plan.aisle.length;
      this.#feet.add(x, y, 0, DARK, size);
      this.#masts.add(x, y, 0, color, size, 0, plan.height + ABOVE);
      this.#forks.add(x, y, at.y, STEEL, size);
      const slot = vehicles[i + 4] ?? -1;
      if (slot < 0) continue;
      loads.set(slot, { ...{ x, y, z: at.y + FORKS, dx: size, dy: 0 }, tall });
    }
    for (const swarm of this.#all) swarm.finish();
  }

  dispose() {
    for (const swarm of this.#all) swarm.dispose();
  }
}
