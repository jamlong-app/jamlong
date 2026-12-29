//! Agents, and where they live.

use super::{
    BlockSpec, BuiltIn, ChoiceOption, Footprint, Group, LiveValue, SettingKind, SettingSpec,
    defaults, option, setting, when, when_one_of,
};
use crate::model::{Hook, Population, Settings};
use crate::units::Dimension;

const SPACES: &[ChoiceOption] = &[
    option("area", "Anywhere in an area"),
    option("grid", "Cells of a grid"),
];
const PLACED: &[ChoiceOption] = &[
    option("random", "At random"),
    option("evenly", "In rows"),
    option("circle", "In a circle"),
];
const CONTACTS: &[ChoiceOption] = &[
    option("near", "Whoever is near"),
    option("everyone", "Everyone"),
    option("random", "Random links"),
    option("ring", "The next in a circle"),
    option("smallWorld", "A small world"),
    option("hubs", "Links with hubs"),
];
const AROUND: &[ChoiceOption] = &[
    option("four", "The 4 at its sides"),
    option("eight", "All 8 around it"),
];
const MOVES: &[ChoiceOption] = &[
    option("stay", "Stay where they are"),
    option("wander", "Walk around"),
];
const TURNS: &[ChoiceOption] = &[
    option("byNumber", "By their numbers"),
    option("shuffled", "In a new order"),
];

const LENGTH: SettingKind = SettingKind::Quantity {
    dimension: Dimension::Length,
};
const COUNT: SettingKind = SettingKind::Count { min: 1 };

const AGENTS: &str = "Agents";
const SPACE: &str = "Space";
const KNOWN: &str = "Contacts";
const MOVEMENT: &str = "Movement";

fn in_an_area(setting: SettingSpec) -> SettingSpec {
    when_one_of(setting, "space", &["area"])
}

fn in_a_grid(setting: SettingSpec) -> SettingSpec {
    when_one_of(setting, "space", &["grid"])
}

pub(super) fn population() -> BlockSpec {
    BlockSpec {
        kind: "population",
        name: "Population",
        description: "Agents that decide for themselves: they change, meet, talk and move.",
        search: &[
            "agent", "people", "person", "crowd", "network", "epidemic", "spread", "customer",
            "animal", "grid", "abm",
        ],
        group: Group::Agents,
        symbol: "population",
        footprint: Footprint {
            incoming: 0.0,
            model: 14.0,
            outgoing: 0.0,
            length: 8.0,
        },
        has_in: false,
        has_out: false,
        settings: [agents(), space(), contacts(), movement(), acts()].concat(),
        defaults: defaults(&Settings::Population(Population::default())),
        live: &[LiveValue::Agents],
        second_in: None,
        numbered_out: false,
        hooks: &[Hook::OnCreate, Hook::OnAct],
        flow: vec![
            BuiltIn {
                name: "An agent begins",
                settings: vec!["count"],
                hook: Some(Hook::OnCreate),
            },
            BuiltIn {
                name: "All agents act",
                settings: vec!["every", "turns"],
                hook: Some(Hook::OnAct),
            },
        ],
    }
}

fn agents() -> Vec<SettingSpec> {
    vec![
        setting(
            AGENTS,
            "entityType",
            "Of type",
            SettingKind::EntityType { empty: None },
            "Their type says what each one is like, and which states it can be in.",
        ),
        setting(
            AGENTS,
            "count",
            "How many",
            COUNT,
            "Agents that are there when the run starts.",
        ),
        setting(
            AGENTS,
            "others",
            "Begin elsewhere",
            SettingKind::Limit {
                min: 1,
                empty: "Nobody",
            },
            "So many of them, chosen by chance, begin in another state than the first.",
        ),
        when(
            setting(
                AGENTS,
                "otherState",
                "In the state",
                SettingKind::State,
                "The state in which those begin.",
            ),
            "others",
            true,
        ),
    ]
}

fn space() -> Vec<SettingSpec> {
    vec![
        setting(
            SPACE,
            "space",
            "They live",
            SettingKind::Choice { options: SPACES },
            "In a grid, each cell has room for one agent.",
        ),
        in_an_area(setting(
            SPACE,
            "width",
            "Width",
            LENGTH,
            "Of the area. The size on the floor changes nothing.",
        )),
        in_an_area(setting(SPACE, "length", "Length", LENGTH, "Of the area.")),
        in_an_area(setting(
            SPACE,
            "placed",
            "They begin",
            SettingKind::Choice { options: PLACED },
            "Where they are when the run starts.",
        )),
        in_a_grid(setting(
            SPACE,
            "columns",
            "Columns",
            COUNT,
            "Cells next to each other.",
        )),
        in_a_grid(setting(
            SPACE,
            "rows",
            "Rows",
            COUNT,
            "Cells above each other.",
        )),
        in_a_grid(setting(
            SPACE,
            "cell",
            "Cell size",
            LENGTH,
            "From one cell to the next.",
        )),
    ]
}

fn contacts() -> Vec<SettingSpec> {
    const LINKS: &[&str] = &["random", "ring", "smallWorld", "hubs"];
    vec![
        setting(
            KNOWN,
            "contacts",
            "Contacts are",
            SettingKind::Choice { options: CONTACTS },
            "Whom an agent can tell something, and whom it sees.",
        ),
        in_an_area(when_one_of(
            setting(
                KNOWN,
                "reach",
                "Within",
                LENGTH,
                "Who is not further away than this is a contact.",
            ),
            "contacts",
            &["near"],
        )),
        in_a_grid(when_one_of(
            setting(
                KNOWN,
                "around",
                "Cells",
                SettingKind::Choice { options: AROUND },
                "Which cells count as near.",
            ),
            "contacts",
            &["near"],
        )),
        when_one_of(
            setting(
                KNOWN,
                "links",
                "Links each",
                COUNT,
                "How many contacts an agent has on average. With hubs, how many links each new one brings.",
            ),
            "contacts",
            LINKS,
        ),
        when_one_of(
            setting(
                KNOWN,
                "rewired",
                "Lead anywhere",
                SettingKind::Percent,
                "Share of the links that lead to anybody, and not to the next ones in the circle.",
            ),
            "contacts",
            &["smallWorld"],
        ),
    ]
}

fn movement() -> Vec<SettingSpec> {
    vec![
        setting(
            MOVEMENT,
            "moves",
            "They",
            SettingKind::Choice { options: MOVES },
            "Who walks around goes to one place after the other. In a grid, to a free cell next to it.",
        ),
        setting(
            MOVEMENT,
            "speed",
            "Speed",
            SettingKind::Quantity {
                dimension: Dimension::Speed,
            },
            "Also for steps that say where an agent goes.",
        ),
        when_one_of(
            setting(
                "Rest",
                "rest",
                "At each place",
                SettingKind::Value {
                    dimension: Dimension::Time,
                    empty: Some("Not at all"),
                },
                "How long they stay before they walk on.",
            ),
            "moves",
            &["wander"],
        ),
    ]
}

fn acts() -> Vec<SettingSpec> {
    const TIME: &str = "Acting";
    vec![
        setting(
            TIME,
            "every",
            "All act every",
            SettingKind::Value {
                dimension: Dimension::Time,
                empty: Some("Never"),
            },
            "Then each agent runs its steps and looks around again: how many of its contacts are ill, for example.",
        ),
        when(
            setting(
                TIME,
                "turns",
                "Who first",
                SettingKind::Choice { options: TURNS },
                "They act one after the other. Each one sees what those before it did.",
            ),
            "every",
            true,
        ),
    ]
}
