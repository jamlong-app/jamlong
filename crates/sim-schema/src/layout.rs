//! `layout.json`: where things are on the floor and what they look like.
//!
//! Places are in metres: `x` to the right, `y` to the front. Only the length of
//! links reaches the engine, and the paths that some of them follow; looks never
//! do.

use crate::model::{Id, SCHEMA_VERSION};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

/// The contents of `layout.json`.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LayoutDocument {
    /// Same number as in `model.json`.
    pub schema_version: u32,
    #[serde(default)]
    pub blocks: BTreeMap<Id, BlockLayout>,
    #[serde(default)]
    pub connections: BTreeMap<Id, ConnectionLayout>,
    /// The inside of each subsystem, on a floor of its own.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub subsystems: BTreeMap<Id, SubsystemLayout>,
    /// What is drawn on the floor itself.
    #[serde(default, skip_serializing_if = "FloorPlan::is_empty")]
    pub floor: FloorPlan,
    /// Where the states of all types stand in their diagrams, in pixels. A state
    /// with others inside is drawn around them, and has no place of its own.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub states: BTreeMap<Id, Point>,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(default, deny_unknown_fields)]
pub struct SubsystemLayout {
    pub blocks: BTreeMap<Id, BlockLayout>,
    pub connections: BTreeMap<Id, ConnectionLayout>,
    #[serde(skip_serializing_if = "FloorPlan::is_empty")]
    pub floor: FloorPlan,
}

impl Default for LayoutDocument {
    fn default() -> Self {
        Self {
            schema_version: SCHEMA_VERSION,
            blocks: BTreeMap::new(),
            connections: BTreeMap::new(),
            subsystems: BTreeMap::new(),
            floor: FloorPlan::default(),
            states: BTreeMap::new(),
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Point {
    pub x: f64,
    pub y: f64,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BlockLayout {
    /// The back left corner of the block.
    pub x: f64,
    pub y: f64,
    /// Left to right. Absent means the standard size of its kind.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub width: Option<f64>,
    /// Front to back.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub length: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub height: Option<f64>,
    /// Where entities enter, from the back left corner. Absent means the middle
    /// of the left edge.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub in_node: Option<Point>,
    /// Where entities leave. Absent means the middle of the right edge.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub out_node: Option<Point>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
    /// What it looks like instead of its standard tile.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub look: Option<Look>,
    /// How many waiting and finished entities to draw. Absent means all that fit.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub draw_waiting: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub draw_finished: Option<u32>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub show_notes: bool,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub locked: bool,
}

/// A model or a picture in place of the standard tile.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(tag = "from", rename_all = "camelCase", deny_unknown_fields)]
pub enum Look {
    /// One of the models that come with Jamlong, such as `rack`.
    Supplied {
        name: String,
        /// Degrees clockwise, in steps of 90.
        #[serde(default, skip_serializing_if = "is_zero")]
        turn: u32,
    },
    /// The name of a file in `assets/`: a `.glb` model, or a picture.
    File {
        file: String,
        #[serde(default, skip_serializing_if = "is_zero")]
        turn: u32,
    },
}

#[allow(clippy::trivially_copy_pass_by_ref, reason = "serde asks for it")]
fn is_zero(turn: &u32) -> bool {
    *turn == 0
}

/// How a link runs between its nodes and turning points.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub enum Line {
    #[default]
    Straight,
    /// Right angles.
    Grid,
    Curve,
    /// The shortest way over the paths of the floor. Turning points do not count.
    Paths,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", default, deny_unknown_fields)]
pub struct ConnectionLayout {
    pub line: Line,
    /// Places on the floor where the link bends, in order.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub turns: Vec<Point>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
    /// In metres. Absent draws a thin line.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub lane_width: Option<f64>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub show_notes: bool,
}

/// Paths, areas and measurements on one floor.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(default, deny_unknown_fields)]
pub struct FloorPlan {
    /// Where paths begin, end and meet.
    #[serde(skip_serializing_if = "BTreeMap::is_empty")]
    pub points: BTreeMap<Id, PathPoint>,
    #[serde(skip_serializing_if = "BTreeMap::is_empty")]
    pub paths: BTreeMap<Id, Path>,
    #[serde(skip_serializing_if = "BTreeMap::is_empty")]
    pub areas: BTreeMap<Id, Area>,
    #[serde(skip_serializing_if = "BTreeMap::is_empty")]
    pub measures: BTreeMap<Id, MeasuredLine>,
    /// A drawing of the building, below everything else.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub picture: Option<FloorPicture>,
}

impl FloorPlan {
    #[must_use]
    pub fn is_empty(&self) -> bool {
        *self == Self::default()
    }
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct PathPoint {
    pub x: f64,
    pub y: f64,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub name: String,
}

/// A straight way between two points, such as an aisle.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Path {
    /// The ID of a point.
    pub from: Id,
    pub to: Id,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub name: String,
    /// Only in the direction from `from` to `to`.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub one_way: bool,
    /// Vehicles that keep apart cannot pass each other here, so they take turns
    /// if they come from both sides.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub narrow: bool,
    /// In metres. Absent means 2. It only changes the drawing.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub width: Option<f64>,
}

/// A marked part of the floor. It never changes a result.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Area {
    pub name: String,
    /// The back left corner.
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub length: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
}

/// A line that shows how long it is.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct MeasuredLine {
    pub from: Point,
    pub to: Point,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct FloorPicture {
    /// The name of a file in `assets/`.
    pub file: String,
    /// The back left corner.
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub length: f64,
    /// From 0, which cannot be seen, to 1.
    #[serde(default = "half")]
    pub strength: f64,
}

fn half() -> f64 {
    0.5
}
