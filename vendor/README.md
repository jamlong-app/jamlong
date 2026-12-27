# Vendored code

`luau0-src` is the published crate of that name, under the MIT licence, and so is our patch. It holds the source of Luau, with the changes in `luau0-src.patch`. They make a script behave the same on every platform and on every run:

- Maths functions come from our pinned `libm` instead of each platform's C library.
- Tables keyed by objects keep the same order, and printed objects show a number instead of a memory address.
- Weak tables act as normal ones, because garbage collection runs at different moments on each platform.
- Nesting limits fit the small stack of a browser worker.

Each change is marked with `JAMLONG` or is next to one that is. `luau/CodeGen` is left out, because we never use the JIT.

Do not edit `luau0-src` directly. Change the version or checksum in `scripts/vendor-luau.mjs`, or change the patch, and run `pnpm vendor:luau`.
