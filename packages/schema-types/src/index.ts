// GENERATED from crates/sim-schema by `pnpm gen`. Do not edit.

/**
 * Decides the shape and colour of the tile.
 */
export type Group = "flow" | "resources";
export type Hook = "on_create" | "on_arrive" | "on_start" | "on_finish" | "on_leave";
export type LiveValue = "waiting" | "working" | "finished" | "passed" | "inUse";
export type SettingKind =
  /**
   * A `ValueSource`.
   */
  | {
      dimension: Dimension;
      type: "value";
    }
  /**
   * A plain `Quantity`.
   */
  | {
      dimension: Dimension;
      type: "quantity";
    }
  /**
   * A whole number.
   */
  | {
      min: number;
      type: "count";
    }
  /**
   * A whole number, or empty for no limit.
   */
  | {
      min: number;
      type: "limit";
    }
  | {
      type: "percent";
    }
  | {
      options: ChoiceOption[];
      type: "choice";
    }
  /**
   * Another block, or empty.
   */
  | {
      kinds: string[];
      type: "reference";
    };
export type Dimension = "time" | "length" | "speed";
export type Severity =
  | "warning"
  /**
   * The model cannot run.
   */
  | "error";
/**
 * How a link runs between its nodes and turning points.
 */
export type Line =
  | "straight"
  | "curve"
  /**
   * Right angles.
   */
  | "grid";
/**
 * The kind of a block and its own settings.
 */
export type Settings =
  | {
      /**
       * Entities in each arrival.
       */
      atATime?: number;
      /**
       * Time between arrivals.
       */
      every?: ValueSource;
      kind: "source";
      route?: Route;
      /**
       * Percentage of entities that are in a hurry.
       */
      rushShare?: number;
      /**
       * Time before the first arrival.
       */
      startAfter?: Quantity;
      /**
       * Total to create. Absent means no limit.
       */
      stopAfter?: number | null;
    }
  | {
      kind: "queue";
      /**
       * Absent means no limit. When full, entities wait at the block before.
       */
      maxWaiting?: number | null;
      order?: QueueOrder;
      route?: Route;
    }
  | {
      /**
       * How many can stay at the same time. Absent means no limit.
       */
      atOnce?: number | null;
      kind: "delay";
      /**
       * Absent means no limit.
       */
      maxWaiting?: number | null;
      order?: QueueOrder;
      route?: Route;
      /**
       * How long each entity stays.
       */
      time?: ValueSource;
    }
  | {
      kind: "service";
      /**
       * Finished entities that can wait to leave. With 0 they stay with their
       * worker. Absent means no limit.
       */
      maxFinished?: number | null;
      /**
       * Absent means no limit.
       */
      maxWaiting?: number | null;
      order?: QueueOrder;
      /**
       * Workers from the pool needed for each entity.
       */
      perOrder?: number;
      /**
       * Take workers from this pool. Absent means that it has its own.
       */
      pool?: string | null;
      route?: Route;
      /**
       * Extra time before each entity.
       */
      setup?: Quantity;
      /**
       * Time to work on one entity.
       */
      time?: ValueSource;
      /**
       * Its own workers, each for one entity at a time. Not used with a pool.
       */
      workers?: number;
    }
  | {
      kind: "resourcePool";
      /**
       * Workers or machines in the pool.
       */
      size?: number;
    }
  | {
      kind: "sink";
    };
/**
 * Where a setting gets its value.
 */
export type ValueSource =
  /**
   * Always the same.
   */
  | {
      from: "constant";
      value: Quantity;
    }
  /**
   * Often short, with a few long ones. Random arrivals follow it.
   */
  | {
      from: "exponential";
      mean: Quantity;
    }
  /**
   * Every value between the two is equally likely.
   */
  | {
      from: "uniform";
      max: Quantity;
      min: Quantity;
    }
  /**
   * Between the two, and mostly near `mode`.
   */
  | {
      from: "triangular";
      max: Quantity;
      min: Quantity;
      mode: Quantity;
    }
  /**
   * The value of a model parameter.
   */
  | {
      from: "parameter";
      id: string;
    };
export type Unit = "ms" | "s" | "min" | "h" | "d" | "cm" | "m" | "km" | "ft" | "m/s" | "km/h";
/**
 * Which link an entity takes when there are several.
 */
export type Route = "shortestQueue" | "takeTurns" | "firstWithSpace";
/**
 * Which waiting entity goes next.
 */
export type QueueOrder = "firstCome" | "newestFirst" | "rushFirst";
export type Distance =
  /**
   * The length of the line in `layout.json`.
   */
  | {
      mode: "drawn";
    }
  | {
      length: Quantity;
      mode: "typed";
    };

/**
 * Everything that the studio exchanges with the engine, in one schema, so
 * shared types are generated once.
 */
export interface Documents {
  blockSpecs: BlockSpec[];
  diagnostics: Diagnostic[];
  layout: LayoutDocument;
  model: ModelDocument;
}
export interface BlockSpec {
  /**
   * Settings of a new block.
   */
  defaults: {
    [k: string]: unknown;
  };
  description: string;
  footprint: Footprint;
  group: Group;
  hasIn: boolean;
  hasOut: boolean;
  /**
   * Places where a user's own logic can go.
   */
  hooks: Hook[];
  /**
   * As in the `kind` field of a document.
   */
  kind: string;
  live: LiveValue[];
  name: string;
  /**
   * Everyday words that find it in the Objects panel.
   */
  search: string[];
  settings: SettingSpec[];
  /**
   * Name of its drawing in the renderer.
   */
  symbol: string;
}
/**
 * Standard size in metres. The width is the sum of the three parts.
 */
export interface Footprint {
  /**
   * Taped zone for waiting entities.
   */
  incoming: number;
  length: number;
  model: number;
  /**
   * Taped zone for finished entities.
   */
  outgoing: number;
}
export interface SettingSpec {
  help: string;
  /**
   * Name of the field in the document.
   */
  key: string;
  label: string;
  section: string;
  type: SettingKind;
  /**
   * Show it only while another setting is empty, or only while it is filled in.
   */
  when?: Condition | null;
}
export interface ChoiceOption {
  label: string;
  value: string;
}
export interface Condition {
  filled: boolean;
  key: string;
}
export interface Diagnostic {
  /**
   * The block, connection or parameter. Absent for the model as a whole.
   */
  element?: string | null;
  /**
   * For the user: what is wrong and what to do.
   */
  message: string;
  /**
   * Name of the setting in the document, if one is to blame.
   */
  setting?: string | null;
  severity: Severity;
}
/**
 * The contents of `layout.json`.
 */
export interface LayoutDocument {
  blocks?: {
    [k: string]: BlockLayout;
  };
  connections?: {
    [k: string]: ConnectionLayout;
  };
  /**
   * Same number as in `model.json`.
   */
  schemaVersion: number;
}
export interface BlockLayout {
  color?: string | null;
  drawFinished?: number | null;
  /**
   * How many waiting and finished entities to draw. Absent means all that fit.
   */
  drawWaiting?: number | null;
  height?: number | null;
  /**
   * Where entities enter, from the back left corner. Absent means the middle
   * of the left edge.
   */
  inNode?: Point | null;
  /**
   * Front to back.
   */
  length?: number | null;
  locked?: boolean;
  /**
   * Where entities leave. Absent means the middle of the right edge.
   */
  outNode?: Point | null;
  showNotes?: boolean;
  /**
   * Left to right. Absent means the standard size of its kind.
   */
  width?: number | null;
  /**
   * The back left corner of the block.
   */
  x: number;
  y: number;
}
export interface Point {
  x: number;
  y: number;
}
export interface ConnectionLayout {
  color?: string | null;
  /**
   * In metres. Absent draws a thin line.
   */
  laneWidth?: number | null;
  line?: Line;
  showNotes?: boolean;
  /**
   * Places on the floor where the link bends, in order.
   */
  turns?: Point[];
}
/**
 * The contents of `model.json`.
 *
 * Elements are stored by ID in sorted order, so a small change is a small diff.
 */
export interface ModelDocument {
  blocks?: {
    [k: string]: Block;
  };
  connections?: {
    [k: string]: Connection;
  };
  /**
   * Name shown to the user.
   */
  name: string;
  parameters?: {
    [k: string]: Parameter;
  };
  run?: RunPeriod;
  /**
   * Version of the document format. Older versions are migrated on load.
   */
  schemaVersion: number;
}
/**
 * Something that entities pass through, or that serves those which do.
 */
export interface Block {
  name: string;
  /**
   * For people. Never changes a result.
   */
  notes?: string;
  /**
   * Entities pass straight through. Its settings and links are kept.
   */
  off?: boolean;
  settings: Settings;
}
/**
 * A number with its unit, such as `{ "value": 90, "unit": "s" }`.
 */
export interface Quantity {
  unit: Unit;
  value: number;
}
/**
 * A link from the OUT node of one block to the IN node of another.
 */
export interface Connection {
  distance?: Distance;
  from: string;
  /**
   * How many can be on their way at once. Absent means no limit.
   */
  maxMoving?: number | null;
  name?: string;
  notes?: string;
  speed?: Quantity;
  to: string;
}
/**
 * A named value that several settings can use.
 */
export interface Parameter {
  name: string;
  value: Quantity;
}
/**
 * The simulated period, in time of day.
 */
export interface RunPeriod {
  /**
   * `hh:mm`, `hh:mm:ss` or `hh:mm:ss.mmm`.
   */
  start: string;
  /**
   * A stop time at or before the start is on the next day.
   */
  stop: string;
}
