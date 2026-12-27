// The smallest module that uses `try_table`, the exception instruction Luau needs.
const exceptionsModule = new Uint8Array([
  0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00, 0x01, 0x04, 0x01, 0x60, 0x00,
  0x00, 0x03, 0x02, 0x01, 0x00, 0x0a, 0x08, 0x01, 0x06, 0x00, 0x1f, 0x40, 0x00,
  0x0b, 0x0b,
]);

export const oldBrowserMessage =
  "This browser is too old to run Jamlong. Update it, or use Chrome or Edge 137, Firefox 131, Safari 18.4, or a later version.";

export function canRunEngine(): boolean {
  return WebAssembly.validate(exceptionsModule);
}
