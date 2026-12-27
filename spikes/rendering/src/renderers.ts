// The three candidates behind one small interface.
import { type Camera, type Scene, WebGLRenderer } from "three";
import { WebGPURenderer } from "three/webgpu";
import { height, width } from "./options";

export const kinds = ["webgpu", "webgpu-gl", "webgl"] as const;
export type Kind = (typeof kinds)[number];

export const titles: Record<Kind, string> = {
  webgpu: "WebGPURenderer, WebGPU",
  "webgpu-gl": "WebGPURenderer, WebGL 2",
  webgl: "WebGLRenderer, WebGL 2",
};

export interface Candidate {
  canvas: HTMLCanvasElement;
  /** Absent with WebGPU. */
  gl: WebGL2RenderingContext | null;
  device: string;
  render(scene: Scene, camera: Camera): void;
  /** Resolves when the GPU has finished all work so far. */
  finish(): Promise<void>;
  drawCalls(): number;
  /** Whether the browser took the graphics away. WebGL only. */
  isLost(): boolean;
  dispose(): void;
}

function describe(gl: WebGL2RenderingContext) {
  // Firefox gives the real name without the extension, and warns about it.
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  return String(
    gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER),
  );
}

function waitForGl(gl: WebGL2RenderingContext) {
  const pixel = new Uint8Array(4);
  return async () => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
  };
}

/** Throws when the backend is missing, so a fallback never counts as WebGPU. */
export async function makeCandidate(kind: Kind): Promise<Candidate> {
  if (kind === "webgl") {
    const renderer = new WebGLRenderer({
      antialias: true,
      powerPreference: "high-performance",
    });
    renderer.setPixelRatio(1);
    renderer.setSize(width, height);
    const gl = renderer.getContext() as WebGL2RenderingContext;
    return {
      canvas: renderer.domElement,
      gl,
      device: describe(gl),
      render: (scene, camera) => renderer.render(scene, camera),
      finish: waitForGl(gl),
      drawCalls: () => renderer.info.render.calls,
      isLost: () => gl.isContextLost(),
      dispose: () => {
        renderer.dispose();
        renderer.forceContextLoss();
      },
    };
  }

  let device = "";
  if (kind === "webgpu") {
    if (!navigator.gpu) {
      throw new Error(
        `navigator.gpu is missing (secure context: ${isSecureContext})`,
      );
    }
    const adapter = await navigator.gpu.requestAdapter({
      powerPreference: "high-performance",
    });
    if (!adapter) throw new Error("the browser offers no WebGPU adapter");
    const { vendor, architecture, description } = adapter.info;
    const fallback = adapter.info.isFallbackAdapter ? "(software)" : "";
    device =
      [vendor, architecture, description, fallback].filter(Boolean).join(" ") ||
      "a device without a name";
  }
  const renderer = new WebGPURenderer({
    antialias: true,
    powerPreference: "high-performance",
    forceWebGL: kind === "webgpu-gl",
  });
  renderer.setPixelRatio(1);
  renderer.setSize(width, height);
  await renderer.init();
  const backend = renderer.backend as unknown as {
    isWebGPUBackend?: boolean;
    device?: GPUDevice;
    gl?: WebGL2RenderingContext;
  };
  if ((kind === "webgpu") !== (backend.isWebGPUBackend === true)) {
    renderer.dispose();
    throw new Error("WebGPURenderer fell back to WebGL 2");
  }
  const { gl, device: gpu } = backend;
  return {
    canvas: renderer.domElement,
    gl: gl ?? null,
    device: gl ? describe(gl) : device,
    render: (scene, camera) => renderer.render(scene, camera),
    finish: gl
      ? waitForGl(gl)
      : async () => {
          await gpu?.queue.onSubmittedWorkDone();
        },
    drawCalls: () => renderer.info.render.drawCalls,
    isLost: () => gl?.isContextLost() ?? false,
    dispose: () => renderer.dispose(),
  };
}
