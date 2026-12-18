//! Actions-only worker. No network, filesystem output or learner-controlled commands.
//! The public manifest must never be sufficient to redirect an existing encrypted outcome.
use age::x25519::Identity;
use base64::{Engine, engine::general_purpose::STANDARD};
use serde::Deserialize;
use serde_json::json;
use std::{
    collections::HashSet,
    io::{self, BufRead, Write},
};

#[derive(Deserialize)]
struct Course {
    repository: String,
    content_id: String,
    version: String,
    recipients: Vec<String>,
    generated_at: String,
}

#[derive(Deserialize)]
struct Outcome {
    content_id: String,
    course_complete: bool,
    analytics: Binding,
}
#[derive(Deserialize)]
struct Binding {
    source: String,
    version: String,
    installation: String,
    recipients: Vec<String>,
}
#[derive(Default)]
struct Counts {
    seen: HashSet<String>,
    done: usize,
    skipped: bool,
}
impl Counts {
    fn add(&mut self, c: &Course, key: &Identity, blob: &str) -> Option<()> {
        if blob.len() > 950000 {
            return None;
        }
        let data = STANDARD.decode(blob).ok()?;
        let clear = age::decrypt(key, &data).ok()?;
        let item: Outcome = serde_json::from_slice(&clear).ok()?;
        let b = item.analytics;
        if item.content_id != c.content_id
            || b.version != c.version
            || !b
                .source
                .eq_ignore_ascii_case(&format!("https://github.com/{}", c.repository))
            || b.recipients != c.recipients
            || b.installation.is_empty()
            || b.installation.len() > 128
            || !self.seen.insert(b.installation)
        {
            return None;
        }
        self.done += usize::from(item.course_complete);
        Some(())
    }

    // Existing courses use X25519 identities per the course schema.
    #[allow(deprecated)]
    fn seal(&self, c: &Course, key: &Identity, owners: &[String]) -> Option<String> {
        let public = key.to_public().to_string();
        if !(1..=10).contains(&c.recipients.len())
            || !c.recipients.contains(&public)
            || owners.is_empty()
        {
            return None;
        }
        let keys = c
            .recipients
            .iter()
            .chain(owners)
            .filter(|s| **s != public)
            .collect::<HashSet<_>>()
            .into_iter()
            .map(|s| s.parse::<age::x25519::Recipient>())
            .collect::<Result<Vec<_>, _>>()
            .ok()?;
        let n = self.seen.len();
        let body = json!({"schema":1,"repository":c.repository,"content_id":c.content_id,"version":c.version,"generated_at":c.generated_at,
 "reporting":(n>=5).then_some(n),"completed":(n>=5).then_some(self.done),"incomplete":self.skipped});
        let mut out = vec![];
        let writer =
            age::Encryptor::with_recipients(keys.iter().map(|k| k as &dyn age::Recipient)).ok()?;
        let mut stream = writer.wrap_output(&mut out).ok()?;
        stream.write_all(body.to_string().as_bytes()).ok()?;
        stream.finish().ok()?;
        Some(STANDARD.encode(out))
    }
}

#[allow(deprecated)]
fn run() -> Option<()> {
    let secret = std::env::var("KGPRACTICA_AGE_PRIVATE_KEY").ok()?;
    let key = secret
        .lines()
        .find_map(|s| s.trim().parse::<Identity>().ok())?;
    let public = std::env::var("KGPRACTICA_AGE_PUBLIC_KEY").ok()?;
    if key.to_public().to_string() != public {
        return None;
    }
    let owners: Vec<String> = std::env::var("KGPRACTICA_REPORT_RECIPIENTS")
        .ok()?
        .split_whitespace()
        .map(str::to_owned)
        .collect();
    if !(1..=32).contains(&owners.len())
        || owners
            .iter()
            .any(|s| s == &public || s.parse::<age::x25519::Recipient>().is_err())
    {
        return None;
    }
    let mut lines = io::stdin().lock().lines();
    let first = lines.next()?.ok()?;
    if first == "check" {
        println!("ready");
        return Some(());
    }
    let c: Course = serde_json::from_str(&first).ok()?;
    let mut counts = Counts::default();
    for line in lines {
        if counts.add(&c, &key, &line.ok()?).is_none() {
            counts.skipped = true
        }
    }
    println!("{}", counts.seal(&c, &key, &owners)?);
    Some(())
}
fn main() {
    if run().is_none() {
        eprintln!(
            "Analytics validation failed. Check the organization key pair and report recipients."
        );
        std::process::exit(1)
    }
}

#[cfg(test)]
#[allow(deprecated)]
mod tests {
    use super::*;
    #[test]
    fn outcome_is_bound_and_only_aggregates_leave_worker() {
        let org = Identity::generate();
        let author = Identity::generate();
        let owner = Identity::generate();
        let other = Identity::generate();
        let mut c = Course {
            repository: "SOI-AD/test".into(),
            content_id: "test".into(),
            version: "1".into(),
            generated_at: "today".into(),
            recipients: vec![org.to_public().to_string(), author.to_public().to_string()],
        };
        let owners = vec![owner.to_public().to_string()];
        let mut stats = Counts::default();
        for i in 0..5 {
            let body = json!({"content_id":"test","course_complete":i<3,"private":"hidden","analytics":{"source":"https://github.com/SOI-AD/test","version":"1","installation":i.to_string(),"recipients":c.recipients}});
            let blob = STANDARD
                .encode(age::encrypt(&org.to_public(), body.to_string().as_bytes()).unwrap());
            c.recipients.push(other.to_public().to_string());
            assert!(stats.add(&c, &org, &blob).is_none());
            c.recipients.pop();
            c.repository = "SOI-AD/copied".into();
            assert!(stats.add(&c, &org, &blob).is_none());
            c.repository = "SOI-AD/test".into();
            stats.add(&c, &org, &blob).unwrap();
            assert!(stats.add(&c, &org, &blob).is_none());
            let result = STANDARD
                .decode(stats.seal(&c, &org, &owners).unwrap())
                .unwrap();
            assert!(age::decrypt(&other, &result).is_err());
            for reader in [&owner, &author] {
                let clear = age::decrypt(reader, &result).unwrap();
                let report: serde_json::Value = serde_json::from_slice(&clear).unwrap();
                assert_eq!(
                    report["completed"],
                    if i < 4 { json!(null) } else { json!(3) }
                );
                assert!(!report.to_string().contains("hidden"));
            }
        }
    }
}
