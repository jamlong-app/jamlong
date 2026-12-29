//! `model.json`: what the simulation does.

use crate::costs::{Costs, Currency};
use crate::units::{Dimension, Quantity, Unit};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

/// Current version of the document format.
pub const SCHEMA_VERSION: u32 = 4;

/// A stable ID of a block, connection or parameter. Names can change; IDs do not.
pub type Id = String;

/// The contents of `model.json`.
///
/// Elements are stored by ID in sorted order, so a small change is a small diff.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ModelDocument {
    /// Version of the document format. Older versions are migrated on load.
    pub schema_version: u32,
    /// Name shown to the user.
    pub name: String,
    /// Who made it. For people.
    #[serde(default, rename = "madeBy", skip_serializing_if = "String::is_empty")]
    pub made_by: String,
    /// For people. Never changes a result.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub notes: String,
    #[serde(default)]
    pub run: RunPeriod,
    #[serde(default)]
    pub parameters: BTreeMap<Id, Parameter>,
    /// What is known about every entity, such as its number of lines.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub attributes: BTreeMap<Id, Attribute>,
    #[serde(
        default,
        rename = "entityTypes",
        skip_serializing_if = "BTreeMap::is_empty"
    )]
    pub entity_types: BTreeMap<Id, EntityType>,
    /// Logic with a name, which every block can use.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub functions: BTreeMap<Id, SharedFunction>,
    /// Working hours, which Services, Resource pools and Gates can follow.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub schedules: BTreeMap<Id, Schedule>,
    /// Values of the whole model that logic changes during a run.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub variables: BTreeMap<Id, Variable>,
    /// Data that formulas look up, and that Sources take their entities from.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub tables: BTreeMap<Id, Table>,
    /// Where tables were copied from. A run never needs them.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub databases: BTreeMap<Id, Database>,
    /// Blocks that belong together, to measure, stop or choose as one.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub groups: BTreeMap<Id, ObjectGroup>,
    /// Results that the model asks for under a name of its own.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub statistics: BTreeMap<Id, Statistic>,
    /// The currency of the model. All others are converted to it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub currency: Option<Id>,
    /// Those that amounts can be in, with the one of the model.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub currencies: BTreeMap<Id, Currency>,
    /// How many entities come in an hour, which Sources can follow.
    #[serde(
        default,
        rename = "arrivalRates",
        skip_serializing_if = "BTreeMap::is_empty"
    )]
    pub arrival_rates: BTreeMap<Id, Schedule>,
    /// Parts of a model that can be used many times.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub subsystems: BTreeMap<Id, Subsystem>,
    #[serde(default)]
    pub blocks: BTreeMap<Id, Block>,
    #[serde(default)]
    pub connections: BTreeMap<Id, Connection>,
}

/// The simulated period: times of day, on one day or several.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct RunPeriod {
    /// `hh:mm`, `hh:mm:ss` or `hh:mm:ss.mmm`.
    pub start: String,
    /// Without `days`, a stop time at or before the start is on the next day.
    pub stop: String,
    /// The day of the stop, where 1 is the day of the start. At most 366.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[schemars(range(min = 1, max = 366))]
    pub days: Option<u32>,
    /// The date of day 1, as `yyyy-mm-dd`. 2026-01-05, a Monday, if it is absent.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub date: Option<String>,
}

impl Default for RunPeriod {
    fn default() -> Self {
        Self {
            start: "08:00".to_owned(),
            stop: "16:00".to_owned(),
            days: None,
            date: None,
        }
    }
}

/// A named value that several settings can use.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Parameter {
    pub name: String,
    /// For people. Never changes a result.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub notes: String,
    pub value: Quantity,
}

/// A value that each entity has.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Attribute {
    pub name: String,
    /// For people. Never changes a result.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub notes: String,
    pub measures: Kind,
    /// If it is a choice: what it can be.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub choices: Vec<String>,
    /// The value of an entity when nothing else sets it. Absent means 0, no, the
    /// first choice or an empty text. A choice, a text, `yes` and `no` are
    /// written as they are.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub default: Option<Varying>,
}

/// What a value is.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub enum Kind {
    Number,
    Time,
    YesNo,
    /// One of a few texts.
    Choice,
    Text,
}

impl Kind {
    /// What a formula for it has to give, if it is a number.
    #[must_use]
    pub const fn dimension(self) -> Option<Dimension> {
        match self {
            Self::Number => Some(Dimension::Number),
            Self::Time => Some(Dimension::Time),
            Self::YesNo | Self::Choice | Self::Text => None,
        }
    }
}

/// A value of the whole model that logic changes during a run.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Variable {
    /// What formulas call it: letters, digits and `_`.
    pub name: String,
    /// For people. Never changes a result.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub notes: String,
    pub measures: Kind,
    /// If it is a choice: what it can be.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub choices: Vec<String>,
    /// The value when a run starts, written like the default of an attribute.
    pub start: Varying,
}

/// Blocks of the model that belong together.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct ObjectGroup {
    pub name: String,
    /// For people. Never changes a result.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub notes: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub items: Vec<Id>,
}

/// Something that every run measures. A mistake in it never stops a run.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Statistic {
    /// What formulas of other statistics call it, in quotes.
    pub name: String,
    /// For people. Never changes a result.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub notes: String,
    pub measures: Measures,
    /// Measures only entities of this type.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub of: Option<Id>,
    /// Of a time, or of the cost of an entity in the currency of the model: the
    /// results say how many entities stay within it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub target: Option<Quantity>,
}

/// `at`, `from` and `to` are a block or a group. Without `at`, it is the whole
/// model.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
pub enum Measures {
    /// From creation to a Sink.
    TimeInModel {},
    /// From the first time that an entity comes to `from` to the first time
    /// after that it comes to `to`.
    TimeBetween {
        #[serde(default, skip_serializing_if = "Option::is_none")]
        from: Option<Id>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        to: Option<Id>,
    },
    TimeWaiting {
        #[serde(default, skip_serializing_if = "Option::is_none")]
        at: Option<Id>,
    },
    TimeAtWork {
        #[serde(default, skip_serializing_if = "Option::is_none")]
        at: Option<Id>,
    },
    /// How many are there, on average over time.
    OrdersThere {
        #[serde(default, skip_serializing_if = "Option::is_none")]
        at: Option<Id>,
    },
    /// The share of the time that the workers work.
    WorkersBusy {
        #[serde(default, skip_serializing_if = "Option::is_none")]
        at: Option<Id>,
    },
    /// What it cost in the run.
    Cost {
        /// Also a link, or a copy of a subsystem.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        at: Option<Id>,
    },
    /// What each entity that left at a Sink had cost.
    CostOfOrder {},
    /// Calculates with others: `average("Time to finish") / 2`.
    Formula { formula: Formula },
}

/// Rows of data that formulas and Sources read.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Table {
    /// What formulas call it: letters, digits and `_`.
    pub name: String,
    /// For people. Never changes a result.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub notes: String,
    /// Where the rows are from. Absent if they were typed or read from a file once.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub copy: Option<CopyOf>,
    pub columns: Vec<Column>,
    /// Each has a text for every column. An empty one means that there is none.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub rows: Vec<Vec<String>>,
}

/// The origin of a table. For people, and to copy it again: never changes a result.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct CopyOf {
    pub database: Id,
    /// Its name there.
    pub table: String,
    /// Only these rows: a condition in SQL, such as `lines > 2`. Empty means all.
    #[serde(default, rename = "where", skip_serializing_if = "String::is_empty")]
    pub condition: String,
    /// When it was copied, such as `2026-01-05 08:12`.
    pub at: String,
}

/// Data outside the model. It has no place for a password, and nothing opens it
/// before somebody asks for it.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Database {
    pub name: String,
    /// For people. Never changes a result.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub notes: String,
    pub system: DatabaseSystem,
    /// Names of the files, without their folders.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub files: Vec<String>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub enum DatabaseSystem {
    /// One file with many tables.
    Sqlite,
    /// Each file is one table.
    Csv,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Column {
    /// No two columns of a table have the same.
    pub id: Id,
    /// What formulas call it: letters, digits and `_`.
    pub name: String,
    /// For people. Never changes a result.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub notes: String,
    pub holds: ColumnKind,
    /// Each row has its own value here, so formulas look a row up by it.
    #[serde(default, skip_serializing_if = "is_false")]
    pub key: bool,
    /// No row may leave it empty.
    #[serde(default, skip_serializing_if = "is_false")]
    pub required: bool,
    /// The value of a new row.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub default: String,
    /// What it gives an entity when a Source takes its entities from the table.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fills: Option<Fills>,
}

/// How the texts in a column are written, and what formulas read from them.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub enum ColumnKind {
    Text,
    /// Without a fraction.
    Whole,
    Number,
    /// `40 s`. Formulas read seconds.
    Time,
    /// `2026-01-05 08:12`. Formulas read the seconds since the run started.
    DateTime,
    /// `08:12`. Formulas read the seconds since midnight, like `time_of_day()`.
    TimeOfDay,
    /// `yes` or `no`.
    YesNo,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub enum Fills {
    /// When it arrives.
    Arrival,
    /// The name of its type.
    Type,
    /// This attribute, by its ID.
    Attribute(Id),
}

/// Entities of one type look the same, and get their attributes in the same way.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct EntityType {
    pub name: String,
    /// For people. Never changes a result.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub notes: String,
    /// `#rrggbb`.
    #[schemars(regex(pattern = r"^#[0-9a-fA-F]{6}$"))]
    pub color: String,
    /// By the ID of the attribute. One that is not here has its default.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub values: BTreeMap<Id, Varying>,
    /// What each of them can be in, such as fresh and spoiled, and how it goes
    /// from one to the next. No two states of a model have the same ID.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub states: BTreeMap<Id, State>,
    /// The state in which they begin.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub start: Option<Id>,
}

/// An entity is in one state at a time, and in all those around it.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct State {
    pub name: String,
    /// For people. Never changes a result.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub notes: String,
    /// `#rrggbb`. Entities have this colour while they are in it. Absent means
    /// that of the state around it, or of the type.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[schemars(regex(pattern = r"^#[0-9a-fA-F]{6}$"))]
    pub color: Option<String>,
    /// The state around this one.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub inside: Option<Id>,
    /// If there are states inside: the one in which entities begin.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub start: Option<Id>,
    /// Runs when an entity comes into it.
    #[serde(default, skip_serializing_if = "FunctionLogic::is_empty")]
    pub enter: FunctionLogic,
    /// Runs when an entity goes to another one.
    #[serde(default, skip_serializing_if = "FunctionLogic::is_empty")]
    pub leave: FunctionLogic,
    /// The ways out of it. If several could go at once, the first one does.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub arrows: Vec<Arrow>,
}

/// How an entity goes from one state to another.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Arrow {
    pub to: Id,
    pub when: When,
    /// It goes only if this is true. Otherwise the time starts again, and a
    /// message is lost.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub test: Option<Formula>,
    /// If there are states inside of where it goes: on with the one in which the
    /// entity was last, and not with the first.
    #[serde(default, skip_serializing_if = "is_false")]
    pub back: bool,
    /// Runs on the way, after `leave` and before `enter`.
    #[serde(default, skip_serializing_if = "FunctionLogic::is_empty")]
    pub steps: FunctionLogic,
}

/// What lets an entity take an arrow.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
pub enum When {
    /// This long after it came into the state.
    After { time: Varying },
    /// By chance, this many times an hour on average. The number is found again
    /// whenever something of the entity changes.
    Chance { hourly: Formula },
    /// As soon as `test` is true.
    Test,
    /// When a step sends it this message.
    Message { text: String },
}

/// Blocks that belong together. Each block of the kind `subsystem` is a copy of
/// its own. Way in and Way out are its doors.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Subsystem {
    pub name: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub notes: String,
    /// What each copy can set for itself.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub settings: BTreeMap<Id, ShownSetting>,
    #[serde(default)]
    pub blocks: BTreeMap<Id, Block>,
    #[serde(default)]
    pub connections: BTreeMap<Id, Connection>,
}

/// A setting of a block inside that shows outside. The value inside is the one
/// that a new copy begins with.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct ShownSetting {
    pub name: String,
    pub block: Id,
    /// The field in its settings. In a subsystem, the ID of what that one shows.
    pub key: String,
}

/// A value that can vary, as a function: `5 min`, `exponential(5 min)` or
/// `1 min + entity.lines * 30 s`. Numbers have their units, unless the value has
/// none. Each entity or event draws its own.
pub type Varying = String;

/// Something that entities pass through, or that serves those which do.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Block {
    pub name: String,
    /// For people. Never changes a result.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub notes: String,
    /// Entities pass straight through. Its settings and links are kept.
    #[serde(default, skip_serializing_if = "is_false")]
    pub off: bool,
    pub settings: Settings,
    /// What the user added to what it does by itself.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub logic: Option<Logic>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub costs: Option<Costs>,
}

/// The form that the user applied last. The other one is made from it.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub enum Logic {
    /// A diagram: the steps at each moment, from top to bottom.
    Steps(BTreeMap<Hook, Vec<LogicStep>>),
    /// Luau, with a function for each moment.
    Script(String),
}

/// Logic with a name. It runs where the logic of a block uses it, and works with
/// the entity that is there. It takes no time.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct SharedFunction {
    /// As formulas and scripts write it, such as `walk_time`.
    pub name: String,
    /// For people. Never changes a result.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub notes: String,
    /// What it calls each number that it is given.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub inputs: Vec<String>,
    pub logic: FunctionLogic,
}

/// The form that the user applied last. The other one is made from it.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub enum FunctionLogic {
    /// A diagram: the steps from top to bottom.
    Steps(Vec<LogicStep>),
    /// Luau: what stands between `function name(inputs)` and `end`.
    Script(String),
}

impl Default for FunctionLogic {
    fn default() -> Self {
        Self::Steps(Vec::new())
    }
}

impl FunctionLogic {
    #[must_use]
    pub fn is_empty(&self) -> bool {
        match self {
            Self::Steps(steps) => steps.is_empty(),
            Self::Script(source) => source.trim().is_empty(),
        }
    }
}

/// A moment at which the logic of a block runs.
#[derive(
    Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize, JsonSchema,
)]
#[serde(rename_all = "snake_case")]
pub enum Hook {
    OnCreate,
    OnArrive,
    OnStart,
    OnFinish,
    OnLeave,
}

/// A value or a condition, written as in a script: `entity.high_priority`,
/// `entity.lines * 2` or `minutes(5)`.
pub type Formula = String;

/// One step of a diagram. Steps are numbered from 1 through all moments, and a
/// decision comes before the steps on its yes side, and those before its no side.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(tag = "do", rename_all = "camelCase", deny_unknown_fields)]
pub enum LogicStep {
    If {
        test: Formula,
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        yes: Vec<LogicStep>,
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        no: Vec<LogicStep>,
    },
    /// Changes something of the entity, such as `entity.high_priority`, or gives a name to
    /// a helper value that later steps at this moment can use.
    Set { what: String, to: Formula },
    /// Counts one under a name, in the results.
    Count { name: String },
    /// Notes a number under a name, for its average in the results.
    Record { name: String, value: Formula },
    /// Writes a line in the log.
    Print { value: Formula },
    /// The number of an exit, `"shortest"` or `"nearest"`.
    Send { to: Formula },
    /// Lets time pass.
    Wait { time: Formula },
    /// Waits for workers of a pool, and keeps them.
    Seize {
        pool: Option<Id>,
        #[serde(default = "one", skip_serializing_if = "is_one")]
        count: u32,
    },
    /// Gives back all that it has from a pool.
    Release { pool: Option<Id> },
    /// Uses a function of the model by its name, with a value for each input.
    Call {
        function: String,
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        values: Vec<Formula>,
    },
    /// Ends a function. The formula that uses the function gets this value.
    Give { value: Formula },
    /// Tells the entity something, for the arrows between its states.
    Message { text: String },
}

const fn one() -> u32 {
    1
}

#[allow(
    clippy::trivially_copy_pass_by_ref,
    reason = "serde passes a reference"
)]
const fn is_one(count: &u32) -> bool {
    *count == 1
}

#[allow(
    clippy::trivially_copy_pass_by_ref,
    reason = "serde passes a reference"
)]
fn is_false(value: &bool) -> bool {
    !value
}

/// The kind of a block and its own settings.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Settings {
    Source(Source),
    Queue(Queue),
    Delay(Delay),
    Service(Service),
    ResourcePool(ResourcePool),
    Fleet(Fleet),
    Sink(Sink),
    Select(Select),
    Hold(Hold),
    Gate(Gate),
    Exit(Exit),
    Enter(Enter),
    Batch(Batch),
    Unbatch(Unbatch),
    Split(Split),
    Combine(Combine),
    Match(Match),
    Assemble(Assemble),
    PickUp(PickUp),
    DropOff(DropOff),
    Seize(Seize),
    Release(Release),
    StartTimer(StartTimer),
    StopTimer(StopTimer),
    ZoneStart(ZoneStart),
    ZoneEnd(ZoneEnd),
    Storage(Storage),
    Store(Store),
    Retrieve(Retrieve),
    /// Never in a file: the compiler puts the schedules and arrival rates of the
    /// model here, so that they have a place among the blocks of the engine.
    #[serde(skip)]
    Schedule(Schedule),
    Downtime(Downtime),
    Subsystem(SubsystemCopy),
    WayIn(Way),
    WayOut(Way),
}

/// Which link an entity takes when there are several.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub enum Route {
    #[default]
    ShortestQueue,
    TakeTurns,
    FirstWithSpace,
}

/// Which waiting entity goes next.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub enum QueueOrder {
    #[default]
    FirstCome,
    NewestFirst,
    RushFirst,
    /// The most of the attribute in `orderBy`.
    HighestFirst,
    LowestFirst,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", default, deny_unknown_fields)]
pub struct Source {
    /// Time between arrivals.
    pub every: Varying,
    /// Entities in each arrival, rounded to a whole number.
    #[serde(deserialize_with = "number_or_text")]
    #[schemars(with = "Varying")]
    pub at_a_time: Varying,
    /// Percentage of entities that are in a hurry.
    pub rush_share: f64,
    /// Time before the first arrival.
    pub start_after: Quantity,
    /// Total to create. Absent means no limit.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stop_after: Option<u32>,
    /// The type of the entities. Absent means none.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub entity_type: Option<Id>,
    /// The arrival rate that says how many arrive in an hour, instead of `every`. Absent means the same all day.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub schedule: Option<Id>,
    /// Each row of this table is one entity, instead of `every`, `at_a_time`, `start_after` and `schedule`. Absent means none.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub table: Option<Id>,
    pub route: Route,
}

/// In version 1 it was a plain number. Scenarios of an old experiment can still
/// have one, because only the model knows which of their values this is.
fn number_or_text<'de, D: serde::Deserializer<'de>>(from: D) -> Result<Varying, D::Error> {
    #[derive(Deserialize)]
    #[serde(untagged)]
    enum Either {
        Number(f64),
        Text(Varying),
    }
    Ok(match Either::deserialize(from)? {
        Either::Number(number) => number.to_string(),
        Either::Text(text) => text,
    })
}

impl Default for Source {
    fn default() -> Self {
        Self {
            every: "exponential(5 min)".to_owned(),
            at_a_time: "1".to_owned(),
            rush_share: 0.0,
            start_after: Quantity::new(0.0, Unit::Minute),
            stop_after: None,
            entity_type: None,
            schedule: None,
            table: None,
            route: Route::default(),
        }
    }
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", default, deny_unknown_fields)]
pub struct Queue {
    /// Absent means no limit. When full, entities wait at the block before.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max_waiting: Option<u32>,
    pub order: QueueOrder,
    /// The attribute that decides, for `highestFirst` and `lowestFirst`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub order_by: Option<Id>,
    /// Entities that have waited this long give up. Absent means never.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub patience: Option<Varying>,
    /// The Enter where they go then. Absent means that they leave the model.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub gives_up_to: Option<Id>,
    pub route: Route,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", default, deny_unknown_fields)]
pub struct Delay {
    /// Absent means no limit.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max_waiting: Option<u32>,
    pub order: QueueOrder,
    /// The attribute that decides, for `highestFirst` and `lowestFirst`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub order_by: Option<Id>,
    /// Entities that have waited this long give up. Absent means never.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub patience: Option<Varying>,
    /// The Enter where they go then. Absent means that they leave the model.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub gives_up_to: Option<Id>,
    /// How long each entity stays.
    pub time: Varying,
    /// How many can stay at the same time. Absent means no limit.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub at_once: Option<u32>,
    pub route: Route,
}

impl Default for Delay {
    fn default() -> Self {
        Self {
            max_waiting: None,
            order: QueueOrder::default(),
            order_by: None,
            patience: None,
            gives_up_to: None,
            time: "10 min".to_owned(),
            at_once: None,
            route: Route::default(),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", default, deny_unknown_fields)]
pub struct Service {
    /// Absent means no limit.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max_waiting: Option<u32>,
    pub order: QueueOrder,
    /// The attribute that decides, for `highestFirst` and `lowestFirst`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub order_by: Option<Id>,
    /// Entities that have waited this long give up. Absent means never.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub patience: Option<Varying>,
    /// The Enter where they go then. Absent means that they leave the model.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub gives_up_to: Option<Id>,
    /// Time to work on one entity.
    pub time: Varying,
    /// Extra time before each entity.
    pub setup: Quantity,
    #[serde(skip_serializing_if = "is_standard")]
    pub setup_when: SetupWhen,
    /// What happens to work that has begun when someone more urgent comes.
    #[serde(skip_serializing_if = "is_standard")]
    pub interrupts: Interrupts,
    /// Take workers from this pool. Absent means that it has its own.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pool: Option<Id>,
    /// Its own workers, each for one entity at a time. Not used with a pool.
    pub workers: u32,
    /// Workers from the pool needed for each entity.
    pub per_order: u32,
    /// The Schedule that says how many of its own workers there are. Absent means always `workers`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub schedule: Option<Id>,
    /// What workers do with their work when the schedule sends them away.
    #[serde(skip_serializing_if = "is_standard")]
    pub at_end: AtStop,
    /// Finished entities that can wait to leave. With 0 they stay with their
    /// worker. Absent means no limit.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max_finished: Option<u32>,
    pub route: Route,
}

impl Default for Service {
    /// No limits, because an absent field means "no limit" in every document.
    /// The studio proposes 3 finished entities for a new Service.
    fn default() -> Self {
        Self {
            max_waiting: None,
            order: QueueOrder::default(),
            order_by: None,
            patience: None,
            gives_up_to: None,
            time: "exponential(4 min)".to_owned(),
            setup: Quantity::new(0.0, Unit::Minute),
            setup_when: SetupWhen::default(),
            interrupts: Interrupts::default(),
            pool: None,
            workers: 1,
            per_order: 1,
            schedule: None,
            at_end: AtStop::default(),
            max_finished: None,
            route: Route::default(),
        }
    }
}

/// Newer settings are only in a document that uses them.
fn is_standard<T: Default + PartialEq>(value: &T) -> bool {
    *value == T::default()
}

/// When a Service takes its setup time.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub enum SetupWhen {
    /// Before each entity.
    #[default]
    Always,
    /// Only before an entity of another type than the worker had last.
    TypeChanges,
}

/// Whether an entity that goes first in the line also goes before work that has
/// begun, and what happens to that work.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub enum Interrupts {
    #[default]
    Never,
    /// The other one goes on later, where it stopped.
    GoOn,
    /// The other one begins again later.
    Again,
}

/// What happens to work when its worker has to stop.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub enum AtStop {
    /// It is done first.
    #[default]
    Finish,
    /// It goes on later, where it stopped.
    GoOn,
    /// It begins again later.
    Again,
}

/// A number that changes during the week. Each number holds until the next time,
/// also past midnight. A day without hours is free: the number is 0 from the
/// first time that the day before has.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Schedule {
    pub name: String,
    /// For people. Never changes a result.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub notes: String,
    /// A weekday is in one of them at most.
    pub hours: Vec<WeekHours>,
    /// Holidays, and days with other hours. They come before the weekday.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub singles: Vec<SingleDays>,
}

impl Schedule {
    /// Of all days, in no order.
    pub fn times(&self) -> impl Iterator<Item = &ScheduleTime> {
        let singles = self.singles.iter().flat_map(|it| &it.times);
        self.hours.iter().flat_map(|it| &it.times).chain(singles)
    }
}

/// Weekdays with the same hours.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct WeekHours {
    /// Absent means every day.
    #[serde(default = "every_day", skip_serializing_if = "is_every_day")]
    pub days: Vec<Weekday>,
    /// In any order.
    pub times: Vec<ScheduleTime>,
}

#[derive(
    Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize, JsonSchema,
)]
#[serde(rename_all = "camelCase")]
pub enum Weekday {
    Mon,
    Tue,
    Wed,
    Thu,
    Fri,
    Sat,
    Sun,
}

pub const WEEK: [Weekday; 7] = [
    Weekday::Mon,
    Weekday::Tue,
    Weekday::Wed,
    Weekday::Thu,
    Weekday::Fri,
    Weekday::Sat,
    Weekday::Sun,
];

fn every_day() -> Vec<Weekday> {
    WEEK.to_vec()
}

fn is_every_day(days: &[Weekday]) -> bool {
    WEEK.iter().all(|day| days.contains(day))
}

/// Dates that are not like other days of the week.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct SingleDays {
    /// Each as `yyyy-mm-dd`.
    pub dates: Vec<String>,
    /// Absent means that these days are free.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub times: Vec<ScheduleTime>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct ScheduleTime {
    /// Time of day.
    pub from: String,
    /// The number from then on.
    pub level: f64,
}

/// When the time to the next stop runs.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub enum Counts {
    #[default]
    Always,
    /// Only while the block works.
    Working,
}

/// Takes the workers of a block away for a while, again and again.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", default, deny_unknown_fields)]
pub struct Downtime {
    /// The block that stops: a Service, Delay, Assemble or Resource pool. With a
    /// group of them, all stop at the same time.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stops: Option<Id>,
    /// How many of its workers stop. Absent means all of them.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub units: Option<u32>,
    /// From the end of one stop to the start of the next.
    pub every: Varying,
    pub counts: Counts,
    pub lasts: Varying,
    /// Workers of a pool always finish first.
    pub work: AtStop,
    /// Take workers from this pool for the repair. Absent means that it needs
    /// nobody.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pool: Option<Id>,
    /// How many workers from the pool.
    pub crew: u32,
}

impl Default for Downtime {
    fn default() -> Self {
        Self {
            stops: None,
            units: None,
            every: "exponential(4 h)".to_owned(),
            counts: Counts::default(),
            lasts: "exponential(15 min)".to_owned(),
            work: AtStop::GoOn,
            pool: None,
            crew: 1,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(default, deny_unknown_fields)]
pub struct ResourcePool {
    /// Workers or machines in the pool.
    pub size: u32,
    /// The Schedule that says how many there are, instead of `size`. Absent means always `size`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub schedule: Option<Id>,
}

impl Default for ResourcePool {
    fn default() -> Self {
        Self {
            size: 2,
            schedule: None,
        }
    }
}

/// The call that a vehicle takes when it is free.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub enum NextCall {
    /// Whoever called first.
    #[default]
    Oldest,
    /// The one with the shortest way to it.
    Nearest,
    /// Rush orders before others.
    RushFirst,
}

/// The vehicle that goes, if several are free.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub enum Sends {
    #[default]
    Nearest,
    /// The one that has been free for the longest time.
    LongestIdle,
    /// The one that has driven least.
    LeastUsed,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub enum WhenFree {
    /// A vehicle without work waits where it is.
    #[default]
    Stay,
    /// It drives back to its Fleet.
    GoBack,
}

/// How a vehicle drives without a load. With one, it follows the link.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub enum Drives {
    /// Over the paths of the floor. Straight if it has none.
    #[default]
    Paths,
    Straight,
}

/// What vehicles do that meet on a path.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub enum Meet {
    /// Nobody is ever in the way of anybody.
    #[default]
    Pass,
    /// They wait for each other. That can end in a deadlock.
    KeepApart,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub enum Energy {
    /// It never runs out.
    #[default]
    Endless,
    Battery,
}

/// Vehicles, or people, that carry entities over the links that they serve. Each
/// carries one entity, which can be a load.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", default, deny_unknown_fields)]
pub struct Fleet {
    /// How many vehicles there are.
    pub size: u32,
    pub speed: Quantity,
    /// Instead of the speed of the link.
    pub loaded_speed: Quantity,
    pub load: Varying,
    pub unload: Varying,
    pub next: NextCall,
    pub sends: Sends,
    pub when_free: WhenFree,
    pub drives: Drives,
    pub meet: Meet,
    /// The length of floor that a vehicle needs, with the space to the next one.
    pub room: Quantity,
    pub energy: Energy,
    /// How long a vehicle can drive with a full battery.
    pub lasts: Quantity,
    /// From empty to full. Less if something is left.
    pub charge: Quantity,
    /// A vehicle with less than this percentage left charges after its work.
    pub charge_below: f64,
    /// How many can charge at once. Absent means all.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub chargers: Option<u32>,
}

impl Default for Fleet {
    fn default() -> Self {
        Self {
            size: 2,
            speed: Quantity::new(2.0, Unit::MetrePerSecond),
            loaded_speed: Quantity::new(1.5, Unit::MetrePerSecond),
            load: "20 s".to_owned(),
            unload: "20 s".to_owned(),
            next: NextCall::default(),
            sends: Sends::default(),
            when_free: WhenFree::default(),
            drives: Drives::default(),
            meet: Meet::default(),
            room: Quantity::new(3.0, Unit::Metre),
            energy: Energy::default(),
            lasts: Quantity::new(6.0, Unit::Hour),
            charge: Quantity::new(2.0, Unit::Hour),
            charge_below: 20.0,
            chargers: None,
        }
    }
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Sink {}

/// How a Select picks an exit.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub enum SelectRule {
    /// Rush orders take exit 1, all others exit 2.
    #[default]
    Rush,
    /// `share` percent take exit 1. The others are divided over the rest.
    Chance,
    ShortestQueue,
    TakeTurns,
    FirstWithSpace,
    /// Entities of `entityType` take exit 1, all others exit 2.
    Type,
    /// Those with at least `atLeast` of `attribute` take exit 1, all others
    /// exit 2.
    Attribute,
    /// Those in the state `state` take exit 1, all others exit 2.
    State,
}

/// Sends each entity to one of its exits.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", default, deny_unknown_fields)]
pub struct Select {
    /// Absent means no limit.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max_waiting: Option<u32>,
    pub rule: SelectRule,
    /// Percentage that takes exit 1. Only used by the rule `chance`.
    pub share: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub entity_type: Option<Id>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub attribute: Option<Id>,
    /// A state of any type of entities.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub state: Option<Id>,
    pub at_least: Quantity,
}

impl Default for Select {
    fn default() -> Self {
        Self {
            max_waiting: None,
            rule: SelectRule::default(),
            share: 50.0,
            entity_type: None,
            attribute: None,
            state: None,
            at_least: Quantity::new(1.0, Unit::One),
        }
    }
}

/// Keeps entities until enough are waiting. Then all of them go.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", default, deny_unknown_fields)]
pub struct Hold {
    pub release_at: u32,
    pub route: Route,
}

impl Default for Hold {
    fn default() -> Self {
        Self {
            release_at: 10,
            route: Route::default(),
        }
    }
}

/// Opens and closes on a cycle. It is open when the run starts.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", default, deny_unknown_fields)]
pub struct Gate {
    /// Absent means no limit.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max_waiting: Option<u32>,
    /// From one opening to the next.
    pub every: Quantity,
    /// How long it stays open each time.
    pub open: Quantity,
    /// The Schedule that says when it is open: while its number is above 0. Absent means that it follows its cycle.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub schedule: Option<Id>,
    pub route: Route,
}

impl Default for Gate {
    fn default() -> Self {
        Self {
            max_waiting: None,
            every: Quantity::new(60.0, Unit::Minute),
            open: Quantity::new(10.0, Unit::Minute),
            schedule: None,
            route: Route::default(),
        }
    }
}

/// Entities go on at an Enter, without a link and without taking time.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", default, deny_unknown_fields)]
pub struct Exit {
    /// The Enter where they come out. With a group of them, each entity goes to
    /// the one with the fewest.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub to: Option<Id>,
}

/// Where entities from an Exit come out.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", default, deny_unknown_fields)]
pub struct Enter {
    pub route: Route,
}

/// Packs entities into a load, which then moves as one.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", default, deny_unknown_fields)]
pub struct Batch {
    /// Entities in one load.
    pub size: u32,
    pub route: Route,
}

impl Default for Batch {
    fn default() -> Self {
        Self {
            size: 4,
            route: Route::default(),
        }
    }
}

/// Takes loads apart. Other entities pass.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", default, deny_unknown_fields)]
pub struct Unbatch {
    /// Absent means no limit.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max_waiting: Option<u32>,
    pub route: Route,
}

/// Makes copies. The entity takes exit 1 and its copies exit 2.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", default, deny_unknown_fields)]
pub struct Split {
    /// Absent means no limit.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max_waiting: Option<u32>,
    pub copies: u32,
}

impl Default for Split {
    fn default() -> Self {
        Self {
            max_waiting: None,
            copies: 1,
        }
    }
}

/// Waits for one entity from each of two links. The one from link 1 goes on,
/// and the other becomes a part of it.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", default, deny_unknown_fields)]
pub struct Combine {
    pub route: Route,
}

/// Waits for one entity from each of two links. Then each takes its own exit.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Match {}

/// Workers build one entity from link 1 and several from link 2 together.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", default, deny_unknown_fields)]
pub struct Assemble {
    /// Entities from link 2 for each one from link 1.
    pub parts: u32,
    /// Time to build one.
    pub time: Varying,
    /// Each worker builds one at a time.
    pub workers: u32,
    /// As in a Service.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max_finished: Option<u32>,
    pub route: Route,
}

impl Default for Assemble {
    fn default() -> Self {
        Self {
            parts: 1,
            time: "exponential(4 min)".to_owned(),
            workers: 1,
            max_finished: None,
            route: Route::default(),
        }
    }
}

/// Each entity from link 1 takes along those that wait from link 2.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", default, deny_unknown_fields)]
pub struct PickUp {
    /// Most that one takes along.
    pub most: u32,
    pub route: Route,
}

impl Default for PickUp {
    fn default() -> Self {
        Self {
            most: 5,
            route: Route::default(),
        }
    }
}

/// What an entity took along takes exit 2, and the entity itself exit 1.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", default, deny_unknown_fields)]
pub struct DropOff {
    /// Absent means no limit.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max_waiting: Option<u32>,
}

/// Entities take workers from a pool, and keep them until a Release.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", default, deny_unknown_fields)]
pub struct Seize {
    /// Absent means no limit.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max_waiting: Option<u32>,
    pub order: QueueOrder,
    /// The attribute that decides, for `highestFirst` and `lowestFirst`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub order_by: Option<Id>,
    /// Entities that have waited this long give up. Absent means never.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub patience: Option<Varying>,
    /// The Enter where they go then. Absent means that they leave the model.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub gives_up_to: Option<Id>,
    /// The Resource pool to take from.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pool: Option<Id>,
    /// Workers for each entity.
    pub per_order: u32,
    pub route: Route,
}

impl Default for Seize {
    fn default() -> Self {
        Self {
            max_waiting: None,
            order: QueueOrder::default(),
            order_by: None,
            patience: None,
            gives_up_to: None,
            pool: None,
            per_order: 1,
            route: Route::default(),
        }
    }
}

/// Entities give back all workers that they have from a pool.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", default, deny_unknown_fields)]
pub struct Release {
    /// The Resource pool to give back to.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pool: Option<Id>,
    pub route: Route,
}

/// Starts to time each entity.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", default, deny_unknown_fields)]
pub struct StartTimer {
    pub route: Route,
}

/// Measures the time since a Start timer.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", default, deny_unknown_fields)]
pub struct StopTimer {
    /// The Start timer to measure from.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub start: Option<Id>,
    pub route: Route,
}

/// Lets only so many entities into an area.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", default, deny_unknown_fields)]
pub struct ZoneStart {
    /// Absent means no limit.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max_waiting: Option<u32>,
    /// Most entities between here and the Zone end.
    pub most: u32,
    pub route: Route,
}

impl Default for ZoneStart {
    fn default() -> Self {
        Self {
            max_waiting: None,
            most: 3,
            route: Route::default(),
        }
    }
}

/// Where the area of a Zone start ends.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", default, deny_unknown_fields)]
pub struct ZoneEnd {
    /// The Zone start that this belongs to.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub start: Option<Id>,
    pub route: Route,
}

/// Racks along the aisle of a Storage.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub enum Sides {
    One,
    /// Two racks that face each other.
    #[default]
    Both,
}

/// The free place that an entity gets.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub enum PutAt {
    /// The fastest to reach from the front.
    #[default]
    Nearest,
    Random,
}

/// The entity that comes out, if several would do.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub enum TakeFirst {
    /// The one that has been there for the longest time.
    #[default]
    Oldest,
    Newest,
    Nearest,
}

/// Who moves entities between the front and their places.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub enum StoredBy {
    #[default]
    Machines,
    /// Nobody. It takes no time.
    Nobody,
}

/// When a machine lifts.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub enum Lifts {
    /// While it moves along the aisle, as a crane does.
    #[default]
    Moving,
    /// Only where it stands, as a truck does.
    Standing,
}

/// What a free machine does if there is something to put away and something to
/// fetch.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub enum NextJob {
    /// Whoever asked first.
    #[default]
    Oldest,
    FetchFirst,
    /// The other of the two, so that fewer trips are without a load.
    TakeTurns,
}

/// Racks along one aisle, with places for entities. A Store puts them there, and
/// a Retrieve takes them out.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", default, deny_unknown_fields)]
pub struct Storage {
    pub sides: Sides,
    /// Places next to each other in a rack.
    pub bays: u32,
    /// Places above each other.
    pub levels: u32,
    /// Of one place, along the aisle.
    pub place_width: Quantity,
    /// From the floor of one place to that of the next above it.
    pub level_height: Quantity,
    pub put: PutAt,
    pub take: TakeFirst,
    /// Entities that are there when the run starts.
    pub stock: u32,
    /// Their type. Absent means that all types take turns.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stock_type: Option<Id>,
    pub moved_by: StoredBy,
    /// How many machines there are.
    pub machines: u32,
    /// Along the aisle.
    pub speed: Quantity,
    /// Up and down.
    pub lift_speed: Quantity,
    pub lifts: Lifts,
    /// To pick up an entity, and again to put it down.
    pub handling: Varying,
    pub next: NextJob,
}

impl Default for Storage {
    fn default() -> Self {
        Self {
            sides: Sides::default(),
            bays: 10,
            levels: 4,
            place_width: Quantity::new(1.0, Unit::Metre),
            level_height: Quantity::new(1.5, Unit::Metre),
            put: PutAt::default(),
            take: TakeFirst::default(),
            stock: 0,
            stock_type: None,
            moved_by: StoredBy::default(),
            machines: 1,
            speed: Quantity::new(2.0, Unit::MetrePerSecond),
            lift_speed: Quantity::new(0.5, Unit::MetrePerSecond),
            lifts: Lifts::default(),
            handling: "10 s".to_owned(),
            next: NextJob::default(),
        }
    }
}

/// Entities are put away in a Storage, and stay there until a Retrieve takes
/// them out.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", default, deny_unknown_fields)]
pub struct Store {
    /// Absent means no limit.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max_waiting: Option<u32>,
    pub order: QueueOrder,
    /// The attribute that decides, for `highestFirst` and `lowestFirst`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub order_by: Option<Id>,
    /// Entities that have waited this long give up. Absent means never.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub patience: Option<Varying>,
    /// The Enter where they go then. Absent means that they leave the model.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub gives_up_to: Option<Id>,
    /// The Storage where they are put.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub storage: Option<Id>,
}

/// When a Retrieve takes something out.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub enum TakesOut {
    /// One for each entity that comes in.
    #[default]
    ForOrders,
    /// As long as there is space for what is ready. Nothing comes in.
    ByItself,
}

/// What a Retrieve takes out.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub enum Wants {
    #[default]
    Any,
    /// The type of the entity that asks.
    SameType,
    /// The type in `entityType`.
    Type,
}

/// What leaves a Retrieve. The other one is used up.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub enum GoesOn {
    /// The entity that asked.
    #[default]
    Order,
    /// What was stored.
    Stored,
}

/// Takes entities out of a Storage.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", default, deny_unknown_fields)]
pub struct Retrieve {
    /// Absent means no limit.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max_waiting: Option<u32>,
    pub order: QueueOrder,
    /// The attribute that decides, for `highestFirst` and `lowestFirst`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub order_by: Option<Id>,
    /// Entities that have waited this long give up. Absent means never.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub patience: Option<Varying>,
    /// The Enter where they go then. Absent means that they leave the model.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub gives_up_to: Option<Id>,
    /// The Storage to take from.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub storage: Option<Id>,
    pub when: TakesOut,
    pub wants: Wants,
    /// For `type`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub entity_type: Option<Id>,
    pub goes_on: GoesOn,
    /// Entities on their way out or in OUT. Absent means no limit.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max_finished: Option<u32>,
    pub route: Route,
}

impl Default for Retrieve {
    fn default() -> Self {
        Self {
            max_waiting: None,
            order: QueueOrder::default(),
            order_by: None,
            patience: None,
            gives_up_to: None,
            storage: None,
            when: TakesOut::default(),
            wants: Wants::default(),
            entity_type: None,
            goes_on: GoesOn::default(),
            max_finished: Some(3),
            route: Route::default(),
        }
    }
}

/// A link from the OUT node of one block to the IN node of another.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Connection {
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub name: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub notes: String,
    pub from: Id,
    pub to: Id,
    /// The Way out that it leaves by, if `from` is a subsystem. Absent means the
    /// first.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub from_way: Option<Id>,
    /// The Way in that it enters by, if `to` is a subsystem.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub to_way: Option<Id>,
    #[serde(default)]
    pub distance: Distance,
    #[serde(default = "walking")]
    pub speed: Quantity,
    /// The Fleet that carries them, with its own speed. Absent means that they
    /// move by themselves.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub moved_by: Option<Id>,
    /// It is a conveyor. Not together with `movedBy`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub belt: Option<Belt>,
    /// How many can be on their way at once. Absent means no limit. With a Fleet,
    /// its vehicles are the limit, and on a conveyor the room.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub max_moving: Option<u32>,
    /// The exits of an object are numbered from the lowest, and by ID where it
    /// is the same.
    #[serde(default, skip_serializing_if = "is_zero")]
    pub exit_order: u32,
    /// The same for the links into an object.
    #[serde(default, skip_serializing_if = "is_zero")]
    pub entrance_order: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub costs: Option<Costs>,
}

/// What makes a link a conveyor. Entities stay in order, and wait on it until
/// the next block can use them.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(default, rename_all = "camelCase", deny_unknown_fields)]
pub struct Belt {
    /// What each entity takes up along the conveyor, with the gap to the next one.
    pub room: Quantity,
    pub when_blocked: WhenBlocked,
}

impl Default for Belt {
    fn default() -> Self {
        Self {
            room: Quantity::new(0.6, Unit::Metre),
            when_blocked: WhenBlocked::default(),
        }
    }
}

/// What a conveyor does while the first entity has to wait at its end.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub enum WhenBlocked {
    /// The others move on until they touch.
    #[default]
    CloseUp,
    /// All of it stops.
    Stop,
}

/// A copy of a subsystem.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(default, deny_unknown_fields)]
pub struct SubsystemCopy {
    /// Which one.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub of: Option<Id>,
    /// Its own values, by the ID of the shown setting. Others are as inside.
    #[serde(skip_serializing_if = "BTreeMap::is_empty")]
    pub values: BTreeMap<Id, serde_json::Value>,
}

/// A door of a subsystem.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(default, deny_unknown_fields)]
pub struct Way {
    pub route: Route,
}

#[allow(
    clippy::trivially_copy_pass_by_ref,
    reason = "serde passes a reference"
)]
fn is_zero(value: &u32) -> bool {
    *value == 0
}

fn walking() -> Quantity {
    Quantity::new(1.2, Unit::MetrePerSecond)
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(tag = "mode", rename_all = "camelCase", deny_unknown_fields)]
pub enum Distance {
    /// The length of the line in `layout.json`.
    #[default]
    Drawn,
    Typed {
        length: Quantity,
    },
}
