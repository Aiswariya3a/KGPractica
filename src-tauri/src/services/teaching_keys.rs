//! Trainer identities stay in the OS vault. GitHub OAuth is not a decryption key.
use age::{secrecy::ExposeSecret, x25519::Identity};
use std::sync::Mutex;
const SERVICE: &str = "org.kgpractica.outcomes";
static CREATE: Mutex<()> = Mutex::new(());

fn save(entry: &keyring::Entry, key: &Identity) -> Option<()> {
    entry.set_password(key.to_string().expose_secret()).ok()?;
    let stored = entry.get_password().ok()?.parse::<Identity>().ok()?;
    (stored.to_public() == key.to_public()).then_some(())
}
/// A device-local identity for new courses. Never replace a locked or malformed key.
pub fn device(account: u64) -> Option<Identity> {
    let _guard = CREATE.lock().ok()?;
    let entry = keyring::Entry::new(SERVICE, &format!("device-{account}")).ok()?;
    match entry.get_password() {
        Ok(raw) => raw.parse().ok(),
        Err(keyring::Error::NoEntry) => {
            // Existing course manifests require X25519 recipients.
            #[allow(deprecated)]
            let key = Identity::generate();
            save(&entry, &key)?;
            Some(key)
        }
        Err(_) => None,
    }
}
pub fn remember(account: u64, key: &Identity) -> Option<()> {
    let entry = keyring::Entry::new(SERVICE, &format!("{account}-{}", key.to_public())).ok()?;
    save(&entry, key)
}
// Compatibility with courses published with X25519 recipients.
#[allow(deprecated)]
pub fn lookup(account: u64, recipient: &str) -> Option<Identity> {
    let public = recipient.parse::<age::x25519::Recipient>().ok()?;
    let entry = keyring::Entry::new(SERVICE, &format!("{account}-{public}")).ok()?;
    let key = entry.get_password().ok()?.parse::<Identity>().ok()?;
    (key.to_public() == public).then_some(key)
}
