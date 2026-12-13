//! File-system helpers for app-owned directories only (staging clones). Never used on learner
//! repositories or submissions.

use std::fs;
use std::io;
use std::path::Path;

/// Removes an app-owned directory tree, clearing read-only flags first (Git marks pack files
/// read-only, which blocks removal on Windows). Symlinks are removed, never followed.
pub fn remove_tree(path: &Path) -> io::Result<()> {
    let meta = fs::symlink_metadata(path)?;
    if meta.is_dir() && !meta.file_type().is_symlink() {
        for entry in fs::read_dir(path)? {
            remove_tree(&entry?.path())?;
        }
        fs::remove_dir(path)
    } else {
        let mut perms = meta.permissions();
        if perms.readonly() {
            #[allow(clippy::permissions_set_readonly_false)]
            perms.set_readonly(false);
            let _ = fs::set_permissions(path, perms);
        }
        fs::remove_file(path).or_else(|e| {
            if meta.is_dir() {
                fs::remove_dir(path)
            } else {
                Err(e)
            }
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn removes_read_only_files() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("t");
        fs::create_dir_all(root.join("a/b")).unwrap();
        let file = root.join("a/b/pack.idx");
        fs::write(&file, "x").unwrap();
        let mut perms = fs::metadata(&file).unwrap().permissions();
        perms.set_readonly(true);
        fs::set_permissions(&file, perms).unwrap();
        remove_tree(&root).unwrap();
        assert!(!root.exists());
    }
}
