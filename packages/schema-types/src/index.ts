// GENERATED from crates/sim-schema by `pnpm gen`. Do not edit.

/**
 * A moment at which the logic of a block runs.
 */
export type Hook =
  | "on_create"
  | "on_arrive"
  | "on_start"
  | "on_finish"
  | "on_leave"
  /**
   * Of a Population: each time its agents act.
   */
  | "on_act";
/**
 * Decides the shape and colour of the tile.
 */
export type Group = "flow" | "routing" | "grouping" | "resources" | "timing" | "storage" | "agents" | "subsystems";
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
   * How many agents there are.
   */
  | "agents"
  /**
   * The number of a Schedule.
   */
  | "level"
  /**
   * Whether a Downtime goes on.
   */
  | "down";
export type SettingKind =
  /**
   * A `ValueSource`.
   */
  | {
      dimension: Dimension;
      /**
       * What it means when it is empty. Absent if it has to be filled in.
       */
      empty?: string | null;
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
   * Times of day, and a number from each on.
   */
  | {
      type: "times";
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
  | "number";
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
/**
 * The form that the user applied last. The other one is made from it.
 */
export type Logic =
  /**
   * A diagram: the steps at each moment, from top to bottom.
   */
  | {
      steps: {
        [k: string]: LogicStep[];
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
   * Changes something of the entity, such as `order.rush`, or gives a name to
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
   * Tells the entity something, for the arrows between its states. An agent
   * can also tell others.
   */
  | {
      do: "message";
      text: string;
      to?: Receiver;
    }
  /**
   * An agent sets out to another place.
   */
  | {
      do: "move";
      to: Goal;
      /**
       * Metres. Only if it stays near, and not in a grid.
       */
      within?: string | null;
    }
  /**
   * An agent makes another one like it, which begins next to it.
   */
  | {
      do: "create";
    }
  /**
   * An agent leaves the model.
   */
  | {
      do: "remove";
    };
/**
 * Who gets a message.
 */
export type Receiver =
  /**
   * The entity whose logic runs.
   */
  | "itself"
  /**
   * One of its contacts, by chance.
   */
  | "contact"
  /**
   * Each of its contacts.
   */
  | "contacts"
  /**
   * One of the others in the population, by chance.
   */
  | "anyone"
  /**
   * All others in the population.
   */
  | "everyone";
/**
 * Where an agent goes.
 */
export type Goal =
  /**
   * Any place in the area, or any free cell of a grid.
   */
  | "anywhere"
  /**
   * Not further than `within`, or to a free cell next to it.
   */
  | "near"
  /**
   * It stays where it is until the next step like this.
   */
  | "nowhere";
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
       * The type of the entities. Absent means none.
       */
      entityType?: string | null;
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
       * The Schedule that says how many arrive in an hour, instead of `every`. Absent means the same all day.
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
      patience?: ValueSource | null;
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
      patience?: ValueSource | null;
      route?: Route;
      /**
       * How long each entity stays.
       */
      time?: ValueSource;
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
      patience?: ValueSource | null;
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
      time?: ValueSource;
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
      load?: ValueSource;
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
      unload?: ValueSource;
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
       * The Enter where they come out.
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
      time?: ValueSource;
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
      patience?: ValueSource | null;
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
      handling?: ValueSource;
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
      patience?: ValueSource | null;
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
      patience?: ValueSource | null;
      route?: Route;
      /**
       * The Storage to take from.
       */
      storage?: string | null;
      wants?: Wants;
      when?: TakesOut;
    }
  /**
   * People, animals or things that decide for themselves. Each is an entity of
   * one type, and is in the states of that type.
   */
  | {
      /**
       * Which cells are near, in a grid.
       */
      around?: Around;
      /**
       * From one cell of a grid to the next.
       */
      cell?: Quantity;
      /**
       * Of a grid.
       */
      columns?: number;
      contacts?: Contacts;
      /**
       * How many there are when the run starts.
       */
      count?: number;
      /**
       * The type of its agents.
       */
      entityType?: string | null;
      /**
       * Time from one moment at which all agents act to the next. Absent means
       * that there are none.
       */
      every?: ValueSource | null;
      kind: "population";
      length?: Quantity;
      /**
       * How many contacts each has on average, or each new one gets.
       */
      links?: number;
      moves?: Moves;
      otherState?: string | null;
      /**
       * So many of them begin in the state `other_state`.
       */
      others?: number | null;
      placed?: Placed;
      /**
       * How far away a contact can be, in an area.
       */
      reach?: Quantity;
      /**
       * How long they stay at each place. Absent means not at all.
       */
      rest?: ValueSource | null;
      /**
       * Percentage of the links in a circle that lead anywhere.
       */
      rewired?: number;
      rows?: number;
      space?: Space;
      speed?: Quantity;
      turns?: Turns;
      /**
       * Of an area.
       */
      width?: Quantity;
    }
  /**
   * A number that changes during the day. Other blocks follow it.
   */
  | {
      kind: "schedule";
      /**
       * In any order. Before the first time, the number of the last one holds,
       * because every day is the same.
       */
      times?: ScheduleTime[];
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
      every?: ValueSource;
      kind: "downtime";
      lasts?: ValueSource;
      /**
       * Take workers from this pool for the repair. Absent means that it needs
       * nobody.
       */
      pool?: string | null;
      /**
       * The block that stops: a Service, Delay, Assemble or Resource pool.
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
    }
  /**
   * What the entity has. A number is multiplied by the value of `each`.
   */
  | {
      each?: Quantity | null;
      from: "attribute";
      id: string;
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
 * The cells around one in a grid.
 */
export type Around =
  | "eight"
  /**
   * Those that share a side with it.
   */
  | "four";
/**
 * Who knows whom among the agents.
 */
export type Contacts =
  | "everyone"
  /**
   * Whoever is near at that moment.
   */
  | "near"
  /**
   * Fixed links between pairs that chance chooses.
   */
  | "random"
  /**
   * Links to the next ones in a circle.
   */
  | "ring"
  /**
   * As in a circle, but some links lead anywhere.
   */
  | "smallWorld"
  /**
   * Whoever has many links gets more of them.
   */
  | "hubs";
/**
 * What agents do as long as no step says where they go.
 */
export type Moves =
  | "stay"
  /**
   * They walk to one place after the other.
   */
  | "wander";
/**
 * How agents are spread over an area at the start.
 */
export type Placed =
  | "random"
  | "circle"
  /**
   * In rows.
   */
  | "evenly";
/**
 * Where agents can be.
 */
export type Space =
  /**
   * Anywhere in an area.
   */
  | "area"
  /**
   * In the cells of a grid. Each has room for one.
   */
  | "grid";
/**
 * Who acts first, when all agents act at the same moment.
 */
export type Turns =
  /**
   * Whoever was there first.
   */
  | "byNumber"
  /**
   * Another order each time, by chance.
   */
  | "shuffled";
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
      time: ValueSource;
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
    }
  /**
   * When an agent is where it was going.
   */
  | {
      kind: "arrives";
    };
/**
 * What a number is about.
 */
export type What =
  | "left"
  | "lost"
  | "mostWaiting"
  | "typeLeft"
  | "agentsAtEnd"
  | "averageWaiting"
  | "blockUtilisation"
  | "gaveUp"
  | "poolUtilisation"
  | "takenOut"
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
   * The most that were in it at once.
   */
  | "mostInState"
  /**
   * How many are in it at the end.
   */
  | "inStateAtEnd"
  /**
   * How many came into it, with those that began in it.
   */
  | "cameIntoState"
  /**
   * Of a Population: how many agents there were, on average.
   */
  | "agents"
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
  | "recorded";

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
export interface Condition {
  filled: boolean;
  key: string;
  /**
   * If there are any, the other setting must have one of these.
   */
  values: string[];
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
  /**
   * Parts of a model that can be used many times.
   */
  subsystems?: {
    [k: string]: Subsystem;
  };
}
/**
 * A value that each entity has.
 */
export interface Attribute {
  /**
   * What it measures: a number or a time.
   */
  measures: Dimension;
  name: string;
}
/**
 * Something that entities pass through, or that serves those which do.
 */
export interface Block {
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
 * A link from the OUT node of one block to the IN node of another.
 */
export interface Connection {
  /**
   * It is a conveyor. Not together with `movedBy`.
   */
  belt?: Belt | null;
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
 * Entities of one type look the same, and get their attributes in the same way.
 */
export interface EntityType {
  /**
   * `#rrggbb`.
   */
  color: string;
  name: string;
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
   * By the ID of the attribute. One that is not here is 0.
   */
  values?: {
    [k: string]: ValueSource;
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
   * Only for an arrow back to its own state: the entity does the steps, but
   * does not leave the state. The times of other arrows go on.
   */
  stay?: boolean;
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
