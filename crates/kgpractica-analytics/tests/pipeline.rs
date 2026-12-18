//! Exercise the production Node adapter and worker with ephemeral keys, no GitHub requests.
use age::{secrecy::ExposeSecret, x25519::Identity};
use base64::{Engine, engine::general_purpose::STANDARD};
use serde_json::json;
use std::{
    io::Write,
    process::{Command, Stdio},
};

#[test]
#[allow(deprecated)]
fn node_worker_round_trip() {
    let org = Identity::generate();
    let teacher = Identity::generate();
    let owner = Identity::generate();
    let keys = vec![org.to_public().to_string(), teacher.to_public().to_string()];
    let mut payload=json!({"repository":"SOI-AD/example","content_id":"example","version":"1","recipients":keys,"generated_at":"2026-12-18T00:00:00Z"}).to_string();
    for i in 0..5 {
        let body = json!({"content_id":"example","course_complete":i<4,"analytics":{"source":"https://github.com/SOI-AD/example","installation":format!("test-{i}"),"recipients":keys,"version":"1"}});
        let sealed = age::encrypt(&org.to_public(), body.to_string().as_bytes()).unwrap();
        payload.push('\n');
        payload.push_str(&STANDARD.encode(sealed));
    }
    let mut child = Command::new("node")
        .current_dir(concat!(env!("CARGO_MANIFEST_DIR"), "/../.."))
        .args([
            "--input-type=module",
            "-e",
            r#"import {worker} from './scripts/analytics.mjs';
 import {readFileSync} from 'node:fs';
 const exec = process.env.TEST_WORKER;
 if(worker('check\n',exec)!=='ready') process.exit(1);
 process.stdout.write(worker(readFileSync(0,'utf8'),exec));"#,
        ])
        .env("TEST_WORKER", env!("CARGO_BIN_EXE_kgpractica-analytics"))
        .env(
            "KGPRACTICA_AGE_PRIVATE_KEY",
            org.to_string().expose_secret(),
        )
        .env("KGPRACTICA_AGE_PUBLIC_KEY", &keys[0])
        .env(
            "KGPRACTICA_REPORT_RECIPIENTS",
            owner.to_public().to_string(),
        )
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    child
        .stdin
        .take()
        .unwrap()
        .write_all(payload.as_bytes())
        .unwrap();
    let out = child.wait_with_output().unwrap();
    assert!(out.status.success());
    let data = STANDARD.decode(out.stdout).unwrap();
    for key in [&owner, &teacher] {
        let result: serde_json::Value =
            serde_json::from_slice(&age::decrypt(key, &data).unwrap()).unwrap();
        assert_eq!(result["completed"], 4);
        assert_eq!(result["reporting"], 5);
    }
}
