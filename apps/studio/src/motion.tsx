// Small movements that explain what changed. The times and curves are in
// style.css. Whoever asks the system for less motion gets none.
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";

export const isCalm = () =>
  typeof matchMedia === "undefined" ||
  matchMedia("(prefers-reduced-motion: reduce)").matches;

const LEAVING_MS = 90;
/** What fades away when it closes. */
const FADES = ".popup, .picker, .tip";
/** Going from one of these to the next is instant. */
const families = [".menubar .menu", ".tip"];

/**
 * Lets pop-ups fade away. React takes them out at once, so the picture that
 * stays for a moment is only a picture: nothing can click or read it.
 */
export function watchPopups(app: HTMLElement): () => void {
  const isPopup = (node: Node): node is HTMLElement =>
    node instanceof HTMLElement &&
    node.matches(FADES) &&
    !("leaving" in node.dataset);
  const leave = (node: HTMLElement, parent: Node) => {
    node.dataset.leaving = "";
    node.inert = true;
    node.ariaHidden = "true";
    // Escape has closed a window already.
    if (node instanceof HTMLDialogElement) node.setAttribute("open", "");
    parent.appendChild(node);
    setTimeout(() => node.remove(), LEAVING_MS);
  };
  const observer = new MutationObserver((changes) => {
    if (isCalm()) return;
    const added = changes
      .flatMap(({ addedNodes }) => [...addedNodes])
      .filter(isPopup)
      .filter((node) => node.isConnected);
    for (const family of families) {
      const next = added.find((node) => node.matches(family));
      const old = app.querySelectorAll(`${family}[data-leaving]`);
      for (const node of next ? old : []) node.remove();
      if (next && old.length > 0) next.dataset.swift = "";
    }
    for (const { removedNodes, target } of changes) {
      for (const node of removedNodes) {
        if (!isPopup(node) || node.isConnected || !target.isConnected) continue;
        const menu = added.find((it) => it.matches(".menubar .menu"));
        const isSwitch = menu && node.matches(".menu:not(.context)");
        if (isSwitch) menu.dataset.swift = "";
        else leave(node, target);
      }
    }
  });
  observer.observe(app, { childList: true, subtree: true });
  return () => observer.disconnect();
}

/**
 * The highlight behind the chosen one of some buttons, which slides to the
 * next. It goes last among them, in an element with `data-slide`. `at` changes
 * whenever its place or width can.
 */
export function SlidingMark({ at }: { at: string }) {
  const mark = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const it = mark.current;
    const chosen = it?.parentElement?.querySelector<HTMLElement>(
      ":scope > [aria-pressed=true], :scope > [aria-current]",
    );
    if (!it) return;
    it.hidden = !chosen;
    if (!chosen) return;
    it.style.left = `${chosen.offsetLeft}px`;
    it.style.width = `${chosen.offsetWidth}px`;
  }, [at]);
  return <span ref={mark} className="mark" aria-hidden="true" />;
}

/** Shows something below its heading. It moves only after a click, not when it was open from the start. */
export function Fold(props: {
  open: boolean;
  className?: string;
  children: ReactNode;
}) {
  const { open, className = "", children } = props;
  const [wasShut, setWasShut] = useState(!open);
  if (!open && !wasShut) setWasShut(true);
  return (
    open && (
      <div className={wasShut ? `${className} unfolds` : className}>
        {children}
      </div>
    )
  );
}
