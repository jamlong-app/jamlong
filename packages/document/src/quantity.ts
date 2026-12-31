// Values with units, as people type them: 90 s, 1.5 min, 2.5 m, 10%.
import type { Dimension, Quantity, Unit } from "@jamlong/schema-types";

const units: Record<Dimension, Partial<Record<string, Unit>>> = {
  time: {
    ...{
      ms: "ms",
      s: "s",
      sec: "s",
      min: "min",
      h: "h",
      hour: "h",
      hours: "h",
    },
    ...{ d: "d", day: "d", days: "d" },
  },
  length: { cm: "cm", m: "m", km: "km", ft: "ft" },
  speed: { "m/s": "m/s", "km/h": "km/h" },
  number: { "": "" },
  money: { "": "" },
};

export const examples: Record<Dimension, string> = {
  time: "90 s, 5 min or 1.5 h",
  length: "2.5 m",
  speed: "1.2 m/s",
  number: "3 or 2.5",
  money: "12.50",
};

export const standardUnits: Record<Dimension, Unit> = {
  time: "min",
  length: "m",
  speed: "m/s",
  number: "",
  money: "",
};

export const dimensionOf = (unit: Unit) =>
  (Object.keys(units) as Dimension[]).find((it) =>
    Object.values(units[it]).includes(unit),
  ) as Dimension;

/** How many seconds, metres or metres a second one of each unit is. */
const sizes: Record<Unit, number> = {
  ...{ ms: 0.001, s: 1, min: 60, h: 3600, d: 86400 },
  ...{ cm: 0.01, m: 1, km: 1000, ft: 0.3048 },
  ...{ "m/s": 1, "km/h": 1 / 3.6, "": 1 },
};
export const baseValue = ({ value, unit }: Quantity) => value * sizes[unit];

const NUMBER = /^(\d+(?:[.,]\d+)?|[.,]\d+)\s*(.*)$/;

/** Without a dimension, any unit is right. */
export function parseQuantity(
  text: string,
  dimension: Dimension | null,
): Quantity | null {
  const [, number = "", name = ""] = NUMBER.exec(text.trim()) ?? [];
  const known = dimension
    ? units[dimension]
    : Object.assign({}, ...Object.values(units));
  const unit = known[name.trim().toLowerCase()];
  return number && unit !== undefined
    ? { value: Number(number.replace(",", ".")), unit }
    : null;
}

/** A length in metres. */
export const metres = ({ value, unit }: Quantity) =>
  value * ({ cm: 0.01, km: 1000, ft: 0.3048 }[unit as string] ?? 1);

export const metresPerSecond = ({ value, unit }: Quantity) =>
  unit === "km/h" ? value / 3.6 : value;

export const showQuantity = (q: Quantity) =>
  `${round(q.value)} ${q.unit}`.trim();

/** A place or size on the floor. Without a unit it is in metres. */
export function parseMetres(text: string): number | null {
  const clean = text.trim().replace(",", ".");
  const value = /^-?(\d+\.?\d*|\.\d+)\s*m?$/.test(clean)
    ? Number.parseFloat(clean)
    : NaN;
  return Number.isNaN(value) || Math.abs(value) > 1e5 ? null : value;
}

/** Two numbers, such as `(4, 24)`, `4 24` or `4,5; 24`, in metres. */
export function parsePoint(text: string): { x: number; y: number } | null {
  let clean = text.trim();
  if (clean.startsWith("(") && clean.endsWith(")")) clean = clean.slice(1, -1);
  clean = clean.replace(/(\d)\s*m\b/g, "$1").trim();
  // A comma inside a number is only clear if something else parts the two.
  const parts = clean.includes(";")
    ? clean.split(";")
    : clean.split(/\s*,\s*|\s+/);
  const [x, y] = parts.map(parseMetres);
  return parts.length === 2 && x != null && y != null ? { x, y } : null;
}

export const showPoint = (at: { x: number; y: number }) =>
  `(${round(at.x)}, ${round(at.y)})`;

export function parseCount(text: string, min: number): number | null {
  const clean = text.trim();
  const value = /^\d{1,9}$/.test(clean) ? Number(clean) : NaN;
  return value >= min ? value : null;
}

export function parsePercent(text: string): number | null {
  const [, number = ""] = /^(\d+(?:[.,]\d+)?)\s*%?$/.exec(text.trim()) ?? [];
  const value = Number(number.replace(",", "."));
  return number && value <= 100 ? value : null;
}

/** Hides noise such as 0.30000000000000004. */
export const round = (value: number) => Number(value.toPrecision(9));

/**
 * A result with so many digits, such as 0.0123 or 12.3. Digits before the point
 * always stay: 12345 with 3 digits is not 12300.
 */
export const showNumber = (value: number, digits: number): string =>
  Math.abs(value) >= 10 ** digits
    ? `${Math.round(value)}`
    : `${round(Number(value.toPrecision(digits)))}`;

const pad = (value: number, size = 2) => String(value).padStart(size, "0");

/** Seconds after midnight from hh:mm, hh:mm:ss or hh:mm:ss.mmm. */
export function parseClock(text: string): number | null {
  const parts = /^(\d{1,2}):([0-5]\d)(?::([0-5]\d)(?:\.(\d{1,3}))?)?$/.exec(
    text.trim(),
  );
  if (!parts) return null;
  const [, h, min, s = "0", ms = "0"] = parts;
  const seconds = Number(h) * 3600 + Number(min) * 60 + Number(`${s}.${ms}`);
  return seconds <= 86400 ? seconds : null;
}

export function showClock(seconds: number, precise = true): string {
  const ms = Math.floor(seconds * 1000 + 1e-4);
  const text = `${pad(Math.floor(ms / 3_600_000) % 24)}:${pad(Math.floor(ms / 60_000) % 60)}`;
  return precise
    ? `${text}:${pad(Math.floor(ms / 1000) % 60)}.${pad(ms % 1000, 3)}`
    : text;
}

export function showDuration(seconds: number | null): string {
  if (seconds === null) return "–";
  if (seconds < 60) return `${seconds.toFixed(1)} s`;
  if (seconds < 7200) return `${(seconds / 60).toFixed(1)} min`;
  return `${(seconds / 3600).toFixed(1)} h`;
}
