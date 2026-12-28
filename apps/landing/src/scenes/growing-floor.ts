import { Angle, forklift } from "./angle";
import { drawFloor, ease, type Point, penOf } from "./canvas";
import { Way } from "./way";

// The conveyor runs along y = 4, and boxes on it are 0.55 m above the floor.
const BELT = { y: 4, z: 0.55 };
const LINE_ENDS = 9.6;
const GAP = 0.66;
const TABLES = [
  { key: "table1", y: 4 },
  { key: "table2", y: 7.4 },
] as const;
const TABLE_X = 12.2;
const ROBOT_TAKES = 19.1;
const PALLET_HOLDS = 8;
/** Boxes in line when the page jumps to a prompt. */
const IN_LINE = [3, 8, 5, 3];
const DOWN = -Math.PI / 2;
const [CARTONS, TOTES] = ["c", "t"];

/** A forklift brings full pallets from the robot to the trailer. */
const TO_TRAILER = (() => {
  const [pallet, turn, trailer]: Point[] = [
    [22.75, 4.4],
    [24.9, 2.7],
    [27, 4],
  ];
  const out: Point[][] = [
    [pallet, [23.6, 4.4]],
    [[23.6, 4.4], [24.9, 4.4], turn],
  ];
  const back: Point[][] = [
    [turn, [24.9, 4.4], [23.6, 4.4]],
    [[23.6, 4.4], pallet],
  ];
  const load = CARTONS;
  return new Way([
    {
      ...{ at: pallet, heading: Math.PI, seconds: 0.8 },
      ...{ before: "", after: load },
    },
    { along: out, backwards: true, load, seconds: 1.3 },
    {
      along: [
        [turn, [24.9, 4], [26.1, 4]],
        [[26.1, 4], trailer],
      ],
      ...{ load, seconds: 1.3 },
    },
    { at: trailer, heading: 0, before: load, after: "", seconds: 0.7 },
    {
      along: [
        [trailer, [26.1, 4]],
        [[26.1, 4], [24.9, 4], turn],
      ],
      ...{ backwards: true, load: "", seconds: 1.2 },
    },
    { along: back, load: "", seconds: 1.3 },
  ]);
})();

/** A forklift brings goods from the rack to the conveyor. */
const TO_CONVEYOR = (() => {
  const [rack, aside, start]: Point[] = [
    [6.2, 8.5],
    [7.6, 6.7],
    [0.2, 6.1],
  ];
  const load = TOTES;
  return new Way([
    { at: rack, heading: -DOWN, before: "", after: load, seconds: 1 },
    {
      along: [[rack, [6.2, 6.7], aside]],
      ...{ backwards: true, load, seconds: 1.4 },
    },
    {
      along: [
        [aside, [2, 6.7]],
        [[2, 6.7], [0.2, 6.7], start],
      ],
      ...{ load, seconds: 2.4 },
    },
    { at: start, heading: DOWN, before: load, after: "", seconds: 1 },
    {
      along: [
        [start, [0.2, 7.4], [1.8, 7.4]],
        [
          [1.8, 7.4],
          [7.6, 7.4],
        ],
      ],
      ...{ backwards: true, load: "", seconds: 2.6 },
    },
    { along: [[[7.6, 7.4], [6.2, 7.4], rack]], load: "", seconds: 1.1 },
  ]);
})();

type Part =
  | "conveyor"
  | "table1"
  | "wayOut"
  | "dock"
  | "table2"
  | "robot"
  | "loader"
  | "rack"
  | "feeder";

/** What each prompt adds, and how many seconds later it lands. */
const ADDS: Partial<Record<Part, number>>[] = [
  { conveyor: 0, table1: 0.25, wayOut: 0.5, dock: 0.75 },
  { table2: 0.1 },
  { robot: 0.3, loader: 0.6 },
  { rack: 0.1, feeder: 0.6 },
];

interface Box {
  state: "waiting" | "packing" | "out";
  x: number;
  y: number;
  z: number;
  work: number;
}

/** The floor that the agent builds, one prompt after the other. */
export class GrowingFloor {
  /** The last prompt that was carried out, or -1 for an empty floor. */
  prompt = -1;
  line: Point = [0, 0];
  private seconds = 0;
  private added: Partial<Record<Part, number>> = {};
  private boxes: Box[] = [];
  private packing: (Box | null)[] = [null, null];
  private nextBox = 0;
  private arm = { out: 0, holds: false };
  private stacked = 0;
  private pallet = 1;
  /** Seconds into the way to the trailer, or -1. */
  private loading = -1;

  clear() {
    this.prompt = -1;
    this.added = {};
    this.boxes = [];
  }

  /** Carries out a prompt. Without `live`, it is as if it was done long ago. */
  carryOut(prompt: number, live: boolean) {
    if (!live) {
      this.added = {};
      this.nextBox = 0;
      this.packing = [null, null];
      this.arm = { out: 0, holds: false };
      this.stacked = 0;
      this.loading = -1;
      this.pallet = 1;
      this.boxes = Array.from({ length: IN_LINE[prompt] }, (_, i) =>
        this.newBox(LINE_ENDS - i * GAP),
      );
    }
    this.prompt = prompt;
    for (const parts of ADDS.slice(0, prompt + 1)) {
      for (const [part, delay] of Object.entries(parts)) {
        const lands = live || prompt === 0 ? this.seconds + delay : -9;
        this.added[part as Part] ??= lands;
      }
    }
    // The shorter conveyor has no place for boxes beyond the robot.
    if (prompt === 2 && live) {
      this.boxes = this.boxes.filter(
        ({ state, x }) => state !== "out" || x < 19,
      );
    }
  }

  get waiting() {
    return this.boxes.filter(({ state }) => state === "waiting").length;
  }

  private newBox = (x: number): Box => ({
    ...{ state: "waiting", x, y: BELT.y, z: BELT.z, work: 0 },
  });
  private works(part: Part) {
    return this.seconds > (this.added[part] ?? Infinity) + 0.7;
  }

  step(dt: number) {
    this.seconds += dt;
    this.nextBox -= dt;
    const line = this.boxes.filter(({ state }) => state === "waiting");
    if (this.works("conveyor") && this.nextBox <= 0 && line.length < 14) {
      this.boxes.push(this.newBox(0.9));
      this.nextBox = 0.9;
    }
    line.forEach((box, i) => {
      box.x = Math.min(box.x + dt * 3.4, LINE_ENDS - i * GAP);
    });
    this.pack(dt);

    const out = this.boxes
      .filter(({ state }) => state === "out")
      .sort((a, b) => b.x - a.x);
    out.forEach((box, i) => {
      const end = this.prompt >= 2 ? ROBOT_TAKES - i * GAP : 99;
      box.y += (BELT.y - box.y) * Math.min(1, dt * (box.x > 13.4 ? 9 : 2));
      box.z += (BELT.z - box.z) * Math.min(1, dt * 5);
      if (box.x <= end) box.x = Math.min(box.x + dt * 2.6, end);
    });
    this.boxes = this.boxes.filter(({ state, x }) => state !== "out" || x < 28);
    if (this.works("robot")) this.stack(dt, out[0]);
  }

  private pack(dt: number) {
    TABLES.forEach(({ key, y }, i) => {
      const box = this.packing[i];
      if (box) {
        const pull = Math.min(1, dt * 9);
        box.work -= dt;
        box.x += (12.05 - box.x) * pull;
        box.y += (y - 0.12 - box.y) * pull;
        box.z += (0.9 - box.z) * pull;
        if (box.work <= 0) {
          box.state = "out";
          this.packing[i] = null;
        }
      }
      if (this.packing[i] || !this.works(key)) return;
      const first = this.boxes.find(({ state }) => state === "waiting");
      if (!first || first.x <= 9.3) return;
      first.state = "packing";
      first.work = 1.5;
      this.packing[i] = first;
    });
  }

  /** The robot fills a pallet, and a forklift takes it to the trailer. */
  private stack(dt: number, first?: Box) {
    const { arm } = this;
    const room = this.stacked < PALLET_HOLDS && this.pallet >= 1;
    if (arm.holds) {
      arm.out = Math.min(1, arm.out + dt * 3.2);
      if (arm.out === 1) {
        arm.holds = false;
        this.stacked++;
      }
    } else if (arm.out > 0) arm.out = Math.max(0, arm.out - dt * 3.2);
    else if (first && first.x > ROBOT_TAKES - 0.05 && room) {
      arm.holds = true;
      this.boxes = this.boxes.filter((box) => box !== first);
    }

    const full = this.stacked >= PALLET_HOLDS;
    if (full && this.loading < 0 && this.works("loader")) this.loading = 0;
    if (this.loading >= 0) {
      const before = this.loading;
      this.loading += dt;
      if (before < 0.4 && this.loading >= 0.4) this.stacked = this.pallet = 0;
      if (this.loading >= TO_TRAILER.seconds) this.loading = -1;
    }
    if (this.loading < 0 || this.loading > 1.4) {
      this.pallet = Math.min(1, this.pallet + dt * 2);
    }
  }

  /** @param left Pixels at the left that the chat covers. */
  draw(canvas: HTMLCanvasElement, still: boolean, left: number) {
    const pen = penOf(canvas);
    if (!pen) return;
    const { clientWidth: width, clientHeight: height } = canvas;
    const room = width - left;
    const scale = Math.min((room - 16) / 29.6, height / 17);
    const view = new Angle(
      [left + room / 2 - 11.6 * scale, height * 0.54 + 5.9 * scale],
      scale,
    );
    const joints: [Point, Point][] = [];
    for (let x = -24; x < 48; x += 6)
      joints.push([view.at(x, -30), view.at(x, 40)]);
    for (let y = -24; y < 40; y += 6)
      joints.push([view.at(-40, y), view.at(60, y)]);
    drawFloor(pen, canvas, joints);

    const landed = (part: Part) => {
      const at = this.added[part];
      if (at === undefined) return 0;
      return still ? 1 : ease((this.seconds - at) / 0.6);
    };
    const put = (part: Part, piece: string, x: number, y: number, near = 0) => {
      const u = landed(part);
      const alpha = Math.min(1, u * 1.6);
      if (u > 0) view.put(piece, x, y, 4 * (1 - u), alpha, near);
    };
    const drive = (
      part: Part,
      { x, y, load, heading }: ReturnType<Way["at"]>,
    ) => put(part, forklift(load, heading), x, y);

    put("rack", "rack", -1.4, 11.2, -4);
    put("dock", "dock", 28, 4, -1);
    put("conveyor", "belt9", 1, 4, -3);
    TABLES.forEach(({ key, y }, i) => {
      const pose = Math.floor(this.seconds * 5 + i) % 4;
      put(key, `desk${this.packing[i] ? pose : 0}`, TABLE_X, y);
    });
    if (this.prompt < 2) {
      put("wayOut", "belt9", 13.9, 4, -3);
      put("wayOut", "belt4", 22.9, 4, -2);
    } else {
      put("wayOut", "belt4", 14.8, 4, -2);
      const { holds, out } = this.arm;
      put(
        "robot",
        `robot${holds ? "h" : "e"}${Math.round(out * 12)}`,
        20.2,
        5.6,
      );
      const pallet = Math.min(this.pallet, landed("robot"));
      if (pallet > 0) view.put("pallet", 21.54, 4.4, 0, pallet, -0.5);
      for (let i = 0; i < this.stacked; i++) {
        const layer = Math.floor(i / 4);
        const x = 21.24 + (i % 2) * 0.6;
        const y = 4.6 - (Math.floor(i / 2) % 2) * 0.4;
        const near = 0.3 + i * 0.01 + layer * 0.5;
        view.put("carton", x, y, 0.15 + layer * 0.34, 1, near);
      }
    }
    if (landed("conveyor") === 1) {
      for (const { x, y, z, state } of this.boxes) {
        const alpha = x > 27 ? Math.max(0, 28 - x) : 1;
        view.put("carton", x, y, z, alpha, state === "packing" ? 0.45 : 0.6);
      }
    }
    drive("loader", TO_TRAILER.at(Math.max(0, this.loading)));
    drive("feeder", TO_CONVEYOR.at(this.seconds));
    view.draw(pen);
    this.line = view.at(9.6, 0.7);
  }
}
