//! Branch and tag names passed to Git. Stricter than `git check-ref-format`, and never able to
//! look like an option.

use std::fmt;

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
pub struct RefName(String);

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
#[error("`{0}` is not a valid branch or tag name")]
pub struct InvalidRef(pub String);

impl RefName {
    pub fn parse(name: &str) -> Result<Self, InvalidRef> {
        let ok = !name.is_empty()
            && name.len() <= 200
            && name
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-' | b'/'))
            && !name.starts_with(['-', '/', '.'])
            && !name.ends_with(['/', '.'])
            && !name.ends_with(".lock")
            && !name.contains("..")
            && !name.contains("//")
            && !name.split('/').any(|part| part.starts_with('.'))
            && name != "HEAD";
        if ok {
            Ok(Self(name.to_owned()))
        } else {
            Err(InvalidRef(name.to_owned()))
        }
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl fmt::Display for RefName {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_common_names() {
        for name in ["main", "v1.2.0", "release/2026-12", "feature_x"] {
            assert!(RefName::parse(name).is_ok(), "{name}");
        }
    }

    #[test]
    fn rejects_options_and_odd_names() {
        for name in [
            "",
            "-b",
            "--upload-pack=evil",
            "a..b",
            "a/.hidden",
            ".x",
            "x.",
            "x/",
            "/x",
            "x.lock",
            "a b",
            "a~1",
            "a^",
            "a:b",
            "@{1}",
            "HEAD",
            "a//b",
            "ünï",
        ] {
            assert!(RefName::parse(name).is_err(), "{name}");
        }
        assert!(RefName::parse(&"a".repeat(201)).is_err());
    }
}
