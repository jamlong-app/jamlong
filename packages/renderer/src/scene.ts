import type { Point } from "@jamlong/schema-types";
import {
  Matrix4,
  OrthographicCamera,
  Scene,
  Vector3,
  WebGPURenderer,
} from "three/webgpu";
import { Batch } from "./batch";
import { BELT_TOP, drawBelt } from "./belt";
import { angles, toFloor, toScreen, type View } from "./camera";
import { CrowdPlan, drawGround } from "./crowd";
import { cornersOf, type Floor, type FloorBlock } from "./floor";
import { along, distance, lengthOf, standardWidth } from "./geometry";
import { type HeatSpot, heatColor } from "./heat";
import { laneOf } from "./lanes";
import { Looks } from "./looks";
import { Pace } from "./pace";
import { Picture } from "./picture";
import { drawRack, RackPlan } from "./racks";
import { grid } from "./spots";
import {
  drawSymbol,
  groupColors,
  shapes,
  strokeWidth,
  tileOf,
} from "./symbols";
import { type Motion, type Mover, Traffic } from "./traffic";

const palettes = {
  light: {
    ...{
      floor: "#dcdcd4",
      grid: "#d0d0c8",
      metres5: "#c0c0b8",
      ink: "#3a3c36",
    },
    ...{ path: "#c9c9bf", edge: "#a3a499", mark: "#6d7068" },
    ...{ in: "#1f5a94", out: "#2c6b3b", base: "#d6d8cf", panel: "#f3f3ef" },
  },
  dark: {
    ...{
      floor: "#2b2e29",
      grid: "#343731",
      metres5: "#42463f",
      ink: "#c6c8bd",
    },
    ...{ path: "#3b3f38", edge: "#666b61", mark: "#9ea297" },
    ...{ in: "#86b8ea", out: "#86cc95", base: "#4a4e46", panel: "#1c1e1b" },
  },
};
const YELLOW = "#f2b90f";
const DARK = "#1d1f1b";
const OFF = "#9a9d93";

/** Draws the floor in Plan and in 3D. It draws only when something changed. */
export class FloorScene {
  readonly canvas = document.createElement("canvas");
  readonly #scene = new Scene();
  readonly #camera = new OrthographicCamera();
  readonly #picture = new Picture(() => this.#draw());
  readonly #areas = new Batch(-1, false, 0.22);
  readonly #heat = new Batch(0, false, 0.78);
  readonly #looks = new Looks(() => this.#draw());
  readonly #grid = new Batch(0);
  readonly #ground = new Batch(0);
  readonly #blocks = new Batch(1);
  readonly #overlay = new Batch(2, true);
  readonly #traffic = new Traffic();
  readonly #renderer: WebGPURenderer;
  readonly #ready: Promise<unknown>;
  #floor: Floor | null = null;
  #view: View | null = null;
  #size = { width: 1, height: 1 };
  #frame = 0;
  #closed = false;

  readonly #pace = new Pace();
  readonly #onPace: (most: number | null) => void;
  /** When the last frame was drawn, if this one follows right after it. */
  #before: number | null = null;

  /**
   * `onLost` is called when the graphics stop, such as after a driver crash.
   * `onPace` gets how many orders this computer can draw, when that changes, or
   * null for all.
   */
  constructor(
    onLost: () => void,
    onPace: (most: number | null) => void = () => {},
  ) {
    this.#onPace = onPace;
    const { canvas } = this;
    this.#renderer = new WebGPURenderer({ canvas, antialias: true });
    this.#renderer.onDeviceLost = () => {
      if (!this.#closed) onLost();
    };
    this.#ready = this.#renderer.init();
    this.#scene.add(
      ...[this.#picture.mesh, this.#areas.mesh],
      ...[this.#grid.mesh, this.#ground.mesh],
      ...[this.#blocks.mesh, this.#overlay.mesh],
      ...[this.#heat.mesh, this.#looks.group],
      this.#traffic.group,
    );
    this.#camera.matrixAutoUpdate = false;
  }

  show(floor: Floor, view: View, size: { width: number; height: number }) {
    if (floor !== this.#floor) {
      this.#drawBlocks(floor);
      this.#picture.show(floor.picture);
      this.#traffic.setFloor(floor);
    }
    if (floor !== this.#floor || view !== this.#view || size !== this.#size) {
      this.#drawGrid(floor, view, size);
    }
    // Lines keep their width on the screen. To move the view changes nothing.
    if (floor !== this.#floor || view.zoom !== this.#view?.zoom) {
      this.#drawGround(floor, view);
      this.#drawOverlay(floor, view);
    }
    if (size !== this.#size) {
      this.#renderer.setPixelRatio(window.devicePixelRatio);
      this.#renderer.setSize(size.width, size.height);
    }
    this.#floor = floor;
    this.#view = view;
    this.#size = size;
    this.#aim(view, size);
    this.#draw();
  }

  /** New places for everything that moves, or null when there is no run. */
  move(motion: Motion | null) {
    this.#traffic.setMotion(motion);
    if (this.#floor) this.#draw();
  }

  /** How many orders may glide. The others move ten times each second. */
  glide(most: number) {
    this.#traffic.gliding = most;
  }

  /** Colours for places on the floor, or an empty list. */
  heat(spots: HeatSpot[], isDark: boolean) {
    for (const spot of spots) {
      this.#heat.polygon(cornersOf(spot), 0.014, heatColor(spot.share, isDark));
    }
    this.#heat.finish();
    if (this.#floor) this.#draw();
  }

  /** Marks one entity. */
  follow(mover: Mover | null) {
    this.#traffic.follow(mover);
    if (this.#floor) this.#draw();
  }

  /** The entity at a place on the screen. */
  entityAt(at: Point): Mover | null {
    const view = this.#view;
    if (!view) return null;
    // Small ones are still easy to hit.
    const reach = Math.max(7, 0.5 * view.zoom);
    return this.#traffic.find(
      (x, y, z) => distance(toScreen(view, { x, y }, z + 0.3), at) / reach,
    );
  }

  #draw() {
    if (this.#frame !== 0) return;
    this.#frame = requestAnimationFrame(async () => {
      await this.#ready;
      this.#frame = 0;
      if (this.#closed) return;
      const start = performance.now();
      this.#traffic.draw();
      this.#renderer.render(this.#scene, this.#camera);
      if (this.#before !== null) {
        const work = performance.now() - start;
        const { all } = this.#traffic;
        if (this.#pace.add(start - this.#before, work, all)) {
          this.#onPace(this.#pace.most);
        }
      }
      const { isMoving } = this.#traffic;
      this.#before = isMoving ? start : null;
      if (isMoving) this.#draw();
    });
  }

  close() {
    this.#closed = true;
    cancelAnimationFrame(this.#frame);
    for (const b of [
      ...[this.#areas, this.#grid, this.#ground],
      ...[this.#blocks, this.#overlay],
      ...[this.#picture, this.#heat, this.#looks],
    ])
      b.dispose();
    this.#traffic.dispose();
    this.#ready.then(() => this.#renderer.dispose());
    this.canvas.remove();
  }

  /** Points the camera so that the scene matches `toScreen` to the pixel. */
  #aim(view: View, { width, height }: { width: number; height: number }) {
    const { cos, sin, down, up } = angles(view);
    const right = new Vector3(cos, sin, 0);
    const above = new Vector3(-sin * down, cos * down, up);
    const back = new Vector3(sin * up, -cos * up, down);
    const middle = toFloor(view, { x: width / 2, y: height / 2 });
    const camera = this.#camera;
    camera.matrix
      .copy(new Matrix4().makeBasis(right, above, back))
      .setPosition(
        new Vector3(middle.x, -middle.y, 0).addScaledVector(back, 500),
      );
    camera.matrixWorldNeedsUpdate = true;
    const [w, h] = [width / view.zoom / 2, height / view.zoom / 2];
    Object.assign(camera, {
      left: -w,
      right: w,
      top: h,
      bottom: -h,
      near: 1,
      far: 1000,
    });
    camera.updateProjectionMatrix();
  }

  #drawBlocks(floor: Floor) {
    const failed = this.#looks.show(floor.blocks);
    for (const block of floor.blocks) {
      this.#drawBlock(block, floor.dark, failed.has(block.id));
    }
    for (const link of floor.links) {
      if (link.room !== null) drawBelt(this.#blocks, link);
    }
    this.#blocks.finish();
  }

  #drawBlock(block: FloorBlock, dark: boolean, isLost: boolean) {
    const { spec, place, height, color, off, limits, look, rack } = block;
    const { crowd } = block;
    const colors = palettes[dark ? "dark" : "light"];
    const batch = this.#blocks;
    const { footprint } = spec;
    const [sx, sy] = [
      place.width / standardWidth(footprint),
      place.length / footprint.length,
    ];
    const box = (x: number, y: number, w: number, l: number): Point[] =>
      [
        [x, y],
        [x + w, y],
        [x + w, y + l],
        [x, y + l],
      ].map(([px = 0, py = 0]) => ({
        x: place.x + px * sx,
        y: place.y + py * sy,
      }));

    // Taped zones: solid with a limit, dashed without.
    const zone = (
      x: number,
      width: number,
      tape: string,
      limit: number | null,
    ) => {
      if (width === 0) return;
      const outline = box(x + 0.1, 0.4, width - 0.2, footprint.length - 0.8);
      const closed = [...outline, ...outline.slice(0, 1)];
      if (limit === null) return batch.dashes(closed, 0.09, 0.01, tape, 0.28);
      batch.ribbon(closed, 0.09, 0.01, tape);
      // A marked space for each place.
      const [left, wide] = [place.x + x * sx, width * sx];
      for (const p of grid(left, place.y, wide, place.length).slice(0, limit)) {
        const [l, r, t, b] = [p.x - 0.38, p.x + 0.38, p.y - 0.38, p.y + 0.38];
        const square = [
          { x: l, y: t },
          { x: r, y: t },
          { x: r, y: b },
          { x: l, y: b },
          { x: l, y: t },
        ];
        batch.ribbon(square, 0.04, 0.01, tape);
      }
    };
    const start = footprint.incoming;
    zone(0, start, colors.in, limits.incoming);
    zone(
      start + footprint.model,
      footprint.outgoing,
      colors.out,
      limits.outgoing,
    );

    // Agents need their ground, whatever the object looks like.
    if (crowd) {
      const edge = off ? OFF : (color ?? groupColors[spec.group]);
      const { panel: ground, base: line } = colors;
      drawGround(batch, new CrowdPlan(block, crowd), { edge, ground, line });
    }
    if (look && !isLost) return;

    const tile = tileOf(spec.kind);
    const fill = off ? OFF : (color ?? groupColors[spec.group]);
    const flat = spec.group === "flow";
    const z = flat ? 0 : 0.12;
    const area = {
      x: place.x + (start + tile.x) * sx,
      y: place.y + tile.y * sy,
    };
    // Long racks and wide areas do not make their tile larger.
    const wide = rack || crowd ? Math.min(sx, sy) : sx;
    const deep = crowd ? wide : sy;
    const size = { x: tile.width * wide, y: tile.length * deep };
    if (!flat)
      batch.prism(
        box(
          ...([start + tile.x, tile.y, (tile.width * wide) / sx] as const),
          (tile.length * deep) / sy,
        ),
        0,
        z,
        colors.base,
      );
    if (spec.kind === "queue") {
      batch.prism(box(0, 0.35, footprint.model, 2.3), 0, 0.2, colors.base);
      for (const y of [0.35, 2.53])
        batch.prism(box(1.75, y, 4.25, 0.12), 0.2, 0.12, fill);
    }
    if (rack) drawRack(batch, new RackPlan(block, rack), fill);
    const outline = shapes[spec.group].map((p) => ({
      x: area.x + p.x * size.x,
      y: area.y + p.y * size.y,
    }));
    batch.prism(outline, z, height, fill);

    // The symbol lies just above the tile.
    const scale = tile.symbol * Math.min(wide, deep);
    const move = (p: Point) => ({
      x: area.x + size.x / 2 + tile.shift * wide + p.x * scale,
      y: area.y + size.y / 2 + (tile.below ?? 0) * deep + p.y * scale,
    });
    const mark = isBright(fill) ? DARK : "#ffffff";
    const top = z + height + 0.02;
    drawSymbol(spec.symbol, {
      stroke: (points, closed) => {
        const all = closed ? [...points, ...points.slice(0, 1)] : points;
        batch.ribbon(all.map(move), strokeWidth * scale, top, mark);
      },
      fill: (points) => batch.polygon(points.map(move), top, mark),
    });
  }

  #drawGrid(floor: Floor, view: View, size: { width: number; height: number }) {
    const colors = palettes[floor.dark ? "dark" : "light"];
    const pixel = 1 / view.zoom;
    this.#renderer.setClearColor(colors.floor);
    const seen = [0, size.width].flatMap((x) =>
      [0, size.height].map((y) => toFloor(view, { x, y })),
    );
    const step = view.zoom < 9 ? 5 : 1;
    const range = (values: number[]) =>
      [
        Math.floor(Math.min(...values) / step) * step,
        Math.ceil(Math.max(...values) / step) * step,
      ] as const;
    const [left, right] = range(seen.map((p) => p.x));
    const [back, front] = range(seen.map((p) => p.y));
    const rule = (a: Point, b: Point, value: number) => {
      const strong = value % 5 === 0;
      const color = strong ? colors.metres5 : colors.grid;
      this.#grid.ribbon([a, b], pixel, strong ? -0.02 : -0.03, color);
    };
    for (let x = left; x <= right; x += step)
      rule({ x, y: back }, { x, y: front }, x);
    for (let y = back; y <= front; y += step)
      rule({ x: left, y }, { x: right, y }, y);
    this.#grid.finish();
  }

  #drawGround(floor: Floor, view: View) {
    const colors = palettes[floor.dark ? "dark" : "light"];
    const pixel = 1 / view.zoom;
    this.#drawPlan(floor, pixel);
    for (const link of floor.links) {
      const selected = link.id === floor.selected;
      const color = link.color ?? colors.ink;
      const lane = link.laneWidth ?? 0;
      if (link.room !== null) {
        if (selected) {
          this.#ground.ribbon(link.points, lane + 8 * pixel, 0.006, YELLOW);
        }
        this.#arrows(link.points, pixel, "#ffffff", BELT_TOP);
        continue;
      }
      if (lane > 0) {
        this.#ground.ribbon(link.points, lane, 0.002, color);
        this.#ground.ribbon(
          link.points,
          Math.max(0, lane - 4 * pixel),
          0.004,
          colors.floor,
        );
      }
      if (selected) this.#ground.ribbon(link.points, 7 * pixel, 0.006, YELLOW);
      this.#ground.ribbon(link.points, 1.6 * pixel, 0.008, color);
      this.#arrows(link.points, pixel, color);
    }
    this.#ground.finish();
  }

  /** Areas and paths. They lie below the links. */
  #drawPlan(floor: Floor, pixel: number) {
    const colors = palettes[floor.dark ? "dark" : "light"];
    const ground = this.#ground;
    for (const area of floor.areas) {
      const outline = cornersOf(area);
      const color = area.color ?? colors.mark;
      const closed = [...outline, ...outline.slice(0, 1)];
      this.#areas.polygon(outline, -0.05, color);
      if (area.id === floor.selected) {
        ground.ribbon(closed, 6 * pixel, -0.012, YELLOW);
      }
      ground.ribbon(closed, Math.max(0.1, 2 * pixel), -0.011, color);
    }
    this.#areas.finish();
    // All edges first, so that crossings are open.
    for (const { id, ends, width } of floor.paths) {
      const edge = id === floor.selected ? YELLOW : colors.edge;
      const more = id === floor.selected ? 6 : 2;
      ground.ribbon(ends, width + more * pixel, -0.01, edge);
    }
    for (const { ends, width } of floor.paths) {
      ground.ribbon(ends, width, -0.008, colors.path);
    }
    for (const { ends, width, oneWay } of floor.paths) {
      const total = distance(...ends);
      if (!oneWay || total === 0) continue;
      const size = Math.min(width * 0.32, total / 4);
      const count = Math.max(1, Math.floor(total / (width * 3)));
      for (let i = 0; i < count; i++) {
        const p = along(ends, (i + 0.5) / count);
        const at = (on: number, side: number) => ({
          x: p.x + p.dx * on * size - p.dy * side * size,
          y: p.y + p.dy * on * size + p.dx * side * size,
        });
        const chevron = [at(-0.5, -1), at(0.5, 0), at(-0.5, 1)];
        ground.ribbon(chevron, size * 0.35, -0.006, colors.edge);
      }
    }
    // Two lanes, if that makes a difference to somebody.
    if (floor.blocks.some((block) => block.vehicles?.keepsApart)) {
      for (const path of floor.paths) {
        const total = distance(...path.ends);
        if (laneOf(path) === 0 || total === 0) continue;
        const count = Math.max(1, Math.round(total / 2));
        for (let i = 0; i < count; i++) {
          const dash = [0.25, 0.75].map((part) =>
            along(path.ends, (i + part) / count),
          );
          ground.ribbon(dash, 0.1, -0.006, colors.edge);
        }
      }
    }
    for (const { id, from, to } of floor.measures) {
      const color = id === floor.selected ? YELLOW : colors.ink;
      const wide = (id === floor.selected ? 3 : 1.6) * pixel;
      ground.ribbon([from, to], wide, 0.012, color);
      const total = distance(from, to);
      if (total === 0) continue;
      const [x, y] = [
        ((from.y - to.y) / total) * 7 * pixel,
        ((to.x - from.x) / total) * 7 * pixel,
      ];
      for (const p of [from, to]) {
        const tick = [
          { x: p.x - x, y: p.y - y },
          { x: p.x + x, y: p.y + y },
        ];
        ground.ribbon(tick, wide, 0.012, color);
      }
    }
  }

  #arrows(points: Point[], pixel: number, color: string, z = 0.01) {
    const total = lengthOf(points);
    const head = (share: number) => {
      const p = along(points, share);
      const [long, wide] = [10 * pixel, 4.5 * pixel];
      const base = { x: p.x - p.dx * long, y: p.y - p.dy * long };
      this.#ground.polygon(
        [
          { x: p.x, y: p.y },
          { x: base.x - p.dy * wide, y: base.y + p.dx * wide },
          { x: base.x + p.dy * wide, y: base.y - p.dx * wide },
        ],
        z,
        color,
      );
    };
    if (total <= 0) return;
    head(Math.max(0.5, 1 - (6 * pixel) / total));
    if (total > 90 * pixel) head(0.4);
  }

  #drawOverlay(floor: Floor, view: View) {
    const colors = palettes[floor.dark ? "dark" : "light"];
    const pixel = 1 / view.zoom;
    const dot = (p: Point, radius: number, edge: string, fill: string) => {
      this.#overlay.disc(p, radius * pixel, 0.03, edge);
      this.#overlay.disc(p, (radius - 1.8) * pixel, 0.03, fill);
    };
    for (const { id, spec, place: p } of floor.blocks) {
      const selected = id === floor.selected || floor.also.includes(id);
      if (selected) {
        const [x, y, r, f] = [p.x, p.y, p.x + p.width, p.y + p.length];
        const corners = [
          { x, y },
          { x: r, y },
          { x: r, y: f },
          { x, y: f },
        ];
        const outline = [...corners, ...corners.slice(0, 1)];
        this.#overlay.ribbon(outline, 5 * pixel, 0.03, DARK);
        this.#overlay.ribbon(outline, 2.5 * pixel, 0.03, YELLOW);
        const half = 4 * pixel;
        for (const c of corners) {
          const [l, right, t, b] = [
            c.x - half,
            c.x + half,
            c.y - half,
            c.y + half,
          ];
          const grip = [
            { x: l, y: t },
            { x: right, y: t },
            { x: right, y: b },
            { x: l, y: b },
          ];
          this.#overlay.polygon(grip, 0.03, DARK);
        }
      }
      // A dotted line shows whose node it is, when it is far away.
      const node = (at: Point, color: string) => {
        if (distance(at, middleOf(p)) > Math.hypot(p.width, p.length) / 2) {
          this.#overlay.dashes(
            [middleOf(p), at],
            pixel,
            0.03,
            color,
            5 * pixel,
          );
        }
        dot(at, selected ? 6.5 : 5, color, selected ? color : colors.panel);
      };
      if (p.ways) {
        for (const { at } of p.ways.in) node(at, colors.in);
        for (const { at } of p.ways.out) node(at, colors.out);
        continue;
      }
      if (spec.hasIn) node(p.inNode, colors.in);
      if (spec.hasOut) node(p.outNode, colors.out);
    }
    for (const { id, at } of floor.points) {
      const selected = id === floor.selected;
      dot(at, selected ? 6.5 : 4, colors.ink, selected ? YELLOW : colors.path);
    }
    for (const link of floor.links) {
      const selected = link.id === floor.selected;
      for (const turn of link.turns) {
        dot(turn, selected ? 6 : 3.5, colors.ink, colors.ink);
      }
    }
    if (floor.pulling) {
      this.#overlay.dashes(
        floor.pulling,
        2 * pixel,
        0.03,
        colors.ink,
        6 * pixel,
      );
    }
    this.#overlay.finish();
  }
}

const middleOf = (p: {
  x: number;
  y: number;
  width: number;
  length: number;
}) => ({
  x: p.x + p.width / 2,
  y: p.y + p.length / 2,
});

function isBright(hex: string) {
  const part = (i: number) => Number.parseInt(hex.slice(i, i + 2), 16);
  return 0.3 * part(1) + 0.59 * part(3) + 0.11 * part(5) > 165;
}
