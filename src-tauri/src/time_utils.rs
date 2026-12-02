#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct TimestampParts {
    pub(crate) components: Vec<String>,
    pub(crate) fraction: Option<String>,
}

pub(crate) fn split_timestamp_parts(value: &str) -> TimestampParts {
    let normalized = value.trim().replace(',', ".");
    let (whole, fraction) = normalized
        .split_once('.')
        .map(|(whole, fraction)| (whole, Some(fraction)))
        .unwrap_or((normalized.as_str(), None));

    TimestampParts {
        components: whole.split(':').map(str::to_string).collect(),
        fraction: fraction.map(str::to_string),
    }
}

pub(crate) fn parse_fraction_millis(fraction: &str) -> Option<u32> {
    if fraction.is_empty() || !fraction.chars().all(|c| c.is_ascii_digit()) {
        return None;
    }
    let padded = format!("{fraction:0<3}");
    padded[..3.min(padded.len())].parse::<u32>().ok()
}

pub(crate) fn hms_ms_to_total_ms(hours: u32, minutes: u32, seconds: u32, millis: u32) -> u64 {
    ((hours as u64) * 3600 + (minutes as u64) * 60 + (seconds as u64)) * 1000 + (millis as u64)
}

pub(crate) fn format_hms_ms(
    hours: u32,
    minutes: u32,
    seconds: u32,
    millis: u32,
    decimal_sep: char,
) -> String {
    format!("{hours:02}:{minutes:02}:{seconds:02}{decimal_sep}{millis:03}")
}

pub(crate) fn parse_timestamp_seconds(value: &str) -> Option<f32> {
    let timestamp = split_timestamp_parts(value);
    let parts = &timestamp.components;
    if parts.is_empty() || parts.len() > 3 {
        return None;
    }

    let seconds = parts.last()?.parse::<f32>().ok()?;
    let minutes = if parts.len() >= 2 {
        parts[parts.len() - 2].parse::<f32>().ok().unwrap_or(0.0)
    } else {
        0.0
    };
    let hours = if parts.len() >= 3 {
        parts[parts.len() - 3].parse::<f32>().ok().unwrap_or(0.0)
    } else {
        0.0
    };
    let fraction = timestamp
        .fraction
        .as_deref()
        .and_then(parse_fraction_millis)
        .map(|m| m as f32 / 1000.0)
        .unwrap_or(0.0);
    let total = hours * 3600.0 + minutes * 60.0 + seconds + fraction;
    total.is_finite().then_some(total)
}

pub(crate) fn parse_export_time_parts(timestamp: &TimestampParts) -> (u32, u32, u32, u32) {
    let millis = timestamp
        .fraction
        .as_deref()
        .and_then(|fraction| {
            let padded = format!("{fraction:0<3}");
            padded[..3.min(padded.len())].parse::<u32>().ok()
        })
        .unwrap_or(0);
    let parts = timestamp
        .components
        .iter()
        .map(|part| part.parse::<u32>().unwrap_or(0))
        .collect::<Vec<_>>();
    let seconds = *parts.last().unwrap_or(&0);
    let minutes = if parts.len() >= 2 {
        parts[parts.len() - 2]
    } else {
        0
    };
    let hours = if parts.len() >= 3 {
        parts[parts.len() - 3]
    } else {
        0
    };
    (hours, minutes, seconds, millis)
}

pub(crate) fn parse_export_time(value: &str) -> (u32, u32, u32, u32) {
    let timestamp = split_timestamp_parts(value);
    parse_export_time_parts(&timestamp)
}

/// Strictly parses `MM:SS.fff` or `HH:MM:SS.fff` timestamps (`minutes < 60`, `seconds < 60`,
/// non-empty ASCII digit fraction) and pads/truncates sub-second digits to milliseconds.
pub(crate) fn parse_validated_hms_ms(value: &str) -> Option<(u32, u32, u32, u32)> {
    let parts = value.trim().split(':').collect::<Vec<_>>();
    if !(2..=3).contains(&parts.len()) {
        return None;
    }

    let (hours, minutes, seconds_part) = if parts.len() == 3 {
        (
            parts[0].parse::<u32>().ok()?,
            parts[1].parse::<u32>().ok()?,
            parts[2],
        )
    } else {
        (0, parts[0].parse::<u32>().ok()?, parts[1])
    };
    let (seconds, fraction) = seconds_part.split_once('.')?;
    let seconds = seconds.parse::<u32>().ok()?;
    if minutes >= 60 || seconds >= 60 {
        return None;
    }
    let millis = parse_fraction_millis(fraction)?;
    Some((hours, minutes, seconds, millis))
}

pub(crate) fn export_time_to_seconds(value: &str) -> f32 {
    let (hours, minutes, seconds, millis) = parse_export_time(value);
    hms_ms_to_total_ms(hours, minutes, seconds, millis) as f32 / 1000.0
}

pub(crate) fn format_export_time(value: &str, decimal_sep: char) -> String {
    let (hours, minutes, seconds, millis) = parse_export_time(value);
    format_hms_ms(hours, minutes, seconds, millis, decimal_sep)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_srt_ass_and_vtt_timestamps() {
        assert!((parse_timestamp_seconds("00:01:20,500").unwrap() - 80.5).abs() < 0.001);
        assert!((parse_timestamp_seconds("0:01:20.50").unwrap() - 80.5).abs() < 0.001);
        assert!((parse_timestamp_seconds("01:02.250").unwrap() - 62.25).abs() < 0.001);
    }

    #[test]
    fn formats_srt_and_vtt_times() {
        assert_eq!(format_export_time("0:01:02.50", ','), "00:01:02,500");
        assert_eq!(format_export_time("00:01:02,500", '.'), "00:01:02.500");
        assert!((export_time_to_seconds("0:00:05.25") - 5.25).abs() < 0.001);
    }

    #[test]
    fn validates_hms_ms_and_handles_lenient_export_parts() {
        assert_eq!(parse_validated_hms_ms("01:02.5"), Some((0, 1, 2, 500)));
        assert_eq!(parse_validated_hms_ms("1:02:03.1234"), Some((1, 2, 3, 123)));
        assert_eq!(parse_validated_hms_ms("00:60.000"), None);
        assert_eq!(parse_validated_hms_ms("00:59.60"), Some((0, 0, 59, 600)));
        assert_eq!(parse_validated_hms_ms("00:01,500"), None);
        assert_eq!(parse_validated_hms_ms("00:01."), None);
        assert_eq!(parse_export_time("1:02:03.50"), (1, 2, 3, 500));
        assert_eq!(parse_export_time("01:02,25"), (0, 1, 2, 250));
    }
}
