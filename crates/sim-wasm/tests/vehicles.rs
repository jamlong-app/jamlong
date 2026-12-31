//! What the renderer is told about vehicles, on the template Warehouse.

use serde_json::Value;
use sim_wasm::studio::StudioRun;
use std::collections::BTreeSet;

const FIELDS: usize = 13;

fn read(file: &str) -> String {
    let folder = concat!(env!("CARGO_MANIFEST_DIR"), "/../../examples/warehouse");
    std::fs::read_to_string(format!("{folder}/{file}")).unwrap()
}

/// The renderer looks a link up by its number in the list of all blocks and
/// then all links, as it does for entities. Without it, a vehicle with a load
/// has no way to drive along and jumps to its goal.
#[test]
fn the_link_of_a_vehicle_is_counted_after_the_blocks() {
    let model = read("model.json");
    let mut run = StudioRun::new(&model, &read("layout.json"), 42).unwrap();
    let ids: Value = serde_json::from_str(&run.ids()).unwrap();
    let elements: Vec<&str> = ["blocks", "links"]
        .iter()
        .flat_map(|list| ids[list].as_array().unwrap())
        .map(|id| id.as_str().unwrap())
        .collect();
    let model: Value = serde_json::from_str(&model).unwrap();

    let mut used = BTreeSet::new();
    for minute in 1..=180 {
        let time = f64::from(minute) * 60.0;
        while run.now() < time && run.run_for(time, 1e6).unwrap() {}
        for it in run.vehicles(10_000).as_chunks::<FIELDS>().0 {
            let (fleet, link) = (elements[it[0] as usize], it[3]);
            if link < 0.0 {
                continue;
            }
            let link = elements[link as usize];
            let moved_by = &model["connections"][link]["movedBy"];
            assert_eq!(moved_by, fleet, "{link} is not a link of {fleet}");
            used.insert(link);
        }
    }
    // Into the racks, out of them, and to the shipping dock.
    for link in ["in1", "out1", "loaded"] {
        assert!(used.contains(link), "nobody was seen on {link}");
    }
}
