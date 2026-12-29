//! Times of day, as `8:00`, `08:00:30` or `08:00:30.250`, and dates.

use sim_core::time::SimTime;

pub fn parse_clock_time(text: &str) -> Option<SimTime> {
    let number = |digits: &str, max: u64| {
        let valid = (1..=2).contains(&digits.len()) && digits.bytes().all(|b| b.is_ascii_digit());
        let value = valid.then(|| digits.parse::<u64>().ok())??;
        (value <= max).then_some(value)
    };
    let (text, millis) = match text.trim().split_once('.') {
        // A fraction only makes sense after seconds.
        Some((clock, fraction)) if clock.matches(':').count() == 2 => {
            let digits = fraction.bytes().all(|b| b.is_ascii_digit());
            if !digits || !(1..=3).contains(&fraction.len()) {
                return None;
            }
            (clock, format!("{fraction:0<3}").parse::<u64>().ok()?)
        }
        Some(_) => return None,
        None => (text.trim(), 0),
    };
    let parts: Vec<&str> = text.split(':').collect();
    let (hours, minutes, seconds) = match parts[..] {
        [h, m] => (number(h, 24)?, number(m, 59)?, 0),
        [h, m, s] => (number(h, 24)?, number(m, 59)?, number(s, 59)?),
        _ => return None,
    };
    let total = (hours * 3600 + minutes * 60 + seconds) * 1000 + millis;
    // 24:00 is the end of the day, and nothing comes after it.
    (total <= 86_400_000).then_some(SimTime(total * 1_000_000))
}

/// Whether this is a day of the calendar, as `yyyy-mm-dd`.
pub fn is_date(text: &str) -> bool {
    let parts: Vec<&str> = text.split('-').collect();
    let [year, month, day] = parts[..] else {
        return false;
    };
    let number = |digits: &str, size: usize| {
        let valid = digits.len() == size && digits.bytes().all(|b| b.is_ascii_digit());
        valid.then(|| digits.parse::<u32>().ok()).flatten()
    };
    let (Some(year), Some(month), Some(day)) = (number(year, 4), number(month, 2), number(day, 2))
    else {
        return false;
    };
    let is_leap = year % 4 == 0 && (year % 100 != 0 || year % 400 == 0);
    let last = match month {
        2 => 28 + u32::from(is_leap),
        4 | 6 | 9 | 11 => 30,
        1..=12 => 31,
        _ => return false,
    };
    (1..=last).contains(&day)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn knows_the_days_of_the_calendar() {
        for good in ["2026-01-05", "2028-02-29", "2000-02-29", "2026-12-31"] {
            assert!(is_date(good), "{good}");
        }
        for bad in [
            "",
            "2026-1-5",
            "2026-02-29",
            "2100-02-29",
            "2026-04-31",
            "2026-13-01",
            "2026-00-10",
            "2026-01-00",
            "5 Jan 2026",
            "2026-01-05-1",
        ] {
            assert!(!is_date(bad), "{bad}");
        }
    }

    #[test]
    fn reads_times_of_day() {
        for (text, millis) in [
            ("8:00", 28_800_000),
            ("08:00:30", 28_830_000),
            ("00:00:00.5", 500),
            ("24:00", 86_400_000),
        ] {
            assert_eq!(parse_clock_time(text), Some(SimTime(millis * 1_000_000)));
        }
        for bad in [
            "", "8", "8:60", "24:01", "8:00.5", "8:00:00.", "-1:00", "1:2:3:4",
        ] {
            assert_eq!(parse_clock_time(bad), None, "{bad}");
        }
    }
}
