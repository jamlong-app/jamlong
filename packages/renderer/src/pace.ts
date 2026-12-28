// Finds out how many orders this computer can draw. No fixed number suits both a
// graphics card and a computer without one (`docs/LIMITS.md`).

/** Time over which frames are averaged, in ms. */
const WINDOW = 1000;
/** Average ms between two frames: too slow above the first, good below the second. */
const SLOW = 25;
const GOOD = 20;
/** Work of the page for each frame, in ms, that leaves room for more. */
const EASY = 10;
/** Fewer orders than this would not say anything about the model any more. */
const LEAST = 500;
/** Above this the engine has its own limit. */
const MOST = 100_000;
/** If fewer orders do not make frames this much shorter, something else is slow. */
const HELPS = 0.9;
/** Good windows before it tries more, and slow ones before it tries fewer again. */
const PATIENCE = 5;
const MOST_PATIENCE = 60;
const REST = 30;

export class Pace {
  /** The most orders to draw. Null as long as there is no reason for a limit. */
  most: number | null = null;
  #time = 0;
  #frames = 0;
  #work = 0;
  /** Windows to wait before the next change. */
  #rest = 0;
  #good = 0;
  #patience = PATIENCE;
  #pause = REST;
  /** What it was before orders were taken away, to see if that helped. */
  #before: { most: number | null; frame: number } | null = null;

  /**
   * One frame: ms since the last one, ms of work for the page, and how many
   * orders it had. True if `most` has changed.
   */
  add(ms: number, work: number, orders: number): boolean {
    // A hidden page draws nothing for a while. That says nothing.
    if (ms > WINDOW) return false;
    this.#time += ms;
    this.#work += work;
    this.#frames++;
    if (this.#time < WINDOW) return false;
    const frame = this.#time / this.#frames;
    const effort = this.#work / this.#frames;
    [this.#time, this.#work, this.#frames] = [0, 0, 0];
    const old = this.most;
    this.#decide(frame, effort, orders);
    return this.most !== old;
  }

  #decide(frame: number, effort: number, orders: number) {
    const before = this.#before;
    this.#before = null;
    if (before && frame > before.frame * HELPS) {
      this.most = before.most;
      this.#rest = this.#pause;
      this.#pause *= 2;
      return;
    }
    if (this.#rest > 0) {
      this.#rest--;
      return;
    }
    if (frame > SLOW) {
      this.#good = 0;
      const now = Math.min(this.most ?? MOST, orders);
      if (now <= LEAST) return;
      this.#before = { most: this.most, frame };
      this.most = Math.max(LEAST, Math.floor(now / 2));
      return;
    }
    if (this.most === null || frame > GOOD || effort > EASY) {
      this.#good = 0;
      return;
    }
    this.#good++;
    if (this.#good < this.#patience) return;
    this.#good = 0;
    // If this was too much, it takes longer until the next try.
    this.#patience = Math.min(MOST_PATIENCE, this.#patience * 2);
    this.most = this.most * 2 >= MOST ? null : this.most * 2;
  }
}
