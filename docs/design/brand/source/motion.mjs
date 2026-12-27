// One loop: the dot is created, carried along the line, round the loop and into its hole, where it shrinks and pops.
import { J } from "./shapes.mjs";

const j = J();
export const R = 3.5,
  TRAVEL =
    "M3.5 4H30A4 4 0 0 1 34 8V29A13 13 0 0 1 21 42H12.5A8.5 8.5 0 0 1 12.5 25A4.25 4.25 0 0 1 12.5 33.5";
const BELT =
  "M10 4H30A4 4 0 0 1 34 8V29A13 13 0 0 1 21 42H12.5A8.5 8.5 0 1 1 20.9 34.8";
const LEN =
  26.5 +
  (Math.PI / 2) * 4 +
  21 +
  (Math.PI / 2) * 13 +
  8.5 +
  Math.PI * 8.5 +
  Math.PI * 4.25;
export const T = 3.6,
  t0 = 0.35,
  t1 = 2.95,
  pct = (t) => +((t / T) * 100).toFixed(2);
const v = LEN / (t1 - t0),
  per = (v * T) / 36; // the belt moves exactly as fast as the dot
const phase = (((-v * t0 - 6.5 - 0.275) % per) + per) % per; // keeps the dot centred on a belt mark, with one on each side
export const css = `.dot{offset-path:path("${TRAVEL}");offset-rotate:0deg;offset-distance:0%}
.belt,.pop{opacity:0}
@media (prefers-reduced-motion:no-preference){
.belt{opacity:1;animation:belt ${T}s linear infinite}
.dot{animation:ride ${T}s linear infinite}
.dot circle{animation:size ${T}s ease-in-out infinite}
.pop{animation:pop ${T}s ease-out infinite;transform-origin:12.5px 33.5px}
}
@keyframes belt{from{stroke-dashoffset:${(-phase).toFixed(3)}}to{stroke-dashoffset:${(-phase - v * T).toFixed(3)}}}
@keyframes ride{0%,${pct(t0)}%{offset-distance:0%}${pct(t1)}%,100%{offset-distance:100%}}
@keyframes size{0%{transform:scale(0)}${pct(0.2)}%{transform:scale(1.18)}${pct(t0)}%,${pct(t1 - 0.12)}%{transform:scale(1)}${pct(t1 + 0.12)}%{transform:scale(.45)}${pct(t1 + 0.2)}%{transform:scale(.62)}${pct(t1 + 0.26)}%,100%{transform:scale(0)}}
@keyframes pop{0%,${pct(t1 + 0.2)}%{opacity:0;transform:scale(.4)}${pct(t1 + 0.24)}%{opacity:1;transform:scale(.55)}${pct(t1 + 0.5)}%,100%{opacity:0;transform:scale(1.25)}}
`;
const spokes = Array.from({ length: 8 }, (_, i) => {
  const a = (i * Math.PI) / 4,
    c = Math.cos(a),
    s = Math.sin(a);
  return `M${(12.5 + c * 2.2).toFixed(2)} ${(33.5 + s * 2.2).toFixed(2)}L${(12.5 + c * 3.5).toFixed(2)} ${(33.5 + s * 3.5).toFixed(2)}`;
}).join("");
export const inner = (line, dot, tick) =>
  `<path d="${j.line}" fill="${line}"></path><path class="belt" d="${BELT}" fill="none" stroke="${tick}" stroke-width="8" stroke-dasharray="0.55 ${(per - 0.55).toFixed(4)}"></path><path class="pop" d="${spokes}" stroke="${dot}" stroke-width="1" stroke-linecap="round"></path><g class="dot"><circle r="${R}" fill="${dot}"></circle></g>`;
