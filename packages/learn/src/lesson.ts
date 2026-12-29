// What a lesson is made of. Writing one needs no code: see lessons.ts.

import type { VaryingKind } from "@jamlong/document";
import type { Logic, Point, ScheduleTime } from "@jamlong/schema-types";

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
  | {
      check: "setting";
      kind: string;
      key: string;
      min?: number;
      max?: number;
      /** Only this object of the example that the lesson begins with. */
      id?: string;
    }
  | {
      check: "variation";
      kind: string;
      key: string;
      from: VaryingKind;
    }
  /** A setting that names an object of this kind. */
  | { check: "names"; kind: string; key: string; of: string }
  /** A setting that is one of a list. */
  | { check: "choice"; kind: string; key: string; is: string }
  /** Vehicles of a Fleet carry what goes over this link. */
  | { check: "carried"; from: string; to: string }
  /** So many links of a Fleet follow paths that are on the floor. */
  | { check: "onPaths"; min: number }
  /** There is a definition of this kind. */
  | { check: "defined"; kind: Defined }
  /** The number of a schedule at a time of day. */
  | { check: "level"; at: string; min?: number; max?: number }
  /** An object of this kind is inside a subsystem that is on the floor. */
  | { check: "grouped"; kind: string }
  /** Copies of that subsystem can set this for themselves. */
  | { check: "shown"; kind: string; key: string }
  /** Copies of one subsystem, each with a link in and a link out. */
  | { check: "copies"; min: number }
  /** A copy has its own value for a setting of the objects inside. */
  | { check: "own"; key: string; min?: number; max?: number }
  /** The logic of an object has all these texts in it. */
  | { check: "logic"; kind: string; uses: string[]; as?: "steps" | "script" }
  /** A scenario of the experiment changes this. Numbers as in "setting". */
  | {
      check: "scenario";
      kind: string;
      key: string;
      from?: VaryingKind;
      min?: number;
      max?: number;
    }
  /** The experiment as it is now is done, with so many runs of each scenario. */
  | { check: "compared"; min: number; max?: number }
  /** The floor shows in 3D. */
  | { check: "in3d" }
  /** The run has begun, or is over. */
  | { check: "started" }
  /** The model as it is now has run to its stop time. */
  | { check: "finished" }
  | { check: "answered" };

/** What lessons add in the Definitions tab. */
export type Defined = "schedule";

export type Action =
  /** `at` is where its middle goes, in metres. `into` is a link, by its ends. */
  | {
      do: "add";
      kind: string;
      after?: string;
      at?: Point;
      into?: [from: string, to: string];
    }
  | { do: "link"; from: string; to: string }
  /** `id` as in the check. */
  | { do: "set"; kind: string; key: string; value: unknown; id?: string }
  /** Adds a schedule to the definitions, or gives it these hours every day. */
  | { do: "schedule"; times?: ScheduleTime[] }
  /** Names the object of a kind in a setting, or the first schedule. */
  | { do: "name"; kind: string; key: string; of: string }
  /** Lets the Fleet carry what goes over a link. */
  | { do: "carry"; from: string; to: string }
  /** Draws a path, and lets all links of the Fleet follow it. */
  | { do: "path"; points: Point[] }
  /** Puts all objects of a kind into one subsystem. */
  | { do: "group"; kind: string }
  /** Lets each copy set this for itself. */
  | { do: "show"; kind: string; key: string }
  /** Makes a second copy of the subsystem, with the same links. */
  | { do: "copy" }
  /** Sets that in the last copy only. */
  | { do: "own"; key: string; value: unknown }
  /** Gives an object this logic. */
  | { do: "logic"; kind: string; logic: Logic }
  /** Adds a scenario that changes one setting. */
  | { do: "scenario"; name: string; kind: string; key: string; value: unknown }
  /** Opens the experiment and runs it, with so many runs of each scenario. */
  | { do: "experiment"; runs: number }
  /** Shows the floor in 3D. */
  | { do: "look" }
  | { do: "run" }
  | { do: "fastForward" }
  | { do: "answer" };
