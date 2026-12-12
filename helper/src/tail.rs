//! Follows the Gamelogs folder: polls file sizes, reads only appended bytes and
//! cuts them into whole lines. Only `combat`, `bounty` and `notify` lines are kept.

use std::collections::HashMap;
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

/// Lines kept from the end of a file seen for the first time, to join a fight in progress.
const BACKFILL_BYTES: u64 = 2 * 1024 * 1024;
/// A session file is followed only if it was written within this time.
const RECENT: Duration = Duration::from_secs(30 * 60);
/// The directory is re-listed this often; in between only known files are stat'ed.
const RESCAN_EVERY: u32 = 10;
const HEADER_BYTES: usize = 4096;
const MAX_HEADER_LINES: usize = 10;

/// What one poll found in one file.
#[derive(Debug, PartialEq)]
pub struct FileLines {
    pub file: String,
    /// Header lines, present only the first time the file is seen.
    pub header: Option<Vec<String>>,
    pub lines: Vec<String>,
}

struct FileState {
    offset: u64,
    partial: Vec<u8>,
    /// The first line read is a cut one (we started in the middle of the file).
    skip_first: bool,
}

pub struct Tailer {
    dir: PathBuf,
    files: HashMap<String, FileState>,
    candidates: Vec<(String, PathBuf)>,
    tick: u32,
}

/// `20260101_120000.txt` or `20260101_120000_12345.txt`.
pub fn is_session_name(name: &str) -> bool {
    let Some(stem) = name.strip_suffix(".txt") else {
        return false;
    };
    let sb = stem.as_bytes();
    if sb.len() < 15
        || !sb[..8].iter().all(u8::is_ascii_digit)
        || sb[8] != b'_'
        || !sb[9..15].iter().all(u8::is_ascii_digit)
    {
        return false;
    }
    sb.len() == 15 || (sb[15] == b'_' && sb.len() > 16 && sb[16..].iter().all(u8::is_ascii_digit))
}

/// `[ 2026.01.01 12:00:00 ] (combat) ...` → keep only the categories the page needs.
pub fn wanted(line: &str) -> bool {
    line.starts_with('[')
        && line
            .find("] (")
            .is_some_and(|i| i < 40 && kind_ok(&line[i + 3..]))
}

fn kind_ok(rest: &str) -> bool {
    ["combat)", "bounty)", "notify)"]
        .iter()
        .any(|k| rest.starts_with(k))
}

impl Tailer {
    pub fn new(dir: PathBuf) -> Self {
        Tailer {
            dir,
            files: HashMap::new(),
            candidates: Vec::new(),
            tick: RESCAN_EVERY - 1,
        }
    }

    pub fn dir(&self) -> &Path {
        &self.dir
    }

    fn rescan(&mut self, now: SystemTime) -> std::io::Result<()> {
        let mut found = Vec::new();
        for entry in std::fs::read_dir(&self.dir)? {
            let Ok(entry) = entry else { continue };
            let name = entry.file_name().to_string_lossy().into_owned();
            if !is_session_name(&name) {
                continue;
            }
            let recent = entry
                .metadata()
                .and_then(|m| m.modified())
                .map(|t| now.duration_since(t).map(|d| d <= RECENT).unwrap_or(true))
                .unwrap_or(false);
            if recent || self.files.contains_key(&name) {
                found.push((name, entry.path()));
            }
        }
        self.candidates = found;
        Ok(())
    }

    /// One round: new complete lines per file. Errors reading one file never stop the others.
    pub fn poll(&mut self, now: SystemTime) -> std::io::Result<Vec<FileLines>> {
        self.tick += 1;
        if self.tick >= RESCAN_EVERY {
            self.tick = 0;
            self.rescan(now)?;
        }
        let mut out = Vec::new();
        let candidates = self.candidates.clone();
        for (name, path) in candidates {
            let Ok(meta) = std::fs::metadata(&path) else {
                continue;
            };
            let size = meta.len();
            let mut header = None;
            if !self.files.contains_key(&name) {
                let stale = meta
                    .modified()
                    .ok()
                    .and_then(|t| now.duration_since(t).ok())
                    .is_some_and(|d| d > RECENT);
                if stale {
                    continue;
                }
                let Ok((lines, end)) = read_header(&path) else {
                    continue;
                };
                let start = end.max(size.saturating_sub(BACKFILL_BYTES));
                let skip_partial = start > end;
                self.files.insert(
                    name.clone(),
                    FileState {
                        offset: start,
                        partial: Vec::new(),
                        skip_first: skip_partial,
                    },
                );
                header = Some(lines);
            }
            let st = self.files.get_mut(&name).expect("inserted above");
            if size < st.offset {
                st.offset = 0;
                st.partial.clear();
                st.skip_first = false;
            }
            let mut lines = Vec::new();
            if size > st.offset {
                let Ok(bytes) = read_range(&path, st.offset, size) else {
                    continue;
                };
                st.offset = size;
                st.partial.extend_from_slice(&bytes);
                lines = take_lines(&mut st.partial, &mut st.skip_first);
            }
            if header.is_some() || !lines.is_empty() {
                out.push(FileLines {
                    file: name,
                    header,
                    lines,
                });
            }
        }
        Ok(out)
    }
}

/// Splits complete lines off `buf`; while `skip_first` is set the first complete line is dropped (it was cut).
fn take_lines(buf: &mut Vec<u8>, skip_first: &mut bool) -> Vec<String> {
    let mut out = Vec::new();
    let mut start = 0;
    while let Some(p) = buf[start..].iter().position(|&c| c == b'\n') {
        let end = start + p;
        if *skip_first {
            *skip_first = false;
        } else {
            let raw = &buf[start..end];
            let raw = raw.strip_suffix(b"\r").unwrap_or(raw);
            let text = String::from_utf8_lossy(raw);
            let text = text.trim_start_matches('\u{feff}');
            if wanted(text) {
                out.push(text.to_string());
            }
        }
        start = end + 1;
    }
    buf.drain(..start);
    if *skip_first {
        buf.clear(); // still inside the cut line
    }
    out
}

fn read_range(path: &Path, from: u64, to: u64) -> std::io::Result<Vec<u8>> {
    let mut f = File::open(path)?;
    f.seek(SeekFrom::Start(from))?;
    let mut buf = Vec::with_capacity((to - from) as usize);
    f.take(to - from).read_to_end(&mut buf)?;
    Ok(buf)
}

/// The file's header lines (everything before the first timestamped line) and the byte offset after them.
fn read_header(path: &Path) -> std::io::Result<(Vec<String>, u64)> {
    let mut f = File::open(path)?;
    let mut buf = vec![0u8; HEADER_BYTES];
    let n = f.read(&mut buf)?;
    buf.truncate(n);
    let mut lines = Vec::new();
    let mut pos = 0;
    while lines.len() < MAX_HEADER_LINES {
        let Some(p) = buf[pos..].iter().position(|&c| c == b'\n') else {
            break;
        };
        let raw = &buf[pos..pos + p];
        let raw = raw.strip_suffix(b"\r").unwrap_or(raw);
        let text = String::from_utf8_lossy(raw)
            .trim_start_matches('\u{feff}')
            .to_string();
        if text.starts_with('[') {
            break;
        }
        lines.push(text);
        pos += p + 1;
    }
    Ok((lines, pos as u64))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    fn tmp(name: &str) -> PathBuf {
        let d =
            std::env::temp_dir().join(format!("eve-helper-test-{}-{}", name, std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    const HEAD: &str = "------\r\n  Gamelog\r\n  Listener: Alpha\r\n  Session Started: 2026.01.01 12:00:00\r\n------\r\n";

    #[test]
    fn names_and_categories() {
        assert!(is_session_name("20260101_120000.txt"));
        assert!(is_session_name("20260101_120000_42.txt"));
        assert!(!is_session_name("20260101_120000_.txt"));
        assert!(!is_session_name("notes.txt"));
        assert!(!is_session_name("20260101_120000.log"));
        assert!(wanted("[ 2026.01.01 12:00:01 ] (combat) <b>5</b> to x"));
        assert!(wanted("[ 2026.01.01 12:00:01 ] (bounty) 100 ISK"));
        assert!(wanted("[ 2026.01.01 12:00:01 ] (notify) Warp scrambled"));
        assert!(!wanted("[ 2026.01.01 12:00:01 ] (info) hello"));
        assert!(!wanted("  Listener: Alpha"));
        assert!(!wanted("[ 2026.01.01 12:00:01 ] (question) combat"));
    }

    #[test]
    fn follows_appends_and_keeps_half_lines_for_later() {
        let d = tmp("follow");
        let p = d.join("20260101_120000_42.txt");
        std::fs::write(&p, format!("{HEAD}[ 2026.01.01 12:00:01 ] (combat) one\r\n[ 2026.01.01 12:00:02 ] (info) skip\r\n")).unwrap();
        let mut t = Tailer::new(d.clone());
        let r = t.poll(SystemTime::now()).unwrap();
        assert_eq!(r.len(), 1);
        assert_eq!(r[0].header.as_ref().unwrap().len(), 5);
        assert_eq!(r[0].lines, vec!["[ 2026.01.01 12:00:01 ] (combat) one"]);
        let mut f = std::fs::OpenOptions::new().append(true).open(&p).unwrap();
        f.write_all(b"[ 2026.01.01 12:00:03 ] (combat) tw").unwrap();
        assert!(t.poll(SystemTime::now()).unwrap().is_empty());
        f.write_all(b"o\r\n").unwrap();
        let r = t.poll(SystemTime::now()).unwrap();
        assert_eq!(r[0].lines, vec!["[ 2026.01.01 12:00:03 ] (combat) two"]);
        assert!(r[0].header.is_none());
        let _ = std::fs::remove_dir_all(d);
    }

    #[test]
    fn multibyte_split_across_reads_is_intact() {
        let mut buf = Vec::new();
        let line = "[ 2026.01.01 12:00:01 ] (combat) 击中\n"
            .as_bytes()
            .to_vec();
        buf.extend_from_slice(&line[..line.len() - 4]);
        assert!(take_lines(&mut buf, &mut false).is_empty());
        buf.extend_from_slice(&line[line.len() - 4..]);
        assert_eq!(
            take_lines(&mut buf, &mut false),
            vec!["[ 2026.01.01 12:00:01 ] (combat) 击中"]
        );
    }

    #[test]
    fn restarts_after_truncation() {
        let d = tmp("trunc");
        let p = d.join("20260101_120000.txt");
        std::fs::write(
            &p,
            format!("{HEAD}[ 2026.01.01 12:00:01 ] (combat) aaaaaaaaaaaa\r\n"),
        )
        .unwrap();
        let mut t = Tailer::new(d.clone());
        t.poll(SystemTime::now()).unwrap();
        std::fs::write(&p, "[ 2026.01.01 12:00:09 ] (combat) b\r\n").unwrap();
        let r = t.poll(SystemTime::now()).unwrap();
        assert_eq!(r[0].lines, vec!["[ 2026.01.01 12:00:09 ] (combat) b"]);
        let _ = std::fs::remove_dir_all(d);
    }

    #[test]
    fn big_files_start_from_the_tail_without_a_cut_line() {
        let d = tmp("big");
        let p = d.join("20260101_120000.txt");
        let mut s = String::from(HEAD);
        for i in 0..80_000 {
            s.push_str(&format!(
                "[ 2026.01.01 12:00:00 ] (combat) line number {i:06}\r\n"
            ));
        }
        std::fs::write(&p, &s).unwrap();
        let mut t = Tailer::new(d.clone());
        let r = t.poll(SystemTime::now()).unwrap();
        let lines = &r[0].lines;
        assert!(lines.len() < 80_000 && lines.len() > 30_000);
        assert!(lines
            .iter()
            .all(|l| l.starts_with("[ 2026") && l.contains("line number")));
        assert!(lines.last().unwrap().ends_with("079999"));
        let _ = std::fs::remove_dir_all(d);
    }
}
