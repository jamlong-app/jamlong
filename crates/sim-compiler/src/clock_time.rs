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

/// The days from 1970-01-01 to a day of the calendar, as `yyyy-mm-dd`.
pub fn date_number(text: &str) -> Option<i64> {
    let parts: Vec<&str> = text.split('-').collect();
    let [year, month, day] = parts[..] else {
        return None;
    };
    let number = |digits: &str, size: usize| {
        let valid = digits.len() == size && digits.bytes().all(|b| b.is_ascii_digit());
        valid.then(|| digits.parse::<u32>().ok()).flatten()
    };
    let (Some(year), Some(month), Some(day)) = (number(year, 4), number(month, 2), number(day, 2))
    else {
        return None;
    };
    let is_leap = year % 4 == 0 && (year % 100 != 0 || year % 400 == 0);
    let last = match month {
        2 => 28 + u32::from(is_leap),
        4 | 6 | 9 | 11 => 30,
        1..=12 => 31,
        _ => return None,
    };
    if !(1..=last).contains(&day) {
        return None;
    }
    // A year that begins in March has its leap day at the end.
    let (year, month) = if month > 2 {
        (i64::from(year), month - 3)
    } else {
        (i64::from(year) - 1, month + 9)
    };
    let leap_days = year.div_euclid(4) - year.div_euclid(100) + year.div_euclid(400);
    let in_year = i64::from((153 * month + 2) / 5 + day - 1);
    Some(year * 365 + leap_days + in_year - 719_468)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn knows_the_days_of_the_calendar() {
        for good in ["2026-01-05", "2028-02-29", "2000-02-29", "2026-12-31"] {
            assert!(date_number(good).is_some(), "{good}");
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
            assert_eq!(date_number(bad), None, "{bad}");
        }
    }

    #[test]
    fn counts_the_days() {
        for (date, number) in [
            ("1970-01-01", 0),
            ("1969-12-31", -1),
            ("1970-03-01", 59),
            ("2000-02-29", 11_016),
            ("2000-03-01", 11_017),
            ("2026-01-05", 20_458),
            ("2026-12-31", 20_818),
        ] {
            assert_eq!(date_number(date), Some(number), "{date}");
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
