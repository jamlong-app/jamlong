//! Blocks that take no time by themselves, and Assemble.

use super::{
    BlockSpec, ChoiceOption, Group, INCOMING, LiveValue, OUTGOING, PLAIN_TIME, SettingKind,
    SettingSpec, TIME, TIMES, defaults, footprint, gives_up_to, limit, option, order, order_by,
    patience, route, setting, when, when_one_of,
};
use crate::model::{
    Assemble, Batch, Combine, DropOff, Enter, Exit, Gate, Hold, Hook, Match, PickUp, Release,
    Seize, Select, Settings, Split, StartTimer, StopTimer, Unbatch, ZoneEnd, ZoneStart,
};

/// They are passed at once, so there must be space for one.
fn waiting() -> SettingSpec {
    setting(
        INCOMING,
        "maxWaiting",
        "Queue capacity",
        limit(1),
        "The most entities that can wait here. When it is full, they wait at the object before.",
    )
}

const RULES: &[ChoiceOption] = &[
    option("rush", "High priority"),
    option("type", "Entity type"),
    option("attribute", "Attribute"),
    option("state", "State"),
    option("chance", "Probability"),
    option("shortestQueue", "Shortest queue"),
    option("takeTurns", "Round robin"),
    option("firstWithSpace", "First available"),
];

pub(super) fn select() -> BlockSpec {
    BlockSpec {
        kind: "select",
        name: "Select",
        description: "Sends each entity down one of its exits.",
        search: &["decision", "branch", "route", "if", "choose"],
        group: Group::Routing,
        symbol: "select",
        footprint: footprint(1.5, 3.0, 0.0),
        has_in: true,
        has_out: true,
        settings: vec![
            waiting(),
            setting(
                "Decision",
                "rule",
                "Routing rule",
                SettingKind::Choice { options: RULES },
                "How each entity gets its exit. The numbers on the links show which exit is which.",
            ),
            when_one_of(
                setting(
                    "Decision",
                    "share",
                    "Exit 1 probability",
                    SettingKind::Percent,
                    "The probability that an entity takes exit 1. The other exits share the rest.",
                ),
                "rule",
                &["chance"],
            ),
            when_one_of(
                setting(
                    "Decision",
                    "entityType",
                    "Exit 1 type",
                    SettingKind::EntityType { empty: None },
                    "Entities of this type take exit 1, all others exit 2.",
                ),
                "rule",
                &["type"],
            ),
            when_one_of(
                setting(
                    "Decision",
                    "attribute",
                    "Attribute",
                    SettingKind::Attribute,
                    "The attribute that decides which exit an entity takes.",
                ),
                "rule",
                &["attribute"],
            ),
            when_one_of(
                setting(
                    "Decision",
                    "atLeast",
                    "Exit 1 from",
                    SettingKind::AttributeValue {
                        attribute: "attribute",
                    },
                    "Entities with this value or more take exit 1, all others exit 2.",
                ),
                "rule",
                &["attribute"],
            ),
            when_one_of(
                setting(
                    "Decision",
                    "state",
                    "Exit 1 state",
                    SettingKind::State,
                    "Entities that are in this state when they leave take exit 1, all others exit 2.",
                ),
                "rule",
                &["state"],
            ),
        ],
        defaults: defaults(&Settings::Select(Select::default())),
        live: &[LiveValue::Waiting, LiveValue::Passed],
        second_in: None,
        numbered_out: true,
        hooks: &[Hook::OnArrive, Hook::OnLeave],
        flow: Vec::new(),
        costs: Vec::new(),
    }
}

pub(super) fn hold() -> BlockSpec {
    BlockSpec {
        kind: "hold",
        name: "Hold",
        description: "Keeps entities back until enough are waiting.",
        search: &["stop", "release", "wave", "until"],
        group: Group::Routing,
        symbol: "hold",
        footprint: footprint(1.5, 3.0, 0.0),
        has_in: true,
        has_out: true,
        settings: vec![
            setting(
                "Hold",
                "releaseAt",
                "Release at",
                SettingKind::Count { min: 1 },
                "Entities wait until this many are here, then all of them go.",
            ),
            route(),
        ],
        defaults: defaults(&Settings::Hold(Hold::default())),
        live: &[LiveValue::Waiting, LiveValue::Passed],
        second_in: None,
        numbered_out: false,
        hooks: &[Hook::OnArrive, Hook::OnLeave],
        flow: Vec::new(),
        costs: Vec::new(),
    }
}

pub(super) fn gate() -> BlockSpec {
    BlockSpec {
        kind: "gate",
        name: "Gate",
        description: "Opens and closes on a cycle, or by a Schedule.",
        search: &["open", "close", "barrier", "time"],
        group: Group::Routing,
        symbol: "gate",
        footprint: footprint(1.5, 3.0, 0.0),
        has_in: true,
        has_out: true,
        settings: vec![
            waiting(),
            setting(
                "Cycle",
                "schedule",
                "Schedule",
                SettingKind::Reference {
                    kinds: &["schedule"],
                    empty: Some("None"),
                },
                "It is open while the number of this Schedule is above 0.",
            ),
            when(
                setting(
                    "Cycle",
                    "every",
                    "Opens every",
                    PLAIN_TIME,
                    "Time from one opening to the next. It is open when the day starts.",
                ),
                "schedule",
                false,
            ),
            when(
                setting(
                    "Cycle",
                    "open",
                    "Stays open",
                    PLAIN_TIME,
                    "How long it stays open each time.",
                ),
                "schedule",
                false,
            ),
            route(),
        ],
        defaults: defaults(&Settings::Gate(Gate::default())),
        live: &[LiveValue::Waiting, LiveValue::Passed],
        second_in: None,
        numbered_out: false,
        hooks: &[Hook::OnArrive, Hook::OnLeave],
        flow: Vec::new(),
        costs: Vec::new(),
    }
}

pub(super) fn exit() -> BlockSpec {
    BlockSpec {
        kind: "exit",
        name: "Exit",
        description: "Sends entities to an Enter, without a link.",
        search: &["jump", "leave", "teleport"],
        group: Group::Routing,
        symbol: "exit",
        footprint: footprint(1.5, 3.0, 0.0),
        has_in: true,
        has_out: false,
        settings: vec![setting(
            "Jump",
            "to",
            "Destination",
            SettingKind::Reference {
                kinds: &["enter", "group"],
                empty: None,
            },
            "The Enter where entities come out. With a group of them, each entity goes to the one with the fewest entities.",
        )],
        defaults: defaults(&Settings::Exit(Exit::default())),
        live: &[LiveValue::Passed],
        second_in: None,
        numbered_out: false,
        hooks: &[Hook::OnArrive],
        flow: Vec::new(),
        costs: Vec::new(),
    }
}

pub(super) fn enter() -> BlockSpec {
    BlockSpec {
        kind: "enter",
        name: "Enter",
        description: "Where entities from an Exit come back in.",
        search: &["jump", "arrive", "teleport"],
        group: Group::Routing,
        symbol: "enter",
        footprint: footprint(0.0, 3.0, 0.0),
        has_in: false,
        has_out: true,
        settings: vec![route()],
        defaults: defaults(&Settings::Enter(Enter::default())),
        live: &[LiveValue::Passed],
        second_in: None,
        numbered_out: false,
        hooks: &[Hook::OnArrive],
        flow: Vec::new(),
        costs: Vec::new(),
    }
}

pub(super) fn batch() -> BlockSpec {
    BlockSpec {
        kind: "batch",
        name: "Batch",
        description: "Groups several entities into one batch.",
        search: &["pallet", "group", "pack", "box"],
        group: Group::Grouping,
        symbol: "batch",
        footprint: footprint(1.5, 3.0, 0.0),
        has_in: true,
        has_out: true,
        settings: vec![
            setting(
                "Batch",
                "size",
                "Batch size",
                SettingKind::Count { min: 1 },
                "Waits for this many entities, then groups them into one batch.",
            ),
            route(),
        ],
        defaults: defaults(&Settings::Batch(Batch::default())),
        live: &[LiveValue::Waiting, LiveValue::Passed],
        second_in: None,
        numbered_out: false,
        hooks: &[Hook::OnArrive, Hook::OnLeave],
        flow: Vec::new(),
        costs: Vec::new(),
    }
}

pub(super) fn unbatch() -> BlockSpec {
    BlockSpec {
        kind: "unbatch",
        name: "Unbatch",
        description: "Takes a batch apart into its entities.",
        search: &["unpack", "pallet", "box"],
        group: Group::Grouping,
        symbol: "unbatch",
        footprint: footprint(1.5, 3.0, 0.0),
        has_in: true,
        has_out: true,
        settings: vec![waiting(), route()],
        defaults: defaults(&Settings::Unbatch(Unbatch::default())),
        live: &[LiveValue::Waiting, LiveValue::Passed],
        second_in: None,
        numbered_out: false,
        hooks: &[Hook::OnArrive, Hook::OnLeave],
        flow: Vec::new(),
        costs: Vec::new(),
    }
}

pub(super) fn split() -> BlockSpec {
    BlockSpec {
        kind: "split",
        name: "Split",
        description: "Makes copies of an entity.",
        search: &["copy", "duplicate", "document"],
        group: Group::Grouping,
        symbol: "split",
        footprint: footprint(1.5, 3.0, 0.0),
        has_in: true,
        has_out: true,
        settings: vec![
            waiting(),
            setting(
                "Copies",
                "copies",
                "Copies",
                SettingKind::Count { min: 1 },
                "The entity takes exit 1. Its copies take exit 2, or exit 1 if there is no other.",
            ),
        ],
        defaults: defaults(&Settings::Split(Split::default())),
        live: &[LiveValue::Waiting, LiveValue::Passed],
        second_in: None,
        numbered_out: true,
        hooks: &[Hook::OnArrive, Hook::OnLeave],
        flow: Vec::new(),
        costs: Vec::new(),
    }
}

pub(super) fn combine() -> BlockSpec {
    BlockSpec {
        kind: "combine",
        name: "Combine",
        description: "Merges one entity from each link into one.",
        search: &["merge", "join"],
        group: Group::Grouping,
        symbol: "combine",
        footprint: footprint(1.5, 3.0, 0.0),
        has_in: true,
        has_out: true,
        settings: vec![route()],
        defaults: defaults(&Settings::Combine(Combine::default())),
        live: &[LiveValue::Waiting, LiveValue::Passed],
        second_in: Some("Parts"),
        numbered_out: false,
        hooks: &[Hook::OnArrive, Hook::OnLeave],
        flow: Vec::new(),
        costs: Vec::new(),
    }
}

pub(super) fn match_() -> BlockSpec {
    BlockSpec {
        kind: "match",
        name: "Match",
        description: "Holds two entities until both are here.",
        search: &["pair", "sync", "wait"],
        group: Group::Grouping,
        symbol: "match",
        footprint: footprint(1.5, 3.0, 0.0),
        has_in: true,
        has_out: true,
        settings: vec![],
        defaults: defaults(&Settings::Match(Match::default())),
        live: &[LiveValue::Waiting, LiveValue::Passed],
        second_in: Some("Partners"),
        numbered_out: true,
        hooks: &[Hook::OnArrive, Hook::OnLeave],
        flow: Vec::new(),
        costs: Vec::new(),
    }
}

pub(super) fn assemble() -> BlockSpec {
    BlockSpec {
        kind: "assemble",
        name: "Assemble",
        description: "Workers or machines build one entity from several parts.",
        search: &["build", "parts", "bill", "material"],
        group: Group::Grouping,
        symbol: "assemble",
        footprint: footprint(3.0, 4.0, 3.0),
        has_in: true,
        has_out: true,
        settings: vec![
            setting(
                "Parts",
                "parts",
                "Parts per entity",
                SettingKind::Count { min: 1 },
                "How many parts from link 2 go into each entity from link 1.",
            ),
            setting("Processing", "time", "Processing time", TIME, TIMES),
            setting(
                "Processing",
                "workers",
                "Capacity",
                SettingKind::Count { min: 1 },
                "How many are built at the same time, one for each worker or machine.",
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
        defaults: defaults(&Settings::Assemble(Assemble {
            max_finished: Some(3),
            ..Assemble::default()
        })),
        live: &[
            LiveValue::Waiting,
            LiveValue::Working,
            LiveValue::Finished,
            LiveValue::Passed,
        ],
        second_in: Some("Parts"),
        numbered_out: false,
        hooks: &[Hook::OnArrive, Hook::OnStart, Hook::OnFinish],
        flow: Vec::new(),
        costs: Vec::new(),
    }
}

pub(super) fn pick_up() -> BlockSpec {
    BlockSpec {
        kind: "pickUp",
        name: "Pick up",
        description: "An entity collects others as it passes.",
        search: &["load", "collect", "trolley"],
        group: Group::Grouping,
        symbol: "pickUp",
        footprint: footprint(1.5, 3.0, 0.0),
        has_in: true,
        has_out: true,
        settings: vec![
            setting(
                "Pick up",
                "most",
                "Maximum quantity",
                SettingKind::Count { min: 1 },
                "Each entity from link 1 takes up to this many waiting from link 2. It does not wait for more.",
            ),
            route(),
        ],
        defaults: defaults(&Settings::PickUp(PickUp::default())),
        live: &[LiveValue::Waiting, LiveValue::Passed],
        second_in: Some("To pick up"),
        numbered_out: false,
        hooks: &[Hook::OnArrive, Hook::OnLeave],
        flow: Vec::new(),
        costs: Vec::new(),
    }
}

pub(super) fn drop_off() -> BlockSpec {
    BlockSpec {
        kind: "dropOff",
        name: "Drop off",
        description: "An entity leaves behind what it collected.",
        search: &["unload", "trolley"],
        group: Group::Grouping,
        symbol: "dropOff",
        footprint: footprint(1.5, 3.0, 0.0),
        has_in: true,
        has_out: true,
        settings: vec![waiting()],
        defaults: defaults(&Settings::DropOff(DropOff::default())),
        live: &[LiveValue::Waiting, LiveValue::Passed],
        second_in: None,
        numbered_out: true,
        hooks: &[Hook::OnArrive, Hook::OnLeave],
        flow: Vec::new(),
        costs: Vec::new(),
    }
}

pub(super) fn seize() -> BlockSpec {
    BlockSpec {
        kind: "seize",
        name: "Seize",
        description: "An entity takes units from a Resource pool and keeps them.",
        search: &["worker", "get", "resource", "take"],
        group: Group::Resources,
        symbol: "seize",
        footprint: footprint(1.5, 3.0, 0.0),
        has_in: true,
        has_out: true,
        settings: vec![
            waiting(),
            order(),
            order_by(),
            patience(),
            gives_up_to(),
            setting(
                "Seize",
                "pool",
                "Resource pool",
                SettingKind::Reference {
                    kinds: &["resourcePool"],
                    empty: None,
                },
                "The pool to take from.",
            ),
            setting(
                "Seize",
                "perOrder",
                "Units to seize",
                SettingKind::Count { min: 1 },
                "How many units each entity needs. It waits until they are all free.",
            ),
            route(),
        ],
        defaults: defaults(&Settings::Seize(Seize::default())),
        live: &[LiveValue::Waiting, LiveValue::Passed],
        second_in: None,
        numbered_out: false,
        hooks: &[Hook::OnArrive, Hook::OnLeave],
        flow: Vec::new(),
        costs: Vec::new(),
    }
}

pub(super) fn release() -> BlockSpec {
    BlockSpec {
        kind: "release",
        name: "Release",
        description: "An entity gives its resource units back.",
        search: &["worker", "free", "resource", "return"],
        group: Group::Resources,
        symbol: "release",
        footprint: footprint(1.5, 3.0, 0.0),
        has_in: true,
        has_out: true,
        settings: vec![
            setting(
                "Release",
                "pool",
                "Resource pool",
                SettingKind::Reference {
                    kinds: &["resourcePool"],
                    empty: None,
                },
                "The pool to give back to.",
            ),
            route(),
        ],
        defaults: defaults(&Settings::Release(Release::default())),
        live: &[LiveValue::Passed],
        second_in: None,
        numbered_out: false,
        hooks: &[Hook::OnArrive, Hook::OnLeave],
        flow: Vec::new(),
        costs: Vec::new(),
    }
}

pub(super) fn start_timer() -> BlockSpec {
    BlockSpec {
        kind: "startTimer",
        name: "Start timer",
        description: "Starts timing each entity.",
        search: &["measure", "clock", "begin"],
        group: Group::Timing,
        symbol: "startTimer",
        footprint: footprint(1.5, 3.0, 0.0),
        has_in: true,
        has_out: true,
        settings: vec![route()],
        defaults: defaults(&Settings::StartTimer(StartTimer::default())),
        live: &[LiveValue::Passed],
        second_in: None,
        numbered_out: false,
        hooks: &[Hook::OnArrive, Hook::OnLeave],
        flow: Vec::new(),
        costs: Vec::new(),
    }
}

pub(super) fn stop_timer() -> BlockSpec {
    BlockSpec {
        kind: "stopTimer",
        name: "Stop timer",
        description: "Measures the time since a Start timer.",
        search: &["measure", "clock", "end"],
        group: Group::Timing,
        symbol: "stopTimer",
        footprint: footprint(1.5, 3.0, 0.0),
        has_in: true,
        has_out: true,
        settings: vec![
            setting(
                "Timer",
                "start",
                "Start timer",
                SettingKind::Reference {
                    kinds: &["startTimer"],
                    empty: None,
                },
                "The Start timer to measure from.",
            ),
            route(),
        ],
        defaults: defaults(&Settings::StopTimer(StopTimer::default())),
        live: &[LiveValue::Timed, LiveValue::Passed],
        second_in: None,
        numbered_out: false,
        hooks: &[Hook::OnArrive, Hook::OnLeave],
        flow: Vec::new(),
        costs: Vec::new(),
    }
}

pub(super) fn zone_start() -> BlockSpec {
    BlockSpec {
        kind: "zoneStart",
        name: "Zone start",
        description: "Lets only so many entities into an area.",
        search: &["limit", "area", "capacity", "wip", "kanban"],
        group: Group::Timing,
        symbol: "zoneStart",
        footprint: footprint(1.5, 3.0, 0.0),
        has_in: true,
        has_out: true,
        settings: vec![
            waiting(),
            setting(
                "Limit",
                "most",
                "Zone capacity",
                SettingKind::Count { min: 1 },
                "Entities wait here while this many are inside.",
            ),
            route(),
        ],
        defaults: defaults(&Settings::ZoneStart(ZoneStart::default())),
        live: &[LiveValue::Waiting, LiveValue::Inside],
        second_in: None,
        numbered_out: false,
        hooks: &[Hook::OnArrive, Hook::OnLeave],
        flow: Vec::new(),
        costs: Vec::new(),
    }
}

pub(super) fn zone_end() -> BlockSpec {
    BlockSpec {
        kind: "zoneEnd",
        name: "Zone end",
        description: "Marks where the limited area ends.",
        search: &["limit", "area", "capacity", "wip", "kanban"],
        group: Group::Timing,
        symbol: "zoneEnd",
        footprint: footprint(1.5, 3.0, 0.0),
        has_in: true,
        has_out: true,
        settings: vec![
            setting(
                "Zone",
                "start",
                "Zone start",
                SettingKind::Reference {
                    kinds: &["zoneStart"],
                    empty: None,
                },
                "The Zone start that this belongs to.",
            ),
            route(),
        ],
        defaults: defaults(&Settings::ZoneEnd(ZoneEnd::default())),
        live: &[LiveValue::Passed],
        second_in: None,
        numbered_out: false,
        hooks: &[Hook::OnArrive, Hook::OnLeave],
        flow: Vec::new(),
        costs: Vec::new(),
    }
}
