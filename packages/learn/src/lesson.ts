// What a lesson is made of. Writing one needs no code: see lessons.ts.
import type { ValueSource } from "@jamlong/schema-types";

export interface Lesson {
  id: string;
  title: string;
  minutes: number;
  goal: string;
  /** Folder in examples/ to begin with. Absent for an empty floor. */
  start?: string;
  steps: Step[];
  /** Said at the end. */
  learned: string[];
}

export interface Step {
  title: string;
  /** Paragraphs. */
  say: string[];
  /** What must be true to go on. Any way of getting there counts. */
  checks: Check[];
  hint?: string;
  /** What to point at: a `data-tour` name in the studio, or a setting. */
  point?: string;
  /** For someone who is stuck, and for the test that finishes every lesson. */
  solve: Action[];
  question?: Question;
  /** Said once it is done: what just happened, and why. */
  why?: string[];
}

export interface Question {
  ask: string;
  options: { text: string; right?: boolean; why: string }[];
}

/** Objects are named by their kind, because the learner may call them anything. */
export type Check =
  | { check: "object"; kind: string }
  | { check: "link"; from: string; to: string }
  /** Numbers with units are in seconds, metres or metres a second. */
  | { check: "setting"; kind: string; key: string; min?: number; max?: number }
  | {
      check: "variation";
      kind: string;
      key: string;
      from: ValueSource["from"];
    }
  /** A setting that names an object of this kind. */
  | { check: "names"; kind: string; key: string; of: string }
  /** The number of a Schedule at a time of day. */
  | { check: "level"; at: string; min?: number; max?: number }
  /** The run has begun, or is over. */
  | { check: "started" }
  /** The model as it is now has run to its stop time. */
  | { check: "finished" }
  | { check: "answered" };

export type Action =
  | { do: "add"; kind: string; after?: string }
  | { do: "link"; from: string; to: string }
  | { do: "set"; kind: string; key: string; value: unknown }
  /** Names the object of a kind in a setting. */
  | { do: "name"; kind: string; key: string; of: string }
  | { do: "run" }
  | { do: "fastForward" }
  | { do: "answer" };
