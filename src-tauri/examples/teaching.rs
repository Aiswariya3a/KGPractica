//! Offline operator utility. Registry and key paths are supplied by the operator, never by courses.
use serde::Deserialize;
use serde_json::{Value, json};
use std::{
    collections::{BTreeMap, HashSet},
    fs,
    io::{self, Read},
    path::{Path, PathBuf},
};

#[derive(Deserialize)]
struct Registry {
    owner_id: String,
    updated: String,
    courses: Vec<Course>,
}
#[derive(Deserialize)]
struct Course {
    creator_id: String,
    repository_id: String,
    repository: String,
    title: String,
    version: String,
    content_id: String,
    skills: BTreeMap<String, String>,
    key: PathBuf,
    submissions: BTreeMap<String, PathBuf>,
}

fn read(path: &Path) -> Result<Vec<u8>, String> {
    let mut bytes = vec![];
    if !path.symlink_metadata().is_ok_and(|m| m.is_file()) {
        return Err("Expected a regular input file".into());
    }
    fs::File::open(path)
        .map_err(|_| "Cannot open input")?
        .take(2_000_001)
        .read_to_end(&mut bytes)
        .map_err(|_| "Cannot read input")?;
    if bytes.len() > 2_000_000 {
        return Err("Input too large".into());
    }
    Ok(bytes)
}
fn aggregate(c: Course, updated: &str) -> Result<Value, String> {
    let mut counts = BTreeMap::<String, usize>::new();
    let mut completed = 0;
    let mut seen = HashSet::new();
    let n = c.submissions.len();
    if n > 0 {
        let key = String::from_utf8(read(&c.key)?).map_err(|_| "Invalid key")?;
        let identity = key
            .lines()
            .find_map(|s| s.trim().parse::<age::x25519::Identity>().ok())
            .ok_or("Missing X25519 identity")?;
        for path in c.submissions.values() {
            if !path.symlink_metadata().is_ok_and(|m| m.is_dir()) {
                return Err("Invalid submission directory".into());
            }
            let meta: Value = serde_json::from_slice(&read(&path.join("snapshot.json"))?)
                .map_err(|_| "Invalid snapshot")?;
            let id = meta["installation_id"]
                .as_str()
                .filter(|v| !v.is_empty())
                .ok_or("Missing installation")?;
            if meta["content_version"] != c.version
                || meta["content_id"] != c.content_id
                || !seen.insert(id.to_owned())
            {
                return Err("Duplicate installation or wrong course version".into());
            }
            let bytes = age::decrypt(&identity, &read(&path.join("outcome.json.age"))?)
                .map_err(|_| "Cannot decrypt outcome")?;
            let outcome: Value = serde_json::from_slice(&bytes).map_err(|_| "Invalid outcome")?;
            if outcome["content_id"] != c.content_id {
                return Err("Wrong course".into());
            }
            if outcome["course_complete"]
                .as_bool()
                .ok_or("Missing completion")?
            {
                completed += 1
            }
            let mut found = HashSet::new();
            for skill in outcome["skills"].as_array().ok_or("Missing skills")? {
                let skill_id = skill["id"].as_str().ok_or("Missing skill ID")?;
                if !found.insert(skill_id)
                    || !matches!(
                        skill["state"].as_str(),
                        Some("can_do" | "practising" | "not_started")
                    )
                {
                    return Err("Invalid skill".into());
                }
                if skill["state"] == "can_do" {
                    *counts.entry(skill_id.to_owned()).or_default() += 1
                }
            }
            if !c.skills.keys().all(|k| found.contains(k.as_str())) {
                return Err("Missing expected skill".into());
            }
        }
    }
    let concepts: Vec<_> = c
        .skills
        .iter()
        .filter(|_| n >= 5)
        .map(|(id, title)| json!({"title":title,"proven":counts.get(id).copied().unwrap_or(0)}))
        .collect();
    Ok(
        json!({"creator_id":c.creator_id,"repository_id":c.repository_id,"repository":c.repository,"title":c.title,"version":c.version,"updated":updated,"reporting":(n>=5).then_some(n),"completed":(n>=5).then_some(completed),"concepts":concepts}),
    )
}

fn main() -> Result<(), String> {
    let args: Vec<_> = std::env::args().skip(1).collect();
    match args.as_slice() {
        [op, id, path] if op == "import-key" => {
            let id = id.parse::<u64>().map_err(|_| "Expected GitHub ID")?;
            let bytes = read(Path::new(path))?;
            let key = std::str::from_utf8(&bytes)
                .map_err(|_| "Invalid age key")?
                .lines()
                .find_map(|s| s.trim().parse::<age::x25519::Identity>().ok())
                .ok_or("Missing X25519 identity")?;
            kgpractica_lib::services::teaching_keys::remember(id, &key)
                .ok_or("Unlock the password store")?;
            println!("Saved recipient {}", key.to_public());
            Ok(())
        }
        [op, id] if op == "recipient" => {
            let id = id.parse::<u64>().map_err(|_| "Expected GitHub ID")?;
            let key = kgpractica_lib::services::teaching_keys::device(id)
                .ok_or("Unlock the password store")?;
            println!("{}", key.to_public());
            Ok(())
        }
        [op, id, scope] if matches!(op.as_str(), "connect" | "forget") => {
            let id = id.parse::<u64>().map_err(|_| "Expected GitHub ID")?;
            let entry = keyring::Entry::new(
                "org.kgpractica.teaching",
                &format!("{id}-{}", scope.to_ascii_lowercase()),
            )
            .map_err(|_| "Cannot access credential store")?;
            if op == "forget" {
                return entry
                    .delete_credential()
                    .map_err(|_| "Cannot remove credential".into());
            }
            use std::io::IsTerminal;
            if io::stdin().is_terminal() {
                return Err("Pipe a read-only token from a secure prompt".into());
            }
            let mut token = String::new();
            io::stdin()
                .take(512)
                .read_to_string(&mut token)
                .map_err(|_| "Missing token")?;
            let token = token.trim();
            if !token.starts_with("github_pat_") {
                return Err("Use a fine-grained GitHub token".into());
            }
            entry
                .set_password(token)
                .map_err(|_| "Cannot save credential".into())
        }
        [op, path, audience] if op == "report" => {
            let registry: Registry = serde_json::from_slice(&read(Path::new(path))?)
                .map_err(|_| "Invalid private registry")?;
            let mut courses = vec![];
            for c in registry.courses {
                if audience == "owners" || audience == &c.creator_id {
                    courses.push(aggregate(c, &registry.updated)?)
                }
            }
            let report =
                json!({"schema":1,"owner_id":registry.owner_id,"courses":courses}).to_string();
            if report.len() > 700000 {
                return Err("Report too large for one dashboard".into());
            }
            println!("{report}");
            Ok(())
        }
        _ => Err("Expected connect/forget ID scope, or report registry.json ID|owners".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use age::secrecy::ExposeSecret;
    #[test]
    fn protected_reports_hide_small_groups_and_exclude_names() {
        let root = tempfile::tempdir().unwrap();
        let key = root.path().join("key");
        // Exercise the X25519 submission format used by existing courses.
        #[allow(deprecated)]
        let identity = age::x25519::Identity::generate();
        fs::write(&key, identity.to_string().expose_secret()).unwrap();
        let mut roster = BTreeMap::new();
        for index in 0..5 {
            let dir = root.path().join(index.to_string());
            fs::create_dir(&dir).unwrap();
            fs::write(dir.join("snapshot.json"),json!({"content_id":"loops","content_version":"1","installation_id":index.to_string()}).to_string()).unwrap();
            let data=json!({"content_id":"loops","course_complete":index<3,"skills":[{"id":"for","state":"can_do"}],"name":"private learner"}).to_string();
            fs::write(
                dir.join("outcome.json.age"),
                age::encrypt(&identity.to_public(), data.as_bytes()).unwrap(),
            )
            .unwrap();
            roster.insert(index.to_string(), dir);
        }
        let course = |submissions| Course {
            creator_id: "5".into(),
            repository_id: "2".into(),
            repository: "repo".into(),
            title: "Loops".into(),
            content_id: "loops".into(),
            skills: BTreeMap::from([("for".into(), "Iteration".into())]),
            version: "1".into(),
            key: key.clone(),
            submissions,
        };
        let result = aggregate(course(roster.clone()), "today").unwrap();
        assert_eq!(result["completed"], 3);
        assert_eq!(result["concepts"][0]["proven"], 5);
        assert!(!result.to_string().contains("private learner"));
        roster.remove("0");
        let small = aggregate(course(roster), "today").unwrap();
        assert!(small["reporting"].is_null() && small["completed"].is_null());
        assert_eq!(small["concepts"], json!([]));
    }
}
