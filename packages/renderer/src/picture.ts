import {
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  SRGBColorSpace,
  type Texture,
  TextureLoader,
} from "three/webgpu";
import type { FloorPicture } from "./floor";

/** A picture that lies on the floor, below everything else. */
export class Picture {
  readonly mesh: Mesh<PlaneGeometry, MeshBasicMaterial>;
  #url = "";
  #texture: Texture | null = null;
  readonly #onLoad: () => void;

  constructor(onLoad: () => void) {
    this.#onLoad = onLoad;
    const material = new MeshBasicMaterial({
      ...{ transparent: true, depthWrite: false },
    });
    this.mesh = new Mesh(new PlaneGeometry(1, 1), material);
    this.mesh.renderOrder = -2;
    this.mesh.visible = false;
  }

  show(picture: FloorPicture | null) {
    if (!picture) {
      this.#url = "";
      this.mesh.visible = false;
      return;
    }
    const { x, y, width, length, strength, url } = picture;
    this.mesh.position.set(x + width / 2, -(y + length / 2), -0.1);
    this.mesh.scale.set(width, length, 1);
    this.mesh.material.opacity = strength;
    if (url === this.#url) return;
    this.#url = url;
    this.mesh.visible = false;
    new TextureLoader().load(url, (texture) => {
      // Another one may have come in the meantime.
      if (url !== this.#url) return texture.dispose();
      this.#texture?.dispose();
      texture.colorSpace = SRGBColorSpace;
      texture.anisotropy = 4;
      this.#texture = texture;
      this.mesh.material.map = texture;
      this.mesh.material.needsUpdate = true;
      this.mesh.visible = true;
      this.#onLoad();
    });
  }

  dispose() {
    this.#url = "";
    this.#texture?.dispose();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
