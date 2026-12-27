# Spike: Luau in the browser

Throwaway code for milestone 0.2. It runs the script checks and speed tests in a Web Worker, in real browsers and in Tauri. The findings are in [ADR 0002](../../docs/adr/0002-luau-in-the-browser.md).

From the repository root:

```bash
pnpm build:wasm && pnpm --filter @jamlong/spike-luau build
pnpm --filter @jamlong/spike-luau browser chrome
pnpm --filter @jamlong/spike-luau tauri
```

`browser` takes `chrome`, `firefox` or `safari`, and needs that browser and its WebDriver (`chromedriver`, `geckodriver` or `safaridriver`). `tauri` needs the [Tauri system packages](https://v2.tauri.app/start/prerequisites/).

The Tauri app has its own Cargo workspace, so its dependencies stay out of the main one.
