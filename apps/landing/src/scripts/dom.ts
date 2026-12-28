import type { Point } from "../scenes/canvas";

/** The one element that a script needs. A missing one is a mistake here. */
export function find<E extends Element = HTMLElement>(
  selector: string,
  inside: ParentNode = document,
): E {
  const element = inside.querySelector<E>(selector);
  if (!element) throw new Error(`The page has no ${selector}`);
  return element;
}
export const findAll = <E extends Element = HTMLElement>(
  selector: string,
  inside: ParentNode = document,
) => [...inside.querySelectorAll<E>(selector)];

/** Changes a text only if it is another one. */
export function say(element: Element, text: string | number) {
  if (element.textContent !== String(text)) element.textContent = String(text);
}

/** Presses one button of a row, and lets the others go. */
export function press(buttons: Element[], pressed: Element | undefined) {
  for (const button of buttons) {
    button.setAttribute("aria-pressed", String(button === pressed));
  }
}

/** Puts a plate above a point of a drawing, and keeps it inside. */
export function pin(plate: HTMLElement, inside: HTMLElement, [x, y]: Point) {
  const half = plate.offsetWidth / 2 + 8;
  const left = Math.max(half, Math.min(inside.clientWidth - half, x));
  const top = Math.max(plate.offsetHeight + 8, y);
  plate.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px) translate(-50%, -100%)`;
}

/** 24-hour time, from minutes after midnight. */
export function clock(minutes: number) {
  const whole = Math.floor(minutes);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${two(Math.floor(whole / 60))}:${two(whole % 60)}`;
}
