//! Where EVE keeps its combat logs on each system.
//!
//! Sources: the EVE University wiki ("EVE logs") and the EVE Console documentation ("Logs & Map Data"):
//! the game writes `<Documents>/EVE/logs/Gamelogs`; the older macOS client used the Application Support
//! folder; on Linux the game usually runs through Steam Proton, whose "Documents" lives inside the
//! prefix of app 8500.

use std::path::{Path, PathBuf};

const TAIL: [&str; 3] = ["EVE", "logs", "Gamelogs"];

fn join_tail(base: PathBuf) -> PathBuf {
    TAIL.iter().fold(base, |p, part| p.join(part))
}

/// Folders to try, best guess first. `documents` is the user's Documents folder, `home` the home folder.
pub fn candidate_dirs(documents: Option<&Path>, home: Option<&Path>) -> Vec<PathBuf> {
    let mut out = Vec::new();
    if let Some(d) = documents {
        out.push(join_tail(d.to_path_buf()));
    }
    if let Some(h) = home {
        if cfg!(target_os = "macos") {
            out.push(join_tail(h.join(
                "Library/Application Support/EVE Online/p_drive/User/My Documents",
            )));
        }
        if cfg!(target_os = "linux") || cfg!(test) {
            let prefix = "steamapps/compatdata/8500/pfx/drive_c/users/steamuser/My Documents";
            for steam in [
                ".local/share/Steam",
                ".steam/steam",
                ".var/app/com.valvesoftware.Steam/.local/share/Steam",
            ] {
                out.push(join_tail(h.join(steam).join(prefix)));
            }
        }
        out.push(join_tail(h.join("Documents")));
    }
    out.dedup();
    out
}

/// The first candidate that exists, or else the first one (the folder may appear later).
pub fn default_log_dir() -> Option<PathBuf> {
    let candidates = candidate_dirs(dirs::document_dir().as_deref(), dirs::home_dir().as_deref());
    candidates
        .iter()
        .find(|p| p.is_dir())
        .cloned()
        .or_else(|| candidates.into_iter().next())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn documents_first_then_system_specific_places() {
        let c = candidate_dirs(Some(Path::new("/d/Documents")), Some(Path::new("/h")));
        assert_eq!(c[0], Path::new("/d/Documents/EVE/logs/Gamelogs"));
        assert!(c
            .iter()
            .any(|p| p.to_string_lossy().contains("compatdata/8500")));
        assert_eq!(
            *c.last().unwrap(),
            Path::new("/h/Documents/EVE/logs/Gamelogs")
        );
    }

    #[test]
    fn nothing_known_gives_nothing() {
        assert!(candidate_dirs(None, None).is_empty());
    }
}
