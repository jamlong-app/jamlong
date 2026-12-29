// GENERATED from crates/sim-schema by `pnpm gen`. Do not edit.

export type CostKey =
  | "eachOrder"
  | "orderHour"
  /**
   * Together with which hours are paid.
   */
  | "workerHour";
/**
 * A moment at which the logic of a block runs.
 */
export type Hook = "on_create" | "on_arrive" | "on_start" | "on_finish" | "on_leave";
/**
 * Decides the shape and colour of the tile.
 */
export type Group = "flow" | "routing" | "grouping" | "resources" | "timing" | "storage" | "subsystems";
export type LiveValue =
  | "waiting"
  | "working"
  | "finished"
  | "passed"
  | "inUse"
  /**
   * Average time that it measured.
   */
  | "timed"
  /**
   * How many are in its area.
   */
  | "inside"
  /**
   * Whether a Downtime goes on.
   */
  | "down";
export type SettingKind =
  /**
   * A `Varying`.
   */
  | {
      dimension: Dimension;
      /**
       * What it means when it is empty. Absent if it has to be filled in.
       */
      empty?: string | null;
      type: "value";
      /**
       * Whether only whole numbers make sense.
       */
      whole: boolean;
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
   * A whole number, or empty.
   */
  | {
      /**
       * What it means when it is empty.
       */
      empty: string;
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
   * Another block.
   */
  | {
      /**
       * What it means when it is empty. Absent if it has to be filled in.
       */
      empty?: string | null;
      kinds: string[];
      type: "reference";
    }
  /**
   * A type of entities.
   */
  | {
      empty?: string | null;
      type: "entityType";
    }
  | {
      type: "attribute";
    }
  /**
   * A state that orders of some type can be in.
   */
  | {
      type: "state";
    }
  /**
   * A `Quantity` of what the attribute in another setting measures.
   */
  | {
      attribute: string;
      type: "attributeValue";
    }
  /**
   * Which subsystem a block is a copy of.
   */
  | {
      type: "subsystem";
    }
  /**
   * Values for what that subsystem shows. Each is a setting of its own.
   */
  | {
      type: "shown";
    };
export type Dimension =
  | "time"
  | "length"
  | "speed"
  /**
   * Without a unit.
   */
  | "number"
  /**
   * In the currency of the model. Amounts have no unit in a document.
   */
  | "money";
export type Severity =
  | "warning"
  /**
   * The model cannot run.
   */
  | "error";
export type Unit = "ms" | "s" | "min" | "h" | "d" | "cm" | "m" | "km" | "ft" | "m/s" | "km/h" | "";
/**
 * A model or a picture in place of the standard tile.
 */
export type Look =
  /**
   * One of the models that come with Jamlong, such as `rack`.
   */
  | {
      from: "supplied";
      name: string;
      /**
       * Degrees clockwise, in steps of 90.
       */
      turn?: number;
    }
  /**
   * The name of a file in `assets/`: a `.glb` model, or a picture.
   */
  | {
      file: string;
      from: "file";
      turn?: number;
    };
/**
 * How a link runs between its nodes and turning points.
 */
export type Line =
  | "straight"
  | "curve"
  /**
   * Right angles.
   */
  | "grid"
  /**
   * The shortest way over the paths of the floor. Turning points do not count.
   */
  | "paths";
export type Weekday = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";
/**
 * What a value is.
 */
export type Kind =
  | "number"
  | "time"
  | "yesNo"
  | "text"
  /**
   * One of a few texts.
   */
  | "choice";
export type Paid =
  /**
   * Also while there is nothing to do. It follows the schedule.
   */
  | "allHours"
  /**
   * Only while they work.
   */
  | "atWork";
/**
 * The form that the user applied last. The other one is made from it.
 */
export type Logic =
  /**
   * A diagram: the steps at each moment, from top to bottom.
   */
  | {
      steps: {
        on_arrive?: LogicStep[];
        on_create?: LogicStep[];
        on_finish?: LogicStep[];
        on_leave?: LogicStep[];
        on_start?: LogicStep[];
      };
    }
  /**
   * Luau, with a function for each moment.
   */
  | {
      script: string;
    };
/**
 * One step of a diagram. Steps are numbered from 1 through all moments, and a
 * decision comes before the steps on its yes side, and those before its no side.
 */
export type LogicStep =
  | {
      do: "if";
      no?: LogicStep[];
      test: string;
      yes?: LogicStep[];
    }
  /**
   * Changes something of the entity, such as `entity.high_priority`, or gives a name to
   * a helper value that later steps at this moment can use.
   */
  | {
      do: "set";
      to: string;
      what: string;
    }
  /**
   * Counts one under a name, in the results.
   */
  | {
      do: "count";
      name: string;
    }
  /**
   * Notes a number under a name, for its average in the results.
   */
  | {
      do: "record";
      name: string;
      value: string;
    }
  /**
   * Writes a line in the log.
   */
  | {
      do: "print";
      value: string;
    }
  /**
   * The number of an exit, `"shortest"` or `"nearest"`.
   */
  | {
      do: "send";
      to: string;
    }
  /**
   * Lets time pass.
   */
  | {
      do: "wait";
      time: string;
    }
  /**
   * Waits for workers of a pool, and keeps them.
   */
  | {
      count?: number;
      do: "seize";
      pool?: string | null;
    }
  /**
   * Gives back all that it has from a pool.
   */
  | {
      do: "release";
      pool?: string | null;
    }
  /**
   * Uses a function of the model by its name, with a value for each input.
   */
  | {
      do: "call";
      function: string;
      values?: string[];
    }
  /**
   * Ends a function. The formula that uses the function gets this value.
   */
  | {
      do: "give";
      value: string;
    }
  /**
   * Tells the entity something, for the arrows between its states.
   */
  | {
      do: "message";
      text: string;
    };
/**
 * The kind of a block and its own settings.
 */
export type Settings =
  | {
      /**
       * Entities in each arrival, rounded to a whole number.
       */
      atATime?: string;
      /**
       * The type of the entities. Absent means none.
       */
      entityType?: string | null;
      /**
       * Time between arrivals.
       */
      every?: string;
      kind: "source";
      route?: Route;
      /**
       * Percentage of entities that are in a hurry.
       */
      rushShare?: number;
      /**
       * The arrival rate that says how many arrive in an hour, instead of `every`. Absent means the same all day.
       */
      schedule?: string | null;
      /**
       * Time before the first arrival.
       */
      startAfter?: Quantity;
      /**
       * Total to create. Absent means no limit.
       */
      stopAfter?: number | null;
      /**
       * Each row of this table is one entity, instead of `every`, `at_a_time`, `start_after` and `schedule`. Absent means none.
       */
      table?: string | null;
    }
  | {
      /**
       * The Enter where they go then. Absent means that they leave the model.
       */
      givesUpTo?: string | null;
      kind: "queue";
      /**
       * Absent means no limit. When full, entities wait at the block before.
       */
      maxWaiting?: number | null;
      order?: QueueOrder;
      /**
       * The attribute that decides, for `highestFirst` and `lowestFirst`.
       */
      orderBy?: string | null;
      /**
       * Entities that have waited this long give up. Absent means never.
       */
      patience?: string | null;
      route?: Route;
    }
  | {
      /**
       * How many can stay at the same time. Absent means no limit.
       */
      atOnce?: number | null;
      /**
       * The Enter where they go then. Absent means that they leave the model.
       */
      givesUpTo?: string | null;
      kind: "delay";
      /**
       * Absent means no limit.
       */
      maxWaiting?: number | null;
      order?: QueueOrder;
      /**
       * The attribute that decides, for `highestFirst` and `lowestFirst`.
       */
      orderBy?: string | null;
      /**
       * Entities that have waited this long give up. Absent means never.
       */
      patience?: string | null;
      route?: Route;
      /**
       * How long each entity stays.
       */
      time?: string;
    }
  | {
      /**
       * What workers do with their work when the schedule sends them away.
       */
      atEnd?: AtStop;
      /**
       * The Enter where they go then. Absent means that they leave the model.
       */
      givesUpTo?: string | null;
      /**
       * What happens to work that has begun when someone more urgent comes.
       */
      interrupts?: Interrupts;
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
       * The attribute that decides, for `highestFirst` and `lowestFirst`.
       */
      orderBy?: string | null;
      /**
       * Entities that have waited this long give up. Absent means never.
       */
      patience?: string | null;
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
       * The Schedule that says how many of its own workers there are. Absent means always `workers`.
       */
      schedule?: string | null;
      /**
       * Extra time before each entity.
       */
      setup?: Quantity;
      setupWhen?: SetupWhen;
      /**
       * Time to work on one entity.
       */
      time?: string;
      /**
       * Its own workers, each for one entity at a time. Not used with a pool.
       */
      workers?: number;
    }
  | {
      kind: "resourcePool";
      /**
       * The Schedule that says how many there are, instead of `size`. Absent means always `size`.
       */
      schedule?: string | null;
      /**
       * Workers or machines in the pool.
       */
      size?: number;
    }
  /**
   * Vehicles, or people, that carry entities over the links that they serve. Each
   * carries one entity, which can be a load.
   */
  | {
      /**
       * From empty to full. Less if something is left.
       */
      charge?: Quantity;
      /**
       * A vehicle with less than this percentage left charges after its work.
       */
      chargeBelow?: number;
      /**
       * How many can charge at once. Absent means all.
       */
      chargers?: number | null;
      drives?: Drives;
      energy?: Energy;
      kind: "fleet";
      /**
       * How long a vehicle can drive with a full battery.
       */
      lasts?: Quantity;
      load?: string;
      /**
       * Instead of the speed of the link.
       */
      loadedSpeed?: Quantity;
      meet?: Meet;
      next?: NextCall;
      /**
       * The length of floor that a vehicle needs, with the space to the next one.
       */
      room?: Quantity;
      sends?: Sends;
      /**
       * How many vehicles there are.
       */
      size?: number;
      speed?: Quantity;
      unload?: string;
      whenFree?: WhenFree;
    }
  | {
      kind: "sink";
    }
  /**
   * Sends each entity to one of its exits.
   */
  | {
      atLeast?: Quantity;
      attribute?: string | null;
      entityType?: string | null;
      kind: "select";
      /**
       * Absent means no limit.
       */
      maxWaiting?: number | null;
      rule?: SelectRule;
      /**
       * Percentage that takes exit 1. Only used by the rule `chance`.
       */
      share?: number;
      /**
       * A state of any type of entities.
       */
      state?: string | null;
    }
  /**
   * Keeps entities until enough are waiting. Then all of them go.
   */
  | {
      kind: "hold";
      releaseAt?: number;
      route?: Route;
    }
  /**
   * Opens and closes on a cycle. It is open when the run starts.
   */
  | {
      /**
       * From one opening to the next.
       */
      every?: Quantity;
      kind: "gate";
      /**
       * Absent means no limit.
       */
      maxWaiting?: number | null;
      /**
       * How long it stays open each time.
       */
      open?: Quantity;
      route?: Route;
      /**
       * The Schedule that says when it is open: while its number is above 0. Absent means that it follows its cycle.
       */
      schedule?: string | null;
    }
  /**
   * Entities go on at an Enter, without a link and without taking time.
   */
  | {
      kind: "exit";
      /**
       * The Enter where they come out. With a group of them, each entity goes to
       * the one with the fewest.
       */
      to?: string | null;
    }
  /**
   * Where entities from an Exit come out.
   */
  | {
      kind: "enter";
      route?: Route;
    }
  /**
   * Packs entities into a load, which then moves as one.
   */
  | {
      kind: "batch";
      route?: Route;
      /**
       * Entities in one load.
       */
      size?: number;
    }
  /**
   * Takes loads apart. Other entities pass.
   */
  | {
      kind: "unbatch";
      /**
       * Absent means no limit.
       */
      maxWaiting?: number | null;
      route?: Route;
    }
  /**
   * Makes copies. The entity takes exit 1 and its copies exit 2.
   */
  | {
      copies?: number;
      kind: "split";
      /**
       * Absent means no limit.
       */
      maxWaiting?: number | null;
    }
  /**
   * Waits for one entity from each of two links. The one from link 1 goes on,
   * and the other becomes a part of it.
   */
  | {
      kind: "combine";
      route?: Route;
    }
  /**
   * Waits for one entity from each of two links. Then each takes its own exit.
   */
  | {
      kind: "match";
    }
  /**
   * Workers build one entity from link 1 and several from link 2 together.
   */
  | {
      kind: "assemble";
      /**
       * As in a Service.
       */
      maxFinished?: number | null;
      /**
       * Entities from link 2 for each one from link 1.
       */
      parts?: number;
      route?: Route;
      /**
       * Time to build one.
       */
      time?: string;
      /**
       * Each worker builds one at a time.
       */
      workers?: number;
    }
  /**
   * Each entity from link 1 takes along those that wait from link 2.
   */
  | {
      kind: "pickUp";
      /**
       * Most that one takes along.
       */
      most?: number;
      route?: Route;
    }
  /**
   * What an entity took along takes exit 2, and the entity itself exit 1.
   */
  | {
      kind: "dropOff";
      /**
       * Absent means no limit.
       */
      maxWaiting?: number | null;
    }
  /**
   * Entities take workers from a pool, and keep them until a Release.
   */
  | {
      /**
       * The Enter where they go then. Absent means that they leave the model.
       */
      givesUpTo?: string | null;
      kind: "seize";
      /**
       * Absent means no limit.
       */
      maxWaiting?: number | null;
      order?: QueueOrder;
      /**
       * The attribute that decides, for `highestFirst` and `lowestFirst`.
       */
      orderBy?: string | null;
      /**
       * Entities that have waited this long give up. Absent means never.
       */
      patience?: string | null;
      /**
       * Workers for each entity.
       */
      perOrder?: number;
      /**
       * The Resource pool to take from.
       */
      pool?: string | null;
      route?: Route;
    }
  /**
   * Entities give back all workers that they have from a pool.
   */
  | {
      kind: "release";
      /**
       * The Resource pool to give back to.
       */
      pool?: string | null;
      route?: Route;
    }
  /**
   * Starts to time each entity.
   */
  | {
      kind: "startTimer";
      route?: Route;
    }
  /**
   * Measures the time since a Start timer.
   */
  | {
      kind: "stopTimer";
      route?: Route;
      /**
       * The Start timer to measure from.
       */
      start?: string | null;
    }
  /**
   * Lets only so many entities into an area.
   */
  | {
      kind: "zoneStart";
      /**
       * Absent means no limit.
       */
      maxWaiting?: number | null;
      /**
       * Most entities between here and the Zone end.
       */
      most?: number;
      route?: Route;
    }
  /**
   * Where the area of a Zone start ends.
   */
  | {
      kind: "zoneEnd";
      route?: Route;
      /**
       * The Zone start that this belongs to.
       */
      start?: string | null;
    }
  /**
   * Racks along one aisle, with places for entities. A Store puts them there, and
   * a Retrieve takes them out.
   */
  | {
      /**
       * Places next to each other in a rack.
       */
      bays?: number;
      /**
       * To pick up an entity, and again to put it down.
       */
      handling?: string;
      kind: "storage";
      /**
       * From the floor of one place to that of the next above it.
       */
      levelHeight?: Quantity;
      /**
       * Places above each other.
       */
      levels?: number;
      /**
       * Up and down.
       */
      liftSpeed?: Quantity;
      lifts?: Lifts;
      /**
       * How many machines there are.
       */
      machines?: number;
      movedBy?: StoredBy;
      next?: NextJob;
      /**
       * Of one place, along the aisle.
       */
      placeWidth?: Quantity;
      put?: PutAt;
      sides?: Sides;
      /**
       * Along the aisle.
       */
      speed?: Quantity;
      /**
       * Entities that are there when the run starts.
       */
      stock?: number;
      /**
       * Their type. Absent means that all types take turns.
       */
      stockType?: string | null;
      take?: TakeFirst;
    }
  /**
   * Entities are put away in a Storage, and stay there until a Retrieve takes
   * them out.
   */
  | {
      /**
       * The Enter where they go then. Absent means that they leave the model.
       */
      givesUpTo?: string | null;
      kind: "store";
      /**
       * Absent means no limit.
       */
      maxWaiting?: number | null;
      order?: QueueOrder;
      /**
       * The attribute that decides, for `highestFirst` and `lowestFirst`.
       */
      orderBy?: string | null;
      /**
       * Entities that have waited this long give up. Absent means never.
       */
      patience?: string | null;
      /**
       * The Storage where they are put.
       */
      storage?: string | null;
    }
  /**
   * Takes entities out of a Storage.
   */
  | {
      /**
       * For `type`.
       */
      entityType?: string | null;
      /**
       * The Enter where they go then. Absent means that they leave the model.
       */
      givesUpTo?: string | null;
      goesOn?: GoesOn;
      kind: "retrieve";
      /**
       * Entities on their way out or in OUT. Absent means no limit.
       */
      maxFinished?: number | null;
      /**
       * Absent means no limit.
       */
      maxWaiting?: number | null;
      order?: QueueOrder;
      /**
       * The attribute that decides, for `highestFirst` and `lowestFirst`.
       */
      orderBy?: string | null;
      /**
       * Entities that have waited this long give up. Absent means never.
       */
      patience?: string | null;
      route?: Route;
      /**
       * The Storage to take from.
       */
      storage?: string | null;
      wants?: Wants;
      when?: TakesOut;
    }
  /**
   * Takes the workers of a block away for a while, again and again.
   */
  | {
      counts?: Counts;
      /**
       * How many workers from the pool.
       */
      crew?: number;
      /**
       * From the end of one stop to the start of the next.
       */
      every?: string;
      kind: "downtime";
      lasts?: string;
      /**
       * Take workers from this pool for the repair. Absent means that it needs
       * nobody.
       */
      pool?: string | null;
      /**
       * The block that stops: a Service, Delay, Assemble or Resource pool. With a
       * group of them, all stop at the same time.
       */
      stops?: string | null;
      /**
       * How many of its workers stop. Absent means all of them.
       */
      units?: number | null;
      /**
       * Workers of a pool always finish first.
       */
      work?: AtStop;
    }
  /**
   * A copy of a subsystem.
   */
  | {
      kind: "subsystem";
      /**
       * Which one.
       */
      of?: string | null;
      /**
       * Its own values, by the ID of the shown setting. Others are as inside.
       */
      values?: {
        [k: string]: unknown;
      };
    }
  /**
   * A door of a subsystem.
   */
  | {
      kind: "wayIn";
      route?: Route;
    }
  /**
   * A door of a subsystem.
   */
  | {
      kind: "wayOut";
      route?: Route;
    };
/**
 * Which link an entity takes when there are several.
 */
export type Route = "shortestQueue" | "takeTurns" | "firstWithSpace";
/**
 * Which waiting entity goes next.
 */
export type QueueOrder =
  | "firstCome"
  | "newestFirst"
  | "rushFirst"
  | "lowestFirst"
  /**
   * The most of the attribute in `orderBy`.
   */
  | "highestFirst";
/**
 * What happens to work when its worker has to stop.
 */
export type AtStop =
  /**
   * It is done first.
   */
  | "finish"
  /**
   * It goes on later, where it stopped.
   */
  | "goOn"
  /**
   * It begins again later.
   */
  | "again";
/**
 * Whether an entity that goes first in the line also goes before work that has
 * begun, and what happens to that work.
 */
export type Interrupts =
  | "never"
  /**
   * The other one goes on later, where it stopped.
   */
  | "goOn"
  /**
   * The other one begins again later.
   */
  | "again";
/**
 * When a Service takes its setup time.
 */
export type SetupWhen =
  /**
   * Before each entity.
   */
  | "always"
  /**
   * Only before an entity of another type than the worker had last.
   */
  | "typeChanges";
/**
 * How a vehicle drives without a load. With one, it follows the link.
 */
export type Drives =
  | "straight"
  /**
   * Over the paths of the floor. Straight if it has none.
   */
  | "paths";
export type Energy =
  | "battery"
  /**
   * It never runs out.
   */
  | "endless";
/**
 * What vehicles do that meet on a path.
 */
export type Meet =
  /**
   * Nobody is ever in the way of anybody.
   */
  | "pass"
  /**
   * They wait for each other. That can end in a deadlock.
   */
  | "keepApart";
/**
 * The call that a vehicle takes when it is free.
 */
export type NextCall =
  /**
   * Whoever called first.
   */
  | "oldest"
  /**
   * The one with the shortest way to it.
   */
  | "nearest"
  /**
   * Rush orders before others.
   */
  | "rushFirst";
/**
 * The vehicle that goes, if several are free.
 */
export type Sends =
  | "nearest"
  /**
   * The one that has been free for the longest time.
   */
  | "longestIdle"
  /**
   * The one that has driven least.
   */
  | "leastUsed";
export type WhenFree =
  /**
   * A vehicle without work waits where it is.
   */
  | "stay"
  /**
   * It drives back to its Fleet.
   */
  | "goBack";
/**
 * How a Select picks an exit.
 */
export type SelectRule =
  | "shortestQueue"
  | "takeTurns"
  | "firstWithSpace"
  /**
   * Rush orders take exit 1, all others exit 2.
   */
  | "rush"
  /**
   * `share` percent take exit 1. The others are divided over the rest.
   */
  | "chance"
  /**
   * Entities of `entityType` take exit 1, all others exit 2.
   */
  | "type"
  /**
   * Those with at least `atLeast` of `attribute` take exit 1, all others
   * exit 2.
   */
  | "attribute"
  /**
   * Those in the state `state` take exit 1, all others exit 2.
   */
  | "state";
/**
 * When a machine lifts.
 */
export type Lifts =
  /**
   * While it moves along the aisle, as a crane does.
   */
  | "moving"
  /**
   * Only where it stands, as a truck does.
   */
  | "standing";
/**
 * Who moves entities between the front and their places.
 */
export type StoredBy =
  | "machines"
  /**
   * Nobody. It takes no time.
   */
  | "nobody";
/**
 * What a free machine does if there is something to put away and something to
 * fetch.
 */
export type NextJob =
  | "fetchFirst"
  /**
   * Whoever asked first.
   */
  | "oldest"
  /**
   * The other of the two, so that fewer trips are without a load.
   */
  | "takeTurns";
/**
 * The free place that an entity gets.
 */
export type PutAt =
  | "random"
  /**
   * The fastest to reach from the front.
   */
  | "nearest";
/**
 * Racks along the aisle of a Storage.
 */
export type Sides =
  | "one"
  /**
   * Two racks that face each other.
   */
  | "both";
/**
 * The entity that comes out, if several would do.
 */
export type TakeFirst =
  | "newest"
  | "nearest"
  /**
   * The one that has been there for the longest time.
   */
  | "oldest";
/**
 * What leaves a Retrieve. The other one is used up.
 */
export type GoesOn =
  /**
   * The entity that asked.
   */
  | "order"
  /**
   * What was stored.
   */
  | "stored";
/**
 * What a Retrieve takes out.
 */
export type Wants =
  | "any"
  /**
   * The type of the entity that asks.
   */
  | "sameType"
  /**
   * The type in `entityType`.
   */
  | "type";
/**
 * When a Retrieve takes something out.
 */
export type TakesOut =
  /**
   * One for each entity that comes in.
   */
  | "forOrders"
  /**
   * As long as there is space for what is ready. Nothing comes in.
   */
  | "byItself";
/**
 * When the time to the next stop runs.
 */
export type Counts =
  | "always"
  /**
   * Only while the block works.
   */
  | "working";
/**
 * What a conveyor does while the first entity has to wait at its end.
 */
export type WhenBlocked =
  /**
   * The others move on until they touch.
   */
  | "closeUp"
  /**
   * All of it stops.
   */
  | "stop";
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
export type DatabaseSystem =
  /**
   * One file with many tables.
   */
  | "sqlite"
  /**
   * Each file is one table.
   */
  | "csv";
/**
 * The form that the user applied last. The other one is made from it.
 */
export type FunctionLogic =
  /**
   * A diagram: the steps from top to bottom.
   */
  | {
      steps: LogicStep[];
    }
  /**
   * Luau: what stands between `function name(inputs)` and `end`.
   */
  | {
      script: string;
    };
/**
 * What lets an entity take an arrow.
 */
export type When =
  /**
   * This long after it came into the state.
   */
  | {
      kind: "after";
      time: string;
    }
  /**
   * By chance, this many times an hour on average. The number is found again
   * whenever something of the entity changes.
   */
  | {
      hourly: string;
      kind: "chance";
    }
  /**
   * As soon as `test` is true.
   */
  | {
      kind: "test";
    }
  /**
   * When a step sends it this message.
   */
  | {
      kind: "message";
      text: string;
    };
/**
 * `at`, `from` and `to` are a block or a group. Without `at`, it is the whole
 * model.
 */
export type Measures =
  /**
   * From creation to a Sink.
   */
  | {
      kind: "timeInModel";
    }
  /**
   * From the first time that an entity comes to `from` to the first time
   * after that it comes to `to`.
   */
  | {
      from?: string | null;
      kind: "timeBetween";
      to?: string | null;
    }
  | {
      at?: string | null;
      kind: "timeWaiting";
    }
  | {
      at?: string | null;
      kind: "timeAtWork";
    }
  /**
   * How many are there, on average over time.
   */
  | {
      at?: string | null;
      kind: "ordersThere";
    }
  /**
   * The share of the time that the workers work.
   */
  | {
      at?: string | null;
      kind: "workersBusy";
    }
  /**
   * What it cost in the run.
   */
  | {
      /**
       * Also a link, or a copy of a subsystem.
       */
      at?: string | null;
      kind: "cost";
    }
  /**
   * What each entity that left at a Sink had cost.
   */
  | {
      kind: "costOfOrder";
    }
  /**
   * Calculates with others: `average("Time to finish") / 2`.
   */
  | {
      formula: string;
      kind: "formula";
    };
export type Fills =
  /**
   * When it arrives.
   */
  | "arrival"
  /**
   * The name of its type.
   */
  | "type"
  /**
   * This attribute, by its ID.
   */
  | {
      attribute: string;
    };
/**
 * How the texts in a column are written, and what formulas read from them.
 */
export type ColumnKind =
  | "text"
  | "number"
  /**
   * Without a fraction.
   */
  | "whole"
  /**
   * `40 s`. Formulas read seconds.
   */
  | "time"
  /**
   * `2026-01-05 08:12`. Formulas read the seconds since the run started.
   */
  | "dateTime"
  /**
   * `08:12`. Formulas read the seconds since midnight, like `time_of_day()`.
   */
  | "timeOfDay"
  /**
   * `yes` or `no`.
   */
  | "yesNo";
/**
 * What a number is about.
 */
export type What =
  | "left"
  | "lost"
  | "mostWaiting"
  | "typeLeft"
  | "averageWaiting"
  | "blockUtilisation"
  | "gaveUp"
  | "poolUtilisation"
  | "takenOut"
  | "statisticTime"
  | "statisticShare"
  | "statisticMostTime"
  | "statisticMostCost"
  /**
   * Seconds from creation to the Sink.
   */
  | "timeInSystem"
  /**
   * Share of the time of all workers.
   */
  | "utilisation"
  /**
   * Of a type: seconds from creation to the Sink.
   */
  | "typeTime"
  /**
   * Of a state: its share of the entities that left at a Sink.
   */
  | "stateShare"
  /**
   * Seconds of each stay.
   */
  | "stateTime"
  /**
   * How many were in it, on average.
   */
  | "inState"
  /**
   * Of a block, in seconds.
   */
  | "waitingTime"
  /**
   * Seconds that a Stop timer measured.
   */
  | "timed"
  /**
   * Of a Fleet: seconds that an entity waited for its vehicle.
   */
  | "vehicleWait"
  /**
   * Entities that its vehicles delivered.
   */
  | "delivered"
  /**
   * Metres that its vehicles drove without a load.
   */
  | "drivenEmpty"
  /**
   * Share of the time that they waited for others on their way.
   */
  | "heldUp"
  /**
   * Of a conveyor: how many were on it, on average.
   */
  | "onBelt"
  /**
   * Share of the time that the first one had to wait at its end.
   */
  | "beltBlocked"
  /**
   * Of a Storage: seconds that entities were in their place.
   */
  | "stayTime"
  /**
   * Seconds until a machine came.
   */
  | "machineWait"
  /**
   * Share of the time of its machines.
   */
  | "machinesBusy"
  /**
   * Share of the time that a Downtime took.
   */
  | "down"
  /**
   * What logic counted under a name.
   */
  | "count"
  /**
   * The average of what logic recorded under a name.
   */
  | "recorded"
  /**
   * Of a statistic of the model: its average or its result, as a number, in
   * seconds, or as a share.
   */
  | "statistic"
  /**
   * 95% stay below this: a number, or in seconds.
   */
  | "statisticMost"
  /**
   * The share that stays within its target.
   */
  | "statisticWithin"
  /**
   * The same as [`Self::Statistic`] and [`Self::StatisticMost`], for money.
   */
  | "statisticCost"
  /**
   * All money of the run, in the currency of the model.
   */
  | "totalCost"
  /**
   * The same for each entity that left at a Sink.
   */
  | "costPerOrder"
  /**
   * Of that, what is paid for workers who have nothing to do.
   */
  | "idleCost"
  /**
   * Of a block, pool or link.
   */
  | "costAt";

/**
 * Everything that the studio exchanges with the engine, in one schema, so
 * shared types are generated once.
 */
export interface Documents {
  blockSpecs: BlockSpec[];
  diagnostics: Diagnostic[];
  experiments: ExperimentsDocument;
  layout: LayoutDocument;
  model: ModelDocument;
  tests: TestsDocument;
}
export interface BlockSpec {
  /**
   * What can cost money here.
   */
  costs: CostSpec[];
  /**
   * Settings of a new block.
   */
  defaults: {
    [k: string]: unknown;
  };
  description: string;
  /**
   * What it does with an entity by itself, for the diagram of its logic.
   * Empty if it has no hooks.
   */
  flow: BuiltIn[];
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
   * Its exits have numbers that matter.
   */
  numberedOut: boolean;
  /**
   * Everyday words that find it in the Objects panel.
   */
  search: string[];
  /**
   * What waits at its second entrance, if it tells its links apart.
   */
  secondIn?: string | null;
  settings: SettingSpec[];
  /**
   * Name of its drawing in the renderer.
   */
  symbol: string;
}
/**
 * One amount that people can fill in.
 */
export interface CostSpec {
  help: string;
  /**
   * The field in `Costs`.
   */
  key: CostKey;
  label: string;
  /**
   * Show it only while other settings are empty, or filled in.
   */
  when: Condition[];
}
export interface Condition {
  filled: boolean;
  key: string;
  /**
   * If there are any, the other setting must have one of these.
   */
  values: string[];
}
/**
 * A step that belongs to the block, and the place below it.
 */
export interface BuiltIn {
  /**
   * The user's own steps go below it.
   */
  hook?: Hook | null;
  name: string;
  /**
   * The settings that decide about it.
   */
  settings: string[];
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
   * Show it only while other settings are empty, or filled in.
   */
  when: Condition[];
}
export interface ChoiceOption {
  label: string;
  value: string;
}
export interface Diagnostic {
  /**
   * The block, connection or parameter. Absent for the model as a whole.
   */
  element?: string | null;
  /**
   * In the logic of a block: the line of a script, or the number of a step.
   */
  line?: number | null;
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
 * The contents of `experiments.json`.
 */
export interface ExperimentsDocument {
  /**
   * The settings that scenarios can change.
   */
  factors?: Factor[];
  /**
   * Runs of each scenario, each with other random numbers.
   */
  replications?: number;
  /**
   * Variants of the model. The model as it is always comes first, and is not
   * in this list.
   */
  scenarios?: Scenario[];
  /**
   * Same number as in `model.json`.
   */
  schemaVersion: number;
  /**
   * Start of the random numbers. All scenarios get the same ones.
   */
  seed?: number;
  /**
   * Results leave out this time at the start of each run.
   */
  warmUp?: Quantity | null;
}
/**
 * One setting of one block.
 */
export interface Factor {
  /**
   * An object, or something from the lists of the model: the `value` of an
   * input, or the `hours` of a schedule or an arrival rate.
   */
  block: string;
  id: string;
  /**
   * The field in its settings. In a subsystem, the ID of what that one shows.
   */
  key: string;
  /**
   * Where the block is, if it is inside a subsystem. All copies change.
   */
  subsystem?: string | null;
}
export interface Scenario {
  id: string;
  name: string;
  /**
   * By the ID of the factor. Others stay as they are in the model.
   */
  values?: {
    [k: string]: unknown;
  };
}
/**
 * A number with its unit, such as `{ "value": 90, "unit": "s" }`.
 */
export interface Quantity {
  unit: Unit;
  value: number;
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
   * What is drawn on the floor itself.
   */
  floor?: FloorPlan;
  /**
   * Same number as in `model.json`.
   */
  schemaVersion: number;
  /**
   * Where the states of all types stand in their diagrams, in pixels. A state
   * with others inside is drawn around them, and has no place of its own.
   */
  states?: {
    [k: string]: Point;
  };
  /**
   * The inside of each subsystem, on a floor of its own.
   */
  subsystems?: {
    [k: string]: SubsystemLayout;
  };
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
   * What it looks like instead of its standard tile.
   */
  look?: Look | null;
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
 * Paths, areas and measurements on one floor.
 */
export interface FloorPlan {
  areas?: {
    [k: string]: Area;
  };
  measures?: {
    [k: string]: MeasuredLine;
  };
  paths?: {
    [k: string]: Path;
  };
  /**
   * A drawing of the building, below everything else.
   */
  picture?: FloorPicture | null;
  /**
   * Where paths begin, end and meet.
   */
  points?: {
    [k: string]: PathPoint;
  };
}
/**
 * A marked part of the floor. It never changes a result.
 */
export interface Area {
  color?: string | null;
  length: number;
  name: string;
  width: number;
  /**
   * The back left corner.
   */
  x: number;
  y: number;
}
/**
 * A line that shows how long it is.
 */
export interface MeasuredLine {
  from: Point;
  to: Point;
}
/**
 * A straight way between two points, such as an aisle.
 */
export interface Path {
  /**
   * The ID of a point.
   */
  from: string;
  name?: string;
  /**
   * Vehicles that keep apart cannot pass each other here, so they take turns
   * if they come from both sides.
   */
  narrow?: boolean;
  /**
   * Only in the direction from `from` to `to`.
   */
  oneWay?: boolean;
  to: string;
  /**
   * In metres. Absent means 2. It only changes the drawing.
   */
  width?: number | null;
}
export interface FloorPicture {
  /**
   * The name of a file in `assets/`.
   */
  file: string;
  length: number;
  /**
   * From 0, which cannot be seen, to 1.
   */
  strength?: number;
  width: number;
  /**
   * The back left corner.
   */
  x: number;
  y: number;
}
export interface PathPoint {
  name?: string;
  x: number;
  y: number;
}
export interface SubsystemLayout {
  blocks?: {
    [k: string]: BlockLayout;
  };
  connections?: {
    [k: string]: ConnectionLayout;
  };
  floor?: FloorPlan;
}
/**
 * The contents of `model.json`.
 *
 * Elements are stored by ID in sorted order, so a small change is a small diff.
 */
export interface ModelDocument {
  /**
   * How many entities come in an hour, which Sources can follow.
   */
  arrivalRates?: {
    [k: string]: Schedule;
  };
  /**
   * What is known about every entity, such as its number of lines.
   */
  attributes?: {
    [k: string]: Attribute;
  };
  blocks?: {
    [k: string]: Block;
  };
  connections?: {
    [k: string]: Connection;
  };
  /**
   * Those that amounts can be in, with the one of the model.
   */
  currencies?: {
    [k: string]: Currency;
  };
  /**
   * The currency of the model. All others are converted to it.
   */
  currency?: string | null;
  /**
   * Where tables were copied from. A run never needs them.
   */
  databases?: {
    [k: string]: Database;
  };
  entityTypes?: {
    [k: string]: EntityType;
  };
  /**
   * Logic with a name, which every block can use.
   */
  functions?: {
    [k: string]: SharedFunction;
  };
  /**
   * Blocks that belong together, to measure, stop or choose as one.
   */
  groups?: {
    [k: string]: ObjectGroup;
  };
  /**
   * Who made it. For people.
   */
  madeBy?: string;
  /**
   * Name shown to the user.
   */
  name: string;
  /**
   * For people. Never changes a result.
   */
  notes?: string;
  parameters?: {
    [k: string]: Parameter;
  };
  run?: RunPeriod;
  /**
   * Working hours, which Services, Resource pools and Gates can follow.
   */
  schedules?: {
    [k: string]: Schedule;
  };
  /**
   * Version of the document format. Older versions are migrated on load.
   */
  schemaVersion: number;
  /**
   * Results that the model asks for under a name of its own.
   */
  statistics?: {
    [k: string]: Statistic;
  };
  /**
   * Parts of a model that can be used many times.
   */
  subsystems?: {
    [k: string]: Subsystem;
  };
  /**
   * Data that formulas look up, and that Sources take their entities from.
   */
  tables?: {
    [k: string]: Table;
  };
  /**
   * Values of the whole model that logic changes during a run.
   */
  variables?: {
    [k: string]: Variable;
  };
}
/**
 * A number that changes during the week. Each number holds until the next time,
 * also past midnight. A day without hours is free: the number is 0 from the
 * first time that the day before has.
 */
export interface Schedule {
  /**
   * A weekday is in one of them at most.
   */
  hours: WeekHours[];
  name: string;
  /**
   * For people. Never changes a result.
   */
  notes?: string;
  /**
   * Holidays, and days with other hours. They come before the weekday.
   */
  singles?: SingleDays[];
}
/**
 * Weekdays with the same hours.
 */
export interface WeekHours {
  /**
   * Absent means every day.
   */
  days?: Weekday[];
  /**
   * In any order.
   */
  times: ScheduleTime[];
}
export interface ScheduleTime {
  /**
   * Time of day.
   */
  from: string;
  /**
   * The number from then on.
   */
  level: number;
}
/**
 * Dates that are not like other days of the week.
 */
export interface SingleDays {
  /**
   * Each as `yyyy-mm-dd`.
   */
  dates: string[];
  /**
   * Absent means that these days are free.
   */
  times?: ScheduleTime[];
}
/**
 * A value that each entity has.
 */
export interface Attribute {
  /**
   * If it is a choice: what it can be.
   */
  choices?: string[];
  /**
   * The value of an entity when nothing else sets it. Absent means 0, no, the
   * first choice or an empty text. A choice, a text, `yes` and `no` are
   * written as they are.
   */
  default?: string | null;
  measures: Kind;
  name: string;
  /**
   * For people. Never changes a result.
   */
  notes?: string;
}
/**
 * Something that entities pass through, or that serves those which do.
 */
export interface Block {
  costs?: Costs | null;
  /**
   * What the user added to what it does by itself.
   */
  logic?: Logic | null;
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
 * What one block or link costs. Costs never change what happens in a run, and a
 * mistake in them never stops one.
 */
export interface Costs {
  /**
   * What all of it should cost in a whole run. Never changes a result.
   */
  budget?: Amount | null;
  /**
   * Each entity, once. Of a Downtime: each stop.
   */
  eachOrder?: Amount | null;
  /**
   * One entity that is here for one hour.
   */
  orderHour?: Amount | null;
  /**
   * Which hours of the workers are paid.
   */
  paid?: Paid;
  /**
   * One worker, machine or vehicle, for one hour. It cannot depend on the
   * entity.
   */
  workerHour?: Amount | null;
}
/**
 * An amount of money.
 */
export interface Amount {
  /**
   * A number such as `12.50`, or a formula such as `wage * 1.5` or
   * `entity.lines * 0.2`. It never varies by chance.
   */
  amount: string;
  /**
   * Absent means the currency of the model.
   */
  currency?: string | null;
}
/**
 * A link from the OUT node of one block to the IN node of another.
 */
export interface Connection {
  /**
   * It is a conveyor. Not together with `movedBy`.
   */
  belt?: Belt | null;
  costs?: Costs | null;
  distance?: Distance;
  /**
   * The same for the links into an object.
   */
  entranceOrder?: number;
  /**
   * The exits of an object are numbered from the lowest, and by ID where it
   * is the same.
   */
  exitOrder?: number;
  from: string;
  /**
   * The Way out that it leaves by, if `from` is a subsystem. Absent means the
   * first.
   */
  fromWay?: string | null;
  /**
   * How many can be on their way at once. Absent means no limit. With a Fleet,
   * its vehicles are the limit, and on a conveyor the room.
   */
  maxMoving?: number | null;
  /**
   * The Fleet that carries them, with its own speed. Absent means that they
   * move by themselves.
   */
  movedBy?: string | null;
  name?: string;
  notes?: string;
  speed?: Quantity;
  to: string;
  /**
   * The Way in that it enters by, if `to` is a subsystem.
   */
  toWay?: string | null;
}
/**
 * What makes a link a conveyor. Entities stay in order, and wait on it until
 * the next block can use them.
 */
export interface Belt {
  /**
   * What each entity takes up along the conveyor, with the gap to the next one.
   */
  room?: Quantity;
  whenBlocked?: WhenBlocked;
}
/**
 * Money that amounts can be in.
 */
export interface Currency {
  /**
   * Its code, such as `USD`.
   */
  name: string;
  /**
   * For people, such as where the rate is from. Never changes a result.
   */
  notes?: string;
  /**
   * Shown with amounts, such as `$`. Absent means the code.
   */
  sign?: string;
  /**
   * In words, such as `US dollar`.
   */
  title?: string;
  /**
   * What one of it is worth in the currency of the model. That one itself has
   * none.
   */
  worth?: number | null;
}
/**
 * Data outside the model. It has no place for a password, and nothing opens it
 * before somebody asks for it.
 */
export interface Database {
  /**
   * Names of the files, without their folders.
   */
  files?: string[];
  name: string;
  /**
   * For people. Never changes a result.
   */
  notes?: string;
  system: DatabaseSystem;
}
/**
 * Entities of one type look the same, and get their attributes in the same way.
 */
export interface EntityType {
  /**
   * `#rrggbb`.
   */
  color: string;
  name: string;
  /**
   * For people. Never changes a result.
   */
  notes?: string;
  /**
   * The state in which they begin.
   */
  start?: string | null;
  /**
   * What each of them can be in, such as fresh and spoiled, and how it goes
   * from one to the next. No two states of a model have the same ID.
   */
  states?: {
    [k: string]: State;
  };
  /**
   * By the ID of the attribute. One that is not here has its default.
   */
  values?: {
    [k: string]: string;
  };
}
/**
 * An entity is in one state at a time, and in all those around it.
 */
export interface State {
  /**
   * The ways out of it. If several could go at once, the first one does.
   */
  arrows?: Arrow[];
  /**
   * `#rrggbb`. Entities have this colour while they are in it. Absent means
   * that of the state around it, or of the type.
   */
  color?: string | null;
  /**
   * Runs when an entity comes into it.
   */
  enter?: FunctionLogic;
  /**
   * The state around this one.
   */
  inside?: string | null;
  /**
   * Runs when an entity goes to another one.
   */
  leave?: FunctionLogic;
  name: string;
  /**
   * For people. Never changes a result.
   */
  notes?: string;
  /**
   * If there are states inside: the one in which entities begin.
   */
  start?: string | null;
}
/**
 * How an entity goes from one state to another.
 */
export interface Arrow {
  /**
   * If there are states inside of where it goes: on with the one in which the
   * entity was last, and not with the first.
   */
  back?: boolean;
  /**
   * Runs on the way, after `leave` and before `enter`.
   */
  steps?: FunctionLogic;
  /**
   * It goes only if this is true. Otherwise the time starts again, and a
   * message is lost.
   */
  test?: string | null;
  to: string;
  when: When;
}
/**
 * Logic with a name. It runs where the logic of a block uses it, and works with
 * the entity that is there. It takes no time.
 */
export interface SharedFunction {
  /**
   * What it calls each number that it is given.
   */
  inputs?: string[];
  logic: FunctionLogic;
  /**
   * As formulas and scripts write it, such as `walk_time`.
   */
  name: string;
  /**
   * For people. Never changes a result.
   */
  notes?: string;
}
/**
 * Blocks of the model that belong together.
 */
export interface ObjectGroup {
  items?: string[];
  name: string;
  /**
   * For people. Never changes a result.
   */
  notes?: string;
}
/**
 * A named value that several settings can use.
 */
export interface Parameter {
  name: string;
  /**
   * For people. Never changes a result.
   */
  notes?: string;
  value: Quantity;
}
/**
 * The simulated period: times of day, on one day or several.
 */
export interface RunPeriod {
  /**
   * The date of day 1, as `yyyy-mm-dd`. 2026-01-05, a Monday, if it is absent.
   */
  date?: string | null;
  /**
   * The day of the stop, where 1 is the day of the start. At most 366.
   */
  days?: number | null;
  /**
   * `hh:mm`, `hh:mm:ss` or `hh:mm:ss.mmm`.
   */
  start: string;
  /**
   * Without `days`, a stop time at or before the start is on the next day.
   */
  stop: string;
}
/**
 * Something that every run measures. A mistake in it never stops a run.
 */
export interface Statistic {
  measures: Measures;
  /**
   * What formulas of other statistics call it, in quotes.
   */
  name: string;
  /**
   * For people. Never changes a result.
   */
  notes?: string;
  /**
   * Measures only entities of this type.
   */
  of?: string | null;
  /**
   * Of a time, or of the cost of an entity in the currency of the model: the
   * results say how many entities stay within it.
   */
  target?: Quantity | null;
}
/**
 * Blocks that belong together. Each block of the kind `subsystem` is a copy of
 * its own. Way in and Way out are its doors.
 */
export interface Subsystem {
  blocks?: {
    [k: string]: Block;
  };
  connections?: {
    [k: string]: Connection;
  };
  name: string;
  notes?: string;
  /**
   * What each copy can set for itself.
   */
  settings?: {
    [k: string]: ShownSetting;
  };
}
/**
 * A setting of a block inside that shows outside. The value inside is the one
 * that a new copy begins with.
 */
export interface ShownSetting {
  block: string;
  /**
   * The field in its settings. In a subsystem, the ID of what that one shows.
   */
  key: string;
  name: string;
}
/**
 * Rows of data that formulas and Sources read.
 */
export interface Table {
  columns: Column[];
  /**
   * Where the rows are from. Absent if they were typed or read from a file once.
   */
  copy?: CopyOf | null;
  /**
   * What formulas call it: letters, digits and `_`.
   */
  name: string;
  /**
   * For people. Never changes a result.
   */
  notes?: string;
  /**
   * Each has a text for every column. An empty one means that there is none.
   */
  rows?: string[][];
}
export interface Column {
  /**
   * The value of a new row.
   */
  default?: string;
  /**
   * What it gives an entity when a Source takes its entities from the table.
   */
  fills?: Fills | null;
  holds: ColumnKind;
  /**
   * No two columns of a table have the same.
   */
  id: string;
  /**
   * Each row has its own value here, so formulas look a row up by it.
   */
  key?: boolean;
  /**
   * What formulas call it: letters, digits and `_`.
   */
  name: string;
  /**
   * For people. Never changes a result.
   */
  notes?: string;
  /**
   * No row may leave it empty.
   */
  required?: boolean;
}
/**
 * The origin of a table. For people, and to copy it again: never changes a result.
 */
export interface CopyOf {
  /**
   * When it was copied, such as `2026-01-05 08:12`.
   */
  at: string;
  database: string;
  /**
   * Its name there.
   */
  table: string;
  /**
   * Only these rows: a condition in SQL, such as `lines > 2`. Empty means all.
   */
  where?: string;
}
/**
 * A value of the whole model that logic changes during a run.
 */
export interface Variable {
  /**
   * If it is a choice: what it can be.
   */
  choices?: string[];
  measures: Kind;
  /**
   * What formulas call it: letters, digits and `_`.
   */
  name: string;
  /**
   * For people. Never changes a result.
   */
  notes?: string;
  /**
   * The value when a run starts, written like the default of an attribute.
   */
  start: string;
}
/**
 * The contents of `tests.json`.
 */
export interface TestsDocument {
  /**
   * Same number as in `model.json`.
   */
  schemaVersion: number;
  tests?: ModelTest[];
}
/**
 * An average over all runs of the experiment that must lie in a range.
 */
export interface ModelTest {
  id: string;
  max?: number | null;
  measure: Measure;
  /**
   * Times are in seconds, and shares are from 0 to 1.
   */
  min?: number | null;
  /**
   * Of the experiment. Without one, the model as it is.
   */
  scenario?: string | null;
}
/**
 * One number that every run has.
 */
export interface Measure {
  /**
   * The block, pool, type, state or conveyor. Inside a subsystem: `copy/block`.
   */
  element?: string | null;
  /**
   * That logic gave it.
   */
  name?: string | null;
  what: What;
}
