//! Puts the inside of each subsystem in the place of its copies, so the rest of
//! the compiler and the engine only know plain blocks.
//!
//! The block `packing` in the copy `table1` becomes `table1/packing`. Each copy
//! has its own random numbers, because those belong to the ID.

use crate::fleet::{self, Plan};
use crate::geometry::{self, Place};
use crate::roads::Streets;
use crate::route::Network;
use serde_json::Value;
use sim_core::engine::grouped;
use sim_core::program::Roads;
use sim_schema::diagnostics::Diagnostic;
use sim_schema::layout::{BlockLayout, ConnectionLayout, FloorPlan, LayoutDocument, Line, Point};
use sim_schema::model::{
    Block, Connection, Distance, Id, Logic, LogicStep, ModelDocument, Settings, Subsystem,
    SubsystemCopy, Way,
};
use sim_schema::spec::{SettingKind, spec_of};
use sim_schema::units::{Quantity, Unit};
use std::collections::BTreeMap;

/// Copies inside copies multiply quickly. The studio allows fewer.
pub const MOST_BLOCKS: usize = 100_000;

pub fn too_large(most: usize) -> String {
    let most = grouped(most as u64);
    format!("This model has more than {most} objects, the most there can be")
}

/// The same model without subsystems.
pub struct Expanded {
    pub model: ModelDocument,
    pub layout: LayoutDocument,
    pub diagnostics: Vec<Diagnostic>,
    /// For each Fleet, where its vehicles stop.
    pub fleets: BTreeMap<Id, Plan>,
    /// The paths on which vehicles keep apart, of all floors.
    pub roads: Roads,
    /// Then the rest of the objects is missing.
    pub is_too_large: bool,
}

pub fn expand(model: &ModelDocument, layout: &LayoutDocument, most: usize) -> Expanded {
    let mut all = Expander {
        model,
        layout,
        out: Expanded {
            model: ModelDocument {
                blocks: BTreeMap::new(),
                connections: BTreeMap::new(),
                subsystems: BTreeMap::new(),
                ..model.clone()
            },
            layout: LayoutDocument {
                blocks: BTreeMap::new(),
                connections: BTreeMap::new(),
                subsystems: BTreeMap::new(),
                floor: FloorPlan::default(),
                ..layout.clone()
            },
            diagnostics: Vec::new(),
            fleets: BTreeMap::new(),
            roads: Roads::default(),
            is_too_large: false,
        },
        inside: Vec::new(),
        count: 0,
        most,
    };
    let floor = Floor {
        blocks: &model.blocks,
        connections: &model.connections,
        places: &layout.blocks,
        lines: &layout.connections,
        network: Network::new(&layout.floor),
    };
    all.floor(&floor, "", "", &BTreeMap::new());
    all.out
}

/// A setting of a block on one floor: its ID and the field.
type Setting = (Id, String);

/// The model itself, or the inside of a subsystem.
struct Floor<'a> {
    blocks: &'a BTreeMap<Id, Block>,
    connections: &'a BTreeMap<Id, Connection>,
    places: &'a BTreeMap<Id, BlockLayout>,
    lines: &'a BTreeMap<Id, ConnectionLayout>,
    network: Network,
}

struct Expander<'a> {
    model: &'a ModelDocument,
    layout: &'a LayoutDocument,
    out: Expanded,
    /// The subsystems that we are in, from outside to inside.
    inside: Vec<&'a str>,
    /// How many blocks and copies there are so far, and how many there may be.
    count: usize,
    most: usize,
}

impl<'a> Expander<'a> {
    fn error(&mut self, element: &str, setting: Option<&str>, message: impl Into<String>) {
        let problem = Diagnostic::error(Some(element), setting, message.into());
        self.out.diagnostics.push(problem);
    }

    /// `prefix` is empty, or the copy and a slash. `given` has values from
    /// outside, whose references are already complete.
    fn floor(
        &mut self,
        floor: &Floor<'a>,
        name: &str,
        prefix: &str,
        given: &BTreeMap<Setting, Value>,
    ) {
        for (id, block) in floor.blocks {
            let full = format!("{prefix}{id}");
            if id.contains('/') {
                self.error(&full, None, "An ID cannot contain a slash");
                continue;
            }
            // Copies count too, because empty ones inside others also multiply.
            self.count += 1;
            self.out.is_too_large |= self.count > self.most;
            if self.out.is_too_large {
                return;
            }
            let is_way = matches!(block.settings, Settings::WayIn(_) | Settings::WayOut(_));
            if is_way && prefix.is_empty() {
                let message = format!("{} only works inside a subsystem", block.name);
                self.error(&full, None, message);
            }
            let settings = match &block.settings {
                // Off, it is one door that everybody walks through.
                Settings::Subsystem(_) if block.off => Settings::WayIn(Way::default()),
                Settings::Subsystem(copy) => {
                    self.copy((id, block), copy, prefix, given);
                    continue;
                }
                settings => match self.settings(id, settings, prefix, given) {
                    Ok(settings) => settings,
                    Err(problem) => {
                        self.error(&full, None, problem);
                        continue;
                    }
                },
            };
            if let Some(place) = floor.places.get(id) {
                (self.out.layout.blocks).insert(full.clone(), place.clone());
            }
            let mut block = Block {
                settings,
                logic: block.logic.as_ref().map(|it| inside(it, prefix)),
                ..block.clone()
            };
            if is_way {
                // Messages about a door are for the floor outside.
                block.name = format!("{name} ({})", block.name);
            }
            self.out.model.blocks.insert(full, block);
        }
        // Links that a Fleet serves, and where they begin and end.
        let mut rides: BTreeMap<&str, Vec<fleet::Trip>> = BTreeMap::new();
        for (id, connection) in floor.connections {
            let ends = self.connection(floor, id, connection, prefix);
            if let (Some(fleet), Some((from, to))) = (&connection.moved_by, ends) {
                let link = format!("{prefix}{id}");
                let line = floor.lines.get(id).map_or(Line::default(), |it| it.line);
                let is_on_paths = line == Line::Paths;
                let trip = fleet::Trip {
                    link,
                    from,
                    to,
                    is_on_paths,
                };
                rides.entry(fleet).or_default().push(trip);
            }
        }
        // With the values from outside.
        let fleets: Vec<_> = (floor.blocks.iter())
            .filter_map(|(id, block)| {
                let full = format!("{prefix}{id}");
                let Settings::Fleet(fleet) = &self.out.model.blocks.get(&full)?.settings else {
                    return None;
                };
                Some((id, block, full, fleet.clone()))
            })
            .collect();
        // They share the paths, so the largest one says how long a section is.
        let rooms = fleets.iter().filter(|(_, block, ..)| !block.off);
        let room = (rooms.filter_map(|(.., fleet)| fleet::room(fleet))).fold(0.0, f64::max);
        let streets = (room > 0.0).then(|| Streets::new(&floor.network, room, &mut self.out.roads));
        if let Some(None) = streets {
            for (_, _, full, fleet) in &fleets {
                if fleet::room(fleet).is_some() {
                    let message = "The paths are too long for so little room for each vehicle";
                    self.error(full, Some("room"), message);
                }
            }
        }
        let streets = streets.flatten();
        for (id, block, full, fleet) in &fleets {
            if let Some(place) = floor.places.get(*id) {
                let home = Place::middle(place, spec_of(&block.settings).footprint);
                let trips = rides.remove(id.as_str()).unwrap_or_default();
                let full = full.clone();
                match Plan::new(fleet, &floor.network, streets.as_ref(), home, &trips) {
                    Ok(plan) => {
                        self.out.fleets.insert(full, plan);
                    }
                    Err((setting, problem)) => self.error(&full, Some(setting), problem),
                }
            }
        }
    }

    /// The inside of one copy.
    fn copy(
        &mut self,
        (id, block): (&str, &Block),
        SubsystemCopy { of, values }: &'a SubsystemCopy,
        prefix: &str,
        given: &BTreeMap<Setting, Value>,
    ) {
        let (model, name) = (self.model, block.name.as_str());
        let full = &format!("{prefix}{id}");
        let of = of.as_deref();
        let Some((of, subsystem)) = of.and_then(|of| Some((of, model.subsystems.get(of)?))) else {
            return self.error(full, Some("of"), "Choose which subsystem this is");
        };
        if self.inside.contains(&of) {
            let message = format!("{} contains itself, so it would never end", subsystem.name);
            return self.error(full, Some("of"), message);
        }
        let mut inner = BTreeMap::new();
        for (shown, setting) in &subsystem.settings {
            let value = match given.get(&(id.to_owned(), shown.clone())) {
                Some(value) => value.clone(),
                None => match values.get(shown) {
                    Some(value) => complete(value, self.kind_of(subsystem, shown, 0), prefix),
                    None => continue,
                },
            };
            inner.insert((setting.block.clone(), setting.key.clone()), value);
        }
        static NOTHING: BTreeMap<Id, BlockLayout> = BTreeMap::new();
        static NO_LINES: BTreeMap<Id, ConnectionLayout> = BTreeMap::new();
        let layout = self.layout.subsystems.get(of);
        let floor = Floor {
            blocks: &subsystem.blocks,
            connections: &subsystem.connections,
            places: layout.map_or(&NOTHING, |it| &it.blocks),
            lines: layout.map_or(&NO_LINES, |it| &it.connections),
            network: layout.map(|it| Network::new(&it.floor)).unwrap_or_default(),
        };
        self.inside.push(of);
        self.floor(&floor, name, &format!("{full}/"), &inner);
        self.inside.pop();
    }

    /// What a shown setting is, also through several subsystems.
    fn kind_of(&self, subsystem: &Subsystem, shown: &str, depth: usize) -> Option<SettingKind> {
        let shown = subsystem.settings.get(shown)?;
        let block = subsystem.blocks.get(&shown.block)?;
        if let Settings::Subsystem(copy) = &block.settings {
            let next = self.model.subsystems.get(copy.of.as_ref()?)?;
            let is_deep = depth > self.model.subsystems.len();
            return if is_deep {
                None
            } else {
                self.kind_of(next, &shown.key, depth + 1)
            };
        }
        let spec = spec_of(&block.settings);
        let setting = spec.settings.into_iter().find(|s| s.key == shown.key)?;
        Some(setting.kind)
    }

    /// The settings of a block with complete references and values from outside.
    fn settings(
        &self,
        id: &str,
        settings: &Settings,
        prefix: &str,
        given: &BTreeMap<Setting, Value>,
    ) -> Result<Settings, String> {
        if prefix.is_empty() {
            return Ok(settings.clone());
        }
        let Ok(Value::Object(mut fields)) = serde_json::to_value(settings) else {
            unreachable!("settings are an object")
        };
        for setting in spec_of(settings).settings {
            let own = given.get(&(id.to_owned(), setting.key.to_owned()));
            if let Some(value) = own {
                fields.insert(setting.key.to_owned(), value.clone());
            } else if let Some(value) = fields.get_mut(setting.key) {
                *value = complete(value, Some(setting.kind), prefix);
            }
        }
        serde_json::from_value(Value::Object(fields))
            .map_err(|e| format!("A value from outside does not fit: {e}"))
    }

    /// Gives the places on the floor where it begins and ends, if it has any.
    fn connection(
        &mut self,
        floor: &Floor,
        id: &str,
        link: &Connection,
        prefix: &str,
    ) -> Option<(Point, Point)> {
        let full = format!("{prefix}{id}");
        let from = self.end(
            floor,
            &full,
            &link.from,
            link.from_way.as_deref(),
            true,
            prefix,
        );
        let to = self.end(
            floor,
            &full,
            &link.to,
            link.to_way.as_deref(),
            false,
            prefix,
        );
        let ((from, out_at), (to, in_at)) = (from?, to?);
        let ends = Self::places(floor, link, (in_at, out_at));
        let mut link = Connection {
            from,
            to,
            from_way: None,
            to_way: None,
            moved_by: link.moved_by.as_ref().map(|it| format!("{prefix}{it}")),
            ..link.clone()
        };
        let line = floor.lines.get(id).cloned().unwrap_or_default();
        // Around a subsystem, places are on different floors. And only here are
        // the paths of this floor known.
        if link.distance == Distance::Drawn
            && (out_at.is_some() || in_at.is_some() || line.line == Line::Paths)
        {
            match ends.map_or(Ok(None), |ends| Self::measure(floor, &line, ends)) {
                Ok(Some(length)) => {
                    link.distance = Distance::Typed {
                        length: Quantity::new(length, Unit::Metre),
                    };
                }
                // A missing place is reported later.
                Ok(None) => {}
                Err(problem) => self.error(&full, Some("line"), problem),
            }
        }
        self.out.layout.connections.insert(full.clone(), line);
        self.out.model.connections.insert(full, link);
        ends.map(|(from, to)| (from.out_node, to.in_node))
    }

    /// Where the objects at both ends of a link stand, if they have a place.
    fn places(
        floor: &Floor,
        link: &Connection,
        (in_at, out_at): (Option<f64>, Option<f64>),
    ) -> Option<(Place, Place)> {
        let place = |block: &str, share: Option<f64>| {
            let layout = floor.places.get(block)?;
            let footprint = spec_of(&floor.blocks.get(block)?.settings).footprint;
            let place = Place::new(layout, footprint);
            Some(share.map_or(place, |at| place.with_nodes(layout, footprint, (at, at))))
        };
        Some((place(&link.from, out_at)?, place(&link.to, in_at)?))
    }

    fn measure(
        floor: &Floor,
        line: &ConnectionLayout,
        (from, to): (Place, Place),
    ) -> Result<Option<f64>, &'static str> {
        let points = if line.line != Line::Paths {
            geometry::line(from, to, line)
        } else if floor.network.is_empty() {
            return Err("This link follows the paths, but there are none on this floor");
        } else {
            (floor.network.route(from.out_node, to.in_node))
                .ok_or("The paths do not lead from one end of this link to the other")?
        };
        Ok(Some(geometry::length(&points)))
    }

    /// The plain block at an end of a link, and for a subsystem how far to the
    /// front its door is.
    fn end(
        &mut self,
        floor: &Floor,
        link: &str,
        block: &str,
        way: Option<&str>,
        leaves: bool,
        prefix: &str,
    ) -> Option<(String, Option<f64>)> {
        let full = format!("{prefix}{block}");
        let setting = if leaves { "from" } else { "to" };
        let Some(found) = floor.blocks.get(block) else {
            // The compiler says what is missing.
            return Some((full, None));
        };
        // Inside, a Way in has no entrance; the compiler sees them after this.
        let spec = spec_of(&found.settings);
        if !(if leaves { spec.has_out } else { spec.has_in }) {
            let direction = if leaves { "start at" } else { "end at" };
            self.error(
                link,
                Some(setting),
                format!("A link cannot {direction} a {}", spec.name),
            );
            return None;
        }
        let Settings::Subsystem(copy) = &found.settings else {
            return Some((full, None));
        };
        if found.off {
            return Some((full, Some(0.5)));
        }
        // Without one, the copy itself has the problem.
        let subsystem = copy
            .of
            .as_ref()
            .and_then(|of| self.model.subsystems.get(of))?;
        let ways = ways(
            copy.of.as_deref().unwrap_or(""),
            subsystem,
            self.layout,
            leaves,
        );
        let at = way.map_or(Some(0), |way| ways.iter().position(|it| it == way));
        let Some((at, way)) = at.and_then(|at| Some((at, ways.get(at)?))) else {
            let what = if leaves { "way out of" } else { "way into" };
            let message = format!("There is no {what} {} here. Link it again", found.name);
            self.error(link, Some(setting), message);
            return None;
        };
        let share = (at + 1) as f64 / (ways.len() + 1) as f64;
        Some((format!("{full}/{way}"), Some(share)))
    }
}

/// The doors on one side, from the back to the front of the floor inside.
fn ways(of: &str, subsystem: &Subsystem, layout: &LayoutDocument, out: bool) -> Vec<Id> {
    let places = layout.subsystems.get(of).map(|it| &it.blocks);
    let at = |id: &Id| places.and_then(|it| it.get(id)).map_or(0.0, |it| it.y);
    let mut found: Vec<_> = (subsystem.blocks.iter())
        .filter(|(_, block)| match block.settings {
            Settings::WayIn(_) => !out,
            Settings::WayOut(_) => out,
            _ => false,
        })
        .map(|(id, _)| (at(id), id.clone()))
        .collect();
    found.sort_by(|a, b| a.0.total_cmp(&b.0).then_with(|| a.1.cmp(&b.1)));
    found.into_iter().map(|(_, id)| id).collect()
}

/// A name of another block on the same floor becomes its full ID.
fn complete(value: &Value, kind: Option<SettingKind>, prefix: &str) -> Value {
    match (value, kind) {
        // Schedules and tables belong to the whole model.
        (Value::String(id), Some(SettingKind::Reference { kinds, .. }))
            if !kinds
                .iter()
                .any(|it| matches!(*it, "schedule" | "arrivalRate" | "table")) =>
        {
            format!("{prefix}{id}").into()
        }
        _ => value.clone(),
    }
}

/// Logic with the full IDs of the pools that it uses.
fn inside(logic: &Logic, prefix: &str) -> Logic {
    fn complete(steps: &mut [LogicStep], prefix: &str) {
        for step in steps {
            match step {
                LogicStep::If { yes, no, .. } => {
                    complete(yes, prefix);
                    complete(no, prefix);
                }
                LogicStep::Seize { pool: Some(id), .. } | LogicStep::Release { pool: Some(id) } => {
                    *id = format!("{prefix}{id}");
                }
                _ => {}
            }
        }
    }
    let mut logic = logic.clone();
    if let Logic::Steps(hooks) = &mut logic {
        for steps in hooks.values_mut() {
            complete(steps, prefix);
        }
    }
    logic
}

/// Whether there is anything to put in place.
pub fn is_plain(model: &ModelDocument, layout: &LayoutDocument) -> bool {
    // The paths of a floor are known here only. Vehicles need them too.
    let uses_paths = (layout.connections.values()).any(|it| it.line == Line::Paths);
    !uses_paths && {
        let is_part = |b: &Block| {
            matches!(
                b.settings,
                Settings::Subsystem(_)
                    | Settings::WayIn(_)
                    | Settings::WayOut(_)
                    | Settings::Fleet(_)
            )
        };
        !model.blocks.values().any(is_part)
    }
}
