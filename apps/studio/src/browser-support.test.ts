import { expect, test } from "vitest";
import { canRunEngine } from "./browser-support";

test("detects the WebAssembly exceptions that the engine needs", () => {
  expect(canRunEngine()).toBe(true);
});
