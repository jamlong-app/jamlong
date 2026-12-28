export type Pen = CanvasRenderingContext2D;
export type Point = [x: number, y: number];

/** A smooth start and stop, from 0 to 1. */
export const ease = (u: number) => {
  const t = Math.min(1, Math.max(0, u));
  return t * t * (3 - 2 * t);
};

export const mix = (from: Point, to: Point, u: number): Point => {
  const t = ease(u);
  return [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t];
};

/** A canvas as sharp as the screen. One unit of its pen is one CSS pixel. */
export function penOf(canvas: HTMLCanvasElement): Pen | null {
  const { clientWidth, clientHeight } = canvas;
  if (!clientWidth || !clientHeight) return null;
  const sharp = Math.min(2, devicePixelRatio || 1);
  const width = Math.round(clientWidth * sharp);
  const height = Math.round(clientHeight * sharp);
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const pen = canvas.getContext("2d");
  pen?.setTransform(sharp, 0, 0, sharp, 0, 0);
  if (pen) pen.imageSmoothingQuality = "high";
  return pen;
}

/** The bare floor, and its joints as lines from point to point. */
export function drawFloor(
  pen: Pen,
  { clientWidth, clientHeight }: HTMLCanvasElement,
  joints: [Point, Point][] = [],
) {
  pen.fillStyle = "#dcdbd6";
  pen.fillRect(0, 0, clientWidth, clientHeight);
  pen.strokeStyle = "rgba(29, 31, 27, 0.08)";
  pen.lineWidth = 1;
  pen.beginPath();
  for (const [from, to] of joints) {
    pen.moveTo(...from);
    pen.lineTo(...to);
  }
  pen.stroke();
}

/** The joints of a floor seen from above, `gap` pixels apart. */
export function squareJoints(
  { clientWidth, clientHeight }: HTMLCanvasElement,
  gap: number,
): [Point, Point][] {
  const joints: [Point, Point][] = [];
  for (let x = gap / 2; x < clientWidth; x += gap) {
    const at = Math.round(x) + 0.5;
    joints.push([
      [at, 0],
      [at, clientHeight],
    ]);
  }
  for (let y = gap / 2; y < clientHeight; y += gap) {
    const at = Math.round(y) + 0.5;
    joints.push([
      [0, at],
      [clientWidth, at],
    ]);
  }
  return joints;
}
