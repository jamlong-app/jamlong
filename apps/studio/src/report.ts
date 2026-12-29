// A report about the model as one HTML file. It needs nothing else: pictures are
// inside, there are no scripts, and it prints well.

import {
  allFloors,
  changeableOf,
  type Doc,
  experimentsOf,
  isShown,
  linkLength,
  periodOf,
  round,
  settingOf,
  showClock,
  showDuration,
  showMetres,
  showQuantity,
  specOf,
  titleOf,
  toFloorData,
} from "@jamlong/document";
import type { Evaluation, MeasureResults } from "@jamlong/engine-host";
import {
  CrowdPlan,
  distance,
  extent,
  type Floor,
  type FloorBlock,
  groupColors,
  icon,
  RackPlan,
  standardWidth,
} from "@jamlong/renderer";
import type { Point, SettingSpec } from "@jamlong/schema-types";
import { shownRun } from "./BottomPanel";
import { sayValue, wordsOf } from "./experiment";
import { scenarioNames, totalsOf } from "./export";
import { saveAs } from "./files";
import { showValue } from "./runs";
import { get } from "./store";
import { text } from "./strings";

const r = text.report;
const x = text.experiment;

const MARKS: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};
/** Names come from people, so none of them may become part of the page. */
const safe = (value: string) =>
  value.replace(/[&<>"']/g, (it) => MARKS[it] ?? "");

/** Cells are HTML already. The first one of each row names it. */
const table = (head: string[], rows: string[][]) =>
  `<table><thead><tr>${head.map((it) => `<th scope="col">${it}</th>`).join("")}</tr></thead><tbody>${rows
    .map(
      ([first = "", ...others]) =>
        `<tr><th scope="row">${first}</th>${others.map((it) => `<td>${it}</td>`).join("")}</tr>`,
    )
    .join("")}</tbody></table>`;

const section = (title: string, ...parts: string[]) =>
  `<section><h2>${safe(title)}</h2>${parts.join("")}</section>`;
const say = (value: string) => `<p>${safe(value)}</p>`;

/* The floor */

const n = (value: number) => `${+value.toFixed(3)}`;

function drawFloor(doc: Doc): string {
  const floor = toFloorData(doc, null, false, null);
  const points = extent(floor);
  if (points.length === 0) return "";
  const [xs, ys] = [points.map((p) => p.x), points.map((p) => p.y)];
  const [left, back] = [Math.min(...xs) - 2, Math.min(...ys) - 1];
  const [width, length] = [
    Math.max(...xs) + 2 - left,
    Math.max(...ys) + 2.5 - back,
  ];
  // Letters stay readable on a floor of any size.
  const letter = Math.max(0.8, width / 75);
  const links = floor.links.map(
    ({ points }) =>
      `<polyline points="${points.map((p) => `${n(p.x)},${n(p.y)}`).join(" ")}" fill="none" stroke="#3a3c36" stroke-width="0.12" marker-end="url(#arrow)"/>`,
  );
  const names = floor.blocks.map(({ id, place: p }) => {
    const name = safe(titleOf(doc, id));
    return `<text x="${n(p.x + p.width / 2)}" y="${n(p.y + p.length + letter)}" font-size="${n(letter)}" text-anchor="middle">${name}</text>`;
  });
  return `<svg class="floor" role="img" aria-label="${safe(r.floor)}" viewBox="${[left, back, width, length + letter].map(n).join(" ")}"><defs><marker id="arrow" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 1L10 5L0 9z" fill="#3a3c36"/></marker></defs>${drawn(floor)}${links.join("")}${floor.blocks.map(drawBlock).join("")}${names.join("")}</svg>`;
}

/** Areas, paths and measurements. The picture of the building stays out. */
function drawn({ areas, paths, measures }: Floor): string {
  const at = ([a, b]: [Point, Point]) =>
    `x1="${n(a.x)}" y1="${n(a.y)}" x2="${n(b.x)}" y2="${n(b.y)}"`;
  return [
    ...areas.map(
      ({ x, y, width, length, color }) =>
        `<rect x="${n(x)}" y="${n(y)}" width="${n(width)}" height="${n(length)}" fill="${safe(color ?? "#6d7068")}" fill-opacity="0.2" stroke="${safe(color ?? "#6d7068")}" stroke-width="0.12"/>`,
    ),
    ...paths.map(
      ({ ends, width }) =>
        `<line ${at(ends)} stroke="#c9c9bf" stroke-width="${n(width)}" stroke-linecap="round"/>`,
    ),
    ...measures.map(({ from, to }) => {
      const middle = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
      return `<line ${at([from, to])} stroke="#3a3c36" stroke-width="0.08"/><text x="${n(middle.x)}" y="${n(middle.y - 0.4)}" font-size="1.2" text-anchor="middle">${showMetres(distance(from, to))}</text>`;
    }),
  ].join("");
}

/** Rows of places, with a line between them if they are not too narrow. */
function drawRacks(block: FloorBlock, fill: string): string {
  if (!block.rack) return "";
  const { left, right, rows, depth } = new RackPlan(block, block.rack);
  const { bays } = block.rack;
  const wide = (right - left) / bays;
  const lines = Array.from({ length: wide < 0.3 ? 0 : bays - 1 }, (_, i) =>
    n(left + (i + 1) * wide),
  );
  return rows
    .map((y) => {
      const [back, front] = [y - depth / 2, y + depth / 2].map(n);
      return `<path d="M${n(left)} ${back}H${n(right)}V${front}H${n(left)}z${lines.map((x) => `M${x} ${back}V${front}`).join("")}" fill="none" stroke="${fill}" stroke-width="0.08"/>`;
    })
    .join("");
}

/** The area where agents live, with the cells of a grid. */
function drawCrowd(block: FloorBlock, edge: string): string {
  if (!block.crowd) return "";
  const plan = new CrowdPlan(block, block.crowd);
  const { left, top, width, length } = plan;
  const lines = plan
    .lines()
    .map(([a, b]) => `M${n(a.x)} ${n(a.y)}L${n(b.x)} ${n(b.y)}`);
  return `<rect x="${n(left)}" y="${n(top)}" width="${n(width)}" height="${n(length)}" fill="#f3f3ef" stroke="${edge}" stroke-width="0.09"/><path d="${lines.join("")}" stroke="#d6d8cf" stroke-width="0.02"/>`;
}

function drawBlock(block: FloorBlock): string {
  const { spec, place: p, color, off, rack, crowd } = block;
  const it = icon(spec.kind, spec.symbol, spec.group);
  const { incoming, model, outgoing, length } = spec.footprint;
  const [sx, sy] = [p.width / standardWidth(spec.footprint), p.length / length];
  // As on the floor, long racks and wide areas do not make their tile larger.
  const wide = rack || crowd ? Math.min(sx, sy) : sx;
  const deep = crowd ? wide : sy;
  const fill = off ? "#9a9d93" : safe(color ?? groupColors[spec.group]);
  const zone = (at: number, wide: number, tape: string) =>
    wide > 0
      ? `<rect x="${n(at + 0.1)}" y="0.4" width="${n(wide - 0.2)}" height="${n(length - 0.8)}" fill="none" stroke="${tape}" stroke-width="0.09" stroke-dasharray="0.28"/>`
      : "";
  return `<g transform="translate(${n(p.x)} ${n(p.y)}) scale(${n(wide)} ${n(deep)})">${zone(0, incoming, "#1f5a94")}${zone(incoming + model, outgoing, "#2c6b3b")}<g transform="translate(${n(incoming)} 0)"><path d="${it.outline}" fill="${fill}"/><path d="${it.strokes}" fill="none" stroke="#fff" stroke-width="${n(it.strokeWidth)}" stroke-linecap="round" stroke-linejoin="round"/><path d="${it.fills}" fill="#fff"/></g></g>${drawRacks(block, fill)}${drawCrowd(block, fill)}`;
}

/* The comparison */

/** The same picture as in the experiment window, on one scale for all. */
function drawIntervals(of: MeasureResults, at: number): string {
  const spread = of.scenarios[at];
  const ends = of.scenarios.flatMap((s) =>
    s.mean === null
      ? []
      : [
          ...[s.low ?? s.mean, s.high ?? s.mean],
          ...[s.mean - (s.halfWidth ?? 0), s.mean + (s.halfWidth ?? 0)],
        ],
  );
  if (!spread || spread.mean === null) return "";
  const [from, to] = [Math.min(...ends), Math.max(...ends)];
  const wide = 180;
  const px = (value: number) =>
    n(8 + ((value - from) / (to - from || 1)) * wide);
  const { mean, halfWidth, low, high } = spread;
  const half = halfWidth ?? 0;
  const now = of.scenarios[0]?.mean;
  return `<svg width="${wide + 16}" height="20" aria-hidden="true">${now == null ? "" : `<path d="M${px(now)} 0V20" stroke="#6b6e64" stroke-dasharray="3"/>`}<path d="M${px(low ?? mean)} 10H${px(high ?? mean)}" stroke="#7d8078"/><path d="M${px(mean - half)} 10H${px(mean + half)}" stroke="#7fa6cc" stroke-width="6"/><circle cx="${px(mean)}" cy="10" r="4" fill="#1f5a94"/></svg>`;
}

function comparison(root: Doc, results: Evaluation): string {
  const it = experimentsOf(root);
  const names = scenarioNames(root).map(safe);
  const { show, title } = wordsOf(root);
  const isWhole = results.scenarios.every(
    ({ runs }) => runs >= it.replications,
  );
  const factors = it.factors.flatMap((factor) => {
    const of = changeableOf(root, factor);
    return of ? [{ id: factor.id, of }] : [];
  });
  const changed = table(
    [
      x.scenario,
      ...factors.map(({ of }) => safe(`${of.object}, ${of.spec.label}`)),
    ],
    names.map((name, i) => {
      const values = it.scenarios[i - 1]?.values ?? {};
      return [
        name,
        ...factors.map(({ id, of }) =>
          safe(sayValue(of, i > 0 && id in values ? values[id] : of.now, root)),
        ),
      ];
    }),
  );
  const measures = results.measures.map((of) => {
    const write = show(of);
    const rows = names.map((name, i) => {
      const { mean = null, halfWidth, difference } = of.scenarios[i] ?? {};
      if (mean === null) return [name, x.notRun, "", ""];
      const plusMinus = halfWidth == null ? "" : ` ± ${write(halfWidth)}`;
      const sign = difference && difference.mean < 0 ? "−" : "+";
      const verdict = !difference
        ? ""
        : difference.mean === 0 && difference.halfWidth === 0
          ? x.same
          : `${sign}${write(Math.abs(difference.mean))} ± ${write(difference.halfWidth)}. ${
              difference.isClear
                ? difference.mean < 0
                  ? x.less
                  : x.more
                : x.unclear
            }`;
      return [
        name,
        `<strong>${safe(write(mean))}</strong>${safe(plusMinus)}`,
        drawIntervals(of, i),
        safe(verdict),
      ];
    });
    return `<h3>${safe(title(of))}</h3>${table([x.scenario, safe(text.csv.average), "", x.difference], rows)}`;
  });
  return section(
    r.experiment,
    say(r.how(it.replications, results.seed)),
    it.warmUp ? say(r.warmUp(showQuantity(it.warmUp))) : "",
    isWhole ? "" : `<p class="warn">${safe(r.partly)}</p>`,
    factors.length > 0 ? `<h3>${safe(r.changes)}</h3>${changed}` : "",
    ...measures,
    `<p class="mute">${safe(x.legend)}</p>`,
  );
}

function tests(root: Doc, results: Evaluation): string {
  const all = root.tests?.tests ?? [];
  if (all.length === 0) return "";
  const { show, title } = wordsOf(root);
  const it = experimentsOf(root);
  const rows = all.map((test) => {
    const result = results.tests?.find(({ id }) => id === test.id);
    const write = show(test.measure);
    const scenario = it.scenarios.find(({ id }) => id === test.scenario);
    const name = test.scenario ? (scenario?.name ?? x.tests.gone) : x.asItIs;
    const verdict =
      result?.passes == null
        ? x.notRun
        : result.passes
          ? `✓ ${x.tests.passes}`
          : `✕ ${x.tests.fails}`;
    return [
      ...[title(test.measure), name],
      test.min == null ? "–" : write(test.min),
      test.max == null ? "–" : write(test.max),
      result?.mean == null ? "–" : write(result.mean),
      verdict,
    ].map(safe);
  });
  return section(
    r.tests,
    table(
      [
        ...[x.tests.expected, x.scenario, x.from, x.to, x.tests.now],
        x.tests.result,
      ],
      rows,
    ),
  );
}

/* Everything else */

function oneRun(): string {
  const run = shownRun();
  if (!run) return "";
  const { start } = periodOf(run.doc.model.run);
  const write = (value: number, unit: string) =>
    unit === "time"
      ? showDuration(value)
      : unit === "share"
        ? `${round(Math.round(value * 1000) / 10)}%`
        : `${round(Number(value.toPrecision(4)))}`;
  const rows = totalsOf(run.doc, run.results).map(([of, what, kpi, unit]) =>
    [of || text.csv.model, what, write(kpi.mean ?? 0, unit)].map(safe),
  );
  return section(
    r.results,
    say(r.one),
    run.stopped === undefined
      ? ""
      : say(r.stopped(showClock(start + run.stopped, false))),
    table([text.csv.object, text.csv.result, text.csv.value], rows),
  );
}

/** With its section, if two settings have the same name. */
const labelIn = (it: SettingSpec, all: SettingSpec[]) =>
  all.filter(({ label }) => label === it.label).length > 1
    ? `${it.label} (${it.section.toLowerCase()})`
    : it.label;

/** Every setting of every object, also of those inside subsystems. */
function settings(root: Doc): string {
  const rows = allFloors(root).flatMap((blocks) =>
    Object.values(blocks).flatMap(({ name, settings: own, notes }) => {
      const spec = specOf(own.kind);
      const list = spec.settings
        .filter((it) => isShown(it, own))
        .map(
          (it: SettingSpec) =>
            `${labelIn(it, spec.settings)}: ${showValue(settingOf(own, it.key), it, root)}`,
        );
      return [
        [
          safe(name),
          safe(spec.name),
          list.map(safe).join("<br>") +
            (notes ? `<br><em>${safe(notes)}</em>` : ""),
        ],
      ];
    }),
  );
  const links = Object.keys(root.model.connections).map((id) => [
    safe(titleOf(root, id)),
    text.link.type,
    safe(`${r.lengthOf}: ${showQuantity(linkLength(root, id))}`),
  ]);
  return section(
    r.settings,
    table([text.csv.object, "", r.settings], [...rows, ...links]),
  );
}

const STYLE = `
body{font:15px/1.5 system-ui,sans-serif;color:#1d1f1b;background:#fff;max-width:980px;margin:32px auto;padding:0 20px}
h1{font-size:28px;margin:0}h2{font-size:20px;margin:36px 0 8px;border-bottom:2px solid #f2b90f}h3{font-size:15px;margin:22px 0 4px}
p{margin:4px 0}.mute,header p{color:#5f625a}.warn{color:#9a5b00}
table{border-collapse:collapse;width:100%}th,td{text-align:left;vertical-align:top;padding:4px 14px 4px 0;border-bottom:1px solid #d9dad3;font-variant-numeric:tabular-nums}
tbody th{font-weight:500}.floor{width:100%;max-height:420px;background:#ecece6}
@media print{body{margin:0;max-width:none}tr,.floor{break-inside:avoid}h2,h3{break-after:avoid}}
`;

/** The whole page. `root` is the model as it is now. */
export function reportOf(root: Doc, results: Evaluation | null, now: Date) {
  const { name, run } = root.model;
  const date = now.toLocaleString("en-GB", {
    dateStyle: "long",
    timeStyle: "short",
  });
  const hasRuns = results?.scenarios.some(({ runs }) => runs > 0);
  const one = oneRun();
  const parts = [
    section(r.floor, say(r.period(run.start, run.stop)), drawFloor(root)),
    ...(hasRuns && results
      ? [comparison(root, results), tests(root, results)]
      : []),
    one,
    hasRuns || one ? "" : say(r.notRun),
    settings(root),
  ];
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${safe(name)}</title><style>${STYLE}</style></head>
<body><header><h1>${safe(name)}</h1><p>${safe(r.made(date))}</p></header>${parts.join("\n")}</body></html>
`;
}

export function saveReport() {
  const { root, experiment } = get();
  const { results } = experiment;
  // Results of another table are of no use.
  const isOwn =
    results?.scenarios.length === experimentsOf(root).scenarios.length + 1;
  saveAs(`${root.model.name} ${r.file}`, "html", [
    reportOf(root, isOwn ? results : null, new Date()),
  ]);
}
