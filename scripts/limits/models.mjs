// Models of any size for the measurements of `docs/LIMITS.md`.
const s = (value) => ({ value, unit: "s" });
const fixed = (value) => ({ from: "constant", value: s(value) });
const random = (mean) => ({ from: "exponential", mean: s(mean) });

/**
 * Separate lines of Source, Service and Sink. Links take `travel` seconds.
 * An order causes two events, and one more for each link that takes time.
 */
export function lines({
  count = 1,
  every = 1,
  work = 0.5,
  workers = 1,
  travel = 0,
  atATime = 1,
  hours = 8,
  steady = false,
  more = {},
} = {}) {
  const blocks = {};
  const connections = {};
  const places = {};
  const wide = Math.ceil(Math.sqrt(count));
  const draw = steady ? fixed : random;
  for (let i = 0; i < count; i++) {
    const id = (name) => `${name}${i}`;
    const x = (i % wide) * 60;
    const y = Math.floor(i / wide) * 12;
    blocks[id("in")] = {
      name: `In ${i}`,
      settings: { kind: "source", every: draw(every), atATime },
    };
    blocks[id("work")] = {
      name: `Work ${i}`,
      settings: { kind: "service", time: draw(work), workers, ...more },
    };
    blocks[id("out")] = { name: `Out ${i}`, settings: { kind: "sink" } };
    places[id("in")] = { x, y };
    places[id("work")] = { x: x + 20, y };
    places[id("out")] = { x: x + 45, y };
    const link = (from, to) => ({
      ...{ from, to, speed: { value: 1, unit: "m/s" } },
      distance: { mode: "typed", length: { value: travel, unit: "m" } },
    });
    connections[id("a")] = link(id("in"), id("work"));
    connections[id("b")] = link(id("work"), id("out"));
  }
  const pad = (n) => `${n}`.padStart(2, "0");
  const model = {
    schemaVersion: 1,
    name: "Limits",
    run: { start: "00:00", stop: `${pad(hours % 24)}:00` },
    ...{ blocks, connections },
  };
  const layout = { schemaVersion: 1, blocks: places, connections: {} };
  return { model, layout };
}

export const texts = ({ model, layout }) => [
  JSON.stringify(model),
  JSON.stringify(layout),
];
