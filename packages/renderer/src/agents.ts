// The agents of all Populations: figures in an area or tiles in a grid, in the
// colour of their state, and the fixed links between them.
import { Group } from "three/webgpu";
import { Batch } from "./batch";
import { CrowdPlan } from "./crowd";
import type { Floor } from "./floor";
import { box, Swarm } from "./swarm";
import { arc } from "./symbols";
import type { Motion, Mover } from "./traffic";

export const AGENT_FIELDS = 10;
const CONTACT_FIELDS = 5;
/** How often all are drawn again if there are too many to glide, in ms. */
const SLOW = 100;
/** Corners of a figure from above. */
const ROUND = 10;
const PLAIN = "#b98a52";
/** How wide a link is, for the width of an agent. */
const THIN = 0.08;

export class Agents {
  readonly group = new Group();
  /** One metre wide, and as many times smaller as they have to be. */
  readonly #figures = new Swarm((batch) => {
    batch.prism(arc(0, 0, 0.5, 0, 2, ROUND), 0, 1.1, "#ffffff");
    batch.prism(arc(0, 0, 0.27, 0, 2, ROUND), 1.1, 0.5, "#e4e4e4");
  });
  readonly #tiles = new Swarm((batch) =>
    batch.prism(box(0, 0, 1, 1), 0, 0.35, "#ffffff"),
  );
  readonly #links = new Batch(0, false, 0.45);
  #plans = new Map<string, CrowdPlan>();
  #ink = "";
  /** Slots of those that it shows. */
  readonly shown: number[] = [];
  #isNew = true;
  #walks = false;
  #drawn = 0;
  /** The links as they are drawn, and whether that is out of date. */
  #contacts: Float32Array | null = null;
  #isLinked = false;
  #followed: Mover | null = null;
  /** Where the one that is followed was drawn. */
  halo: { x: number; y: number; size: number } | null = null;

  constructor() {
    this.group.add(
      ...[this.#figures.group, this.#tiles.group, this.#links.mesh],
    );
  }

  setFloor({ blocks, dark }: Floor) {
    this.#ink = dark ? "#c6c8bd" : "#3a3c36";
    this.#plans = new Map(
      blocks.flatMap((block) =>
        block.crowd && !block.off
          ? [[block.id, new CrowdPlan(block, block.crowd)] as const]
          : [],
      ),
    );
    this.#isLinked = false;
    this.#again();
  }

  /** `isOther` if it belongs to another run than the last one. */
  setMotion(isOther: boolean) {
    this.#isNew = true;
    if (isOther) this.#again();
  }

  follow(mover: Mover | null) {
    this.#followed = mover;
    this.#again();
  }

  /** The next frame has to show everybody anew. */
  #again() {
    this.#isNew = true;
    this.#drawn = 0;
  }

  /**
   * `ahead` is how many seconds the motion is old. If there are more agents than
   * may glide, they move now and then. `keep` gets each place.
   */
  draw(
    motion: Motion | null,
    colors: (string | undefined)[],
    ahead: number,
    gliding: number,
    keep: (
      ...it: [slot: number, generation: number, x: number, y: number, z: number]
    ) => void,
  ) {
    const { agents = new Float32Array(0), elements = [] } = motion ?? {};
    this.#link(motion?.contacts ?? null, elements);
    if (!this.#isNew && !this.#walks) return;
    const now = performance.now();
    const isSlow = agents.length / AGENT_FIELDS > gliding;
    if (isSlow && now - this.#drawn < SLOW) return;
    this.#drawn = now;
    this.#isNew = false;
    this.#walks = false;
    this.shown.length = 0;
    this.halo = null;
    const plans = elements.map((id) => this.#plans.get(id));
    for (let i = 0; i < agents.length; i += AGENT_FIELDS) {
      const plan = plans[agents[i + 2] as number];
      if (!plan) continue;
      const slot = agents[i] as number;
      const generation = agents[i + 1] as number;
      const color = colors[(agents[i + 3] as number) - 1] ?? PLAIN;
      const start = agents[i + 8] as number;
      const end = agents[i + 9] as number;
      let x = agents[i + 6] as number;
      let y = agents[i + 7] as number;
      if (end > ahead) {
        const share = Math.max(0, (ahead - start) / (end - start));
        const [fromX = 0, fromY = 0] = agents.subarray(i + 4, i + 6);
        x = fromX + (x - fromX) * share;
        y = fromY + (y - fromY) * share;
        this.#walks = true;
      }
      const { size, left, top, scale } = plan;
      x = left + x * scale;
      y = top + y * scale;
      const swarm = plan.space.cells ? this.#tiles : this.#figures;
      swarm.add(x, y, 0.01, color, size, 0, size);
      this.shown.push(slot);
      keep(slot, generation, x, y, 0);
      const { slot: own, generation: age } = this.#followed ?? {};
      if (own === slot && age === generation) this.halo = { x, y, size };
    }
    this.#figures.finish();
    this.#tiles.finish();
  }

  /** Draws the links, if they are others than before. */
  #link(contacts: Float32Array | null, elements: string[]) {
    if (this.#isLinked && contacts === this.#contacts) return;
    this.#isLinked = true;
    this.#contacts = contacts;
    const all = contacts ?? new Float32Array(0);
    for (let i = 0; i < all.length; i += CONTACT_FIELDS) {
      const [block = 0, x0 = 0, y0 = 0, x1 = 0, y1 = 0] = all.subarray(i);
      const plan = this.#plans.get(elements[block] ?? "");
      if (!plan) continue;
      const [a, b] = [plan.at(x0, y0), plan.at(x1, y1)];
      const long = Math.hypot(b.x - a.x, b.y - a.y);
      if (long === 0) continue;
      const half = (plan.size * THIN) / 2 / long;
      const [dx, dy] = [(b.y - a.y) * half, (a.x - b.x) * half];
      this.#links.polygon(
        [
          { x: a.x + dx, y: a.y + dy },
          { x: b.x + dx, y: b.y + dy },
          { x: b.x - dx, y: b.y - dy },
          { x: a.x - dx, y: a.y - dy },
        ],
        0.009,
        this.#ink,
      );
    }
    this.#links.finish();
  }

  dispose() {
    for (const it of [this.#figures, this.#tiles, this.#links]) it.dispose();
  }
}
