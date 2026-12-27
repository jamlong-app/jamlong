# Spike: rendering

Throwaway code for milestone 0.4. It draws 10,000 entities that follow paths from motion segments, in Plan and in 3D, and times them with three renderers: `WebGPURenderer` on WebGPU, the same on WebGL 2, and `WebGLRenderer`. The findings are in [ADR 0005](../../docs/adr/0005-rendering.md).

From the repository root:

```bash
pnpm --filter @jamlong/spike-rendering build
pnpm --filter @jamlong/spike-rendering browser serve
pnpm --filter @jamlong/spike-rendering browser chrome smoke
pnpm --filter @jamlong/spike-rendering tauri
```

- `browser serve` prints an address to open by hand. Use it to measure a real machine: keep the window visible and leave the computer alone for a minute.
- `browser` with `chrome`, `firefox` or `safari` needs that browser and its WebDriver. On a machine without a GPU, set `SOFTWARE_GPU=1` for Chrome.
- The last argument holds options: `smoke` (a short check that everything draws), `seconds=5`, `only=webgpu,webgl`. Join them with `&`, in quotes. The Tauri app reads them from `SPIKE_QUERY`.

| Column | Meaning |
| :-- | :-- |
| fps, p95 | Displayed frames, limited by the screen's refresh rate |
| main thread | Motion, labels and the render call in each frame |
| motion | The part of it that evaluates segments and writes matrices |
| flat out | Time per frame with no wait for the screen, including the GPU |

The Tauri app has its own Cargo workspace, so its dependencies stay out of the main one.
