//! Numbers with a unit. The unit is kept, so a user sees what they typed.

use schemars::JsonSchema;
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub enum Dimension {
    Time,
    Length,
    Speed,
    /// Without a unit.
    Number,
}

impl Dimension {
    /// For messages: "needs a time, such as 5 min".
    #[must_use]
    pub fn description(self) -> &'static str {
        match self {
            Self::Time => "a time, such as 5 min",
            Self::Length => "a length, such as 20 m",
            Self::Speed => "a speed, such as 1.2 m/s",
            Self::Number => "a number without a unit, such as 3",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
pub enum Unit {
    #[serde(rename = "ms")]
    Millisecond,
    #[serde(rename = "s")]
    Second,
    #[serde(rename = "min")]
    Minute,
    #[serde(rename = "h")]
    Hour,
    #[serde(rename = "d")]
    Day,
    #[serde(rename = "cm")]
    Centimetre,
    #[serde(rename = "m")]
    Metre,
    #[serde(rename = "km")]
    Kilometre,
    #[serde(rename = "ft")]
    Foot,
    #[serde(rename = "m/s")]
    MetrePerSecond,
    #[serde(rename = "km/h")]
    KilometrePerHour,
    #[serde(rename = "")]
    One,
}

impl Unit {
    /// Its dimension, and the size of the unit as a fraction of whole numbers.
    /// Two exact numbers instead of one rounded factor: 250 ms is exactly 0.25 s.
    fn definition(self) -> (Dimension, f64, f64) {
        match self {
            Self::Millisecond => (Dimension::Time, 1.0, 1000.0),
            Self::Second => (Dimension::Time, 1.0, 1.0),
            Self::Minute => (Dimension::Time, 60.0, 1.0),
            Self::Hour => (Dimension::Time, 3600.0, 1.0),
            Self::Day => (Dimension::Time, 86_400.0, 1.0),
            Self::Centimetre => (Dimension::Length, 1.0, 100.0),
            Self::Metre => (Dimension::Length, 1.0, 1.0),
            Self::Kilometre => (Dimension::Length, 1000.0, 1.0),
            Self::Foot => (Dimension::Length, 3048.0, 10_000.0),
            Self::MetrePerSecond => (Dimension::Speed, 1.0, 1.0),
            Self::KilometrePerHour => (Dimension::Speed, 10.0, 36.0),
            Self::One => (Dimension::Number, 1.0, 1.0),
        }
    }

    #[must_use]
    pub fn dimension(self) -> Dimension {
        self.definition().0
    }
}

/// A number with its unit, such as `{ "value": 90, "unit": "s" }`.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Quantity {
    pub value: f64,
    pub unit: Unit,
}

impl Quantity {
    #[must_use]
    pub const fn new(value: f64, unit: Unit) -> Self {
        Self { value, unit }
    }

    /// In seconds, metres or metres per second.
    #[must_use]
    pub fn in_base_units(self) -> f64 {
        let (_, times, per) = self.unit.definition();
        self.value * times / per
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn converts_to_base_units() {
        for (value, unit, expected) in [
            (250.0, Unit::Millisecond, 0.25),
            (1.5, Unit::Minute, 90.0),
            (8.0, Unit::Hour, 28_800.0),
            (0.1, Unit::Kilometre, 100.0),
            (60.0, Unit::Foot, 18.288),
            (3.6, Unit::KilometrePerHour, 1.0),
        ] {
            assert_eq!(Quantity::new(value, unit).in_base_units(), expected);
        }
    }
}
