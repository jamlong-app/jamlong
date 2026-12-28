//! The line that a link follows on the floor, and its length in metres.
//!
//! Only `+ - * /` and `sqrt`, which are exact to the last bit everywhere. The
//! renderer draws the same points (`docs/ARCHITECTURE.md` section 3).

use sim_schema::layout::{BlockLayout, ConnectionLayout, Line, Point};
use sim_schema::spec::Footprint;

/// Straight pieces in each stretch of a curve.
const CURVE_PIECES: u32 = 24;
/// Closer than this counts as the same place.
const SAME: f64 = 0.05;

/// The parts of a block that a link needs to know.
#[derive(Clone, Copy, Debug)]
pub struct Place {
    pub in_node: Point,
    pub out_node: Point,
    /// Its front edge.
    front: f64,
}

impl Place {
    #[must_use]
    pub fn new(layout: &BlockLayout, standard: Footprint) -> Self {
        let width = layout.width.unwrap_or(standard.width());
        let length = layout.length.unwrap_or(standard.length);
        let node = |own: Option<Point>, x: f64| {
            let offset = own.unwrap_or(Point { x, y: length / 2.0 });
            Point {
                x: layout.x + offset.x,
                y: layout.y + offset.y,
            }
        };
        Self {
            in_node: node(layout.in_node, 0.0),
            out_node: node(layout.out_node, width),
            front: layout.y + length,
        }
    }
}

/// The nodes of a subsystem stand below each other, one for each way in or out.
impl Place {
    /// The middle of the block.
    #[must_use]
    pub fn middle(layout: &BlockLayout, standard: Footprint) -> Point {
        Point {
            x: layout.x + layout.width.unwrap_or(standard.width()) / 2.0,
            y: layout.y + layout.length.unwrap_or(standard.length) / 2.0,
        }
    }

    /// `share` is how far to the front, from 0 to 1.
    #[must_use]
    pub fn with_nodes(self, layout: &BlockLayout, standard: Footprint, share: (f64, f64)) -> Self {
        let width = layout.width.unwrap_or(standard.width());
        let length = layout.length.unwrap_or(standard.length);
        let node = |x: f64, share: f64| Point {
            x: layout.x + x,
            y: layout.y + length * share,
        };
        Self {
            in_node: node(0.0, share.0),
            out_node: node(width, share.1),
            ..self
        }
    }
}

/// From the OUT node of one block to the IN node of the next.
#[must_use]
pub fn line(from: Place, to: Place, link: &ConnectionLayout) -> Vec<Point> {
    let mut stops = vec![from.out_node];
    stops.extend(&link.turns);
    stops.push(to.in_node);
    match link.line {
        // The way over the paths is measured before, in `expand.rs`.
        Line::Straight | Line::Paths => stops,
        Line::Grid if link.turns.is_empty() => around(from, to),
        Line::Grid => corners(&stops),
        Line::Curve => curve(&stops),
    }
}

#[must_use]
pub fn length(line: &[Point]) -> f64 {
    line.windows(2)
        .map(|pair| {
            let (x, y) = (pair[1].x - pair[0].x, pair[1].y - pair[0].y);
            (x * x + y * y).sqrt()
        })
        .sum()
}

/// Right angles between blocks. A link that goes back passes in front of both.
fn around(from: Place, to: Place) -> Vec<Point> {
    const MARGIN: f64 = 1.3;
    let (a, b) = (from.out_node, to.in_node);
    if b.x - a.x >= 1.0 {
        if (a.y - b.y).abs() < SAME {
            return vec![a, b];
        }
        let x = (a.x + b.x) / 2.0;
        return vec![a, Point { x, y: a.y }, Point { x, y: b.y }, b];
    }
    let y = if (a.y - b.y).abs() >= 6.0 {
        (a.y + b.y) / 2.0
    } else {
        from.front.max(to.front) + 3.0
    };
    let (right, left) = (a.x + MARGIN, b.x - MARGIN);
    vec![
        a,
        Point { x: right, y: a.y },
        Point { x: right, y },
        Point { x: left, y },
        Point { x: left, y: b.y },
        b,
    ]
}

/// Right angles through turning points: across first, and down first at the end.
fn corners(stops: &[Point]) -> Vec<Point> {
    let same = |p: Point, q: Point| (p.x - q.x).abs() < SAME && (p.y - q.y).abs() < SAME;
    let mut line = vec![stops[0]];
    for (i, pair) in stops.windows(2).enumerate() {
        let (p, q) = (pair[0], pair[1]);
        let corner = if i + 2 == stops.len() {
            Point { x: p.x, y: q.y }
        } else {
            Point { x: q.x, y: p.y }
        };
        if !same(corner, p) && !same(corner, q) {
            line.push(corner);
        }
        line.push(q);
    }
    line
}

/// Smooth through every stop (cubic Hermite), level at both ends.
fn curve(stops: &[Point]) -> Vec<Point> {
    let level = |p: Point, q: Point| Point {
        x: 1.5 * (q.x - p.x).abs().max(2.0),
        y: 0.0,
    };
    let last = stops.len() - 1;
    let direction = |i: usize| {
        if i == 0 {
            level(stops[0], stops[1])
        } else if i == last {
            level(stops[last - 1], stops[last])
        } else {
            Point {
                x: (stops[i + 1].x - stops[i - 1].x) / 2.0,
                y: (stops[i + 1].y - stops[i - 1].y) / 2.0,
            }
        }
    };
    let mut line = vec![stops[0]];
    for i in 0..last {
        let (p, q, start, end) = (stops[i], stops[i + 1], direction(i), direction(i + 1));
        for piece in 1..=CURVE_PIECES {
            let t = f64::from(piece) / f64::from(CURVE_PIECES);
            let u = 1.0 - t;
            let weights = [
                (1.0 + 2.0 * t) * u * u,
                t * u * u,
                t * t * (3.0 - 2.0 * t),
                -t * t * u,
            ];
            let mix = |p: f64, start: f64, q: f64, end: f64| {
                weights[0] * p + weights[1] * start + weights[2] * q + weights[3] * end
            };
            line.push(Point {
                x: mix(p.x, start.x, q.x, end.x),
                y: mix(p.y, start.y, q.y, end.y),
            });
        }
    }
    line
}

#[cfg(test)]
mod tests {
    use super::*;

    const STANDARD: Footprint = Footprint {
        incoming: 0.0,
        model: 4.0,
        outgoing: 0.0,
        length: 2.0,
    };

    fn place(x: f64, y: f64) -> Place {
        let layout = BlockLayout {
            x,
            y,
            width: None,
            length: None,
            height: None,
            in_node: None,
            out_node: None,
            color: None,
            look: None,
            draw_waiting: None,
            draw_finished: None,
            show_notes: false,
            locked: false,
        };
        Place::new(&layout, STANDARD)
    }

    fn link(line: Line, turns: &[(f64, f64)]) -> ConnectionLayout {
        ConnectionLayout {
            line,
            turns: turns.iter().map(|&(x, y)| Point { x, y }).collect(),
            ..ConnectionLayout::default()
        }
    }

    fn measure(from: Place, to: Place, link: &ConnectionLayout) -> f64 {
        length(&line(from, to, link))
    }

    #[test]
    fn straight_links_run_between_the_nodes() {
        // From (4, 1) to (7, 5): a 3-4-5 triangle.
        assert_eq!(
            measure(place(0.0, 0.0), place(7.0, 4.0), &link(Line::Straight, &[])),
            5.0
        );
        let detour = link(Line::Straight, &[(4.0, 5.0)]);
        assert_eq!(measure(place(0.0, 0.0), place(7.0, 4.0), &detour), 7.0);
    }

    #[test]
    fn right_angles_measure_across_and_down() {
        let (a, b) = (place(0.0, 0.0), place(7.0, 4.0));
        assert_eq!(measure(a, b, &link(Line::Grid, &[])), 7.0);
        assert_eq!(measure(a, b, &link(Line::Grid, &[(5.0, 3.0)])), 7.0);
        for pair in line(a, b, &link(Line::Grid, &[(5.0, 3.0)])).windows(2) {
            assert!(pair[0].x == pair[1].x || pair[0].y == pair[1].y);
        }
        // Back to a block at the left: out, down, back, up and in.
        let back = measure(b, a, &link(Line::Grid, &[]));
        assert!(back > 11.0 + 2.0 * 1.3, "{back}");
    }

    #[test]
    fn curves_pass_their_turning_points() {
        let (a, b) = (place(0.0, 0.0), place(20.0, 4.0));
        let bent = link(Line::Curve, &[(10.0, 12.0)]);
        let points = line(a, b, &bent);
        assert_eq!(points.len(), 1 + 2 * CURVE_PIECES as usize);
        assert!(points.contains(&Point { x: 10.0, y: 12.0 }));
        assert!(length(&points) > measure(a, b, &link(Line::Curve, &[])));
        // Level: a curve between nodes at one height is a straight line.
        let flat = measure(a, place(20.0, 0.0), &link(Line::Curve, &[]));
        assert!((flat - 16.0).abs() < 1e-9, "{flat}");
    }

    /// `packages/renderer` draws the same lines, and tests the same fixture.
    #[test]
    fn lengths_match_the_shared_fixture() {
        #[derive(serde::Deserialize)]
        struct Case {
            from: (f64, f64),
            to: (f64, f64),
            layout: ConnectionLayout,
            length: f64,
        }
        #[derive(serde::Deserialize)]
        struct Fixture {
            cases: Vec<Case>,
        }
        let text = include_str!("../fixtures/lines.json");
        let fixture: Fixture = serde_json::from_str(text).unwrap();
        for (i, case) in fixture.cases.iter().enumerate() {
            let from = place(case.from.0, case.from.1);
            let to = place(case.to.0, case.to.1);
            assert_eq!(measure(from, to, &case.layout), case.length, "case {i}");
        }
    }
}
