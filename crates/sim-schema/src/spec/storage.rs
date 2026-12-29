//! Racks, and the blocks that fill and empty them.

use super::{
    BlockSpec, ChoiceOption, Group, INCOMING, LiveValue, OUTGOING, SettingKind, SettingSpec, TIME,
    TIMES, defaults, footprint, gives_up_to, limit, option, order, order_by, patience, route,
    setting, when_one_of,
};
use crate::model::{Hook, Retrieve, Settings, Storage, Store};
use crate::units::Dimension;

const SIDES: &[ChoiceOption] = &[
    option("one", "On one side"),
    option("both", "On both sides"),
];
const PUT_AT: &[ChoiceOption] = &[
    option("nearest", "Nearest free place"),
    option("random", "Any free place"),
];
const TAKE_FIRST: &[ChoiceOption] = &[
    option("oldest", "The oldest"),
    option("newest", "The newest"),
    option("nearest", "The nearest"),
];
const STORED_BY: &[ChoiceOption] = &[
    option("machines", "Machines"),
    option("nobody", "Nobody, at once"),
];
const LIFTS: &[ChoiceOption] = &[
    option("moving", "While moving"),
    option("standing", "Standing still"),
];
const NEXT_JOBS: &[ChoiceOption] = &[
    option("oldest", "Who asked first"),
    option("fetchFirst", "What goes out"),
    option("takeTurns", "In and out in turn"),
];
const TAKES_OUT: &[ChoiceOption] = &[
    option("forOrders", "An entity asks"),
    option("byItself", "There is space"),
];
const WANTS: &[ChoiceOption] = &[
    option("any", "Any entity"),
    option("sameType", "Its own type"),
    option("type", "A certain type"),
];
const GOES_ON: &[ChoiceOption] = &[
    option("order", "The entity that asks"),
    option("stored", "The stored entity"),
];

const LENGTH: SettingKind = SettingKind::Quantity {
    dimension: Dimension::Length,
};
const SPEED: SettingKind = SettingKind::Quantity {
    dimension: Dimension::Speed,
};

pub(super) fn storage() -> BlockSpec {
    const RACKS: &str = "Racks";
    const PLACES: &str = "Places";
    const START: &str = "At the start";
    const MACHINES: &str = "Machines";
    let machine = |section, key, label, kind, help| {
        when_one_of(
            setting(section, key, label, kind, help),
            "movedBy",
            &["machines"],
        )
    };
    BlockSpec {
        kind: "storage",
        name: "Storage",
        description: "Racks with places for entities. A Store fills them, a Retrieve empties them.",
        search: &[
            "rack",
            "warehouse",
            "shelf",
            "slot",
            "stock",
            "inventory",
            "crane",
            "pallet",
            "bin",
            "buffer",
        ],
        group: Group::Storage,
        symbol: "storage",
        footprint: footprint(0.0, 10.0, 0.0),
        has_in: false,
        has_out: false,
        settings: vec![
            setting(
                RACKS,
                "sides",
                "Racks",
                SettingKind::Choice { options: SIDES },
                "One rack, or two that face each other over the aisle.",
            ),
            setting(
                RACKS,
                "bays",
                "Places along",
                SettingKind::Count { min: 1 },
                "Places next to each other along the aisle.",
            ),
            setting(
                RACKS,
                "levels",
                "Levels",
                SettingKind::Count { min: 1 },
                "Places above each other. The lowest is on the floor.",
            ),
            setting(
                RACKS,
                "placeWidth",
                "Place width",
                LENGTH,
                "Of one place, along the aisle. The size on the floor changes nothing.",
            ),
            setting(
                RACKS,
                "levelHeight",
                "Level height",
                LENGTH,
                "From one level to the next.",
            ),
            setting(
                PLACES,
                "put",
                "Puts in",
                SettingKind::Choice { options: PUT_AT },
                "Which free place an entity gets. The nearest is the fastest to reach from the front.",
            ),
            setting(
                PLACES,
                "take",
                "Takes out",
                SettingKind::Choice {
                    options: TAKE_FIRST,
                },
                "Which entity comes out first, if several would do.",
            ),
            setting(
                START,
                "stock",
                "In stock",
                SettingKind::Count { min: 0 },
                "Entities that are there when the run starts.",
            ),
            setting(
                START,
                "stockType",
                "Entity type",
                SettingKind::EntityType {
                    empty: Some("All types, in turn"),
                },
                "The type of the entities in stock.",
            ),
            setting(
                MACHINES,
                "movedBy",
                "Moved by",
                SettingKind::Choice { options: STORED_BY },
                "Who brings entities to their places and back to the front. Nobody means that it takes no time.",
            ),
            machine(
                MACHINES,
                "machines",
                "How many",
                SettingKind::Count { min: 1 },
                "Cranes or trucks in the aisle. Each carries one entity, and they pass each other.",
            ),
            machine(MACHINES, "speed", "Speed", SPEED, "Along the aisle."),
            machine(
                MACHINES,
                "liftSpeed",
                "Lifting speed",
                SPEED,
                "Up and down.",
            ),
            machine(
                MACHINES,
                "lifts",
                "Lifts",
                SettingKind::Choice { options: LIFTS },
                "Cranes lift while they move. Trucks stop, lift, and lower again before they drive on.",
            ),
            machine(
                MACHINES,
                "next",
                "Dispatching rule",
                SettingKind::Choice { options: NEXT_JOBS },
                "What a free machine does, if there is something to put away and something to fetch.",
            ),
            // With a section of its own, it is clear which time varies how.
            machine("Picking up", "handling", "Each time", TIME, TIMES),
        ],
        defaults: defaults(&Settings::Storage(Storage::default())),
        live: &[LiveValue::InUse, LiveValue::Waiting],
        second_in: None,
        numbered_out: false,
        hooks: &[],
        flow: Vec::new(),
        costs: Vec::new(),
    }
}

fn from_storage(label: &'static str, help: &'static str) -> SettingSpec {
    setting(
        "Storage",
        "storage",
        label,
        SettingKind::Reference {
            kinds: &["storage"],
            empty: None,
        },
        help,
    )
}

fn waiting() -> SettingSpec {
    setting(
        INCOMING,
        "maxWaiting",
        "Queue capacity",
        limit(1),
        "The most entities that can wait here. When it is full, they wait at the object before.",
    )
}

pub(super) fn store() -> BlockSpec {
    BlockSpec {
        kind: "store",
        name: "Store",
        description: "Entities are put away in a Storage, and stay there.",
        search: &[
            "put away",
            "putaway",
            "stock",
            "warehouse",
            "rack",
            "inbound",
        ],
        group: Group::Storage,
        symbol: "store",
        footprint: footprint(1.5, 3.0, 0.0),
        has_in: true,
        has_out: false,
        settings: vec![
            waiting(),
            order(),
            order_by(),
            patience(),
            gives_up_to(),
            from_storage(
                "Puts into",
                "The Storage for these entities. They come out of it at a Retrieve.",
            ),
        ],
        defaults: defaults(&Settings::Store(Store::default())),
        live: &[LiveValue::Waiting, LiveValue::Passed],
        second_in: None,
        numbered_out: false,
        hooks: &[Hook::OnArrive, Hook::OnLeave],
        flow: Vec::new(),
        costs: Vec::new(),
    }
}

pub(super) fn retrieve() -> BlockSpec {
    const ORDERS: &str = "Entities";
    // Nothing comes in where it does everything by itself.
    let asked = |setting| when_one_of(setting, "when", &["forOrders"]);
    BlockSpec {
        kind: "retrieve",
        name: "Retrieve",
        description: "Takes entities out of a Storage.",
        search: &[
            "pick",
            "fetch",
            "take out",
            "stock",
            "warehouse",
            "outbound",
        ],
        group: Group::Storage,
        symbol: "retrieve",
        footprint: footprint(1.5, 3.0, 1.5),
        has_in: true,
        has_out: true,
        settings: vec![
            asked(waiting()),
            asked(order()),
            asked(order_by()),
            asked(patience()),
            asked(gives_up_to()),
            from_storage("Takes from", "The Storage that has what it wants."),
            setting(
                ORDERS,
                "when",
                "Takes out when",
                SettingKind::Choice { options: TAKES_OUT },
                "One for each entity that comes in, or by itself as long as there is space in OUT.",
            ),
            setting(
                ORDERS,
                "wants",
                "What",
                SettingKind::Choice { options: WANTS },
                "An entity that asks for its own type waits until there is one.",
            ),
            when_one_of(
                setting(
                    ORDERS,
                    "entityType",
                    "Entity type",
                    SettingKind::EntityType { empty: None },
                    "Only entities of this type come out.",
                ),
                "wants",
                &["type"],
            ),
            asked(setting(
                ORDERS,
                "goesOn",
                "Goes on",
                SettingKind::Choice { options: GOES_ON },
                "The other one becomes a part of it.",
            )),
            setting(
                OUTGOING,
                "maxFinished",
                "Buffer capacity",
                limit(1),
                "The most entities that are on their way out or wait in OUT. The others stay in the Storage.",
            ),
            route(),
        ],
        defaults: defaults(&Settings::Retrieve(Retrieve::default())),
        live: &[LiveValue::Waiting, LiveValue::Finished, LiveValue::Passed],
        second_in: None,
        numbered_out: false,
        hooks: &[Hook::OnArrive, Hook::OnLeave],
        flow: Vec::new(),
        costs: Vec::new(),
    }
}
