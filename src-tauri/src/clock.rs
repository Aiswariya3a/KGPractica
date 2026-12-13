//! Wall-clock helpers. Timestamps are stored as RFC 3339 UTC; learning days use the local date.

use time::OffsetDateTime;
use time::format_description::well_known::Rfc3339;

/// Current UTC time, RFC 3339 with second precision.
pub fn now_rfc3339() -> String {
    let now = OffsetDateTime::now_utc()
        .replace_nanosecond(0)
        .unwrap_or_else(|_| OffsetDateTime::now_utc());
    now.format(&Rfc3339)
        .unwrap_or_else(|_| "1970-01-01T00:00:00Z".to_owned())
}

/// The learner's local calendar date (YYYY-MM-DD), or the UTC date if the local offset is
/// unavailable.
pub fn local_date() -> String {
    let now = OffsetDateTime::now_local().unwrap_or_else(|_| OffsetDateTime::now_utc());
    format!(
        "{:04}-{:02}-{:02}",
        now.year(),
        u8::from(now.month()),
        now.day()
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formats() {
        let ts = now_rfc3339();
        assert!(ts.ends_with('Z') && ts.len() == 20, "{ts}");
        let date = local_date();
        assert_eq!(date.len(), 10);
        assert_eq!(&date[4..5], "-");
    }
}
