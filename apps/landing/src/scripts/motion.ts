// What moves, and when: only what is on the screen, and only while the visitor
// wants motion. The pause button of the first screen stops the whole page.

const calmly = matchMedia("(prefers-reduced-motion: reduce)");
const connection = (navigator as { connection?: { saveData?: boolean } })
  .connection;

let playing = !calmly.matches && !connection?.saveData;
const changed = new Set<() => void>();

export const isPlaying = () => playing;
export const isCalm = () => calmly.matches;
export function setPlaying(on: boolean) {
  playing = on;
  for (const tell of changed) tell();
}
export function onPlaying(tell: () => void) {
  changed.add(tell);
  tell();
}
calmly.addEventListener("change", () => setPlaying(!calmly.matches));

/* On the screen */

const visible = new Set<Element>();
const watcher = new IntersectionObserver((entries) => {
  for (const { target, isIntersecting } of entries) {
    if (isIntersecting) visible.add(target);
    else visible.delete(target);
  }
  for (const update of films) update();
});

/** Calls back once, when one of the elements is less than two screens away. */
export function whenNear(elements: Element[], act: () => void) {
  const near = new IntersectionObserver(
    (entries) => {
      if (!entries.some(({ isIntersecting }) => isIntersecting)) return;
      near.disconnect();
      act();
    },
    { rootMargin: "1600px 0px" },
  );
  for (const element of elements) near.observe(element);
}

/* Films */

const films = new Set<() => void>();
// The first picture comes first, and then the films.
const loaded = new Promise<void>((done) => {
  if (document.readyState === "complete") done();
  else addEventListener("load", () => done(), { once: true });
});

/** Plays a film while it can be seen. Returns what to call if `wanted` changes. */
export function playFilm(film: HTMLVideoElement, wanted = () => true) {
  film.muted = true;
  const update = async () => {
    await loaded;
    if (playing && visible.has(film) && wanted()) {
      film.play().catch(() => {}); // The browser may refuse, to save power.
    } else film.pause();
  };
  films.add(update);
  watcher.observe(film);
  onPlaying(update);
  return update;
}

/* Drawings */

type Draw = (seconds: number, still: boolean) => void;
const drawings = new Map<Element, Draw>();
let last = 0;

/** Draws again for every frame while the element can be seen. */
export function drawWhileVisible(element: Element, draw: Draw) {
  drawings.set(element, draw);
  watcher.observe(element);
  if (drawings.size === 1) requestAnimationFrame(frame);
}
function frame(now: number) {
  const seconds = Math.min(0.05, (now - last) / 1000);
  last = now;
  for (const [element, draw] of drawings) {
    if (visible.has(element)) draw(seconds, !playing);
  }
  requestAnimationFrame(frame);
}
