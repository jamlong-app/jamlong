# 0005: Rendering

Date: 27 December 2026. Milestone: 0.4. Status: proposed, until the table below is complete.

## Question

Can Three.js show 10,000 moving entities within the budgets of `ARCHITECTURE.md` section 10, on WebGPU and on WebGL 2, and is `WebGPURenderer` good enough on WebGL 2?

## Test

`spikes/rendering` moves 10,000 entities along 80 paths. Each entity speeds up, cruises, slows down and waits, described by motion segments that are evaluated at display time. The page draws at 1920 x 1080 with antialiasing, in Plan (orthographic) and in 3D (perspective), with four loads:

| Load | Content |
| :-- | :-- |
| boxes | Entities of 12 triangles |
| boxes+floor | Also 300 tiles, lanes and 300 HTML labels with counts that change 10 times a second |
| mid+floor | Entities of 300 triangles, 3.1 million triangles in all |
| turning | The same while the camera turns, so every label moves in every frame |

It runs each load with `WebGPURenderer` on WebGPU, `WebGPURenderer` on WebGL 2, and `WebGLRenderer`. "Flat out" is the time per frame without waiting for the screen, including the GPU.

## Findings

- Evaluating segments and writing 10,000 matrices on the CPU takes about 0.4 ms. The first version took about 2 ms; keeping the direction of straight pieces and computing sines only in corners made the difference. A compute shader is not needed for this.
- `frustumCulled` must be off for the moving `InstancedMesh`, or Three.js computes a bounding sphere over all instances.
- Moving all 300 labels is the largest cost on the main thread: 0.5 to 1.5 ms in each frame. It is needed only while the camera moves.
- The whole floor takes about 40 draw calls.
- Three.js 0.188 has removed `trackTimestamp`. The test waits for the GPU instead, which works in every browser.
- Without a display, headless Firefox on Linux has no WebGL. CI runs it under `xvfb-run`.
- `WebGPURenderer` changes to WebGL 2 without an error. The test asks which backend is in use, so a fallback never counts as WebGPU.

## Results

Only machines with a real GPU count. Runners on GitHub for Linux and Windows have none, so there the test shows only that every renderer draws and moves the entities.

### Desktop with a real GPU

Windows, Edge 159 (the same engine as Chrome), Core i7-14700, GeForce RTX 5070 Ti, 180 Hz screen. Milliseconds, as a range over both views. This machine is much faster than the reference laptop, so it cannot prove the budget.

| Renderer | Load | Frames per second | Main thread | Flat out |
| :-- | :-- | --: | --: | --: |
| `WebGPURenderer`, WebGPU | boxes+floor | 179-180 | 1.0 | 2.7 |
| | mid+floor | 179-180 | 0.9-1.0 | 2.6-2.8 |
| | mid+floor, turning | 177-179 | 2.5 | 3.6-3.8 |
| `WebGPURenderer`, WebGL 2 | boxes+floor | 180 | 0.8 | 1.0 |
| | mid+floor | 180 | 0.9 | 1.3 |
| | mid+floor, turning | 179 | 2.3-2.4 | 2.7-2.8 |
| `WebGLRenderer` | boxes+floor | 179-180 | 0.6-0.7 | 0.7-0.8 |
| | mid+floor | 179-180 | 0.7 | 1.0 |
| | mid+floor, turning | 178-179 | 2.0-2.1 | 2.4-2.5 |

An earlier run of the same loads gave 1.1 to 1.4 ms for the main thread while turning, so that row varies between runs.

### Still to measure

| Host | Draws correctly | Budget on a real GPU |
| :-- | :-- | :-- |
| Chrome, Linux | Yes, on software: WebGPU and WebGL 2 | Not measured |
| Firefox, Linux | Yes, on software: WebGPU and WebGL 2 | Not measured |
| Chrome, Windows | Yes, on software: WebGPU and WebGL 2 | Edge only |
| Firefox, Windows | Not yet: the runner offered no WebGL | Not measured |
| Chrome, macOS | Yes: WebGPU and WebGL 2, on the virtual GPU of the runner | Not measured. The runner shows 7 to 30 frames per second with every renderer, at 1 to 10 ms on the main thread |
| Safari 27.2, macOS | Yes: WebGL 2, on the virtual GPU of the runner, see below | Not measured |
| Tauri, Linux (WebKitGTK) and Windows (WebView2) | Yes, on software: WebGL 2. The runners offered no WebGPU there | Not measured |
| Tauri, macOS | Yes: WebGL 2, on the virtual GPU of the runner, which offered no WebGPU | Not measured. The runner shows 18 to 60 frames per second, at 1 to 5 ms on the main thread |
| The reference laptop with an integrated GPU | Not run yet | Not measured |

**Safari on the runner.** The test first copied the WebGL canvas to a 2D canvas, to look at its pixels. On the virtual Mac, that made Safari hang for about 16 seconds and lose the WebGL context. A page with one triangle showed the same: it kept its context while it read pixels with `readPixels`, and lost it after `drawImage` to a 2D canvas. The test now uses `readPixels`. The studio never copies its canvas, and starts its scene again if a browser takes the graphics away. Whether a real Mac also loses the context is not known, so do not add such a copy to the app.

## Decision

None yet. On the one real GPU measured, `WebGPURenderer` on WebGL 2 costs up to 0.4 ms more per frame than `WebGLRenderer`, which gives no reason to leave it. An integrated GPU, Safari and WebKitGTK decide.
