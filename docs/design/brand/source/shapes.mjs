// Everything is an outline (fills, no strokes), made of straight lines and circular arcs.
const f = (n) => +n.toFixed(3);
// closed polygon with a radius per corner -> path
export function poly(P) {
  const n = P.length;
  let d = "";
  for (let i = 0; i < n; i++) {
    const [x, y, r = 0] = P[i],
      [px, py] = P[(i + n - 1) % n],
      [nx, ny] = P[(i + 1) % n];
    const a = Math.hypot(px - x, py - y),
      b = Math.hypot(nx - x, ny - y);
    const u = [(px - x) / a, (py - y) / a],
      v = [(nx - x) / b, (ny - y) / b];
    const cr = u[0] * v[1] - u[1] * v[0];
    if (r > 0.001) {
      d +=
        (i ? "L" : "M") +
        f(x + u[0] * r) +
        " " +
        f(y + u[1] * r) +
        `A${f(r)} ${f(r)} 0 0 ${cr < 0 ? 1 : 0} ${f(x + v[0] * r)} ${f(y + v[1] * r)}`;
    } else d += `${(i ? "L" : "M") + f(x)} ${f(y)}`;
  }
  return `${d}Z`;
}
// right-angled centre line with a radius per corner, thickness s -> outline
export function lane(C, s) {
  const h = s / 2,
    L = [],
    R = [];
  const n = C.length;
  for (let i = 0; i < n; i++) {
    const [x, y, r = 0] = C[i];
    const p = C[i - 1],
      q = C[i + 1];
    const dir = (a, b) => {
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    };
    if (!p || !q) {
      const d = p ? dir(p, C[i]) : dir(C[i], q);
      L.push([x + d[1] * h, y - d[0] * h, 0]);
      R.push([x - d[1] * h, y + d[0] * h, 0]);
    } else {
      const a = dir(p, C[i]),
        b = dir(C[i], q),
        c = a[0] * b[1] - a[1] * b[0];
      L.push([
        x + (a[1] + b[1]) * h,
        y - (a[0] + b[0]) * h,
        r ? Math.max(0, r + (c > 0 ? h : -h)) : 0,
      ]);
      R.push([
        x - (a[1] + b[1]) * h,
        y + (a[0] + b[0]) * h,
        r ? Math.max(0, r + (c > 0 ? -h : h)) : 0,
      ]);
    }
  }
  return poly([...L, ...R.reverse()]);
}
export const ring = (cx, cy, R, r) =>
  `M${f(cx - R)} ${f(cy)}A${R} ${R} 0 1 1 ${f(cx + R)} ${f(cy)}A${R} ${R} 0 1 1 ${f(cx - R)} ${f(cy)}Z` +
  `M${f(cx - r)} ${f(cy)}A${r} ${r} 0 1 0 ${f(cx + r)} ${f(cy)}A${r} ${r} 0 1 0 ${f(cx - r)} ${f(cy)}Z`;
export const box = (x, y, w, h, r = 0) =>
  poly([
    [x, y, r],
    [x + w, y, r],
    [x + w, y + h, r],
    [x, y + h, r],
  ]);
export const bowl = (x, y, w, h, s, R) =>
  box(x, y, w, h, R) +
  poly([
    [x + s, y + s, R - s],
    [x + s, y + h - s, R - s],
    [x + w - s, y + h - s, R - s],
    [x + w - s, y + s, R - s],
  ]);
// The J. Origin: top left; the dot is a little narrower than the line; overall 38 x 46, baseline at y=46.
export const disc = (cx, cy, r) =>
  `M${f(cx - r)} ${f(cy)}A${r} ${r} 0 1 1 ${f(cx + r)} ${f(cy)}A${r} ${r} 0 1 1 ${f(cx - r)} ${f(cy)}Z`;
export function J({
  s = 8,
  D = 7,
  gap = 3,
  w = 38,
  h = 46,
  R = 12.5,
  r = 4.5,
  hook = 13,
} = {}) {
  const x = w - s / 2,
    y = s / 2;
  return {
    line:
      lane(
        [
          [D + gap, y],
          [x, y, 0],
          [x, h - s / 2, hook],
          [R, h - s / 2],
        ],
        s,
      ) + ring(R, h - R, R, r),
    dot: disc(D / 2, y, D / 2),
    w,
    h,
  };
}
// For 32 px and below: every edge lands on the 16 px grid.
export const SMALL = {
  s: 8,
  D: 7.5,
  gap: 4.5,
  w: 40,
  h: 40,
  R: 12,
  r: 4,
  hook: 12,
};
// bowl with square right corners, so it runs straight into its stem
const half = (x, y, w, h, s, R) =>
  poly([
    [x, y, R],
    [x + w, y],
    [x + w, y + h],
    [x, y + h, R],
  ]) +
  poly([
    [x + s, y + s, R - s],
    [x + s, y + h - s, R - s],
    [x + w - s, y + h - s, R - s],
    [x + w - s, y + s, R - s],
  ]);
// Lower-case letters, x-height 32, s thick, baseline y=44
export const letters = (s = 8, X = 33, B = 46) => {
  const t = B - X,
    h = s / 2;
  const st = (x, y0, y1) => box(x, y0, s, y1 - y0);
  const arch = (x, w) =>
    lane(
      [
        [x, t + h],
        [x + w - h, t + h, 10],
        [x + w - h, B],
      ],
      s,
    );
  return {
    a: { d: half(0, t, 30, X, s, 14), w: 30 },
    m: {
      d:
        st(0, t, B) +
        arch(h, 26) +
        lane(
          [
            [h + 10, t + h],
            [h + 44, t + h, 10],
            [h + 44, B],
          ],
          s,
        ),
      w: 52,
    },
    l: { d: st(0, B - 47, B), w: s },
    o: { d: bowl(0, t, 31, X, s, 15), w: 31 },
    n: { d: st(0, t, B) + arch(h, 26), w: 30 },
    g: {
      d:
        half(0, t, 30, X, s, 14) +
        lane(
          [
            [26, t + 12],
            [26, B + 9, 9],
            [5, B + 9],
          ],
          s,
        ),
      w: 30,
    },
  };
};
export function word() {
  const j = J(),
    L = letters();
  let x = j.w + 7.5,
    d = "";
  const shift = (p, dx) =>
    p.replace(/([MLA])([^MLAZ]*)/g, (_m, c, a) => {
      const v = a.trim().split(/[ ,]+/).map(Number);
      if (c === "A") {
        v[5] = f(v[5] + dx);
      } else v[0] = f(v[0] + dx);
      return c + v.join(" ");
    });
  const _gap = { ja: 0, am: 7, ml: 7, lo: 6, on: 6, ng: 6.5 };
  const seq = ["a", "m", "l", "o", "n", "g"],
    g = [7, 6.5, 7, 6, 6.5];
  seq.forEach((k, i) => {
    d += shift(L[k].d, x);
    x += L[k].w + (g[i] ?? 0);
  });
  return { line: j.line + d, dot: j.dot, w: f(x), top: -2, bottom: 58 };
}
