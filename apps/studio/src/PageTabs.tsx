import { goPage } from "./define";
import { SlidingMark } from "./motion";
import { type Page, useStudio } from "./store";
import { text } from "./strings";

export const pages: { page: Page; icon: string }[] = [
  {
    page: "work",
    icon: "M9 2 16 5.500 9 9 2 5.500zM2 9l7 3.500L16 9M2 12.500 9 16l7-3.500",
  },
  {
    page: "defs",
    icon: "M3 3.500h5.500V16H3zM8.500 3.500H15V16H8.500zM11 7h1.800M11 10h1.800M5 7h1.500M5 10h1.500",
  },
  {
    page: "data",
    icon: "M3 4.500c0-1.200 2.700-2 6-2s6 .8 6 2-2.700 2-6 2-6-.8-6-2zM3 4.500v9c0 1.200 2.700 2 6 2s6-.8 6-2v-9M3 9c0 1.200 2.700 2 6 2s6-.8 6-2",
  },
];

export const LineIcon = ({ d, size = 18 }: { d: string; size?: number }) => (
  <svg
    aria-hidden="true"
    width={size}
    height={size}
    viewBox="0 0 18 18"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.5"
    strokeLinejoin="round"
    strokeLinecap="round"
  >
    <path d={d} />
  </svg>
);

/** The parts of the model in front, beside the menus. */
export function PageTabs() {
  const open = useStudio((s) => s.page);
  return (
    <nav className="page-tabs" data-slide="line" aria-label={text.pages.label}>
      {pages.map(({ page, icon }, i) => (
        <button
          key={page}
          type="button"
          aria-current={page === open ? "page" : undefined}
          data-tour={page === "defs" ? "definitions" : undefined}
          title={`${text.pages[page]} (${i + 1})`}
          onClick={() => goPage(page)}
        >
          <LineIcon d={icon} />
          {text.pages[page]}
        </button>
      ))}
      <SlidingMark at={open} />
    </nav>
  );
}
