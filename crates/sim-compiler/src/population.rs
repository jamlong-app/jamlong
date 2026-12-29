//! Populations of agents.

use crate::{Compiler, grouped};
use sim_core::program::{self, Kind, Sampler};
use sim_schema::diagnostics::Diagnostic;
use sim_schema::model::{Around, Contacts, Moves, Placed, Population, Space, Turns};
use sim_schema::units::Dimension;

const MOST_AGENTS: u32 = 1_000_000;
/// Above this it brings a warning.
const MANY_AGENTS: u32 = 100_000;
const MOST_CELLS: u32 = 4_000_000;
/// Of all agents together.
const MOST_LINKS: u32 = 10_000_000;

impl Compiler<'_> {
    pub(crate) fn population(&mut self, id: &str, people: &Population) -> Kind {
        let of = match &people.entity_type {
            Some(of) => self.entity_type(id, of),
            None => {
                self.wrong(id, "entityType", "Choose the type of its agents");
                None
            }
        };
        let count = people.count;
        self.at_least_one(id, "count", count);
        if count > MOST_AGENTS {
            let most = grouped(MOST_AGENTS.into());
            self.wrong(id, "count", format!("There can be at most {most} agents"));
        } else if count > MANY_AGENTS {
            let name = &self.model.blocks[id].name;
            let count = grouped(count.into());
            let message = format!("{name} has {count} agents, which can be slow");
            let mut warning = Diagnostic::warning(id, message);
            warning.setting = Some("count".into());
            self.diagnostics.push(warning);
        }
        let every = people.every.as_ref().map(|it| {
            let every = self.alone(id, "every", it, Dimension::Time);
            if every == Sampler::Constant(0.0) {
                self.wrong(id, "every", "This time must be more than 0");
            }
            every
        });
        let wander = (people.moves == Moves::Wander).then(|| match &people.rest {
            Some(rest) => self.sampler(id, "rest", rest),
            None => Sampler::Constant(0.0),
        });
        Kind::Population(program::Population {
            of: of.unwrap_or(0),
            count,
            others: self.others(id, people),
            space: self.space(id, people),
            contacts: self.contacts(id, people),
            speed: self.above_zero(id, "speed", people.speed, Dimension::Speed),
            wander,
            every,
            shuffled: people.turns == Turns::Shuffled,
        })
    }

    /// Those that begin in another state.
    fn others(&mut self, id: &str, people: &Population) -> Option<(u32, u32)> {
        let others = people.others?;
        self.at_least_one(id, "others", others);
        if others > people.count {
            let count = grouped(people.count.into());
            self.wrong(id, "others", format!("There are only {count} agents"));
        }
        let state = people.other_state.as_deref();
        let at = self.state(id, "otherState", state);
        let of = people.entity_type.as_deref();
        let own = of.and_then(|it| self.model.entity_types.get(it));
        let exists = |it: &str| {
            let mut types = self.model.entity_types.values();
            types.any(|entity_type| entity_type.states.contains_key(it))
        };
        if let (Some(state), Some(own)) = (state, own)
            && !own.states.contains_key(state)
            && exists(state)
        {
            let message = format!("This is not a state of {}", own.name);
            self.wrong(id, "otherState", message);
        }
        Some((others, at))
    }

    fn space(&mut self, id: &str, people: &Population) -> program::Space {
        if people.space == Space::Area {
            return program::Space::Area {
                width: self.above_zero(id, "width", people.width, Dimension::Length),
                length: self.above_zero(id, "length", people.length, Dimension::Length),
                placed: match people.placed {
                    Placed::Random => program::Placed::Random,
                    Placed::Evenly => program::Placed::Evenly,
                    Placed::Circle => program::Placed::Circle,
                },
            };
        }
        let Population { columns, rows, .. } = *people;
        self.at_least_one(id, "columns", columns);
        self.at_least_one(id, "rows", rows);
        let cells = columns.saturating_mul(rows);
        if cells > MOST_CELLS {
            let most = grouped(MOST_CELLS.into());
            self.wrong(id, "columns", format!("A grid has at most {most} cells"));
        } else if people.count > cells && cells > 0 {
            let message = format!(
                "Each cell has room for one, so only {} fit into this grid",
                grouped(cells.into())
            );
            self.wrong(id, "count", message);
        }
        program::Space::Grid {
            columns,
            rows,
            cell: self.above_zero(id, "cell", people.cell, Dimension::Length),
        }
    }

    fn contacts(&mut self, id: &str, people: &Population) -> program::Contacts {
        let links = people.links;
        match people.contacts {
            Contacts::Near => {
                return program::Contacts::Near {
                    reach: match people.space {
                        Space::Area => {
                            self.above_zero(id, "reach", people.reach, Dimension::Length)
                        }
                        Space::Grid => 0.0,
                    },
                    corners: people.around == Around::Eight,
                };
            }
            Contacts::Everyone => return program::Contacts::Everyone,
            _ => {}
        }
        self.at_least_one(id, "links", links);
        if links >= people.count {
            let others = people.count.saturating_sub(1);
            let message = match others {
                0 => "One agent alone has nobody to know".into(),
                1 => "There is only 1 other agent".into(),
                _ => format!("There are only {} other agents", grouped(others.into())),
            };
            self.wrong(id, "links", message);
        } else if links.saturating_mul(people.count) > MOST_LINKS {
            let most = grouped((MOST_LINKS / people.count).into());
            let message = format!("With so many agents, each can have at most {most}");
            self.wrong(id, "links", message);
        }
        let is_circle = matches!(people.contacts, Contacts::Ring | Contacts::SmallWorld);
        if is_circle && links % 2 == 1 {
            let message = "This must be even, because half of them go to each side of the circle";
            self.wrong(id, "links", message);
        }
        match people.contacts {
            Contacts::Random => program::Contacts::Random { links },
            Contacts::Hubs => program::Contacts::Hubs { links },
            Contacts::SmallWorld => {
                if !(0.0..=100.0).contains(&people.rewired) {
                    let message = "A share is a percentage from 0 to 100";
                    self.wrong(id, "rewired", message);
                }
                let rewired = people.rewired / 100.0;
                program::Contacts::Ring { links, rewired }
            }
            _ => program::Contacts::Ring {
                links,
                rewired: 0.0,
            },
        }
    }
}
