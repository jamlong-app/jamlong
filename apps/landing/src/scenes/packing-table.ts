import { averageWait, type Order, WORKDAY } from "../simulation/workday";
import { drawFloor, type Point, penOf } from "./canvas";
import { top } from "./sprites";

const WIDE = 13.4;
const HIGH = 3.6;
const BELT_Y = 1.8;
const TABLE = { x: 8.9, y: 1.9 };
const BELT_END = 6.3;
/** Metres between two boxes in line. */
const GAP = 0.66;
const IN_ROW = Math.floor((BELT_END - 0.3) / GAP);

/** Where a box waits: on the belt, and next to it when the belt is full. */
function slot(place: number): Point {
  if (place < IN_ROW) return [BELT_END - 0.36 - place * GAP, BELT_Y];
  const rest = place - IN_ROW;
  const row = Math.floor(rest / IN_ROW);
  const side = row % 2 ? 1 : -1;
  const shift = row % 4 > 1 ? 0.12 : 0;
  return [
    BELT_END - 0.5 - (rest % IN_ROW) * GAP - shift,
    BELT_Y + side * (0.95 + Math.floor(row / 2) * 0.52),
  ];
}

/** One packing table from above, which plays one simulated day and stops. */
export class PackingTable {
  minute = 0;
  private orders: Order[] = [];
  private boxes = new Map<number, Point>();

  /** @param pace Minutes of the day for each second. */
  constructor(private pace: number) {}

  play(orders: Order[]) {
    this.orders = orders;
    this.minute = 0;
    this.boxes.clear();
  }
  step(dt: number) {
    this.minute = Math.min(WORKDAY, this.minute + dt * this.pace);
  }
  finish() {
    this.minute = WORKDAY;
  }
  get done() {
    return this.minute >= WORKDAY;
  }
  get wait() {
    return averageWait(this.orders, this.minute);
  }

  draw(canvas: HTMLCanvasElement, dt: number, still: boolean) {
    const pen = penOf(canvas);
    if (!pen) return;
    drawFloor(pen, canvas);
    if (!top.ready) return;
    const scale = canvas.clientWidth / WIDE;
    const put = (piece: string, x: number, y: number) =>
      top.stamp(pen, piece, x * scale, (HIGH - y) * scale, scale);

    const goals = this.goals();
    const pull = still ? 1 : 1 - Math.exp(-dt * Math.max(7, this.pace * 0.7));
    let late = 0;
    for (const [id, [x, y]] of goals) {
      const enters: Point = [-0.5 - GAP * late, BELT_Y];
      const box = this.boxes.get(id) ?? (still ? [x, y] : enters);
      if (!this.boxes.has(id)) late++;
      const next: Point = [
        box[0] + (x - box[0]) * pull,
        box[1] + (y - box[1]) * pull,
      ];
      this.boxes.set(id, next);
    }
    for (const id of this.boxes.keys())
      if (!goals.has(id)) this.boxes.delete(id);

    const works = this.orders.some(
      ({ starts, done }) => starts <= this.minute && done > this.minute,
    );
    const pose = works ? Math.floor(this.minute * 2.1) % 4 : 0;
    for (const kind of ["s", "o"]) {
      for (let x = BELT_END - 6; x > -6; x -= 6) put(`belt.${kind}`, x, BELT_Y);
      put(`belt.${kind}`, TABLE.x + 1.25, TABLE.y + 0.05);
      put(`bench.${kind}`, TABLE.x, TABLE.y);
      put(`worker${pose}.${kind}`, TABLE.x - 0.1, TABLE.y - 0.83);
    }
    for (const kind of ["s", "o"]) {
      for (const at of this.boxes.values()) put(`carton.${kind}`, ...at);
    }
  }

  private goals() {
    const goals = new Map<number, Point>();
    let waiting = 0;
    this.orders.forEach(({ arrives, starts, done }, id) => {
      const since = this.minute - done;
      if (arrives > this.minute || since >= 14) return;
      if (starts > this.minute) goals.set(id, slot(waiting++));
      else if (since < 0) goals.set(id, [TABLE.x - 0.15, TABLE.y - 0.12]);
      else goals.set(id, [TABLE.x + 1.4 + since * 0.45, TABLE.y + 0.05]);
    });
    return goals;
  }
}
