import { EVENING, type Evening, type Shopper } from "../simulation/evening";
import {
  drawFloor,
  mix,
  type Pen,
  type Point,
  penOf,
  squareJoints,
} from "./canvas";
import { shop } from "./sprites";

/** The four lanes from below, in the order in which they open. */
const OPENS = [0, 2, 1, 3];
/** For each number of open checkouts: the lanes that a long line winds through. */
const WINDS: Record<number, number[]>[] = [
  {},
  { 0: [0, 1, 2, 3] },
  { 0: [0, 1], 2: [2, 3] },
  { 0: [0], 1: [1], 2: [2, 3] },
  { 0: [0], 1: [1], 2: [2], 3: [3] },
];
const HIGH = 7.7;
/** Metres of floor that one shopper with a cart takes in a line. */
const SPACE = 1.75;
const MINUTES_PER_SECOND = 0.5;
const STEPS = ["Unloading", "Scanning", "Paying", "Packing"];
const [UNLOADING, SCANNING, PAYING, PACKING] = [0, 1, 2, 3];

const laneY = (lane: number) => 1.6 + 1.86 * lane;
const deskY = (lane: number) => 0.96 + 1.86 * lane;

/** The shortest turn from one angle to another. */
const turnTo = (from: number, to: number) => {
  const d = (to - from) % (2 * Math.PI);
  if (d > Math.PI) return d - 2 * Math.PI;
  return d < -Math.PI ? d + 2 * Math.PI : d;
};

interface Goal {
  shopper: Shopper;
  x: number;
  y: number;
  /** Where the cart and the shopper point. */
  cart: number;
  face: number;
  /** At a checkout: the step, and how much of it is done. */
  step?: number;
  done: number;
  left?: boolean;
}
interface Person {
  x: number;
  y: number;
  cart: number;
  face: number;
  away: number;
  life: number;
  goal: Goal;
}
interface Place {
  wide: number;
  desk: number;
  first: number;
  inRow: number;
}

/** The checkouts of a supermarket from above, for one simulated evening. */
export class Checkouts {
  minute = 0;
  waiting = 0;
  private evening?: Evening;
  private open = 2;
  private people = new Map<number, Person>();
  private going: Person[] = [];
  private busy = new Map<number, Goal>();
  private seconds = 0;
  private pause = 0;
  private hurry = 0;
  private jump = true;

  /** Plays an evening from shortly before its longest line. */
  start(evening: Evening, open: number) {
    this.show(evening, open);
    const longest = Math.max(...evening.line.map(([, waiting]) => waiting));
    const at = evening.line.find(([, waiting]) => waiting === longest)?.[0];
    this.minute = Math.max(20, Math.min((at ?? 0) - 12, 130));
    this.jump = true;
  }

  /** Changes the evening under way: everybody walks to their new place. */
  change(evening: Evening, open: number) {
    this.show(evening, open);
    if (this.minute < 75) this.minute = 75;
    if (this.minute > 150) this.minute = 110;
    this.hurry = 1.2;
  }

  private show(evening: Evening, open: number) {
    this.evening = evening;
    this.open = open;
  }

  step(dt: number) {
    this.seconds += dt;
    this.hurry -= dt;
    this.minute = Math.min(EVENING, this.minute + dt * MINUTES_PER_SECOND);
    if (this.minute < EVENING) return;
    this.pause += dt;
    if (this.pause < 2) return;
    this.pause = 0;
    this.minute = 0;
    this.people.clear();
  }

  draw(canvas: HTMLCanvasElement, dt: number, still: boolean) {
    const pen = penOf(canvas);
    if (!pen || !this.evening) return;
    const wide = canvas.clientWidth > 560 ? 18 : 12.6;
    const scale = canvas.clientWidth / wide;
    const desk = wide - 4.4;
    const first = desk - 3.75;
    const place: Place = {
      ...{ wide, desk, first },
      inRow: Math.floor((first - 0.3) / SPACE) + 1,
    };
    const goals = this.goals(place);
    drawFloor(pen, canvas, squareJoints(canvas, 2 * scale));
    if (!shop.ready) return;
    this.walk(goals, dt, still || this.jump, still, place);
    this.jump = false;

    const screen = (x: number, y: number): Point => [
      x * scale,
      (HIGH - y) * scale,
    ];
    const put = (piece: string, x: number, y: number, alpha = 1, size = 1) =>
      shop.stamp(pen, piece, ...screen(x, y), scale * size, alpha);
    const beat = Math.floor(this.seconds * 4);
    const isOpen = (lane: number) => OPENS.indexOf(lane) < this.open;
    const people = [...this.people.values(), ...this.going];
    for (const kind of ["s", "o"]) {
      for (const lane of OPENS) {
        put(`shopdesk.${kind}`, desk, deskY(lane));
        if (isOpen(lane)) {
          const scans = this.busy.get(lane)?.step === SCANNING;
          const pose = `shopk${scans ? beat % 4 : 0}.${kind}`;
          put(pose, desk + 0.02, deskY(lane) - 0.56);
        } else put(`shopgate.${kind}`, desk - 2, deskY(lane) + 0.66);
      }
      for (const one of people) {
        const x = one.x + 0.85 * Math.cos(one.cart);
        const y = one.y + 0.85 * Math.sin(one.cart);
        const cart = `shopc${inCart(one.goal)}`;
        turned(pen, cart, kind, screen(x, y), scale, one.cart, one.life);
      }
      for (const one of people) {
        const { step, shopper } = one.goal;
        const look = shopper.id % 5;
        const reaches = step !== undefined && step !== SCANNING;
        if (reaches && one.away < 0.35) {
          const hand = step === PAYING ? 0 : beat % 2;
          put(`shop${look}r${hand}.${kind}`, one.x, one.y, one.life);
        } else {
          const at = screen(one.x, one.y);
          turned(pen, `shop${look}`, kind, at, scale, one.face, one.life);
        }
      }
    }
    for (const lane of OPENS) {
      put(`shoplamp${isOpen(lane) ? 1 : 0}.o`, desk, deskY(lane));
      const goal = this.busy.get(lane);
      const one = goal && this.people.get(goal.shopper.id);
      if (!goal || !one) continue;
      for (const { piece, at } of goodsOf(goal, one, desk, deskY(lane))) {
        put(`${piece}.s`, ...at, 1, 1.2);
        put(`${piece}.o`, ...at, 1, 1.2);
      }
      if (goal.step === PAYING) {
        const at = screen(desk + 0.3, deskY(lane) + 0.25);
        dial(pen, at, Math.max(7, 0.2 * scale), goal.done);
      }
    }
    pen.font = `600 ${canvas.clientWidth > 560 ? 14 : 13}px Barlow, sans-serif`;
    pen.textBaseline = "middle";
    for (const lane of OPENS) {
      const step = this.busy.get(lane)?.step;
      const says = step === undefined ? "Free" : STEPS[step];
      pen.fillStyle = isOpen(lane) ? "#1d1f1b" : "#5c5f56";
      const at = screen(desk + 0.55, deskY(lane) - 0.56);
      pen.fillText(isOpen(lane) ? says : "Closed", ...at);
    }
  }

  /** Where everybody belongs at this minute. */
  private goals({ wide, desk, first, inRow }: Place) {
    const goals = new Map<number, Goal>();
    const inLine = new Map<number, number>();
    this.waiting = 0;
    this.busy.clear();
    for (const shopper of this.evening?.shoppers ?? []) {
      if (shopper.joins - 1.6 > this.minute) break;
      if (shopper.leaves + 1.8 < this.minute) continue;
      const lane = OPENS[shopper.checkout];
      const goal: Goal = {
        ...{ shopper, x: wide + 2.2, y: laneY(lane), cart: 0, face: 0 },
        done: 0,
      };
      goals.set(shopper.id, goal);
      if (this.minute < shopper.starts) {
        if (this.minute >= shopper.joins) this.waiting++;
        const ahead = inLine.get(lane) ?? 0;
        inLine.set(lane, ahead + 1);
        // A long line winds back through the lanes that are closed.
        const rows = WINDS[this.open][lane];
        const row = Math.floor(ahead / inRow);
        const at = ahead % inRow;
        goal.y = laneY(rows[Math.min(row, rows.length - 1)]);
        if (row >= rows.length) goal.x = -3 - (ahead - inRow * rows.length) / 2;
        else if (row % 2 === 0) goal.x = first - at * SPACE;
        else {
          goal.x = first + 0.1 - (inRow - 1 - at) * SPACE;
          goal.cart = goal.face = Math.PI;
        }
      } else if (this.minute < shopper.leaves) {
        let spent = this.minute - shopper.starts;
        let step = 0;
        while (step < 3 && spent >= shopper.steps[step]) {
          spent -= shopper.steps[step++];
        }
        goal.step = step;
        goal.done = Math.min(1, spent / shopper.steps[step]);
        goal.x = step === UNLOADING ? desk - 1.6 : desk + 0.3;
        goal.face = -Math.PI / 2;
        this.busy.set(lane, goal);
      } else goal.left = true;
    }
    return goals;
  }

  private walk(
    goals: Map<number, Goal>,
    dt: number,
    jump: boolean,
    still: boolean,
    { wide }: Place,
  ) {
    const quick = this.hurry > 0 ? 3 : 1;
    for (const [id, goal] of goals) {
      const from = jump ? goal : { x: -1.6, y: goal.y, cart: 0, face: 0 };
      const one: Person = this.people.get(id) ?? {
        ...{ x: from.x, y: from.y, cart: from.cart, face: from.face },
        ...{ away: 0, life: 1, goal },
      };
      this.people.set(id, one);
      const [dx, dy] = [goal.x - one.x, goal.y - one.y];
      const away = Math.hypot(dx, dy);
      const speed = Math.min(5.2 * quick, 0.6 + away * 4.5);
      const part = jump ? 1 : Math.min(1, (dt * speed) / (away || 1));
      one.x += dx * part;
      one.y += dy * part;
      const crosses = away > 0.35 && Math.abs(dy) > 0.12;
      const along = crosses ? Math.atan2(dy, dx) : goal.cart;
      const turn = jump ? 1 : 1 - Math.exp(-dt * 9);
      one.cart += turnTo(one.cart, along) * turn;
      one.face += turnTo(one.face, away > 0.35 ? along : goal.face) * turn;
      one.away = away;
      one.goal = goal;
    }
    for (const [id, one] of this.people) {
      if (goals.has(id)) continue;
      this.people.delete(id);
      if (!still && one.x < wide + 1) this.going.push(one);
    }
    for (const one of this.going) one.life -= dt * 2.5;
    this.going = still ? [] : this.going.filter(({ life }) => life > 0);
  }
}

/** How full the cart is, from 0 to 3. */
function inCart({ shopper, step, done, left }: Goal) {
  const full = shopper.goods > 26 ? 3 : shopper.goods > 11 ? 2 : 1;
  if (left || step === undefined) return full;
  if (step === UNLOADING) return Math.ceil(full * (1 - done));
  return step === PACKING ? Math.ceil(full * done * 0.99) : 0;
}

/** The goods on their way: out of the cart, over the scanner, and back. */
function goodsOf(goal: Goal, one: Person, desk: number, y: number) {
  const { step, done, shopper } = goal;
  const count = Math.max(2, Math.min(8, Math.ceil(shopper.goods / 2.5)));
  const cart: Point = [one.x + 0.85, one.y];
  const scanner = desk - 0.42;
  const goods: { piece: string; at: Point }[] = [];
  for (let i = 0; i < count; i++) {
    const belt: Point = [scanner - i * 0.2, y + (i % 2 ? 0.07 : -0.07)];
    const packed: Point = [
      desk + 0.68 + (i % 4) * 0.25,
      y + (i < 4 ? -0.13 : 0.12),
    ];
    let at = packed;
    if (step === UNLOADING) {
      const u = done * (count + 1) - i;
      if (u <= 0) continue;
      at = mix(cart, belt, u);
    } else if (step === SCANNING) {
      const u = done * count - i;
      at =
        u > 0
          ? mix([scanner, belt[1]], packed, u)
          : [Math.min(scanner, belt[0] + done * count * 0.2), belt[1]];
    } else if (step === PACKING) {
      const u = done * (count + 0.5) - i;
      if (u >= 1) continue;
      if (u > 0) at = mix(packed, cart, u);
    }
    goods.push({ piece: `shopg${(shopper.id * 3 + i * 5) % 8}`, at });
  }
  return goods;
}

/** A piece turned any way: the nearest of its eight pictures, turned a little.
 * Shadows are not turned, because the light stays where it is. */
function turned(
  pen: Pen,
  piece: string,
  kind: string,
  [x, y]: Point,
  scale: number,
  angle: number,
  alpha: number,
) {
  const eighth = Math.PI / 4;
  const nearest = Math.round(angle / eighth);
  const name = `${piece}h${((nearest % 8) + 8) % 8}.${kind}`;
  pen.save();
  pen.translate(x, y);
  if (kind === "o") pen.rotate(nearest * eighth - angle);
  shop.stamp(pen, name, 0, 0, scale, alpha);
  pen.restore();
}

/** A small clock that fills up while somebody pays. */
function dial(pen: Pen, [x, y]: Point, radius: number, done: number) {
  pen.fillStyle = "#1d1f1b";
  pen.beginPath();
  pen.arc(x, y, radius + 2, 0, 2 * Math.PI);
  pen.fill();
  pen.fillStyle = "#f2b90f";
  pen.beginPath();
  pen.moveTo(x, y);
  pen.arc(x, y, radius, -Math.PI / 2, (done * 2 - 0.5) * Math.PI);
  pen.fill();
}
