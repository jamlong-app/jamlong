use super::*;
use proptest::prelude::*;
use sim_core::program::Leg;
use sim_schema::layout::{FloorPlan, Path, PathPoint};

/// Points by their position, and paths between them: one-way, and narrow.
fn network(points: &[(f64, f64)], paths: &[(usize, usize, bool, bool)]) -> Network {
    let mut plan = FloorPlan::default();
    for (i, &(x, y)) in points.iter().enumerate() {
        let name = String::new();
        plan.points
            .insert(format!("{i:02}"), PathPoint { x, y, name });
    }
    for (i, &(from, to, one_way, narrow)) in paths.iter().enumerate() {
        let path = Path {
            from: format!("{from:02}"),
            to: format!("{to:02}"),
            name: String::new(),
            one_way,
            narrow,
            width: None,
        };
        plan.paths.insert(format!("{i:02}"), path);
    }
    Network::new(&plan)
}

/// The legs of a way: the metres at which each one ends, its section and the
/// crossing before it.
type Short = Vec<(f64, Option<u32>, Option<u32>)>;

fn legs(network: &Network, room: f64, from: (f64, f64), to: (f64, f64)) -> (Roads, Short) {
    let mut roads = Roads::default();
    let streets = Streets::new(network, room, &mut roads).unwrap();
    let [from, to] = [from, to].map(|(x, y)| Point { x, y });
    let way = streets.way(&network.from(from).unwrap(), to).unwrap();
    let sum: f64 = way.lanes.iter().map(|(_, on, off)| off - on).sum();
    let all = way.before + sum + way.after;
    let mut legs = Vec::new();
    roads.legs(&way, &mut legs);
    let metres = |it: &Leg| (it.end * all * 1e6).round() / 1e6;
    let short = legs.iter().map(|it| (metres(it), it.section, it.crossing));
    let short = short.collect();
    (roads, short)
}

/// Three paths of 10 m from one point. With 4 m for each vehicle, 2 m of each
/// belong to the crossing, and two sections of 4 m are left.
#[test]
fn paths_end_in_front_of_a_crossing() {
    let points = [(0.0, 0.0), (10.0, 0.0), (20.0, 0.0), (10.0, 10.0)];
    let paths = [
        (0, 1, false, false),
        (1, 2, false, false),
        (1, 3, false, false),
    ];
    let network = network(&points, &paths);
    let (roads, legs) = legs(&network, 4.0, (0.0, 1.0), (20.0, 1.0));
    assert_eq!(
        (roads.lanes.len(), roads.sections, roads.crossings),
        (6, 12, 1)
    );
    // 1 m to the path, and 1 m from it. The way back has sections 2 and 3.
    assert_eq!(
        legs,
        [
            (5.0, Some(0), None),
            (9.0, Some(1), None),
            (17.0, Some(4), Some(0)),
            (22.0, Some(5), None),
        ]
    );
}

/// Eight pieces of 1 m around a corner are one path of 8 m, not a crossing.
#[test]
fn a_curve_of_short_pieces_is_one_path() {
    let points: Vec<_> = (0..=8)
        .map(|i| (f64::from(i.min(4)), f64::from((i - 4).max(0))))
        .collect();
    let paths: Vec<_> = (0..8).map(|i| (i, i + 1, true, false)).collect();
    let network = network(&points, &paths);
    let (roads, legs) = legs(&network, 3.0, (0.0, 0.0), (4.0, 4.0));
    assert_eq!(
        (roads.lanes.len(), roads.sections, roads.crossings),
        (1, 2, 0)
    );
    assert_eq!(legs, [(4.0, Some(0), None), (8.0, Some(1), None)]);
}

/// Two crossings that are 2 m apart, in a path of 22 m. Nobody can stand
/// between them, so they are one.
#[test]
fn crossings_close_to_each_other_are_one() {
    let points = [
        (0.0, 0.0),
        (10.0, 0.0),
        (12.0, 0.0),
        (22.0, 0.0),
        (10.0, 9.0),
        (12.0, 9.0),
    ];
    let paths = [
        (0, 1, true, false),
        (1, 2, true, false),
        (2, 3, true, false),
        (1, 4, true, false),
        (2, 5, true, false),
    ];
    let network = network(&points, &paths);
    let (roads, legs) = legs(&network, 4.0, (0.0, 0.0), (22.0, 0.0));
    assert_eq!(roads.crossings, 1);
    assert_eq!(
        legs,
        [
            (4.0, Some(0), None),
            (8.0, Some(1), None),
            (18.0, Some(2), Some(0)),
            (22.0, Some(3), None),
        ]
    );
}

/// A one-way ring of 40 m. From a place to one just behind it is nearly once
/// around, and the first and the last section are the same.
#[test]
fn a_ring_has_no_crossing() {
    let points = [(0.0, 0.0), (10.0, 0.0), (10.0, 10.0), (0.0, 10.0)];
    let paths = [
        (0, 1, true, false),
        (1, 2, true, false),
        (2, 3, true, false),
        (3, 0, true, false),
    ];
    let network = network(&points, &paths);
    let (roads, legs) = legs(&network, 10.0, (15.0, 8.0), (15.0, 2.0));
    assert_eq!(
        (roads.lanes.len(), roads.sections, roads.crossings),
        (1, 4, 0)
    );
    assert_eq!(
        legs,
        [
            (7.0, Some(1), None),
            (17.0, Some(2), None),
            (27.0, Some(3), None),
            (37.0, Some(0), None),
            (44.0, Some(1), None),
        ]
    );
}

/// Only narrow paths for both directions are aisles. One goes around a corner.
#[test]
fn narrow_paths_are_aisles() {
    let points = [(0.0, 0.0), (10.0, 0.0), (10.0, 10.0), (20.0, 10.0)];
    let paths = [(0, 1, false, true), (2, 1, false, true), (2, 3, true, true)];
    let mut roads = Roads::default();
    Streets::new(&network(&points, &paths), 5.0, &mut roads).unwrap();
    let aisles: Vec<_> = roads.lanes.iter().map(|it| (it.length, it.aisle)).collect();
    assert_eq!(
        aisles,
        [
            (20.0, Some((0, true))),
            (20.0, Some((0, false))),
            (10.0, None)
        ]
    );
    // The next floor goes on counting.
    Streets::new(&network(&points, &paths[..1]), 5.0, &mut roads).unwrap();
    let last = roads.lanes[4];
    assert_eq!((last.first, last.aisle), (12, Some((1, false))));
    assert_eq!((roads.aisles, roads.sections), (2, 14));
}

/// Two points at the same place, and a path of no length between them. It is a
/// crossing, which a vehicle passes although it drives no metre on that path.
#[test]
fn a_path_without_length_is_a_crossing() {
    let points = [(0.0, 0.0), (10.0, 0.0), (10.0, 0.0), (20.0, 0.0)];
    let paths = [
        (0, 1, true, false),
        (1, 2, false, true),
        (2, 3, false, false),
    ];
    let network = network(&points, &paths);
    let (roads, short) = legs(&network, 5.0, (0.0, 0.0), (20.0, 0.0));
    assert_eq!(roads.crossings, 1);
    assert_eq!(
        short,
        [
            (5.0, Some(0), None),
            (10.0, Some(1), None),
            (15.0, Some(2), Some(0)),
            (20.0, Some(3), None),
        ]
    );
    // Also who begins there passes it, as at any other crossing.
    let (_, short) = legs(&network, 5.0, (10.0, 0.0), (20.0, 0.0));
    assert_eq!(short, [(5.0, Some(2), Some(0)), (10.0, Some(3), None)]);
}

/// Floors on which random tests once lost a crossing.
#[test]
fn floors_that_failed_before_are_cut_well() {
    let points = [(17, 14), (17, 14), (0, 0), (0, 1)];
    let paths = [
        (3, 1, false, false),
        (2, 0, true, false),
        (1, 0, false, true),
    ];
    is_cut_well(&points, &paths, &[(4, 0), (0, 1)], 1).unwrap();
    let points = [(0, 0), (0, 0), (3, 12), (13, 11), (6, 1), (10, 0), (13, 11)];
    let paths = [
        (3, 2, false, true),
        (5, 1, false, false),
        (6, 3, false, false),
        (1, 6, true, false),
        (2, 4, false, false),
    ];
    is_cut_well(&points, &paths, &[(5, 1), (0, 0)], 1).unwrap();
}

/// Sections have enough room, no two lanes share one, and the legs of a way
/// follow each other from the beginning to the end.
fn is_cut_well(
    points: &[(u8, u8)],
    paths: &[(usize, usize, bool, bool)],
    places: &[(u8, u8)],
    room: u8,
) -> Result<(), TestCaseError> {
    let points: Vec<_> = points.iter().map(|&(x, y)| (x.into(), y.into())).collect();
    let network = network(&points, paths);
    if network.is_empty() {
        return Ok(());
    }
    let room = f64::from(room);
    let mut roads = Roads::default();
    let streets = Streets::new(&network, room, &mut roads).unwrap();
    let mut count = 0;
    for lane in &roads.lanes {
        prop_assert_eq!(lane.first, count);
        count += lane.sections;
        if lane.sections == 0 {
            // All of it lies in one crossing.
            prop_assert!(lane.crossings[0].is_some());
            prop_assert_eq!(lane.crossings[0], lane.crossings[1]);
            continue;
        }
        prop_assert!(lane.section > room - 1e-6 && lane.section < 2.0 * room);
        let end = lane.start + f64::from(lane.sections) * lane.section;
        prop_assert!(end < lane.length + 1e-6);
    }
    prop_assert_eq!(count, roads.sections);
    for from in places {
        for to in places {
            let [from, to] = [from, to].map(|&(x, y)| Point {
                x: x.into(),
                y: y.into(),
            });
            let way = streets.way(&network.from(from).unwrap(), to);
            let route = network.route(from, to);
            prop_assert_eq!(way.is_some(), route.is_some());
            let (Some(way), Some(route)) = (way, route) else {
                continue;
            };
            let sum: f64 = way.lanes.iter().map(|(_, on, off)| off - on).sum();
            let all = crate::geometry::length(&route);
            prop_assert!((way.before + sum + way.after - all).abs() < 1e-6);
            for (lane, on, off) in &way.lanes {
                let length = roads.lanes[*lane as usize].length;
                prop_assert!(*on >= 0.0 && on < off && *off < length + 1e-6);
            }
            let mut legs = Vec::new();
            roads.legs(&way, &mut legs);
            prop_assert_eq!(legs.is_empty(), way.lanes.is_empty());
            // Nobody gets onto another lane without its crossing.
            let lane_of = |leg: &Leg| {
                let all = roads.lanes.iter();
                let of = |it: &&Lane| {
                    leg.section
                        .is_some_and(|s| (it.first..it.first + it.sections).contains(&s))
                };
                all.clone().find(of)
            };
            for pair in legs.windows(2) {
                let (from, to) = (lane_of(&pair[0]), lane_of(&pair[1]));
                if let Some(to) = to
                    && from != Some(to)
                {
                    prop_assert_eq!(pair[1].crossing, to.crossings[0]);
                }
            }
            let mut before = 0.0;
            for (i, leg) in legs.iter().enumerate() {
                let is_last = i + 1 == legs.len();
                prop_assert!(leg.end > before || is_last, "{:?}", legs);
                prop_assert!(leg.section.is_some() || (is_last && leg.crossing.is_some()));
                before = leg.end;
            }
            prop_assert!(legs.is_empty() || before == 1.0);
        }
    }
    Ok(())
}

proptest! {
    /// On any floor.
    #[test]
    fn every_way_is_cut_well(
        points in prop::collection::vec((0u8..30, 0u8..30), 2..9),
        paths in prop::collection::vec((0usize..9, 0usize..9, any::<bool>(), any::<bool>()), 1..16),
        places in prop::collection::vec((0u8..30, 0u8..30), 2..5),
        room in 1u8..12,
    ) {
        is_cut_well(&points, &paths, &places, room)?;
    }
}
