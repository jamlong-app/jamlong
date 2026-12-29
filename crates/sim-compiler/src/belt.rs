//! Conveyors: how many entities have room on a link, and how fast they move up.

use crate::{At, Compiler};
use sim_core::program::Belt;
use sim_core::time::SimTime;
use sim_schema::diagnostics::Diagnostic;
use sim_schema::model::{Connection, WhenBlocked};
use sim_schema::units::Dimension;

impl Compiler<'_> {
    /// The conveyor of a link, and how long the way takes on it: an entity gets
    /// on with all of its room, so its front has less than `length` to go.
    pub(crate) fn belt(
        &mut self,
        id: &str,
        connection: &Connection,
        length: f64,
        speed: f64,
    ) -> Option<(Belt, SimTime)> {
        let belt = connection.belt.as_ref()?;
        let at = At {
            element: id,
            setting: "room",
        };
        let room = self.quantity(id, "room", belt.room, Dimension::Length);
        let pitch = SimTime::from_seconds(room / speed).filter(|&it| it > SimTime(0));
        let Some(pitch) = pitch.filter(|_| room > 0.0) else {
            self.error(at, "Each entity needs some room on a conveyor");
            return None;
        };
        // The length comes from a drawing, so 8 m may be a little less.
        let places = (length / room * (1.0 + 1e-9)).floor();
        if places < 1.0 {
            let message = "This conveyor is shorter than the room of one entity";
            (self.diagnostics).push(Diagnostic {
                setting: Some("room".to_owned()),
                ..Diagnostic::warning(id, message.to_owned())
            });
        }
        let travel = SimTime::from_seconds((length - room).max(0.0) / speed)?;
        let belt = Belt {
            pitch,
            // A cast keeps to the range of the integer.
            places: places.max(1.0) as u32,
            closes_up: belt.when_blocked == WhenBlocked::CloseUp,
        };
        Some((belt, travel))
    }
}
