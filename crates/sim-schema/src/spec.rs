//! What the studio, validation and reference docs need to know about each kind
//! of block (`docs/ARCHITECTURE.md` section 3). Adding a block needs no React.

use crate::model::{
    Delay, Downtime, Fleet, Hook, Queue, ResourcePool, Service, Settings, Sink, Source,
    SubsystemCopy, Way,
};
use crate::units::Dimension;
use schemars::JsonSchema;
use serde::Serialize;
use serde_json::{Map, Value};

#[derive(Clone, Debug, Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct BlockSpec {
    /// As in the `kind` field of a document.
    pub kind: &'static str,
    pub name: &'static str,
    pub description: &'static str,
    /// Everyday words that find it in the Objects panel.
    pub search: &'static [&'static str],
    pub group: Group,
    /// Name of its drawing in the renderer.
    pub symbol: &'static str,
    pub footprint: Footprint,
    pub has_in: bool,
    pub has_out: bool,
    /// What waits at its second entrance, if it tells its links apart.
    pub second_in: Option<&'static str>,
    /// Its exits have numbers that matter.
    pub numbered_out: bool,
    pub settings: Vec<SettingSpec>,
    /// Settings of a new block.
    pub defaults: Map<String, Value>,
    pub live: &'static [LiveValue],
    /// Places where a user's own logic can go.
    pub hooks: &'static [Hook],
    /// What it does with an entity by itself, for the diagram of its logic.
    /// Empty if it has no hooks.
    pub flow: Vec<BuiltIn>,
    /// What can cost money here.
    pub costs: Vec<CostSpec>,
}

/// A step that belongs to the block, and the place below it.
#[derive(Clone, Debug, Serialize, JsonSchema)]
pub struct BuiltIn {
    pub name: &'static str,
    /// The settings that decide about it.
    pub settings: Vec<&'static str>,
    /// The user's own steps go below it.
    pub hook: Option<Hook>,
}

/// Decides the shape and colour of the tile.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub enum Group {
    Flow,
    Routing,
    Grouping,
    Resources,
    Timing,
    Storage,
    Subsystems,
}

/// Standard size in metres. The width is the sum of the three parts.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct Footprint {
    /// Taped zone for waiting entities.
    pub incoming: f64,
    pub model: f64,
    /// Taped zone for finished entities.
    pub outgoing: f64,
    pub length: f64,
}

impl Footprint {
    #[must_use]
    pub fn width(self) -> f64 {
        self.incoming + self.model + self.outgoing
    }
}

#[derive(Clone, Debug, Serialize, JsonSchema)]
pub struct SettingSpec {
    /// Name of the field in the document.
    pub key: &'static str,
    pub section: &'static str,
    pub label: &'static str,
    pub help: &'static str,
    #[serde(rename = "type")]
    pub kind: SettingKind,
    /// Show it only while other settings are empty, or filled in.
    pub when: Vec<Condition>,
}

#[derive(Clone, Copy, Debug, Serialize, JsonSchema)]
pub struct Condition {
    pub key: &'static str,
    pub filled: bool,
    /// If there are any, the other setting must have one of these.
    pub values: &'static [&'static str],
}

#[derive(Clone, Copy, Debug, Serialize, JsonSchema)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum SettingKind {
    /// A `Varying`.
    Value {
        dimension: Dimension,
        /// Whether only whole numbers make sense.
        whole: bool,
        /// What it means when it is empty. Absent if it has to be filled in.
        empty: Option<&'static str>,
    },
    /// A plain `Quantity`.
    Quantity {
        dimension: Dimension,
    },
    /// A whole number.
    Count {
        min: u32,
    },
    /// A whole number, or empty.
    Limit {
        min: u32,
        /// What it means when it is empty.
        empty: &'static str,
    },
    Percent,
    Choice {
        options: &'static [ChoiceOption],
    },
    /// Another block.
    Reference {
        kinds: &'static [&'static str],
        /// What it means when it is empty. Absent if it has to be filled in.
        empty: Option<&'static str>,
    },
    /// A type of entities.
    EntityType {
        empty: Option<&'static str>,
    },
    Attribute,
    /// A state that orders of some type can be in.
    State,
    /// A `Quantity` of what the attribute in another setting measures.
    AttributeValue {
        attribute: &'static str,
    },
    /// Which subsystem a block is a copy of.
    Subsystem,
    /// Values for what that subsystem shows. Each is a setting of its own.
    Shown,
}

#[derive(Clone, Copy, Debug, Serialize, JsonSchema)]
pub struct ChoiceOption {
    pub value: &'static str,
    pub label: &'static str,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub enum LiveValue {
    Waiting,
    Working,
    Finished,
    Passed,
    InUse,
    /// Average time that it measured.
    Timed,
    /// How many are in its area.
    Inside,
    /// Whether a Downtime goes on.
    Down,
}

const fn limit(min: u32) -> SettingKind {
    SettingKind::Limit {
        min,
        empty: "No limit",
    }
}

const TIMES: &str = "Use any unit: 90 s, 1.5 min or 1 h.";
const INCOMING: &str = "Input queue";
const OUTGOING: &str = "Output";
const TIME: SettingKind = SettingKind::Value {
    dimension: Dimension::Time,
    whole: false,
    empty: None,
};
const PLAIN_TIME: SettingKind = SettingKind::Quantity {
    dimension: Dimension::Time,
};

const AT_STOP: &[ChoiceOption] = &[
    option("finish", "Finish first"),
    option("goOn", "Resume later"),
    option("again", "Restart later"),
];
const INTERRUPTS: &[ChoiceOption] = &[
    option("never", "None"),
    option("goOn", "Resume later"),
    option("again", "Restart later"),
];
const COUNTS: &[ChoiceOption] = &[
    option("always", "All the time"),
    option("working", "Only while busy"),
];
const SETUP_WHEN: &[ChoiceOption] = &[
    option("always", "Each entity"),
    option("typeChanges", "Another type"),
];
const ORDERS: &[ChoiceOption] = &[
    option("firstCome", "FIFO (first in, first out)"),
    option("newestFirst", "LIFO (last in, first out)"),
    option("rushFirst", "High priority first"),
    option("highestFirst", "Largest attribute value"),
    option("lowestFirst", "Smallest attribute value"),
];
const NEXT_CALLS: &[ChoiceOption] = &[
    option("oldest", "Longest waiting"),
    option("nearest", "The nearest"),
    option("rushFirst", "High priority first"),
];
const SENDS: &[ChoiceOption] = &[
    option("nearest", "The nearest"),
    option("longestIdle", "Longest free"),
    option("leastUsed", "Drove least"),
];
const WHEN_FREE: &[ChoiceOption] = &[option("stay", "Wait there"), option("goBack", "Drive back")];
const DRIVES: &[ChoiceOption] = &[
    option("paths", "Over the paths"),
    option("straight", "Straight"),
];
const MEET: &[ChoiceOption] = &[
    option("pass", "Pass each other"),
    option("keepApart", "Keep apart"),
];
const ENERGY: &[ChoiceOption] = &[
    option("endless", "No limit"),
    option("battery", "A battery"),
];
const SCHEDULE: SettingKind = SettingKind::Reference {
    kinds: &["schedule"],
    empty: Some("Always the same"),
};
const ROUTES: &[ChoiceOption] = &[
    option("shortestQueue", "Shortest queue"),
    option("takeTurns", "Round robin"),
    option("firstWithSpace", "First available"),
];

const fn option(value: &'static str, label: &'static str) -> ChoiceOption {
    ChoiceOption { value, label }
}

fn setting(
    section: &'static str,
    key: &'static str,
    label: &'static str,
    kind: SettingKind,
    help: &'static str,
) -> SettingSpec {
    SettingSpec {
        key,
        section,
        label,
        help,
        kind,
        when: Vec::new(),
    }
}

fn when(mut setting: SettingSpec, key: &'static str, filled: bool) -> SettingSpec {
    setting.when.push(Condition {
        key,
        filled,
        values: &[],
    });
    setting
}

fn when_one_of(
    mut setting: SettingSpec,
    key: &'static str,
    values: &'static [&'static str],
) -> SettingSpec {
    setting.when.push(Condition {
        key,
        filled: true,
        values,
    });
    setting
}

fn max_waiting() -> SettingSpec {
    setting(
        INCOMING,
        "maxWaiting",
        "Queue capacity",
        limit(0),
        "The most entities that can wait here. When it is full, they wait at the object before.",
    )
}
fn order() -> SettingSpec {
    setting(
        INCOMING,
        "order",
        "Ranking rule",
        SettingKind::Choice { options: ORDERS },
        "Which waiting entity is served next.",
    )
}
fn order_by() -> SettingSpec {
    when_one_of(
        setting(
            INCOMING,
            "orderBy",
            "Attribute",
            SettingKind::Attribute,
            "The attribute that the ranking rule compares.",
        ),
        "order",
        &["highestFirst", "lowestFirst"],
    )
}
fn patience() -> SettingSpec {
    setting(
        INCOMING,
        "patience",
        "Renege after",
        SettingKind::Value {
            dimension: Dimension::Time,
            whole: false,
            empty: Some("Never"),
        },
        "An entity that has waited this long leaves the queue.",
    )
}
fn gives_up_to() -> SettingSpec {
    when(
        setting(
            INCOMING,
            "givesUpTo",
            "Renege to",
            SettingKind::Reference {
                kinds: &["enter"],
                empty: Some("Out of the model"),
            },
            "The Enter where entities go when they renege.",
        ),
        "patience",
        true,
    )
}
fn route() -> SettingSpec {
    setting(
        OUTGOING,
        "route",
        "Routing rule",
        SettingKind::Choice { options: ROUTES },
        "Which link an entity takes when there are several.",
    )
}

/// Every kind of block, in the order of the Objects panel.
#[must_use]
pub fn block_specs() -> Vec<BlockSpec> {
    let mut all = vec![
        source(),
        sink(),
        queue(),
        service(),
        delay(),
        select(),
        hold(),
        gate(),
        exit(),
        enter(),
        batch(),
        unbatch(),
        split(),
        combine(),
        match_(),
        assemble(),
        pick_up(),
        drop_off(),
        pool(),
        fleet(),
        seize(),
        release(),
        downtime(),
        start_timer(),
        stop_timer(),
        zone_start(),
        zone_end(),
        storage(),
        store(),
        retrieve(),
        subsystem(),
        way_in(),
        way_out(),
    ];
    for spec in &mut all {
        spec.flow = flow_of(spec);
        spec.costs = costs_of(spec);
    }
    all
}

/// The spec of the kind that these settings belong to.
#[must_use]
pub fn spec_of(settings: &Settings) -> BlockSpec {
    let mut spec = plain_spec_of(settings);
    spec.flow = flow_of(&spec);
    spec.costs = costs_of(&spec);
    spec
}

fn flow_of(spec: &BlockSpec) -> Vec<BuiltIn> {
    let step = |name, keys: &[&'static str], hook| BuiltIn {
        name,
        settings: (keys.iter().copied())
            .filter(|key| spec.settings.iter().any(|s| s.key == *key))
            .collect(),
        hook,
    };
    const LINE: &[&str] = &["maxWaiting", "order", "patience"];
    let send = || step("Send it on", &["route"], None);
    match spec.hooks {
        [] => Vec::new(),
        [Hook::OnCreate, ..] => vec![
            step(
                "Create an entity",
                &["table", "every", "schedule", "atATime"],
                Some(Hook::OnCreate),
            ),
            send(),
        ],
        [Hook::OnArrive, Hook::OnStart, Hook::OnFinish] if spec.kind == "delay" => vec![
            step("Entity arrives", &[], Some(Hook::OnArrive)),
            step("Wait in IN", LINE, Some(Hook::OnStart)),
            step("Delay", &["time"], Some(Hook::OnFinish)),
            send(),
        ],
        [Hook::OnArrive, Hook::OnStart, Hook::OnFinish] => vec![
            step("Entity arrives", &[], Some(Hook::OnArrive)),
            step("Wait in IN", LINE, None),
            step(
                "Wait for free capacity",
                &["workers", "pool", "perOrder", "atOnce"],
                Some(Hook::OnStart),
            ),
            step("Processing", &["time", "setup"], Some(Hook::OnFinish)),
            step("Wait in OUT", &["maxFinished"], None),
            send(),
        ],
        [Hook::OnArrive] if !spec.has_out && spec.kind == "sink" => vec![
            step("Entity arrives", &[], Some(Hook::OnArrive)),
            step("Count it and remove it", &[], None),
        ],
        [Hook::OnArrive] => vec![
            step("Entity arrives", &[], Some(Hook::OnArrive)),
            step("Wait for space downstream", LINE, None),
            step("Send it on", &["route", "to"], None),
        ],
        _ => {
            let own: Vec<_> = (spec.settings.iter())
                .filter(|s| s.section != INCOMING && s.section != OUTGOING)
                .map(|s| s.key)
                .collect();
            let mut all = vec![
                step("Entity arrives", &[], Some(Hook::OnArrive)),
                step("Wait in IN", LINE, None),
                step(spec.name, &own, Some(Hook::OnLeave)),
            ];
            all.extend(spec.has_out.then(send));
            all
        }
    }
}

fn plain_spec_of(settings: &Settings) -> BlockSpec {
    match settings {
        Settings::Source(_) => source(),
        Settings::Queue(_) => queue(),
        Settings::Delay(_) => delay(),
        Settings::Service(_) => service(),
        Settings::ResourcePool(_) => pool(),
        Settings::Fleet(_) => fleet(),
        Settings::Sink(_) => sink(),
        Settings::Select(_) => select(),
        Settings::Hold(_) => hold(),
        Settings::Gate(_) => gate(),
        Settings::Exit(_) => exit(),
        Settings::Enter(_) => enter(),
        Settings::Batch(_) => batch(),
        Settings::Unbatch(_) => unbatch(),
        Settings::Split(_) => split(),
        Settings::Combine(_) => combine(),
        Settings::Match(_) => match_(),
        Settings::Assemble(_) => assemble(),
        Settings::PickUp(_) => pick_up(),
        Settings::DropOff(_) => drop_off(),
        Settings::Seize(_) => seize(),
        Settings::Release(_) => release(),
        Settings::StartTimer(_) => start_timer(),
        Settings::StopTimer(_) => stop_timer(),
        Settings::ZoneStart(_) => zone_start(),
        Settings::ZoneEnd(_) => zone_end(),
        Settings::Storage(_) => storage(),
        Settings::Store(_) => store(),
        Settings::Retrieve(_) => retrieve(),
        Settings::Schedule(_) => schedule(),
        Settings::Downtime(_) => downtime(),
        Settings::Subsystem(_) => subsystem(),
        Settings::WayIn(_) => way_in(),
        Settings::WayOut(_) => way_out(),
    }
}

fn defaults(settings: &Settings) -> Map<String, Value> {
    match serde_json::to_value(settings) {
        Ok(Value::Object(fields)) => fields,
        other => unreachable!("settings are an object: {other:?}"),
    }
}

const fn footprint(incoming: f64, model: f64, outgoing: f64) -> Footprint {
    Footprint {
        incoming,
        model,
        outgoing,
        length: 3.0,
    }
}

fn source() -> BlockSpec {
    BlockSpec {
        kind: "source",
        name: "Source",
        description: "Where entities come from.",
        search: &[
            "arrive", "start", "create", "customer", "order", "entity", "in",
        ],
        group: Group::Flow,
        symbol: "source",
        footprint: footprint(0.0, 5.0, 3.0),
        has_in: false,
        has_out: true,
        settings: vec![
            setting(
                "Arrivals",
                "table",
                "From a table",
                SettingKind::Reference {
                    kinds: &["table"],
                    empty: Some("None"),
                },
                "Each row of the table is one entity, in place of the times below. Make tables in the Database tab.",
            ),
            when(
                setting(
                    "Arrivals",
                    "schedule",
                    "Arrival rate",
                    SettingKind::Reference {
                        kinds: &["arrivalRate"],
                        empty: Some("None"),
                    },
                    "How many entities come in an hour, through the day and the week, instead of the interarrival time. Make arrival rates in Definitions.",
                ),
                "table",
                false,
            ),
            when(
                when(
                    setting(
                        "Arrivals",
                        "every",
                        "Interarrival time",
                        TIME,
                        "Time between arrivals. Use any unit: 90 s, 1.5 min or 1 h.",
                    ),
                    "schedule",
                    false,
                ),
                "table",
                false,
            ),
            when(
                setting(
                    "Arrivals",
                    "atATime",
                    "Entities per arrival",
                    SettingKind::Value {
                        dimension: Dimension::Number,
                        whole: true,
                        empty: None,
                    },
                    "How many entities arrive together.",
                ),
                "table",
                false,
            ),
            setting(
                "Arrivals",
                "rushShare",
                "High-priority share",
                SettingKind::Percent,
                "How many of the entities have high priority. They are purple, and a ranking rule can serve them first.",
            ),
            setting(
                "Arrivals",
                "entityType",
                "Entity type",
                SettingKind::EntityType {
                    empty: Some("None"),
                },
                "The type of these entities. Make types in Definitions.",
            ),
            when(
                setting(
                    "Arrivals",
                    "startAfter",
                    "First arrival",
                    PLAIN_TIME,
                    "The time from the start of the run to the first arrival.",
                ),
                "table",
                false,
            ),
            setting(
                "Arrivals",
                "stopAfter",
                "Maximum arrivals",
                limit(1),
                "The source stops after this many entities.",
            ),
            route(),
        ],
        defaults: defaults(&Settings::Source(Source::default())),
        live: &[LiveValue::Finished, LiveValue::Passed],
        second_in: None,
        numbered_out: false,
        hooks: &[Hook::OnCreate],
        flow: Vec::new(),
        costs: Vec::new(),
    }
}

fn sink() -> BlockSpec {
    BlockSpec {
        kind: "sink",
        name: "Sink",
        description: "Where entities leave the model.",
        search: &["end", "exit", "done", "leave", "out", "ship"],
        group: Group::Flow,
        symbol: "sink",
        footprint: footprint(0.0, 5.0, 0.0),
        has_in: true,
        has_out: false,
        settings: vec![],
        defaults: defaults(&Settings::Sink(Sink::default())),
        live: &[LiveValue::Passed],
        second_in: None,
        numbered_out: false,
        hooks: &[Hook::OnArrive],
        flow: Vec::new(),
        costs: Vec::new(),
    }
}

fn queue() -> BlockSpec {
    BlockSpec {
        kind: "queue",
        name: "Queue",
        description: "Entities wait here until the next object has space.",
        search: &["wait", "line", "buffer", "store"],
        group: Group::Flow,
        symbol: "queue",
        footprint: footprint(0.0, 6.0, 0.0),
        has_in: true,
        has_out: true,
        settings: vec![
            SettingSpec {
                section: "Queue",
                ..max_waiting()
            },
            SettingSpec {
                section: "Queue",
                ..order()
            },
            SettingSpec {
                section: "Queue",
                ..order_by()
            },
            SettingSpec {
                section: "Queue",
                ..patience()
            },
            SettingSpec {
                section: "Queue",
                ..gives_up_to()
            },
            route(),
        ],
        defaults: defaults(&Settings::Queue(Queue::default())),
        live: &[LiveValue::Waiting, LiveValue::Passed],
        second_in: None,
        numbered_out: false,
        hooks: &[Hook::OnArrive],
        flow: Vec::new(),
        costs: Vec::new(),
    }
}

fn service() -> BlockSpec {
    const WORK: &str = "Processing";
    BlockSpec {
        kind: "service",
        name: "Service",
        description: "Workers or machines process each entity.",
        search: &["work", "worker", "machine", "process", "pack", "pick"],
        group: Group::Flow,
        symbol: "service",
        footprint: footprint(3.0, 4.0, 3.0),
        has_in: true,
        has_out: true,
        settings: vec![
            max_waiting(),
            order(),
            order_by(),
            patience(),
            gives_up_to(),
            when_one_of(
                setting(
                    INCOMING,
                    "interrupts",
                    "Preemption",
                    SettingKind::Choice {
                        options: INTERRUPTS,
                    },
                    "Whether an entity that ranks higher interrupts the processing of one that ranks lower.",
                ),
                "order",
                &["rushFirst", "highestFirst", "lowestFirst"],
            ),
            setting(WORK, "time", "Processing time", TIME, TIMES),
            setting(
                WORK,
                "setup",
                "Setup time",
                PLAIN_TIME,
                "Extra time before each entity is processed.",
            ),
            setting(
                WORK,
                "setupWhen",
                "Setup for",
                SettingKind::Choice {
                    options: SETUP_WHEN,
                },
                "With Another type, no setup is needed after an entity of the same type.",
            ),
            setting(
                WORK,
                "pool",
                "Resource pool",
                SettingKind::Reference {
                    kinds: &["resourcePool"],
                    empty: Some("Its own"),
                },
                "The pool that its capacity comes from. Empty means that it has its own.",
            ),
            when(
                setting(
                    WORK,
                    "workers",
                    "Capacity",
                    SettingKind::Count { min: 1 },
                    "How many entities are processed at the same time, one for each worker or machine.",
                ),
                "pool",
                false,
            ),
            when(
                setting(
                    WORK,
                    "perOrder",
                    "Units to seize",
                    SettingKind::Count { min: 1 },
                    "How many units of the pool each entity needs. It waits until they are all free.",
                ),
                "pool",
                true,
            ),
            when(
                setting(
                    WORK,
                    "schedule",
                    "Schedule",
                    SCHEDULE,
                    "A schedule that sets the capacity through the day and the week, instead of Capacity. Make schedules in Definitions.",
                ),
                "pool",
                false,
            ),
            when(
                when(
                    setting(
                        WORK,
                        "atEnd",
                        "At the end",
                        SettingKind::Choice { options: AT_STOP },
                        "What happens to work in progress when capacity goes down.",
                    ),
                    "schedule",
                    true,
                ),
                "pool",
                false,
            ),
            setting(
                OUTGOING,
                "maxFinished",
                "Buffer capacity",
                limit(0),
                "The most entities that can wait in OUT. When it is full, processing is blocked and the light turns red.",
            ),
            route(),
        ],
        defaults: defaults(&Settings::Service(Service {
            max_finished: Some(3),
            ..Service::default()
        })),
        live: &[
            LiveValue::Waiting,
            LiveValue::Working,
            LiveValue::Finished,
            LiveValue::Passed,
        ],
        second_in: None,
        numbered_out: false,
        hooks: &[Hook::OnArrive, Hook::OnStart, Hook::OnFinish],
        flow: Vec::new(),
        costs: Vec::new(),
    }
}

fn delay() -> BlockSpec {
    const DELAY: &str = "Delay";
    BlockSpec {
        kind: "delay",
        name: "Delay",
        description: "Entities stay here for a time, without a worker.",
        search: &["time", "dry", "cool", "travel", "pause"],
        group: Group::Flow,
        symbol: "delay",
        footprint: footprint(1.5, 3.0, 0.0),
        has_in: true,
        has_out: true,
        settings: vec![
            max_waiting(),
            order(),
            order_by(),
            patience(),
            gives_up_to(),
            setting(DELAY, "time", "Delay time", TIME, TIMES),
            setting(
                DELAY,
                "atOnce",
                "Capacity",
                limit(1),
                "How many entities can be delayed at the same time.",
            ),
            route(),
        ],
        defaults: defaults(&Settings::Delay(Delay::default())),
        live: &[LiveValue::Waiting, LiveValue::Working, LiveValue::Passed],
        second_in: None,
        numbered_out: false,
        hooks: &[Hook::OnArrive, Hook::OnStart, Hook::OnFinish],
        flow: Vec::new(),
        costs: Vec::new(),
    }
}

fn pool() -> BlockSpec {
    BlockSpec {
        kind: "resourcePool",
        name: "Resource pool",
        description: "Workers or machines that several objects share.",
        search: &["worker", "staff", "team", "people", "machine", "shared"],
        group: Group::Resources,
        symbol: "resourcePool",
        footprint: footprint(0.0, 5.0, 0.0),
        has_in: false,
        has_out: false,
        settings: vec![
            setting(
                "Resources",
                "schedule",
                "Schedule",
                SCHEDULE,
                "A schedule that sets the capacity through the day and the week. Work in progress is finished first. Make schedules in Definitions.",
            ),
            when(
                setting(
                    "Resources",
                    "size",
                    "Capacity",
                    SettingKind::Count { min: 1 },
                    "How many resource units are in this pool, such as people or machines.",
                ),
                "schedule",
                false,
            ),
        ],
        defaults: defaults(&Settings::ResourcePool(ResourcePool::default())),
        live: &[LiveValue::InUse],
        second_in: None,
        numbered_out: false,
        hooks: &[],
        flow: Vec::new(),
        costs: Vec::new(),
    }
}

fn fleet() -> BlockSpec {
    const VEHICLES: &str = "Vehicles";
    const WORK: &str = "Dispatching";
    const ENERGIES: &str = "Energy";
    let charging = |key, label, kind, help| {
        when_one_of(
            setting(ENERGIES, key, label, kind, help),
            "energy",
            &["battery"],
        )
    };
    let speed = SettingKind::Quantity {
        dimension: Dimension::Speed,
    };
    BlockSpec {
        kind: "fleet",
        name: "Fleet",
        description: "Vehicles or people that carry entities over links.",
        search: &[
            "vehicle",
            "forklift",
            "truck",
            "transport",
            "agv",
            "robot",
            "carry",
            "driver",
            "charge",
        ],
        group: Group::Resources,
        symbol: "fleet",
        // A small tile, and room to park beside it.
        footprint: footprint(0.0, 6.0, 0.0),
        has_in: false,
        has_out: false,
        settings: vec![
            setting(
                VEHICLES,
                "size",
                "How many",
                SettingKind::Count { min: 1 },
                "Each carries one entity, or one load. Choose this Fleet at a link, under Moved by.",
            ),
            setting(VEHICLES, "speed", "Speed", speed, "Without a load."),
            setting(
                VEHICLES,
                "loadedSpeed",
                "With a load",
                speed,
                "Its speed with a load. The speed of the link does not count then.",
            ),
            setting(
                VEHICLES,
                "drives",
                "Drives",
                SettingKind::Choice { options: DRIVES },
                "The way without a load. If the floor has no paths, it is straight. With a load, vehicles follow the link.",
            ),
            when_one_of(
                setting(
                    VEHICLES,
                    "meet",
                    "On a path, they",
                    SettingKind::Choice { options: MEET },
                    "Vehicles that keep apart wait for each other on the paths and where paths meet. Beside a path, where they load and unload, nobody is in the way.",
                ),
                "drives",
                &["paths"],
            ),
            when_one_of(
                when_one_of(
                    setting(
                        VEHICLES,
                        "room",
                        "Room for each",
                        SettingKind::Quantity {
                            dimension: Dimension::Length,
                        },
                        "The length of a vehicle, with the space that it keeps to the next one.",
                    ),
                    "drives",
                    &["paths"],
                ),
                "meet",
                &["keepApart"],
            ),
            // With a section of its own, it is clear which time varies how.
            setting("Loading", "load", "Loading", TIME, TIMES),
            setting("Unloading", "unload", "Unloading", TIME, TIMES),
            setting(
                WORK,
                "next",
                "Dispatching rule",
                SettingKind::Choice {
                    options: NEXT_CALLS,
                },
                "Whom a free vehicle fetches, if several entities wait for one.",
            ),
            setting(
                WORK,
                "sends",
                "Sends",
                SettingKind::Choice { options: SENDS },
                "Which vehicle goes, if several are free.",
            ),
            setting(
                WORK,
                "whenFree",
                "Without work",
                SettingKind::Choice { options: WHEN_FREE },
                "Vehicles that drive back take a new entity once they are there.",
            ),
            setting(
                ENERGIES,
                "energy",
                "Runs on",
                SettingKind::Choice { options: ENERGY },
                "Vehicles with a battery charge at their Fleet.",
            ),
            charging(
                "lasts",
                "Drives for",
                PLAIN_TIME,
                "How long a vehicle can drive with a full battery. Standing still uses nothing.",
            ),
            charging(
                "charge",
                "Charging takes",
                PLAIN_TIME,
                "From empty to full. Less if something is left.",
            ),
            charging(
                "chargeBelow",
                "Charge below",
                SettingKind::Percent,
                "A vehicle with less than this left charges as soon as it has unloaded.",
            ),
            charging(
                "chargers",
                "Chargers",
                SettingKind::Limit {
                    min: 1,
                    empty: "One for each",
                },
                "How many can charge at once.",
            ),
        ],
        defaults: defaults(&Settings::Fleet(Fleet::default())),
        live: &[LiveValue::InUse, LiveValue::Waiting],
        second_in: None,
        numbered_out: false,
        hooks: &[],
        flow: Vec::new(),
        costs: Vec::new(),
    }
}

/// Not an object that the user can place. See [`Settings::Schedule`].
fn schedule() -> BlockSpec {
    BlockSpec {
        kind: "schedule",
        name: "Schedule",
        description: "",
        search: &[],
        group: Group::Timing,
        symbol: "",
        footprint: footprint(0.0, 5.0, 0.0),
        has_in: false,
        has_out: false,
        settings: Vec::new(),
        defaults: Map::new(),
        live: &[],
        second_in: None,
        numbered_out: false,
        hooks: &[],
        flow: Vec::new(),
        costs: Vec::new(),
    }
}

fn downtime() -> BlockSpec {
    const STOP: &str = "Stop";
    const REPAIR: &str = "Repair";
    BlockSpec {
        kind: "downtime",
        name: "Downtime",
        description: "Stops another object now and then: a breakdown or maintenance.",
        search: &[
            "breakdown",
            "failure",
            "repair",
            "maintenance",
            "broken",
            "stop",
        ],
        group: Group::Resources,
        symbol: "downtime",
        footprint: footprint(0.0, 5.0, 0.0),
        has_in: false,
        has_out: false,
        settings: vec![
            setting(
                STOP,
                "stops",
                "Applies to",
                SettingKind::Reference {
                    kinds: &["service", "delay", "assemble", "resourcePool", "group"],
                    empty: None,
                },
                "The object that stops, or a group of objects that stop together.",
            ),
            setting(
                STOP,
                "units",
                "How many",
                SettingKind::Limit {
                    min: 1,
                    empty: "All",
                },
                "How many of its workers or machines stop.",
            ),
            setting(
                STOP,
                "every",
                "Uptime",
                TIME,
                "Time from the end of one stop to the start of the next.",
            ),
            setting(
                STOP,
                "counts",
                "Count",
                SettingKind::Choice { options: COUNTS },
                "A machine that wears out only counts the time it works.",
            ),
            setting(
                STOP,
                "work",
                "Its work",
                SettingKind::Choice { options: AT_STOP },
                "What happens to entities that are being worked on. Workers of a Resource pool always finish first.",
            ),
            setting(
                REPAIR,
                "lasts",
                "Time to repair",
                TIME,
                "How long each stop takes.",
            ),
            setting(
                REPAIR,
                "pool",
                "Repaired by",
                SettingKind::Reference {
                    kinds: &["resourcePool"],
                    empty: Some("Nobody"),
                },
                "The pool that the repair needs workers from. It waits until they are free.",
            ),
            when(
                setting(
                    REPAIR,
                    "crew",
                    "Units to seize",
                    SettingKind::Count { min: 1 },
                    "How many units of the pool each repair needs.",
                ),
                "pool",
                true,
            ),
        ],
        defaults: defaults(&Settings::Downtime(Downtime::default())),
        live: &[LiveValue::Down],
        second_in: None,
        numbered_out: false,
        hooks: &[],
        flow: Vec::new(),
        costs: Vec::new(),
    }
}

fn subsystem() -> BlockSpec {
    BlockSpec {
        kind: "subsystem",
        name: "Subsystem",
        description: "A part of the model with a floor of its own. Use it as often as you like.",
        search: &["group", "reuse", "copy", "module", "composite", "template"],
        group: Group::Subsystems,
        symbol: "subsystem",
        footprint: footprint(0.0, 6.0, 0.0),
        has_in: true,
        has_out: true,
        settings: vec![
            setting(
                "Settings",
                "of",
                "Subsystem",
                SettingKind::Subsystem,
                "Which subsystem this is a copy of. A change inside changes all its copies.",
            ),
            setting(
                "Settings",
                "values",
                "Own values",
                SettingKind::Shown,
                "What this copy sets for itself. Inside, choose which settings show here.",
            ),
        ],
        defaults: defaults(&Settings::Subsystem(SubsystemCopy::default())),
        live: &[LiveValue::Waiting, LiveValue::Working, LiveValue::Finished],
        second_in: None,
        numbered_out: false,
        hooks: &[],
        flow: Vec::new(),
        costs: Vec::new(),
    }
}

fn way_in() -> BlockSpec {
    BlockSpec {
        kind: "wayIn",
        name: "Way in",
        description: "Where entities come into this subsystem.",
        search: &["door", "port", "input", "entrance"],
        group: Group::Subsystems,
        symbol: "wayIn",
        footprint: footprint(0.0, 3.0, 0.0),
        has_in: false,
        has_out: true,
        settings: vec![route()],
        defaults: defaults(&Settings::WayIn(Way::default())),
        live: &[LiveValue::Passed],
        second_in: None,
        numbered_out: false,
        hooks: &[],
        flow: Vec::new(),
        costs: Vec::new(),
    }
}

fn way_out() -> BlockSpec {
    BlockSpec {
        kind: "wayOut",
        name: "Way out",
        description: "Where entities leave this subsystem.",
        search: &["door", "port", "output", "exit"],
        group: Group::Subsystems,
        symbol: "wayOut",
        footprint: footprint(0.0, 3.0, 0.0),
        has_in: true,
        has_out: false,
        settings: vec![route()],
        defaults: defaults(&Settings::WayOut(Way::default())),
        live: &[LiveValue::Passed],
        second_in: None,
        numbered_out: false,
        hooks: &[],
        flow: Vec::new(),
        costs: Vec::new(),
    }
}

mod costs;
use costs::costs_of;
pub use costs::{CostKey, CostSpec, link_costs};
mod storage;
use storage::{retrieve, storage, store};
mod steps;
use steps::{
    assemble, batch, combine, drop_off, enter, exit, gate, hold, match_, pick_up, release, seize,
    select, split, start_timer, stop_timer, unbatch, zone_end, zone_start,
};

#[cfg(test)]
mod tests {
    use super::*;
    use schemars::schema_for;
    use std::collections::BTreeSet;

    /// Fields that the document accepts for a kind, from its JSON Schema.
    fn document_fields(kind: &str) -> BTreeSet<String> {
        let schema = schema_for!(Settings).to_value();
        let variants = schema["oneOf"].as_array().unwrap();
        let variant = variants
            .iter()
            .find(|v| v["properties"]["kind"]["const"] == kind)
            .unwrap_or_else(|| panic!("no {kind}"));
        let mut fields: BTreeSet<String> = variant["properties"]
            .as_object()
            .unwrap()
            .keys()
            .cloned()
            .collect();
        if let Some(reference) = variant["$ref"].as_str() {
            let name = reference.rsplit('/').next().unwrap();
            let shared = &schema["$defs"][name]["properties"];
            fields.extend(
                shared
                    .as_object()
                    .into_iter()
                    .flatten()
                    .map(|f| f.0.clone()),
            );
        }
        fields.remove("kind");
        fields
    }

    #[test]
    fn every_kind_is_in_the_list() {
        let schema = crate::documents_schema().to_value();
        let kinds = schema.pointer("/$defs/Settings/oneOf").unwrap();
        let kinds: BTreeSet<_> = (kinds.as_array().unwrap().iter())
            .filter_map(|it| it.pointer("/properties/kind/const")?.as_str())
            .collect();
        let listed: BTreeSet<_> = block_specs().iter().map(|spec| spec.kind).collect();
        assert_eq!(kinds, listed);
    }

    #[test]
    fn every_field_has_a_setting_and_the_other_way_round() {
        for spec in block_specs() {
            let keys: BTreeSet<_> = spec.settings.iter().map(|s| s.key.to_owned()).collect();
            assert_eq!(keys, document_fields(spec.kind), "{}", spec.kind);
            assert_eq!(keys.len(), spec.settings.len(), "a key appears twice");
        }
    }

    #[test]
    fn the_diagram_has_every_hook_once_and_in_order() {
        for spec in block_specs() {
            let hooks: Vec<_> = spec.flow.iter().filter_map(|step| step.hook).collect();
            assert_eq!(hooks, spec.hooks, "{}", spec.kind);
        }
    }

    #[test]
    fn defaults_are_valid_and_match_their_kind() {
        for spec in block_specs() {
            let settings: Settings =
                serde_json::from_value(Value::Object(spec.defaults.clone())).unwrap();
            assert_eq!(spec_of(&settings).kind, spec.kind);
        }
    }

    #[test]
    fn every_choice_can_be_stored() {
        for spec in block_specs() {
            for setting in &spec.settings {
                let SettingKind::Choice { options } = setting.kind else {
                    continue;
                };
                for option in options {
                    let mut fields = spec.defaults.clone();
                    fields.insert(setting.key.to_owned(), option.value.into());
                    let parsed = serde_json::from_value::<Settings>(Value::Object(fields));
                    assert!(parsed.is_ok(), "{} {}", spec.kind, option.value);
                }
            }
        }
    }
}
