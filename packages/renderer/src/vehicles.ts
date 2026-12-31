// The vehicles of all Fleets on the floor. The engine says from where to where
// each one drives; the way and the place beside others are worked out here.
import type { Point } from "@jamlong/schema-types";
import { Group } from "three/webgpu";
import type { Floor, FloorBlock, FloorLook } from "./floor";
import { type FloorPath, lanesOf, middleOf } from "./lanes";
import { imported, type Model, supplied } from "./looks";
import { route } from "./route";
import { parkingSpots } from "./spots";
import { box, Path, Swarm } from "./swarm";
import { groupColors } from "./symbols";
import type { Motion } from "./traffic";

export const VEHICLE_FIELDS = 13;
const [IDLE, EMPTY, HANDLING, LOADED, CHARGING, HELD_UP, STUCK] = [
  0, 1, 2, 3, 4, 5, 6,
];

const STANDARD: FloorLook = { is: "supplied", name: "forklift", turn: 0 };
/** Between vehicles that stand beside each other, in metres. */
const GAP = 0.2;
/** So many stand beside each other at one stop. More stand in the same places. */
const ROW = 9;
/** A model of our own size keeps it, unless it is much too small or large. */
const SIZES = { least: 0.4, most: 8, usual: 3 };
const GREEN = "#3fae5c";
const AMBER = "#f2b90f";
const RED = "#d23a2b";
const UNLIT = "#7d837a";

interface Shape {
  model: Model;
  swarm: Swarm;
}

interface Station {
  block: FloorBlock;
  shape: Shape;
  middle: Point;
  parking: Point[];
  vehicles: Vehicle[];
  /** Its links, to find out how a vehicle stands at one end of them. */
  links: { path: Path; first: Point; last: Point }[];
  /** Those on which they keep apart, if they do. */
  paths: FloorPath[] | null;
}

/** What is known about a vehicle from one frame to the next. */
interface Vehicle {
  /** What it did, to notice when that changes. */
  phase: number;
  link: number;
  from: Point;
  to: Point;
  /** The way it drives, or null while it stands. */
  way: Path | null;
  /** How far to the right of each piece of its way it drives. */
  lanes: number[];
  /** How far it is to the right now. It gets there bit by bit. */
  aside: number;
  /** How it stands: the place of the first one there, and which one it is. */
  base: { x: number; y: number; angle: number };
  /** -1 until it has a place. */
  beside: number;
  /** Where it was drawn, and how far that is from where it should be. */
  x: number;
  y: number;
  angle: number;
  off: { x: number; y: number; angle: number };
}

/** A load, and the direction in which it points on the floor. */
export interface Load {
  x: number;
  y: number;
  z: number;
  dx: number;
  dy: number;
  /** How high it is drawn, for its usual height. */
  tall: number;
}

/** A link, with the points where it turns. */
interface Line {
  path: Path;
  points: Point[];
}

const isAt = (a: Point, b: Point) =>
  Math.abs(a.x - b.x) < 0.01 && Math.abs(a.y - b.y) < 0.01;
/** The same angle between -180° and 180°. */
const turned = (angle: number) =>
  angle - 2 * Math.PI * Math.round(angle / (2 * Math.PI));
/** To the middle, then right, left, further right and so on. */
const sideways = (n: number) => (n % 2 === 1 ? (n + 1) / 2 : -n / 2);

export class Vehicles {
  readonly group = new Group();
  /** The place of each load that is on a vehicle, by the slot of the entity. */
  readonly loads = new Map<number, Load>();
  /** Where each vehicle was drawn, with the ID of its Fleet and its number. */
  readonly shown: (Point & { fleet: string; index: number })[] = [];
  readonly #shapes = new Map<string, Shape | null>();
  readonly #lights = new Swarm((batch) =>
    batch.prism(box(0, 0, 0.3, 0.3), 0, 0.3, "#ffffff"),
  );
  /** Under vehicles that wait for each other. */
  readonly #stuck = new Swarm((batch) =>
    batch.prism(box(0, 0, 1, 1), 0, 0.02, "#ffffff"),
  );
  #stations = new Map<string, Station>();
  /** The links, and the points where they turn. */
  #paths = new Map<string, Line>();

  constructor() {
    this.group.add(this.#lights.group, this.#stuck.group);
  }

  setFloor(floor: Floor) {
    const old = this.#stations;
    const used = new Set<string>();
    const lines = floor.links.map((l) => ({ ...l, path: new Path(l.points) }));
    this.#paths = new Map(lines.map((l) => [l.id, l]));
    this.#stations = new Map();
    for (const block of floor.blocks) {
      if (!block.vehicles) continue;
      const color = block.color ?? groupColors[block.spec.group];
      const look = block.vehicles.look ?? STANDARD;
      const shape =
        this.#shapeOf(look, color, used) ??
        this.#shapeOf(STANDARD, color, used);
      if (!shape) continue;
      const { model } = shape;
      const { x, y, width, length } = block.place;
      this.#stations.set(block.id, {
        ...{ block, shape },
        middle: { x: x + width / 2, y: y + length / 2 },
        paths: block.vehicles.keepsApart ? floor.paths : null,
        parking: parkingSpots(block, model.width, model.length),
        // The ways may have changed, but nobody jumps.
        vehicles: (old.get(block.id)?.vehicles ?? []).map((it) => ({
          ...it,
          phase: -1,
        })),
        links: lines.flatMap(({ movedBy, path, points }) => {
          const [first, last] = [points[0], points.at(-1)];
          return movedBy === block.id && first && last
            ? [{ path, first, last }]
            : [];
        }),
      });
    }
    for (const [key, shape] of this.#shapes) {
      if (used.has(key)) continue;
      if (shape) {
        this.group.remove(shape.swarm.group);
        shape.swarm.dispose();
      }
      this.#shapes.delete(key);
    }
  }

  #shapeOf(look: FloorLook, color: string, used: Set<string>): Shape | null {
    if (look.is === "picture") return null;
    const name = look.is === "supplied" ? `${look.name} ${color}` : look.url;
    const key = `${name} ${look.turn}`;
    used.add(key);
    const known = this.#shapes.get(key);
    if (known !== undefined) return known;
    const model =
      look.is === "supplied" ? supplied(look.name, color) : imported(look.url);
    let shape: Shape | null = null;
    if (model) {
      const own = fitted(model, look.turn);
      shape = { model: own, swarm: new Swarm(own.geometry) };
      this.group.add(shape.swarm.group);
    }
    this.#shapes.set(key, shape);
    return shape;
  }

  /** A new run begins, so nobody comes from anywhere. */
  forget() {
    for (const station of this.#stations.values()) station.vehicles = [];
  }

  /** `ahead` is how many seconds the motion is old, and `glide` how much of a
   * jump is made up for in this frame. */
  draw(motion: Motion | null, ahead: number, glide: number) {
    this.loads.clear();
    this.shown.length = 0;
    const { vehicles = new Float64Array(0), elements = [] } = motion ?? {};
    /** Those that stand somewhere, by the place. */
    const taken = new Map<string, Set<number>>();
    const all: [Station, Vehicle, number][] = [];
    for (let i = 0; i < vehicles.length; i += VEHICLE_FIELDS) {
      const [fleet = 0, index = 0, now = 0, link = 0, slot = -1] =
        vehicles.subarray(i);
      const isWaiting = now === HELD_UP || now === STUCK;
      const moves = slot >= 0 ? LOADED : EMPTY;
      const phase = isWaiting ? moves : now;
      const id = elements[fleet];
      const station = id ? this.#stations.get(id) : undefined;
      if (!station) continue;
      const from = { x: vehicles[i + 5] ?? 0, y: vehicles[i + 6] ?? 0 };
      const to = { x: vehicles[i + 7] ?? 0, y: vehicles[i + 8] ?? 0 };
      const old = station.vehicles[index];
      // It has not left yet, so it stays where it stood.
      const isThere = isWaiting && vehicles[i + 12] === 0;
      const isSame =
        old !== undefined &&
        ((isThere && isAt(old.to, from)) ||
          (old.phase === phase &&
            old.link === link &&
            isAt(old.from, from) &&
            isAt(old.to, to)));
      const line = this.#paths.get(elements[link] ?? "");
      const it = isSame
        ? old
        : next(station, old, { phase, link, from, to }, line);
      station.vehicles[index] = it;
      if (it.beside >= 0) {
        const key = placeOf(station, it);
        taken.set(key, (taken.get(key) ?? new Set()).add(it.beside));
      }
      all.push([station, it, i]);
    }
    for (const [station, it, i] of all) {
      if (!it.way && it.beside < 0) {
        const key = placeOf(station, it);
        const others = taken.get(key) ?? new Set();
        taken.set(key, others);
        let free = 0;
        while (others.has(free)) free++;
        it.beside = free;
        others.add(free);
      }
      const [start = 0, end = 0, first = 0, last = 1] = vehicles.subarray(
        i + 9,
        i + 13,
      );
      const now = vehicles[i + 2] ?? 0;
      const part =
        end > start ? Math.min(1, (ahead - start) / (end - start)) : 1;
      const from = { x: vehicles[i + 5] ?? 0, y: vehicles[i + 6] ?? 0 };
      // Before it leaves, it still stands at the end of its last way.
      const share = isAt(it.to, from)
        ? 1
        : first + Math.max(0, part) * (last - first);
      if (!locate(station, it, share)) continue;
      const light =
        now === STUCK
          ? RED
          : now === HELD_UP
            ? AMBER
            : it.phase !== CHARGING
              ? null
              : end > start
                ? GREEN
                : UNLIT;
      const at = this.#show(station, it, glide, vehicles[i + 4] ?? -1, light);
      const index = vehicles[i + 1] ?? 0;
      this.shown.push({ fleet: station.block.id, index, ...at });
    }
    this.#lights.finish();
    this.#stuck.finish();
    for (const shape of this.#shapes.values()) shape?.swarm.finish();
  }

  #show(
    { shape: { model, swarm } }: Station,
    it: Vehicle,
    glide: number,
    slot: number,
    light: string | null,
  ): Point {
    for (const key of ["x", "y", "angle"] as const) {
      it.off[key] *= 1 - glide;
      it[key] += it.off[key];
    }
    const [dx, dy] = [Math.cos(it.angle), Math.sin(it.angle)];
    const lane = (it.way && it.lanes[it.way.piece]) ?? 0;
    it.aside += (lane - it.aside) * glide;
    const [x, y] = [it.x - dy * it.aside, it.y + dx * it.aside];
    swarm.add(x, y, 0, "#ffffff", dx, dy);
    if (light) this.#lights.add(x, y, model.height + 0.1, light, dx, dy);
    if (light === RED) {
      // Seen from far away and in the plan, too.
      const size = Math.max(model.width, model.length) * 1.3;
      this.#stuck.add(x, y, 0.012, RED, dx * size, dy * size);
    }
    if (slot < 0) return { x, y };
    const [front, z] = model.carries;
    const [x0, y0] = [x + dx * front, y + dy * front];
    this.loads.set(slot, { x: x0, y: y0, z, dx, dy, tall: 1 });
    return { x, y };
  }

  dispose() {
    this.#lights.dispose();
    this.#stuck.dispose();
    for (const shape of this.#shapes.values()) shape?.swarm.dispose();
  }
}

/** Turned to the front, and as large as it is or may be. */
function fitted(model: Model, turn: number): Model {
  const { geometry, isReal } = model;
  const isAcross = turn % 180 !== 0;
  geometry.rotateZ((-turn * Math.PI) / 180);
  const [width, length] = isAcross
    ? [model.length, model.width]
    : [model.width, model.length];
  const long = Math.max(width, length);
  const isFine = isReal || (long >= SIZES.least && long <= SIZES.most);
  const size = isFine ? 1 : SIZES.usual / long;
  geometry.scale(size, size, size);
  const [front, up] = model.carries;
  return {
    ...{ ...model, height: model.height * size },
    ...{ width: width * size, length: length * size },
    carries: [front * size, up * size],
  };
}

const isHome = ({ middle }: Station, { way, to }: Vehicle) =>
  way === null && isAt(to, middle);

const placeOf = (station: Station, it: Vehicle) =>
  `${station.block.id} ${it.to.x.toFixed(2)} ${it.to.y.toFixed(2)}`;

/** Half of the vehicle, or less on a short way. */
const insetOf = ({ shape }: Station, way: Path) =>
  Math.min(shape.model.width / 2, way.length / 2);

/** It begins something else. */
function next(
  station: Station,
  old: Vehicle | undefined,
  now: Pick<Vehicle, "phase" | "link" | "from" | "to">,
  link: Line | undefined,
): Vehicle {
  const { phase, from, to } = now;
  let way: Path | null = null;
  let points: Point[] = [];
  if (phase === LOADED && link) ({ path: way, points } = link);
  if (phase === EMPTY) {
    const { plan = null } = station.block.vehicles ?? {};
    points = (plan && route(plan, from, to)) ?? [from, to];
    way = new Path(points);
  }
  const lanes = station.paths ? lanesOf(station.paths, points) : [];
  const stays = way === null && old?.way === null && isAt(old.to, to);
  // Without news of the last trip, it stands as somebody would who came here.
  const base =
    way === null && !(stays && phase === IDLE)
      ? standing(station, to, phase === HANDLING ? link?.path : undefined)
      : (old?.base ?? { ...to, angle: 0 });
  return {
    ...{ ...now, way, base, lanes, aside: old?.aside ?? 0 },
    beside: stays ? (old?.beside ?? -1) : -1,
    ...{ x: old?.x ?? Number.NaN, y: old?.y ?? Number.NaN },
    angle: old?.angle ?? 0,
    off: { x: Number.NaN, y: Number.NaN, angle: Number.NaN },
  };
}

/** The place and direction of somebody who loads or unloads here. */
function standing(station: Station, at: Point, link: Path | undefined) {
  const all = station.links.filter((it) => !link || it.path === link);
  const arrives = all.find(({ last }) => isAt(last, at));
  const leaves = all.find(({ first }) => isAt(first, at));
  const path = (arrives ?? leaves)?.path;
  if (!path) return { ...at, angle: 0 };
  path.find(arrives ? 1 : 0, insetOf(station, path));
  const angle = Math.atan2(path.dy, path.dx);
  // It faces the object in both cases.
  return { x: path.x, y: path.y, angle: arrives ? angle : angle + Math.PI };
}

/** Works out where it should be. False if there is no room to show it. */
function locate(station: Station, it: Vehicle, share: number): boolean {
  const { model } = station.shape;
  const before = { x: it.x, y: it.y, angle: it.angle };
  if (it.way) {
    if (station.paths) {
      const { length } = it.way;
      it.way.findAt(middleOf(share, length, model.width / 2));
    } else it.way.find(share, insetOf(station, it.way));
    it.x = it.way.x;
    it.y = it.way.y;
    it.angle = Math.atan2(it.way.dy, it.way.dx);
  } else if (isHome(station, it)) {
    const spot = station.parking[it.beside];
    if (!spot) return false;
    [it.x, it.y, it.angle] = [spot.x, spot.y, 0];
  } else {
    const aside = sideways(it.beside % ROW) * (model.length + GAP);
    const { x, y, angle } = it.base;
    it.x = x - Math.sin(angle) * aside;
    it.y = y + Math.cos(angle) * aside;
    it.angle = angle;
  }
  // What changed goes over smoothly, and from then on it is where it belongs.
  if (!Number.isNaN(it.off.x)) {
    // In a bend, it still points a bit in the old direction.
    it.off.angle += turned(before.angle - it.off.angle - it.angle);
    it.off.angle = turned(it.off.angle);
  } else {
    const isNew = Number.isNaN(before.x);
    it.off = isNew
      ? { x: 0, y: 0, angle: 0 }
      : {
          ...{ x: before.x - it.x, y: before.y - it.y },
          angle: turned(before.angle - it.angle),
        };
  }
  return true;
}
