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
        .filter(|value| !value.is_empty())
        .and_then(|value| {
            let millis = format!("{value:0<3}");
            let trimmed = &millis[..3.min(millis.len())];
            trimmed.parse::<f32>().ok().map(|m| m / 1000.0)
        })
        .unwrap_or(0.0);
    let total = hours * 3600.0 + minutes * 60.0 + seconds + fraction;
    total.is_finite().then_some(total)
}

pub(crate) fn parse_export_time(value: &str) -> (u32, u32, u32, u32) {
    let timestamp = split_timestamp_parts(value);
    let millis = timestamp
        .fraction
        .as_deref()
        .map(|fraction| {
            let millis = format!("{fraction:0<3}");
            millis[..3.min(millis.len())].parse().unwrap_or(0)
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
    if minutes >= 60
        || seconds >= 60
        || fraction.is_empty()
        || !fraction.chars().all(|c| c.is_ascii_digit())
    {
        return None;
    }
    let padded = format!("{fraction:0<3}");
    let millis = padded[..3.min(padded.len())].parse::<u32>().ok()?;
    Some((hours, minutes, seconds, millis))
}

pub(crate) fn export_time_to_seconds(value: &str) -> f32 {
    let (hours, minutes, seconds, millis) = parse_export_time(value);
    (hours * 3600 + minutes * 60 + seconds) as f32 + millis as f32 / 1000.0
}

pub(crate) fn format_srt_export_time(value: &str) -> String {
    let (hours, minutes, seconds, millis) = parse_export_time(value);
    format!("{hours:02}:{minutes:02}:{seconds:02},{millis:03}")
}

pub(crate) fn format_vtt_export_time(value: &str) -> String {
    let (hours, minutes, seconds, millis) = parse_export_time(value);
    format!("{hours:02}:{minutes:02}:{seconds:02}.{millis:03}")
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
        assert_eq!(format_srt_export_time("0:01:02.50"), "00:01:02,500");
        assert_eq!(format_vtt_export_time("00:01:02,500"), "00:01:02.500");
        assert!((export_time_to_seconds("0:00:05.25") - 5.25).abs() < 0.001);
    }
}
