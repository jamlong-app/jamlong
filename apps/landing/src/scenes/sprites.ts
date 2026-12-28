// Pictures of the 3D models, cut out in Blender (see art/README.md). Each piece
// comes twice: the object "o" and its shadow "s", so shadows stay on the floor.
import isoMap from "../assets/sprites/iso.json";
import isoUrl from "../assets/sprites/iso.webp?url";
import shopMap from "../assets/sprites/shop.json";
import shopUrl from "../assets/sprites/shop.webp?url";
import topMap from "../assets/sprites/top.json";
import topUrl from "../assets/sprites/top.webp?url";
import warehouseUrl from "../assets/sprites/warehouse.jpg?url";
import type { Pen } from "./canvas";

/** A picture that is fetched when it is first needed. */
export class Picture {
  image?: HTMLImageElement;
  constructor(private url: string) {}
  load() {
    if (this.image) return;
    this.image = new Image();
    this.image.decoding = "async";
    this.image.src = this.url;
  }
  get ready() {
    return !!this.image?.complete && this.image.naturalWidth > 0;
  }
}

interface SheetMap {
  /** Pixels for each metre. */
  ppm: number;
  /** For each piece: x, y, width, height, and the point that stands on the floor. */
  at: Record<string, number[]>;
}

export class Sheet extends Picture {
  constructor(
    url: string,
    private map: SheetMap,
  ) {
    super(url);
  }
  /** Draws a piece at a point of the screen, `scale` pixels for each metre. */
  stamp(
    pen: Pen,
    piece: string,
    x: number,
    y: number,
    scale: number,
    alpha = 1,
  ) {
    const place = this.map.at[piece];
    if (!place || !this.image || alpha <= 0) return;
    const [sx, sy, width, height, footX, footY] = place;
    const k = scale / this.map.ppm;
    pen.globalAlpha = Math.min(1, alpha);
    pen.drawImage(
      ...([this.image, sx, sy, width, height] as const),
      ...([x - footX * k, y - footY * k, width * k, height * k] as const),
    );
    pen.globalAlpha = 1;
  }
}

/** Seen at an angle, from above, and the supermarket from above. */
export const iso = new Sheet(isoUrl, isoMap);
export const top = new Sheet(topUrl, topMap);
export const shop = new Sheet(shopUrl, shopMap);
export const warehouse = new Picture(warehouseUrl);
