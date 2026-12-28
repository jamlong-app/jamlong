// Results of the Warehouse template for four fleets: averages over 20 simulated
// days, seed 42. To get them again, change the number of forklifts in
// examples/warehouse/model.json and run `jamlong test`.

export interface Fleet {
  /** Seconds that a pallet spends in the model. */
  time: number;
  palletsOut: number;
  /** Seconds that an order waits for a forklift. */
  waitForForklift: number;
  says: string;
  /** What stands on the floor on average, as whole things. */
  toPutAway: number;
  toLoad: number;
  forTheCranes: number;
  parked: number;
}

export const fleets: Record<number, Fleet> = {
  24: {
    time: 8333.61,
    palletsOut: 2086.5,
    waitForForklift: 532.73,
    says: "Six forklifts fewer, and every pallet takes an hour and a half longer.",
    ...{ toPutAway: 26, toLoad: 22, forTheCranes: 238, parked: 0 },
  },
  27: {
    time: 4577.84,
    palletsOut: 2449.2,
    waitForForklift: 400.81,
    says: "Three forklifts fewer, and a pallet takes 28 minutes longer.",
    ...{ toPutAway: 20, toLoad: 20, forTheCranes: 58, parked: 0 },
  },
  30: {
    time: 2874.86,
    palletsOut: 2602.6,
    waitForForklift: 83.46,
    says: "The fleet it was built with. All tests pass.",
    ...{ toPutAway: 5, toLoad: 6, forTheCranes: 2, parked: 3 },
  },
  36: {
    time: 2757.19,
    palletsOut: 2607.8,
    waitForForklift: 29.01,
    says: "Six forklifts more save two minutes. Keep the money.",
    ...{ toPutAway: 3, toLoad: 3, forTheCranes: 2, parked: 11 },
  },
};

/** The size of the template, and the size that the page shows first. */
export const BUILT_WITH = 30;
export const SHOWN_FIRST = 24;

export const inMinutes = ({ time }: Fleet) => Math.round(time / 60);

const within = (value: number, [low, high]: [number, number]) =>
  value >= low && value <= high;

/** The tests of the template, for one fleet. */
export const testsOf = (fleet: Fleet) =>
  (
    [
      ["Time in the model", fleet.time, " s", [2700, 3000]],
      ["Pallets out", fleet.palletsOut, "", [2500, 2700]],
      ["Waiting for a vehicle", fleet.waitForForklift, " s", [20, 120]],
    ] as [string, number, string, [number, number]][]
  ).map(([name, value, unit, limits]) => ({
    passes: within(value, limits),
    text: `${name}: ${value.toFixed(2)}${unit}, expected ${limits.join(" to ")}`,
  }));

/** The part of model.json that sets the fleet, as Git shows the change. */
export const diffOf = (size: number) => [
  { sign: " ", text: '   "forklifts": {' },
  { sign: " ", text: '     "name": "Forklifts",' },
  { sign: " ", text: '     "settings": {' },
  { sign: " ", text: '       "kind": "fleet",' },
  ...(size === BUILT_WITH
    ? [{ sign: " ", text: `       "size": ${size},` }]
    : [
        { sign: "-", text: `       "size": ${BUILT_WITH},` },
        { sign: "+", text: `       "size": ${size},` },
      ]),
  { sign: " ", text: '       "speed": { … }' },
];
