# Spike: throughput

Throwaway code for milestone 0.5. It runs the model in `sim_core::throughput` in a Web Worker, measures events per second with and without scripts, and times how fast a pause is answered. The findings are in [ADR 0007](../../docs/adr/0007-throughput.md).

From the repository root:

```bash
pnpm build:wasm && pnpm --filter @jamlong/spike-throughput build
pnpm --filter @jamlong/spike-throughput browser chrome
cargo bench --package sim-core --bench engine -- "throughput model"
```

`browser` works as in [the Luau spike](../luau/README.md), whose runner it uses.
