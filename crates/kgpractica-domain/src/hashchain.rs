//! Hash-chained attempt log (ADR-0009 §2). Each event's `hash` is the SHA-256 of the RFC 8785
//! canonical JSON of the event without its `hash` field (so it covers `prev_hash`). The chain
//! uses no secret: it detects casual edits, not a determined forger.

use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use ts_rs::TS;

pub const GENESIS_HASH: &str = "0000000000000000000000000000000000000000000000000000000000000000";

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct ChainEvent {
    pub seq: u64,
    #[serde(rename = "type")]
    pub event_type: String,
    /// RFC 3339 UTC timestamp.
    pub at: String,
    pub activity_id: Option<String>,
    pub activity_version: Option<u32>,
    #[ts(type = "unknown")]
    pub payload: Value,
    pub prev_hash: String,
    pub hash: String,
}

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum ChainError {
    #[error("event {seq}: expected sequence number {expected}")]
    SequenceGap { seq: u64, expected: u64 },
    #[error("event {seq}: prev_hash does not match the previous event")]
    BrokenLink { seq: u64 },
    #[error("event {seq}: hash does not match its contents")]
    BadHash { seq: u64 },
    #[error("event {seq}: could not be canonicalized")]
    Canonicalization { seq: u64 },
}

impl ChainError {
    pub fn seq(&self) -> u64 {
        match self {
            Self::SequenceGap { seq, .. }
            | Self::BrokenLink { seq }
            | Self::BadHash { seq }
            | Self::Canonicalization { seq } => *seq,
        }
    }
}

/// SHA-256 (lowercase hex) of the canonical JSON of the event without `hash`.
pub fn compute_hash(event: &ChainEvent) -> Result<String, serde_json::Error> {
    let mut value = serde_json::to_value(event)?;
    if let Some(map) = value.as_object_mut() {
        map.remove("hash");
    }
    let canonical = serde_json_canonicalizer::to_vec(&value)?;
    Ok(hex(&Sha256::digest(&canonical)))
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// Builds the next event after `previous` (or the first event when `None`).
pub fn next_event(
    previous: Option<&ChainEvent>,
    event_type: &str,
    at: &str,
    activity: Option<(&str, u32)>,
    payload: Value,
) -> Result<ChainEvent, serde_json::Error> {
    let mut event = ChainEvent {
        seq: previous.map_or(1, |p| p.seq + 1),
        event_type: event_type.to_owned(),
        at: at.to_owned(),
        activity_id: activity.map(|(id, _)| id.to_owned()),
        activity_version: activity.map(|(_, v)| v),
        payload,
        prev_hash: previous.map_or_else(|| GENESIS_HASH.to_owned(), |p| p.hash.clone()),
        hash: String::new(),
    };
    event.hash = compute_hash(&event)?;
    Ok(event)
}

/// Verifies sequence numbers (from 1), links, and hashes. Reports the first problem.
pub fn verify(events: &[ChainEvent]) -> Result<(), ChainError> {
    let mut prev_hash = GENESIS_HASH;
    for (i, event) in events.iter().enumerate() {
        let expected = i as u64 + 1;
        if event.seq != expected {
            return Err(ChainError::SequenceGap {
                seq: event.seq,
                expected,
            });
        }
        if event.prev_hash != prev_hash {
            return Err(ChainError::BrokenLink { seq: event.seq });
        }
        let hash =
            compute_hash(event).map_err(|_| ChainError::Canonicalization { seq: event.seq })?;
        if hash != event.hash {
            return Err(ChainError::BadHash { seq: event.seq });
        }
        prev_hash = &event.hash;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn chain(n: usize) -> Vec<ChainEvent> {
        let mut out: Vec<ChainEvent> = Vec::new();
        for i in 0..n {
            let event = next_event(
                out.last(),
                "attempt",
                "2026-12-13T10:00:00Z",
                Some(("mc-1", 1)),
                json!({"score": i, "response": {"selected": "a"}}),
            )
            .unwrap();
            out.push(event);
        }
        out
    }

    #[test]
    fn valid_chain_verifies() {
        let events = chain(5);
        assert_eq!(events[0].prev_hash, GENESIS_HASH);
        assert_eq!(events[1].prev_hash, events[0].hash);
        assert_eq!(verify(&events), Ok(()));
        assert_eq!(verify(&[]), Ok(()));
    }

    #[test]
    fn hash_is_stable_and_key_order_independent() {
        let a = next_event(None, "attempt", "t", None, json!({"b": 1, "a": 2})).unwrap();
        let b = next_event(None, "attempt", "t", None, json!({"a": 2, "b": 1})).unwrap();
        assert_eq!(a.hash, b.hash);
        assert_eq!(a.hash.len(), 64);
    }

    #[test]
    fn any_edit_is_detected() {
        let mut events = chain(4);
        events[2].payload = json!({"score": 100});
        assert_eq!(verify(&events), Err(ChainError::BadHash { seq: 3 }));

        let mut events = chain(4);
        events.remove(1);
        assert_eq!(
            verify(&events),
            Err(ChainError::SequenceGap {
                seq: 3,
                expected: 2
            })
        );

        let mut events = chain(4);
        events[2].prev_hash = GENESIS_HASH.to_owned();
        events[2].hash = compute_hash(&events[2]).unwrap();
        assert_eq!(verify(&events), Err(ChainError::BrokenLink { seq: 3 }));
    }

    #[test]
    fn single_byte_change_in_any_field_breaks_it() {
        let base = chain(1).remove(0);
        let mut variants = vec![base.clone(), base.clone(), base.clone(), base.clone()];
        variants[0].at.push('X');
        variants[1].event_type.push('X');
        variants[2].activity_version = Some(2);
        variants[3].activity_id = Some("mc-2".into());
        for v in variants {
            assert_eq!(
                verify(std::slice::from_ref(&v)),
                Err(ChainError::BadHash { seq: 1 })
            );
        }
    }
}
