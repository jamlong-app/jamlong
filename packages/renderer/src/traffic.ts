// Everything that moves: entities, workers and lights. The engine sends where
// everybody is now and then; this works out where they are at each frame.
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
import type { Floor, FloorBlock } from "./floor";
import { pairs } from "./geometry";
import {
  isStaffed,
  PARCEL_HEIGHT,
  type Pile,
  poolSpots,
  type Spots,
  spotsOf,
} from "./spots";

/** Where every entity is, as the engine sends it. */
export interface Motion {
  /** Simulated seconds that pass in each real second. 0 when it stands still. */
  rate: number;
  /** IDs of blocks and links. */
  elements: string[];
  /** IDs of the types of entities. */
  types: string[];
  /** Goes up with each new run, so nobody glides over from the last one. */
  run: number;
  /** Workers in use of each pool. */
  inUse: Record<string, number>;
  /** How many can work now, for each object and pool with a limit. */
  staff: Record<string, number>;
  /** Each Downtime that goes on. */
  down: string[];
  /**
   * 7 numbers for each entity: slot, generation, index of the element, place
   * (plus 4 for rush, and 8 for each position in the types, from 1), index there, start and end of its work or trip in
   * seconds from now.
   */
  values: Float32Array;
}
/** One entity in a `Motion`. */
export interface Mover {
  slot: number;
  generation: number;
}
const FIELDS = 7;
const [WAITING, WORKING, , TRAVELLING] = [0, 1, 2, 3];

/** Longest time in ms to go on without news from the engine. */
const AHEAD = 100;
/** How often those move that do not glide in each frame, in ms. */
const SLOW = 100;
/** How fast entities glide to a new place in an object, in ms. */
const GLIDE = 55;
const RING_PARTS = 12;

const YELLOW = "#f2b90f";
const PARCEL = "#b98a52";
const RUSH = "#8a4a9c";
const TRAY = "#4a4e46";
const RED = "#d23a2b";
const GREEN = "#3fae5c";
const UNLIT = "#7d837a";

/** One shape, drawn many times in a single call. */
class Swarm {
  readonly group = new Group();
  #mesh: InstancedMesh;
  #count = 0;
  readonly #geometry: BufferGeometry;
  readonly #material = new MeshBasicMaterial({
    vertexColors: true,
    side: DoubleSide,
  });
  readonly #known = new Map<string, Color>();

  constructor(build: (batch: Batch) => void) {
    const batch = new Batch(0);
    build(batch);
    this.#geometry = batch.build();
    batch.dispose();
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

  /** `dx` and `dy` are the direction in which it points on the floor. */
  add(x: number, y: number, z: number, color: string, dx = 1, dy = 0) {
    if (this.#count === this.#mesh.instanceMatrix.count) this.#grow();
    const i = this.#count++;
    const m = this.#mesh.instanceMatrix.array;
    const at = i * 16;
    // On the floor y points to the front; in the scene it points away.
    m[at] = dx;
    m[at + 1] = -dy;
    m[at + 4] = dy;
    m[at + 5] = dx;
    m[at + 10] = 1;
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

const box = (x: number, y: number, width: number, length: number): Point[] => [
  { x: x - width / 2, y: y - length / 2 },
  { x: x + width / 2, y: y - length / 2 },
  { x: x + width / 2, y: y + length / 2 },
  { x: x - width / 2, y: y + length / 2 },
];

/** A line that is quick to look up. */
class Path {
  readonly #points: Point[];
  readonly #ends: number[] = [];
  readonly #total: number;
  // The last place that was asked for.
  x = 0;
  y = 0;
  dx = 1;
  dy = 0;

  constructor(points: Point[]) {
    this.#points = points;
    let sum = 0;
    for (const [a, b] of pairs(points)) {
      sum += Math.hypot(b.x - a.x, b.y - a.y);
      this.#ends.push(sum);
    }
    this.#total = sum;
  }

  find(share: number) {
    const at = Math.max(0, Math.min(1, share)) * this.#total;
    let i = 0;
    while (i < this.#ends.length - 1 && (this.#ends[i] ?? 0) < at) i++;
    const [a, b] = [this.#points[i], this.#points[i + 1]];
    if (!a || !b) return;
    const start = i > 0 ? (this.#ends[i - 1] ?? 0) : 0;
    const long = (this.#ends[i] ?? 0) - start || 1;
    this.dx = (b.x - a.x) / long;
    this.dy = (b.y - a.y) / long;
    this.x = a.x + this.dx * (at - start);
    this.y = a.y + this.dy * (at - start);
    if (this.dx === 0 && this.dy === 0) this.dx = 1;
  }
}

/**
 * Whether an entity is in the part of all that is 1 / 2 ** `halvings`. It stays
 * there, so nobody flickers. The engine chooses in the same way.
 */
const isIn = (slot: number, halvings: number) =>
  Math.imul(slot, 0x9e3779b1) >>> 0 < 2 ** (32 - halvings);

/** What is drawn for entities. */
class Crowd {
  readonly parcels = new Swarm((batch) =>
    batch.prism(box(0, 0, 0.66, 0.66), 0, 0.58, "#ffffff"),
  );
  /** On top of a rush order that has the colour of its type. */
  readonly labels = new Swarm((batch) =>
    batch.prism(box(0, 0, 0.68, 0.24), 0.02, 0.58, "#ffffff"),
  );
  readonly trays = new Swarm((batch) =>
    batch.prism(box(0, 0, 0.8, 0.8), 0, 0.1, "#ffffff"),
  );
  readonly all = [this.parcels, this.labels, this.trays];
  /** Slots of those that it shows. */
  readonly shown: number[] = [];

  finish() {
    for (const swarm of this.all) swarm.finish();
  }
}

interface Station {
  block: FloorBlock;
  spots: Spots;
}

export class Traffic {
  readonly group = new Group();
  /** Places of workers who have an order now. */
  readonly #atWork = new Set<Point>();
  /** Those that glide, and those that move now and then. */
  readonly #quick = new Crowd();
  readonly #slow = new Crowd();
  readonly #people = new Swarm((batch) => {
    batch.prism(box(0, 0, 0.3, 0.24), 0, 0.75, "#3b4a5c");
    batch.prism(box(0, 0, 0.56, 0.32), 0.75, 0.65, "#d9772b");
    batch.prism(box(0, 0, 0.28, 0.28), 1.42, 0.3, "#e3b98f");
  });
  readonly #rings = new Swarm((batch) => {
    const arc = (r: number, i: number) => {
      // Starts at the back and goes clockwise.
      const a = ((i / RING_PARTS) * 2 - 0.5) * Math.PI;
      return { x: r * Math.cos(a), y: r * Math.sin(a) };
    };
    const part = [arc(0.36, 0), arc(0.5, 0), arc(0.5, 1), arc(0.36, 1)];
    batch.polygon(part, 0, "#ffffff");
  });
  readonly #posts = new Swarm((batch) =>
    batch.prism(box(0, 0, 0.1, 0.1), 0, 1.9, "#8b9296"),
  );
  readonly #lights = new Swarm((batch) =>
    batch.prism(box(0, 0, 0.36, 0.36), 1.9, 0.36, "#ffffff"),
  );
  /** Under the order that somebody follows. */
  readonly #halo = new Swarm((batch) =>
    batch.prism(box(0, 0, 1.15, 1.15), 0, 0.04, "#ffffff"),
  );
  readonly #others = [
    ...[this.#halo, this.#people],
    ...[this.#rings, this.#posts, this.#lights],
  ];
  /** How many entities may glide. */
  gliding = Number.POSITIVE_INFINITY;
  /** When the slow ones were drawn last, and how they were chosen. */
  #slowDrawn = 0;
  #halvings = 0;

  #stations: Station[] = [];
  #byId = new Map<string, Station | Path>();
  #ink = "";
  #colors: Record<string, string> = {};
  #motion: Motion | null = null;
  /** Of the elements of the motion, in their order. */
  #places: (Station | Path | undefined)[] = [];
  #arrived = 0;
  #drawn = 0;
  /** Generation, x, y and z of each slot, where it was drawn last. */
  #last = new Float32Array(0);
  #followed: Mover | null = null;

  constructor() {
    const crowds = [...this.#quick.all, ...this.#slow.all];
    for (const swarm of [...this.#others, ...crowds]) {
      this.group.add(swarm.group);
    }
  }

  setFloor(floor: Floor) {
    this.#ink = floor.dark ? "#ecede6" : "#1d1f1b";
    this.#colors = floor.colors;
    this.#stations = floor.blocks.map((block) => ({
      block,
      spots: spotsOf(block),
    }));
    this.#byId = new Map<string, Station | Path>([
      ...this.#stations.map((s) => [s.block.id, s] as const),
      ...floor.links.map((l) => [l.id, new Path(l.points)] as const),
    ]);
    this.#findPlaces();
  }

  setMotion(motion: Motion | null) {
    if (motion?.run !== this.#motion?.run) this.#last.fill(-1);
    this.#motion = motion;
    this.#arrived = performance.now();
    this.#findPlaces();
  }

  #findPlaces() {
    const { elements = [] } = this.#motion ?? {};
    this.#places = elements.map((id) => this.#byId.get(id));
  }

  follow(mover: Mover | null) {
    // The one that is followed always glides, so somebody changes sides.
    if (mover?.slot !== this.#followed?.slot) this.#slowDrawn = 0;
    this.#followed = mover;
  }

  /** The entity for which `far` is smallest, if it is at most 1. */
  find(far: (x: number, y: number, z: number) => number): Mover | null {
    let best = 1;
    let found: Mover | null = null;
    for (const slot of [...this.#slow.shown, ...this.#quick.shown]) {
      const [generation = 0, x = 0, y = 0, z = 0] = this.#last.subarray(
        slot * 4,
        slot * 4 + 4,
      );
      const now = far(x, y, z);
      // The last one lies on top.
      if (now > best) continue;
      best = now;
      found = { slot, generation };
    }
    return found;
  }

  /** How many entities the engine sent. */
  get count() {
    return (this.#motion?.values.length ?? 0) / FIELDS;
  }

  /** Whether another frame would look different. */
  get isMoving() {
    const { rate = 0 } = this.#motion ?? {};
    const since = performance.now() - this.#arrived;
    return this.#motion !== null && since < (rate > 0 ? 1000 : GLIDE * 8);
  }

  draw() {
    const now = performance.now();
    const glide = 1 - Math.exp(-Math.min(100, now - this.#drawn) / GLIDE);
    this.#drawn = now;
    const {
      values = new Float32Array(0),
      rate = 0,
      types = [],
    } = this.#motion ?? {};
    const colors = types.map((id) => this.#colors[id]);
    const ahead = (Math.min(AHEAD, now - this.#arrived) / 1000) * rate;
    const busy = new Map<Station, "working" | "blocked">();
    this.#atWork.clear();
    let halvings = 0;
    while (halvings < 31 && this.count / 2 ** halvings > this.gliding) {
      halvings++;
    }
    // Whoever changes sides must not be missing, or there twice.
    const isTurn = now - this.#slowDrawn >= SLOW || halvings !== this.#halvings;
    this.#halvings = halvings;
    this.#quick.shown.length = 0;
    if (isTurn) {
      this.#slowDrawn = now;
      this.#slow.shown.length = 0;
    }

    for (let i = 0; i < values.length; i += FIELDS) {
      const place = this.#places[values[i + 2] as number];
      if (!place) continue;
      const slot = values[i] as number;
      const generation = values[i + 1] as number;
      const code = values[i + 3] as number;
      const index = values[i + 4] as number;
      const start = values[i + 5] as number;
      const end = values[i + 6] as number;
      const isQuick = slot === this.#followed?.slot || isIn(slot, halvings);
      const crowd = isQuick ? this.#quick : this.#slow;
      const isSlow = crowd === this.#slow;
      // With a worker there are few, and what they do has to show.
      const isResting = isSlow && !isTurn;
      const isRush = code % 8 >= 4;
      const own = code >= 8 ? colors[Math.floor(code / 8) - 1] : undefined;
      const color = own ?? (isRush ? RUSH : PARCEL);
      const isMarked = isRush && own !== undefined;
      const where = code % 4;
      const share = end > start ? (ahead - start) / (end - start) : 1;
      if (place instanceof Path) {
        if (where !== TRAVELLING || isResting) continue;
        place.find(share);
        const { x, y, dx, dy } = place;
        crowd.trays.add(x, y, 0.08, TRAY, dx, dy);
        crowd.parcels.add(x, y, 0.18, color, dx, dy);
        if (isMarked) crowd.labels.add(x, y, 0.18, RUSH, dx, dy);
        this.#keep(crowd, slot, generation, x, y, 0.18);
        continue;
      }
      const { spots, block } = place;
      let x: number;
      let y: number;
      let z: number;
      if (where === WORKING && isStaffed(block.spec.kind)) {
        const isBlocked = end <= 0;
        if (isBlocked || !busy.has(place)) {
          busy.set(place, isBlocked ? "blocked" : "working");
        }
        const worker = spots.workers[index];
        if (!worker) continue;
        if (block.workers === null) {
          this.#people.add(worker.x, worker.y, 0, "#ffffff");
        }
        this.#atWork.add(worker);
        this.#ring(worker, isBlocked ? 1 : share, isBlocked);
        [x, y, z] = [worker.x, worker.y - 0.52, 0.75];
      } else {
        const pile =
          where === WAITING
            ? spots.waiting
            : where === WORKING
              ? spots.working
              : spots.finished;
        if (index >= pile.most) continue;
        const spot = pile.spots[index % pile.spots.length] as Point;
        [x, y, z] = [spot.x, spot.y, heightIn(pile, index)];
      }
      if (isResting) continue;
      const part = isSlow ? 1 : glide;
      this.#glide(crowd, slot, generation, x, y, z, part, color, isMarked);
    }
    this.#drawStaff(busy);
    for (const swarm of this.#others) swarm.finish();
    this.#quick.finish();
    if (isTurn) this.#slow.finish();
  }

  /** Workers who are always there, free workers of pools, and the lights. */
  #drawStaff(busy: Map<Station, "working" | "blocked">) {
    const { inUse = {}, staff = {}, down = [] } = this.#motion ?? {};
    const stopped = new Set(
      this.#stations
        .filter(({ block }) => down.includes(block.id))
        .map(({ block }) => block.stops),
    );
    for (const station of this.#stations) {
      const { block, spots } = station;
      if (block.off) continue;
      if (block.spec.kind === "resourcePool") {
        const all = staff[block.id] ?? block.workers ?? 0;
        const free = all - (inUse[block.id] ?? 0);
        for (const p of poolSpots(block).slice(0, Math.max(0, free))) {
          this.#people.add(p.x, p.y, 0, "#ffffff");
        }
      }
      if (block.workers !== null) {
        // Who works overtime stays until the order is done.
        for (const [i, p] of spots.workers.entries()) {
          const isThere = i < (staff[block.id] ?? block.workers);
          if (!isThere && !this.#atWork.has(p)) continue;
          this.#people.add(p.x, p.y, 0, "#ffffff");
        }
      }
      if (spots.light) {
        const { x, y } = spots.light;
        const state = stopped.has(block.id) ? "blocked" : busy.get(station);
        const lit = { working: GREEN, blocked: RED };
        this.#posts.add(x, y, 0, "#ffffff");
        this.#lights.add(x, y, 0, state ? lit[state] : UNLIT);
      }
    }
  }

  #ring(at: Point, share: number, isBlocked: boolean) {
    const parts = Math.round(Math.max(0, Math.min(1, share)) * RING_PARTS);
    for (let i = 0; i < parts; i++) {
      const a = (i / RING_PARTS) * 2 * Math.PI;
      const color = isBlocked ? RED : this.#ink;
      this.#rings.add(at.x, at.y, 0.03, color, Math.cos(a), Math.sin(a));
    }
  }

  #keep(
    crowd: Crowd,
    slot: number,
    generation: number,
    x: number,
    y: number,
    z: number,
  ) {
    if (this.#last.length <= slot * 4) {
      const more = new Float32Array((slot + 256) * 8).fill(-1);
      more.set(this.#last);
      this.#last = more;
    }
    this.#last.set([generation, x, y, z], slot * 4);
    crowd.shown.push(slot);
    const { slot: own, generation: age } = this.#followed ?? {};
    if (own === slot && age === generation) this.#halo.add(x, y, z, YELLOW);
  }

  /** Goes part of the way from where it was drawn last. */
  #glide(
    crowd: Crowd,
    slot: number,
    generation: number,
    x: number,
    y: number,
    z: number,
    part: number,
    color: string,
    isMarked: boolean,
  ) {
    const last = this.#last;
    const at = slot * 4;
    if (last[at] === generation) {
      const from = (i: number, to: number) => {
        const old = last[at + i] as number;
        return old + (to - old) * part;
      };
      [x, y, z] = [from(1, x), from(2, y), from(3, z)];
    }
    crowd.parcels.add(x, y, z, color);
    if (isMarked) crowd.labels.add(x, y, z, RUSH);
    this.#keep(crowd, slot, generation, x, y, z);
  }

  dispose() {
    const crowds = [...this.#quick.all, ...this.#slow.all];
    for (const swarm of [...this.#others, ...crowds]) swarm.dispose();
  }
}

const heightIn = (pile: Pile, index: number) =>
  pile.base + Math.floor(index / pile.spots.length) * PARCEL_HEIGHT;
