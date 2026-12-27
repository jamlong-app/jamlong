// Lines of the output, in words. The worker searches in them as well.
import type { LogLine } from "@jamlong/engine-host";
import { showDuration } from "./quantity";
import { text } from "./strings";

export function describe({ kind, number, seconds }: LogLine): string {
  return text.output.lines[kind](number, showDuration(seconds));
}
