// The models that come with Jamlong. They are our own, made of a few boxes, so
// they are small, look alike and need no files.

/** A box: its back left bottom corner, its size, and its colour. */
export type Part = [
  ...[x: number, y: number, z: number],
  ...[width: number, length: number, height: number],
  color: string,
];

export interface StarterModel {
  name: string;
  width: number;
  length: number;
  /** Stands side by side as often as it fits, such as racks. */
  repeats?: boolean;
  /**
   * For vehicles, which drive to the right here: how far to the right of its
   * middle a load lies, and how high.
   */
  carries?: [number, number];
  parts: Part[];
}

/** Takes the colour of the object. */
export const OWN = "own";
const [STEEL, DARK, GREY] = ["#8b9296", "#3b4146", "#c3c7c4"];
const [WOOD, CARTON, CARTON2] = ["#b08b5e", "#c39a66", "#b0854f"];
const [GLASS, RUBBER, WHITE] = ["#7fa6bd", "#26292b", "#eceee9"];

const pallet = (x: number, y: number, z: number): Part[] => [
  ...[0, 0.53, 1.06].map(
    (dx): Part => [x + dx, y, z, 0.14, 0.8, 0.1, "#94724a"],
  ),
  [x, y, z + 0.1, 1.2, 0.8, 0.04, WOOD],
];
const load = (x: number, y: number, z: number, layers: number): Part[] => [
  ...pallet(x, y, z),
  ...Array.from({ length: layers }, (_, i) => i).flatMap((i): Part[] => {
    const [a, b] = i % 2 ? [CARTON2, CARTON] : [CARTON, CARTON2];
    const up = z + 0.14 + i * 0.32;
    return [
      [x + 0.02, y + 0.02, up, 0.57, 0.76, 0.31, a],
      [x + 0.61, y + 0.02, up, 0.57, 0.76, 0.31, b],
    ];
  }),
];
const legs = (w: number, l: number, h: number, size = 0.08): Part[] =>
  [0, w - size].flatMap((x) =>
    [0, l - size].map((y): Part => [x, y, 0, size, size, h, STEEL]),
  );

export const starterModels: Record<string, StarterModel> = {
  rack: {
    ...{ name: "Pallet rack", width: 2.8, length: 1.1, repeats: true },
    parts: [
      ...[0, 2.7].flatMap((x) =>
        [0, 1].map((y): Part => [x, y, 0, 0.1, 0.1, 4.6, OWN]),
      ),
      ...[0, 1.6, 3.2].flatMap((z): Part[] => [
        ...(z > 0
          ? [0, 1].map(
              (y): Part => [0.1, y, z - 0.12, 2.6, 0.08, 0.12, "#d9772b"],
            )
          : []),
        ...load(0.16, 0.15, z, z === 1.6 ? 2 : 3),
        ...load(1.44, 0.15, z, z === 3.2 ? 2 : 3),
      ]),
    ],
  },
  shelf: {
    ...{ name: "Shelf with bins", width: 1.2, length: 0.5, repeats: true },
    parts: [
      ...legs(1.2, 0.5, 2, 0.05),
      ...[0.1, 0.55, 1, 1.45, 1.95].map(
        (z): Part => [0, 0, z, 1.2, 0.5, 0.04, GREY],
      ),
      ...[0.14, 0.59, 1.04, 1.49].flatMap((z) =>
        [0.07, 0.44, 0.81].map((x): Part => [x, 0.06, z, 0.32, 0.4, 0.24, OWN]),
      ),
    ],
  },
  pallet: {
    ...{ name: "Pallet with boxes", width: 1.2, length: 0.8 },
    parts: load(0, 0, 0, 4),
  },
  table: {
    ...{ name: "Packing table", width: 2, length: 1 },
    parts: [
      ...legs(2, 1, 0.85),
      [0, 0, 0.85, 2, 1, 0.06, OWN],
      [0.1, 0.1, 0.25, 1.8, 0.8, 0.04, GREY],
      [0.2, 0.2, 0.29, 0.6, 0.5, 0.35, CARTON],
      // A shelf above the back edge, with a screen.
      ...[0, 1.94].map((x): Part => [x, 0, 0.91, 0.06, 0.06, 0.9, STEEL]),
      [0, 0, 1.6, 2, 0.35, 0.04, GREY],
      [0.15, 0.03, 1.64, 0.5, 0.28, 0.24, CARTON2],
      [1.25, 0.08, 1.05, 0.5, 0.05, 0.34, DARK],
      [0.75, 0.35, 0.91, 0.5, 0.4, 0.3, CARTON],
    ],
  },
  counter: {
    ...{ name: "Counter", width: 2, length: 0.9 },
    parts: [
      [0, 0.25, 0, 2, 0.65, 0.95, OWN],
      [-0.03, 0.2, 0.95, 2.06, 0.73, 0.05, WHITE],
      [0.65, 0.4, 1, 0.3, 0.2, 0.03, DARK],
      [0.55, 0.45, 1.05, 0.5, 0.05, 0.34, DARK],
      [1.4, 0.45, 1, 0.3, 0.3, 0.14, GREY],
    ],
  },
  machine: {
    ...{ name: "Machine", width: 2.6, length: 1.6 },
    parts: [
      [0, 0, 0, 2.6, 1.6, 0.15, DARK],
      [0.05, 0.05, 0.15, 1.95, 1.5, 1.85, WHITE],
      [0.05, 0.05, 2, 1.95, 1.5, 0.12, OWN],
      [0.3, 1.54, 0.85, 1.4, 0.04, 0.9, GLASS],
      [0.05, 1.54, 0.2, 1.95, 0.03, 0.4, OWN],
      [2, 0.2, 0.15, 0.55, 1.1, 1.3, GREY],
      [2.15, 1.3, 1.05, 0.35, 0.06, 0.45, DARK],
      [1.8, 0.2, 2.12, 0.08, 0.08, 0.3, "#3fae5c"],
    ],
  },
  conveyor: {
    ...{ name: "Conveyor", width: 2, length: 0.8, repeats: true },
    parts: [
      ...[0.2, 1.7].flatMap((x) =>
        [0.04, 0.68].map((y): Part => [x, y, 0, 0.08, 0.08, 0.6, STEEL]),
      ),
      [0, 0, 0.55, 2, 0.08, 0.2, OWN],
      [0, 0.72, 0.55, 2, 0.08, 0.2, OWN],
      ...Array.from(
        { length: 10 },
        (_, i): Part => [0.05 + i * 0.2, 0.08, 0.62, 0.1, 0.64, 0.08, GREY],
      ),
    ],
  },
  forklift: {
    ...{ name: "Forklift", width: 3.4, length: 1.2 },
    carries: [1.12, 0.15],
    parts: [
      ...[0.25, 1.5].flatMap((x) =>
        [0.02, 0.96].map((y): Part => [x, y, 0, 0.55, 0.22, 0.5, RUBBER]),
      ),
      [0, 0.12, 0.2, 2.1, 0.96, 0.55, OWN],
      [0, 0.15, 0.75, 0.6, 0.9, 0.45, OWN],
      [0.7, 0.35, 0.75, 0.5, 0.5, 0.2, DARK],
      [0.65, 0.35, 0.95, 0.12, 0.5, 0.5, DARK],
      ...[0.55, 1.75].flatMap((x) =>
        [0.16, 0.96].map((y): Part => [x, y, 0.75, 0.07, 0.07, 1.4, DARK]),
      ),
      [0.5, 0.12, 2.15, 1.37, 0.96, 0.06, DARK],
      ...[0.2, 0.9].map((y): Part => [2.12, y, 0.05, 0.12, 0.1, 2.2, STEEL]),
      [2.24, 0.15, 0.1, 0.05, 0.9, 0.4, DARK],
      ...[0.3, 0.78].map((y): Part => [2.29, y, 0.08, 1.1, 0.12, 0.05, DARK]),
    ],
  },
  robot: {
    ...{ name: "Transport robot", width: 1.2, length: 0.8 },
    carries: [0, 0.38],
    parts: [
      ...[0.1, 0.85].flatMap((x) =>
        [0.02, 0.68].map((y): Part => [x, y, 0, 0.25, 0.1, 0.2, RUBBER]),
      ),
      [0, 0.06, 0.06, 1.2, 0.68, 0.24, OWN],
      [0.15, 0, 0.3, 0.9, 0.8, 0.08, STEEL],
      [1.1, 0.16, 0.3, 0.08, 0.48, 0.05, GLASS],
    ],
  },
  cart: {
    ...{ name: "Person with a cart", width: 2.1, length: 0.7 },
    carries: [0.42, 0.31],
    parts: [
      [0.1, 0.2, 0, 0.24, 0.3, 0.75, "#3b4a5c"],
      [0.06, 0.07, 0.75, 0.32, 0.56, 0.65, OWN],
      [0.08, 0.21, 1.42, 0.28, 0.28, 0.3, "#e3b98f"],
      ...[0.95, 1.8].flatMap((x) =>
        [0.02, 0.56].map((y): Part => [x, y, 0, 0.16, 0.12, 0.16, RUBBER]),
      ),
      [0.84, 0, 0.16, 1.26, 0.7, 0.14, STEEL],
      ...[0.06, 0.58].map((y): Part => [0.78, y, 0.16, 0.06, 0.06, 0.9, DARK]),
      [0.72, 0.06, 1.02, 0.08, 0.58, 0.06, DARK],
    ],
  },
  truck: {
    ...{ name: "Truck", width: 11, length: 2.5 },
    parts: [
      ...[0.8, 2, 8.4].flatMap((x) =>
        [0.02, 2.2].map((y): Part => [x, y, 0, 0.95, 0.28, 0.95, RUBBER]),
      ),
      [0, 0.4, 0.6, 10.6, 1.7, 0.3, DARK],
      [0, 0, 1, 8.4, 2.5, 2.7, WHITE],
      [0, -0.01, 1, 8.4, 2.52, 0.25, OWN],
      [8.7, 0.05, 0.5, 2.1, 2.4, 2.4, OWN],
      [10.4, 0.2, 1.6, 0.42, 2.1, 0.95, GLASS],
      [9.6, 0.03, 1.6, 0.7, 2.44, 0.8, GLASS],
    ],
  },
  door: {
    ...{ name: "Dock door", width: 3.4, length: 0.6 },
    parts: [
      [0, 0, 0, 0.35, 0.4, 3.6, DARK],
      [3.05, 0, 0, 0.35, 0.4, 3.6, DARK],
      [0, 0, 3.2, 3.4, 0.4, 0.5, OWN],
      ...Array.from(
        { length: 5 },
        (_, i): Part => [0.35, 0.1, 0.62 * i, 2.7, 0.12, 0.6, GREY],
      ),
      [0.35, 0.4, 0, 2.7, 0.2, 0.06, "#e0b13a"],
    ],
  },
};
