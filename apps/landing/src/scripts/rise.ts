import { isCalm } from "./motion";

// Parts with data-rise come up once, when they are scrolled into view. The
// number is their place in the row. Without scripts they are simply there.
const watcher = new IntersectionObserver(
  (entries) => {
    for (const { isIntersecting, target, boundingClientRect } of entries) {
      if (!isIntersecting) continue;
      watcher.unobserve(target);
      if (isCalm() || boundingClientRect.top < innerHeight * 0.55) continue;
      const place = Number((target as HTMLElement).dataset.rise) || 1;
      target.animate(
        [
          { opacity: 0, transform: "translateY(34px)" },
          { opacity: 1, transform: "none" },
        ],
        {
          duration: 700,
          delay: (place - 1) * 90,
          easing: "cubic-bezier(0.2, 0.7, 0.2, 1)",
          fill: "backwards",
        },
      );
    }
  },
  { rootMargin: "0px 0px -4% 0px" },
);
for (const part of document.querySelectorAll("[data-rise]")) {
  watcher.observe(part);
}
