// Everything that moves: entities, workers and lights. The engine sends where
// everybody is now and then; this works out where they are at each frame.
import type { Point } from "@jamlong/schema-types";
import { Group } from "three/webgpu";
import { AGENT_FIELDS, Agents } from "./agents";
import { BELT_TOP } from "./belt";
import { Cranes } from "./cranes";
import type { Floor, FloorBlock } from "./floor";
import { RackPlan, PARCEL as SIZE } from "./racks";
import {
  isStaffed,
  PARCEL_HEIGHT,
  type Pile,
  poolSpots,
  type Spots,
  spotsOf,
} from "./spots";
import { box, Path, Swarm } from "./swarm";
import { VEHICLE_FIELDS, Vehicles } from "./vehicles";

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
  /**
   * 13 numbers for each vehicle: index of its Fleet in the elements, its number
   * there, phase (0 for idle, then empty, handling, loaded, charging, held up
   * and stuck), index of the link and slot of the entity on it (-1 for none),
   * from where and to where on the floor, start and end of what it does in
   * seconds from now, and the parts of its way that are done then. For a
   * machine of a Storage, a place is metres along the aisle and up.
   */
  vehicles: Float64Array;
  /**
   * 10 numbers for each agent: slot, generation, index of its Population in the
   * elements, its type or state (its position in the types, from 1), from where
   * and to where in metres from the back left corner of its area, and the start
   * and end of its walk in seconds from now.
   */
  agents: Float32Array;
  /**
   * 5 numbers for each fixed link between agents: index of the Population, and
   * both ends. Another list only when they have changed.
   */
  contacts: Float32Array;
}
/** One entity in a `Motion`. */
export interface Mover {
  slot: number;
  generation: number;
}
const FIELDS = 7;
/** So many of them say what an order in its place looks like. */
const LASTING = 5;
const [WAITING, WORKING, , TRAVELLING] = [0, 1, 2, 3];

/** Longest time in ms to go on without news from the engine. */
const AHEAD = 100;
/** How often those move that do not glide in each frame, in ms. */
const SLOW = 100;
/** How fast entities glide to a new place in an object, in ms. */
const GLIDE = 55;
/** An order this near to its place has reached it, in metres. */
const NEAR = 0.01;
const RING_PARTS = 12;

const PARCEL_SIZE = SIZE.width;
const YELLOW = "#f2b90f";
const PARCEL = "#b98a52";
const RUSH = "#8a4a9c";
const TRAY = "#4a4e46";
const RED = "#d23a2b";
const GREEN = "#3fae5c";
const UNLIT = "#7d837a";

/**
 * Whether an entity is in the part of all that is 1 / 2 ** `halvings`. It stays
 * there, so nobody flickers. The engine chooses in the same way.
 */
const isIn = (slot: number, halvings: number) =>
  Math.imul(slot, 0x9e3779b1) >>> 0 < 2 ** (32 - halvings);

/** The colour of an order, and whether its rush shows on top of that. */
function colorOf(
  code: number,
  colors: (string | undefined)[],
): [string, boolean] {
  const isRush = code % 8 >= 4;
  const own = code >= 8 ? colors[Math.floor(code / 8) - 1] : undefined;
  return [own ?? (isRush ? RUSH : PARCEL), isRush && own !== undefined];
}

/** What is drawn for entities. */
class Crowd {
  readonly parcels = new Swarm((batch) =>
    batch.prism(box(0, 0, PARCEL_SIZE, PARCEL_SIZE), 0, SIZE.height, "#ffffff"),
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
  /** Of a Storage, where those that wait are in their places. */
  rack: RackPlan | null;
}

export class Traffic {
  readonly group = new Group();
  /** Places of workers who have an order now. */
  readonly #atWork = new Set<Point>();
  /** Those that glide, and those that move now and then. */
  readonly #quick = new Crowd();
  readonly #slow = new Crowd();
  /** Those in their places in racks. There are many, and they seldom change. */
  readonly #stored = new Crowd();
  /** The first numbers of each of those, as they are drawn. */
  #storedAs = new Float32Array(0);
  #storedLength = -1;
  /** Where the others begin in the values of the motion. */
  #active: number[] = [];
  /** Whether the engine sent news since these were told apart. */
  #isNew = true;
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
  readonly #vehicles = new Vehicles();
  readonly #cranes = new Cranes();
  readonly #agents = new Agents();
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
    for (const swarm of [...this.#others, ...this.#crowds]) {
      this.group.add(swarm.group);
    }
    this.group.add(
      ...[this.#vehicles.group, this.#cranes.group, this.#agents.group],
    );
  }

  get #crowds() {
    return [this.#stored, this.#slow, this.#quick].flatMap(({ all }) => all);
  }

  setFloor(floor: Floor) {
    this.#ink = floor.dark ? "#ecede6" : "#1d1f1b";
    this.#colors = floor.colors;
    this.#stations = floor.blocks.map((block) => ({
      block,
      spots: spotsOf(block),
      rack: block.rack && new RackPlan(block, block.rack),
    }));
    this.#byId = new Map<string, Station | Path>([
      ...this.#stations.map((s) => [s.block.id, s] as const),
      ...floor.links.map((l) => [l.id, new Path(l.points, l.room)] as const),
    ]);
    this.#vehicles.setFloor(floor);
    this.#cranes.setFloor(floor);
    this.#agents.setFloor(floor);
    this.#storedLength = -1;
    this.#findPlaces();
  }

  setMotion(motion: Motion | null) {
    const isOther = motion?.run !== this.#motion?.run;
    this.#agents.setMotion(isOther);
    if (isOther) {
      this.#last.fill(-1);
      this.#storedLength = -1;
      this.#vehicles.forget();
    }
    this.#motion = motion;
    this.#arrived = performance.now();
    this.#findPlaces();
  }

  #findPlaces() {
    const { elements = [] } = this.#motion ?? {};
    this.#places = elements.map((id) => this.#byId.get(id));
    this.#isNew = true;
  }

  follow(mover: Mover | null) {
    // The one that is followed always glides, so somebody changes sides.
    if (mover?.slot !== this.#followed?.slot) this.#slowDrawn = 0;
    this.#followed = mover;
    this.#agents.follow(mover);
    this.#isNew = true;
  }

  /** The entity for which `far` is smallest, if it is at most 1. */
  find(far: (x: number, y: number, z: number) => number): Mover | null {
    let best = 1;
    let found: Mover | null = null;
    const crowds = [this.#stored, this.#slow, this.#quick, this.#agents];
    for (const slot of crowds.flatMap(({ shown }) => shown)) {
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

  /** The same with vehicles and agents. */
  get all() {
    const { vehicles, agents } = this.#motion ?? {};
    const others = (vehicles?.length ?? 0) / VEHICLE_FIELDS;
    return this.count + others + (agents?.length ?? 0) / AGENT_FIELDS;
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
    this.#vehicles.draw(this.#motion, ahead, glide);
    const { loads } = this.#vehicles;
    this.#cranes.draw(this.#motion, ahead, loads);
    const place = this.#remember.bind(this);
    this.#agents.draw(this.#motion, colors, ahead, this.gliding, place);
    const { halo } = this.#agents;
    if (halo) this.#halo.add(halo.x, halo.y, 0, YELLOW, 2 * halo.size);
    const busy = new Map<Station, "working" | "blocked">();
    this.#atWork.clear();
    if (this.#isNew) this.#tellApart(values, colors, loads);
    let halvings = 0;
    while (
      halvings < 31 &&
      this.#active.length / 2 ** halvings > this.gliding
    ) {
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

    for (const i of this.#active) {
      const place = this.#places[values[i + 2] as number];
      if (!place) continue;
      const slot = values[i] as number;
      const generation = values[i + 1] as number;
      const code = values[i + 3] as number;
      const index = values[i + 4] as number;
      const start = values[i + 5] as number;
      const end = values[i + 6] as number;
      const load = loads.get(slot);
      // Nobody lags behind the vehicle that carries them.
      const isQuick =
        load !== undefined ||
        slot === this.#followed?.slot ||
        isIn(slot, halvings);
      const crowd = isQuick ? this.#quick : this.#slow;
      const isSlow = crowd === this.#slow;
      // With a worker there are few, and what they do has to show.
      const isResting = isSlow && !isTurn;
      const [color, isMarked] = colorOf(code, colors);
      const where = code % 4;
      const share = end > start ? (ahead - start) / (end - start) : 1;
      const isOnLink = place instanceof Path;
      if (isOnLink && (where !== TRAVELLING || isResting)) continue;
      if (load) {
        const { x, y, z, dx, dy, tall } = load;
        crowd.parcels.add(x, y, z, color, dx, dy, tall);
        if (isMarked) crowd.labels.add(x, y, z, RUSH, dx, dy, tall);
        this.#keep(crowd, slot, generation, x, y, z);
        continue;
      }
      if (isOnLink) {
        if (place.room !== null) {
          // On a conveyor `index` is the share where it has to stand. It lies
          // behind its front, so the middle is never at an end.
          place.find(Math.min(index, share), place.room / 2);
          const { x, y } = place;
          const size = Math.min(1, (0.92 * place.room) / PARCEL_SIZE);
          const [dx, dy] = [place.dx * size, place.dy * size];
          crowd.parcels.add(x, y, BELT_TOP, color, dx, dy);
          if (isMarked) crowd.labels.add(x, y, BELT_TOP, RUSH, dx, dy);
          this.#keep(crowd, slot, generation, x, y, BELT_TOP);
          continue;
        }
        place.find(share);
        const { x, y, dx, dy } = place;
        crowd.trays.add(x, y, 0.08, TRAY, dx, dy);
        crowd.parcels.add(x, y, 0.18, color, dx, dy);
        if (isMarked) crowd.labels.add(x, y, 0.18, RUSH, dx, dy);
        this.#keep(crowd, slot, generation, x, y, 0.18);
        continue;
      }
      const { spots, block, rack } = place;
      const [size, tall] = rack ? [rack.size, rack.tall] : [1, 1];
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
      } else if (rack) {
        // The others are on machines, which are gone if it was just changed.
        if (where !== WAITING) continue;
        ({ x, y, z } = rack.spot(index));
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
      [x, y, z] = this.#glide(slot, generation, x, y, z, part);
      crowd.parcels.add(x, y, z, color, size, 0, tall);
      if (isMarked) crowd.labels.add(x, y, z, RUSH, size, 0, tall);
      this.#keep(crowd, slot, generation, x, y, z);
    }
    this.#drawStaff(busy);
    for (const swarm of this.#others) swarm.finish();
    this.#quick.finish();
    if (isTurn) this.#slow.finish();
  }

  /**
   * Finds the orders in racks that are in their places, and draws those again
   * if they are not the same as before. All others are drawn in each frame.
   */
  #tellApart(
    values: Float32Array,
    colors: (string | undefined)[],
    loads: ReadonlyMap<number, unknown>,
  ) {
    this.#isNew = false;
    this.#active = [];
    const stored: number[] = [];
    for (let i = 0; i < values.length; i += FIELDS) {
      const place = this.#places[values[i + 2] as number];
      const slot = values[i] as number;
      const isStored =
        place !== undefined &&
        !(place instanceof Path) &&
        place.rack !== null &&
        (values[i + 3] as number) % 4 === WAITING &&
        slot !== this.#followed?.slot &&
        !loads.has(slot) &&
        this.#isThere(slot, values[i + 1] as number, () =>
          place.rack?.spot(values[i + 4] as number),
        );
      (isStored ? stored : this.#active).push(i);
    }
    const length = stored.length * LASTING;
    let isSame = length === this.#storedLength;
    if (this.#storedAs.length < length) {
      this.#storedAs = new Float32Array(length * 2);
    }
    for (const [n, i] of stored.entries()) {
      for (let k = 0; k < LASTING; k++) {
        const value = values[i + k] as number;
        if (this.#storedAs[n * LASTING + k] !== value) isSame = false;
        this.#storedAs[n * LASTING + k] = value;
      }
    }
    if (isSame) return;
    this.#storedLength = length;
    this.#stored.shown.length = 0;
    for (const i of stored) {
      const { rack } = this.#places[values[i + 2] as number] as Station;
      if (!rack) continue;
      const { x, y, z } = rack.spot(values[i + 4] as number);
      const [color, isMarked] = colorOf(values[i + 3] as number, colors);
      const { parcels, labels } = this.#stored;
      parcels.add(x, y, z, color, rack.size, 0, rack.tall);
      if (isMarked) labels.add(x, y, z, RUSH, rack.size, 0, rack.tall);
      const [slot = 0, generation = 0] = values.subarray(i, i + 2);
      this.#keep(this.#stored, slot, generation, x, y, z);
    }
    this.#stored.finish();
  }

  /** Whether an order was drawn at its place last, or not at all. */
  #isThere(
    slot: number,
    generation: number,
    find: () => { x: number; y: number; z: number } | undefined,
  ) {
    const at = slot * 4;
    if (this.#last[at] !== generation) return true;
    const spot = find();
    if (!spot) return false;
    const off = (i: number, to: number) =>
      Math.abs((this.#last[at + i] as number) - to);
    return off(1, spot.x) + off(2, spot.y) + off(3, spot.z) < NEAR;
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
    this.#remember(slot, generation, x, y, z);
    crowd.shown.push(slot);
    const { slot: own, generation: age } = this.#followed ?? {};
    if (own === slot && age === generation) this.#halo.add(x, y, z, YELLOW);
  }

  /** Where somebody was drawn. */
  #remember(slot: number, generation: number, x: number, y: number, z: number) {
    if (this.#last.length <= slot * 4) {
      const more = new Float32Array((slot + 256) * 8).fill(-1);
      more.set(this.#last);
      this.#last = more;
    }
    this.#last.set([generation, x, y, z], slot * 4);
  }

  /** Goes part of the way from where it was drawn last. */
  #glide(
    slot: number,
    generation: number,
    x: number,
    y: number,
    z: number,
    part: number,
  ): [number, number, number] {
    const last = this.#last;
    const at = slot * 4;
    if (last[at] !== generation) return [x, y, z];
    const from = (i: number, to: number) => {
      const old = last[at + i] as number;
      return old + (to - old) * part;
    };
    return [from(1, x), from(2, y), from(3, z)];
  }

  dispose() {
    for (const swarm of [...this.#others, ...this.#crowds]) swarm.dispose();
    this.#vehicles.dispose();
    this.#cranes.dispose();
    this.#agents.dispose();
  }
}

const heightIn = (pile: Pile, index: number) =>
  pile.base + Math.floor(index / pile.spots.length) * PARCEL_HEIGHT;
