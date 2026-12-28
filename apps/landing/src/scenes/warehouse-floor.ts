import warehouseMap from "../assets/sprites/warehouse.json";
import type { Fleet } from "../fleets";
import { Angle, forklift } from "./angle";
import { drawFloor, ease, type Point, penOf } from "./canvas";
import { warehouse } from "./sprites";
import { type Spot, Way } from "./way";

const UP = Math.PI / 2;
const AISLES = [0, 1, 2, 3, 4, 5].map((i) => 4 + 4.4 * i);
/** Where the four docks are, along the side. */
const DOCKS = [-8, -3.4, 4.4, 9];
/** Forklifts that share one aisle or dock at most. */
const SHARE = 3;
const WRAPPED = "w";
const CARTONS = "c";

/** Fetch a pallet, back up, turn, put it down, and take another one back. */
const ROUND = (() => {
  const [fetch, corner, turn]: Point[] = [
    [1.1, -7.6],
    [1.1, -2.9],
    [0, 1.5],
  ];
  const [shelf, back, drop]: Point[] = [
    [0, 4.4],
    [-1.1, -2.9],
    [-1.1, -7.6],
  ];
  const lean = Math.atan2(2.1, 1.1);
  const stop = (at: Point, heading: number, seconds: number) => ({
    ...{ at, heading, seconds },
  });
  const [w, c] = [WRAPPED, CARTONS];
  return new Way([
    { ...stop(fetch, -UP, 0.9), before: "", after: w },
    { along: [[fetch, corner]], backwards: true, load: w, seconds: 1.6 },
    { ...stop(corner, -UP, 1.8), before: w, after: w },
    {
      along: [[corner, [1.1, -0.6], turn]],
      ...{ backwards: true, load: w, seconds: 1.6 },
    },
    { ...stop(turn, -lean, 1.2), turn: lean + UP, before: w, after: w },
    { along: [[turn, shelf]], load: w, seconds: 1.1 },
    { ...stop(shelf, UP, 0.9), before: w, after: c },
    { along: [[shelf, turn]], backwards: true, load: c, seconds: 1.1 },
    { ...stop(turn, UP, 1.2), turn: UP + lean, before: c, after: c },
    { along: [[turn, [-1.1, -0.6], back]], load: c, seconds: 1.5 },
    { ...stop(back, -UP, 1), before: c, after: c },
    { along: [[back, drop]], load: c, seconds: 2 },
    { ...stop(drop, -UP, 2.9), before: c, after: "" },
    {
      along: [
        [drop, [-1.1, -6.4], [0, -5.9]],
        [
          [0, -5.9],
          [1.1, -5.4],
          [1.1, -4.5],
        ],
      ],
      ...{ backwards: true, load: "", seconds: 1.6 },
    },
    { along: [[[1.1, -4.5], fetch]], load: "", seconds: 1.3 },
  ]);
})();

interface Pile {
  id: string;
  x: number;
  y: number;
  piece: string;
  /** From 0, not there, to 1, on the floor. */
  shown: number;
}

/** The Warehouse template with one fleet, as it stands on average. */
export class WarehouseFloor {
  /** Where the plates point to, on the canvas. */
  spots?: Record<"putAway" | "load" | "cranes" | "parked", Point>;
  private seconds = 0;
  private drivers: { place: number; ahead: number }[] = [];
  private goal: Omit<Pile, "shown">[] = [];
  private piles: Pile[] = [];
  private parked = 0;

  show(size: number, fleet: Fleet) {
    this.parked = fleet.parked;
    const places = AISLES.length + DOCKS.length;
    this.drivers = Array.from({ length: size - fleet.parked }, (_, i) => {
      const place = (i * 3) % places;
      const round = Math.floor(i / places) + ((place * 0.37) % 1);
      return { place, ahead: (round * ROUND.seconds) / SHARE };
    });
    const pile = (count: number, side: number, pieces: string[]) =>
      Array.from({ length: count }, (_, i) => ({
        id: `${side}/${i}`,
        x: AISLES[(i * 5 + 2) % AISLES.length] + side,
        y: -9.45 - Math.floor(i / AISLES.length) * 1.36,
        piece: `${pieces[(i * 7) % 3]}90`,
      }));
    this.goal = [
      ...pile(fleet.toPutAway, 1.1, ["wrapped", "totes", "wrapped"]),
      ...pile(fleet.toLoad, -1.1, ["cartons", "cartonsb", "cartons"]),
    ];
  }

  draw(canvas: HTMLCanvasElement, dt: number, still: boolean) {
    const pen = penOf(canvas);
    if (!pen) return;
    if (!still) this.seconds += dt * 1.5;
    const { clientWidth: width, clientHeight: height } = canvas;
    const { ppm, w, h, ax, ay } = warehouseMap;
    // The picture covers the canvas. A narrow one shows more of the aisles.
    const scale = Math.max(width / 51, height / 27);
    const k = scale / ppm;
    const left = (width - w * k) * (width < 700 ? 0.42 : 0.5);
    const above = height - h * k;
    drawFloor(pen, canvas);
    if (warehouse.ready && warehouse.image) {
      pen.drawImage(warehouse.image, left, above, w * k, h * k);
    }

    const view = new Angle([left + ax * k, above + ay * k], scale);
    this.movePiles(still ? 1 : dt * 2.4, still);
    for (const { piece, x, y, shown } of this.piles) {
      const alpha = Math.min(1, shown * 2);
      if (shown > 0) view.put(piece, x, y, 3 * (1 - ease(shown)), alpha);
    }
    for (const driver of this.drivers) {
      const { x, y, heading, load } = this.where(driver);
      view.put(forklift(load, heading), x, y);
    }
    for (const y of DOCKS) {
      view.put("wrapped0", 28.9, y + 1.1);
      view.put("cartons0", 28.9, y - 1.1);
    }
    for (let i = 0; i < this.parked; i++) {
      const x = i < 6 ? -3 : -7.4;
      view.put(forklift("", Math.PI), x, 3.2 - (i % 6) * 1.8);
    }
    view.draw(pen);
    this.spots = {
      putAway: view.at(27.2, -9.5, 0.4),
      load: view.at(2.4, -9.2, 1.4),
      cranes: view.at(15, 9, 7),
      parked: view.at(-3, 3.2, 2.6),
    };
  }

  private where({ place, ahead }: { place: number; ahead: number }): Spot {
    const spot = ROUND.at(this.seconds + ahead);
    if (place < AISLES.length) return { ...spot, x: AISLES[place] + spot.x };
    // At a dock the round lies on its side: goods go out, and others come in.
    const swapped: Record<string, string> = {
      ...{ [WRAPPED]: CARTONS, [CARTONS]: WRAPPED },
    };
    return {
      x: 38.15 + spot.y,
      y: DOCKS[place - AISLES.length] - spot.x,
      heading: spot.heading - UP,
      load: swapped[spot.load] ?? "",
    };
  }

  /** New pallets come down one after the other, others go. */
  private movePiles(step: number, still: boolean) {
    const there = new Set(this.piles.map(({ id }) => id));
    this.goal.forEach((pile, i) => {
      if (there.has(pile.id)) return;
      this.piles.push({ ...pile, shown: still ? 0 : -i * 0.05 });
    });
    const wanted = new Set(this.goal.map(({ id }) => id));
    for (const pile of this.piles) {
      pile.shown = wanted.has(pile.id)
        ? Math.min(1, pile.shown + step)
        : Math.min(1, pile.shown) - step;
    }
    this.piles = this.piles.filter(
      ({ id, shown }) => shown > 0 || wanted.has(id),
    );
  }
}
